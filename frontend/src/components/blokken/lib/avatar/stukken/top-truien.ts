import type { Body, BodyKit, Color, Fn, Grid, Paint, Top } from '../voxel';
import type { Naam } from './namen';

/**
 * Meer truien, vesten en jassen (20 december 2026), zoals `TOPS` in `voxel.ts`, met
 * eventueel `teken` voor een kraag, een rits of zakken. Een naam moet ook in `NAMEN` en in
 * het contract (`STUDY_LOOK_ITEMS.top`) staan.
 *
 * Overgenomen uit een eerdere versie van de figuur op een kleiner raster, en hier opnieuw
 * getekend. De figuur draagt maar één bovenstuk: een open jas tekent dus zelf wat eronder
 * te zien is (meestal een wit T-shirt). Alles wat `teken` doet, gaat via `begin`: dat zoekt
 * eerst welke blokjes van de stof zijn (de romp, de mouwen, de boord), zodat een patroon
 * nooit over het haar, de huid of de broek loopt.
 */

// ── Kleuren ────────────────────────────────────────────────────────────────

const WIT = '#F4F5F7';
const WIT2 = '#E8EBF0';
const NAVY = '#1F2A4D';
const NAVYB = '#26335C';
const GEEL = '#FFD23F';
const GOUD = '#EDBD22';
const ZILVER = '#D9DDE6';
const STAAL = '#AEB7C6';
const ZWART = '#262A33';

/** Het midden van het rooster in x (`cx` van `buildFigure`), voor een stof die al bij het laden bestaat. */
const CX = 20;
const CY = 15;

/** Dezelfde vaste ruis als `h3` in `voxel.ts`. */
function ruis(x: number, y: number, z: number): number {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1442695041)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return (n ^ (n >>> 16)) >>> 0;
}
/** Een stof: meestal `a`, hier en daar `b`. */
const stof =
  (a: string, b: string, m = 6): Fn =>
  (x, y, z) =>
    ruis(x, y, z) % m === 0 ? b : a;
/** Gemêleerd: hier en daar lichter (`b`) of donkerder (`c`). */
const stof3 =
  (a: string, b: string, c: string, m = 6): Fn =>
  (x, y, z) => {
    const n = ruis(x, y, z) % m;
    return n === 0 ? b : n === 1 ? c : a;
  };
const vast =
  (c: string): Fn =>
  () =>
    c;
const T_SHIRT = stof(WIT, WIT2, 6);

// ── De stof zoeken en erop tekenen ─────────────────────────────────────────

/** -1 de romp, 0 de rechterarm (lage x), 1 de linkerarm. */
type Zone = -1 | 0 | 1;
type S = {
  k: BodyKit;
  v: Grid;
  R: Body;
  /** 1 waar het blokje van de stof is, of erbij getekend werd. */
  m: Uint8Array;
  lijst: number[];
};

/**
 * Welke blokjes van het bovenstuk zijn: wat nog de kleur van de stof heeft (of de schaduw
 * van de manchet, de spieren of de hals). Zo blijft het haar dat over de schouders valt
 * haar, ook als het in de romp staat.
 */
function begin(k: BodyKit): S {
  const { v, R, topc, shade } = k;
  const m = new Uint8Array(v.X * v.Y * v.Z);
  const lijst: number[] = [];
  const hals = shade(topc(R.cx, R.cy, R.zT1 - 1) ?? '#000000', 0.82);
  const s: S = { k, v, R, m, lijst };
  // De schaduwen van een kleur, één keer berekend: een string maken kost op een toestel zonder JIT.
  const schaduw = new Map<string, [string, string]>();
  const x0 = Math.max(0, R.armen[0][0] - 5);
  const x1 = Math.min(v.X, R.armen[1][1] + 5);
  const y1 = Math.min(v.Y, Math.max(R.yf + 3, R.ay1 + 6));
  const z0 = Math.max(0, R.zA0 - 1);
  const z1 = Math.min(v.Z, R.zT1 + 1);
  for (let x = x0; x < x1; x++) {
    const arm = zone(s, x) !== -1;
    for (let y = arm ? R.ay0 : R.yb - 1; y < y1; y++)
      for (let z = arm ? z0 : R.zT0; z < z1; z++) {
        const i = v.i(x, y, z);
        const c = v.a[i];
        if (!c) continue;
        const t = topc(x, y, z);
        if (!t) continue;
        let ok = c === t || (z === R.zT1 - 1 && c === hals);
        if (!ok) {
          let sh = schaduw.get(t);
          if (!sh) {
            sh = [shade(t, 0.86), shade(t, 0.9)];
            schaduw.set(t, sh);
          }
          ok = c === sh[0] || c === sh[1];
        }
        if (ok) {
          m[i] = 1;
          lijst.push(i);
        }
      }
  }
  return s;
}
function zone(s: S, x: number): Zone {
  return x < s.R.armen[0][1] ? 0 : x >= s.R.armen[1][0] ? 1 : -1;
}
/** Een blokje zetten, en onthouden dat het van de stof is. */
function zet(s: S, x: number, y: number, z: number, c: Color) {
  const { v } = s;
  if (!c || !v.ok(x, y, z)) return;
  v.p(x, y, z, c);
  const i = v.i(x, y, z);
  if (!s.m[i]) {
    s.m[i] = 1;
    s.lijst.push(i);
  }
}
/** Een blokje zetten waar nog niets staat. */
function erbij(s: S, x: number, y: number, z: number, c: Color) {
  if (s.v.ok(x, y, z) && !s.v.g(x, y, z)) zet(s, x, y, z, c);
}
type Verf = (x: number, y: number, z: number, arm: Zone, oud: string) => Color | undefined;
/** Elk blokje van de stof (zoals het nu is) opnieuw kleuren; `undefined` laat het staan. */
function elk(s: S, f: Verf) {
  const { v } = s;
  const n = s.lijst.length;
  const YZ = v.Y * v.Z;
  for (let j = 0; j < n; j++) {
    const i = s.lijst[j];
    const x = Math.floor(i / YZ);
    const y = Math.floor(i / v.Z) % v.Y;
    const z = i % v.Z;
    const c = f(x, y, z, zone(s, x), v.a[i] ?? '#000000');
    if (c) v.a[i] = c;
  }
}
const isStof = (s: S, x: number, y: number, z: number) => s.v.ok(x, y, z) && s.m[s.v.i(x, y, z)] === 1;
/** Ligt dit blokje vooraan (niets ervoor), achteraan, of bovenaan? */
const voorkant = (s: S, x: number, y: number, z: number) => !s.v.g(x, y + 1, z);
const achterkant = (s: S, x: number, y: number, z: number) => !s.v.g(x, y - 1, z);

function voorY(s: S, x: number, z: number): number {
  for (let y = s.v.Y - 1; y >= 0; y--) if (isStof(s, x, y, z)) return y;
  return -1;
}
function achterY(s: S, x: number, z: number): number {
  for (let y = 0; y < s.v.Y; y++) if (isStof(s, x, y, z)) return y;
  return -1;
}
/** Het voorste blokje stof in kolom (x, z) kleuren. */
function V(s: S, x: number, z: number, c: Paint): number {
  const y = voorY(s, x, z);
  if (y >= 0) s.v.p(x, y, z, c);
  return y;
}
/** Een blokje vóór de stof, dat uitsteekt (een zak, een knoop, een gesp). */
function uit(s: S, x: number, z: number, c: Color, d = 1) {
  const y = voorY(s, x, z);
  if (y >= 0) for (let k = 1; k <= d; k++) zet(s, x, y + k, z, c);
}
/** Het achterste blokje, gespiegeld: van achteren gezien staat `x` dan waar het hoort. */
function B(s: S, x: number, z: number, c: Paint): number {
  const xx = 2 * s.R.cx - 1 - x;
  const y = achterY(s, xx, z);
  if (y >= 0) s.v.p(xx, y, z, c);
  return y;
}

/** Een tekening van rijen tekens, de bovenste op hoogte `zTop`, links op `x0`; een punt laat staan. */
function stempel(s: S, rijen: readonly string[], x0: number, zTop: number, kleuren: Record<string, string>, kant: 'voor' | 'achter' | 'uit' = 'voor') {
  rijen.forEach((rij, i) => {
    for (let j = 0; j < rij.length; j++) {
      const c = kleuren[rij[j]];
      if (!c) continue;
      if (kant === 'voor') V(s, x0 + j, zTop - i, c);
      else if (kant === 'achter') B(s, x0 + j, zTop - i, c);
      else uit(s, x0 + j, zTop - i, c);
    }
  });
}
/** Het logo van VTK op de rug, met eventueel een rand eronder en rechts. */
function rugLogo(s: S, z0: number, c: string, klein = false, rand?: string) {
  const cellen = new Set<string>();
  s.k.logo(
    (x, z) => {
      cellen.add(`${x},${z}`);
      return 0;
    },
    s.R.cx,
    z0,
    c,
    klein,
  );
  if (rand)
    for (const key of cellen) {
      const [x, z] = key.split(',').map(Number);
      for (const [dx, dz] of [
        [1, 0],
        [0, -1],
        [1, -1],
      ])
        if (!cellen.has(`${x + dx},${z + dz}`)) B(s, x + dx, z + dz, rand);
    }
  for (const key of cellen) {
    const [x, z] = key.split(',').map(Number);
    B(s, x, z, c);
  }
}

// ── Mouwen ─────────────────────────────────────────────────────────────────

/** Een arm die iets vasthoudt, is gebogen: de onderarm wijst dan naar voren. */
const gebogen = (s: S, arm: 0 | 1) => s.R.handen[arm].y0 > s.R.ay0;
/** Hoe ver langs de mouw, vanaf de manchet (0) naar de schouder. */
function langs(s: S, arm: 0 | 1, y: number, z: number): number {
  const { R } = s;
  const zE = R.zA1 - 9;
  if (gebogen(s, arm)) return z < zE ? R.ay1 + 1 - y : z - zE + (R.ay1 - R.ay0) + 2;
  return z - (R.zA0 + 3);
}
/** Waar de elleboog zit, gemeten zoals `langs`. */
function elleboog(s: S, arm: 0 | 1): number {
  const { R } = s;
  return gebogen(s, arm) ? R.ay1 - R.ay0 + 2 : R.zA1 - 12 - R.zA0;
}
/** De buitenkant van een arm: niets verder naar buiten. */
const buiten = (s: S, x: number, y: number, z: number, arm: Zone) => arm !== -1 && !s.v.g(x + (arm === 0 ? -1 : 1), y, z);

/** De onderste `n` rijen van de mouwen (vanaf rij `van`) in een kleur. */
function manchet(s: S, c: Paint, n = 2, van = 0) {
  elk(s, (x, y, z, arm) => {
    if (arm === -1) return undefined;
    const l = langs(s, arm, y, z);
    if (l < van || l >= van + n) return undefined;
    return typeof c === 'function' ? c(x, y, z) : c;
  });
}

// ── Romp ───────────────────────────────────────────────────────────────────

/**
 * De onderste `rijen` van de romp horen bij het bovenstuk: over de broeksband, de heupen
 * en het zitvlak, zoals een trui die over de broek valt.
 */
function dek(s: S, rijen = 3) {
  const { v, R, k } = s;
  for (let x = R.armen[0][1]; x < R.armen[1][0]; x++)
    for (let y = R.yb - 2; y < R.yf + 3; y++)
      for (let z = R.zT0; z < R.zT0 + rijen; z++) if (v.g(x, y, z)) zet(s, x, y, z, k.topc(x, y, z));
}
/** De onderste `n` rijen van de romp (de boord), en wat eronder hangt. */
function boord(s: S, c: Paint, n = 2) {
  elk(s, (x, y, z, arm) => (arm === -1 && z >= s.R.zT0 && z < s.R.zT0 + n ? (typeof c === 'function' ? c(x, y, z) : c) : undefined));
}
/** De rand rond de hals, op de bovenste rij van de romp. */
function hals(s: S, c: string) {
  const { cx, cy, zT1 } = s.R;
  elk(s, (x, y, z, arm) => (arm === -1 && z === zT1 - 1 && x >= cx - 3 && x < cx + 3 && y >= cy - 3 && y < cy + 3 ? c : undefined));
}
/** Een opstaande kraag, `hoog` rijen boven de schouders en `wijd` rond het midden. */
function col(s: S, c: Paint, hoog = 2, wijd = 3, open = 0) {
  const { cx, cy, zT1 } = s.R;
  for (let x = cx - wijd; x < cx + wijd; x++)
    for (let y = cy - wijd; y < cy + wijd; y++)
      for (let z = zT1 - 1; z < zT1 + hoog; z++) {
        if (x >= cx - 2 && x < cx + 2 && y >= cy - 2 && y < cy + 2) continue;
        if (wijd > 3 && (x === cx - wijd || x === cx + wijd - 1) && (y === cy - wijd || y === cy + wijd - 1)) continue;
        if (open && y >= cy + 2 && x >= cx - open && x < cx + open && z >= zT1) continue;
        if (z >= s.k.H.hz0 && s.v.g(x, y, z)) continue;
        zet(s, x, y, z, typeof c === 'function' ? c(x, y, z) : c);
      }
}
/** Een gesloten hemdskraag: twee punten op de borst, en de kraag rond de hals. */
function puntkraag(s: S, c: string) {
  const { cx, cy, zT1 } = s.R;
  for (let z = zT1 - 3; z < zT1; z++) {
    const w = zT1 - 1 - z;
    for (const x of [cx - 3 + w, cx - 2 + w, cx + 2 - w, cx + 1 - w]) V(s, x, z, c);
  }
  for (let x = cx - 3; x < cx + 3; x++)
    for (let y = cy - 3; y < cy + 3; y++) {
      if (x >= cx - 2 && x < cx + 2 && y >= cy - 2 && y < cy + 2) continue;
      if (y >= cy + 2 && x >= cx - 1 && x < cx + 1) continue;
      zet(s, x, y, zT1, c);
    }
}
/** De kraag van een open jas: rond de hals, en vooraan naar buiten omgeslagen naast de opening (`b` breed). */
function openKraag(s: S, c: string, b = 1) {
  const { cx, cy, zT1 } = s.R;
  for (let x = cx - 3; x < cx + 3; x++)
    for (let y = cy - 3; y < cy + 3; y++) {
      if (x >= cx - 2 && x < cx + 2 && y >= cy - 2 && y < cy + 2) continue;
      if (y >= cy + 2 && x >= cx - b && x < cx + b) continue;
      zet(s, x, y, zT1, c);
    }
  for (const x of [cx - b - 1, cx - b - 2, cx + b, cx + b + 1]) V(s, x, zT1 - 1, c);
  for (const x of [cx - b - 2, cx + b + 1]) V(s, x, zT1 - 2, c);
}
/** Vooraan open: op rij `u` onder de schouder `b(u)` kolommen links en rechts van het midden. */
function open(s: S, b: (u: number) => number, onder: Paint, tot = s.R.zT0 - 99) {
  const { cx, zT1 } = s.R;
  for (let z = zT1 - 1; z >= Math.max(0, tot); z--) {
    const w = b(zT1 - 1 - z);
    for (let x = cx - w; x < cx + w; x++) V(s, x, z, onder);
  }
}
/** De kolom naast een opening (een revers, een rits), op de rijen `van` tot en met `tot`. */
function naast(s: S, b: (u: number) => number, c: Paint, tot = 99, van = 0) {
  const { cx, zT1, zT0 } = s.R;
  for (let u = van; u <= tot && zT1 - 1 - u >= zT0 - 20; u++) {
    const w = b(u);
    if (w <= 0 && u > 0) continue;
    V(s, cx - w - 1, zT1 - 1 - u, c);
    V(s, cx + w, zT1 - 1 - u, c);
  }
}
/** Een rits of een sluiting in kolom `x` (standaard net links van het midden), van rij `van` tot `tot`. */
function rits(s: S, c: Paint, van = 0, tot = 99, x = s.R.cx - 1) {
  const { zT1 } = s.R;
  for (let u = van; u <= tot; u++) if (V(s, x, zT1 - 1 - u, c) < 0 && u > 2) break;
}

/** Een kap op de rug, met de voering waar ze open is, naar het hoofd toe. */
function kap(s: S, c: Fn, voering: string) {
  const { v, R, k } = s;
  const { cx, cy, zT1 } = R;
  for (let x = cx - 5; x < cx + 5; x++)
    for (let y = k.H.hy0 - 1; y < cy - 1; y++)
      for (let z = zT1 - 2; z < zT1 + 3; z++) {
        const rr = ((x + 0.5 - cx) / 5.2) ** 2 + ((z - zT1) / 3.2) ** 2;
        if (rr > 1 || v.g(x, y, z)) continue;
        const binnen = z >= zT1 && y >= cy - 3 && x >= cx - 3 && x < cx + 3;
        zet(s, x, y, z, binnen ? voering : c(x, y, z));
      }
}
/** Een buidelzak vooraan, net boven de boord. */
function buidel(s: S, c: string, rand: string) {
  const { cx, zT0 } = s.R;
  for (let x = cx - 4; x < cx + 4; x++)
    for (let z = zT0 + 2; z < zT0 + 7; z++) {
      const hoek = x === cx - 4 || x === cx + 3;
      if (z === zT0 + 6 && hoek) continue;
      V(s, x, z, z === zT0 + 6 || (hoek && z === zT0 + 5) ? rand : c);
    }
}
/** Koordjes van een kap, op kolommen `cols` naast het midden, met een dopje onderaan. */
function koord(s: S, c: string, dop: string, cols: readonly number[] = [-2, 1]) {
  const { cx, zT1 } = s.R;
  for (const d of cols) {
    for (let z = zT1 - 5; z < zT1 - 1; z++) V(s, cx + d, z, c);
    V(s, cx + d, zT1 - 6, dop);
  }
}

/**
 * Een dikke laag (een donsjas, een bodywarmer): een blokje erbij vooraan, achteraan en
 * opzij, waar nog niets staat. Tussen romp en arm blijft een spleet; `gat` laat vooraan in
 * het midden open.
 */
function dik(
  s: S,
  c: Fn,
  o: { romp?: boolean; armen?: boolean; z0?: number; z1?: number; gat?: number; waar?: (x: number, y: number, z: number) => boolean } = {},
) {
  const { v, R } = s;
  const romp = o.romp ?? true;
  const armen = o.armen ?? true;
  const z0 = o.z0 ?? 0;
  const z1 = o.z1 ?? v.Z;
  const nieuw = new Set<number>();
  const YZ = v.Y * v.Z;
  for (const i of s.lijst.slice()) {
    const x = Math.floor(i / YZ);
    const y = Math.floor(i / v.Z) % v.Y;
    const z = i % v.Z;
    if (z < z0 || z >= z1 || (o.waar && !o.waar(x, y, z))) continue;
    const a = zone(s, x);
    if (a === -1 && (!romp || z < R.zT0 || z >= R.zT1 - 1)) continue;
    if (a !== -1 && (!armen || langs(s, a, y, z) < 1)) continue;
    const dirs = a === -1 ? [[0, 1], [0, -1], [1, 0], [-1, 0]] : [[0, 1], [0, -1], [a === 0 ? -1 : 1, 0]];
    for (const [dx, dy] of dirs) {
      const nx = x + dx;
      const ny = y + dy;
      if (!v.ok(nx, ny, z) || v.g(nx, ny, z)) continue;
      if (dx !== 0 && v.g(nx + dx, ny, z)) continue;
      if (a === -1 && dx !== 0 && zone(s, nx) !== -1) continue;
      if (dy > 0 && o.gat && Math.abs(nx - R.cx + 0.5) < o.gat) continue;
      nieuw.add(v.i(nx, ny, z));
    }
  }
  for (const i of nieuw) {
    const x = Math.floor(i / YZ);
    const y = Math.floor(i / v.Z) % v.Y;
    const z = i % v.Z;
    zet(s, x, y, z, c(x, y, z));
  }
}

/**
 * Een jaspand onder de romp, `rijen` diep, over de heupen en de dijen, naar onder `flare`
 * blokjes per rij wijder. Naast de handen blijft het smal genoeg.
 */
function pand(s: S, rijen: number, c: (x: number, y: number, z: number, d: number) => Color, flare = 0.25) {
  const { R } = s;
  for (let d = 1; d <= rijen; d++) {
    const z = R.zT0 - d;
    if (z < R.zb + 1) break;
    const w = Math.floor(d * flare);
    let xa = R.x0 - w;
    let xb = R.x1 + w;
    if (z >= R.zA0 - 1) {
      xa = Math.max(xa, R.armen[0][1]);
      xb = Math.min(xb, R.armen[1][0]);
    }
    for (let x = xa; x < xb; x++) for (let y = R.yb - w; y < R.yf + w; y++) zet(s, x, y, z, c(x, y, z, d));
  }
}
/** Een rij rond de romp in een kleur (een riem, een band), en enkel op de romp. */
function riem(s: S, z: number, c: Paint) {
  elk(s, (x, y, zz, arm) => (arm === -1 && zz === z ? (typeof c === 'function' ? c(x, y, zz) : c) : undefined));
}
/** Wat buiten de romp op de schouders zit (de schouders van een hemd onder een mouwloos stuk), in `c`. */
function schouders(s: S, c: Paint) {
  const { R } = s;
  elk(s, (x, y, z, arm) => (arm !== -1 || ((x < R.x0 || x >= R.x1) && z >= R.zT1 - 8) ? (typeof c === 'function' ? c(x, y, z) : c) : undefined));
}

// ── De stukken ─────────────────────────────────────────────────────────────

/** Een gewone trui: de boord, de manchetten en de hals in `rib`. */
function trui(s: S, rib: string) {
  dek(s, 3);
  boord(s, rib, 2);
  manchet(s, rib, 2);
  hals(s, rib);
}

const kabel: Fn = (x, y, z) => {
  const d = x - CX;
  const j = d === -5 || d === -1 || d === 3 ? 0 : d === -4 || d === 0 || d === 4 ? 1 : -1;
  if (j < 0) return ruis(x, y, z) % 7 === 0 ? '#E3D9C2' : '#EDE4D0';
  return (Math.floor(z / 2) + j) % 2 === 0 ? '#D3C49F' : '#F7F0E1';
};
const argyle: Fn = (x, y, z) => {
  const u = x + y;
  return (Math.floor((u + z) / 3) + Math.floor((u - z) / 3)) % 2 === 0 ? '#9AA3B4' : '#6E7789';
};
const buffalo: Fn = (x, y, z) => {
  const u = Math.floor((x + y) / 2) % 2;
  const w = Math.floor(z / 2) % 2;
  return u + w === 0 ? '#3E7A4A' : u + w === 1 ? '#2B4B3A' : '#1D2742';
};
const tweed: Fn = (x, y, z) => {
  if ((x + y) % 4 === 0 || z % 4 === 0) return '#85734F';
  return ['#7B6A4B', '#8C7A58', '#6A5A3E'][ruis(x, y, z) % 3];
};
const schubben: Fn = (x, y, z) => ((Math.floor((x + y) / 2) + Math.floor(z / 2)) % 2 === 0 && (x + y + z) % 2 === 0 ? '#3E7A3D' : '#4E9A4A');
const pluche: Fn = (x, y, z) => {
  const n = ruis(x, y, z) % 6;
  return n === 0 ? '#F2B8C2' : n === 1 ? '#D9849A' : '#E79AA8';
};

export const TRUIEN: Record<string, Top> = {
  // ── Gratis ──
  trui_grijs: {
    mouw: 'lang',
    c: stof3('#9AA3B4', '#A6AEBE', '#8D96A8'),
    teken: (k) => trui(begin(k), '#7F889A'),
  },
  hoodie_zwart: {
    mouw: 'lang',
    los: true,
    c: stof('#2E323D', '#353A46', 4),
    teken: (k) => {
      const s = begin(k);
      dek(s, 3);
      boord(s, ZWART, 2);
      manchet(s, ZWART, 2);
      buidel(s, ZWART, '#22252D');
      koord(s, WIT, STAAL);
      kap(s, stof('#2E323D', '#353A46', 4), '#1D2028');
    },
  },
  ritshoodie: {
    mouw: 'lang',
    los: true,
    c: stof('#B5533A', '#AC4E36', 4),
    teken: (k) => {
      const s = begin(k);
      dek(s, 3);
      boord(s, '#A0452F', 2);
      manchet(s, '#A0452F', 2);
      open(s, () => 1, T_SHIRT);
      naast(s, () => 1, ZILVER);
      koord(s, WIT, ZILVER, [-3, 2]);
      kap(s, stof('#B5533A', '#AC4E36', 4), '#8E3B27');
    },
  },
  vest: {
    mouw: 'lang',
    c: stof('#B98A55', '#AE7F4C', 3),
    teken: (k) => {
      const s = begin(k);
      const { cx, zT0, zT1 } = s.R;
      const rib = '#A97A47';
      trui(s, rib);
      const b = (u: number) => (u <= 2 ? 2 : u <= 5 ? 1 : 0);
      open(s, b, T_SHIRT);
      naast(s, b, rib, 5);
      // De knoopsluiting onder de V.
      for (let z = zT1 - 7; z >= zT0; z--) {
        V(s, cx - 1, z, rib);
        V(s, cx, z, (zT1 - 7 - z) % 2 === 1 ? '#5A3B26' : rib);
      }
      // Twee zakken.
      for (const x0 of [cx - 5, cx + 3])
        for (let x = x0; x < x0 + 2; x++) for (let z = zT0 + 2; z < zT0 + 5; z++) V(s, x, z, z === zT0 + 4 ? rib : '#A67A48');
    },
  },
  trui_navy: {
    mouw: 'lang',
    c: stof(NAVY, NAVYB, 5),
    teken: (k) => {
      const s = begin(k);
      trui(s, NAVYB);
      boord(s, (_x, _y, z) => (z === s.R.zT0 + 2 ? GEEL : null), 3);
      manchet(s, GEEL, 1, 2);
      hals(s, GEEL);
    },
  },
  bodywarmer: {
    mouw: 'kort',
    mouwc: WIT,
    los: true,
    c: stof('#5E6B45', '#586440', 6),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const quilt: Fn = (x, y, z) => ((z - R.zT0) % 3 === 2 ? '#4C5737' : ruis(x, y, z) % 6 === 0 ? '#586440' : '#5E6B45');
      dek(s, 3);
      schouders(s, T_SHIRT);
      elk(s, (x, y, z, arm) => (arm === -1 && x >= R.x0 && x < R.x1 ? quilt(x, y, z) : undefined));
      dik(s, quilt, { armen: false, waar: (x) => x >= R.x0 && x < R.x1 });
      col(s, '#5E6B45', 2, 3);
      rits(s, ZILVER);
      for (let z = R.zT1; z < R.zT1 + 2; z++) zet(s, R.cx - 1, R.cy + 2, z, ZILVER);
    },
  },
  jeansjas: {
    mouw: 'lang',
    los: true,
    c: stof('#4A6FA5', '#5079B0', 4),
    teken: (k) => {
      const s = begin(k);
      const { cx, zT0, zT1 } = s.R;
      const donker = '#3E5F92';
      const naad = '#7A9CCB';
      dek(s, 3);
      boord(s, donker, 2);
      manchet(s, donker, 1);
      // Het pas over de schouders, en twee naden naar beneden.
      riem(s, zT1 - 4, naad);
      for (let z = zT0 + 2; z < zT1 - 4; z++) {
        V(s, cx - 3, z, naad);
        V(s, cx + 2, z, naad);
      }
      // Borstzakken met een klep en een koperen knoop.
      for (const x0 of [cx - 5, cx + 2]) for (let x = x0; x < x0 + 3; x++) V(s, x, zT1 - 6, donker);
      V(s, cx - 4, zT1 - 7, '#C77B3B');
      V(s, cx + 3, zT1 - 7, '#C77B3B');
      open(s, () => 1, T_SHIRT);
      openKraag(s, donker);
    },
  },
  regenjas: {
    mouw: 'lang',
    los: true,
    c: stof('#E8B623', '#E0AE1F', 5),
    teken: (k) => {
      const s = begin(k);
      const rib = '#C79A16';
      const c = stof('#E8B623', '#E0AE1F', 5);
      dek(s, 3);
      pand(s, 4, (x, y, z, d) => (d === 4 ? rib : c(x, y, z)));
      manchet(s, rib, 2);
      rits(s, (_x, _y, z) => ((s.R.zT1 - 2 - z) % 3 === 2 ? '#5A4410' : rib), 1);
      kap(s, c, rib);
    },
  },

  // ── 40 ──
  halverits: {
    mouw: 'lang',
    c: stof('#7A2E3A', '#702A35', 4),
    teken: (k) => {
      const s = begin(k);
      const { cx, cy, zT1 } = s.R;
      const rib = '#64232D';
      trui(s, rib);
      col(s, (x, _y, z) => ((x + z) % 2 ? rib : '#6E2833'), 2, 3);
      rits(s, ZILVER, 0, 5);
      V(s, cx - 1, zT1 - 7, STAAL);
      for (let z = zT1; z < zT1 + 2; z++) zet(s, cx - 1, cy + 2, z, ZILVER);
    },
  },
  kabeltrui: {
    mouw: 'lang',
    c: kabel,
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      // Een kabel langs de voorkant van elke mouw.
      elk(s, (x, y, z, arm) => {
        if (arm === -1 || !voorkant(s, x, y, z)) return undefined;
        const a = R.armen[arm];
        const j = x - a[0] - 1;
        if (j !== 0 && j !== 1) return undefined;
        return (Math.floor(z / 2) + j) % 2 === 0 ? '#D3C49F' : '#F7F0E1';
      });
      trui(s, '#D8CBA9');
      col(s, '#D8CBA9', 1, 3);
    },
  },
  noorse_trui: {
    mouw: 'lang',
    c: stof('#2B3B62', '#26365A', 5),
    teken: (k) => {
      const s = begin(k);
      const { zT0, zT1 } = s.R;
      const creme = '#EDE4D0';
      const rood = '#C8372D';
      const blauw = '#2B3B62';
      trui(s, '#22304F');
      // Het juk over de schouders en de bovenmouwen.
      elk(s, (x, y, z) => {
        const u = zT1 - 1 - z;
        const a = (x + y) % 2;
        if (u <= 1) return creme;
        if (u === 2 || u === 4) return a ? creme : rood;
        if (u === 3) return a ? blauw : creme;
        if (u === 5) return creme;
        if (u === 6) return a ? creme : blauw;
        return undefined;
      });
      hals(s, '#22304F');
      boord(s, (x, y, z) => (z === zT0 + 2 && (x + y) % 2 === 0 ? creme : null), 3);
      manchet(s, (x, y) => ((x + y) % 2 === 0 ? creme : blauw), 1, 2);
    },
  },
  spencer: {
    mouw: 'lang',
    mouwc: WIT,
    c: argyle,
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const rib = '#46506A';
      dek(s, 3);
      boord(s, rib, 2);
      // Mouwloos: de schouders zijn van het hemd eronder, met een boord rond het armsgat.
      schouders(s, stof(WIT, WIT2, 5));
      elk(s, (x, _y, z, arm) => (arm === -1 && (x === R.x0 || x === R.x1 - 1) && z >= R.zT1 - 5 && z < R.zT1 - 1 ? rib : undefined));
      const b = (u: number) => (u <= 1 ? 3 : u === 2 ? 2 : u <= 4 ? 1 : 0);
      open(s, b, WIT);
      naast(s, b, rib, 5, 1);
      puntkraag(s, WIT2);
      hals(s, rib);
    },
  },
  trainingsvest: {
    mouw: 'lang',
    los: true,
    c: stof('#C8372D', '#BF332A', 6),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const rib = '#A92A2A';
      dek(s, 3);
      boord(s, rib, 2);
      manchet(s, rib, 2);
      // Biezen: een witte streep langs de buitenkant van de mouwen en over de schouders.
      elk(s, (x, y, z, arm) => {
        if (arm !== -1) return buiten(s, x, y, z, arm) && (y === R.ay0 + 1 || y === R.ay1 - 2) && langs(s, arm, y, z) >= 2 ? WIT : undefined;
        return z >= R.zT1 - 2 && !s.v.g(x, y, z + 1) && y === R.cy - 1 && (x < R.cx - 3 || x >= R.cx + 3) ? WIT : undefined;
      });
      col(s, rib, 2, 3);
      rits(s, ZILVER);
      for (let z = R.zT1; z < R.zT1 + 2; z++) zet(s, R.cx - 1, R.cy + 2, z, ZILVER);
    },
  },
  windjack: {
    mouw: 'lang',
    los: true,
    c: stof('#2A9D8F', '#28968A', 6),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const rib = '#1F2A44';
      dek(s, 3);
      elk(s, (x, y, z, arm) => {
        if (arm !== -1) return langs(s, arm, y, z) < elleboog(s, arm) ? '#E36A8A' : '#2A9D8F';
        const d = y >= R.cy ? x - R.cx : R.cx - 1 - x;
        const t = R.zT1 - 1 - z - d - 6;
        return Math.abs(t) <= 1 ? '#6D4BAF' : t < 0 ? '#2A9D8F' : '#E36A8A';
      });
      boord(s, rib, 2);
      manchet(s, rib, 2);
      col(s, rib, 2, 3);
      rits(s, WIT);
      for (let z = R.zT1; z < R.zT1 + 2; z++) zet(s, R.cx - 1, R.cy + 2, z, WIT);
    },
  },
  bomberjack: {
    mouw: 'lang',
    los: true,
    c: stof('#4F5A3A', '#566240', 5),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      dek(s, 3);
      boord(s, ZWART, 2);
      manchet(s, ZWART, 2);
      // Een zakje met ritsen op de linkermouw.
      elk(s, (x, y, z, arm) => (arm === 1 && buiten(s, x, y, z, arm) && (z === R.zA1 - 4 || z === R.zA1 - 6) && y > R.ay0 && y < R.ay1 - 1 ? ZILVER : undefined));
      open(s, () => 1, T_SHIRT);
      naast(s, () => 1, '#E8782E');
      col(s, ZWART, 1, 3, 1);
    },
  },
  flanel_open: {
    mouw: 'lang',
    c: buffalo,
    teken: (k) => {
      const s = begin(k);
      dek(s, 3);
      // Opgerolde mouwen: de onderarm bloot, en de rol net onder de elleboog.
      elk(s, (_x, y, z, arm) => {
        if (arm === -1) return undefined;
        const l = langs(s, arm, y, z) - elleboog(s, arm);
        return l < -1 ? s.k.skin : l < 1 ? '#2B4B3A' : undefined;
      });
      dik(s, vast('#2B4B3A'), { romp: false, waar: (x, y, z) => s.v.g(x, y, z) === '#2B4B3A' });
      open(s, (u) => (u <= 3 ? 2 : 1), T_SHIRT);
      openKraag(s, '#3E7A4A', 2);
    },
  },
  badjas: {
    mouw: 'lang',
    los: true,
    c: (x, y) => ((x + y) % 2 ? '#88AFDB' : '#7FA7D6'),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const { cx, zT0, zT1 } = R;
      const licht = '#A9C6E8';
      const band = '#5F87B8';
      dek(s, 3);
      pand(s, 8, (x, y) => ((x + y) % 2 ? '#88AFDB' : '#7FA7D6'), 0.2);
      manchet(s, licht, 2);
      // Een sjaalkraag met de huid in de V, en de overslag tot onderaan.
      open(s, (u) => (u <= 3 ? 1 : 0), s.k.skin);
      naast(s, (u) => (u <= 3 ? 1 : 0), licht, 3);
      naast(s, (u) => (u <= 3 ? 2 : 0), licht, 3);
      for (let z = zT1 - 5; z >= zT0 - 8; z--) V(s, cx, z, licht);
      col(s, licht, 1, 3, 1);
      // De ceintuur, met een strik die afhangt.
      const zc = zT0 + 3;
      riem(s, zc, band);
      for (const x of [cx - 2, cx + 1]) uit(s, x, zc, band);
      for (const [x, z] of [
        [cx - 1, zc - 1],
        [cx, zc - 1],
        [cx - 1, zc - 2],
        [cx, zc - 3],
      ])
        uit(s, x, z, band);
    },
  },
  ribfluweel: {
    mouw: 'lang',
    los: true,
    c: (x, y) => ((x + y) % 2 ? '#955A31' : '#A8693C'),
    teken: (k) => {
      const s = begin(k);
      const { cx, zT1 } = s.R;
      const donker = '#7E4B28';
      const sherpa = stof3('#EDE4D0', '#F6EFDF', '#DCCFAE', 3);
      dek(s, 3);
      boord(s, '#955A31', 2);
      manchet(s, '#955A31', 2);
      for (const x0 of [cx - 5, cx + 2]) for (let x = x0; x < x0 + 3; x++) V(s, x, zT1 - 6, donker);
      V(s, cx - 4, zT1 - 7, '#5A3B26');
      V(s, cx + 3, zT1 - 7, '#5A3B26');
      open(s, () => 1, T_SHIRT);
      naast(s, () => 1, sherpa, 4);
      col(s, sherpa, 1, 3, 1);
    },
  },
  teddyjas: {
    mouw: 'lang',
    los: true,
    c: stof3('#EDE4D0', '#F6EFDF', '#DCCFAE', 3),
    teken: (k) => {
      const s = begin(k);
      const { cx, zT0 } = s.R;
      const bruin = '#7A5236';
      dek(s, 3);
      dik(s, stof3('#EDE4D0', '#F6EFDF', '#DCCFAE', 3), { gat: 1 });
      boord(s, bruin, 1);
      manchet(s, bruin, 1);
      for (const x0 of [cx - 5, cx + 2]) for (let x = x0; x < x0 + 3; x++) V(s, x, zT0 + 4, bruin);
      open(s, () => 1, stof('#2E323D', '#353A46', 6));
      naast(s, () => 1, bruin);
      col(s, bruin, 1, 3, 1);
    },
  },
  parka: {
    mouw: 'lang',
    los: true,
    c: stof('#6B6F4A', '#737752', 5),
    teken: (k) => {
      const s = begin(k);
      const { cx, zT0, zT1 } = s.R;
      const donker = '#5C603E';
      const c = stof('#6B6F4A', '#737752', 5);
      const bont: Fn = (x, y, z) => (ruis(x, y, z) % 2 ? '#D9D0BF' : '#B8AE9B');
      dek(s, 3);
      pand(s, 5, (x, y, z) => c(x, y, z), 0.2);
      manchet(s, donker, 1);
      // Een trekkoord in de taille met twee stoppers, en zakken op het pand.
      riem(s, zT0 + 4, donker);
      uit(s, cx - 3, zT0 + 3, ZWART);
      uit(s, cx + 2, zT0 + 3, ZWART);
      for (const x0 of [cx - 5, cx + 1]) for (let x = x0; x < x0 + 4; x++) V(s, x, zT0 - 2, donker);
      rits(s, donker, 1, zT1 - zT0 + 4);
      kap(s, (x, y, z) => (z >= zT1 ? bont(x, y, z) : c(x, y, z)), '#B8AE9B');
    },
  },

  // ── 60 ──
  trui_vtk: {
    mouw: 'lang',
    c: stof(NAVY, NAVYB, 5),
    teken: (k) => {
      const s = begin(k);
      trui(s, GEEL);
      k.logo((x, z, c) => V(s, x, z, c), s.R.cx, s.R.zT1 - 9, GEEL, false);
      rugLogo(s, s.R.zT0 + 4, GEEL, true);
    },
  },
  lederjas: {
    mouw: 'lang',
    c: stof(ZWART, '#2E323D', 6),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const { cx, zT0, zT1 } = R;
      const glans = '#3A3F4C';
      dek(s, 3);
      // Rits-manchetten.
      elk(s, (x, y, z, arm) => (arm !== -1 && buiten(s, x, y, z, arm) && langs(s, arm, y, z) < 3 && y === R.ay1 - 1 ? ZILVER : undefined));
      const b = (u: number) => (u <= 4 ? 2 : 1);
      open(s, b, T_SHIRT);
      // De revers, met drukknopen; daaronder de schuine rits.
      for (let u = 0; u <= 4; u++) {
        V(s, cx - 3, zT1 - 1 - u, u === 1 ? ZILVER : glans);
        V(s, cx + 2, zT1 - 1 - u, u === 1 ? ZILVER : glans);
      }
      for (let z = zT1 - 6; z > zT0; z--) V(s, cx - 2, z, ZILVER);
      for (const [x, u] of [
        [cx + 1, 8],
        [cx + 2, 7],
        [cx + 3, 6],
      ])
        V(s, x, zT1 - 1 - u, ZILVER);
      // Een riempje onderaan met een gesp.
      riem(s, zT0, '#1D1F26');
      V(s, cx - 4, zT0, ZILVER);
      openKraag(s, glans, 2);
    },
  },
  donsjas: {
    mouw: 'lang',
    los: true,
    c: stof('#D9663A', '#D2613A', 7),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const quilt: Fn = (_x, _y, z) => ((z - R.zT0) % 3 === 2 ? '#B5512E' : '#D9663A');
      dek(s, 3);
      elk(s, (x, y, z) => quilt(x, y, z));
      dik(s, quilt);
      manchet(s, '#B5512E', 1);
      col(s, '#B5512E', 2, 3);
      rits(s, WIT);
      for (let z = R.zT1; z < R.zT1 + 2; z++) zet(s, R.cx - 1, R.cy + 2, z, WIT);
    },
  },
  judopak: {
    mouw: 'lang',
    los: true,
    c: stof(WIT, '#E6E9EF', 3),
    broek: stof(WIT, '#E6E9EF', 4),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const { cx, zT0, zT1 } = R;
      const zwart = '#1D1F26';
      dek(s, 3);
      pand(s, 3, stof(WIT, '#E6E9EF', 3), 0.25);
      // Driekwartsmouwen.
      elk(s, (_x, y, z, arm) => {
        if (arm === -1) return undefined;
        const l = langs(s, arm, y, z) - elleboog(s, arm);
        return l < -3 ? s.k.skin : l === -3 ? '#E6E9EF' : undefined;
      });
      // Gekruist: de huid in de V, en de rechterrand die erover loopt.
      for (let u = 0; u <= 3; u++) for (let x = cx - 2; x <= cx + 1 - u; x++) V(s, x, zT1 - 1 - u, s.k.skin);
      for (let u = 0; u <= 3; u++) V(s, cx - 3, zT1 - 1 - u, ZILVER);
      for (let u = 0; u <= 6; u++) {
        V(s, cx + 2 - u, zT1 - 1 - u, ZILVER);
        V(s, cx + 3 - u, zT1 - 1 - u, ZILVER);
      }
      // De zwarte band met een knoop, en de twee uiteinden.
      riem(s, zT0, zwart);
      riem(s, zT0 + 1, zwart);
      uit(s, cx - 1, zT0 + 1, zwart);
      uit(s, cx, zT0 + 1, zwart);
      for (const [x, z] of [
        [cx - 2, zT0],
        [cx - 2, zT0 - 1],
        [cx - 2, zT0 - 2],
        [cx + 1, zT0],
        [cx + 1, zT0 - 1],
        [cx + 2, zT0 - 2],
      ])
        uit(s, x, z, zwart);
    },
  },
  poncho: {
    mouw: 'lang',
    los: true,
    c: stof('#3FA7D6', '#45ADDB', 6),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const c = stof('#3FA7D6', '#45ADDB', 6);
      const rand = '#3596C2';
      // De cape rond romp en armen, onderaan een blokje wijder; de handen komen eronderuit.
      const zTop = R.zT1 - 1;
      const zBot = R.zA0 + 3;
      let lo = R.armen[0][0];
      let hi = R.armen[1][1];
      for (let z = zBot; z < zTop; z++)
        for (let y = R.ay0; y < R.ay1; y++) {
          if (s.v.g(lo - 1, y, z)) lo -= 1;
          if (s.v.g(hi, y, z)) hi += 1;
        }
      const ya = Math.min(R.yb, R.ay0) - 1;
      const yb = Math.max(R.yf, R.ay1) + 1;
      for (let z = zTop; z >= zBot; z--) {
        const w = z - zBot < 5 ? 1 : 0;
        const xa = lo - w;
        const xb = hi + w;
        for (let x = xa; x < xb; x++)
          for (let y = ya - w; y < yb + w; y++) {
            if (z === zTop) {
              if (x >= R.cx - 2 && x < R.cx + 2 && y >= R.cy - 2 && y < R.cy + 2) continue;
              // De schouders lopen af naar de armen.
              if ((x < R.x0 - 1 || x >= R.x1 + 1) && (y === ya || y === yb - 1)) continue;
              erbij(s, x, y, z, c(x, y, z));
            } else if (x === xa || x === xb - 1 || y === ya - w || y === yb + w - 1) erbij(s, x, y, z, z === zBot ? rand : c(x, y, z));
          }
      }
      // Een drukknoop onder de hals.
      uit(s, R.cx - 1, R.zT1 - 3, rand);
      kap(s, c, rand);
    },
  },
  koksbuis: {
    mouw: 'lang',
    los: true,
    c: stof(WIT, '#ECEEF2', 5),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const { cx, zT0, zT1 } = R;
      dek(s, 3);
      manchet(s, '#DDE1E8', 2);
      col(s, '#E1E5EC', 1, 3);
      // Twee rijen knopen.
      for (let u = 3; zT1 - 1 - u > zT0 + 1; u += 3) {
        V(s, cx - 3, zT1 - 1 - u, '#1D2742');
        V(s, cx + 2, zT1 - 1 - u, '#1D2742');
      }
      // Een thermometer in het zakje op de linkermouw.
      elk(s, (x, y, z, arm) => {
        if (arm !== 1 || !voorkant(s, x, y, z) || x !== R.armen[1][0] + 1) return undefined;
        return z === R.zA1 - 4 ? '#C8372D' : z === R.zA1 - 5 || z === R.zA1 - 6 ? STAAL : undefined;
      });
    },
  },
  ritshoodie_vtk: {
    mouw: 'lang',
    los: true,
    c: stof(NAVY, NAVYB, 5),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      dek(s, 3);
      boord(s, NAVYB, 2);
      manchet(s, NAVYB, 2);
      // Een geel driehoekje op de linkermouw.
      elk(s, (x, y, z, arm) => {
        if (arm !== 1 || !buiten(s, x, y, z, arm)) return undefined;
        const r = R.zA1 - 3 - z;
        const j = y - R.ay0;
        return r >= 0 && r <= 2 && j >= 2 - r && j <= 2 ? GEEL : undefined;
      });
      rugLogo(s, R.zT1 - 10, GEEL);
      open(s, () => 1, T_SHIRT);
      naast(s, () => 1, GEEL);
      koord(s, GEEL, ZILVER, [-3, 2]);
      kap(s, stof(NAVY, NAVYB, 5), GEEL);
    },
  },
  skijas: {
    mouw: 'lang',
    los: true,
    c: stof('#C8372D', '#BF332A', 6),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const patroon: Fn = (x, y, z) => {
        const a = zone(s, x);
        if (a !== -1) return z >= R.zA1 - 9 ? WIT : '#C8372D';
        const d = y >= R.cy ? x - R.cx : R.cx - 1 - x;
        return R.zT1 - 1 - z + d / 2 > 6 ? '#C8372D' : WIT;
      };
      dek(s, 3);
      elk(s, (x, y, z) => patroon(x, y, z));
      dik(s, patroon, { armen: false });
      // Zwarte schouders.
      elk(s, (x, y, z, arm) => (arm === -1 && z >= R.zT1 - 3 && !s.v.g(x, y, z + 1) ? ZWART : undefined));
      boord(s, ZWART, 1);
      manchet(s, ZWART, 1);
      // Een skipas op de linkermouw.
      elk(s, (x, y, z, arm) => {
        if (arm !== 1 || !buiten(s, x, y, z, arm)) return undefined;
        const l = langs(s, 1, y, z);
        return y > R.ay0 && y < R.ay1 - 1 && (l === 3 || l === 4) ? (l === 4 ? WIT : '#4F7FD0') : undefined;
      });
      col(s, ZWART, 2, 3);
      rits(s, STAAL);
      for (let z = R.zT1; z < R.zT1 + 2; z++) zet(s, R.cx - 1, R.cy + 2, z, STAAL);
    },
  },
  gilet: {
    mouw: 'lang',
    mouwc: WIT,
    c: (_x, y) => (y < CY - 1 ? '#5B6170' : '#3A3F4C'),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const { cx, zT0, zT1 } = R;
      dek(s, 3);
      schouders(s, stof(WIT, WIT2, 5));
      const b = (u: number) => (u <= 4 ? 2 : u === 5 ? 1 : 0);
      open(s, b, stof(WIT, WIT2, 5));
      puntkraag(s, WIT2);
      // Knopen, twee zakjes en een horlogeketting.
      for (let u = 6; zT1 - 1 - u > zT0; u += 2) V(s, cx - 1, zT1 - 1 - u, ZILVER);
      for (const x of [cx - 4, cx - 3, cx + 2, cx + 3]) V(s, x, zT1 - 8, '#2E323D');
      for (const [x, u] of [
        [cx, 9],
        [cx + 1, 9],
        [cx + 2, 8],
      ])
        V(s, x, zT1 - 1 - u, GOUD);
      // Vooraan twee punten onder de taille.
      for (const x of [cx - 3, cx - 2, cx + 1, cx + 2]) uit(s, x, zT0, '#3A3F4C');
      for (const x of [cx - 3, cx - 2, cx + 1, cx + 2]) {
        const y = voorY(s, x, zT0);
        if (y >= 0) zet(s, x, y, zT0 - 1, '#3A3F4C');
      }
    },
  },
  toogschort: {
    mouw: 'kort',
    c: T_SHIRT,
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const { cx, zT0, zT1 } = R;
      const zt = zT0 + 4;
      dek(s, 1);
      // Een slabbetje op de borst, onder de taille over de volle breedte.
      for (let z = zT0; z < zT1 - 3; z++)
        for (let x = R.x0 - 1; x < R.x1 + 1; x++) if (z < zt || (x >= cx - 4 && x < cx + 4)) V(s, x, z, NAVY);
      // Het schort over de dijen.
      for (let z = zT0 - 6; z < zT0; z++)
        for (let x = cx - 5; x < cx + 5; x++) zet(s, x, Math.max(R.yf - 1, R.ly1), z, z === zT0 - 6 ? NAVYB : NAVY);
      // Bandjes over de schouders, naar de taille op de rug, en rond de taille.
      for (const x of [cx - 4, cx + 3]) {
        for (let z = zT1 - 3; z < zT1; z++) V(s, x, z, GEEL);
        for (let y = 0; y < s.v.Y; y++) if (isStof(s, x, y, zT1 - 1)) s.v.p(x, y, zT1 - 1, GEEL);
        for (let z = zt; z < zT1; z++) B(s, 2 * cx - 1 - x, z, GEEL);
      }
      elk(s, (x, y, z, arm) => (arm === -1 && z === zt && !voorkant(s, x, y, z) ? GEEL : undefined));
      k.logo((x, z, c) => V(s, x, z, c), cx, zT1 - 9, GEEL, true);
      // Een handdoek aan de heup.
      for (let z = zt - 4; z < zt; z++) for (const x of [cx + 3, cx + 4]) uit(s, x, z, z === zt - 3 ? '#C8372D' : WIT);
    },
  },
  tweed: {
    mouw: 'lang',
    c: tweed,
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const { cx, zT0, zT1 } = R;
      const revers = '#5E4F35';
      dek(s, 3);
      // Elleboogstukken.
      elk(s, (x, y, z, arm) => {
        if (arm === -1) return undefined;
        const l = langs(s, arm, y, z) - elleboog(s, arm);
        return l >= -1 && l <= 2 && (buiten(s, x, y, z, arm) || achterkant(s, x, y, z)) ? '#5A3B26' : undefined;
      });
      const b = (u: number) => (u <= 2 ? 3 : u <= 4 ? 2 : u <= 6 ? 1 : 0);
      open(s, b, T_SHIRT);
      naast(s, b, revers, 6);
      for (let x = cx + 3; x < cx + 5; x++) V(s, x, zT1 - 6, revers);
      V(s, cx + 3, zT1 - 5, '#2F6DA8');
      for (let u = 8; zT1 - 1 - u > zT0 + 1; u += 3) V(s, cx - 1, zT1 - 1 - u, '#3A2A1C');
      for (const x0 of [cx - 5, cx + 2]) for (let x = x0; x < x0 + 3; x++) V(s, x, zT0 + 3, revers);
    },
  },

  // ── 100 ──
  trenchcoat: {
    mouw: 'lang',
    los: true,
    c: stof('#C8A979', '#C1A272', 6),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const { cx, zT0, zT1 } = R;
      const c = stof('#C8A979', '#C1A272', 6);
      const revers = '#B4935F';
      const riemc = '#9C7E4E';
      const gesp = '#C9A13B';
      dek(s, 3);
      pand(s, 8, (x, y, z) => c(x, y, z), 0.25);
      // Een split achteraan in het pand.
      for (let z = zT0 - 8; z < zT0 - 3; z++) B(s, cx - 1, z, revers);
      // Riempjes om de mouwen.
      elk(s, (x, y, z, arm) => (arm !== -1 && langs(s, arm, y, z) === 1 ? (buiten(s, x, y, z, arm) ? gesp : riemc) : undefined));
      const b = (u: number) => (u <= 2 ? 2 : 0);
      open(s, b, T_SHIRT);
      for (let u = 0; u <= 3; u++) {
        V(s, cx - 3, zT1 - 1 - u, revers);
        V(s, cx + 2, zT1 - 1 - u, revers);
      }
      for (let x = cx - 2; x < cx + 2; x++) V(s, x, zT1 - 4, revers);
      // De overslag, twee rijen knopen en een stormklep.
      for (let z = zT1 - 5; z >= zT0 - 8; z--) V(s, cx + 1, z, revers);
      for (const u of [4, 7, 10]) {
        V(s, cx - 3, zT1 - 1 - u, '#5A3B26');
        V(s, cx + 3, zT1 - 1 - u, '#5A3B26');
      }
      for (let u = 3; u <= 5; u++) V(s, cx + 4, zT1 - 1 - u, revers);
      // De ceintuur met de gesp.
      riem(s, zT0 + 3, riemc);
      V(s, cx - 1, zT0 + 3, gesp);
      V(s, cx, zT0 + 3, gesp);
    },
  },
  kerstmanjas: {
    mouw: 'lang',
    los: true,
    c: stof('#E2412F', '#D63C2B', 6),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const { cx, zT0, zT1 } = R;
      const bont = stof3('#F6F4EE', '#FFFFFF', '#E9E6DE', 4);
      dek(s, 3);
      pand(s, 2, (x, y, z) => bont(x, y, z), 0.5);
      dik(s, bont, { romp: false, armen: false });
      manchet(s, bont, 2);
      dik(s, bont, { romp: false, z0: 0, z1: R.zA0 + 5 });
      col(s, bont, 1, 3);
      for (let z = zT1 - 3; z >= zT0; z--) {
        V(s, cx - 1, z, bont);
        V(s, cx, z, bont);
      }
      // De zwarte riem met een gouden gesp.
      const zr = zT0 + 3;
      riem(s, zr, ZWART);
      stempel(
        s,
        ['ggg', 'g.g', 'ggg'],
        cx - 2,
        zr + 1,
        { g: '#E9B92E' },
        'uit',
      );
    },
  },
  brandweerjas: {
    mouw: 'lang',
    los: true,
    c: stof('#2A2F3D', '#30364A', 6),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const streep = (n: number) => (n === 1 ? '#E6EAF0' : '#E8C547');
      const patroon: Fn = (x, y, z) => {
        const a = zone(s, x);
        if (a !== -1) {
          const l = langs(s, a, y, z);
          const top = R.zA1 - 1 - z;
          if (l >= 1 && l <= 3) return streep(l - 1);
          if (top >= 3 && top <= 5 && !(gebogen(s, a) && z < R.zA1 - 9)) return streep(top - 3);
          return '#2A2F3D';
        }
        const u = R.zT1 - 1 - z;
        const r = z - R.zT0;
        if (u >= 6 && u <= 8) return streep(u - 6);
        if (r <= 2) return streep(r);
        return ruis(x, y, z) % 6 === 0 ? '#30364A' : '#2A2F3D';
      };
      dek(s, 3);
      elk(s, (x, y, z) => patroon(x, y, z));
      dik(s, patroon, { armen: false });
      col(s, '#2A2F3D', 2, 3);
      rits(s, '#1D2029', 2);
      for (const u of [3, 5, 10, 12]) V(s, R.cx - 1, R.zT1 - 1 - u, STAAL);
    },
  },
  ruimtepak: {
    mouw: 'lang',
    los: true,
    c: stof(WIT, '#ECEEF2', 7),
    broek: stof(WIT, '#ECEEF2', 5),
    teken: (k) => {
      const s = begin(k);
      const { R, v } = s;
      const { cx, zT0, zT1 } = R;
      const c = stof(WIT, '#ECEEF2', 7);
      dek(s, 3);
      elk(s, (_x, y, z, arm) => (arm !== -1 && (langs(s, arm, y, z) === elleboog(s, arm) || R.zA1 - 1 - z === 1) ? ZILVER : undefined));
      dik(s, c);
      manchet(s, '#4F7FD0', 1);
      // Handschoenen.
      for (const h of R.handen) v.verf(h.x0, h.y0, h.z0, h.x1, h.y1, h.z1, (_x, _y, z) => (z === h.z0 ? '#3F6CB8' : '#4F7FD0'));
      col(s, ZILVER, 2, 3);
      // Een paneel met knopjes op de borst, en een rooster ernaast.
      stempel(s, ['ppppp', 'prgyb', 'ppppp'], cx - 3, zT1 - 5, { p: STAAL, r: '#E8574A', g: '#4CC27A', y: GEEL, b: '#4F7FD0' }, 'uit');
      stempel(s, ['ss', 'ss'], cx + 3, zT1 - 8, { s: '#919BAE' });
      // Een rugzak met de luchtvoorraad.
      for (let x = cx - 4; x < cx + 4; x++)
        for (let z = zT0 + 3; z < zT1 - 2; z++) {
          const y = achterY(s, x, z);
          if (y < 0) continue;
          const rand = x === cx - 4 || x === cx + 3 || z === zT0 + 3 || z === zT1 - 3;
          zet(s, x, y - 1, z, rand ? ZILVER : WIT);
          zet(s, x, y - 2, z, rand ? ZILVER : (x + z) % 4 === 0 ? STAAL : WIT);
        }
      // Een vlag op de linkermouw.
      elk(s, (x, y, z, arm) => {
        if (arm !== 1 || !buiten(s, x, y, z, arm)) return undefined;
        const r = R.zA1 - 3 - z;
        if (r < 0 || r > 2 || y <= R.ay0 || y >= R.ay1) return undefined;
        return r === 1 && y === R.ay0 + 2 ? GEEL : NAVY;
      });
    },
  },
  pluchemantel: {
    mouw: 'lang',
    los: true,
    c: pluche,
    teken: (k) => {
      const s = begin(k);
      const { cx, zT1 } = s.R;
      const creme = stof3('#F6EFDF', '#FFF8EA', '#E8DFCC', 3);
      dek(s, 3);
      dik(s, pluche, { gat: 1 });
      pand(s, 6, (x, y, z) => pluche(x, y, z), 0.3);
      open(s, (u) => (u <= 9 ? 1 : 0), T_SHIRT);
      for (let u = 1; u <= 4; u++) for (const x of [cx - 3, cx - 2, cx + 1, cx + 2]) V(s, x, zT1 - 1 - u, creme);
      col(s, creme, 1, 4, 1);
    },
  },
  kersttrui_vtk: {
    mouw: 'lang',
    c: (x) => (x % 2 ? NAVYB : NAVY),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const { cx, zT1 } = R;
      trui(s, NAVYB);
      hals(s, GEEL);
      elk(s, (x, y, z, arm) => {
        const u = zT1 - 1 - z;
        if (arm !== -1) {
          const top = R.zA1 - 1 - z;
          if (gebogen(s, arm) && z < R.zA1 - 9) return undefined;
          return top === 4 ? GEEL : top === 6 ? WIT : undefined;
        }
        const a = (x + y) % 2;
        if (u === 3) return a ? WIT : undefined;
        if (u === 4) return a ? undefined : WIT;
        if (u > 5 && z > R.zT0 + 2 && ruis(x, y, z) % 9 === 0) return WIT;
        return undefined;
      });
      k.logo((x, z, c) => V(s, x, z, c), cx, zT1 - 11, GEEL, false);
      // Een slinger lampjes.
      for (const [x, u, c] of [
        [cx - 5, 6, '#E8574A'],
        [cx - 3, 7, '#4CC27A'],
        [cx - 1, 6, '#FFD86B'],
        [cx + 2, 7, '#E8574A'],
        [cx + 4, 6, '#4CC27A'],
      ] as const)
        V(s, x, zT1 - 1 - u, c);
    },
  },

  // ── 180 ──
  varsity: {
    mouw: 'lang',
    los: true,
    c: stof(NAVY, NAVYB, 5),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const { cx, zT0, zT1 } = R;
      const creme = '#F0E6CC';
      const streep = (n: number) => (n === 1 ? NAVY : GEEL);
      dek(s, 3);
      elk(s, (x, y, z, arm) => {
        if (arm === -1) return z < zT0 + 3 ? streep(z - zT0) : undefined;
        const l = langs(s, arm, y, z);
        return l < 3 ? streep(l) : ruis(x, y, z) % 5 === 0 ? '#E6DBBD' : creme;
      });
      col(s, (_x, _y, z) => (z === zT1 ? GEEL : NAVY), 1, 3);
      for (let u = 6; zT1 - 1 - u > zT0 + 2; u += 2) V(s, cx - 1, zT1 - 1 - u, creme);
      // Een V op de borst, en het logo groot op de rug.
      stempel(s, ['g.g', 'g.g', '.g.'], cx + 2, zT1 - 4, { g: GEEL });
      rugLogo(s, zT1 - 10, GEEL, false, creme);
    },
  },
  fanfarejas: {
    mouw: 'lang',
    c: stof('#1B2444', '#202A4E', 5),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const { cx, zT1 } = R;
      dek(s, 3);
      boord(s, GOUD, 2);
      // De manchetten: twee gouden banden.
      elk(s, (_x, y, z, arm) => {
        if (arm === -1) return undefined;
        const l = langs(s, arm, y, z);
        return l === 1 || l === 3 ? GOUD : undefined;
      });
      // Brandenburgs: drie koorden over de borst met een knoop in het midden.
      for (const u of [4, 6, 8]) for (let x = cx - 4; x < cx + 4; x++) V(s, x, zT1 - 1 - u, x === cx - 1 || x === cx ? GOUD : GEEL);
      col(s, GEEL, 2, 3);
      // Epauletten: een gouden laag op de schouders, met franjes aan de buitenkant.
      for (const side of [0, 1] as const) {
        const a = R.armen[side];
        const [xa, xb] = side === 0 ? [a[0], R.x0 + 1] : [R.x1 - 1, a[1]];
        for (let x = xa; x < xb; x++)
          for (let y = R.ay0; y < R.ay1; y++)
            for (let z = zT1; z >= zT1 - 4; z--)
              if (isStof(s, x, y, z)) {
                erbij(s, x, y, z + 1, GOUD);
                break;
              }
        const ox = side === 0 ? a[0] - 1 : a[1];
        for (let y = R.ay0; y < R.ay1; y += 2) for (let z = R.zA1 - 3; z < R.zA1 - 1; z++) erbij(s, ox, y, z, GEEL);
      }
      rugLogo(s, zT1 - 10, GOUD);
    },
  },
  drakenhoodie: {
    mouw: 'lang',
    los: true,
    c: schubben,
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const { cx, zT0, zT1 } = R;
      const oranje = '#E8782E';
      dek(s, 3);
      boord(s, '#3E7A3D', 2);
      manchet(s, '#3E7A3D', 2);
      // De buik.
      for (let z = zT1 - 5; z > zT0 + 1; z--) for (let x = cx - 2; x < cx + 2; x++) V(s, x, z, (zT1 - z) % 2 ? '#D4BE6E' : '#E8D58A');
      // Stekels langs de rug.
      for (let z = zT1 - 3; z >= zT0; z -= 2) {
        for (const x of [cx - 1, cx]) {
          const y = achterY(s, x, z);
          if (y >= 0) zet(s, x, y - 1, z, oranje);
        }
        const y = achterY(s, cx - 1, z);
        if (y >= 0) zet(s, cx - 1, y - 1, z, '#F0913A');
      }
      // Een staartje.
      for (let d = 0; d < 4; d++) {
        const y = R.yb - 1 - d;
        const z = zT0 - 1 - Math.floor(d / 2);
        for (const x of [cx - 1, cx]) zet(s, x, y, z, d === 3 ? oranje : schubben(x, y, z));
      }
      kap(s, schubben, '#3E7A3D');
      // Twee hoorntjes op de kap.
      for (const x of [cx - 4, cx + 3]) {
        // Het hoogste blokje van de kap in die kolom, waar erboven nog plaats is.
        let best: [number, number] | null = null;
        for (let y = k.H.hy0 - 1; y < R.cy - 1; y++)
          for (let z = zT1 + 3; z >= zT1 - 2; z--)
            if (isStof(s, x, y, z) && !s.v.g(x, y, z + 1)) {
              if (!best || z > best[1]) best = [y, z];
              break;
            }
        if (!best) continue;
        const [y, z] = best;
        // Schuin naar achter, zodat ze achter het hoofd uitkomen.
        erbij(s, x, y, z + 1, '#F0E6CC');
        erbij(s, x, y - 1, z + 2, '#F0E6CC');
        erbij(s, x, y - 1, z + 3, '#E3D6B8');
        erbij(s, x, y - 2, z + 4, '#E3D6B8');
      }
    },
  },
  harnas: {
    mouw: 'lang',
    los: true,
    c: vast('#9AA4B5'),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const { cx, zT0, zT1 } = R;
      const plaat = '#9AA4B5';
      const lijn = '#76808F';
      const licht = '#C9D0DC';
      const borstplaat = zT1 - 9;
      dek(s, 3);
      elk(s, (x, y, z, arm) => {
        if (arm !== -1) return langs(s, arm, y, z) % 3 === 0 ? lijn : plaat;
        // Een borstplaat vooraan, met een rib in het midden en een gouden rand onderaan.
        if (voorkant(s, x, y, z) && z >= borstplaat) {
          if (z === borstplaat) return GOUD;
          return x === cx - 1 || x === cx ? '#E4E8EF' : licht;
        }
        // Daaronder schubben die over elkaar vallen.
        return (z - zT0) % 2 === 0 ? lijn : plaat;
      });
      riem(s, zT0 + 1, '#5A3B26');
      V(s, cx - 1, zT0 + 1, GOUD);
      // Schouderstukken en armstukken.
      dik(s, (_x, _y, z) => (z === R.zA1 - 4 ? lijn : plaat), { romp: false, z0: R.zA1 - 4, z1: R.zA1 + 1 });
      for (const side of [0, 1] as const) {
        const a = R.armen[side];
        for (let x = a[0] - 1; x <= a[1]; x++)
          for (let y = R.ay0 - 1; y <= R.ay1; y++) {
            let z = R.zA1 + 1;
            while (z > R.zA1 - 5 && !isStof(s, x, y, z)) z--;
            if (isStof(s, x, y, z) && zone(s, x) !== -1) erbij(s, x, y, z + 1, plaat);
          }
      }
      dik(s, vast(plaat), { romp: false, z0: 0, z1: R.zA0 + 7 });
      manchet(s, GOUD, 1);
      col(s, (_x, _y, z) => (z === zT1 ? GOUD : plaat), 1, 3);
      // Tassets onder de romp, en klinknagels.
      pand(s, 3, (_x, _y, z) => (z % 2 === 0 ? lijn : plaat), 0.34);
      for (const u of [2, 5]) {
        V(s, cx - 4, zT1 - 1 - u, '#46506A');
        V(s, cx + 3, zT1 - 1 - u, '#46506A');
      }
    },
  },

  // ── 300 ──
  exoskelet: {
    mouw: 'kort',
    c: T_SHIRT,
    teken: (k) => {
      const s = begin(k);
      const { R, v } = s;
      const { cx, zT0, zT1 } = R;
      const carbon = '#2E323D';
      const gloed = '#4FD1E8';
      const band = '#46506A';
      dek(s, 1);
      // Zijrails en een ruggengraat.
      elk(s, (x, y, z, arm) => {
        if (arm !== -1 || zT1 - 1 - z < 2) return undefined;
        if ((voorkant(s, x, y, z) || achterkant(s, x, y, z)) && (x <= cx - 5 || x >= cx + 4)) return carbon;
        if (achterkant(s, x, y, z) && (x === cx - 1 || x === cx)) return band;
        return undefined;
      });
      // De batterij op de rug, met een lichtstreep.
      for (let u = 2; u <= 6; u++)
        for (let x = cx - 2; x < cx + 2; x++) {
          const z = zT1 - 1 - u;
          const y = achterY(s, x, z);
          if (y < 0) continue;
          zet(s, x, y - 1, z, '#262A33');
          zet(s, x, y - 2, z, u === 4 ? gloed : '#262A33');
        }
      // Riemen naar de kern op de borst.
      for (let u = 2; u <= 4; u++) {
        V(s, cx - 4 + (u - 2), zT1 - 1 - u, band);
        V(s, cx + 3 - (u - 2), zT1 - 1 - u, band);
      }
      stempel(s, ['ggg', 'gwg', 'ggg'], cx - 2, zT1 - 5, { g: gloed, w: WIT }, 'uit');
      // Gewrichten en zuigers langs de armen.
      for (const side of [0, 1] as const) {
        const a = R.armen[side];
        const ox = side === 0 ? a[0] - 1 : a[1];
        const ym = R.ay0 + Math.floor((R.ay1 - R.ay0) / 2);
        const zE = R.zA1 - 9;
        const top = gebogen(s, side) ? zE : R.zA0 + 4;
        for (let z = top; z < R.zA1 - 2; z++) {
          const gewricht = z === zE || z === zE + 1;
          if (gewricht) for (const y of [ym - 1, ym]) erbij(s, ox, y, z, gloed);
          else erbij(s, ox, ym + 1, z, ZILVER);
        }
        for (const z of [R.zA1 - 2, R.zA1 - 1]) for (const y of [ym - 1, ym]) erbij(s, ox, y, z, gloed);
      }
      // Heupgewrichten.
      for (const x of [R.x0 - 1, R.x1]) for (const z of [zT0, zT0 - 1]) if (!v.g(x, R.cy, z)) zet(s, x, R.cy, z, gloed);
    },
  },
  toga: {
    mouw: 'lang',
    los: true,
    c: (x, _y, z) => ((x + z) % 4 === 0 ? '#2A2D36' : '#1D1F26'),
    teken: (k) => {
      const s = begin(k);
      const { R } = s;
      const { cx, zT0, zT1 } = R;
      const c: Fn = (x, _y, z) => ((x + z) % 4 === 0 ? '#2A2D36' : '#1D1F26');
      const rijen = Math.max(6, Math.round((zT0 - R.zb - 2) * 0.7));
      dek(s, 3);
      // Wijde mouwen.
      dik(s, c, { romp: false, z0: 0, z1: R.zA1 - 9 });
      manchet(s, '#2A2D36', 1);
      pand(s, rijen, (x, y, z) => c(x, y, z), 0.2);
      // De gele boorden vooraan, onderaan navy.
      for (let z = zT1 - 3; z >= zT0 - rijen; z--)
        for (const [x, kleur] of [
          [cx - 3, GOUD],
          [cx - 2, GEEL],
          [cx + 1, GEEL],
          [cx + 2, GOUD],
        ] as const)
          V(s, x, z, z <= zT0 - rijen + 1 ? NAVY : kleur);
      // De kap van de toga hangt op de rug: navy, met de gele voering erin.
      for (let u = 0; u <= 8; u++) {
        const half = 5 - Math.floor(u / 2);
        if (half <= 0) break;
        for (let j = -half; j < half; j++) {
          const x = cx + j;
          const z = zT1 - 1 - u;
          const y = achterY(s, x, z);
          if (y < 0) continue;
          const rand = j === -half || j === half - 1 || u === 0;
          zet(s, x, y - 1, z, rand ? NAVY : GEEL);
        }
      }
      kap(s, vast(NAVY), GEEL);
    },
  },
};

export const NAMEN: Record<string, Naam> = {
  trui_grijs: { nl: 'Grijze trui', en: 'Grey sweater', prijs: 0 },
  hoodie_zwart: { nl: 'Zwarte hoodie', en: 'Black hoodie', prijs: 0 },
  ritshoodie: { nl: 'Rits-hoodie', en: 'Zip hoodie', prijs: 0 },
  vest: { nl: 'Vest', en: 'Cardigan', prijs: 0 },
  trui_navy: { nl: 'Navy trui', en: 'Navy sweater', prijs: 0 },
  bodywarmer: { nl: 'Bodywarmer', en: 'Body warmer', prijs: 0 },
  jeansjas: { nl: 'Jeansjas', en: 'Denim jacket', prijs: 0 },
  regenjas: { nl: 'Regenjas', en: 'Raincoat', prijs: 0 },
  halverits: { nl: 'Trui met halve rits', en: 'Quarter zip', prijs: 40 },
  kabeltrui: { nl: 'Kabeltrui', en: 'Cable knit', prijs: 40 },
  noorse_trui: { nl: 'Noorse trui', en: 'Nordic sweater', prijs: 40 },
  spencer: { nl: 'Spencer', en: 'Sweater vest', prijs: 40 },
  trainingsvest: { nl: 'Trainingsvest', en: 'Track jacket', prijs: 40 },
  windjack: { nl: 'Windjack', en: 'Windbreaker', prijs: 40 },
  bomberjack: { nl: 'Bomberjack', en: 'Bomber jacket', prijs: 40 },
  flanel_open: { nl: 'Open flanel', en: 'Open flannel', prijs: 40 },
  badjas: { nl: 'Badjas', en: 'Bathrobe', prijs: 40 },
  ribfluweel: { nl: 'Ribfluwelen jas', en: 'Corduroy jacket', prijs: 40 },
  teddyjas: { nl: 'Teddyjas', en: 'Teddy jacket', prijs: 40 },
  parka: { nl: 'Parka', en: 'Parka', prijs: 40 },
  trui_vtk: { nl: 'VTK-pull', en: 'VTK sweater', prijs: 60 },
  lederjas: { nl: 'Leren jas', en: 'Leather jacket', prijs: 60 },
  donsjas: { nl: 'Donsjas', en: 'Puffer jacket', prijs: 60 },
  judopak: { nl: 'Judopak', en: 'Judo suit', prijs: 60 },
  poncho: { nl: 'Regenponcho', en: 'Rain poncho', prijs: 60 },
  koksbuis: { nl: 'Koksbuis', en: "Chef's jacket", prijs: 60 },
  ritshoodie_vtk: { nl: 'VTK-rits', en: 'VTK zip hoodie', prijs: 60 },
  skijas: { nl: 'Skijas', en: 'Ski jacket', prijs: 60 },
  gilet: { nl: 'Gilet', en: 'Waistcoat', prijs: 60 },
  toogschort: { nl: 'Toogschort', en: 'Bar apron', prijs: 60 },
  tweed: { nl: 'Tweedjasje', en: 'Tweed jacket', prijs: 60 },
  trenchcoat: { nl: 'Trenchcoat', en: 'Trench coat', prijs: 120 },
  kerstmanjas: { nl: 'Kerstmanjas', en: 'Santa jacket', prijs: 120 },
  brandweerjas: { nl: 'Brandweerjas', en: 'Firefighter jacket', prijs: 120 },
  ruimtepak: { nl: 'Ruimtepak', en: 'Space suit', prijs: 120 },
  pluchemantel: { nl: 'Pluchemantel', en: 'Faux fur coat', prijs: 120 },
  kersttrui_vtk: { nl: 'VTK-kersttrui', en: 'VTK Christmas jumper', prijs: 120 },
  varsity: { nl: 'VTK-varsity', en: 'VTK varsity jacket', prijs: 200 },
  fanfarejas: { nl: 'VTK-fanfarejas', en: 'VTK band jacket', prijs: 200 },
  drakenhoodie: { nl: 'Drakenhoodie', en: 'Dragon hoodie', prijs: 200 },
  harnas: { nl: 'Harnas', en: 'Suit of armour', prijs: 200 },
  exoskelet: { nl: 'Exoskelet', en: 'Exoskeleton', prijs: 300 },
  toga: { nl: 'VTK-toga', en: 'VTK gown', prijs: 300 },
};
