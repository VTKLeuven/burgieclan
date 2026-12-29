import letters from './letters.json';
import type { Rect } from './mp4';

/**
 * Tekenen zonder canvas (Blok Wrapped): vlakken, letters en de stad op een vel pixels. Een
 * telefoon heeft er geen, en zo is het beeld dat je deelt overal hetzelfde, ook op Burgieclan.
 * Alles is `0xRRGGBB`.
 */

export type Sheet = { w: number; h: number; px: Uint32Array };
export type FontName = 'bold' | 'semibold';
type Outline = [number, ...number[][]];
const FONTS = letters as unknown as Record<FontName, Record<string, Outline>> & { logo: Outline };
const EM = 1000;

export const color = (hex: string) => parseInt(hex.slice(1, 7), 16);

export function sheet(w: number, h: number, fill: number): Sheet {
  return { w, h, px: new Uint32Array(w * h).fill(fill) };
}

/** `share` van 0 tot 256. */
export function blend(under: number, over: number, share: number): number {
  const rest = 256 - share;
  return (
    ((((under & 0xff00ff) * rest + (over & 0xff00ff) * share + 0x800080) >>> 8) & 0xff00ff) |
    ((((under & 0xff00) * rest + (over & 0xff00) * share + 0x8000) >>> 8) & 0xff00)
  );
}

export function mixColors(from: number, to: number, share: number): number {
  return blend(from, to, Math.round(Math.min(1, Math.max(0, share)) * 256));
}

export function fillBox(on: Sheet, x: number, y: number, w: number, h: number, paint: number) {
  const x0 = Math.max(0, Math.round(x));
  const x1 = Math.min(on.w, Math.round(x + w));
  const y1 = Math.min(on.h, Math.round(y + h));
  for (let row = Math.max(0, Math.round(y)); row < y1; row += 1) on.px.fill(paint, row * on.w + x0, row * on.w + x1);
}

/** Het ene vel dat in het andere overgaat, in stukken; `share` van 0 tot 1. Waar het `sky.from` in `sky.to` is, wordt het `sky.paint`. */
export function* fade(on: Sheet, from: Uint32Array, to: Uint32Array, share: number, sky: { from: number; to: number; paint: number }): Generator<void> {
  const part = Math.round(share * 256);
  const { px, w } = on;
  let under = -1;
  let over = -1;
  let paint = 0;
  for (let start = 0; start < px.length; start += w * 64) {
    const end = Math.min(px.length, start + w * 64);
    for (let at = start; at < end; at += 1) {
      const a = from[at];
      const b = to[at];
      if (a !== under || b !== over) {
        under = a;
        over = b;
        paint = a === sky.from && b === sky.to ? sky.paint : blend(a, b, part);
      }
      px[at] = paint;
    }
    yield;
  }
}

// ── Omtrekken ───────────────────────────────────────────────────────────────

/** Hoeveel van elke pixel bedekt is (0 tot 256), met de linkerbovenhoek ten opzichte van de pen. */
type Mask = { x: number; y: number; w: number; h: number; cover: Uint16Array };

/** Vult een omtrek: elke lijn laat na hoeveel er rechts van haar bij komt, en een som per rij maakt het vlak. */
function fillOutline(contours: number[][], size: number): Mask {
  const scale = size / EM;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const points of contours) {
    for (let i = 0; i < points.length; i += 3) {
      x0 = Math.min(x0, points[i] * scale);
      x1 = Math.max(x1, points[i] * scale);
      y0 = Math.min(y0, -points[i + 1] * scale);
      y1 = Math.max(y1, -points[i + 1] * scale);
    }
  }
  if (x0 > x1) return { x: 0, y: 0, w: 0, h: 0, cover: new Uint16Array(0) };
  const left = Math.floor(x0);
  const top = Math.floor(y0);
  const w = Math.ceil(x1) - left + 2;
  const h = Math.ceil(y1) - top + 1;
  const sums = new Float32Array(w * h);

  const line = (ax: number, ay: number, bx: number, by: number) => {
    if (ay === by) return;
    const sign = ay < by ? 1 : -1;
    const [px, py, qx, qy] = ay < by ? [ax, ay, bx, by] : [bx, by, ax, ay];
    const slope = (qx - px) / (qy - py);
    let x = px;
    for (let row = Math.floor(py); row < qy; row += 1) {
      const from = Math.max(row, py);
      const dy = Math.min(row + 1, qy) - from;
      const next = x + slope * dy;
      const lo = Math.min(x, next);
      const hi = Math.max(x, next);
      const area = sign * dy;
      const first = Math.floor(lo);
      const base = row * w + first;
      if (hi <= first + 1) {
        const middle = (lo + hi) / 2 - first;
        sums[base] += area * (1 - middle);
        sums[base + 1] += area * middle;
      } else {
        // De lijn loopt door verschillende pixels van deze rij: elk zijn deel.
        const per = area / (hi - lo);
        let carried = 0;
        const end = Math.ceil(hi);
        for (let column = first; column < end; column += 1) {
          const enter = Math.max(lo, column);
          const leave = Math.min(hi, column + 1);
          const share = per * (leave - enter);
          const covered = share * (column + 1 - (enter + leave) / 2);
          sums[row * w + column] += carried + covered;
          carried = share - covered;
        }
        sums[row * w + end] += carried;
      }
      x = next;
    }
  };

  for (const points of contours) {
    const count = points.length / 3;
    const X = (i: number) => points[(i % count) * 3] * scale - left;
    const Y = (i: number) => -points[(i % count) * 3 + 1] * scale - top;
    const on = (i: number) => points[(i % count) * 3 + 2] === 1;
    let x = X(0);
    let y = Y(0);
    for (let i = 1; i <= count; i += 1) {
      if (on(i)) {
        line(x, y, X(i), Y(i));
        x = X(i);
        y = Y(i);
        continue;
      }
      // Twee stuurpunten na elkaar hebben er een punt op de lijn tussenin.
      const cx = X(i);
      const cy = Y(i);
      const ex = on(i + 1) ? X(i + 1) : (cx + X(i + 1)) / 2;
      const ey = on(i + 1) ? Y(i + 1) : (cy + Y(i + 1)) / 2;
      const steps = Math.max(2, Math.min(12, Math.ceil(Math.sqrt(Math.abs(ex - x) + Math.abs(ey - y)))));
      let fx = x;
      let fy = y;
      for (let step = 1; step <= steps; step += 1) {
        const t = step / steps;
        const u = 1 - t;
        const nx = u * u * x + 2 * u * t * cx + t * t * ex;
        const ny = u * u * y + 2 * u * t * cy + t * t * ey;
        line(fx, fy, nx, ny);
        fx = nx;
        fy = ny;
      }
      x = ex;
      y = ey;
      if (on(i + 1)) i += 1;
    }
  }
  const cover = new Uint16Array(w * h);
  for (let row = 0; row < h; row += 1) {
    let sum = 0;
    for (let column = 0; column < w; column += 1) {
      sum += sums[row * w + column];
      cover[row * w + column] = Math.round(Math.min(1, Math.abs(sum)) * 256);
    }
  }
  return { x: left, y: top, w, h, cover };
}

function stamp(on: Sheet, mask: Mask, x: number, y: number, paint: number) {
  const x0 = Math.round(x) + mask.x;
  const y0 = Math.round(y) + mask.y;
  for (let row = Math.max(0, -y0); row < mask.h && y0 + row < on.h; row += 1) {
    for (let column = Math.max(0, -x0); column < mask.w && x0 + column < on.w; column += 1) {
      const share = mask.cover[row * mask.w + column];
      if (share === 0) continue;
      const at = (y0 + row) * on.w + x0 + column;
      on.px[at] = share === 256 ? paint : blend(on.px[at], paint, share);
    }
  }
}

const masks = new Map<string, Mask>();
/** De letters van de app staan iets dichter bij elkaar, in de grote titels het meest. */
const spacing = (size: number) => (size >= 60 ? -0.03 : -0.015) * size;
/** Een letter die we niet hebben, valt weg; `scripts/wrapped/check.mjs` kijkt na dat elke tekst erin zit. */
const glyphsOf = (font: FontName, text: string) => [...text].flatMap((letter) => (FONTS[font][letter] ? [letter] : []));

export function textWidth(font: FontName, text: string, size: number): number {
  const glyphs = glyphsOf(font, text);
  return glyphs.reduce((total, letter) => total + (FONTS[font][letter][0] * size) / EM + spacing(size), 0) - (glyphs.length > 0 ? spacing(size) : 0);
}

/** Kan elke letter van deze tekst getekend worden? */
export const canWrite = (font: FontName, text: string) => glyphsOf(font, text).length === [...text].length;

/** Schrijft een tekst met `y` als grondlijn. Geeft terug waar ze staat, voor het filmpje. */
export function write(on: Sheet, font: FontName, text: string, x: number, y: number, size: number, paint: number, align: 'left' | 'center' | 'right' = 'left'): Rect {
  const width = textWidth(font, text, size);
  const start = align === 'left' ? x : align === 'right' ? x - width : x - width / 2;
  let pen = start;
  for (const letter of glyphsOf(font, text)) {
    const [advance, ...contours] = FONTS[font][letter];
    const key = `${font}:${letter}:${size}`;
    let mask = masks.get(key);
    if (!mask) masks.set(key, (mask = fillOutline(contours, size)));
    stamp(on, mask, pen, y, paint);
    pen += (advance * size) / EM + spacing(size);
  }
  return { x: Math.floor(start) - 2, y: Math.floor(y - size), w: Math.ceil(width) + 4, h: Math.ceil(size * 1.3) };
}

/** Het logo van VTK, `width` breed, met `y` als onderkant. */
export function stampLogo(on: Sheet, x: number, y: number, width: number, paint: number) {
  const [, ...contours] = FONTS.logo;
  stamp(on, fillOutline(contours, width), x, y, paint);
}

// ── Beelden ─────────────────────────────────────────────────────────────────

/** Een beeld met harde randen, `scale` keer vergroot. `d` is RGBA, zoals de figuur. */
export function stampPicture(on: Sheet, im: { w: number; h: number; d: ArrayLike<number> }, x: number, y: number, scale: number) {
  for (let row = 0; row < im.h; row += 1) {
    for (let column = 0; column < im.w; column += 1) {
      const at = (row * im.w + column) * 4;
      if (im.d[at + 3] < 128) continue;
      fillBox(on, x + column * scale, y + row * scale, scale, scale, (im.d[at] << 16) | (im.d[at + 1] << 8) | im.d[at + 2]);
    }
  }
}
