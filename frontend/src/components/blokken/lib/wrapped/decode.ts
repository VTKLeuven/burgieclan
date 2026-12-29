import type { Sprite } from '../sprites';

/**
 * De tekeningen van de stad terug naar blokjes (Blok Wrapped). De app toont ze als PNG; voor het
 * beeld en het filmpje om te delen hebben we de pixels zelf nodig, en een canvas is er op een
 * telefoon niet.
 *
 * Enkel wat `maak.py` schrijft: een kleur per byte, elk blokje een paar keer vergroot, en per rij
 * het filter None, of Up voor een herhaling van de rij erboven.
 */

/** `index` is een kleurnummer per blokje; 0 is doorzichtig. */
export type Raster = { w: number; h: number; index: Uint8Array };
/** Een beeld met de kleuren van nu, als `0xRRGGBB` per kleurnummer. */
export type Art = Raster & { colors: Uint32Array };

const B64 = new Uint8Array(128);
[...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].forEach((letter, value) => (B64[letter.charCodeAt(0)] = value));

function fromBase64(text: string, start = 0, end = text.length): Uint8Array {
  let size = end;
  while (size > start && text.charCodeAt(size - 1) === 61) size -= 1;
  const out = new Uint8Array(((size - start) * 3) >> 2);
  let at = 0;
  for (let i = start; i < size; i += 4) {
    const bits =
      (B64[text.charCodeAt(i)] << 18) |
      (B64[text.charCodeAt(i + 1)] << 12) |
      ((i + 2 < size ? B64[text.charCodeAt(i + 2)] : 0) << 6) |
      (i + 3 < size ? B64[text.charCodeAt(i + 3)] : 0);
    out[at++] = bits >> 16;
    out[at++] = bits >> 8;
    out[at++] = bits;
  }
  return out;
}

// ── Inflate ─────────────────────────────────────────────────────────────────

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** Een Huffmantabel: hoeveel codes er per lengte zijn, en de symbolen op volgorde. */
type Tree = { counts: Uint16Array; symbols: Uint16Array };
function tree(lengths: ArrayLike<number>): Tree {
  const counts = new Uint16Array(16);
  for (let i = 0; i < lengths.length; i += 1) counts[lengths[i]] += 1;
  counts[0] = 0;
  const next = new Uint16Array(16);
  for (let i = 1; i < 16; i += 1) next[i] = next[i - 1] + counts[i - 1];
  const symbols = new Uint16Array(lengths.length);
  for (let i = 0; i < lengths.length; i += 1) if (lengths[i] > 0) symbols[next[lengths[i]]++] = i;
  return { counts, symbols };
}
const FIXED = {
  literals: tree(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8))),
  distances: tree(Array.from({ length: 30 }, () => 5)),
};

/** Pakt zlib uit tot `size` bytes. */
export function inflate(data: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  let at = 0;
  let pos = 2;
  let hold = 0;
  let held = 0;
  const bits = (count: number) => {
    while (held < count) {
      hold |= data[pos++] << held;
      held += 8;
    }
    const value = hold & ((1 << count) - 1);
    hold >>>= count;
    held -= count;
    return value;
  };
  const symbol = ({ counts, symbols }: Tree) => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let length = 1; length < 16; length += 1) {
      if (held === 0) {
        hold = data[pos++];
        held = 8;
      }
      code |= hold & 1;
      hold >>>= 1;
      held -= 1;
      const count = counts[length];
      if (code - first < count) return symbols[index + code - first];
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new Error('Onleesbaar beeld');
  };
  for (let last = 0; last === 0; ) {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      held = 0;
      hold = 0;
      const length = data[pos] | (data[pos + 1] << 8);
      out.set(data.subarray(pos + 4, pos + 4 + length), at);
      pos += 4 + length;
      at += length;
      continue;
    }
    let { literals, distances } = FIXED;
    if (type === 2) {
      const literalCount = bits(5) + 257;
      const distanceCount = bits(5) + 1;
      const codeCount = bits(4) + 4;
      const codeLengths = new Uint8Array(19);
      for (let i = 0; i < codeCount; i += 1) codeLengths[ORDER[i]] = bits(3);
      const codes = tree(codeLengths);
      const lengths = new Uint8Array(literalCount + distanceCount);
      for (let i = 0; i < lengths.length; ) {
        const code = symbol(codes);
        if (code < 16) lengths[i++] = code;
        else {
          const value = code === 16 ? lengths[i - 1] : 0;
          const repeat = code === 16 ? 3 + bits(2) : code === 17 ? 3 + bits(3) : 11 + bits(7);
          lengths.fill(value, i, i + repeat);
          i += repeat;
        }
      }
      literals = tree(lengths.subarray(0, literalCount));
      distances = tree(lengths.subarray(literalCount));
    }
    for (;;) {
      const code = symbol(literals);
      if (code < 256) {
        out[at++] = code;
        continue;
      }
      if (code === 256) break;
      const length = LENGTH_BASE[code - 257] + bits(LENGTH_EXTRA[code - 257]);
      const far = symbol(distances);
      const distance = DISTANCE_BASE[far] + bits(far < 2 ? 0 : (far >> 1) - 1);
      // Bijna alles is een herhaling van een byte, en dat gaat in een keer.
      if (distance === 1) out.fill(out[at - 1], at, at + length);
      else if (distance >= length) out.copyWithin(at, at - distance, at - distance + length);
      else for (let i = 0; i < length; i += 1) out[at + i] = out[at + i - distance];
      at += length;
    }
  }
  return out;
}

// ── Een beeld ───────────────────────────────────────────────────────────────

const PREFIX = 'data:image/png;base64,'.length;
/** De kop van een PNG (33 bytes) en het begin van `PLTE` staan op een veelvoud van drie bytes. */
const HEAD = 44;

const rasters = new Map<string, Raster>();
let arts = new WeakMap<Sprite, Art>();

/** De blokjes van een beeld. Overdag en 's nachts zijn het dezelfde, dus dat gebeurt maar een keer. */
export function artOf(sprite: Sprite): Art {
  let art = arts.get(sprite);
  if (!art) arts.set(sprite, (art = readArt(sprite)));
  return art;
}

function readArt({ uri, w, h }: Sprite): Art {
  const length = fromBase64(uri, PREFIX + HEAD, PREFIX + HEAD + 4);
  const paletteSize = (length[0] << 16) | (length[1] << 8) | length[2];
  // De lengte telt vier bytes; een palet is hoogstens 768 bytes, dus de eerste twee zijn nul.
  const count = ((paletteSize << 8) | fromBase64(uri, PREFIX + HEAD + 4, PREFIX + HEAD + 8)[0]) / 3;
  const tail = PREFIX + HEAD + 16 + count * 4;
  const palette = fromBase64(uri, PREFIX + HEAD, tail);
  const colors = new Uint32Array(count);
  for (let i = 0; i < count; i += 1) colors[i] = (palette[8 + i * 3] << 16) | (palette[9 + i * 3] << 8) | palette[10 + i * 3];

  const key = uri.slice(tail);
  let raster = rasters.get(key);
  if (!raster) {
    raster = readRaster(fromBase64(uri, PREFIX, PREFIX + HEAD), fromBase64(key), w, h);
    rasters.set(key, raster);
  }
  return { ...raster, colors };
}

/** Een grote stad is tientallen MB; na het filmpje heeft niemand ze nog nodig. */
export function forgetRasters() {
  rasters.clear();
  arts = new WeakMap();
}

function readRaster(head: Uint8Array, tail: Uint8Array, w: number, h: number): Raster {
  const u32 = (bytes: Uint8Array, at: number) => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
  const width = u32(head, 16);
  const height = u32(head, 20);
  const scale = width / w;
  const parts: Uint8Array[] = [];
  for (let at = 0; at + 12 <= tail.length; ) {
    const size = u32(tail, at);
    if (tail[at + 4] === 73 && tail[at + 5] === 68) parts.push(tail.subarray(at + 8, at + 8 + size));
    at += 12 + size;
  }
  let data = parts[0];
  if (parts.length > 1) {
    data = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
    let at = 0;
    for (const part of parts) {
      data.set(part, at);
      at += part.length;
    }
  }
  const raw = inflate(data, (width + 1) * height);
  const index = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const from = y * scale * (width + 1) + 1;
    if (raw[from - 1] !== 0) throw new Error('Onbekend filter');
    if (scale === 1) index.set(raw.subarray(from, from + w), y * w);
    else for (let x = 0; x < w; x += 1) index[y * w + x] = raw[from + x * scale];
  }
  return { w, h, index };
}
