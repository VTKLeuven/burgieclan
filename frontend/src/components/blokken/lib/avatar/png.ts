import type { Picture } from './voxel';

/**
 * Een beeld als PNG in een data-URI, zonder bibliotheek (december 2026).
 *
 * De figuren worden in de app zelf getekend, dus er is geen PNG om mee te leveren zoals
 * bij de stad (`sprites.json`). Een beeld wordt `scale` keer vergroot met harde randen,
 * zodat het niet uitvloeit wanneer het groter getoond wordt: een `Image` vergroot
 * vloeiend en dat maakt van blokjes een waas. Met de juiste filters per rij is zo'n
 * vergroot beeld bijna enkel nullen, en dan volstaat een deflate die enkel herhalingen
 * telt. Dat moet snel zijn: Hermes heeft geen JIT, en een groepsfoto is groot.
 */

const CRC = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array, start: number, end: number): number {
  let crc = 0xffffffff;
  for (let i = start; i < end; i++) crc = CRC[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** De som waarmee zlib eindigt; `state` is de som tot nu toe (1 om te beginnen). */
function adler32(bytes: Uint8Array, state = 1): number {
  let a = state & 65535;
  let b = state >>> 16;
  for (let i = 0; i < bytes.length; ) {
    const end = Math.min(bytes.length, i + 5552);
    for (; i < end; i++) {
      a += bytes[i];
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** Schrijft bits van laag naar hoog, zoals deflate wil. */
class Bits {
  out: Uint8Array;
  pos = 0;
  bit = 0;
  cur = 0;
  constructor(size: number) {
    this.out = new Uint8Array(size);
  }
  /** Tot zestien bits tegelijk; een Huffmancode staat al omgekeerd in de tabel. */
  write(value: number, count: number) {
    this.cur |= value << this.bit;
    this.bit += count;
    while (this.bit >= 8) {
      if (this.pos >= this.out.length) {
        const next = new Uint8Array(this.out.length * 2);
        next.set(this.out);
        this.out = next;
      }
      this.out[this.pos++] = this.cur & 255;
      this.cur >>>= 8;
      this.bit -= 8;
    }
  }
  finish(): Uint8Array {
    if (this.bit > 0) this.write(0, 8 - this.bit);
    return this.out.subarray(0, this.pos);
  }
}

const reverse = (value: number, count: number) => {
  let out = 0;
  for (let i = 0; i < count; i++) out |= ((value >>> i) & 1) << (count - 1 - i);
  return out;
};

/** De vaste Huffmancodes van deflate, al omgekeerd, per symbool. */
const LIT_CODE = new Uint16Array(288);
const LIT_BITS = new Uint8Array(288);
for (let symbol = 0; symbol < 288; symbol++) {
  const [code, count] =
    symbol < 144 ? [0x30 + symbol, 8] : symbol < 256 ? [0x190 + symbol - 144, 9] : symbol < 280 ? [symbol - 256, 7] : [0xc0 + symbol - 280, 8];
  LIT_CODE[symbol] = reverse(code, count);
  LIT_BITS[symbol] = count;
}

/** Per lengte (3 tot 258): het symbool, en de extra bits erachter. */
const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const LEN_SYMBOL = new Uint16Array(259);
const LEN_EXTRA = new Uint8Array(259);
const LEN_VALUE = new Uint8Array(259);
for (let length = 3; length <= 258; length++) {
  let index = 0;
  while (index < 28 && LENGTH_BASE[index + 1] <= length) index++;
  LEN_SYMBOL[length] = 257 + index;
  LEN_EXTRA[length] = LENGTH_EXTRA[index];
  LEN_VALUE[length] = length - LENGTH_BASE[index];
}

/**
 * zlib met één blok vaste codes, en enkel herhalingen van de byte ervoor (afstand 1).
 * Meer hoeft niet: na de filters (zie `pngBytes`) is een vergroot beeld bijna enkel
 * nullen, en zo blijft het werk evenredig met het beeld, zonder te zoeken. Een groot beeld
 * geef je in stukken (`add`), zodat de app ertussen kan ademen.
 */
export class RunZlib {
  private readonly bits: Bits;
  private sum = 1;
  constructor(size: number) {
    this.bits = new Bits(Math.max(1024, size));
    this.bits.write(0x78, 8);
    this.bits.write(0x01, 8);
    this.bits.write(1, 1);
    this.bits.write(1, 2);
  }
  add(data: Uint8Array) {
    const { bits } = this;
    this.sum = adler32(data, this.sum);
    const n = data.length;
    let i = 0;
    while (i < n) {
      const byte = data[i];
      bits.write(LIT_CODE[byte], LIT_BITS[byte]);
      i += 1;
      let run = 0;
      while (i + run < n && run < 258 && data[i + run] === byte) run++;
      while (run >= 3) {
        const length = run;
        const symbol = LEN_SYMBOL[length];
        bits.write(LIT_CODE[symbol], LIT_BITS[symbol]);
        if (LEN_EXTRA[length]) bits.write(LEN_VALUE[length], LEN_EXTRA[length]);
        // Afstand 1: code 0 in vijf bits.
        bits.write(0, 5);
        i += length;
        run = 0;
        while (i + run < n && run < 258 && data[i + run] === byte) run++;
      }
    }
  }
  finish(): Uint8Array {
    this.bits.write(LIT_CODE[256], LIT_BITS[256]);
    const body = this.bits.finish();
    const out = new Uint8Array(body.length + 4);
    out.set(body);
    new DataView(out.buffer).setUint32(body.length, this.sum);
    return out;
  }
}

function zlib(data: Uint8Array): Uint8Array {
  const out = new RunZlib(data.length >>> 4);
  out.add(data);
  return out.finish();
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let k = 0; k < 4; k++) out[4 + k] = type.charCodeAt(k);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
  return out;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function base64(bytes: Uint8Array): string {
  const parts: string[] = [];
  let line = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    line += B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)];
    line += i + 1 < bytes.length ? B64[((b & 15) << 2) | (c >> 6)] : '=';
    line += i + 2 < bytes.length ? B64[c & 63] : '=';
    if (line.length > 4096) {
      parts.push(line);
      line = '';
    }
  }
  parts.push(line);
  return parts.join('');
}

/**
 * De PNG-bytes van een beeld, `scale` keer vergroot. De eerste rij van elk blokje krijgt
 * het filter Sub (het verschil met de pixel links: binnen een blokje nul), de rijen eronder
 * Up (het verschil met de rij erboven: helemaal nul).
 */
export function pngBytes(im: Picture, scale = 1): Uint8Array {
  return pngFile(im.w * scale, im.h * scale, 6, zlib(pngRows(im, scale)));
}

/** De rijen met hun filter, nog niet ingepakt: vtk.be pakt ze in met zijn eigen zlib. */
export function pngRows(im: Picture, scale = 1): Uint8Array {
  const w = im.w * scale;
  const h = im.h * scale;
  const stride = w * 4 + 1;
  const raw = new Uint8Array(stride * h);
  const d = im.d;
  for (let sy = 0; sy < im.h; sy++) {
    const row = sy * scale * stride;
    raw[row] = 1;
    let pr = 0;
    let pg = 0;
    let pb = 0;
    let pa = 0;
    let t = row + 1;
    for (let sx = 0; sx < im.w; sx++) {
      const s = (sy * im.w + sx) * 4;
      const r = d[s];
      const g = d[s + 1];
      const b = d[s + 2];
      const a = d[s + 3];
      raw[t] = (r - pr) & 255;
      raw[t + 1] = (g - pg) & 255;
      raw[t + 2] = (b - pb) & 255;
      raw[t + 3] = (a - pa) & 255;
      // De rest van het blokje is dezelfde pixel: verschil nul, en de array staat al op nul.
      t += scale * 4;
      pr = r;
      pg = g;
      pb = b;
      pa = a;
    }
    for (let k = 1; k < scale; k++) raw[row + k * stride] = 2;
  }
  return raw;
}

/** Het bestand rond de gegevens. `kind`: 6 voor RGBA, 2 voor RGB. */
export function pngFile(w: number, h: number, kind: 2 | 6, data: Uint8Array): Uint8Array {
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, w);
  view.setUint32(4, h);
  ihdr[8] = 8;
  ihdr[9] = kind;
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', data),
    chunk('IEND', new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

export function pngUri(im: Picture, scale = 1): string {
  return `data:image/png;base64,${base64(pngBytes(im, scale))}`;
}
