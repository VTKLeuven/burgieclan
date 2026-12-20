import type { Body, BodyKit, Bottom, Color, Grid } from '../voxel';
import type { Naam } from './namen';

/**
 * Meer broeken en rokken (20 december 2026), zoals `BOTTOMS` in `voxel.ts`, met eventueel
 * `teken` voor wat de benen zelf niet tonen. Een naam moet ook in `NAMEN` en in het contract
 * (`STUDY_LOOK_ITEMS.bottom`) staan.
 *
 * Overgenomen uit een eerdere versie van de figuur op een kleiner raster, en hier opnieuw
 * getekend. `c` is de stof van de pijpen; `teken` kleurt daarna elk blokje dat nog broek is
 * opnieuw, met wat het van dat blokje weet (welk been, voor of opzij, hoe hoog), en zet er
 * wat bij: een wijde pijp, een omslag, zakken, een rok. Een blokje is broek zolang het de
 * kleur van de stof heeft; zo blijven de schoenen, de armen en de romp onaangeroerd.
 *
 * De benen: x van `R.legs[i][0]` tot `R.legs[i][1]` (0 is het rechterbeen, lage x, links in
 * beeld), y van `R.ly0` (achter) tot `R.ly1` (voor), z van `R.zb` tot `R.zT0`. De onderste
 * rijen zijn de schoen; de rij `R.zT0` is de band rond het middel, op de romp.
 */

type Stof = (x: number, y: number, z: number) => string;
type Verf<T> = (b: T) => Color | undefined;

// ── Hulpjes ────────────────────────────────────────────────────────────────

/** Een vaste ruis per blokje, zoals `h3` in voxel.ts, met een zout voor een tweede reeks. */
function ruis(x: number, y: number, z: number, zout = 0): number {
  let n = (Math.imul(x + zout * 101, 374761393) + Math.imul(y + zout * 211, 668265263) + Math.imul(z + zout * 307, 1442695041)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return (n ^ (n >>> 16)) >>> 0;
}
/** Een stof: meestal `a`, hier en daar `b`. */
const tex =
  (a: string, b: string, m = 6): Stof =>
  (x, y, z) =>
    ruis(x, y, z) % m === 0 ? b : a;

/** Een blokje van een broekspijp, met waar het zit. */
type Blok = {
  x: number;
  y: number;
  z: number;
  /** Welk been: 0 het rechter (lage x, links in beeld), 1 het linker. */
  i: number;
  voor: boolean;
  achter: boolean;
  buiten: boolean;
  binnen: boolean;
  /** Kolom over de breedte, 0 aan de buitenkant van het been (-1 erbuiten). */
  kol: number;
  /** Rij in de diepte, 0 achteraan. */
  diep: number;
  /** De middelste kolom (vooraan een vouw) en de middelste rij in de diepte (opzij een naad). */
  midden: boolean;
  zijnaad: boolean;
  /** Hoogte langs het been: 0 aan de enkel, 1 aan het kruis. */
  t: number;
  /** Rijen boven de zoom: de onderste rij broek boven de schoen is 0. */
  r: number;
  /** Een blokje dat erbij kwam, buiten het been. */
  los: boolean;
  stof: string;
};

/** Een blokje van de band rond het middel (en bij een vrouw de heupen). */
type Band = { x: number; y: number; z: number; voor: boolean; achter: boolean; zij: boolean; dx: number; stof: string };

/** Een blokje van een rok. */
type RokBlok = Band & { band: boolean; zoom: boolean };

/** Wat `teken` van de benen weet. */
type Maat = {
  k: BodyKit;
  v: Grid;
  R: Body;
  stof: Stof;
  /** De onderste rij boven een gewone schoen, en de bovenste rij van het been. */
  enkel: number;
  kruis: number;
  /** De onderste rij die broek is: boven een hoge schoen hoger dan `enkel`. */
  zoom: number;
  knie: number;
  /** Een hoogte langs het been: 0 de enkel, 1 het kruis. */
  at: (t: number) => number;
  /** Breedte en diepte van een been. */
  lw: number;
  ld: number;
  midY: number;
  midX: (i: number) => number;
  buitenX: (i: number) => number;
  is: (x: number, y: number, z: number) => boolean;
  blok: (i: number, x: number, y: number, z: number, los: boolean) => Blok;
};

function maat(k: BodyKit, stof: Stof): Maat {
  const { v, R } = k;
  const enkel = R.zb + 3;
  const kruis = R.zT0 - 1;
  const at = (t: number) => enkel + Math.round(t * (kruis - enkel));
  const lw = R.legs[0][1] - R.legs[0][0];
  const ld = R.ly1 - R.ly0;
  const midY = R.ly0 + Math.floor(ld / 2);
  const midX = (i: number) => (i === 0 ? R.legs[0][0] + Math.floor(lw / 2) : R.legs[1][1] - 1 - Math.floor(lw / 2));
  const buitenX = (i: number) => (i === 0 ? R.legs[0][0] : R.legs[1][1] - 1);
  // Wat nu broek is: de benen, de band rond het middel en bij een vrouw de heupen.
  const broek = new Set<number>();
  for (let x = R.x0 - 2; x < R.x1 + 2; x++)
    for (let y = R.yb - 2; y < R.yf + 2; y++)
      for (let z = R.zb; z <= R.zT0 + (k.vrouw ? 2 : 0); z++) {
        const g = v.g(x, y, z);
        if (!g) continue;
        const s = stof(x, y, z);
        if (z === R.zT0 ? g === k.shade(s, 0.92) : g === s) broek.add(v.i(x, y, z));
      }
  // De zoom: de onderste rij waar het hele been broek is (een schoen heeft altijd meer kleuren).
  let zoom = enkel;
  const [a, b] = R.legs[0];
  for (let z = R.zb; z < R.zT0; z++) {
    let vol = true;
    for (let x = a; x < b && vol; x++) for (let y = R.ly0; y < R.ly1 && vol; y++) vol = broek.has(v.i(x, y, z));
    if (vol) {
      zoom = z;
      break;
    }
  }
  const is = (x: number, y: number, z: number) => v.ok(x, y, z) && (z >= R.zT0 || z >= zoom) && broek.has(v.i(x, y, z));
  const blok = (i: number, x: number, y: number, z: number, los: boolean): Blok => {
    const [l0, l1] = R.legs[i];
    const kol = i === 0 ? x - l0 : l1 - 1 - x;
    return {
      x,
      y,
      z,
      i,
      voor: y >= R.ly1 - 1,
      achter: y <= R.ly0,
      buiten: kol <= 0,
      binnen: kol >= lw - 1,
      kol,
      diep: y - R.ly0,
      midden: x === midX(i),
      zijnaad: y === midY,
      t: (z - enkel) / Math.max(1, kruis - enkel),
      r: z - zoom,
      los,
      stof: stof(x, y, z),
    };
  };
  return { k, v, R, stof, enkel, kruis, zoom, knie: at(0.4), at, lw, ld, midY, midX, buitenX, is, blok };
}

/** Een broek: de stof, en wat `teken` erover en erbij zet. */
function broek(stof: Stof, teken: (m: Maat) => void): Bottom {
  return { c: stof, teken: (k) => teken(maat(k, stof)) };
}

/** Elk blokje van de pijpen dat nog broek is, opnieuw kleuren (`undefined` laat het staan). */
function benen(m: Maat, f: Verf<Blok>) {
  const { v, R } = m;
  R.legs.forEach(([a, b], i) => {
    for (let x = a; x < b; x++)
      for (let y = R.ly0; y < R.ly1; y++)
        for (let z = R.zb; z < R.zT0; z++) {
          if (!m.is(x, y, z)) continue;
          const c = f(m.blok(i, x, y, z, false));
          if (c !== undefined) v.p(x, y, z, c);
        }
  });
}

type Kant = 'buiten' | 'binnen' | 'voor' | 'achter';
/**
 * Een laag rond de pijpen, van rij `z0` tot `z1`, op de gekozen kanten en `d` blokjes ver
 * (voor `d` 2 eerst ook 1): een wijde pijp, een omslag, een zak opzij. Enkel waar het leeg is.
 */
function schil(m: Maat, z0: number, z1: number, kanten: Kant[], f: Verf<Blok>, d = 1) {
  const { v, R } = m;
  R.legs.forEach(([a, b], i) => {
    const bx = i === 0 ? a - d : b - 1 + d;
    const nx = i === 0 ? b - 1 + d : a - d;
    for (let z = Math.max(z0, R.zb); z < Math.min(z1, R.zT0); z++) {
      const plek: [number, number][] = [];
      if (kanten.includes('buiten')) for (let y = R.ly0; y < R.ly1; y++) plek.push([bx, y]);
      if (kanten.includes('binnen')) for (let y = R.ly0; y < R.ly1; y++) plek.push([nx, y]);
      if (kanten.includes('voor')) for (let x = a; x < b; x++) plek.push([x, R.ly1 - 1 + d]);
      if (kanten.includes('achter')) for (let x = a; x < b; x++) plek.push([x, R.ly0 - d]);
      for (const [x, y] of plek) {
        if (v.g(x, y, z)) continue;
        const c = f(m.blok(i, x, y, z, true));
        if (c !== undefined) v.p(x, y, z, c);
      }
    }
  });
}

/** Een blokje erbij, enkel waar het leeg is. */
function zet(m: Maat, x: number, y: number, z: number, c: string) {
  if (!m.v.g(x, y, z)) m.v.p(x, y, z, c);
}

/** De huid van het been onder rij `tot`, zoals onder een short in voxel.ts. */
function huid(m: Maat, b: Blok): string {
  return b.y === m.R.ly1 - 1 && b.x === m.R.legs[b.i][0] + 1 ? m.k.shade(m.k.skin, 0.88) : m.k.skin;
}
function bloot(m: Maat, tot: number) {
  benen(m, (b) => (b.z < tot ? huid(m, b) : undefined));
}

/** De band rond het middel (de onderste rij van de romp), en bij een vrouw de heupen. */
function taille(m: Maat, f: Verf<Band>) {
  const { v, R } = m;
  const zet: [number, number, number, Color][] = [];
  for (let z = R.zT0; z <= R.zT0 + 2; z++)
    for (let x = R.x0 - 2; x < R.x1 + 2; x++)
      for (let y = R.yb - 2; y < R.yf + 2; y++) {
        if (!m.is(x, y, z)) continue;
        const s = m.stof(x, y, z);
        const c = f({
          x,
          y,
          z,
          voor: !v.g(x, y + 1, z),
          achter: !v.g(x, y - 1, z),
          zij: !v.g(x - 1, y, z) || !v.g(x + 1, y, z),
          dx: x - (R.cx - 0.5),
          stof: z === R.zT0 ? m.k.shade(s, 0.92) : s,
        });
        if (c !== undefined) zet.push([x, y, z, c]);
      }
  for (const [x, y, z, c] of zet) v.p(x, y, z, c);
}

/**
 * Een rok van rij `zoom` tot het middel: per rij een doos rond de romp, `uit(z)` blokjes
 * breder (bij een vrouw een meer), met afgeronde hoeken. De benen eronder worden huid. Waar
 * `open` ja zegt, komt niets (een split). Armen en schoenen blijven staan.
 */
function rok(m: Maat, zoom: number, uit: (z: number) => number, f: Verf<RokBlok>, open?: (x: number, y: number, z: number) => boolean) {
  const { v, R, k } = m;
  bloot(m, R.zT0);
  const extra = k.vrouw ? 1 : 0;
  for (let z = zoom; z < R.zT0; z++) {
    const w = uit(z) + extra;
    const xa = R.x0 - w;
    const xb = R.x1 + w;
    const ya = R.yb - w;
    const yb = R.yf + w;
    for (let x = xa; x < xb; x++)
      for (let y = ya; y < yb; y++) {
        if (w >= 2 && (x === xa || x === xb - 1) && (y === ya || y === yb - 1)) continue;
        const g = v.g(x, y, z);
        if (g && !m.is(x, y, z)) continue;
        if (open?.(x, y, z)) continue;
        const rand = w >= 2 ? 1 : 0;
        const c = f({
          x,
          y,
          z,
          voor: y === yb - 1 || (y === yb - 2 && (x === xa || x === xb - 1) && rand === 1),
          achter: y === ya || (y === ya + 1 && (x === xa || x === xb - 1) && rand === 1),
          zij: x === xa || x === xb - 1 || ((x === xa + 1 || x === xb - 2) && (y === ya || y === yb - 1) && rand === 1),
          dx: x - (R.cx - 0.5),
          stof: m.stof(x, y, z),
          band: false,
          zoom: z === zoom,
        });
        if (c !== undefined) v.p(x, y, z, c);
      }
  }
  taille(m, (b) => f({ ...b, band: b.z === R.zT0, zoom: false }));
}

/**
 * Een ring rond de romp per rij `[z, w]`, `w` blokjes buiten de romp (bij een vrouw een
 * meer opzij en achteraan): een opgerolde overall, een tutu, platen van een harnas.
 */
function gordel(m: Maat, rijen: [number, number][], f: Verf<Band>) {
  const { v, R, k } = m;
  const vr = k.vrouw ? 1 : 0;
  for (const [z, w] of rijen) {
    const xa = R.x0 - w - vr;
    const xb = R.x1 + w + vr;
    const ya = R.yb - w - vr;
    const yb = R.yf + w;
    for (let x = xa; x < xb; x++)
      for (let y = ya; y < yb; y++) {
        if (w >= 2 && (x === xa || x === xb - 1) && (y === ya || y === yb - 1)) continue;
        if (v.g(x, y, z) && !m.is(x, y, z)) continue;
        const c = f({ x, y, z, voor: y === yb - 1, achter: y === ya, zij: x === xa || x === xb - 1, dx: x - (R.cx - 0.5), stof: m.stof(x, y, z) });
        if (c !== undefined) v.p(x, y, z, c);
      }
  }
}

/** Twee kontzakken bovenaan de achterkant van de benen; de bovenste rij in `boven`, met een klinknagel. */
function kontzakken(m: Maat, c: string, boven = c, klink?: string, rijen = 2) {
  const k0 = Math.floor((m.lw - 2) / 2);
  benen(m, (b) => {
    if (!b.achter || b.kol < k0 || b.kol > k0 + 1 || b.z > m.kruis - 1 || b.z < m.kruis - rijen) return undefined;
    if (b.z === m.kruis - 1 && rijen > 1) return klink && b.kol === k0 ? klink : boven;
    return c;
  });
}

/** Een zijzak op de buitenkant van de dij: drie diep, een blokje erbuiten, bovenaan een klep met een knoop. */
function zijzakken(m: Maat, c: string, klep: string, knoop: string) {
  const z0 = m.at(0.36);
  const z1 = m.at(0.6);
  schil(m, z0, z1 + 1, ['buiten'], (b) => (Math.abs(b.y - m.midY) > 1 ? undefined : b.z === z1 ? (b.y === m.midY ? knoop : klep) : c));
}

/** Twee koordjes vooraan aan de band, die twee rijen naar beneden hangen. */
function touwtjes(m: Maat, c: string) {
  const { v, R } = m;
  for (const x of [R.cx - 2, R.cx + 1]) {
    const y = v.voor(x, R.zT0, R.yb - 1, R.yf + 3, c);
    if (y < 0) continue;
    zet(m, x, y, R.zT0 - 1, c);
    zet(m, x, y, R.zT0 - 2, c);
  }
}

/** Een blokje op de voorkant van de band, op afstand `dx` van het midden. */
function bandVoor(m: Maat, dx: number, c: string) {
  const { R } = m;
  m.v.voor(Math.round(R.cx - 0.5 + dx), R.zT0, R.yb - 1, R.yf + 3, c);
}

/**
 * Het slabbetje van een tuinbroek op de borst, met bretels over de schouders en langs de
 * rug naar beneden. Enkel op de romp zelf (wat de kleur van het bovenstuk heeft), niet op
 * lang haar of een kraag.
 */
function slab(m: Maat, stof: Stof, rand: string, knoop: string, zak: string) {
  const { k, R, v } = m;
  const { cx, zT0, zT1 } = R;
  const top = zT0 + Math.round((zT1 - zT0) * 0.55);
  for (let x = cx - 3; x < cx + 3; x++)
    for (let z = zT0 + 1; z <= top; z++) {
      const kant = x === cx - 3 || x === cx + 2;
      const c = kant && z === top ? knoop : kant || z === top ? rand : (x === cx - 1 || x === cx) && z === top - 2 ? zak : stof(x, R.yf, z);
      k.F(x, z, c);
    }
  for (const x of [cx - 3, cx + 2]) {
    for (let z = top + 1; z < zT1 - 1; z++) k.F(x, z, rand);
    for (let y = R.yb; y < R.yf; y++) if (v.g(x, y, zT1 - 1) && v.g(x, y, zT1 - 1) === k.topc(x, y, zT1 - 1)) v.p(x, y, zT1 - 1, rand);
    for (let z = zT0 + 1; z < zT1 - 1; z++)
      for (let y = R.yb - 1; y < R.yf; y++) {
        const g = v.g(x, y, z);
        if (!g) continue;
        if (g === k.topc(x, y, z) || m.is(x, y, z)) v.p(x, y, z, rand);
        break;
      }
  }
}

// ── Patronen ───────────────────────────────────────────────────────────────

/** Madras: lichtblauwe en roze lijnen op zand. */
const madras: Stof = (x, y, z) => {
  const a = (x + y) % 4 === 0;
  const b = z % 4 === 0;
  return a && b ? '#B9A8C8' : a ? '#7FB7DA' : b ? '#E79AA8' : '#E8D9B0';
};

/** Een vlek camouflage: een golvend veld in vier tinten. */
const CAMO = ['#3E4A2C', '#5E6B3A', '#7D7A4F', '#A89A6E'];
const camo: Stof = (x, y, z) => {
  const f = Math.sin(0.9 * x + 0.5 * z) + Math.cos(0.8 * y - 0.7 * z) + 0.3 * (ruis(x, y, z) % 3);
  return CAMO[f < -0.5 ? 0 : f < 0.4 ? 1 : f < 1.2 ? 2 : 3];
};

/** Tartan: groen en blauw in blokjes, met een rode en een gele lijn. */
const tartan: Stof = (x, y, z) => {
  if ((x + y) % 8 === 0) return '#A8322A';
  if (z % 6 === 0) return '#E2B547';
  return (((x + y) >> 1) + (z >> 1)) % 2 === 0 ? '#1E3F64' : '#2C5E43';
};

/** De Melkweg: nevels in paars en roze op donkerblauw. */
const melkweg: Stof = (x, y, z) => {
  const f = Math.sin(0.7 * x + 0.45 * z) + Math.cos(0.9 * y - 0.3 * z);
  return f > 1.3 ? '#C46BB8' : f > 1.0 ? '#7A5BC7' : f > 0.4 ? '#3B3F8F' : '#1A1F4A';
};

/** Tekentjes van drie bij drie, met krijt. */
const GLYPHS = [
  ['.#.', '###', '.#.'],
  ['###', '...', '###'],
  ['.##', '.#.', '##.'],
  ['###', '#.#', '#.#'],
  ['###', '.#.', '###'],
  ['#.#', '.#.', '#.#'],
];
/** Kolom en breedte op het vlak van een blokje: de voorkant (van links), of de buitenkant (van voren). */
function vlak(m: Maat, b: Blok): { voor: boolean; col: number; breed: number } | null {
  if (b.los) return null;
  if (b.voor) return { voor: true, col: b.x - m.R.legs[b.i][0], breed: m.lw };
  if (b.buiten) return { voor: false, col: m.R.ly1 - 1 - b.y, breed: m.ld };
  return null;
}
function glyph(g: readonly string[], col: number, breed: number, z: number, midden: number): boolean {
  const c = col - ((breed - 3) >> 1);
  const r = midden + 1 - z;
  return r >= 0 && r < 3 && c >= 0 && c < 3 && g[r][c] === '#';
}

/** Een zaagtand van drie rijen, zoals de daklijn van het logo van VTK. */
const zaag = (x: number, y: number, rij: number) => {
  const s = (((x - y) % 3) + 3) % 3;
  return rij === 0 || (rij === 1 && s !== 0) || (rij === 2 && s === 2);
};

// ── De stukken ─────────────────────────────────────────────────────────────

export const ONDER: Record<string, Bottom> = {
  vtkjogger: broek(tex('#1B2747', '#16203B', 7), (m) => {
    const c = (b: Blok) => (b.r < 2 && !b.los ? '#0E1A36' : b.buiten && (b.diep === 2 || b.diep === 3) ? '#FFD23F' : b.stof);
    benen(m, c);
    // De stof poft boven de boord.
    schil(m, m.zoom + 2, m.zoom + 3, ['buiten', 'voor', 'achter'], c);
    touwtjes(m, '#F2F3F6');
  }),
  midirok: broek(tex('#3E6B57', '#39634F', 6), (m) => {
    const zoom = m.at(0.16);
    const wijd = m.at(0.45);
    rok(
      m,
      zoom,
      (z) => (z < wijd ? 1 : 0),
      (b) => (b.band ? '#2F5444' : b.zoom ? '#355E4C' : b.achter && Math.abs(b.dx) === 0.5 ? '#30594A' : b.stof),
    );
  }),
  flarelegging: broek(tex('#1C1D22', '#212329', 7), (m) => {
    benen(m, (b) => (b.buiten && b.zijnaad && b.t >= 0.15 && b.t <= 0.85 ? '#4A4E5C' : b.stof));
    // Onderaan wijd: twee rijen rondom (de onderste over de schoen), de derde enkel opzij.
    schil(m, m.zoom - 1, m.zoom + 2, ['buiten', 'voor', 'achter'], (b) => b.stof);
    schil(m, m.zoom - 1, m.zoom, ['buiten', 'voor'], (b) => b.stof, 2);
    schil(m, m.zoom + 2, m.zoom + 4, ['buiten'], (b) => b.stof);
  }),
  cargo: broek(tex('#7F7A55', '#78734F', 6), (m) => {
    benen(m, (b) => (b.r === 0 ? '#6C6846' : b.stof));
    zijzakken(m, '#6A6644', '#55522F', '#C9C29A');
    kontzakken(m, '#767150', '#6C6846');
    schil(m, m.zoom + 1, m.zoom + 2, ['buiten', 'voor', 'achter'], (b) => b.stof);
  }),
  ribfluweel: broek(
    (x, y) => ((x + y) % 2 === 0 ? '#844A2B' : '#9A5A36'),
    (m) => {
      benen(m, (b) => (b.r === 0 ? '#713F24' : b.stof));
      kontzakken(m, '#7A4427', '#713F24', undefined, 1);
    },
  ),
  kostuumbroek: broek(
    (x, y) => ((x + y) % 3 === 0 ? '#646B7D' : '#5C6375'),
    (m) => {
      benen(m, (b) => (b.r === 0 ? '#4C5262' : b.voor && b.midden ? '#7A8194' : b.stof));
      // De broek knikt op de schoen.
      schil(m, m.zoom - 1, m.zoom, ['voor'], () => '#4C5262');
      kontzakken(m, '#4C5262', '#4C5262', undefined, 1);
    },
  ),
  bermuda: broek(madras, (m) => {
    const zoom = m.at(0.4);
    bloot(m, zoom);
    schil(m, zoom, zoom + 1, ['buiten', 'voor', 'achter'], () => '#7FB7DA');
  }),
  fietsbroek: broek(tex('#1F2229', '#24272F', 8), (m) => {
    const zoom = m.at(0.5);
    bloot(m, zoom);
    benen(m, (b) => (b.z < zoom ? undefined : b.z === zoom ? '#3A3F4B' : b.buiten ? '#3E7BD6' : b.stof));
  }),
  urenloop: broek(tex('#1A2A52', '#1F3060', 7), (m) => {
    const zoom = m.at(0.66);
    bloot(m, zoom);
    benen(m, (b) => {
      if (b.z < zoom) return undefined;
      // Een split opzij: vooraan buiten de huid, met de gele bies erlangs omhoog.
      if (b.z < zoom + 2 && b.buiten && b.voor) return huid(m, b);
      if (b.z < zoom + 2 && b.buiten && b.diep === m.ld - 2) return '#FFD23F';
      if (b.z === zoom) return '#FFD23F';
      // Een startnummer op de linkerdij.
      const n = zoom + 2;
      if (b.i === 1 && b.voor && b.kol >= 1 && b.kol <= 3 && (b.z === n || b.z === n + 1)) return b.z === n && b.kol !== 2 ? '#1D2742' : '#F2F3F6';
      return b.stof;
    });
  }),
  ruwejeans: broek(
    (x, y, z) => (ruis(x, y, z) % 9 === 0 ? '#2E4170' : '#26365A'),
    (m) => {
      // De omslag toont de zelfkant: een rood draadje opzij.
      const omslag = (b: Blok) => (b.buiten && b.zijnaad ? '#C8372D' : '#E9E2D0');
      benen(m, (b) => (b.r === 0 ? omslag(b) : b.z === m.kruis && b.voor && b.buiten ? '#C77B3B' : b.stof));
      schil(m, m.zoom, m.zoom + 1, ['buiten', 'voor', 'achter'], omslag);
      kontzakken(m, '#1E2B4A', '#1E2B4A', '#C77B3B');
    },
  ),
  jeansrok: broek(tex('#4A6FA5', '#4468A0', 5), (m) => {
    const zoom = m.at(0.6);
    const zak = (b: RokBlok) => b.achter && b.z >= m.kruis - 2 && Math.abs(b.dx) >= 1.5 && Math.abs(b.dx) <= 3.5;
    rok(
      m,
      zoom,
      () => 0,
      (b) => {
        if (b.band) return '#3B5C8E';
        if (b.zoom) return (b.x + b.y) % 2 === 0 ? '#DCE6F2' : '#4A6FA5';
        if (b.voor && b.x === m.R.cx - 1) return b.z % 2 === 0 ? '#D9A441' : '#3B5C8E';
        if (zak(b)) return '#3B5C8E';
        return b.stof;
      },
    );
  }),
  kokerrok: broek(tex('#A8794E', '#A0724A', 6), (m) => {
    const zoom = m.at(0.24);
    rok(
      m,
      zoom,
      () => (m.k.vrouw ? -1 : 0),
      (b) => {
        if (b.band) return '#5A3B26';
        // Een split achteraan.
        if (b.achter && Math.abs(b.dx) === 0.5 && b.z < zoom + 3) return '#5E4029';
        return b.zoom ? '#93683F' : b.stof;
      },
    );
  }),
  olifantenpijp: broek(tex('#5F7FB0', '#5878A8', 6), (m) => {
    const c = (b: Blok) => (b.r <= 0 ? '#4F6E9E' : b.voor && b.midden && b.z % 2 === 0 && b.t >= 0.55 && b.t <= 0.9 ? '#7593C0' : b.stof);
    benen(m, c);
    // Wijd vanaf de knie, en onderaan nog breder, over de schoen.
    schil(m, m.zoom - 1, m.at(0.38) + 1, ['buiten', 'voor', 'achter'], c);
    schil(m, m.zoom - 1, m.zoom + 2, ['buiten', 'voor'], c, 2);
  }),
  culotte: broek(tex('#C99A2E', '#C1922A', 6), (m) => {
    const zoom = m.at(0.25);
    bloot(m, zoom);
    const c = (b: Blok) => (b.z === zoom ? '#B3871F' : b.stof);
    benen(m, (b) => (b.z < zoom ? undefined : c(b)));
    schil(m, zoom, m.at(0.85) + 1, ['buiten', 'voor', 'achter'], c);
    bandVoor(m, -1.5, '#7A5236');
    bandVoor(m, 1.5, '#7A5236');
  }),
  regenbroek: broek(tex('#F2C230', '#EDBC2C', 8), (m) => {
    const band = m.at(0.12);
    const c = (b: Blok) => {
      if (b.z === band) return '#DCE0E9';
      if (b.z % 4 === 0 && !b.voor) return '#E0AE2A';
      if (b.voor && b.kol === 1 && b.t >= 0.3 && b.t <= 0.85) return '#FFE27A';
      return b.stof;
    };
    benen(m, c);
    schil(m, m.zoom, m.at(0.5), ['voor', 'achter', 'buiten'], c);
  }),
  volantrok: broek(
    (x, y, z) => ((3 * x + y + 5 * z) % 7 === 0 ? '#F2F3F6' : '#9DB38A'),
    (m) => {
      const t1 = m.at(0.66);
      const t2 = m.at(0.33);
      rok(
        m,
        m.zoom,
        (z) => (z >= t1 ? 0 : z >= t2 ? 1 : 2),
        (b) => (b.band ? '#86A074' : b.z === t1 - 1 || b.z === t2 - 1 ? '#86A074' : b.stof),
      );
    },
  ),
  tennisrok: broek(
    (x, y) => ((x + y) % 2 === 0 ? '#DCE0E9' : '#F2F3F6'),
    (m) => {
      const zoom = m.at(0.62);
      rok(
        m,
        zoom,
        (z) => Math.floor((m.kruis - z) / 2),
        (b) => (b.band ? '#1A2A52' : b.zoom ? '#1A2A52' : b.z === zoom + 1 ? '#FFD23F' : b.stof),
      );
    },
  ),
  gescheurd: broek(tex('#6F93C2', '#6A8DBB', 6), (m) => {
    const { knie } = m;
    const gat = m.at(0.75);
    benen(m, (b) => {
      if (b.r === 0) return (b.x + b.y) % 2 === 0 ? '#F2F3F6' : '#5A7DAD';
      // Gaten op de knieën: huid in het midden, draadjes errond.
      if (b.voor && b.z >= knie - 1 && b.z <= knie + 1) {
        const rand = b.kol === 0 || b.kol === m.lw - 1;
        if (b.z === knie + 1) return rand ? b.stof : '#F2F3F6';
        return rand ? '#F2F3F6' : huid(m, b);
      }
      // Een klein gat hoog op de rechterdij.
      if (b.i === 0 && b.voor && (b.kol === 1 || b.kol === 2) && (b.z === gat || b.z === gat + 1)) return b.z === gat ? huid(m, b) : '#F2F3F6';
      if (b.voor && b.midden && b.z % 2 === 0 && b.t >= 0.55 && b.t <= 0.9) return '#8EADCF';
      return b.stof;
    });
    kontzakken(m, '#5A7DAD');
  }),
  pyjama: broek(
    (x, y) => ((x + y) % 3 === 0 ? '#EEF2F8' : '#A9C7E8'),
    (m) => {
      const c = (b: Blok) => (b.r === 0 ? '#33415F' : b.stof);
      benen(m, c);
      schil(m, m.zoom, m.at(0.75), ['voor', 'achter'], c);
      bandVoor(m, -0.5, '#33415F');
      bandVoor(m, 0.5, '#33415F');
    },
  ),
  tuinbroek: broek(
    (x, y) => ((x + y) % 3 === 0 ? '#DCE6F2' : '#2E4170'),
    (m) => {
      benen(m, (b) => (b.r === 0 ? '#2E4170' : b.stof));
      schil(m, m.zoom, m.zoom + 1, ['buiten', 'voor', 'achter'], () => '#2E4170');
      slab(m, m.stof, '#2E4170', '#D9A441', '#26365A');
    },
  ),
  werkbroek: broek(tex('#3C4456', '#384052', 6), (m) => {
    const { knie } = m;
    const band = m.at(0.15);
    benen(m, (b) => (b.r === 0 ? '#2E3544' : b.z === band ? '#D9DDE6' : b.voor && (b.z === knie || b.z === knie + 1) ? '#22252D' : b.stof));
    // Kniestukken, een blokje naar voren.
    schil(m, knie, knie + 2, ['voor'], () => '#22252D');
    // Links een zak met een duimstok, rechts een lus voor de hamer.
    const z0 = m.at(0.55);
    const z1 = m.at(0.75);
    benen(m, (b) => (b.i === 1 && b.buiten && b.z >= z0 && b.z <= z1 && Math.abs(b.y - m.midY) <= 1 ? '#2E3544' : undefined));
    const bx = m.buitenX(1) + 1;
    for (let z = z1 - 1; z <= z1 + 1; z++) zet(m, bx, m.midY, z, z === z1 ? '#1D2742' : '#FFD23F');
    zet(m, m.buitenX(0) - 1, m.midY, m.at(0.6), '#2E3544');
    zet(m, m.buitenX(0) - 1, m.midY, m.at(0.6) - 1, '#2E3544');
  }),
  skibroek: broek(
    (x, y, z) => (z % 3 === 0 ? '#285E92' : '#2F6DA8'),
    (m) => {
      const c = (b: Blok) => (b.r <= 0 ? '#22252D' : b.buiten && b.zijnaad && b.t >= 0.5 && b.t <= 0.75 ? '#AEB7C6' : b.stof);
      benen(m, c);
      schil(m, m.zoom - 1, m.kruis, ['buiten', 'voor', 'achter'], c);
    },
  ),
  kilt: broek(tartan, (m) => {
    const { R } = m;
    const zoom = m.at(0.48);
    rok(m, zoom, () => 0, (b) => (b.band ? '#3B2A20' : b.stof));
    // Kousen tot onder de knie, met een rood lintje opzij.
    const kous = m.at(0.26);
    benen(m, (b) => (b.z > kous ? undefined : b.z === kous ? (b.buiten && b.zijnaad ? '#B8352C' : '#D8CFB8') : '#E9E2D0'));
    // De sporran vooraan: een randje bont, leer en een gouden knipje.
    const y = R.yf + (m.k.vrouw ? 1 : 0);
    for (const x of [R.cx - 1, R.cx])
      for (let n = 0; n < 3; n++) zet(m, x, y, m.kruis - n, n === 0 ? '#E9E2D0' : n === 1 && x === R.cx ? '#D9A441' : '#6B4A35');
  }),
  leer: broek(tex('#5A2329', '#55212A', 9), (m) => {
    benen(m, (b) => {
      if (Math.abs(b.z - m.knie) <= 2 && (b.z - m.knie) % 2 === 0) return '#431A1F';
      if (b.voor && b.midden && ((b.t >= 0.6 && b.t <= 0.9) || (b.t >= 0.12 && b.t <= 0.3))) return '#8A3E46';
      return b.stof;
    });
  }),
  verfbroek: broek(tex('#EFEBE2', '#E9E4D9', 7), (m) => {
    const SPAT = ['#C8372D', '#4F7FD0', '#FFD23F', '#2F9E6B'];
    const spat = (x: number, y: number, z: number) => ruis(x, y, z, 3) % 11 === 0;
    benen(m, (b) => {
      if (spat(b.x, b.y, b.z)) return SPAT[ruis(b.x, b.y, b.z, 4) % 4];
      // Een op de drie druipt een rij naar beneden.
      if (spat(b.x, b.y, b.z + 1) && ruis(b.x, b.y, b.z + 1, 5) % 3 === 0) return SPAT[ruis(b.x, b.y, b.z + 1, 4) % 4];
      return b.buiten && b.zijnaad ? '#D9D3C4' : b.stof;
    });
    zet(m, m.buitenX(0) - 1, m.midY, m.at(0.6), '#D9D3C4');
    zet(m, m.buitenX(0) - 1, m.midY, m.at(0.6) - 1, '#D9D3C4');
  }),
  camouflage: broek(camo, (m) => {
    benen(m, (b) => (b.r === 0 ? '#3E4A2C' : b.stof));
    zijzakken(m, '#4A5530', '#323C24', '#A89A6E');
    schil(m, m.zoom + 1, m.zoom + 2, ['buiten', 'voor', 'achter'], (b) => b.stof);
  }),
  langeonderbroek: broek(
    (x, y, z) => ((x + y + z) % 2 === 0 ? '#B6362F' : '#C23A33'),
    (m) => {
      const { R } = m;
      // Het klepje achteraan, met twee knoopjes op de bovenste rij.
      const boven = R.zT0 + (m.k.vrouw ? 2 : 0);
      taille(m, (b) => (b.achter && Math.abs(b.dx) <= 2.5 ? (Math.abs(b.dx) === 1.5 && b.z === boven ? '#F2F3F6' : '#E0645C') : undefined));
      benen(m, (b) => (b.achter && b.binnen && b.z >= m.kruis - 1 ? '#E0645C' : b.r === 0 ? '#8E2A25' : undefined));
      for (let x = R.legs[0][1]; x < R.legs[1][0]; x++) zet(m, x, R.ly0, m.kruis, '#E0645C');
    },
  ),
  tutu: broek(tex('#F6D3DC', '#F2CBD5', 8), (m) => {
    const { R } = m;
    const tule = (b: Band) => ((b.x + b.y + b.z) % 3 === 0 ? '#E58AA5' : '#F2A7BC');
    const vr = m.k.vrouw ? 1 : 0;
    taille(m, () => '#F2A7BC');
    gordel(
      m,
      [
        [R.zT0, 1],
        [R.zT0 - 1, 3 - vr],
        [R.zT0 - 2, 2 - vr],
      ],
      tule,
    );
  }),
  codebroek: broek(tex('#1E2230', '#1B1F2C', 9), (m) => {
    const KLEUR = ['#7FB7DA', '#E79AA8', '#9CCB6B', '#E2B547'];
    benen(m, (b) => {
      const s = vlak(m, b);
      if (!s || b.z % 2 === 1) return b.stof;
      // Links een kantlijn met regelnummers, dan een regel code met wat inspringen.
      if (s.voor && s.col === 0) return '#3A3F52';
      const f = s.voor ? 0 : 1;
      const in0 = s.voor ? 1 : 0;
      const insprong = ruis(b.z, b.i, f, 1) % 2;
      const lengte = 1 + (ruis(b.z, b.i, f, 2) % 3);
      const col = s.col - in0 - insprong;
      if (ruis(b.z, b.i, f, 3) % 5 === 0 || col < 0 || col >= lengte) return b.stof;
      return KLEUR[ruis(b.z, b.i, f, 4) % 4];
    });
    // De cursor.
    const z = m.at(0.72) | 1;
    benen(m, (b) => (b.i === 1 && b.voor && b.midden && b.z === z ? '#F2F3F6' : undefined));
  }),
  printplaat: broek(
    (x, y, z) => (ruis(x, y, z) % 11 === 0 ? '#276B44' : '#2E7D4F'),
    (m) => {
      const chip = m.at(0.62);
      const led = m.at(0.25);
      benen(m, (b) => {
        // Een chip vooraan op elke dij, met pootjes opzij.
        if (b.voor && (b.z === chip || b.z === chip + 1)) {
          const binnen = m.lw - 1 - b.kol;
          if (binnen >= 1 && binnen <= 2) return '#1D2742';
          if (binnen === 3 || binnen === 0) return '#C9D1DE';
        }
        // En een ledje op het rechterscheen.
        if (b.i === 0 && b.voor && b.midden && b.z === led) return '#FF5A4A';
        // Sporen: stukjes rond de pijp en stukjes in de lengte, met een soldeerpunt waar ze kruisen.
        const col = (b.x + b.y) % 5 === 2;
        const rij = b.z % 5 === 0;
        const stuk = Math.floor(b.z / 5);
        if (rij && col) return '#C9D1DE';
        if (rij && (b.x + b.y + stuk) % 6 < 3) return '#E2B547';
        if (col && ruis(b.x + b.y, stuk, 1) % 2 === 0) return '#E2B547';
        return b.stof;
      });
      taille(m, (b) => ((b.x + b.y) % 3 === 0 ? '#C9D1DE' : '#1F5A38'));
    },
  ),
  blauwdruk: broek(
    (x, y, z) => ((x + y) % 3 === 0 || z % 3 === 0 ? '#3C6DB8' : '#2C5DA8'),
    (m) => {
      const tand = m.at(0.48);
      const a = m.at(0.12);
      const b1 = m.at(0.8);
      benen(m, (b) => {
        // Een tandwiel opzij op de linkerdij: een ring met een as.
        if (b.i === 1 && b.buiten && Math.abs(b.y - m.midY) <= 1 && Math.abs(b.z - tand) <= 1) return b.z === tand && b.y === m.midY ? '#2C5DA8' : '#E8F0FB';
        // Een maatlijn vooraan op het rechterbeen, met streepjes aan de uiteinden.
        if (b.i === 0 && b.voor && b.z >= a && b.z <= b1 && (b.midden || b.z === a || b.z === b1)) return '#E8F0FB';
        return b.stof;
      });
      // De tanden van het wiel steken uit.
      const bx = m.buitenX(1) + 1;
      for (const [y, z] of [
        [m.midY, tand + 2],
        [m.midY, tand - 2],
        [m.midY + 2, tand],
        [m.midY - 2, tand],
      ])
        benen(m, (b) => (b.i === 1 && b.buiten && b.y === y && b.z === z ? '#E8F0FB' : undefined));
      zet(m, bx, m.midY, tand, '#E8F0FB');
      // Een titelblok achteraan op het linkerbeen.
      benen(m, (b) => (b.i === 1 && b.achter && b.z >= m.kruis - 2 && b.z <= m.kruis - 1 && b.kol >= 1 && b.kol <= 3 ? '#E8F0FB' : undefined));
    },
  ),
  krijtbord: broek(
    (x, y, z) => (ruis(x, y, z) % 7 === 0 ? '#3C4C45' : '#2B3833'),
    (m) => {
      const niveaus = [m.at(0.22), m.at(0.68)];
      benen(m, (b) => {
        if (b.r === 0) return '#A87C4F';
        const s = vlak(m, b);
        if (s)
          for (const [n, midden] of niveaus.entries()) {
            const g = GLYPHS[ruis(n, b.i, s.voor ? 0 : 1, 7) % GLYPHS.length];
            if (glyph(g, s.col, s.breed, b.z, midden)) return '#E8EDE4';
          }
        return b.stof;
      });
      schil(m, m.zoom, m.zoom + 1, ['buiten', 'voor', 'achter'], () => '#A87C4F');
      // Een krijtje op de rand.
      zet(m, m.midX(1), m.R.ly1 + 1, m.zoom + 1, '#F2F3F6');
    },
  ),
  narrenbroek: broek(
    (x) => (x < 20 ? '#C8372D' : '#E2B547'),
    (m) => {
      const rood = (b: { x: number }) => b.x < m.R.cx;
      benen(m, (b) => {
        const d = Math.abs(b.kol - Math.floor(m.lw / 2)) + Math.abs(((b.z - m.enkel + 2) % 4) - 2);
        if (b.voor && d === 1) return rood(b) ? '#992626' : '#C2922A';
        return b.stof;
      });
      taille(m, (b) => (((b.x >> 1) + (b.z >> 1)) % 2 === 0 ? '#C8372D' : '#E2B547'));
      // Belletjes aan de enkels, voor en achter.
      for (const i of [0, 1]) {
        const x = i === 0 ? m.buitenX(0) - 1 : m.buitenX(1) + 1;
        for (const y of [m.R.ly0, m.R.ly1 - 1]) zet(m, x, y, m.zoom, '#F4D35E');
        zet(m, m.midX(i), m.R.ly1, m.zoom, '#F4D35E');
      }
    },
  ),
  overallmiddel: broek(tex('#D9662B', '#D2602A', 7), (m) => {
    const { R } = m;
    const band = m.at(0.12);
    benen(m, (b) => (b.r === 0 ? '#B5531F' : b.z === band ? '#DCE0E9' : b.stof));
    // Het bovenstuk opgerold rond het middel.
    gordel(
      m,
      [
        [R.zT0, 1],
        [R.zT0 + 1, 1],
      ],
      (b) => ((b.x + b.z) % 3 === 0 ? '#A64B1B' : '#B5531F'),
    );
    taille(m, (b) => ((b.x + b.z) % 3 === 0 ? '#A64B1B' : '#B5531F'));
    // De mouwen hangen opzij, met een donkere boord.
    const vr = m.k.vrouw ? 1 : 0;
    for (const x of [R.x0 - 2 - vr, R.x1 + 1 + vr])
      for (let n = 0; n < 5; n++) for (const y of [m.midY - 1, m.midY]) zet(m, x, y, R.zT0 - n, n === 4 ? '#B5531F' : '#D9662B');
    // De knoop vooraan.
    for (const x of [R.cx - 1, R.cx]) for (const z of [R.zT0, R.zT0 + 1]) zet(m, x, R.yf + 1, z, (x + z) % 2 === 0 ? '#A64B1B' : '#C25A22');
    zet(m, R.cx - 1, R.yf + 1, R.zT0 - 1, '#B5531F');
    zet(m, R.cx, R.yf + 1, R.zT0 - 2, '#B5531F');
  }),
  galajurk: broek(
    (x, _y, z) => ((x - z + 70) % 7 === 0 ? '#3A4A8F' : '#23306B'),
    (m) => {
      const { R } = m;
      const zoom = m.zoom;
      // Een split opzij: tot boven de knie zie je het linkerbeen.
      const sx = R.legs[1][0] + 1;
      const split = m.at(0.42);
      rok(
        m,
        zoom,
        (z) => Math.floor((m.kruis - z) / 4),
        (b) => {
          if (b.band) return '#1A2452';
          if (b.zoom && (b.voor || b.zij || b.achter) && (3 * b.x + b.y) % 4 === 0) return '#DCE6F7';
          return b.stof;
        },
        (x, y, z) => x >= sx && y >= R.ly1 - 1 && z <= split,
      );
    },
  ),
  skelet: broek(tex('#1D1F26', '#202229', 9), (m) => {
    const { knie } = m;
    const BOT = '#F0E6CC';
    const SCHADUW = '#CFC3A3';
    benen(m, (b) => {
      const breed = Math.abs(b.kol - Math.floor(m.lw / 2)) <= 1;
      if (b.voor) {
        // Het dijbeen met een knobbel aan elk eind, de knieschijf, het scheenbeen.
        if (b.z > knie + 1 && b.z < m.kruis && b.midden) return BOT;
        if ((b.z === knie + 1 || b.z === m.kruis) && breed) return BOT;
        if (b.z === knie && b.midden) return SCHADUW;
        if (b.z === knie - 1 && breed) return BOT;
        if (b.z > m.zoom && b.z < knie - 1 && b.midden) return BOT;
        if (b.z === m.zoom && breed) return SCHADUW;
      }
      // Het kuitbeen opzij.
      if (b.buiten && b.zijnaad && b.z > m.zoom && b.z < knie - 1) return SCHADUW;
      return b.stof;
    });
    schil(m, knie, knie + 1, ['voor'], (b) => (b.midden ? BOT : undefined));
    // Het bekken op de band.
    const hw = (m.R.x1 - m.R.x0) / 2;
    taille(m, (b) => (b.voor && Math.abs(b.dx) >= 1.5 && Math.abs(b.dx) <= hw - 1.5 ? BOT : '#16181E'));
  }),
  duikpak: broek(tex('#1D1F26', '#1A1C22', 9), (m) => {
    benen(m, (b) => {
      if (b.buiten) return '#2F6DA8';
      if (b.voor && Math.abs(b.z - m.knie) <= 1) return '#2F6DA8';
      if (b.voor && b.z % 5 === 0) return '#3A3F4B';
      if (b.achter && b.midden && b.r < 3) return '#AEB7C6';
      return b.stof;
    });
  }),
  robotbenen: broek(tex('#AEB7C6', '#A7B0BF', 9), (m) => {
    const { knie, R } = m;
    benen(m, (b) => {
      if (b.r === 0) return '#46506A';
      if (b.z % 4 === 0) return b.voor && (b.kol === 0 || b.kol === m.lw - 1) ? '#DCE0E9' : '#919BAE';
      if (b.voor && b.midden && b.z === m.at(0.25)) return '#7FE3FF';
      return b.stof;
    });
    taille(m, (b) => (b.voor && Math.abs(b.dx) === 0.5 ? '#E2B547' : '#46506A'));
    // Een schijf opzij op de knie.
    schil(m, knie - 1, knie + 2, ['buiten'], (b) => (Math.abs(b.y - m.midY) > 1 ? undefined : b.z === knie && b.y === m.midY ? '#46506A' : '#C77B3B'));
    // Zuigers achter de knie.
    R.legs.forEach(([a, b], i) => {
      const x = i === 0 ? b - 2 : a + 1;
      for (let z = knie - 3; z <= knie + 2; z++) zet(m, x, R.ly0 - 1, z, Math.abs(z - knie + 0.5) < 1 ? '#E2B547' : '#46506A');
    });
  }),
  harnas: broek(
    (_x, _y, z) => (z % 3 === 0 ? '#8C96AA' : Math.floor(z / 3) % 2 === 0 ? '#C9D1DE' : '#AEB7C6'),
    (m) => {
      const { knie, R } = m;
      // Kniestukken met een punt en een vleugeltje opzij.
      schil(m, knie - 1, knie + 2, ['voor'], () => '#C9D1DE');
      for (const i of [0, 1]) {
        zet(m, m.midX(i), R.ly1 + 1, knie, '#F2F3F6');
        zet(m, i === 0 ? m.buitenX(0) - 1 : m.buitenX(1) + 1, m.midY, knie, '#AEB7C6');
      }
      // Een rok van platen over de heupen, met gouden klinknagels.
      const plaat = (b: Band) => {
        if (b.voor && b.z === R.zT0 && Math.abs(b.dx) === 0.5) return '#7C8393';
        if (b.voor && b.z === R.zT0 && (b.x + 1) % 3 === 0) return '#E2B547';
        return b.z === R.zT0 ? '#C9D1DE' : '#8C96AA';
      };
      taille(m, plaat);
      gordel(
        m,
        [
          [R.zT0, 1],
          [R.zT0 - 1, 1],
        ],
        plaat,
      );
    },
  ),
  ruimtebroek: broek(tex('#F1F2F5', '#E6E9EF', 7), (m) => {
    const { knie, R } = m;
    const ring = m.at(0.05);
    const patch = m.at(0.75);
    const c = (b: Blok) => {
      if (Math.abs(b.z - knie) <= 1) return (b.z - knie) % 2 === 0 ? '#C3C9D4' : '#F1F2F5';
      if (b.z === ring) return '#C3C9D4';
      if (b.voor && b.i === 0 && (b.z === patch || b.z === patch + 1)) {
        const col = b.x - R.legs[0][0];
        if (col === 1) return '#4F7FD0';
        if (col === 2) return '#E2742F';
      }
      return b.achter || b.buiten ? '#DCE0E9' : b.stof;
    };
    benen(m, c);
    schil(m, m.zoom, m.kruis, ['buiten', 'voor', 'achter'], c);
    // Een aansluiting voor een slang vooraan op de heup.
    for (const x of [R.x1 - 3, R.x1 - 2]) for (const z of [R.zT0, R.zT0 - 1]) zet(m, x, R.yf, z, x === R.x1 - 3 && z === R.zT0 ? '#46506A' : '#AEB7C6');
  }),
  pailletten: broek(
    (x, y, z) => ((x + y + (z % 2)) % 2 === 0 ? '#C99A2E' : '#E2B547'),
    (m) => {
      const c = (b: Blok) => (ruis(b.x, b.y, b.z, 9) % 9 === 0 ? '#FFF3B0' : ruis(b.x, b.y, b.z, 11) % 23 === 0 ? '#F2F3F6' : b.stof);
      benen(m, c);
      schil(m, m.zoom - 1, m.at(0.15) + 1, ['buiten', 'voor', 'achter'], c);
    },
  ),
  melkweg: broek(melkweg, (m) => {
    const ster = m.at(0.75);
    const planeet = m.at(0.5);
    benen(m, (b) => {
      // Een ster met vier punten vooraan op elke dij.
      if (b.voor) {
        const d = Math.abs(b.kol - Math.floor(m.lw / 2)) + Math.abs(b.z - ster);
        if (d === 0) return '#FFFFFF';
        if (d === 1) return '#FFF6D0';
      }
      // Een planeet met een ring opzij op de linkerdij.
      if (b.i === 1 && b.buiten && Math.abs(b.y - m.midY) <= 1 && Math.abs(b.z - planeet) <= 1)
        return b.z === planeet ? '#F0E6CC' : b.z === planeet + 1 && b.y === m.midY + 1 ? '#F2A65A' : '#E2742F';
      if (ruis(b.x, b.y, b.z, 5) % 19 === 0) return '#FFF6D0';
      if (ruis(b.x, b.y, b.z, 6) % 37 === 0) return '#9FE6FF';
      return b.stof;
    });
    const bx = m.buitenX(1) + 1;
    for (const y of [m.midY - 2, m.midY + 2]) zet(m, bx, y, planeet, '#F0E6CC');
  }),
  exoskelet: broek(tex('#1A2A52', '#1D2E58', 9), (m) => {
    const { knie, R } = m;
    const band = m.at(0.25);
    const zaagRij = m.at(0.86);
    benen(m, (b) => {
      if (b.z === band) return '#FFD23F';
      if (b.z <= zaagRij && b.z > zaagRij - 3 && zaag(b.x, b.y, zaagRij - b.z)) return '#FFD23F';
      if (b.voor && b.midden && b.z === m.at(0.42)) return '#FFF3B0';
      return b.stof;
    });
    taille(m, (b) => (b.z > R.zT0 ? b.stof : b.voor && Math.abs(b.dx) === 0.5 ? '#0E1A36' : '#FFD23F'));
    // Zuigers achter de knie.
    R.legs.forEach(([a, b], i) => {
      const x = i === 0 ? b - 2 : a + 1;
      for (let z = knie - 3; z <= knie + 2; z++) zet(m, x, R.ly0 - 1, z, Math.abs(z - knie + 0.5) < 1 ? '#C9D1DE' : '#0E1A36');
    });
    // Stangen langs de buitenkant, met een scharnier en een lichtje op de knie.
    for (const i of [0, 1]) {
      const x = i === 0 ? m.buitenX(0) - 1 : m.buitenX(1) + 1;
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) zet(m, x, m.midY + dy, knie + dz, dz === 0 && dy === 0 ? '#FFD23F' : '#EDBD22');
      for (let z = m.zoom; z < R.zT0; z++) zet(m, x, m.midY, z, z === m.zoom ? '#EDBD22' : '#FFD23F');
      zet(m, i === 0 ? x - 1 : x + 1, m.midY, knie, '#FFF3B0');
    }
  }),
};

export const NAMEN: Record<string, Naam> = {
  vtkjogger: { nl: 'VTK-jogger', en: 'VTK joggers', hint: ['Met een gele streep opzij', 'With a yellow side stripe'], prijs: 0 },
  midirok: { nl: 'Midirok', en: 'Midi skirt', prijs: 0 },
  flarelegging: { nl: 'Flared legging', en: 'Flared leggings', prijs: 40 },
  cargo: { nl: 'Cargobroek', en: 'Cargo trousers', prijs: 40 },
  ribfluweel: { nl: 'Ribfluweel', en: 'Corduroys', prijs: 40 },
  kostuumbroek: { nl: 'Kostuumbroek', en: 'Suit trousers', prijs: 40 },
  bermuda: { nl: 'Bermuda', en: 'Bermuda shorts', prijs: 40 },
  fietsbroek: { nl: 'Fietsbroek', en: 'Cycling shorts', prijs: 40 },
  urenloop: { nl: '24 urenloopshort', en: '24-hour run shorts', hint: ['Met je startnummer', 'With your race number'], prijs: 40 },
  ruwejeans: { nl: 'Ruwe jeans', en: 'Raw denim', hint: ['Met een omslag', 'With turn-ups'], prijs: 40 },
  jeansrok: { nl: 'Jeansrok', en: 'Denim skirt', prijs: 40 },
  kokerrok: { nl: 'Kokerrok', en: 'Pencil skirt', prijs: 40 },
  olifantenpijp: { nl: 'Olifantenpijp', en: 'Bell-bottoms', prijs: 40 },
  culotte: { nl: 'Culotte', en: 'Culottes', prijs: 40 },
  regenbroek: { nl: 'Regenbroek', en: 'Rain trousers', prijs: 40 },
  volantrok: { nl: 'Volantrok', en: 'Tiered skirt', prijs: 40 },
  tennisrok: { nl: 'Tennisrok', en: 'Tennis skirt', prijs: 40 },
  gescheurd: { nl: 'Gescheurde jeans', en: 'Ripped jeans', prijs: 60 },
  pyjama: { nl: 'Pyjamabroek', en: 'Pyjama bottoms', prijs: 60 },
  tuinbroek: { nl: 'Tuinbroek', en: 'Dungarees', prijs: 60 },
  werkbroek: { nl: 'Werkbroek', en: 'Work trousers', hint: ['Met een duimstok', 'With a folding ruler'], prijs: 60 },
  skibroek: { nl: 'Skibroek', en: 'Ski trousers', prijs: 60 },
  kilt: { nl: 'Kilt', en: 'Kilt', hint: ['Met een sporran en kousen', 'With a sporran and socks'], prijs: 60 },
  leer: { nl: 'Leren broek', en: 'Leather trousers', prijs: 60 },
  verfbroek: { nl: 'Verfbroek', en: "Painter's trousers", prijs: 60 },
  camouflage: { nl: 'Camouflagebroek', en: 'Camo trousers', prijs: 60 },
  langeonderbroek: { nl: 'Lange onderbroek', en: 'Long johns', hint: ['Met een klepje achteraan', 'With a back flap'], prijs: 60 },
  tutu: { nl: 'Tutu', en: 'Tutu', prijs: 60 },
  codebroek: { nl: 'Codebroek', en: 'Code trousers', hint: ['Regels code, met een cursor', 'Lines of code, with a cursor'], prijs: 60 },
  printplaat: { nl: 'Printplaatbroek', en: 'Circuit-board trousers', prijs: 120 },
  blauwdruk: { nl: 'Blauwdrukbroek', en: 'Blueprint trousers', prijs: 120 },
  krijtbord: { nl: 'Krijtbordbroek', en: 'Chalkboard trousers', prijs: 120 },
  narrenbroek: { nl: 'Narrenbroek', en: 'Jester trousers', hint: ['Met belletjes aan de enkels', 'With bells at the ankles'], prijs: 120 },
  overallmiddel: { nl: 'Overall om je middel', en: 'Tied boiler suit', hint: ['De mouwen rond je middel geknoopt', 'Sleeves tied round your waist'], prijs: 120 },
  galajurk: { nl: 'Galajurk', en: 'Gala gown', hint: ['Tot op de grond, met een split', 'Floor length, with a slit'], prijs: 120 },
  skelet: { nl: 'Skeletbroek', en: 'Skeleton trousers', prijs: 120 },
  duikpak: { nl: 'Duikpak', en: 'Wetsuit', prijs: 120 },
  robotbenen: { nl: 'Robotbenen', en: 'Robot legs', prijs: 200 },
  harnas: { nl: 'Ridderharnas', en: "Knight's armour", prijs: 200 },
  ruimtebroek: { nl: 'Ruimtebroek', en: 'Space trousers', prijs: 200 },
  pailletten: { nl: 'Paillettenbroek', en: 'Sequin trousers', prijs: 200 },
  melkweg: { nl: 'Melkwegbroek', en: 'Galaxy trousers', prijs: 300 },
  exoskelet: { nl: 'VTK-exoskelet', en: 'VTK exoskeleton', prijs: 300 },
};
