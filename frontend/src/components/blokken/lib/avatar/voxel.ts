import type { AppStudyLook } from '../vtkContract';
import { BAARDEN } from './stukken/baard';
import { BRILLEN } from './stukken/bril';
import { EXTRAS } from './stukken/extra';
import { HAAR, HAAR_ROND } from './stukken/haar';
import { HOEDEN } from './stukken/hoofd';
import { ONDER } from './stukken/onder';
import { SCHOENEN } from './stukken/schoenen';
import { TOPS_MEER } from './stukken/top';

/**
 * Je figuur als blokjes (december 2026): hetzelfde blokje als de stad
 * (`scripts/blokken/vox.py`), met dezelfde schuine projectie en schaduw (`iso`) en het
 * beeld recht van voren voor een portret (`front`). Fijner dan een wandelaar: een hoofd
 * van 14 bij 12 bij 14 blokjes, zodat er ogen, wenkbrauwen, een neus, een mond en een
 * kapsel met volume op passen.
 *
 * De figuur kijkt naar +y; een lage x is zijn rechterkant (links in beeld). Wat er
 * bestaat en wat het kost, staat in het contract (`STUDY_LOOK_ITEMS`); hier staat enkel
 * hoe het eruitziet. Een naam die hier niet staat (een nieuwer stuk op de server), wordt
 * het gewone stuk van zijn deel, zodat een oudere app nooit een lege figuur tekent.
 *
 * Er komt geen `Math.random` aan te pas: dezelfde figuur is altijd exact hetzelfde beeld.
 */

export type Color = string | null;
export type Paint = Color | ((x: number, y: number, z: number) => Color);
export type Fn = (x: number, y: number, z: number) => Color;
export type Picture = { w: number; h: number; d: Uint8ClampedArray };

// ── Kleuren ───────────────────────────────────────────────────────────────

const RGB = new Map<string, number[]>();
function rgb(color: string): number[] {
  let value = RGB.get(color);
  if (!value) {
    value = [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16)];
    RGB.set(color, value);
  }
  return value;
}
const hex = (n: number) => {
  const v = Math.max(0, Math.min(255, Math.round(n)));
  return (v < 16 ? '0' : '') + v.toString(16);
};
export function shade(color: string, f: number): string {
  const [r, g, b] = rgb(color);
  return `#${hex(r * f)}${hex(g * f)}${hex(b * f)}`;
}
export function mix(a: string, b: string, t: number): string {
  const p = rgb(a);
  const q = rgb(b);
  return `#${hex(p[0] + (q[0] - p[0]) * t)}${hex(p[1] + (q[1] - p[1]) * t)}${hex(p[2] + (q[2] - p[2]) * t)}`;
}
/** Een vaste ruis per blokje: geen toeval, dus elke keer hetzelfde beeld. */
function h3(x: number, y: number, z: number): number {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1442695041)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return (n ^ (n >>> 16)) >>> 0;
}
/** Een stof: meestal `a`, hier en daar `b`. */
const tex =
  (a: string, b: string, m = 6): Fn =>
  (x, y, z) =>
    h3(x, y, z) % m === 0 ? b : a;

// ── Het rooster ───────────────────────────────────────────────────────────

export class Grid {
  X: number;
  Y: number;
  Z: number;
  a: Color[];
  meta = { zT0: 0, zT1: 0, hz0: 0, hz1: 0, zb: 0 };
  constructor(X: number, Y: number, Z: number) {
    this.X = X;
    this.Y = Y;
    this.Z = Z;
    this.a = new Array<Color>(X * Y * Z).fill(null);
  }
  ok(x: number, y: number, z: number) {
    return x >= 0 && x < this.X && y >= 0 && y < this.Y && z >= 0 && z < this.Z;
  }
  i(x: number, y: number, z: number) {
    return (x * this.Y + y) * this.Z + z;
  }
  g(x: number, y: number, z: number): Color {
    return this.ok(x, y, z) ? this.a[this.i(x, y, z)] : null;
  }
  p(x: number, y: number, z: number, c: Paint) {
    if (!this.ok(x, y, z)) return;
    this.a[this.i(x, y, z)] = (typeof c === 'function' ? c(x, y, z) : c) || null;
  }
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: Paint) {
    for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) this.p(x, y, z, c);
  }
  /** Enkel wat er al staat, overschilderen. */
  verf(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: Paint) {
    for (let x = x0; x < x1; x++)
      for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) if (this.g(x, y, z)) this.p(x, y, z, c);
  }
  /** Het voorste blokje in kolom (x, z) tussen y0 en y1 overschilderen; geeft zijn y, of -1. */
  voor(x: number, z: number, y0: number, y1: number, c: Paint) {
    for (let y = y1 - 1; y >= y0; y--)
      if (this.g(x, y, z)) {
        this.p(x, y, z, c);
        return y;
      }
    return -1;
  }
  achter(x: number, z: number, y0: number, y1: number, c: Paint) {
    for (let y = y0; y < y1; y++)
      if (this.g(x, y, z)) {
        this.p(x, y, z, c);
        return y;
      }
    return -1;
  }
  zij(x0: number, x1: number, y: number, z: number, c: Paint) {
    for (let x = x0; x < x1; x++)
      if (this.g(x, y, z)) {
        this.p(x, y, z, c);
        return x;
      }
    return -1;
  }
}

export const SKINS = ['#F6DCC6', '#F0CBAA', '#E6B48E', '#D7A078', '#C68A60', '#AE7148', '#935C3A', '#7A4A2E', '#5F3922', '#46291A'];
export const HAIR: Record<string, string> = {
  zwart: '#1F2127',
  donkerbruin: '#3A271B',
  bruin: '#5A3B26',
  lichtbruin: '#7F5A3A',
  kastanje: '#7A3B22',
  ros: '#B85A28',
  rossig: '#C98A4E',
  blond: '#DDB866',
  lichtblond: '#EAD49A',
  asblond: '#BFAE8A',
  grijs: '#A9ADB8',
  wit: '#E8E8EC',
  vtkgeel: '#FFD23F',
  vtkblauw: '#3B5BC0',
  roze: '#E79AA8',
  groen: '#2F9E6B',
  paars: '#7A5BC7',
};
export const EYES: Record<string, string> = {
  bruin: '#4A2E1E',
  donker: '#24180F',
  hazel: '#7A5A2E',
  groen: '#4E7A4A',
  blauw: '#3E6FA8',
  grijs: '#6F7C8C',
};
export const K = {
  zwart: '#23262F',
  wit: '#F4F5F7',
  wit2: '#DCE0E8',
  steel: '#AEB7C6',
  geel: '#FFD23F',
  goud: '#EDBD22',
  rood: '#C8372D',
  navy: '#1F2A4D',
  navy2: '#243159',
  lint: '#3347B8',
  lint2: '#26369A',
  franje: '#D9A520',
  fleece: '#1A2547',
  fleece2: '#212E58',
  rits: '#0A0E1A',
};

// ── Wat je kan dragen ─────────────────────────────────────────────────────

export type Top = {
  mouw: 'kort' | 'lang' | 'geen';
  c: Fn;
  mouwc?: string;
  deco?: string;
  /** Hoort er een broek bij (een overall, een kostuum), dan is dat deze kleur. */
  broek?: Fn;
  /** Valt los over de taille, zoals een fleece of een hoodie: geen taille bij een vrouw. */
  los?: boolean;
  /** Tekent er nog iets bij, na `deco` (een stuk uit `stukken/top.ts`). */
  teken?: (k: BodyKit) => void;
};

/**
 * Wat een stuk uit `stukken/` meekrijgt om op het lijf te tekenen: het rooster, het hoofd,
 * het lijf (`R`: romp, armen, benen, handen), de figuur zelf en wat penselen. `F` kleurt
 * het voorste blokje op de romp in kolom x en hoogte z, zoals in `deco`.
 */
export type BodyKit = {
  v: Grid;
  H: Head;
  R: Body;
  look: AppStudyLook;
  skin: string;
  vrouw: boolean;
  man: boolean;
  topc: Fn;
  F: Front;
  h3: (x: number, y: number, z: number) => number;
  mix: typeof mix;
  shade: typeof shade;
  /** Het logo van VTK, klein (7 breed) of groot (8 breed), met `F` op de borst. */
  logo: typeof logo;
};
const solid =
  (c: string): Fn =>
  () =>
    c;
const TOPS: Record<string, Top> = {
  tshirt_wit: { mouw: 'kort', c: tex('#F4F5F7', '#E8EBF0') },
  tshirt_navy: { mouw: 'kort', c: tex('#22305A', '#283766') },
  tshirt_grijs: { mouw: 'kort', c: tex('#9AA1B0', '#9097A7') },
  tshirt_zwart: { mouw: 'kort', c: tex('#262A36', '#2C3140') },
  hemd_wit: { mouw: 'lang', c: tex('#F4F5F7', '#E9ECF1'), deco: 'hemd' },
  hemd_blauw: { mouw: 'lang', c: tex('#BFD3EE', '#B3C8E6'), deco: 'hemd' },
  blouse: { mouw: 'lang', c: tex('#F7F4EE', '#EDE8DF'), deco: 'blouse' },
  tshirt_vtk: { mouw: 'kort', c: tex('#22305A', '#283766'), deco: 'vtkgeel' },
  hoodie: { mouw: 'lang', c: tex('#9AA1B0', '#9097A7', 4), deco: 'hoodie' , los: true },
  hoodie_navy: { mouw: 'lang', c: tex(K.navy, K.navy2, 4), deco: 'hoodievtk' , los: true },
  hoodie_geel: { mouw: 'lang', c: tex('#F2C533', '#E8B92A', 4), deco: 'hoodie' , los: true },
  fleece_groen: { mouw: 'lang', c: tex('#2C4A3A', '#30513F', 3), deco: 'fleece' , los: true },
  flanel: {
    mouw: 'lang',
    c: (x, y, z) => {
      const a = x % 4 === 0 || y % 4 === 0;
      const b = z % 4 === 0;
      return a && b ? '#4A1816' : a || b ? '#7A2622' : '#B93A2E';
    },
    deco: 'flanel',
  },
  ruches: { mouw: 'kort', c: tex('#F7F4EE', '#EDE8DF'), deco: 'ruches' },
  coltrui: { mouw: 'lang', c: tex('#1E2029', '#23262F', 4), deco: 'col' },
  hacker: { mouw: 'lang', c: tex('#1B1D24', '#20232B', 4), deco: 'hacker' },
  hesje: { mouw: 'lang', c: solid('#D7F23A'), mouwc: '#5C667F', deco: 'hesje' },
  loopshirt: { mouw: 'geen', c: tex('#D7F23A', '#CDE832'), deco: 'loop' },
  tapshirt: { mouw: 'lang', c: tex('#1B1D24', '#20232B'), deco: 'tap' },
  overall: { mouw: 'lang', c: tex('#2D4F86', '#28477A'), deco: 'overall', broek: tex('#2D4F86', '#28477A', 4) },
  labojas: { mouw: 'lang', c: tex('#F4F5F7', '#E6E9EE'), deco: 'labo' },
  kersttrui: { mouw: 'lang', c: tex('#B93026', '#A82A22', 5), deco: 'kerst' },
  blazer: { mouw: 'lang', c: tex(K.navy, K.navy2), deco: 'blazer' },
  kostuum: { mouw: 'lang', c: tex(K.navy, K.navy2), deco: 'kostuum', broek: tex(K.navy, K.navy2, 4) },
  pak: { mouw: 'lang', c: tex('#1F2230', '#252938'), deco: 'pak', broek: tex('#1F2230', '#252938', 4) },
  praesidiumshirt: { mouw: 'kort', c: tex(K.navy, K.navy2), deco: 'prshirt' },
  praesidiumtrui: { mouw: 'lang', c: tex(K.fleece, K.fleece2, 3), deco: 'praesidium' , los: true },
};
export type Bottom = {
  c: Fn;
  naad?: string;
  kort?: boolean;
  rok?: boolean;
  streep?: string;
  boord?: boolean;
  wijd?: boolean;
  /** Tekent er nog iets bij (een broek uit `stukken/onder.ts`). */
  teken?: (k: BodyKit) => void;
};
const BOTTOMS: Record<string, Bottom> = {
  jeans: { c: tex('#3F5E8C', '#36527C', 4), naad: '#5577A8' },
  lichtejeans: { c: tex('#A9BCD6', '#9CB0CB', 4), naad: '#C3D2E6' },
  zwart: { c: tex('#262A36', '#2C3140') },
  navy: { c: tex(K.navy, K.navy2) },
  chino: { c: tex('#4F4B33', '#575339') },
  beige: { c: tex('#BFA57A', '#B49A70') },
  wijdlicht: { c: tex('#B4C6DE', '#A7BAD3', 4), naad: '#CAD7E9', wijd: true },
  wijddonker: { c: tex('#2E4470', '#2A3E66', 4), naad: '#40598A', wijd: true },
  wijdbeige: { c: tex('#CDB894', '#C2AC87', 4), wijd: true },
  groen: { c: tex('#3E5A45', '#38523F', 4), wijd: true },
  wit: { c: tex('#E9EAEE', '#DFE1E7', 4) },
  short: { c: tex('#7A6E52', '#716549'), kort: true },
  rok: { c: (x) => (x % 3 === 0 ? '#1E2B4C' : '#2B3B62'), rok: true },
  jogging: { c: tex('#8C93A3', '#838A9A'), streep: '#F4F5F7', boord: true },
};
export type Shoe = {
  c: string;
  zool: string;
  accent: string;
  hoog?: number;
  neus?: string;
  strepen?: boolean;
  /** Tekent er nog iets bij (schoenen uit `stukken/schoenen.ts`). */
  teken?: (k: BodyKit) => void;
};
const SHOES: Record<string, Shoe> = {
  wit: { c: '#F4F5F7', zool: '#C9CED8', accent: '#DCE0E8' },
  zwart: { c: '#23262F', zool: '#15171C', accent: '#3A3F4D' },
  bruin: { c: '#7A4A2A', zool: '#3A2A1E', accent: '#8C5A36' },
  groen: { c: '#2F5A3E', zool: '#F4F5F7', accent: '#F4F5F7' },
  rood: { c: '#C8372D', zool: '#F4F5F7', accent: '#F4F5F7' },
  geel: { c: '#E8B92A', zool: '#F4F5F7', accent: '#C99A1E' },
  canvas: { c: '#23262F', zool: '#F4F5F7', accent: '#F4F5F7', neus: '#F4F5F7' },
  streep: { c: '#F4F5F7', zool: '#9A7350', accent: '#23262F', strepen: true },
  botten: { c: '#6B4A30', zool: '#3A2A1E', accent: '#5A3D27', hoog: 6 },
};

// ── De maten ──────────────────────────────────────────────────────────────

const DX = 40;
const DY = 30;
const DZ = 86;
const clampStep = (n: number, max: number) => Math.max(0, Math.min(max, Math.round(Number.isFinite(n) ? n : 0)));

export type Head = {
  cx: number;
  cy: number;
  hx0: number;
  hx1: number;
  hy0: number;
  hy1: number;
  hz0: number;
  hz1: number;
  hf: number;
  ez: number;
  mx: number;
  my: number;
  mz: number;
  isHoofd: (x: number, y: number, z: number) => boolean;
};
export type Body = {
  x0: number;
  x1: number;
  yb: number;
  yf: number;
  zT0: number;
  zT1: number;
  zb: number;
  cx: number;
  cy: number;
  tw: number;
  armen: number[][];
  zA0: number;
  zA1: number;
  ay0: number;
  ay1: number;
  se: number;
  ly0: number;
  ly1: number;
  legs: number[][];
  /** Waar elke hand is: 0 rechts, 1 links. */
  handen: Grip[];
  skin: string;
};
/** Een hand als doos: x, y en z van tot (zonder het einde). */
export type Grip = { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number; mx: number; my: number };

/**
 * Hoe een figuur staat, voor de groepsfoto (december 2026): wie in een koppel staat
 * (`holdsHandWith` in het contract), houdt met `hold` de hand van de ander vast. Die arm
 * hangt dan schuin naar buiten, `reach` blokjes ver, met de hand een blokje verder; `lift`
 * heft de hand zoveel blokjes, zodat een kleinere de hand van een grotere haalt.
 */
export type Pose = { hold?: 0 | 1; reach?: number; lift?: number };

/** De figuur als blokjes. `grond`: met een stukje gras eronder. */
export function buildFigure(look: AppStudyLook, grond = false, pose: Pose = {}): Grid {
  const v = new Grid(DX, DY, DZ);
  const cx = 20;
  const cy = 15;
  const zb = grond ? 2 : 0;
  if (grond) {
    v.box(0, 0, 0, DX, DY, 1, '#A4A9B7');
    v.box(0, 0, 1, DX, DY, 2, (x, y) => (h3(x, y, 1) % 7 === 0 ? '#6FA44E' : '#7DB35A'));
  }
  const height = clampStep(look.height, 3);
  const build = clampStep(look.build, 3);
  const muscles = clampStep(look.muscles, 2);
  const skin = SKINS[clampStep(look.skin, 9)];
  const skinD = shade(skin, 0.88);
  const hair = HAIR[look.hairColor] ?? HAIR.bruin;
  const top: Top = TOPS[look.top] ?? TOPS_MEER[look.top] ?? TOPS.tshirt_wit;
  const bottom: Bottom = top.broek ? { c: top.broek } : (BOTTOMS[look.bottom] ?? ONDER[look.bottom] ?? BOTTOMS.jeans);
  const shoe: Shoe = SHOES[look.shoes] ?? SCHOENEN[look.shoes] ?? SHOES.wit;
  const vrouw = look.body === 'vrouw';
  const man = look.body === 'man';

  const legH = [14, 16, 18, 20][height];
  const torH = [14, 15, 16, 18][height];
  const tw = [10, 12, 14, 16][build];
  const td = [6, 7, 8, 10][build];
  const x0 = cx - tw / 2;
  const x1 = cx + tw / 2;
  const yb = cy - Math.floor(td / 2);
  const yf = yb + td;
  const zT0 = zb + 2 + legH;
  const zT1 = zT0 + torH;
  const lw = (tw - 2) / 2;
  const legD = td >= 8 ? 6 : 5;
  const ly0 = cy - 2;
  const ly1 = ly0 + legD;
  const legs = [
    [x0, x0 + lw],
    [x1 - lw, x1],
  ];
  const topc: Fn = (x, y, z) => top.c(x, y, z);

  // Benen, broek en schoenen.
  const bloot = bottom.kort ? zb + 2 + Math.round(legH * 0.5) : bottom.rok ? zb + 2 + Math.round(legH * 0.45) : -1;
  const sh = shoe.hoog ?? 3;
  legs.forEach((l, i) => {
    v.box(l[0], ly0, zb, l[1], ly1, zT0, (x, y, z) => {
      if (z < bloot) return y === ly1 - 1 && x === l[0] + 1 ? skinD : skin;
      const buiten = i === 0 ? x === l[0] : x === l[1] - 1;
      if (bottom.streep && buiten && (y === ly0 + 2 || y === ly0 + 3)) return bottom.streep;
      if (bottom.naad && buiten) return bottom.naad;
      if (bottom.boord && z < zb + 4) return shade(bottom.c(x, y, z) ?? '#000000', 0.85);
      return bottom.c(x, y, z);
    });
    for (let x = l[0]; x < l[1]; x++)
      for (let y = ly0 - 1; y < ly1 + 2; y++)
        for (let z = zb; z < zb + sh; z++) {
          if (y >= ly1 && z > zb + 1) continue;
          if (y === ly1 + 1 && (x === l[0] || x === l[1] - 1) && z > zb) continue;
          let c = z === zb ? shoe.zool : shoe.c;
          if (z === zb + 1 && y >= ly1) c = shoe.neus ?? shoe.accent;
          if (z === zb + 2 && y >= ly0 + 2 && y < ly1 && (x + y) % 2 === 0 && !shoe.hoog && !shoe.strepen) c = shoe.accent;
          if (shoe.hoog && z > zb + 2 && y === ly1 - 1 && x === Math.floor((l[0] + l[1]) / 2) && z % 2) c = '#E3D3AE';
          v.p(x, y, z, c);
        }
    const bx = i === 0 ? l[0] : l[1] - 1;
    if (shoe.strepen) {
      for (const sy of [ly0 + 1, ly0 + 2, ly0 + 3]) v.p(bx, sy, zb + 1 + ((sy - ly0) % 2), shoe.accent);
      v.p(bx, ly0 + 2, zb + 2, shoe.accent);
    } else if (!shoe.hoog) {
      v.p(bx, ly0 + 2, zb + 1, shoe.accent);
      v.p(bx, ly0 + 3, zb + 1, shoe.accent);
      v.p(bx, ly0 + 1, zb + 2, shoe.accent);
    }
    // Een wijde broek: de onderste helft een blokje breder naar buiten en naar voren, over de schoen.
    if (bottom.wijd) {
      const half = zb + 2 + Math.round(legH * 0.55);
      for (let z = zb + 2; z < half; z++) {
        const ox = i === 0 ? l[0] - 1 : l[1];
        for (let y = ly0; y < ly1; y++) v.p(ox, y, z, bottom.c);
        for (let x = l[0]; x < l[1]; x++) v.p(x, ly1, z, bottom.c);
        if (z < zb + 2 + Math.round(legH * 0.3)) for (let x = l[0]; x < l[1]; x++) v.p(x, ly0 - 1, z, bottom.c);
      }
    }
  });

  // Romp. Een man heeft brede, rechte schouders en geen taille; een vrouw smallere,
  // afhangende schouders, een taille, heupen en een boezem. Neutraal zit ertussen.
  const se = man ? [2, 2, 3][muscles] : vrouw ? 0 : [0, 1, 2][muscles];
  const seRows = man ? [5, 6, 7][muscles] : [0, 3, 5][muscles];
  const taille = build >= 3 ? 1 : 2;
  const tEind = torH - 8;
  const rand = (t: number) => {
    if (!vrouw) return look.body === 'neutraal' && t >= 4 && t <= tEind && !top.los ? -1 : 0;
    if (top.los) return 0;
    if (t <= 1) return 1;
    if (t === 2) return 0;
    if (t >= 3 && t <= tEind) return t === 3 || t === tEind ? -taille + 1 : -taille;
    if (t >= torH - 1) return -2;
    if (t >= torH - 2) return -1;
    return 0;
  };
  for (let z = zT0; z < zT1; z++) {
    const m = rand(z - zT0);
    for (let x = x0 - m; x < x1 + m; x++)
      for (let y = yb; y < yf; y++) {
        const ex = Math.min(x - (x0 - m), x1 + m - 1 - x);
        const rug = y === yb || y === yf - 1;
        if (z === zT1 - 1 && (ex === 0 || rug)) continue;
        if (m > 0 && ex === 0 && rug) continue;
        v.p(x, y, z, topc);
      }
  }
  if (se) {
    v.box(x0 - se, yb + 1, zT1 - 1 - seRows, x0, yf - 1, zT1 - 1, topc);
    v.box(x1, yb + 1, zT1 - 1 - seRows, x1 + se, yf - 1, zT1 - 1, topc);
    if (man) {
      v.box(x0 - se, yb + 1, zT1 - 1, x0 + 1, yf - 1, zT1, topc);
      v.box(x1 - 1, yb + 1, zT1 - 1, x1 + se, yf - 1, zT1, topc);
    }
  }
  if (vrouw) {
    v.box(cx - 4, yb - 1, zT0, cx + 4, yb, zT0 + 3, topc);
    for (let x = cx - 4; x < cx + 4; x++)
      for (let z = zT1 - 8; z < zT1 - 3; z++) {
        const hoek = (x === cx - 4 || x === cx + 3) && (z === zT1 - 8 || z === zT1 - 4);
        if (!hoek) v.p(x, yf, z, topc);
        const bx = x < cx ? x - (cx - 3) : x - (cx + 2);
        if (Math.abs(bx + 0.5) <= 1.6 && z >= zT1 - 7 && z <= zT1 - 5) v.p(x, yf + 1, z, topc);
      }
  }
  if (muscles === 2 && man) v.box(cx - 5, yf, zT1 - 7, cx + 5, yf + 1, zT1 - 3, topc);
  if (muscles >= 1 && man) {
    for (let x = cx - 4; x < cx + 4; x++) {
      v.p(x, yf - 1 + (muscles === 2 ? 1 : 0), zT1 - 8, (x2, y2, z2) => shade(topc(x2, y2, z2) ?? '#000000', 0.9));
    }
  }
  if (build === 2) v.box(cx - 3, yf, zT0 + 2, cx + 3, yf + 1, zT0 + 6, topc);
  if (build === 3) {
    v.box(cx - 5, yf, zT0 + 1, cx + 5, yf + 1, zT0 + 9, topc);
    v.box(cx - 4, yf + 1, zT0 + 3, cx + 4, yf + 2, zT0 + 7, topc);
  }
  const broekc: Fn = (x, y, z) => bottom.c(x, y, z);
  if (bottom.rok) {
    for (let z = bloot; z <= zT0 + 1; z++) {
      const w = Math.floor((zT0 + 1 - z) / 3) + (vrouw ? 1 : 0);
      v.box(x0 - w, ly0 - 1 - w, z, x1 + w, ly1 + w, z + 1, broekc);
    }
  } else if (!top.broek) {
    v.verf(x0 - 1, yb - 1, zT0, x1 + 1, yf + 1, zT0 + 1, (x, y, z) => shade(bottom.c(x, y, z) ?? '#000000', 0.92));
    if (vrouw) {
      for (let z = zT0 + 1; z < zT0 + 3; z++) {
        v.verf(x0 - 1, yb - 1, z, x1 + 1, yf + 1, z + 1, (x, y, zz) => (x < x0 || x >= x1 || y < yb ? bottom.c(x, y, zz) : v.g(x, y, zz)));
      }
    }
  }

  // Armen: bij een vrouw dunner en los van de taille, bij een man dikker.
  const aw = vrouw ? (build >= 2 ? 3 : 2) : build === 0 ? 3 : 4;
  const ad = vrouw ? 3 : muscles === 2 ? 5 : 4;
  const zA0 = zT0 - 5;
  const zA1 = zT1 - (vrouw ? 2 : 1);
  const ay0 = cy - 2;
  const ay1 = ay0 + ad;
  const armen = vrouw
    ? [
        [x0 - 1 - aw, x0 - 1],
        [x1 + 1, x1 + 1 + aw],
      ]
    : [
        [x0 - se - aw, x0 - se],
        [x1 + se, x1 + se + aw],
      ];
  if (vrouw) {
    v.box(x0 - 2, ay0, zT1 - 4, x0 + 1, ay1, zT1 - 2, topc);
    v.box(x1 - 1, ay0, zT1 - 4, x1 + 2, ay1, zT1 - 2, topc);
  }
  const mouwTot = top.mouw === 'lang' ? zA0 + 3 : top.mouw === 'kort' ? zA1 - 6 : zA1 + 2;
  const mouw: Fn = (x, y, z) => {
    if (z < mouwTot) return z < zA0 + 3 && y === ay1 - 1 && z === zA0 ? skinD : skin;
    const c = top.mouwc ?? topc(x, y, z) ?? '#000000';
    return z === mouwTot && top.mouw === 'lang' ? shade(c, 0.86) : c;
  };
  // Wie iets vasthoudt, buigt die arm: de onderarm wijst naar voren en het ding zit in de
  // vuist. Een hangende arm met iets ervoor zag eruit alsof het ernaast zweefde.
  const extras = new Set(look.extras ?? []);
  const buig = [0, 1].map((i) => pose.hold !== i && Object.keys(HAND).some((k) => extras.has(k) && !HANGT.has(k) && kant(k) === i));
  const handen: Grip[] = [];
  armen.forEach((a, i) => {
    if (buig[i]) {
      const zE = zA1 - 9;
      const yE = ay0 + ad + 5;
      const lang = top.mouw === 'lang';
      v.box(a[0], ay0, zE, a[1], ay1, zA1, mouw);
      v.p(i === 0 ? a[0] : a[1] - 1, ay0, zA1 - 1, null);
      v.box(a[0], ay0, zE - 3, a[1], yE, zE, (x, y, z) => {
        if (y >= yE - 3) return z === zE - 3 ? skinD : skin;
        if (!lang) return skin;
        const c = top.mouwc ?? topc(x, y, z) ?? '#000000';
        return y === yE - 4 ? shade(c, 0.86) : c;
      });
      for (let x = a[0]; x < a[1]; x++) v.p(x, ay0, zE - 3, null);
      if (muscles === 2) {
        const bx = i === 0 ? a[0] - 1 : a[1];
        v.box(bx, ay0 + 1, zA1 - 7, bx + 1, ay1 - 1, zA1 - 2, mouw);
      }
      handen[i] = { x0: a[0], x1: a[1], y0: yE - 3, y1: yE, z0: zE - 3, z1: zE, mx: (a[0] + a[1]) / 2, my: yE - 1.5 };
      return;
    }
    handen[i] = { x0: a[0], x1: a[1], y0: ay0, y1: ay1, z0: zA0, z1: zA0 + 3, mx: (a[0] + a[1]) / 2, my: (ay0 + ay1) / 2 };
    if (pose.hold === i) {
      // Een hand vasthouden: per laag een stukje verder naar buiten, onderaan het verst.
      const dir = i === 0 ? -1 : 1;
      const reach = pose.reach ?? 3;
      const zH = zA0 + (pose.lift ?? 0);
      const span = Math.max(1, zA1 - 1 - zH);
      for (let z = zH; z < zA1; z++) {
        const off = Math.round(Math.pow((zA1 - 1 - z) / span, 1.25) * reach) * dir;
        v.box(a[0] + off, ay0, z, a[1] + off, ay1, z + 1, mouw);
      }
      const hx = i === 0 ? a[0] - reach - 1 : a[1] + reach;
      v.box(hx, ay0 + 1, zH, hx + 1, ay1, zH + 3, skin);
      return;
    }
    v.box(a[0], ay0, zA0, a[1], ay1, zA1, mouw);
    v.p(i === 0 ? a[0] : a[1] - 1, ay0, zA1 - 1, null);
    if (muscles === 2) {
      const bx = i === 0 ? a[0] - 1 : a[1];
      v.box(bx, ay0 + 1, zA1 - 7, bx + 1, ay1 - 1, zA1 - 2, mouw);
    }
  });

  // Hals en hoofd.
  if (vrouw) v.box(cx - 1, cy - 2, zT1 - 1, cx + 2, cy + 1, zT1 + 2, skinD);
  else v.box(cx - 2, cy - 2, zT1 - 1, cx + 2, cy + 2, zT1 + 2, skinD);
  const hoofd = new Uint8Array(DX * DY * DZ);
  const hz0 = zT1 + 2;
  const H: Head = {
    cx,
    cy,
    hx0: cx - 7,
    hx1: cx + 7,
    hy0: cy - 6,
    hy1: cy + 6,
    hz0,
    hz1: hz0 + 14,
    hf: cy + 5,
    ez: hz0 + 6,
    mx: cx,
    my: cy,
    mz: hz0 + 7,
    isHoofd: (x, y, z) => v.ok(x, y, z) && hoofd[v.i(x, y, z)] === 1,
  };
  const jaw = clampStep(look.jaw, 2);
  const kaak = [
    [3, 2, 1, 1],
    [2, 1, 0, 0],
    [0, 0, 0, 0],
  ][jaw];
  for (let x = H.hx0; x < H.hx1; x++)
    for (let y = H.hy0; y < H.hy1; y++)
      for (let z = H.hz0; z < H.hz1; z++) {
        const d = rond(x + 0.5, y + 0.5, z + 0.5, H, 2.5);
        if (d >= 0) continue;
        const ex = Math.min(x - H.hx0, H.hx1 - 1 - x);
        const r = z - H.hz0;
        if (r < 4 && ex < kaak[r] + 1 && d > -1.2 - (3 - r) * 0.2 && jaw < 2) continue;
        hoofd[v.i(x, y, z)] = 1;
        v.p(x, y, z, skin);
      }
  gezicht(v, look, H, skin, hair, vrouw);
  // Een hoofddeksel uit `stukken/` dat zelf haar weghaalt, moet weten welke blokjes haar en
  // baard zijn, en niet enkel hun kleur: een rugzak of een kap kan dezelfde kleur hebben.
  const sporen = look.head && HOEDEN[look.head] ? { voor: v.a.slice(), haar: [] as Color[], baard: [] as Color[] } : null;
  haar(v, look.hair, hair, skin, H, zT1, zb);
  afronden(v, H, look.hair);
  if (sporen) sporen.haar = v.a.slice();
  baard(v, look.beard, hair, skin, H);
  if (sporen) sporen.baard = v.a.slice();

  const R: Body = { x0, x1, yb, yf, zT0, zT1, zb, cx, cy, tw, armen, zA0, zA1, ay0, ay1, se, ly0, ly1, legs, handen, skin };
  deco(v, top.deco, R, H, topc);

  // Wat `stukken/` erbij tekent: een bovenstuk, een broek of schoenen met meer dan een kleur.
  const kit: BodyKit = { v, H, R, look, skin, vrouw, man, topc, F: (x, z, c) => v.voor(x, z, yb - 1, yf + 3, c), h3, mix, shade, logo };
  top.teken?.(kit);
  if (!top.broek) bottom.teken?.(kit);
  shoe.teken?.(kit);

  if (extras.has('rugzak')) rugzak(v, R);
  if (extras.has('koker')) koker(v, R);
  if (extras.has('sjaal')) sjaal(v, R);
  if (extras.has('das')) das(v, R);
  if (extras.has('stethoscoop')) stethoscoop(v, R);
  if (extras.has('slinger')) slinger(v, R);
  for (const key of Object.keys(LINTEN)) if (extras.has(key)) lint(v, R, LINTEN[key]);
  for (const [key, draw] of Object.entries(HAND)) {
    // Wie een hand vasthoudt, heeft daar niets anders in.
    if (pose.hold !== undefined && pose.hold === kant(key)) continue;
    if (!extras.has(key)) continue;
    const h = R.handen[kant(key)];
    draw(v, h, R);
    // De vingers om wat erin zit.
    if (!SCHOOT.has(key)) v.box(h.x0, h.y0, h.z0, h.x1, h.y1, h.z1, (_x, _y, z) => (z === h.z0 ? shade(R.skin, 0.88) : R.skin));
  }
  if (extras.has('robotje')) robotje(v, R);
  if (extras.has('oorringen')) oorringen(v, H);
  // De extra's uit `stukken/extra.ts`, in hun eigen volgorde (eerst wat op de huid zit).
  for (const [key, extra] of Object.entries(EXTRAS)) if (extras.has(key)) extra.teken(kit);
  if (look.glasses) bril(v, H, look.glasses, look, skin);
  hoed(v, look.head, H, sporen);
  v.meta = { zT0, zT1, hz0: H.hz0, hz1: H.hz1, zb };
  return v;
}

/** Afstand tot een afgeronde doos rond het hoofd: negatief erbinnen. */
function rond(px: number, py: number, pz: number, H: Head, r: number) {
  const qx = Math.abs(px - H.mx) - (7 - r);
  const qy = Math.abs(py - H.my) - (6 - r);
  const qz = Math.abs(pz - H.mz) - (7 - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  const oz = Math.max(qz, 0);
  return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - r;
}

// ── Het gezicht ───────────────────────────────────────────────────────────

function gezicht(v: Grid, look: AppStudyLook, H: Head, skin: string, hair: string, vrouw: boolean) {
  const { cx, hf: f, hz0: z0, ez } = H;
  const oog = EYES[look.eyes] ?? EYES.bruin;
  const lip = vrouw ? mix(skin, '#C2475A', 0.55) : mix(skin, '#9A3E36', 0.42);
  const lip2 = vrouw ? mix(skin, '#D9707E', 0.4) : null;
  const schaduw = shade(skin, 0.8);
  const lash = '#1B1F2A';
  // Ogen: wit aan de buitenkant, de iris 2 x 2, de pupil erin.
  for (const [ex, side] of [
    [cx - 5, 1],
    [cx + 2, -1],
  ]) {
    const wit = side > 0 ? ex : ex + 2;
    const iris = side > 0 ? ex + 1 : ex;
    v.p(wit, f, ez, K.wit);
    v.p(wit, f, ez + 1, K.wit);
    v.box(iris, f, ez, iris + 2, f + 1, ez + 2, oog);
    v.p(side > 0 ? iris + 1 : iris, f, ez + 1, '#14161C');
    if (vrouw) {
      // Wimpers: een lijn boven het oog en een vleugel naar buiten. Achter een bril valt de
      // vleugel weg: die stak boven het montuur uit, en met de lijn erbij werd de bovenrand een
      // dikke zwarte balk (16 december 2026, "ik ben precies een brilsmurf").
      for (let lx = ex; lx < ex + 3; lx++) v.p(lx, f, ez + 2, lash);
      if (!look.glasses) {
        const ox = side > 0 ? ex - 1 : ex + 3;
        v.voor(ox, ez + 2, H.hy0, f + 1, lash);
        v.voor(ox, ez + 1, H.hy0, f + 1, lash);
        v.voor(side > 0 ? ex - 2 : ex + 4, ez + 3, H.hy0, f + 1, lash);
      }
      v.p(side > 0 ? ex : ex + 2, f, ez - 1, mix(skin, '#E58A92', 0.25));
    }
  }
  // Wenkbrauwen.
  let bc = look.hair === 'kaal' || look.hairColor === 'wit' || look.hairColor === 'grijs' ? shade(hair, 0.7) : shade(hair, 0.78);
  if (['vtkgeel', 'vtkblauw', 'roze', 'groen', 'paars'].includes(look.hairColor)) bc = '#3A271B';
  if (['blond', 'lichtblond', 'asblond'].includes(look.hairColor)) bc = shade(hair, 0.62);
  const brow = (x: number, z: number) => v.voor(x, z, H.hy0, f + 1, bc);
  const dik = clampStep(look.brows, 2);
  [
    [cx - 6, cx - 2],
    [cx + 2, cx + 6],
  ].forEach((b, i) => {
    for (let x = b[0]; x < b[1]; x++) {
      const buiten = i === 0 ? x === b[0] : x === b[1] - 1;
      const binnen = i === 0 ? x === b[1] - 1 : x === b[0];
      if (vrouw) {
        // Dunner en gebogen: het midden hoger.
        const zb2 = buiten || binnen ? ez + 3 : ez + 4;
        if (dik === 0 && binnen) continue;
        brow(x, zb2);
        if (dik === 2 && !buiten && !binnen) brow(x, zb2 + 1);
        continue;
      }
      if (dik === 0 && buiten) continue;
      brow(x, ez + 3);
      if (dik >= 1 && !buiten) brow(x, ez + 4);
    }
    if (!vrouw && dik === 2) brow(i === 0 ? b[1] : b[0] - 1, ez + 3);
  });
  // Neus: in pixelart een schaduw en geen blok. Eén blokje vooruit in de huidskleur, voor
  // wie schuin kijkt, en rechts onder de punt een donkerder pixel: het licht komt van links.
  const n = clampStep(look.nose, 2);
  v.box(cx - 1, f + 1, z0 + 5, cx, f + 2, z0 + (n === 2 ? 7 : 6), skin);
  v.p(cx, f, z0 + 4, shade(skin, 0.8));
  if (n >= 1) v.p(cx, f, z0 + 5, shade(skin, 0.9));
  if (n === 2) v.p(cx - 1, f, z0 + 4, shade(skin, 0.9));
  // Mond.
  const m = clampStep(look.mouth, 2);
  if (lip2) {
    for (let x = cx - 2; x < cx + 2; x++) v.p(x, f, z0 + 1, lip2);
    v.p(cx - 1, f, z0 + 3, lip2);
    v.p(cx, f, z0 + 3, lip2);
  }
  if (m === 0) for (let x = cx - 2; x < cx + 2; x++) v.p(x, f, z0 + 2, lip);
  if (m === 1) {
    for (let x = cx - 2; x < cx + 2; x++) v.p(x, f, z0 + 2, lip);
    v.p(cx - 3, f, z0 + 3, lip);
    v.p(cx + 2, f, z0 + 3, lip);
  }
  if (m === 2) {
    for (let x = cx - 2; x < cx + 2; x++) {
      v.p(x, f, z0 + 2, K.wit);
      v.p(x, f, z0 + 1, '#6E2C28');
    }
    v.p(cx - 3, f, z0 + 2, lip);
    v.p(cx + 2, f, z0 + 2, lip);
    v.p(cx - 3, f, z0 + 3, lip);
    v.p(cx + 2, f, z0 + 3, lip);
  }
  if (vrouw) {
    v.p(cx - 5, f, z0 + 4, mix(skin, '#E58A92', 0.3));
    v.p(cx + 4, f, z0 + 4, mix(skin, '#E58A92', 0.3));
  }
  // Sproeten.
  const sp = mix(skin, '#8A4A2A', 0.45);
  const fr = clampStep(look.freckles, 2);
  if (fr >= 1) for (const [dx, dz] of [[-5, 4], [-3, 5], [2, 5], [4, 4]]) v.p(cx + dx, f, z0 + dz, sp);
  if (fr >= 2) for (const [dx, dz] of [[-6, 5], [-4, 4], [-2, 6], [1, 6], [3, 4], [5, 5], [-1, 7]]) v.p(cx + dx, f, z0 + dz, sp);
  // Oren.
  for (const ox of [H.hx0 - 1, H.hx1]) {
    v.box(ox, H.cy - 1, z0 + 4, ox + 1, H.cy + 2, z0 + 9, skin);
    v.p(ox, H.cy + 1, z0 + 6, schaduw);
    v.p(ox, H.cy + 1, z0 + 7, schaduw);
  }
}

// ── Haar: een schil rond het hoofd, met per kant hoe ver ze reikt ─────────

export type Thick = number | ((x: number, y: number, z: number) => number);
export type Shell = {
  top: Thick;
  zij: Thick;
  rug: Thick;
  voor?: Thick;
  pony: (fx: number, r: number) => number;
  slaap: (fy: number, fx: number) => number;
  nek: (fx: number) => number;
  boven?: (fx: number, fy: number, r: number) => boolean;
  onder?: boolean;
  ruw?: boolean;
};
export type Region = 'top' | 'voor' | 'zij' | 'rug';
export type HairPaint = (x: number, y: number, z: number, d: number, reg: Region) => Color;

function schil(v: Grid, H: Head, s: Shell, kleur: HairPaint) {
  const num = (q: Thick | undefined) => (typeof q === 'number' ? q : q ? 5 : 0);
  const T = Math.max(num(s.top), num(s.zij), num(s.rug), num(s.voor)) + 2;
  for (let x = H.hx0 - T; x < H.hx1 + T; x++)
    for (let y = H.hy0 - T; y < H.hy1 + T; y++)
      for (let z = H.hz0 - 3; z < H.hz1 + T; z++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const pz = z + 0.5;
        let d = rond(px, py, pz, H, 2.5);
        const inHead = H.isHoofd(x, y, z);
        if (inHead && d < -1.3) continue;
        if (!inHead && d < 0) d = 0.3;
        // Welke kant: boven, voor, achter of opzij.
        const nx = (px - H.mx) / 7;
        const ny = (py - H.my) / 6;
        const nz = (pz - H.mz) / 7;
        let reg: Region;
        if (nz > 0.45 && nz >= Math.max(Math.abs(nx), Math.abs(ny)) * 0.85) reg = 'top';
        else if (ny > 0 && ny >= Math.abs(nx)) reg = 'voor';
        else if (ny < 0 && -ny >= Math.abs(nx) * 0.9) reg = 'rug';
        else reg = 'zij';
        if (!inHead) {
          if (z < H.hz0 && !s.onder) continue;
          let dik = reg === 'top' ? s.top : reg === 'zij' ? s.zij : reg === 'rug' ? s.rug : (s.voor ?? 0);
          if (typeof dik === 'function') dik = dik(x, y, z);
          const ruis = s.ruw ? ((h3(x, y, z) % 3) - 1) * 0.45 : h3(x, y, z) % 5 === 0 ? -0.3 : 0;
          if (d > dik + 0.2 + ruis) continue;
        }
        const r = z - H.hz0;
        const fx = x - H.cx + 0.5;
        const fy = y - H.hy0;
        const dekt =
          reg === 'top'
            ? s.boven
              ? s.boven(fx, fy, r)
              : true
            : reg === 'voor'
              ? r >= s.pony(fx, r)
              : reg === 'zij'
                ? r >= s.slaap(fy, fx)
                : r >= s.nek(fx);
        if (!dekt) continue;
        v.p(x, y, z, kleur(x, y, z, Math.max(0, d), reg));
      }
}

/**
 * Wat een kapsel uit `stukken/haar.ts` meekrijgt: het hoofd, de kleuren en de penselen van
 * `haar`, `schil` om een schil te leggen, en `basis` om op een kapsel van hier verder te bouwen.
 * Zo hoeft dat bestand niets van hier in te laden, en is er geen kring tussen de twee.
 */
export type HairKit = {
  v: Grid;
  H: Head;
  /** De kleur van het haar, donkerder en lichter. */
  c: string;
  c2: string;
  c3: string;
  skin: string;
  /** De bovenkant van de romp (de schouders) en de grond. */
  zT1: number;
  zb: number;
  kleur: HairPaint;
  krul: HairPaint;
  kortgeknipt: HairPaint;
  kort: (fy: number) => number;
  vast: (n: number) => () => number;
  schil: (s: Shell, kleur: HairPaint) => void;
  /** Een kapsel van hier tekenen, eventueel in een andere kleur. */
  basis: (stijl: string, kleur?: string) => void;
  h3: (x: number, y: number, z: number) => number;
  mix: typeof mix;
  shade: typeof shade;
};

function haar(v: Grid, stijl: string, c: string, skin: string, H: Head, zT1: number, zb: number) {
  const { cx, hx0, hx1, hy0, hy1, hz0, hz1 } = H;
  if (stijl === 'kaal') {
    v.p(cx + 2, H.cy + 1, hz1 - 1, shade(skin, 1.1));
    v.p(cx + 3, H.cy + 1, hz1 - 1, shade(skin, 1.06));
    return;
  }
  const c2 = shade(c, 0.8);
  const c3 = shade(c, 1.14);
  // Korte strengen langs de zijkant en de pony, bovenop enkel wat glans: willekeurige
  // ruis leest op deze schaal als vuil.
  const kleur: HairPaint = (x, y, z, _d, reg) => {
    const h = h3(x, y, z);
    if (reg === 'top' || z >= hz1 - 1) return h % 7 === 0 ? c3 : h % 13 === 0 ? c2 : c;
    if ((x * 5 + Math.floor((z + (x & 1)) / 2)) % 6 === 0) return c2;
    return h % 9 === 0 ? c3 : c;
  };
  const krul: HairPaint = (x, y, z) => {
    const h = h3(x, y, z) % 5;
    return h === 0 ? c2 : h === 1 ? c3 : h === 2 ? shade(c, 0.9) : c;
  };
  const kortgeknipt: HairPaint = (x, y, z) => (h3(x, y, z) % 2 ? mix(c, skin, 0.3) : mix(c, skin, 0.55));
  const kort = (fy: number) => (fy >= 11 ? 11 : fy >= 9 ? 7 : fy >= 4 ? 9 : 4);
  const vast = (n: number) => () => n;
  const meer = HAAR[stijl];
  if (meer) {
    meer({
      v,
      H,
      c,
      c2,
      c3,
      skin,
      zT1,
      zb,
      kleur,
      krul,
      kortgeknipt,
      kort,
      vast,
      schil: (s, k) => schil(v, H, s, k),
      basis: (ander, kleur2) => {
        haar(v, ander, kleur2 ?? c, skin, H, zT1, zb);
        afronden(v, H, ander);
      },
      h3,
      mix,
      shade,
    });
    return;
  }
  switch (stijl) {
    case 'buzz':
      schil(v, H, { top: 0, zij: 0, rug: 0, pony: vast(12), slaap: kort, nek: vast(3) }, (x, y, z) =>
        h3(x, y, z) % 2 ? mix(c, skin, 0.3) : mix(c, skin, 0.6),
      );
      return;
    case 'fade':
      schil(v, H, { top: 0, zij: 0, rug: 0, pony: vast(12), slaap: (fy) => (fy >= 4 ? 9 : 4), nek: vast(4) }, (x, y, z) =>
        mix(c, skin, (h3(x, y, z) % 2 ? 0.35 : 0.55) * (z < hz0 + 10 ? 1 : 0.4)),
      );
      // Bovenop langer, maar niet breder dan het hoofd: anders wordt het een pet.
      schil(
        v,
        H,
        { top: 2, zij: 0, rug: 0, voor: (_x, _y, z) => (z >= hz1 - 2 ? 1 : 0), pony: vast(12), slaap: vast(13), nek: vast(13), boven: (fx) => Math.abs(fx) < 5.5 },
        kleur,
      );
      return;
    case 'scheiding':
    case 'pixie': {
      // Zijscheiding, het haar opzij over het voorhoofd geveegd. Een pixie is korter in de nek en valt verder.
      const pixie = stijl === 'pixie';
      const deel = -3.5;
      schil(
        v,
        H,
        {
          top: (x) => {
            const fx = x - cx + 0.5;
            return Math.abs(fx - deel) < 1 ? 1 : fx > deel ? 3 : 2;
          },
          zij: 1,
          rug: 1,
          voor: (x, _y, z) => (x - cx + 0.5 > deel && z >= hz1 - (pixie ? 5 : 3) ? 1 : 0),
          pony: (fx) => (fx < deel ? 11 : Math.max(pixie ? 8 : 9, 11 - Math.round((fx - deel) / (pixie ? 3 : 4)))),
          slaap: pixie ? (fy) => (fy >= 9 ? 6 : fy >= 4 ? 7 : 5) : kort,
          nek: vast(pixie ? 3 : 4),
        },
        (x, y, z, d, reg) => (reg === 'top' && Math.abs(x - cx + 0.5 - deel) < 1 && d < 1 ? shade(c, 0.7) : kleur(x, y, z, d, reg)),
      );
      return;
    }
    case 'midden':
      schil(
        v,
        H,
        {
          top: (x) => (Math.abs(x - cx + 0.5) < 1 ? 1 : 2),
          zij: 1,
          rug: 1,
          voor: (x) => (Math.abs(x - cx + 0.5) > 3 ? 1 : 0),
          pony: (fx) => {
            const a = Math.abs(fx);
            return a < 2 ? 12 : a < 4 ? 11 : a < 6 ? 9 : 7;
          },
          slaap: (fy) => (fy >= 9 ? 7 : fy >= 4 ? 9 : 4),
          nek: vast(4),
        },
        kleur,
      );
      return;
    case 'kuif':
      schil(v, H, { top: 0, zij: 0, rug: 0, pony: vast(12), slaap: (fy) => (fy >= 4 ? 8 : 3), nek: vast(3) }, kortgeknipt);
      schil(
        v,
        H,
        {
          // Achteraan plat, naar voren opgezet, en enkel bovenop: de zijkanten blijven kort.
          top: (x, y) => {
            // Een heuvel: in het midden en vooraan het hoogst, en wat naar links opgezet.
            const fx = x - cx + 0.5;
            const hoog = 1 + ((y - hy0) / 11) * 3 + (fx > -4 && fx < 1 ? 0.6 : 0);
            return Math.max(1, Math.round(hoog * (1 - (fx / 6.5) ** 2 * 0.65)));
          },
          zij: 0,
          rug: 0,
          voor: (_x, _y, z) => (z >= hz1 - 1 ? 2 : 0),
          pony: vast(12),
          slaap: vast(13),
          nek: vast(13),
          boven: (fx) => Math.abs(fx) < 6,
        },
        kleur,
      );
      return;
    case 'krullen':
    case 'krullenlang': {
      const lang = stijl === 'krullenlang';
      schil(
        v,
        H,
        {
          top: 3,
          zij: lang ? 3 : 2,
          rug: 3,
          voor: 1,
          ruw: true,
          pony: (fx) => 10 + (Math.abs(Math.round(fx)) % 2),
          slaap: lang ? vast(0) : (fy) => (fy >= 4 ? 8 : 3),
          nek: vast(lang ? -2 : 2),
          onder: lang,
        },
        krul,
      );
      if (lang) {
        for (let x = hx0 - 3; x < hx1 + 3; x++)
          for (let y = hy0 - 3; y < hy1 - 3; y++)
            for (let z = zT1 - 6; z < hz0; z++) {
              const zijkant = x < hx0 || x >= hx1;
              const achter = y < hy0;
              if (!zijkant && !achter) continue;
              if (h3(x, y, z) % 4 === 0 && (x === hx0 - 3 || x === hx1 + 2 || y === hy0 - 3)) continue;
              if (zijkant && z < zT1 - 1 && y > hy0 + 4) continue;
              v.p(x, y, z, krul(x, y, z, 1, 'zij'));
            }
      }
      return;
    }
    case 'lang':
    case 'golvend':
    case 'halflang':
    case 'pony':
    case 'bob': {
      const golf = stijl === 'golvend';
      const pony = stijl === 'pony';
      const bob = stijl === 'bob';
      const eind = bob ? hz0 + 1 : stijl === 'halflang' ? zT1 - 2 : zT1 - 9;
      const licht = shade(c, 1.28);
      // Strengen in plaats van ruis: korte, verticale streepjes, bij golvend schuin.
      const streng: HairPaint = (x, y, z, _d, reg) => {
        // Bovenop zou een streepje per kolom een raster van stippen worden: daar enkel wat glans.
        if (reg === 'top' || z >= hz1 - 1) return h3(x, y, z) % 7 === 0 ? c3 : h3(x, y, z) % 13 === 0 ? c2 : c;
        const k = golf ? (x + Math.floor(z / 2) + (y & 1)) % 4 : (x * 5 + Math.floor((z + (x & 1)) / 3)) % 6;
        return k === 0 ? c2 : c;
      };
      const ponyRand = (fx: number) => {
        const a = Math.abs(fx);
        if (pony) return a > 5.5 ? 3 : 9;
        if (bob) return fx < -2 ? (a > 5.5 ? 3 : 11) : a > 5.5 ? 3 : 12 - Math.round((fx + 2) / 2.2);
        return a < 1 ? 13 : a < 3 ? 12 : a < 5 ? 11 : a < 6 ? 9 : 3;
      };
      schil(
        v,
        H,
        {
          top: 1,
          zij: 1,
          rug: bob ? 1 : 2,
          voor: (x, _y, z) => (z >= hz0 + 9 && (pony || bob || Math.abs(x - cx + 0.5) > 3) ? 1 : 0),
          onder: true,
          pony: ponyRand,
          slaap: vast(bob ? 1 : 0),
          nek: vast(bob ? 1 : -2),
        },
        streng,
      );
      // Langs het gezicht naar beneden: smal aan de slaap, breder naar de schouder, en
      // onder de schouder enkel achter de rug, zodat de trui vooraan zichtbaar blijft.
      const ybody = H.cy - 3;
      for (const s of [-1, 1]) {
        const at = (k: number) => (s < 0 ? hx0 - 1 - k : hx1 + k);
        for (let z = eind; z < hz0 + 7; z++) {
          const wave = golf ? (Math.floor(z / 2) % 2 === 0 ? 1 : 0) : 0;
          const breed = bob ? (z < hz0 + 2 ? 1 : 2) : z >= hz0 + 3 ? 1 : z >= zT1 ? 2 : 3;
          for (let k = 0; k < breed + wave; k++) {
            const x = at(k);
            const voorrand = z >= zT1 ? hy1 - 2 - k : ybody;
            for (let y = hy0 - 1; y < voorrand; y++) {
              if (z === eind && h3(x, y, z) % 2) continue;
              v.p(x, y, z, streng(x, y, z, 1, 'zij'));
            }
          }
        }
      }
      // De rug: een lap die in een zachte punt eindigt.
      if (!bob)
        for (let x = hx0 - 1; x < hx1 + 1; x++)
          for (let y = hy0 - 2; y < hy0 + 1; y++)
            for (let z = eind + Math.round(Math.abs(cx - 0.5 - x) / 3); z < hz0 + 2; z++) v.p(x, y, z, streng(x, y, z, 1, 'rug'));
      // Rond bovenaan in plaats van een doos: de hoeken van de schil eraf.
      for (let x = hx0 - 3; x < hx1 + 3; x++)
        for (let y = hy0 - 3; y < hy1 + 3; y++)
          for (let z = hz1 - 1; z < hz1 + 2; z++) {
            const a = Math.abs(x - cx + 0.5);
            if (H.isHoofd(x, y, z)) continue;
            if ((z >= hz1 && a >= 5.5) || (z === hz1 - 1 && a >= 6.5)) v.p(x, y, z, null);
          }
      // De scheiding in het midden, en een pony die recht geknipt is.
      if (!pony && !bob)
        for (let y = hy0; y < hy1 + 2; y++) for (let z = hz1 - 2; z < hz1 + 2; z++) for (const x of [cx - 1, cx]) if (v.g(x, y, z) && !H.isHoofd(x, y, z)) v.p(x, y, z, shade(c, 0.72));
      if (pony) for (let x = cx - 6; x < cx + 6; x++) v.voor(x, hz0 + 9, hy0, hy1 + 3, c2);
      // Een glans bovenaan, links en rechts van de scheiding, en een schaduw onder de pony.
      const huid = skin;
      for (let x = hx0; x < hx1; x++) {
        const fx = x - cx + 0.5;
        const a = Math.abs(fx);
        const zg = hz1 - (a > 4 ? 2 : 1);
        if (a >= 1.5 && a <= 5) {
          const y = v.voor(x, zg, hy0, hy1 + 3, () => null);
          if (y >= 0) v.p(x, y, zg, golf && a > 3.5 ? c : licht);
        }
        const r = Math.ceil(ponyRand(fx));
        if (r > 2 && r < 14) {
          const zs = hz0 + r - 1;
          for (let y = hy1 + 2; y >= hy0; y--) {
            const col = v.g(x, y, zs);
            if (!col) continue;
            if (col === huid) v.p(x, y, zs, shade(huid, 0.9));
            break;
          }
        }
      }
      return;
    }
    case 'staart':
    case 'knot':
      schil(
        v,
        H,
        { top: 1, zij: 1, rug: 1, pony: (fx) => (fx > 2 ? 10 : 11), slaap: (fy) => (fy >= 9 ? 7 : fy >= 4 ? 9 : 3), nek: vast(3) },
        kleur,
      );
      if (stijl === 'staart') {
        v.box(cx - 2, hy0 - 2, hz0 + 8, cx + 2, hy0, hz0 + 11, '#E79AA8');
        for (let z = hz0 - 10; z < hz0 + 9; z++) {
          const b = z < hz0 - 4 ? 1 : 2;
          v.box(cx - b, hy0 - 2 - (z > hz0 + 3 ? 1 : 0), z, cx + b, hy0 - 1, z + 1, kleur(cx, 1, z, 1, 'rug'));
          v.box(cx - b + 1, hy0 - 3, z, cx + b - 1, hy0 - 2, z + 1, c2);
        }
      } else {
        for (let x = cx - 4; x < cx + 4; x++)
          for (let y = H.cy - 6; y < H.cy + 1; y++)
            for (let z = hz1; z < hz1 + 6; z++) {
              const d = ((x + 0.5 - cx) / 3.6) ** 2 + ((y + 0.5 - (H.cy - 2.5)) / 3.4) ** 2 + ((z + 0.5 - (hz1 + 3)) / 2.8) ** 2;
              if (d <= 1) v.p(x, y, z, krul(x, y, z, 1, 'top'));
            }
      }
      return;
    case 'afro':
      schil(
        v,
        H,
        { top: 5, zij: 4, rug: 4, voor: 1, ruw: true, pony: vast(11), slaap: (fy) => (fy >= 10 ? 9 : 4), nek: vast(2) },
        krul,
      );
      return;
    case 'lokken': {
      // Dreadlocks, opgebonden: kort aan de zijkant, en bovenop een bos die omhoog en opzij valt.
      schil(v, H, { top: 0, zij: 0, rug: 0, pony: vast(12), slaap: (fy) => (fy >= 4 ? 8 : 3), nek: vast(3) }, kortgeknipt);
      const lok = (x: number, y: number, z: number) => (h3(x, y, z) % 3 === 0 ? c3 : (z + x) % 3 === 0 ? c2 : c);
      v.box(cx - 3, H.cy - 3, hz1 - 1, cx + 3, H.cy + 3, hz1 + 2, c2);
      const spots = [
        [0, 0, 8, 0, 0],
        [-2, -2, 7, -1, -1],
        [2, -2, 7, 1, -1],
        [-3, 1, 6, -2, 1],
        [3, 1, 6, 2, 1],
        [0, 3, 6, 0, 2],
        [-1, -3, 6, 0, -2],
        [-4, -1, 5, -3, 0],
        [4, -1, 5, 3, 0],
      ];
      for (const [sx, sy, len, dx, dy] of spots) {
        for (let k = 0; k < len; k++) {
          const t = k / len;
          const x = cx + sx + Math.round(dx * t * t * 2);
          const y = H.cy + sy + Math.round(dy * t * t * 2);
          const z = hz1 + 1 + k - (k > len - 3 ? Math.round((k - (len - 3)) * 0.6) : 0);
          v.box(x, y, z, x + 2, y + 2, z + 1, lok);
        }
      }
      return;
    }
    case 'vlechten':
      schil(v, H, { top: 1, zij: 1, rug: 1, pony: vast(11), slaap: (fy) => (fy >= 9 ? 8 : 4), nek: vast(2) }, (x, y, z) =>
        Math.abs(x - cx + 0.5) < 1 ? shade(c, 0.7) : kleur(x, y, z, 0, 'top'),
      );
      for (const bx of [hx0 - 1, hx1 - 1]) {
        for (let z = zT1 - 10; z < hz0 + 6; z++) {
          const off = z % 3 === 0 ? 1 : 0;
          v.box(bx + off, hy0 + 4, z, bx + off + 2, hy0 + 6, z + 1, z % 3 === 0 ? c2 : c);
        }
        v.box(bx, hy0 + 4, zT1 - 12, bx + 2, hy0 + 6, zT1 - 10, '#E79AA8');
      }
      return;
    case 'matje':
      schil(v, H, { top: 2, zij: 1, rug: 1, onder: true, pony: vast(11), slaap: kort, nek: vast(-1) }, kleur);
      v.box(hx0 + 1, hy0 - 2, zT1 - 5, hx1 - 1, hy0, hz0, (x, y, z) => (z === zT1 - 5 && h3(x, y, z) % 2 ? null : kleur(x, y, z, 1, 'rug')));
      return;
    case 'hanenkam':
      schil(v, H, { top: 0, zij: 0, rug: 0, pony: vast(12), slaap: (fy) => (fy >= 4 ? 8 : 4), nek: vast(4) }, (x, y, z) =>
        h3(x, y, z) % 2 ? mix(c, skin, 0.55) : mix(c, skin, 0.7),
      );
      // Een kam van vier breed aan de wortel, die naar boven smaller wordt, met punten.
      for (let y = hy0 - 1; y < hy1 + 1; y++) {
        const boog = Math.round(3 * Math.sin((Math.PI * (y - hy0 + 1.5)) / (hy1 - hy0 + 3)));
        const hh = 3 + boog + ((y - hy0) % 3 === 0 ? 1 : 0);
        for (let k = 0; k < hh; k++) {
          const half = k < 3 ? 2 : 1;
          v.box(cx - half, y, hz1 - 1 + k, cx + half, y + 1, hz1 + k, (x, yy, z) => (Math.abs(x - cx + 0.5) > 1 ? c2 : (z + yy) % 3 === 0 ? c3 : c));
        }
      }
      return;
    default:
      // `kort`, en alles wat deze app nog niet kent.
      // Een pony die niet als een liniaal geknipt is: hier en daar valt een lok lager.
      schil(
        v,
        H,
        { top: 2, zij: 1, rug: 1, voor: (_x, _y, z) => (z >= hz1 - 2 ? 1 : 0), pony: (fx) => ((Math.round(fx * 2) + 21) % 5 === 0 ? 10 : 11), slaap: kort, nek: vast(4) },
        kleur,
      );
  }
  void zb;
}

/**
 * Hoe dik een kapsel buiten het hoofd reikt en hoe rond het is: de schil volgt een doos met
 * afgeronde hoeken, en zonder dit wordt elk kapsel een helm of een pet. Een hogere exponent
 * is hoekiger. Lang haar rondt zichzelf af; een kam, lokken of een knot steken bewust uit.
 */
const ROND: Record<string, [number, number]> = {
  kort: [2.5, 3],
  buzz: [1, 3],
  fade: [2.5, 3],
  scheiding: [3.5, 3],
  pixie: [3.5, 3],
  midden: [2.5, 3],
  krullen: [3.5, 2.5],
  krullenlang: [3.5, 2.5],
  afro: [5.5, 2.2],
  matje: [2.5, 3],
};

function afronden(v: Grid, H: Head, stijl: string) {
  const [t, p] = ROND[stijl] ?? HAAR_ROND[stijl] ?? [0, 0];
  if (!t) return;
  for (let x = H.hx0 - 7; x < H.hx1 + 7; x++)
    for (let y = H.hy0 - 7; y < H.hy1 + 7; y++)
      for (let z = H.hz0 + 9; z < H.hz1 + 8; z++) {
        if (!v.g(x, y, z) || H.isHoofd(x, y, z)) continue;
        const ax = Math.abs(x + 0.5 - H.mx) / (7 + t);
        const ay = Math.abs(y + 0.5 - H.my) / (6 + t);
        const az = Math.abs(z + 0.5 - H.mz) / (7 + t);
        if (ax ** p + ay ** p + az ** p > 1) v.p(x, y, z, null);
      }
}

/**
 * Wat een baard uit `stukken/baard.ts` meekrijgt. `laag(rij0, rij1, zij, kleur, vrij)` legt
 * een laag op de huid van rij `rij0` tot `rij1` vanaf de kin (en opzij tot `zij` blokjes van
 * voren), behalve waar `vrij` (x, z) zegt, en laat de mond open: zo tekent `baard` hier
 * stoppels en een korte baard.
 */
export type BeardKit = {
  v: Grid;
  H: Head;
  c: string;
  skin: string;
  laag: (rij0: number, rij1: number, zij: number, kleur: Fn, vrij: (x: number, z: number) => boolean) => void;
  h3: (x: number, y: number, z: number) => number;
  mix: typeof mix;
  shade: typeof shade;
};

function baard(v: Grid, stijl: string | null, c: string, skin: string, H: Head) {
  if (!stijl) return;
  const { cx, hf: f, hz0: z0 } = H;
  const sproet = mix(skin, '#8A4A2A', 0.45);
  const mond = (x: number, z: number) => {
    const k = v.g(x, f, z);
    return Boolean(k && k !== skin && k !== shade(skin, 0.8) && k !== sproet);
  };
  const laag = (rij0: number, rij1: number, zij: number, kleur: Fn, vrij: (x: number, z: number) => boolean) => {
    for (let x = H.hx0; x < H.hx1; x++)
      for (let y = H.hy0; y < H.hy1; y++)
        for (let z = z0 + rij0; z < z0 + rij1; z++) {
          if (!H.isHoofd(x, y, z)) continue;
          const voor = !H.isHoofd(x, y + 1, z);
          const kant = !H.isHoofd(x - 1, y, z) || !H.isHoofd(x + 1, y, z) || !H.isHoofd(x, y, z - 1);
          if (!(voor || (kant && y >= H.hy1 - zij))) continue;
          if (voor && vrij(x, z)) continue;
          if (voor && z <= z0 + 4 && mond(x, z) && z !== z0 + 3) continue;
          v.p(x, y, z, kleur(x, y, z));
        }
  };
  const meer = BAARDEN[stijl];
  if (meer) {
    meer({ v, H, c, skin, laag, h3, mix, shade });
    return;
  }
  if (stijl === 'stoppels') {
    laag(0, 5, 6, (x, y, z) => (h3(x, y, z) % 2 ? mix(c, skin, 0.45) : skin), (x, z) => z === z0 + 4 && Math.abs(x - cx + 0.5) < 2);
    return;
  }
  if (stijl === 'snor' || stijl === 'sik') {
    for (let x = cx - 3; x < cx + 3; x++) v.p(x, f, z0 + 3, c);
    v.box(cx - 2, f + 1, z0 + 3, cx + 2, f + 2, z0 + 4, c);
    if (stijl === 'sik') {
      v.box(cx - 2, f, z0, cx + 2, f + 1, z0 + 2, c);
      v.box(cx - 1, f + 1, z0 - 1, cx + 1, f + 2, z0 + 1, shade(c, 0.85));
    }
    return;
  }
  const vol = stijl === 'vol';
  laag(0, 6, vol ? 7 : 6, (x, y, z) => (h3(x, y, z) % 4 === 0 ? shade(c, 0.82) : c), (x, z) => (z === z0 + 4 && Math.abs(x - cx + 0.5) < 2) || z === z0 + 5);
  for (let x = cx - 3; x < cx + 3; x++) v.p(x, f, z0 + 3, c);
  v.box(cx - 4, f - 4, z0 - 1, cx + 4, f + 1, z0, shade(c, 0.85));
  if (vol) {
    v.box(cx - 5, f + 1, z0 - 1, cx + 5, f + 2, z0 + 2, c);
    v.box(cx - 4, f - 1, z0 - 4, cx + 4, f + 2, z0 - 1, (x, y, z) => (z === z0 - 4 && h3(x, y, z) % 2 ? null : h3(x, y, z) % 4 ? c : shade(c, 0.82)));
    v.p(cx - 1, f + 1, z0 + 2, '#6E2C28');
    v.p(cx, f + 1, z0 + 2, '#6E2C28');
  }
}

// ── Wat op een bovenstuk staat ────────────────────────────────────────────

export type Front = (x: number, z: number, c: Paint) => number;

function deco(v: Grid, d: string | undefined, R: Body, H: Head, topc: Fn) {
  const { cx, yf, yb, zT0, zT1, x0, x1, cy } = R;
  const F: Front = (x, z, c) => v.voor(x, z, yb - 1, yf + 3, c);
  const base = topc(cx, cy, zT1 - 1) ?? '#000000';
  const hals = (c: string) => {
    for (let x = cx - 3; x < cx + 3; x++)
      for (let y = cy - 3; y < cy + 3; y++)
        if (v.g(x, y, zT1 - 1) && (x < cx - 2 || x >= cx + 2 || y < cy - 2 || y >= cy + 2)) v.p(x, y, zT1 - 1, c);
  };
  const kraag = (c: string) => {
    // Een hemdskraag: twee punten op de borst, en de kraag rond de hals.
    for (let z = zT1 - 3; z < zT1; z++) {
      const w = zT1 - 1 - z;
      F(cx - 3 + w, z, c);
      F(cx - 2 + w, z, c);
      F(cx + 2 - w, z, c);
      F(cx + 1 - w, z, c);
    }
    for (let x = cx - 3; x < cx + 3; x++)
      for (let y = cy - 3; y < cy + 3; y++) {
        if (x >= cx - 2 && x < cx + 2 && y >= cy - 2 && y < cy + 2) continue;
        if (y >= cy + 2 && x >= cx - 1 && x < cx + 1) continue;
        v.p(x, y, zT1, c);
      }
  };
  const knopen = (c: string, from = zT0 + 2) => {
    for (let z = from; z < zT1 - 3; z += 3) F(cx - 1, z, c);
  };
  const rits = (c: string, len: number) => {
    for (let z = zT1 - len; z < zT1; z++) F(cx - 1, z, c);
  };
  const hoodie = (hc: string) => {
    for (let x = cx - 5; x < cx + 5; x++)
      for (let y = H.hy0 - 1; y < cy - 1; y++)
        for (let z = zT1 - 2; z < zT1 + 3; z++) {
          const rr = ((x + 0.5 - cx) / 5.2) ** 2 + ((z - zT1) / 3.2) ** 2;
          if (rr <= 1 && !v.g(x, y, z)) v.p(x, y, z, shade(hc, h3(x, y, z) % 4 ? 0.95 : 0.88));
        }
    for (let x = cx - 4; x < cx + 4; x++)
      for (let z = zT0 + 2; z < zT0 + 7; z++) if (!(z === zT0 + 6 && (x === cx - 4 || x === cx + 3))) F(x, z, shade(hc, 0.88));
    for (const a of R.armen) v.verf(a[0], R.ay0, R.zA0 + 3, a[1], R.ay1, R.zA0 + 5, shade(hc, 0.86));
    v.verf(x0 - 2, yb - 1, zT0, x1 + 2, yf + 2, zT0 + 2, shade(hc, 0.86));
  };
  const plain = !d || ['vtkgeel', 'hoodie', 'hoodievtk', 'hacker', 'loop', 'kerst', 'prshirt', 'ruches', 'hesje'].includes(d);
  if (plain) hals(shade(base, 0.82));

  switch (d) {
    case 'vtkgeel':
      logo(F, cx, zT1 - 8, K.geel, true);
      break;
    case 'hoodie':
      hoodie(topc(cx, yb, zT1 - 2) ?? base);
      for (let z = zT1 - 5; z < zT1 - 1; z++) {
        F(cx - 2, z, K.wit);
        F(cx + 1, z, K.wit);
      }
      break;
    case 'hoodievtk':
      hoodie(topc(cx, yb, zT1 - 2) ?? base);
      logo(F, cx, zT1 - 8, K.geel, true);
      break;
    case 'hacker': {
      hoodie(topc(cx, yb, zT1 - 2) ?? base);
      // Groene code op de borst.
      for (let x = cx - 4; x < cx + 4; x++)
        for (let z = zT1 - 10; z < zT1 - 3; z += 2) if (h3(x, 3, z) % 3 !== 0) F(x, z, h3(x, 4, z) % 2 ? '#3BD16F' : '#1F8F48');
      break;
    }
    case 'hemd':
      kraag(shade(base, 1.04));
      knopen(shade(base, 0.8));
      F(x1 - 4, zT1 - 6, shade(base, 0.9));
      F(x1 - 3, zT1 - 6, shade(base, 0.9));
      break;
    case 'blouse': {
      // Een V met huid erin en een smalle kraag.
      const skin = v.g(cx, cy, zT1 + 1) ?? '#E6B48E';
      for (let z = zT1 - 4; z < zT1; z++) {
        const w = Math.floor((z - (zT1 - 4)) / 2);
        for (let x = cx - 1 - w; x < cx + 1 + w; x++) F(x, z, skin);
        F(cx - 2 - w, z, shade(base, 0.9));
        F(cx + 1 + w, z, shade(base, 0.9));
      }
      break;
    }
    case 'ruches': {
      // Ruches over de schouders en de borst, en pofmouwen.
      for (let x = x0; x < x1; x++)
        for (const z of [zT1 - 4, zT1 - 7]) if ((x + z) % 2 === 0) v.p(x, yf, z, shade(base, 0.96));
      for (let x = x0; x < x1; x++) if (x % 2 === 0) v.p(x, yf, zT1 - 2, shade(base, 0.92));
      for (const a of R.armen) v.box(a[0] - 1, R.ay0 - 1, R.zA1 - 4, a[1] + 1, R.ay1 + 1, R.zA1, (x, y, z) => (h3(x, y, z) % 4 ? base : shade(base, 0.9)));
      break;
    }
    case 'flanel':
      for (let z = zT0 + 1; z < zT1 - 1; z++) F(cx - 1, z, '#C24A3C');
      for (let z = zT0 + 3; z < zT1 - 3; z += 3) F(cx - 1, z, '#E8E1D0');
      for (let x = cx - 3; x < cx + 3; x++) F(x, zT1 - 2, '#7A2622');
      F(cx - 3, zT1 - 3, '#7A2622');
      F(cx + 2, zT1 - 3, '#7A2622');
      F(cx - 1, zT1 - 2, K.wit);
      F(cx, zT1 - 2, K.wit);
      break;
    case 'col':
      for (let x = cx - 3; x < cx + 3; x++)
        for (let y = cy - 3; y < cy + 3; y++)
          for (let z = zT1 - 1; z < zT1 + 2; z++) {
            if (x >= cx - 2 && x < cx + 2 && y >= cy - 2 && y < cy + 2) continue;
            v.p(x, y, z, z === zT1 + 1 ? shade(base, 1.15) : (x + z) % 2 ? base : shade(base, 1.1));
          }
      break;
    case 'labo': {
      const lc: Fn = (x, y, z) => (h3(x, y, z) % 7 ? '#F4F5F7' : '#E6E9EE');
      v.box(x0, yb, zT0 - 7, x1, yf, zT0 + 1, lc);
      for (let z = zT0 - 7; z < zT1 - 5; z++) F(cx - 1, z, '#CDD2DC');
      for (let z = zT1 - 6; z < zT1; z++) {
        const w = Math.floor((zT1 - 1 - z) / 2);
        for (let x = cx - 1 - w; x < cx + 1 + w; x++) F(x, z, z === zT1 - 1 ? '#7FA9D6' : '#9CC3E6');
      }
      for (let z = zT1 - 6; z < zT1; z++) {
        F(cx - 3 - Math.floor((z - (zT1 - 6)) / 2), z, '#DCE0E8');
        F(cx + 2 + Math.floor((z - (zT1 - 6)) / 2), z, '#DCE0E8');
      }
      for (let z = zT0 - 3; z < zT0 + 10; z += 4) F(cx + 1, z, '#AEB7C6');
      for (let x = x1 - 5; x < x1 - 2; x++) F(x, zT1 - 8, '#DCE0E8');
      F(x1 - 4, zT1 - 7, '#3B5BC0');
      F(x1 - 4, zT1 - 6, '#3B5BC0');
      F(x1 - 4, zT1 - 5, K.zwart);
      for (let x = x0 + 1; x < x0 + 5; x++) F(x, zT0 - 1, '#DCE0E8');
      break;
    }
    case 'hesje':
      for (let x = x0; x < x1; x++)
        for (let y = yb - 1; y < yf + 3; y++) for (const z of [zT0 + 3, zT0 + 6]) if (v.g(x, y, z)) v.p(x, y, z, '#C9CED8');
      for (let z = zT0 + 7; z < zT1; z++) {
        F(cx - 4, z, '#C9CED8');
        F(cx + 3, z, '#C9CED8');
      }
      for (let y = yb; y < yf; y++) {
        v.p(cx - 4, y, zT1 - 2, '#C9CED8');
        v.p(cx + 3, y, zT1 - 2, '#C9CED8');
      }
      for (let z = zT1 - 5; z < zT1; z++) {
        F(cx - 1, z, '#5C667F');
        F(cx, z, '#5C667F');
      }
      break;
    case 'loop':
      for (let x = cx - 4; x < cx + 4; x++) for (let z = zT0 + 3; z < zT0 + 10; z++) F(x, z, K.wit);
      cijfers(F, cx - 3, zT0 + 4, '24', K.zwart);
      F(cx - 4, zT0 + 9, K.rood);
      F(cx + 3, zT0 + 9, K.rood);
      break;
    case 'tap':
      kraag('#2A2D36');
      knopen('#F4F5F7');
      // Een naamplaatje op de borst en een geel embleem ernaast.
      for (let x = cx + 1; x < cx + 5; x++) F(x, zT1 - 6, K.wit);
      for (let x = cx - 5; x < cx - 2; x++) for (let z = zT1 - 8; z < zT1 - 5; z++) F(x, z, (x + z) % 3 ? K.geel : '#C9A227');
      break;
    case 'overall': {
      // Bretels, een borstzak en de knopen.
      for (let z = zT0 + 4; z < zT1; z++) {
        F(cx - 4, z, shade(base, 0.82));
        F(cx + 3, z, shade(base, 0.82));
      }
      for (let x = cx - 2; x < cx + 2; x++) for (let z = zT1 - 9; z < zT1 - 5; z++) F(x, z, z === zT1 - 6 ? shade(base, 0.8) : shade(base, 1.08));
      F(cx - 4, zT1 - 3, K.steel);
      F(cx + 3, zT1 - 3, K.steel);
      for (const l of R.legs) for (let z = R.zb + 4; z < R.zb + 6; z++) for (let x = l[0]; x < l[1]; x++) v.voor(x, z, R.ly0, R.ly1 + 2, '#F2B233');
      break;
    }
    case 'pak':
    case 'kostuum':
    case 'blazer': {
      // Een wit hemd in een V, de revers, en een das of een strik.
      const revers = shade(base, 0.7);
      for (let z = zT1 - 8; z < zT1; z++) {
        const w = Math.floor((z - (zT1 - 8)) / 2);
        for (let x = cx - 1 - w; x < cx + 1 + w; x++) F(x, z, K.wit);
        F(cx - 2 - w, z, revers);
        F(cx + 1 + w, z, revers);
      }
      if (d === 'pak') {
        F(cx - 2, zT1 - 2, '#111318');
        F(cx + 1, zT1 - 2, '#111318');
        F(cx - 1, zT1 - 2, '#2A2E3C');
        F(cx, zT1 - 2, '#2A2E3C');
        F(cx - 2, zT1 - 3, '#111318');
        F(cx + 1, zT1 - 3, '#111318');
        F(x1 - 4, zT1 - 6, K.geel);
        F(x1 - 3, zT1 - 6, K.geel);
        F(x1 - 3, zT1 - 5, K.geel);
      } else if (d === 'kostuum') {
        const tie = '#5B4E9E';
        for (let z = zT1 - 9; z < zT1; z++) {
          F(cx - 1, z, (z + 0) % 3 ? tie : shade(tie, 1.2));
          F(cx, z, (z + 1) % 3 ? tie : shade(tie, 1.2));
        }
      } else {
        // De blazer: open hemdskraag en een speldje.
        F(cx - 1, zT1 - 1, shade(K.wit, 0.9));
        F(cx, zT1 - 1, shade(K.wit, 0.9));
        F(x1 - 3, zT1 - 5, K.goud);
      }
      F(cx - 1, zT0 + 5, shade(base, 0.6));
      F(cx - 1, zT0 + 2, shade(base, 0.6));
      break;
    }
    case 'kerst': {
      const band = (z: number, a: string, b: string) => {
        if (z <= R.zA0 + 2) return;
        for (let y = yb - 2; y < yf + 3; y++)
          for (let x = x0 - 6; x < x1 + 6; x++) {
            const k = v.g(x, y, z);
            if (k && !SKINS.includes(k) && !SKINS.map((s) => shade(s, 0.88)).includes(k)) v.p(x, y, z, (x + y) % 2 ? a : b);
          }
      };
      band(zT1 - 3, K.wit, K.wit);
      band(zT1 - 4, K.wit, '#2F9E6B');
      band(zT1 - 5, '#2F9E6B', K.wit);
      band(zT1 - 6, K.wit, K.wit);
      band(zT0 + 3, K.wit, K.wit);
      band(zT0 + 2, '#2F9E6B', K.wit);
      for (const [dx, dz] of [[0, 4], [-1, 3], [1, 3], [-2, 2], [2, 2], [0, 2], [0, 1]]) F(cx + dx, zT0 + 6 + dz, K.wit);
      break;
    }
    case 'fleece':
    case 'praesidium': {
      // De fleece: opstaande kraag en een halve rits. Die van het praesidium draagt je naam en het logo in het wit.
      const k1 = d === 'praesidium' ? K.fleece : base;
      const k2 = d === 'praesidium' ? K.fleece2 : shade(base, 1.08);
      for (let x = cx - 4; x < cx + 4; x++)
        for (let y = cy - 4; y < cy + 4; y++)
          for (let z = zT1 - 1; z < zT1 + 3; z++) {
            const binnen = x >= cx - 2 && x < cx + 2 && y >= cy - 2 && y < cy + 2;
            if (binnen) continue;
            if ((x === cx - 4 || x === cx + 3) && (y === cy - 4 || y === cy + 3)) continue;
            if (y >= cy + 2 && x >= cx - 1 && x < cx + 1 && z >= zT1) continue;
            v.p(x, y, z, h3(x, y, z) % 3 ? k1 : k2);
          }
      for (let x = cx - 4; x < cx + 4; x++) if (v.g(x, cy + 3, zT1 + 2)) v.p(x, cy + 3, zT1 + 2, shade(k1, 1.25));
      // Een halve rits tot op de borst, met het trekkertje eronder.
      rits(K.rits, d === 'praesidium' ? 5 : 9);
      F(cx - 1, zT1 - (d === 'praesidium' ? 6 : 10), K.steel);
      if (d !== 'praesidium') F(cx - 1, zT1 - 11, K.steel);
      if (d === 'praesidium') {
        // De naam op de linkerborst (rechts in beeld), klein, en het logo laag op de buik.
        for (let i = 0; i < 4; i++) F(cx + 2 + i, zT1 - 5, i === 2 ? K.wit2 : K.wit);
        const rijen = ['x.xxx.x.', 'xxxxxxxx', 'xx..xx.x'];
        const w = rijen[0].length;
        const lx = cx - Math.ceil(w / 2);
        rijen.forEach((rij, i) => {
          for (let k = 0; k < w; k++) if (rij[k] === 'x') F(lx + k, zT0 + 7 - i, K.wit);
        });
      }
      break;
    }
    case 'prshirt': {
      // Het shirt van het praesidium: het schild op de borst en het logo op de mouw.
      const sx = cx - 5;
      const sz = zT1 - 10;
      const schild = ['xxxx', 'xwgx', 'xgwx', 'xxxx', '.xx.'];
      schild.forEach((rij, i) => {
        for (let k = 0; k < 4; k++) {
          const ch = rij[k];
          if (ch === '.') continue;
          F(sx + k, sz + schild.length - 1 - i, ch === 'x' ? K.wit : ch === 'g' ? K.goud : '#3347B8');
        }
      });
      const a = R.armen[1];
      for (let x = a[0]; x < a[1]; x++) if ((x + R.zA1) % 2 === 0) v.voor(x, R.zA1 - 3, R.ay0, R.ay1 + 1, K.wit);
      v.voor(a[0] + 1, R.zA1 - 4, R.ay0, R.ay1 + 1, K.wit);
      break;
    }
    default:
      break;
  }
}

/** Het logo van VTK, als kleine geborduurde vorm. */
function logo(F: Front, cx: number, z0: number, c: string, klein: boolean) {
  const rijen = klein ? ['.x.x.xx', 'xx.xxxx', '.xxxxxx'] : ['....x...', 'x.x.xx.x', 'xx.xxxxx', '.xxxxxxx'];
  const w = rijen[0].length;
  const x0 = cx - Math.floor(w / 2);
  rijen.forEach((rij, i) => {
    for (let k = 0; k < w; k++) if (rij[k] === 'x') F(x0 + k, z0 + rijen.length - 1 - i, c);
  });
}
function cijfers(F: Front, x0: number, z0: number, s: string, c: string) {
  const font: Record<string, string[]> = { '2': ['xx.', '..x', '.x.', 'x..', 'xxx'], '4': ['x.x', 'x.x', 'xxx', '..x', '..x'] };
  s.split('').forEach((ch, n) => {
    font[ch].forEach((rij, i) => {
      for (let k = 0; k < 3; k++) if (rij[k] === 'x') F(x0 + n * 4 + k, z0 + 4 - i, c);
    });
  });
}

// ── Extra's ───────────────────────────────────────────────────────────────

function rugzak(v: Grid, R: Body) {
  const c = '#2F6DA8';
  const c2 = '#285E92';
  v.box(R.x0 + 1, R.yb - 4, R.zT0 + 1, R.x1 - 1, R.yb, R.zT1 - 2, (x, y, z) => (z === R.zT1 - 6 ? c2 : h3(x, y, z) % 9 ? c : c2));
  v.box(R.x0 + 2, R.yb - 5, R.zT0 + 2, R.x1 - 2, R.yb - 4, R.zT0 + 7, c2);
  for (let x = R.x0 + 2; x < R.x1 - 2; x++) v.p(x, R.yb - 5, R.zT0 + 7, '#AEB7C6');
  for (const x of [R.x0 + 2, R.x1 - 3]) {
    for (let z = R.zT0 + 5; z < R.zT1 - 1; z++) v.voor(x, z, R.yb, R.yf + 3, '#1D2742');
    for (let y = R.yb; y < R.yf; y++) if (v.g(x, y, R.zT1 - 2)) v.p(x, y, R.zT1 - 2, '#1D2742');
  }
}
function koker(v: Grid, R: Body) {
  const n = 30;
  for (let i = 0; i < n; i++) {
    const x = Math.round(R.x0 - 3 + (i * (R.tw + 6)) / n);
    const z = Math.round(R.zT0 - 3 + (i * (R.zT1 - R.zT0 + 12)) / n);
    const c = i < 2 || i > n - 3 ? '#6B7385' : K.zwart;
    for (let dy = 1; dy <= 3; dy++) v.p(x, R.yb - dy, z, c);
    v.p(x, R.yb - 2, z + 1, c);
  }
}
function sjaal(v: Grid, R: Body) {
  const { cx, cy, zT1: z1 } = R;
  const st: Fn = (x, y, z) => ((Math.floor((x + y) / 2) + z) % 2 ? K.geel : '#22305A');
  for (let x = cx - 5; x < cx + 5; x++)
    for (let y = cy - 5; y < cy + 5; y++)
      for (let z = z1 - 2; z < z1 + 2; z++) {
        if (x >= cx - 2 && x < cx + 2 && y >= cy - 2 && y < cy + 2) continue;
        if ((x === cx - 5 || x === cx + 4) && (y === cy - 5 || y === cy + 4)) continue;
        if (z < z1 && !v.g(x, y, z) && y < R.yf) continue;
        v.p(x, y, z, st);
      }
  for (let z = z1 - 12; z < z1; z++) for (let x = cx + 1; x < cx + 4; x++) v.p(x, R.yf + (z > z1 - 4 ? 1 : 0) + 1, z, Math.floor(z / 2) % 2 ? K.geel : '#22305A');
  for (let x = cx + 1; x < cx + 4; x++) {
    v.p(x, R.yf + 1, z1 - 13, K.geel);
    if (x !== cx + 2) v.p(x, R.yf + 1, z1 - 14, K.geel);
  }
}
function das(v: Grid, R: Body) {
  const F: Front = (x, z, c) => v.voor(x, z, R.yb - 1, R.yf + 3, c);
  const tie = '#22305A';
  F(R.cx - 1, R.zT1 - 1, K.wit);
  F(R.cx, R.zT1 - 1, K.wit);
  for (let z = R.zT1 - 10; z < R.zT1 - 1; z++) {
    F(R.cx - 1, z, z % 3 === 0 ? K.geel : tie);
    F(R.cx, z, (z + 1) % 3 === 0 ? K.geel : tie);
  }
  F(R.cx - 1, R.zT1 - 11, tie);
}
function stethoscoop(v: Grid, R: Body) {
  const c = '#2B2F3A';
  const { cx, cy, zT1 } = R;
  for (let x = cx - 4; x < cx + 4; x++)
    for (let y = cy - 4; y < cy + 4; y++) {
      const ring = Math.max(Math.abs(x + 0.5 - cx), Math.abs(y + 0.5 - cy));
      if (ring > 3 && ring <= 4 && !(y > cy + 2 && Math.abs(x + 0.5 - cx) < 3)) v.p(x, y, zT1, c);
    }
  for (let z = zT1 - 8; z < zT1; z++) {
    v.voor(cx - 4, z, R.yb, R.yf + 3, c);
    v.voor(cx + 3, z, R.yb, R.yf + 3, c);
  }
  for (let x = cx + 2; x < cx + 5; x++) v.voor(x, zT1 - 9, R.yb, R.yf + 3, K.steel);
  v.voor(cx + 3, zT1 - 10, R.yb, R.yf + 3, K.steel);
}
function slinger(v: Grid, R: Body) {
  // Een bloemenslinger, in alle kleuren.
  const kleuren = ['#E8455A', '#F2A93B', '#FFD23F', '#4FBF6A', '#3B8FD9', '#9A5BD6', '#F27BB0'];
  const { cx, cy, zT1, yf } = R;
  let n = 0;
  for (let x = cx - 5; x < cx + 5; x++)
    for (let y = cy - 4; y < cy + 4; y++) {
      if (Math.max(Math.abs(x + 0.5 - cx), Math.abs(y + 0.5 - cy) * 1.2) < 3.4) continue;
      v.p(x, y, zT1, kleuren[(n += 1) % kleuren.length]);
    }
  for (let z = zT1 - 9; z < zT1; z++) {
    const w = Math.round(((z - (zT1 - 9)) / 9) * 4) + 1;
    for (const x of [cx - w - 1, cx + w]) {
      v.p(x, yf, z, kleuren[(x * 3 + z) % kleuren.length]);
      v.p(x, yf + 1, z, kleuren[(x + z * 5) % kleuren.length]);
    }
  }
  for (let x = cx - 2; x < cx + 2; x++) v.p(x, yf + 1, zT1 - 10, kleuren[(x + 2) % kleuren.length]);
}
type Lint = {
  /** De zes pixels over de breedte, van de ene rand naar de andere. */
  strook: string[];
  /** De knoop op de heup. */
  knoop: string;
  /** De twee uiteinden onder de knoop, drie pixels breed. */
  einde: string[];
  /** Het schild, drie breed en vier hoog, van boven naar onder; een spatie is de strook. */
  schild: string[];
  kleur: Record<string, string>;
};
/**
 * Het lint van het praesidium (blauw, wit, blauw), en als easter egg dat van vier andere
 * kringen voor hun praeses (`"kring"` in het contract): Farmaceutica wit en groen,
 * LBK groen, geel, groen, Industria blauw, rood, blauw, en Apolloon lichtblauw, wit, lichtblauw.
 */
const LINTEN: Record<string, Lint> = {
  lint: {
    strook: [K.lint2, K.lint, K.wit, K.wit, K.lint, K.lint2],
    knoop: K.lint,
    einde: [K.lint, K.wit, K.lint],
    schild: ['ggg', 'ggr', 'gzg', ' gg'],
    kleur: { g: K.goud, r: K.rood, z: '#1B1F2A' },
  },
  lint_farmaceutica: {
    strook: [K.wit2, K.wit, K.wit, '#5FB574', '#5FB574', '#4C9E61'],
    knoop: '#5FB574',
    einde: [K.wit, '#5FB574', '#5FB574'],
    schild: ['wgw', 'ggg', 'wgw', ' ww'],
    kleur: { w: K.wit, g: '#2F7A45' },
  },
  lint_lbk: {
    strook: ['#3E9A3A', '#55B748', '#F2C230', '#F2C230', '#55B748', '#3E9A3A'],
    knoop: '#55B748',
    einde: ['#55B748', '#F2C230', '#55B748'],
    schild: ['rgg', 'gzg', 'nzg', ' gg'],
    kleur: { g: '#E9B826', z: '#1B1F2A', r: K.rood, n: '#2E6B34' },
  },
  lint_industria: {
    strook: ['#22388F', '#2C46A8', '#D0333A', '#D0333A', '#2C46A8', '#22388F'],
    knoop: '#2C46A8',
    einde: ['#2C46A8', '#D0333A', '#2C46A8'],
    schild: ['www', 'wgw', 'wrw', ' ww'],
    kleur: { w: K.wit, g: K.goud, r: '#2C46A8' },
  },
  lint_apolloon: {
    strook: ['#6FB4DC', '#86C6E8', K.wit, K.wit, '#86C6E8', '#6FB4DC'],
    knoop: '#86C6E8',
    einde: ['#86C6E8', K.wit, '#86C6E8'],
    schild: ['bbb', 'wbz', 'zbb', ' bb'],
    kleur: { w: K.wit, b: '#1C7FC4', z: '#1B1F2A' },
  },
};
function lint(v: Grid, R: Body, L: Lint) {
  // Van de rechterschouder naar de linkerheup, voor en achter, met een schild, een paar
  // pins, en op de heup de knoop met de uiteinden en gouden franje.
  const top = R.zT1 - 1;
  const bot = R.zT0 + 2;
  const span = top - bot;
  const xa = R.x0 + 1;
  const xb = R.x1 - 2;
  const strook = L.strook;
  const xc = (z: number) => Math.round(xa + ((top - z) / span) * (xb - xa));
  for (let z = top; z >= bot; z--) {
    for (let k = 0; k < 6; k++) {
      const x = xc(z) - 3 + k;
      if (x < R.x0 - R.se - 2 || x > R.x1 + R.se + 1) continue;
      v.voor(x, z, R.yb - 1, R.yf + 3, strook[k]);
      v.achter(x, z, R.yb - 6, R.yf + 3, strook[k]);
    }
  }
  for (let y = R.yb - 1; y < R.yf + 1; y++)
    for (let k = 0; k < 6; k++) {
      const x = R.x0 - 2 + k;
      if (v.g(x, y, top)) v.p(x, y, top, strook[k]);
    }
  const zs = top - 5;
  const xs = xc(zs);
  L.schild.forEach((rij, i) =>
    [...rij].forEach((teken, j) => {
      if (teken !== ' ') v.voor(xs + j - 1, zs + 3 - i, R.yb, R.yf + 3, L.kleur[teken]);
    }),
  );
  const zp = top - 1;
  const xp = xc(zp);
  v.voor(xp - 1, zp, R.yb, R.yf + 3, K.rood);
  v.voor(xp + 1, zp - 1, R.yb, R.yf + 3, K.goud);
  v.voor(xp, zp - 9, R.yb, R.yf + 3, K.wit);
  const hx = R.x1 - 2;
  const yv = R.yf + 1;
  v.box(hx - 1, yv - 1, bot - 1, hx + 2, yv + 1, bot + 2, L.knoop);
  v.p(hx, yv, bot, K.goud);
  [
    [hx - 3, 0],
    [hx + 1, 1],
  ].forEach(([ex, n]) => {
    for (let z = R.zT0 - 9 + n * 2; z < bot; z++) {
      for (let k = 0; k < 3; k++) v.p(ex + k, yv, z, L.einde[k]);
    }
    const zf = R.zT0 - 9 + n * 2;
    for (let xq = ex; xq < ex + 3; xq++) {
      v.p(xq, yv, zf - 1, K.goud);
      v.p(xq, yv, zf - 2, K.franje);
      if (xq !== ex + 1) v.p(xq, yv, zf - 3, K.franje);
    }
  });
}
/** Wat in de rechterhand zit (hand 0); de rest van `HAND` zit in de linker. */
const RECHTERHAND = new Set(['koffie', 'erlenmeyer', 'soldeerbout', 'windmolen', 'plattegrond', 'champagne']);
const kant = (key: string) => (RECHTERHAND.has(key) ? 0 : 1);
/** Wat je draagt met de arm naar beneden, zoals een map: je hand om de bovenrand. */
const HANGT = new Set(['cursus', 'laptop']);
/** Wat op de onderarm rust in plaats van in de vuist: geen vingers erover. */
const SCHOOT = new Set(['pakje', 'panda']);
/**
 * Wat je in een hand hebt (december 2026). Elk ding gaat door de vuist (`Grip`), die er
 * daarna overheen getekend wordt: wat boven en onder de vingers uitsteekt, is wat je ziet.
 * Wie iets vasthoudt, heeft de onderarm naar voren (zie `buig` in `buildFigure`).
 */
const HAND: Record<string, (v: Grid, h: Grip, R: Body) => void> = {
  koffie(v, h) {
    const x = Math.round(h.mx - 1.5);
    const y = Math.round(h.my - 1.5);
    v.box(x, y, h.z0 - 2, x + 3, y + 3, h.z1 + 4, (_x, _y, z) => (z >= h.z1 + 1 && z <= h.z1 + 2 ? '#B08356' : K.wit));
    v.box(x, y, h.z1 + 4, x + 3, y + 3, h.z1 + 5, K.zwart);
    v.p(x + 1, y + 1, h.z1 + 5, K.zwart);
  },
  erlenmeyer(v, h) {
    // Vast aan de hals, de kolf hangt eronder.
    const mx = h.mx;
    const my = h.my;
    for (let z = h.z0 - 8; z < h.z1 + 2; z++) {
      const r = z >= h.z0 ? 1 : Math.min(3, 1 + (h.z0 - z) * 0.4);
      for (let x = Math.floor(mx - 3); x < mx + 3; x++)
        for (let y = Math.floor(my - 3); y < my + 3; y++) {
          const d = Math.max(Math.abs(x + 0.5 - mx), Math.abs(y + 0.5 - my));
          if (d > r) continue;
          const vloeistof = z < h.z0 - 5;
          v.p(x, y, z, z === h.z1 + 1 ? '#AEB7C6' : vloeistof ? (d > r - 1 ? '#3DBA78' : '#4FD18B') : d > r - 1 ? '#D6E7F2' : '#E9F3FA');
        }
    }
  },
  soldeerbout(v, h) {
    // Schuin naar voren en omhoog: het handvat in de vuist, de punt gloeit.
    const x = Math.floor(h.mx);
    for (let k = 0; k < 12; k++) {
      const y = h.y0 + 1 + Math.floor(k * 0.6);
      const z = h.z0 + 1 + Math.floor(k * 0.55);
      const c = k < 6 ? '#C8372D' : k < 9 ? K.steel : '#6B7385';
      v.p(x, y, z, c);
      if (k < 9) v.p(x - 1, y, z, c);
    }
    v.p(x, h.y0 + 1 + Math.floor(12 * 0.6), h.z0 + 1 + Math.floor(12 * 0.55), '#F2B233');
  },
  windmolen(v, h) {
    // Een windturbine als staf: de mast door de vuist, de wieken bovenaan.
    const x = Math.floor(h.mx);
    const y = Math.floor(h.my);
    for (let z = h.z0 - 2; z < h.z1 + 11; z++) v.p(x, y, z, z < h.z1 + 4 ? '#DCE0E8' : K.wit);
    const hz = h.z1 + 11;
    v.box(x, y, hz, x + 1, y + 3, hz + 2, K.steel);
    const yw = y + 3;
    v.p(x, yw, hz, '#8C94A6');
    for (let k = 1; k <= 6; k++) {
      const w = k < 4 ? 2 : 1;
      for (let j = 0; j < w; j++) {
        v.p(x - j, yw, hz + k, K.wit);
        v.p(x - k, yw, hz - Math.round(k * 0.58) - j, k === 6 ? '#C8372D' : K.wit);
        v.p(x + k, yw, hz - Math.round(k * 0.58) - j, K.wit);
      }
    }
    v.p(x, yw, hz + 6, '#C8372D');
    v.p(x + 6, yw, hz - 3, '#C8372D');
  },
  plattegrond(v, h, R) {
    // Een open kaart die je voor je houdt.
    const y = h.y1;
    const x0 = Math.round(h.mx - 4);
    v.box(x0, y, h.z0, x0 + 8, y + 1, h.z0 + 8, (x, _y, z) =>
      (x + z) % 4 === 0 ? '#4FA56A' : z === h.z0 + 4 ? '#3B8FD9' : (x * 3 + z) % 7 === 0 ? '#C8372D' : x === x0 + 4 ? '#E0D6BA' : '#F1E9D2',
    );
    // De duim ervoor.
    v.box(Math.floor(h.mx) - 1, y + 1, h.z0 + 1, Math.floor(h.mx) + 1, y + 2, h.z0 + 3, R.skin);
  },
  champagne(v, h) {
    const x = Math.floor(h.mx) - 1;
    const y = Math.floor(h.my) - 1;
    v.box(x, y, h.z0 - 5, x + 2, y + 2, h.z1 + 3, '#24553A');
    v.box(x, y + 1, h.z0 - 4, x + 2, y + 2, h.z0 - 1, '#F1E9D2');
    for (let z = h.z1 + 3; z < h.z1 + 7; z++) v.p(x, y + 1, z, z >= h.z1 + 5 ? K.goud : '#24553A');
    v.p(x + 1, y + 1, h.z1 + 3, '#24553A');
  },
  geodriehoek(v, h) {
    // Rechtop in de vuist, de rechte hoek onderaan naar buiten.
    const y = Math.floor(h.my);
    const d = h.x0 > 20 ? 1 : -1;
    const xs = d > 0 ? h.x0 : h.x1 - 1;
    // Tien blokjes, of zoveel als er nog in het raster past bij een brede, gespierde figuur.
    const n = Math.min(10, d > 0 ? v.X - xs : xs + 1);
    for (let r = 0; r < n; r++)
      for (let j = 0; j < n - r; j++) {
        const rand = j === 0 || j === n - 1 - r || r === 0;
        v.p(xs + d * j, y, h.z0 + r, rand ? '#C9A227' : '#F5E7A8');
      }
  },
  laptop(v, h) {
    // Dichtgeklapt, aan de rand vast, met de arm naar beneden.
    const x = Math.floor(h.mx) - 1;
    v.box(x, h.y0 - 4, h.z0 - 7, x + 2, h.y1 + 4, h.z1 - 1, (xx, y, z) => {
      if (xx === x + 1 && y === Math.floor(h.my) && z === h.z0 - 3) return '#E6E9EE';
      return xx === x ? '#6B7385' : z === h.z0 - 7 ? '#7C8496' : '#9AA1B0';
    });
  },
  dnamodel(v, h) {
    // Een staafje door de vuist met de dubbele helix erop.
    const mx = Math.floor(h.mx);
    const my = Math.floor(h.my);
    v.box(mx, my, h.z0 - 1, mx + 1, my + 1, h.z1 + 1, K.steel);
    for (let z = 0; z < 13; z++) {
      const a = (z / 13) * Math.PI * 2;
      const dx = Math.round(Math.cos(a) * 2);
      const dy = Math.round(Math.sin(a) * 1.4);
      const zz = h.z1 + 1 + z;
      v.p(mx + dx, my + dy, zz, '#3B8FD9');
      v.p(mx - dx, my - dy, zz, '#E8455A');
      if (z % 3 === 0) for (let k = -Math.abs(dx) + 1; k < Math.abs(dx); k++) v.p(mx + k, my, zz, z % 2 ? '#FFD23F' : '#4FBF6A');
    }
  },
  wafer(v, h) {
    // Een siliciumwafer aan de rand vast, naar voren gedraaid.
    const y = h.y1 - 1;
    const mx = h.mx;
    const zc = h.z1 + 4;
    const kleuren = ['#7A8CC7', '#7FC7C2', '#B4D27A', '#E3B865', '#C98AC7'];
    for (let x = Math.floor(mx - 6); x < mx + 6; x++)
      for (let z = zc - 6; z <= zc + 6; z++) {
        const dx = x + 0.5 - mx;
        const dz = z - zc;
        if (dx * dx + dz * dz > 30) continue;
        const rand = dx * dx + dz * dz > 22;
        v.p(x, y, z, rand ? '#C3C9D4' : (x + z + 40) % 3 === 0 ? '#DCE0E8' : kleuren[(x + 10) % kleuren.length]);
      }
  },
  pakje(v, h, R) {
    // Op de onderarm, tegen je zij.
    const x0 = h.x0 - 1;
    const x1 = h.x1 + 1;
    const y0 = R.ay0 + 1;
    v.box(x0, y0, h.z1, x1, h.y1 + 1, h.z1 + 6, (x, y, z) => {
      if (y === h.y1 && (x === Math.floor(h.mx) || z === h.z1 + 3)) return '#D9C08A';
      if (z === h.z1 + 5 && x === Math.floor(h.mx)) return '#D9C08A';
      return h3(x, y, z) % 5 ? '#B98A57' : '#A97B4A';
    });
  },
  cursus(v, h) {
    // Een cursus aan de rug vast, met de arm naar beneden.
    const x = Math.floor(h.mx) - 1;
    v.box(x, h.y0 - 4, h.z0 - 8, x + 2, h.y1 + 3, h.z1 - 1, (xx, y, z) => {
      if (y === h.y1 + 2 && xx === x + 1) return z === h.z0 - 8 ? '#E8E1D0' : K.wit;
      if (z >= h.z0 - 4 && z <= h.z0 - 3) return K.geel;
      return '#3B5BC0';
    });
  },
  rekenmachine(v, h) {
    const x0 = Math.round(h.mx - 2);
    const y = h.y1 - 1;
    v.box(x0, y, h.z0, x0 + 4, y + 1, h.z1 + 7, (x, _y, z) => {
      if (z >= h.z1 + 4) return z === h.z1 + 6 || x === x0 || x === x0 + 3 ? '#3A3F4D' : '#9CC79A';
      return (x + z) % 2 ? '#3A3F4D' : '#6B7385';
    });
  },
  panda(v, h) {
    // Een knuffelpanda op je onderarm, tegen je aan.
    const px = Math.round(h.mx - 3.5);
    const py = h.y1 - 6;
    const pz = h.z1 - 1;
    const cxp = px + 3.5;
    const cyp = py + 3.5;
    for (let x = px; x < px + 7; x++)
      for (let y = py; y < py + 7; y++)
        for (let z = pz; z < pz + 13; z++) {
          const lijf = ((x + 0.5 - cxp) / 3.5) ** 2 + ((y + 0.5 - cyp) / 3.3) ** 2 + ((z + 0.5 - (pz + 4)) / 4.2) ** 2 <= 1;
          const kop = ((x + 0.5 - cxp) / 3.2) ** 2 + ((y + 0.5 - cyp) / 3) ** 2 + ((z + 0.5 - (pz + 10)) / 2.8) ** 2 <= 1;
          if (!lijf && !kop) continue;
          const zwart = lijf && !kop && (z < pz + 2 || z > pz + 6 || x < px + 2 || x > px + 4);
          v.p(x, y, z, zwart ? '#23262F' : K.wit);
        }
    const zk = pz + 10;
    for (const ox of [px + 1, px + 5]) {
      v.p(ox, Math.round(cyp), zk + 3, '#23262F');
      v.voor(ox + (ox === px + 1 ? 1 : -1), zk, py, py + 8, '#23262F');
    }
    v.voor(px + 3, zk - 1, py, py + 8, '#23262F');
  },
};
function robotje(v: Grid, R: Body) {
  // Een kleine robot op de rechterschouder.
  const x = R.x0 - R.se - 3;
  const y = R.cy - 2;
  const z = R.zT1;
  v.box(x, y, z, x + 5, y + 4, z + 4, (xx, yy, zz) => (zz === z + 3 ? '#C9D1DC' : h3(xx, yy, zz) % 5 ? '#AEB7C6' : '#9AA4B4'));
  v.box(x + 1, y, z + 4, x + 4, y + 4, z + 7, '#C9D1DC');
  v.p(x + 1, y + 4, z + 5, '#3BD1E0');
  v.p(x + 3, y + 4, z + 5, '#3BD1E0');
  v.p(x + 2, y + 2, z + 7, K.steel);
  v.p(x + 2, y + 2, z + 8, K.rood);
}
function oorringen(v: Grid, H: Head) {
  for (const ox of [H.hx0 - 1, H.hx1]) {
    const z = H.hz0 + 2;
    for (const [dy, dz] of [[0, 0], [1, -1], [2, 0], [1, 1], [0, 1]]) v.p(ox, H.cy + dy, z + dz, K.goud);
    v.p(ox, H.cy + 1, z + 2, K.goud);
  }
}

/** Wat een bril of iets in het gezicht uit `stukken/` meekrijgt. */
export type FaceKit = {
  v: Grid;
  H: Head;
  look: AppStudyLook;
  skin: string;
  h3: (x: number, y: number, z: number) => number;
  mix: typeof mix;
  shade: typeof shade;
};

function bril(v: Grid, H: Head, soort: string, look: AppStudyLook, skin: string) {
  const { cx, hf: f, ez } = H;
  const meer = BRILLEN[soort];
  if (meer) {
    meer({ v, H, look, skin, h3, mix, shade });
    return;
  }
  if (soort === 'vr') {
    v.box(H.hx0, f + 1, ez - 2, H.hx1, f + 4, ez + 4, (x, y, z) => (y === f + 3 && z > ez - 2 && z < ez + 3 && x > H.hx0 && x < H.hx1 - 1 ? '#2B2F3A' : h3(x, y, z) % 6 ? '#F4F5F7' : '#DCE0E8'));
    for (let y = H.hy0; y < f + 1; y++) {
      v.zij(H.hx0 - 3, H.hx1, y, ez + 1, '#3A3F4D');
      for (let x = H.hx1 + 3; x >= H.hx0; x--)
        if (v.g(x, y, ez + 1)) {
          v.p(x, y, ez + 1, '#3A3F4D');
          break;
        }
    }
    return;
  }
  const kleur =
    (
      {
        rond: '#8C94A6',
        recht: '#23262F',
        dik: '#5A3A24',
        zon: '#1B1F2A',
        veiligheid: '#C9D6E3',
        hartjes: '#D9324A',
        kattenoog: '#2A2230',
        halverand: '#2A2D36',
        schildpad: '#7A4E2D',
      } as Record<string, string>
    )[soort] ?? '#8C94A6';
  // De fijnere monturen (16 december 2026): enkel de bovenrand is donker, de rest een dunne
  // lichte lijn of niets, zodat het oog niet in een zware doos zit.
  if (soort === 'kattenoog' || soort === 'halverand' || soort === 'schildpad') {
    fijnBril(v, H, soort, kleur);
    return;
  }
  for (const e of [cx - 5, cx + 2]) {
    if (soort === 'hartjes') {
      const hart = ['x.x.x', 'xxxxx', '.xxx.', '..x..'];
      hart.forEach((rij, i) => {
        for (let k = 0; k < 5; k++) if (rij[k] === 'x') v.p(e - 1 + k, f + 1, ez + 2 - i, rij === 'xxxxx' && k > 0 && k < 4 ? '#8E1B2C' : kleur);
      });
      continue;
    }
    for (let x = e - 1; x <= e + 3; x++)
      for (let z = ez - 1; z <= ez + 2; z++) {
        const rand = x === e - 1 || x === e + 3 || z === ez - 1 || z === ez + 2;
        const hoek = (x === e - 1 || x === e + 3) && (z === ez - 1 || z === ez + 2);
        if (soort === 'zon') {
          if (!(hoek && z === ez - 1)) v.p(x, f, z, x === e && z === ez + 1 ? '#56607A' : kleur);
          continue;
        }
        if (soort === 'veiligheid') {
          v.p(x, f + 1, z, rand ? kleur : '#E6F0F8');
          continue;
        }
        if (!rand) continue;
        if (soort === 'rond' && hoek) continue;
        v.p(x, f, z, kleur);
        if (soort === 'dik' && z === ez + 2) v.p(x, f + 1, z, kleur);
      }
  }
  if (soort === 'veiligheid') for (let x = cx - 2; x < cx + 2; x++) v.p(x, f + 1, ez + 2, kleur);
  v.p(cx - 1, soort === 'hartjes' || soort === 'veiligheid' ? f + 1 : f, ez + 1, kleur);
  v.p(cx, soort === 'hartjes' || soort === 'veiligheid' ? f + 1 : f, ez + 1, kleur);
  for (let y = H.cy + 1; y < f; y++) {
    v.zij(H.hx0 - 1, H.hx1, y, ez + 1, kleur);
    for (let x = H.hx1 + 1; x >= H.hx0; x--)
      if (v.g(x, y, ez + 1)) {
        v.p(x, y, ez + 1, kleur);
        break;
      }
  }
}

/**
 * Kattenoog, halve rand en schildpad. Een glas is vijf breed en vier hoog zoals de andere;
 * het verschil zit in wat er van de rand getekend wordt.
 * - kattenoog: een donkere bovenrand die aan de buitenkant een pixel opwipt, en onderaan een
 *   lichte, ingekorte rand;
 * - halve rand: enkel boven donker (zoals een browline), de zijkanten en de onderkant dun zilver;
 * - schildpad: rond, in bruin met lichtere vlekjes, en zonder hoeken.
 */
function fijnBril(v: Grid, H: Head, soort: string, kleur: string) {
  const { cx, hf: f, ez } = H;
  const licht = soort === 'kattenoog' ? '#B89AA8' : '#B4BAC6';
  const vlek = (x: number, z: number) => (h3(x, 3, z) % 3 === 0 ? '#B07A45' : kleur);
  for (const [e, side] of [
    [cx - 5, 1],
    [cx + 2, -1],
  ] as const) {
    const buiten = side > 0 ? e - 1 : e + 3;
    for (let x = e - 1; x <= e + 3; x++)
      for (let z = ez - 1; z <= ez + 2; z++) {
        const zijkant = x === e - 1 || x === e + 3;
        const boven = z === ez + 2;
        const onder = z === ez - 1;
        if (!zijkant && !boven && !onder) continue;
        const hoek = zijkant && (boven || onder);
        if (soort === 'schildpad') {
          if (hoek) continue;
          v.p(x, f, z, vlek(x, z));
          continue;
        }
        if (soort === 'kattenoog') {
          if (onder && x === buiten) continue;
          v.p(x, f, z, boven || (zijkant && x === buiten && z === ez + 1) ? kleur : licht);
          continue;
        }
        // Halve rand.
        if (onder && zijkant) continue;
        v.p(x, f, z, boven || (zijkant && z === ez + 1) ? kleur : licht);
      }
    // De punt van het kattenoog, schuin naar buiten en omhoog.
    if (soort === 'kattenoog') v.p(buiten - side, f, ez + 3, kleur);
  }
  const brug = soort === 'schildpad' ? '#5E3B22' : kleur;
  v.p(cx - 1, f, ez + 1, brug);
  v.p(cx, f, ez + 1, brug);
  const poot = soort === 'schildpad' ? '#5E3B22' : kleur;
  for (let y = H.cy + 1; y < f; y++) {
    v.zij(H.hx0 - 1, H.hx1, y, ez + 1, poot);
    for (let x = H.hx1 + 1; x >= H.hx0; x--)
      if (v.g(x, y, ez + 1)) {
        v.p(x, y, ez + 1, poot);
        break;
      }
  }
}

// ── Hoofddeksels ──────────────────────────────────────────────────────────

/**
 * Hoe breed het hoofd met het haar is op de hoogte van de rand van een hoed: een hoed met
 * een vaste maat zat op een hoofd met veel haar als een schoteltje erbovenop, met het haar
 * er rondom onderuit. Met deze maat sluit de hoed rond wat er staat. Begrensd, zodat een
 * afro geen sombrero krijgt: wat dan nog uitsteekt, komt onder de rand uit.
 */
export type Fit = { rx: number; ry: number; oy: number; front: number; back: number };
function pasvorm(v: Grid, H: Head, z0: number, z1: number): Fit {
  let x0 = H.cx;
  let x1 = H.cx;
  let y0 = H.cy;
  let y1 = H.cy;
  for (let x = H.hx0 - 8; x < H.hx1 + 8; x++)
    for (let y = H.hy0 - 8; y < H.hy1 + 8; y++)
      for (let z = z0; z < z1; z++)
        if (v.g(x, y, z)) {
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x + 1);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y + 1);
        }
  const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
  const rx = clamp(Math.max(H.cx - x0, x1 - H.cx), 7, 9.5) + 0.6;
  const yb = Math.max(y0, H.cy - 9);
  const yf = Math.min(y1, H.cy + 8);
  const ry = clamp((yf - yb) / 2, 6, 8.5) + 0.6;
  const oy = clamp((yb + yf) / 2 - H.cy, -2, 1);
  return { rx, ry, oy, front: Math.round(H.cy + oy + ry), back: Math.round(H.cy + oy - ry) };
}

/**
 * Wat een hoofddeksel uit `stukken/hoofd.ts` meekrijgt: de pasvorm rond het haar (`F`, met
 * `ym` het midden in y), de rand waar het op het hoofd rust, en `koepel` en `schijf` zoals de
 * hoofddeksels hier ze gebruiken. `voor` kleurt het voorste blokje in kolom x op hoogte z.
 */
export type HatKit = {
  v: Grid;
  H: Head;
  F: Fit;
  ym: number;
  rand: number;
  koepel: (z0: number, z1: number, grow: number, c: Paint, rond?: number) => void;
  schijf: (z: number, rx: number, ry: number, c: Paint, oy?: number, binnen?: number) => void;
  voor: Front;
  h3: (x: number, y: number, z: number) => number;
  mix: typeof mix;
  shade: typeof shade;
  logo: typeof logo;
  /** Of dit blokje nog haar is: getekend door het kapsel en sindsdien niet overschilderd. */
  isHaar: (x: number, y: number, z: number) => boolean;
  /** Hetzelfde voor de baard. */
  isBaard: (x: number, y: number, z: number) => boolean;
};
/** Wat het kapsel en de baard tekenden: het rooster ervoor, erna en na de baard (zie `buildFigure`). */
type Sporen = { voor: Color[]; haar: Color[]; baard: Color[] };
/** Een hoofddeksel uit `stukken/hoofd.ts`. */
export type HatDef = {
  /** Zoveel rijen onder de kruin rust het op het hoofd (standaard 3; een muts 4). */
  diep?: number;
  /** Wat er van het haar boven de rand blijft: `weg` (standaard), `boven` (enkel boven de kruin weg, zoals een kroon) of `alles`. */
  haar?: 'weg' | 'boven' | 'alles';
  /** Zo hoog dat het gezicht op de tegel van je avatar niet meer in beeld zou zijn: daar staat je figuur wat kleiner. */
  ruim?: boolean;
  teken: (k: HatKit) => void;
};

function hoed(v: Grid, h: string | null, H: Head, sporen: Sporen | null = null) {
  if (!h) return;
  const { hx0, hx1, hz1, cx, cy } = H;
  const meer: HatDef | undefined = HOEDEN[h];
  // Een muts en een kerstmuts zakken tot net boven de wenkbrauwen, een pet iets minder.
  const rand = meer ? hz1 - (meer.diep ?? 3) : h === 'muts' || h === 'kerstmuts' || h === 'haai' ? hz1 - 4 : hz1 - 3;
  const F = pasvorm(v, H, rand, rand + 2);
  const ym = cy + F.oy;
  // Wat boven de rand van de hoed uitsteekt (haar), gaat eronder.
  // Bij een kroon pas boven de rand, zodat je het haar erin ziet.
  if (!['koptelefoon', 'zonnebrilop'].includes(h) && meer?.haar !== 'alles') {
    const z0 = h === 'kroon' || meer?.haar === 'boven' ? hz1 + 1 : rand + 2;
    for (let x = hx0 - 9; x < hx1 + 9; x++) for (let y = 0; y < v.Y; y++) for (let z = z0; z < v.Z; z++) v.p(x, y, z, null);
  }
  /** Een koepel die onderaan rond het hoofd sluit en bovenaan afrondt. */
  const koepel = (z0: number, z1: number, grow: number, c: Paint, rond = 3) => {
    for (let x = hx0 - 9; x < hx1 + 9; x++)
      for (let y = 0; y < v.Y; y++)
        for (let z = z0; z < z1; z++) {
          const t = (z + 0.5 - z0) / (z1 - z0);
          const s = Math.sqrt(Math.max(0, 1 - Math.pow(t, rond)));
          const sx = (F.rx + grow) * s;
          const sy = (F.ry + grow) * s;
          if (sx > 0 && ((x + 0.5 - cx) / sx) ** 2 + ((y + 0.5 - ym) / sy) ** 2 <= 1) v.p(x, y, z, c);
        }
  };
  /** Een platte schijf (een klep, een rand) op hoogte z. */
  const schijf = (z: number, rx: number, ry: number, c: Paint, oy = 0, binnen = 0) => {
    for (let x = hx0 - 9; x < hx1 + 9; x++)
      for (let y = 0; y < v.Y; y++) {
        const d = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - ym - oy) / ry) ** 2;
        if (d <= 1 && d >= binnen) v.p(x, y, z, c);
      }
  };
  if (meer) {
    const was = (na: Color[] | undefined, ervoor: Color[] | undefined) => (x: number, y: number, z: number) => {
      if (!na || !ervoor || !v.ok(x, y, z)) return false;
      const i = v.i(x, y, z);
      return na[i] !== null && na[i] !== ervoor[i] && v.a[i] === na[i];
    };
    meer.teken({
      v,
      H,
      F,
      ym,
      rand,
      koepel,
      schijf,
      voor: (x, z, c) => v.voor(x, z, 0, F.front + 1, c),
      h3,
      mix,
      shade,
      logo,
      isHaar: was(sporen?.haar, sporen?.voor),
      isBaard: was(sporen?.baard, sporen?.haar),
    });
    return;
  }
  switch (h) {
    case 'pet':
    case 'petachter': {
      const pc: Fn = (x, y, z) => (h3(x, y, z) % 6 ? '#22305A' : '#283766');
      koepel(rand, hz1 + 4, 0, pc);
      // Een naad over het midden en een knopje bovenop.
      for (let y = 0; y < v.Y; y++)
        for (let z = hz1 + 4; z > rand; z--)
          if (v.g(cx, y, z)) {
            v.p(cx, y, z, '#1B2748');
            break;
          }
      v.p(cx, Math.round(ym), hz1 + 4, K.geel);
      const achter = h === 'petachter';
      // De klep: vanaf de rand van de pet naar voren (of naar achteren), smaller naar het eind.
      for (let x = Math.floor(cx - F.rx); x < cx + F.rx; x++)
        for (let k = 0; k <= 5; k++) {
          if (Math.abs(x + 0.5 - cx) > F.rx - 1.5 - Math.max(0, k - 2) * 1.2) continue;
          const y = achter ? F.back - k : F.front - 1 + k;
          v.p(x, y, rand, k === 0 ? pc : '#1B2748');
        }
      if (!achter) logo((x, z, c) => v.voor(x, z, 0, F.front + 1, c), cx, rand + 3, K.geel, true);
      break;
    }
    case 'muts':
      koepel(rand, hz1 + 4, 0.2, (x, y, z) => (z < rand + 3 ? ((x + z) % 2 ? K.geel : '#F2C533') : (x + y) % 2 ? '#22305A' : '#283766'), 2.4);
      for (let x = cx - 2; x < cx + 2; x++)
        for (let y = Math.round(ym) - 2; y < Math.round(ym) + 2; y++)
          for (let z = hz1 + 3; z < hz1 + 7; z++)
            if ((x + 0.5 - cx) ** 2 + (y + 0.5 - ym) ** 2 + (z - hz1 - 4.5) ** 2 <= 4.2) v.p(x, y, z, h3(x, y, z) % 2 ? K.geel : '#F2C533');
      break;
    case 'zonnebrilop': {
      // Een zonnebril bovenop het haar geschoven: op het hoogste punt, net achter de pony.
      const y = Math.min(H.hy1 - 3, F.front - 3);
      for (const e of [cx - 5, cx + 1]) {
        for (let x = e; x < e + 4; x++) {
          let z = v.Z - 1;
          while (z > 0 && !v.g(x, y, z) && !v.g(x, y + 1, z)) z--;
          v.p(x, y, z + 1, x === e || x === e + 3 ? '#1B1F2A' : '#3A2A4D');
          v.p(x, y + 1, z + 1, '#1B1F2A');
        }
      }
      for (let x = cx - 1; x < cx + 1; x++) {
        let z = v.Z - 1;
        while (z > 0 && !v.g(x, y, z)) z--;
        v.p(x, y, z + 1, '#1B1F2A');
      }
      break;
    }
    case 'koptelefoon': {
      // De beugel volgt het haar: zo ligt hij erop en niet erin.
      const zt = Math.max(hz1 + 1, ...[cx - 3, cx, cx + 2].map((x) => {
        let z = v.Z - 1;
        while (z > 0 && !v.g(x, cy, z)) z--;
        return z + 1;
      }));
      const wx = Math.ceil(F.rx - 0.6);
      for (let z = H.hz0 + 5; z <= zt; z++) {
        const q = Math.max(0, z - zt + 3);
        for (const y of [cy, cy + 1]) {
          v.p(cx - wx - 1 + q, y, z, K.zwart);
          v.p(cx + wx - q, y, z, K.zwart);
        }
      }
      for (let x = cx - wx + 2; x < cx + wx - 2; x++) {
        v.p(x, cy, zt, K.zwart);
        v.p(x, cy + 1, zt, K.zwart);
      }
      [
        [Math.min(hx0, cx - wx) - 3, Math.min(hx0, cx - wx)],
        [Math.max(hx1, cx + wx), Math.max(hx1, cx + wx) + 3],
      ].forEach((s, i) => {
        v.box(s[0], cy - 2, H.hz0 + 3, s[1], cy + 4, H.hz0 + 10, (x, y) => {
          const buiten = i === 0 ? x === s[0] : x === s[1] - 1;
          return buiten ? (y === cy || y === cy + 1 ? '#F2C533' : K.geel) : K.zwart;
        });
      });
      break;
    }
    case 'helm': {
      const hc: Fn = (x, y, z) => (h3(x, y, z) % 7 ? K.geel : '#F2C533');
      schijf(rand, F.rx + 1.6, F.ry + 1.8, hc, 0.6);
      koepel(rand + 1, hz1 + 6, 0, hc, 2.2);
      // Een rib over het midden en een wit plaatje vooraan.
      for (let y = 0; y < v.Y; y++)
        for (let z = hz1 + 6; z > rand + 2; z--)
          if (v.g(cx, y, z)) {
            v.p(cx - 1, y, z + 1, '#EDBD22');
            v.p(cx, y, z + 1, '#EDBD22');
            break;
          }
      v.box(cx - 2, F.front - 1, rand + 2, cx + 2, F.front + 1, rand + 4, K.wit);
      break;
    }
    case 'lashelm': {
      // Een lashelm met het vizier omhoog, aan twee knoppen opzij.
      const lc: Fn = (x, y, z) => (h3(x, y, z) % 5 ? '#3A3F4D' : '#30343F');
      koepel(rand, hz1 + 4, 0.3, lc);
      const wx = Math.ceil(F.rx);
      for (const x of [cx - wx - 1, cx + wx]) v.box(x, cy - 1, rand - 1, x + 1, cy + 2, rand + 2, '#2B2F3A');
      for (let x = cx - wx; x < cx + wx; x++)
        for (let k = 0; k < 8; k++) {
          const y = F.front - 1 - Math.floor(k * 0.45);
          const z = hz1 + 1 + k;
          const venster = k >= 3 && k <= 5 && x > cx - 5 && x < cx + 4;
          v.p(x, y, z, venster ? '#2F7A4A' : lc(x, y, z));
        }
      break;
    }
    case 'haai': {
      // Een knuffelhaai die je hoofd opeet: je gezicht zit in zijn open bek, de tanden over
      // je voorhoofd, de ogen opzij, de rugvin bovenop en zijn lijf loopt naar achteren
      // smaller uit tot een staart.
      const blauw: Fn = (x, y, z) => (h3(x, y, z) % 6 ? '#7C98B8' : '#7090B0');
      const buik = '#EEF2F6';
      const yf = F.front + 1;
      const yb = 1;
      const zc = rand + 1;
      const prof = (u: number) => {
        const lijf = u < 0.5 ? 0.3 + 0.7 * Math.sin(((u / 0.5) * Math.PI) / 2) : 1;
        const snuit = u > 0.82 ? Math.sqrt(Math.max(0, 1 - ((u - 0.82) / 0.18) ** 2 * 0.55)) : 1;
        return lijf * snuit;
      };
      for (let y = yb; y < yf; y++) {
        const u = (y + 0.5 - yb) / (yf - yb);
        const p = prof(u);
        const rx = (F.rx + 0.6) * p;
        const rz = 6.6 * p;
        for (let x = hx0 - 9; x < hx1 + 9; x++)
          for (let z = rand; z < zc + 8; z++) {
            if (((x + 0.5 - cx) / rx) ** 2 + ((z + 0.5 - zc) / rz) ** 2 > 1) continue;
            // De buik is licht: onderaan opzij, waar het lijf naar binnen draait.
            const opzij = Math.abs(x + 0.5 - cx) > rx * 0.72;
            v.p(x, y, z, z < zc && opzij ? buik : blauw);
          }
      }
      // De bek: een roze rand vooraan met twee rijen tanden die over je voorhoofd hangen.
      for (let x = Math.floor(cx - F.rx); x < cx + F.rx; x++) {
        const y = v.voor(x, rand, 0, v.Y, '#C2566A');
        if (y < 0) continue;
        v.p(x, y, rand + 1, v.g(x, y, rand + 1) ? '#7090B0' : null);
        const k = (x - cx + 30) % 3;
        if (k !== 2) v.p(x, y, rand - 1, K.wit);
        if (k === 0) v.p(x, y, rand - 2, K.wit);
      }
      // Ogen opzij, net achter de snuit: zwart met een glimlicht.
      const ye = F.front - 2;
      for (const kant of [-1, 1]) {
        let x = kant < 0 ? hx0 - 9 : hx1 + 8;
        while (x !== cx && !v.g(x, ye, rand + 3)) x -= kant;
        v.p(x, ye, rand + 3, K.zwart);
        v.p(x, ye, rand + 4, K.zwart);
        v.p(x, ye + 1, rand + 3, K.zwart);
        v.p(x, ye + 1, rand + 4, K.wit);
      }
      // De rugvin: een driehoek die naar achteren helt.
      const yv = Math.round(ym) - 1;
      let top = zc + 8;
      while (top > rand && !v.g(cx, yv, top)) top--;
      for (let k = 0; k < 6; k++)
        for (let j = 0; j < 5 - k; j++) v.box(cx - 1, yv + 2 - j - Math.ceil(k * 0.7), top + 1 + k, cx + 1, yv + 3 - j - Math.ceil(k * 0.7), top + 2 + k, blauw);
      // De staart: twee lobben aan het einde, de bovenste het langst.
      for (let k = 0; k < 7; k++) v.box(cx - 1, 0, zc + k, cx + 1, yb + 2 - Math.floor(k / 3), zc + k + 1, blauw);
      for (let k = 1; k < 4; k++) v.box(cx - 1, 0, zc - k, cx + 1, yb + 2 - Math.floor(k / 2), zc - k + 1, blauw);
      break;
    }
    case 'studentenpet': {
      const nc: Fn = (x, y) => (h3(x, y, 1) % 5 ? '#22305A' : '#283766');
      // De band met de gouden boord rond het hoofd, de platte bol erboven.
      koepel(rand, rand + 3, 0, (_x, _y, z) => (z === rand ? '#22305A' : K.goud), 99);
      koepel(rand + 3, rand + 4, 0.3, nc, 99);
      schijf(rand + 4, F.rx + 2.2, F.ry + 2, nc);
      schijf(rand + 5, F.rx + 2.2, F.ry + 2, nc);
      schijf(rand + 6, F.rx + 1.4, F.ry + 1.2, '#283766');
      for (let x = cx - 5; x < cx + 5; x++) for (let k = 0; k < 3; k++) if (Math.abs(x + 0.5 - cx) < 5 - k) v.p(x, F.front - 1 + k, rand, '#111318');
      break;
    }
    case 'afstudeerhoed': {
      koepel(rand, rand + 4, 0, '#1B1F2A', 99);
      const zt = rand + 4;
      const yc = Math.round(ym);
      v.box(cx - 11, yc - 11, zt, cx + 11, yc + 11, zt + 1, K.zwart);
      v.p(cx - 1, yc, zt + 1, K.goud);
      v.p(cx, yc, zt + 1, K.goud);
      for (let x = cx - 1; x < cx + 11; x++) v.p(x, yc, zt + 1, K.goud);
      for (let z = zt - 6; z <= zt; z++) v.p(cx + 11, yc, z, K.goud);
      v.box(cx + 10, yc - 1, zt - 9, cx + 12, yc + 1, zt - 6, K.franje);
      break;
    }
    case 'kerstmuts': {
      koepel(rand, rand + 3, 0.5, (x, y, z) => (h3(x, y, z) % 3 ? K.wit : '#E6E9EE'), 99);
      for (let z = rand + 3; z < hz1 + 9; z++) {
        const t = (z - rand - 3) / (hz1 + 9 - rand - 3);
        const rx = (F.rx - 0.4) * (1 - t) + 1;
        const ry = (F.ry - 0.4) * (1 - t) + 1;
        const ox = t * t * 7;
        for (let x = hx0 - 9; x < hx1 + 12; x++)
          for (let y = 0; y < v.Y; y++)
            if (((x + 0.5 - cx - ox) / rx) ** 2 + ((y + 0.5 - ym) / ry) ** 2 <= 1) v.p(x, y, z, h3(x, y, z) % 6 ? K.rood : '#B12F26');
      }
      const yc = Math.round(ym);
      v.box(cx + 6, yc - 2, hz1 + 6, cx + 10, yc + 2, hz1 + 10, K.wit);
      break;
    }
    case 'kroon': {
      // Een gouden ring rond het hoofd met haar, met punten.
      const wx = Math.ceil(F.rx - 0.6);
      const y0 = Math.floor(ym - F.ry + 0.6);
      const y1 = Math.ceil(ym + F.ry - 0.6);
      for (let x = cx - wx; x < cx + wx; x++)
        for (let y = y0; y < y1; y++) {
          const ex = Math.min(x - (cx - wx), cx + wx - 1 - x);
          const ey = Math.min(y - y0, y1 - 1 - y);
          if (ex > 0 && ey > 0) continue;
          if (ex === 0 && ey === 0) continue;
          for (let z = hz1 - 1; z < hz1 + 2; z++) v.p(x, y, z, K.goud);
          if ((x + y) % 4 === 0) {
            v.p(x, y, hz1 + 2, K.goud);
            v.p(x, y, hz1 + 3, '#F5D56A');
          }
        }
      v.p(cx - 1, y1 - 1, hz1, K.rood);
      v.p(cx, y1 - 1, hz1, K.rood);
      v.p(cx - wx + 3, y1 - 1, hz1, '#3B5BC0');
      v.p(cx + wx - 4, y1 - 1, hz1, '#2F9E6B');
      break;
    }
    default:
      break;
  }
}

// ── Draaien en tekenen ────────────────────────────────────────────────────

/** Een kwartslag (of meer) om de verticale as. */
export function turn(v: Grid, k: number): Grid {
  let w = v;
  for (let n = 0; n < ((k % 4) + 4) % 4; n++) {
    const r = new Grid(w.Y, w.X, w.Z);
    for (let x = 0; x < w.X; x++)
      for (let y = 0; y < w.Y; y++)
        for (let z = 0; z < w.Z; z++) {
          const c = w.a[w.i(x, y, z)];
          if (c) r.a[r.i(w.Y - 1 - y, x, z)] = c;
        }
    r.meta = w.meta;
    w = r;
  }
  return w;
}

function picture(w: number, h: number): Picture {
  return { w, h, d: new Uint8ClampedArray(w * h * 4) };
}
function put(im: Picture, px: number, py: number, c: string, f: number) {
  if (px < 0 || py < 0 || px >= im.w || py >= im.h) return;
  const [r, g, b] = rgb(c);
  const o = (py * im.w + px) * 4;
  im.d[o] = Math.min(255, r * f);
  im.d[o + 1] = Math.min(255, g * f);
  im.d[o + 2] = Math.min(255, b * f);
  im.d[o + 3] = 255;
}

/** Schuin van boven, zoals de stad: elk blokje 2 px breed, het dak lichter en rechts donkerder. */
export function iso(v: Grid, zmin = 0, zmax = v.Z): Picture {
  const im = picture(v.X + v.Y + 2, Math.floor((v.X + v.Y) / 2) + v.Z + 3);
  const oy = v.Z;
  for (let x = 0; x < v.X; x++)
    for (let y = 0; y < v.Y; y++)
      for (let z = zmin; z < zmax; z++) {
        const c = v.a[v.i(x, y, z)];
        if (!c) continue;
        const sx = x - y + v.Y;
        const sy = Math.floor((x + y) / 2) - z + oy;
        if (z + 1 >= zmax || !v.a[v.i(x, y, z + 1)]) {
          put(im, sx, sy, c, 1.13);
          put(im, sx + 1, sy, c, 1.13);
        } else {
          put(im, sx, sy, c, 1);
          put(im, sx + 1, sy, c, 0.78);
        }
        put(im, sx, sy + 1, c, 1);
        put(im, sx + 1, sy + 1, c, 0.76);
      }
  return im;
}

/** Recht van voren: wat dichter staat, is lichter. Voor een portret en de groepsfoto. */
export function front(v: Grid, zmin = 0): Picture {
  const im = picture(v.X, v.Z - zmin);
  for (let x = 0; x < v.X; x++)
    for (let z = zmin; z < v.Z; z++)
      for (let y = v.Y - 1; y >= 0; y--) {
        const c = v.a[v.i(x, y, z)];
        if (c) {
          put(im, x, v.Z - 1 - z, c, (0.82 + 0.18 * (y / v.Y)) * 1.06);
          break;
        }
      }
  return im;
}

/** Het beeld bijgesneden tot wat er staat, met `pad` doorzichtige pixels rond. */
export function crop(im: Picture, pad = 0): Picture {
  let minx = im.w;
  let miny = im.h;
  let maxx = -1;
  let maxy = -1;
  for (let y = 0; y < im.h; y++)
    for (let x = 0; x < im.w; x++)
      if (im.d[(y * im.w + x) * 4 + 3]) {
        if (x < minx) minx = x;
        if (x > maxx) maxx = x;
        if (y < miny) miny = y;
        if (y > maxy) maxy = y;
      }
  if (maxx < 0) return im;
  minx = Math.max(0, minx - pad);
  miny = Math.max(0, miny - pad);
  maxx = Math.min(im.w - 1, maxx + pad);
  maxy = Math.min(im.h - 1, maxy + pad);
  const w = maxx - minx + 1;
  const h = maxy - miny + 1;
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) d.set(im.d.subarray(((y + miny) * im.w + minx) * 4, ((y + miny) * im.w + minx + w) * 4), y * w * 4);
  return { w, h, d };
}

/** Wat je van een figuur toont: alles schuin, of een stuk ervan (voor de tegels van de kiezer). */
export type FigurePart = 'figuur' | 'portret' | 'hoofd' | 'boven' | 'onder' | 'voeten';

export function renderFigure(look: AppStudyLook, part: FigurePart = 'figuur', turns = 0): Picture {
  const v = buildFigure(look);
  const m = v.meta;
  if (part === 'portret') {
    const picture = crop(front(v, m.zT1 - 5), 1);
    // De tegel is zo breed als het beeld en snijdt onderaan af (`FigurePortrait`).
    const w = look.head && (HOEDEN as Record<string, HatDef>)[look.head]?.ruim ? Math.round(picture.h * 0.95) : 0;
    if (w <= picture.w) return picture;
    const wide = blank(w, picture.h);
    paste(wide, picture, Math.floor((w - picture.w) / 2), 0);
    return wide;
  }
  if (part === 'hoofd') return crop(front(v, m.zT1), 1);
  let zmin = 0;
  let zmax = v.Z;
  if (part === 'boven') {
    zmin = m.zT0 - 9;
    zmax = m.zT1 + 2;
  }
  if (part === 'onder') zmax = m.zT0 + 4;
  if (part === 'voeten') zmax = m.zb + 8;
  return crop(iso(turn(v, turns), zmin, zmax), 1);
}

/** Een beeld over een ander leggen op (x, y); doorzichtige pixels laten het onderste staan. */
export function paste(onto: Picture, im: Picture, ox: number, oy: number) {
  for (let y = 0; y < im.h; y++) {
    const ty = y + oy;
    if (ty < 0 || ty >= onto.h) continue;
    for (let x = 0; x < im.w; x++) {
      const tx = x + ox;
      if (tx < 0 || tx >= onto.w) continue;
      const s = (y * im.w + x) * 4;
      if (!im.d[s + 3]) continue;
      const t = (ty * onto.w + tx) * 4;
      onto.d[t] = im.d[s];
      onto.d[t + 1] = im.d[s + 1];
      onto.d[t + 2] = im.d[s + 2];
      onto.d[t + 3] = 255;
    }
  }
}

export function blank(w: number, h: number, fill?: string): Picture {
  const im = picture(w, h);
  if (fill) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) put(im, x, y, fill, 1);
  return im;
}
export function fillRect(im: Picture, x0: number, y0: number, w: number, h: number, c: string | ((x: number, y: number) => string)) {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) put(im, x, y, typeof c === 'function' ? c(x, y) : c, 1);
}
export { h3 as noise };
