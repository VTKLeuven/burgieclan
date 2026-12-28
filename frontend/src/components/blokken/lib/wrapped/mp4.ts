/**
 * Een filmpje zonder encoder (28 december 2026, Blok Wrapped).
 *
 * De app mag er niets native bij krijgen, en een GIF speelt niet af op Instagram. Dus schrijft
 * dit zelf een mp4 met H.264, in het kleinste stuk van de standaard dat elke telefoon moet
 * kennen (Constrained Baseline). De film is een stad die stilstaat terwijl er gebouwen bij
 * komen, en daarvoor volstaan drie soorten blokken van 16 bij 16 pixels:
 *
 * - **overgeslagen** (`P_Skip`): hetzelfde als in het vorige beeld, voor bijna alles;
 * - **doorgetrokken** (`I_16x16`, verticaal of horizontaal): de rij erboven of de kolom links
 *   loopt door, voor een egale lucht;
 * - **letterlijk** (`I_PCM`): 384 bytes zoals ze zijn, voor de rest.
 *
 * Er wordt dus niets benaderd en niets gezocht: het werk is evenredig met wat er verandert. Dat moet, want Hermes heeft geen JIT.
 */

/** Een stuk van het beeld, in pixels. */
export type Rect = { x: number; y: number; w: number; h: number };

/** Schrijft bits van hoog naar laag, en zet `03` tussen waar de standaard dat vraagt. */
class BitWriter {
  out: Uint8Array;
  pos = 0;
  private cur = 0;
  private count = 0;
  private zeros = 0;
  constructor(size: number) {
    this.out = new Uint8Array(size);
  }
  private room(extra: number) {
    if (this.pos + extra <= this.out.length) return;
    const next = new Uint8Array(Math.max(this.out.length * 2, this.pos + extra));
    next.set(this.out.subarray(0, this.pos));
    this.out = next;
  }
  private byte(value: number) {
    this.room(2);
    if (this.zeros >= 2 && value <= 3) {
      this.out[this.pos++] = 3;
      this.zeros = 0;
    }
    this.out[this.pos++] = value;
    this.zeros = value === 0 ? this.zeros + 1 : 0;
  }
  bits(value: number, count: number) {
    for (let at = count - 1; at >= 0; at -= 1) {
      this.cur = (this.cur << 1) | ((value >>> at) & 1);
      this.count += 1;
      if (this.count === 8) {
        this.byte(this.cur);
        this.cur = 0;
        this.count = 0;
      }
    }
  }
  /** Exp-Golomb zonder teken. */
  ue(value: number) {
    const code = value + 1;
    const length = 32 - Math.clz32(code);
    this.bits(0, length - 1);
    this.bits(code, length);
  }
  align() {
    if (this.count > 0) this.bits(0, 8 - this.count);
  }
  /** Bytes zoals ze zijn. In dit bereik (16 tot 240) zit er nooit een nul bij, dus geen `03`. */
  raw(bytes: Uint8Array) {
    this.room(bytes.length);
    this.out.set(bytes, this.pos);
    this.pos += bytes.length;
    this.zeros = 0;
  }
  finish(): Uint8Array {
    this.bits(1, 1);
    this.align();
    return this.out.slice(0, this.pos);
  }
}

const NAL_IDR = 0x65;
const NAL_P = 0x61;
const NAL_SPS = 0x67;
const NAL_PPS = 0x68;
/** Baseline die ook Main is, niveau 4.0: ruim genoeg voor het eerste beeld. */
const PROFILE = [66, 0xe0, 40];

function nal(header: number, size = 256): BitWriter {
  const writer = new BitWriter(size);
  writer.bits(header, 8);
  return writer;
}

function sps(mbw: number, mbh: number, fps: number): Uint8Array {
  const w = nal(NAL_SPS);
  for (const value of PROFILE) w.bits(value, 8);
  w.ue(0); // sps_id
  w.ue(0); // frame_num in 4 bits
  w.ue(2); // volgorde van tonen is volgorde van coderen
  w.ue(1); // een referentiebeeld
  w.bits(0, 1);
  w.ue(mbw - 1);
  w.ue(mbh - 1);
  w.bits(1, 1); // enkel hele beelden
  w.bits(1, 1);
  w.bits(0, 1); // niet bijsnijden
  w.bits(1, 1); // VUI
  w.bits(0, 1);
  w.bits(0, 1);
  w.bits(1, 1); // kleur: BT.709, beperkt bereik
  w.bits(5, 3);
  w.bits(0, 1);
  w.bits(1, 1);
  for (let index = 0; index < 3; index += 1) w.bits(1, 8);
  w.bits(0, 1);
  w.bits(1, 1); // tempo
  w.bits(0, 16);
  w.bits(1, 16);
  w.bits(0, 16);
  w.bits(fps * 2, 16);
  w.bits(1, 1);
  w.bits(0, 1);
  w.bits(0, 1);
  w.bits(0, 1);
  w.bits(1, 1); // geen beelden in een andere volgorde
  w.bits(1, 1);
  w.ue(0);
  w.ue(0);
  w.ue(10);
  w.ue(10);
  w.ue(0);
  w.ue(1);
  return w.finish();
}

function pps(): Uint8Array {
  const w = nal(NAL_PPS);
  w.ue(0);
  w.ue(0);
  w.bits(0, 1); // CAVLC
  w.bits(0, 1);
  w.ue(0);
  w.ue(0);
  w.ue(0);
  w.bits(0, 1);
  w.bits(0, 2);
  w.ue(0);
  w.ue(0);
  w.ue(0);
  w.bits(1, 1); // het ontblokkingsfilter staat per slice uit
  w.bits(0, 1);
  w.bits(0, 1);
  return w.finish();
}

/** Wat een blok in dit beeld werd; enkel een letterlijk blok telt voor de code van zijn buren. */
const SKIP = 0;
const PCM = 1;
const RUN = 2;
const KEY_SECONDS = 2;

export class FilmWriter {
  private readonly mbw: number;
  private readonly mbh: number;
  private readonly seen: Uint32Array;
  private readonly planes: [Uint8Array, Uint8Array, Uint8Array];
  private readonly kinds: Uint8Array;
  private readonly touched: Uint8Array;
  private readonly pcm = new Uint8Array(384);
  private readonly samples: Uint8Array[] = [];
  /** De beelden die op zichzelf staan. Van daaruit spoelt een telefoon, en uit een ervan maakt ze het voorbeeldje. */
  private readonly keys: number[] = [];

  readonly width: number;
  readonly height: number;
  readonly fps: number;

  constructor(width: number, height: number, fps: number) {
    if (width % 16 !== 0 || height % 16 !== 0) throw new Error('De maten van een film zijn een veelvoud van 16.');
    this.width = width;
    this.height = height;
    this.fps = fps;
    this.mbw = width / 16;
    this.mbh = height / 16;
    this.seen = new Uint32Array(width * height);
    this.planes = [new Uint8Array(width * height), new Uint8Array((width * height) / 4), new Uint8Array((width * height) / 4)];
    this.kinds = new Uint8Array(this.mbw * this.mbh);
    this.touched = new Uint8Array(this.mbw * this.mbh);
  }

  /** Hoe groot de film tot nu toe is, in bytes. */
  get size(): number {
    return this.samples.reduce((total, sample) => total + sample.length, 0);
  }
  get frames(): number {
    return this.samples.length;
  }

  /** Een beeld erbij, als `0xRRGGBB` per pixel. `dirty`: waar er iets kan veranderd zijn; de rest wordt niet eens bekeken. */
  add(pixels: Uint32Array, dirty: readonly Rect[]) {
    const steps = this.addSteps(pixels, dirty);
    while (!steps.next().done);
  }

  /**
   * `add` in stukken. Elke `KEY_SECONDS`, en als alles verandert (dan kost het niets extra), staat
   * het beeld op zichzelf.
   */
  *addSteps(pixels: Uint32Array, dirty: readonly Rect[]): Generator<void> {
    const { mbw, mbh, kinds, touched, samples, keys, width, height } = this;
    const first = samples.length === 0;
    const key = first || samples.length - keys[keys.length - 1] >= this.fps * KEY_SECONDS || dirty.some(({ w, h }) => w >= width && h >= height);
    if (key) keys.push(samples.length);
    touched.fill(first ? 1 : 0);
    if (!first) {
      for (const { x, y, w, h } of dirty) {
        const x1 = Math.min(mbw - 1, Math.floor((x + w - 1) / 16));
        const y1 = Math.min(mbh - 1, Math.floor((y + h - 1) / 16));
        for (let my = Math.max(0, Math.floor(y / 16)); my <= y1; my += 1)
          for (let mx = Math.max(0, Math.floor(x / 16)); mx <= x1; mx += 1) touched[my * mbw + mx] = 1;
      }
    }
    const frame = (samples.length - keys[keys.length - 1]) % 16;
    const w = nal(key ? NAL_IDR : NAL_P, key ? 1 << 19 : 1 << 14);
    w.ue(0);
    w.ue(key ? 7 : 5);
    w.ue(0);
    w.bits(frame, 4);
    if (key) {
      // Twee na elkaar mogen niet hetzelfde nummer hebben.
      w.ue(keys.length % 2);
      w.bits(0, 2);
    } else {
      w.bits(0, 3);
    }
    w.ue(0);
    w.ue(1);

    kinds.fill(SKIP);
    let skipped = 0;
    let work = 0;
    for (let my = 0; my < mbh; my += 1) {
      if (work > 100) {
        work = 0;
        yield;
      }
      for (let mx = 0; mx < mbw; mx += 1) {
        const at = my * mbw + mx;
        if (touched[at] || key) work += 1;
        const changed = touched[at] === 1 && this.load(pixels, mx, my);
        if (!changed && !key) {
          skipped += 1;
          continue;
        }
        if (!key) {
          w.ue(skipped);
          skipped = 0;
        }
        const base = key ? 0 : 5;
        const run = this.runs(mx, my);
        if (run < 0) {
          kinds[at] = PCM;
          w.ue(base + 25);
          w.align();
          this.literal(mx, my);
          w.raw(this.pcm);
          continue;
        }
        kinds[at] = RUN;
        w.ue(base + 1 + run);
        w.ue(run === 0 ? 2 : 1);
        w.ue(0);
        // Geen coefficienten; hoe je dat schrijft, hangt af van wat er links en boven staat.
        const literalNear = (mx > 0 && kinds[at - 1] === PCM) || (my > 0 && kinds[at - mbw] === PCM);
        if (literalNear) w.bits(3, 6);
        else w.bits(1, 1);
      }
    }
    if (skipped > 0) w.ue(skipped);
    samples.push(w.finish());
  }

  /** Neemt een blok over in de vlakken; `false` als er niets veranderde. */
  private load(pixels: Uint32Array, mx: number, my: number): boolean {
    const { width, seen, planes } = this;
    const [luma, cb, cr] = planes;
    const start = my * 16 * width + mx * 16;
    let same = true;
    for (let row = 0; row < 16 && same; row += 1) {
      const from = start + row * width;
      for (let col = 0; col < 16; col += 1) {
        if (pixels[from + col] !== seen[from + col]) {
          same = false;
          break;
        }
      }
    }
    if (same && this.samples.length > 0) return false;
    let last = -1;
    let y = 0;
    for (let row = 0; row < 16; row += 1) {
      const from = start + row * width;
      for (let col = 0; col < 16; col += 1) {
        const value = pixels[from + col];
        seen[from + col] = value;
        if (value !== last) {
          last = value;
          y = (((value >> 16) & 255) * 11966 + ((value >> 8) & 255) * 40254 + (value & 255) * 4064 + 1081344) >> 16;
        }
        luma[from + col] = y;
      }
    }
    const half = width / 2;
    const chroma = my * 8 * half + mx * 8;
    for (let row = 0; row < 8; row += 1) {
      for (let col = 0; col < 8; col += 1) {
        const from = start + row * 2 * width + col * 2;
        const a = pixels[from];
        const b = pixels[from + 1];
        const c = pixels[from + width];
        const d = pixels[from + width + 1];
        const red = ((a >> 16) & 255) + ((b >> 16) & 255) + ((c >> 16) & 255) + ((d >> 16) & 255);
        const green = ((a >> 8) & 255) + ((b >> 8) & 255) + ((c >> 8) & 255) + ((d >> 8) & 255);
        const blue = (a & 255) + (b & 255) + (c & 255) + (d & 255);
        const to = chroma + row * half + col;
        cb[to] = (red * -6596 + green * -22189 + blue * 28784 + 33685504) >> 18;
        cr[to] = (red * 28784 + green * -26145 + blue * -2639 + 33685504) >> 18;
      }
    }
    return true;
  }

  /** 0: de rij erboven loopt door, 1: de kolom links, -1: geen van beide. */
  private runs(mx: number, my: number): number {
    const { width, planes } = this;
    const start = my * 16 * width + mx * 16;
    // Bijna elk blok met een tekening valt hier al af.
    const same = (step: number) => {
      for (let part = 0; part < 3; part += 1) {
        const size = part === 0 ? 16 : 8;
        const stride = part === 0 ? width : width / 2;
        const from = part === 0 ? start : my * 8 * stride + mx * 8;
        const plane = planes[part];
        for (let row = 0; row < size; row += 1) {
          for (let col = 0; col < size; col += 1) {
            const at = from + row * stride + col;
            const edge = step === 0 ? from - stride + col : from + row * stride - 1;
            if (plane[at] !== plane[edge]) return false;
          }
        }
      }
      return true;
    };
    if (my > 0 && same(0)) return 0;
    if (mx > 0 && same(1)) return 1;
    return -1;
  }

  private literal(mx: number, my: number) {
    const { width, planes, pcm } = this;
    let to = 0;
    for (let part = 0; part < 3; part += 1) {
      const size = part === 0 ? 16 : 8;
      const stride = part === 0 ? width : width / 2;
      const plane = planes[part];
      for (let row = 0; row < size; row += 1) {
        const from = (my * size + row) * stride + mx * size;
        pcm.set(plane.subarray(from, from + size), to);
        to += size;
      }
    }
  }

  /** De hele mp4, met de inhoudstafel vooraan. */
  finish(): Uint8Array {
    return mux(this.samples, this.keys, sps(this.mbw, this.mbh, this.fps), pps(), this.width, this.height, this.fps);
  }
}

// ── Het bestand eromheen ────────────────────────────────────────────────────

const u16 = (value: number) => [(value >>> 8) & 255, value & 255];
const u32 = (value: number) => [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
const text = (value: string) => [...value].map((letter) => letter.charCodeAt(0));
const zeros = (count: number) => Array.from({ length: count }, () => 0);
const box = (type: string, ...parts: number[][]) => {
  const body = parts.flat();
  return [...u32(body.length + 8), ...text(type), ...body];
};
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(u32);

function mux(samples: Uint8Array[], keys: number[], spsUnit: Uint8Array, ppsUnit: Uint8Array, width: number, height: number, fps: number): Uint8Array {
  const scale = fps * 1000;
  const step = 1000;
  const duration = samples.length * step;
  const avcC = box('avcC', [1, ...PROFILE, 0xff, 0xe1, ...u16(spsUnit.length), ...spsUnit, 1, ...u16(ppsUnit.length), ...ppsUnit]);
  const avc1 = box(
    'avc1',
    [...zeros(6), ...u16(1), ...zeros(16), ...u16(width), ...u16(height), ...u32(0x480000), ...u32(0x480000), ...u32(0), ...u16(1)],
    [...zeros(32), ...u16(24), 0xff, 0xff],
    avcC,
    box('colr', text('nclx'), u16(1), u16(1), u16(1), [0]),
  );
  const ftyp = box('ftyp', text('isom'), u32(512), text('isomiso2avc1mp41'));
  const moov = (offset: number) =>
    box(
      'moov',
      box('mvhd', u32(0), u32(0), u32(0), u32(scale), u32(duration), u32(0x10000), u16(0x100), zeros(10), MATRIX, zeros(24), u32(2)),
      box(
        'trak',
        box('tkhd', u32(3), u32(0), u32(0), u32(1), u32(0), u32(duration), zeros(8), zeros(8), MATRIX, u32(width * 65536), u32(height * 65536)),
        box(
          'mdia',
          box('mdhd', u32(0), u32(0), u32(0), u32(scale), u32(duration), u16(0x55c4), u16(0)),
          box('hdlr', u32(0), u32(0), text('vide'), zeros(12), text('Video'), [0]),
          box(
            'minf',
            box('vmhd', u32(1), zeros(8)),
            box('dinf', box('dref', u32(0), u32(1), box('url ', u32(1)))),
            box(
              'stbl',
              box('stsd', u32(0), u32(1), avc1),
              box('stts', u32(0), u32(1), u32(samples.length), u32(step)),
              box('stss', u32(0), u32(keys.length), keys.flatMap((key) => u32(key + 1))),
              box('stsc', u32(0), u32(1), u32(1), u32(samples.length), u32(1)),
              box('stsz', u32(0), u32(0), u32(samples.length), samples.flatMap((sample) => u32(sample.length + 4))),
              box('stco', u32(0), u32(1), u32(offset)),
            ),
          ),
        ),
      ),
    );
  const head = ftyp.length + moov(0).length + 8;
  const media = samples.reduce((total, sample) => total + sample.length + 4, 0);
  const out = new Uint8Array(head + media);
  out.set([...ftyp, ...moov(head), ...u32(media + 8), ...text('mdat')]);
  let at = head;
  for (const sample of samples) {
    out.set(u32(sample.length), at);
    out.set(sample, at + 4);
    at += sample.length + 4;
  }
  return out;
}
