import type { Color, HatDef, HatKit, Paint } from '../voxel';
import type { Naam } from './namen';

/**
 * Meer hoofddeksels (20 december 2026), getekend zoals die in `hoed` van `voxel.ts`. Een
 * naam die hier staat, gaat voor op `hoed`; hij moet ook in `NAMEN` en in het contract
 * (`STUDY_LOOK_ITEMS.head`) staan.
 *
 * Overgenomen uit een eerdere versie van de figuur op een kleiner raster, en hier opnieuw
 * getekend voor dit hoofd van 14 bij 12 bij 14. Het hoofd (`H`): x van `hx0` tot `hx1` (het
 * midden `cx`), y van `hy0` (achter) tot `hy1` (voor, het gezicht op `hf`), z van `hz0` (kin)
 * tot `hz1` (net boven de kruin). De ogen staan op `ez`, de wenkbrauwen op `ez + 3` en
 * `ez + 4`, de oren op `hx0 - 1` en `hx1`. De figuur kijkt naar +y; een blokje dat twee voor
 * het gezicht steekt, valt schuin van boven een rij lager in beeld.
 */

// ── Kleuren ────────────────────────────────────────────────────────────────

const NAVY = '#1F2A4D';
const NAVY2 = '#22305A';
const GEEL = '#FFD23F';
const GOUD = '#EDBD22';
const WIT = '#F4F5F7';
const WIT2 = '#D9DDE6';
const ZWART = '#23262F';
const ROOD = '#C8372D';

// ── Hulpjes ────────────────────────────────────────────────────────────────

const kleur = (c: Paint, x: number, y: number, z: number): Color => (typeof c === 'function' ? c(x, y, z) : c);
const tussen = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** Gespiegeld om het midden van het hoofd: de linkerkant van wat rechts staat. */
const spiegel = (k: HatKit, x: number) => 2 * k.H.cx - 1 - x;

/** Het hoogste blokje in kolom (x, y), of -1. */
function hoogste(k: HatKit, x: number, y: number): number {
  for (let z = k.v.Z - 1; z >= 0; z--) if (k.v.g(x, y, z)) return z;
  return -1;
}
/** Het hoogste blokje over een rechthoek (het einde niet meegeteld). */
function hoogsteIn(k: HatKit, x0: number, y0: number, x1: number, y1: number): number {
  let top = -1;
  for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) top = Math.max(top, hoogste(k, x, y));
  return top;
}
/** Het voorste blokje in kolom (x, z), of -1. */
function voorste(k: HatKit, x: number, z: number): number {
  for (let y = k.v.Y - 1; y >= 0; y--) if (k.v.g(x, y, z)) return y;
  return -1;
}
/** Het achterste blokje in kolom (x, z), of -1. */
function achterste(k: HatKit, x: number, z: number): number {
  for (let y = 0; y < k.v.Y; y++) if (k.v.g(x, y, z)) return y;
  return -1;
}
/** Het buitenste blokje op rij (y, z): aan de kant van de lage x (`kant` -1) of de hoge (1), of -1. */
function buitenste(k: HatKit, y: number, z: number, kant: -1 | 1): number {
  if (kant < 0) {
    for (let x = 0; x < k.v.X; x++) if (k.v.g(x, y, z)) return x;
  } else {
    for (let x = k.v.X - 1; x >= 0; x--) if (k.v.g(x, y, z)) return x;
  }
  return -1;
}

/** Hoe ver (x, y, z) buiten het hoofd ligt, zoals `rond` in `voxel.ts`: negatief erbinnen. */
function afstand(k: HatKit, x: number, y: number, z: number, r = 2.5): number {
  const { H } = k;
  const qx = Math.abs(x + 0.5 - H.mx) - (7 - r);
  const qy = Math.abs(y + 0.5 - H.my) - (6 - r);
  const qz = Math.abs(z + 0.5 - H.mz) - (7 - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  const oz = Math.max(qz, 0);
  return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - r;
}

/** Een ellipsoïde rond (mx, my, mz). */
function bol(k: HatKit, mx: number, my: number, mz: number, rx: number, ry: number, rz: number, c: Paint) {
  for (let x = Math.floor(mx - rx); x <= Math.ceil(mx + rx); x++)
    for (let y = Math.floor(my - ry); y <= Math.ceil(my + ry); y++)
      for (let z = Math.floor(mz - rz); z <= Math.ceil(mz + rz); z++)
        if (((x + 0.5 - mx) / rx) ** 2 + ((y + 0.5 - my) / ry) ** 2 + ((z + 0.5 - mz) / rz) ** 2 <= 1) k.v.p(x, y, z, c);
}

/** Een lijn van blokjes langs punten, `dik` breed in x en y. */
function lijn(k: HatKit, punten: [number, number, number][], c: Paint, dik = 1) {
  for (let i = 1; i < punten.length; i++) {
    const [a, b] = [punten[i - 1], punten[i]];
    const n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]), Math.abs(b[2] - a[2]), 1);
    for (let s = 0; s <= n; s++) {
      const x = Math.round(a[0] + ((b[0] - a[0]) * s) / n);
      const y = Math.round(a[1] + ((b[1] - a[1]) * s) / n);
      const z = Math.round(a[2] + ((b[2] - a[2]) * s) / n);
      for (let dx = 0; dx < dik; dx++) for (let dy = 0; dy < dik; dy++) k.v.p(x + dx, y + dy, z, c);
    }
  }
}

/** Het vak rond het hoofd waarin een hoofddeksel tekent. */
const vak = (k: HatKit) => ({ x0: k.H.hx0 - 9, x1: k.H.hx1 + 9 });

/**
 * Elk leeg blokje naast iets (in x of y) op de rijen `z0` tot `z1`: een band om wat er
 * staat, hoofd en haar samen. Zo zit een hoofdband ook om een afro.
 */
function wikkel(k: HatKit, z0: number, z1: number, c: Paint, mag: (x: number, y: number, z: number) => boolean = () => true) {
  const { v } = k;
  const { x0, x1 } = vak(k);
  for (let z = z0; z < z1; z++) {
    const cellen: [number, number][] = [];
    for (let x = x0; x < x1; x++)
      for (let y = 0; y < v.Y; y++) {
        if (v.g(x, y, z) || !mag(x, y, z)) continue;
        if (v.g(x - 1, y, z) || v.g(x + 1, y, z) || v.g(x, y - 1, z) || v.g(x, y + 1, z)) cellen.push([x, y]);
      }
    for (const [x, y] of cellen) v.p(x, y, z, kleur(c, x, y, z));
  }
}

/** Een boog in het vlak y, rakelings om wat er staat vanaf rij `z0`: een haarband of een beugel. */
function boog(k: HatKit, y: number, z0: number, c: Paint) {
  const { v } = k;
  const { x0, x1 } = vak(k);
  const cellen: [number, number][] = [];
  for (let z = z0; z < v.Z; z++)
    for (let x = x0; x < x1; x++) {
      if (v.g(x, y, z)) continue;
      if (v.g(x - 1, y, z) || v.g(x + 1, y, z) || v.g(x, y, z - 1) || (z > z0 && v.g(x, y, z + 1))) cellen.push([x, z]);
    }
  for (const [x, z] of cellen) v.p(x, y, z, kleur(c, x, y, z));
}

/** Van voren (0) naar achteren (1): hoe ver y naar de nek ligt. */
const diepte = (k: HatKit, y: number) => tussen((k.H.hf - y) / (k.H.hf - k.H.hy0), 0, 1);

/** Een onderrand die vooraan op `voor` ligt en in de nek op `achter`, rechtlijnig ertussen. */
const helling = (k: HatKit, voor: number, achter: number) => (_x: number, y: number) => Math.round(voor + (achter - voor) * diepte(k, y));

type Kap = {
  /** De onderrand per kolom (standaard `z0`). */
  onder?: (x: number, y: number) => number;
  /** Tot hier recht, daarboven rondt de kap af tot `z1` (standaard `z0`). */
  zs?: number;
  grow?: number;
  growY?: number;
  rond?: number;
  /** Per rij hoeveel de kap opschuift in x en y, voor een kruin die naar achter helt. */
  schuif?: (z: number) => [number, number];
};

/**
 * Een kap rond het hoofd met haar, zoals `koepel`, maar met een onderrand die per plek anders
 * ligt (vooraan boven de wenkbrauwen, achteraan in de nek) en een kruin die mag schuiven.
 */
function kap(k: HatKit, z0: number, z1: number, c: Paint, o: Kap = {}) {
  const { v, H, F, ym } = k;
  const { x0, x1 } = vak(k);
  const onder = o.onder ?? (() => z0);
  const zs = o.zs ?? z0;
  const rond = o.rond ?? 3;
  const gx = o.grow ?? 0;
  const gy = o.growY ?? gx;
  let laag = z0;
  for (let x = x0; x < x1; x++) for (let y = 0; y < v.Y; y++) laag = Math.min(laag, onder(x, y));
  for (let z = laag; z < z1; z++) {
    const t = (z + 0.5 - zs) / (z1 - zs);
    const s = t <= 0 ? 1 : Math.sqrt(Math.max(0, 1 - Math.pow(t, rond)));
    const rx = (F.rx + gx) * s;
    const ry = (F.ry + gy) * s;
    if (rx <= 0 || ry <= 0) continue;
    const [ox, oy] = o.schuif ? o.schuif(z) : [0, 0];
    for (let x = x0; x < x1; x++)
      for (let y = 0; y < v.Y; y++) {
        if (z < onder(x, y)) continue;
        if (((x + 0.5 - H.cx - ox) / rx) ** 2 + ((y + 0.5 - ym - oy) / ry) ** 2 <= 1) v.p(x, y, z, c);
      }
  }
}

/** Alles wat geen hoofd is weg, in een vak: zo gaat het haar onder een doek. */
function wis(k: HatKit, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
  for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) if (!k.H.isHoofd(x, y, z)) k.v.p(x, y, z, null);
}

/**
 * Een doek over de schouders, van `z0` tot `z1`: per rij gesloten rond alles wat er staat
 * (hals, romp, armen en haar), een blokje erbuiten. `tot` zegt per kolom tot waar hij hangt.
 */
function cape(k: HatKit, z0: number, z1: number, c: Paint, tot: (x: number, y: number) => number) {
  const { v, H } = k;
  const x0 = H.hx0 - 8;
  const x1 = H.hx1 + 8;
  for (let z = z1 - 1; z >= z0; z--) {
    const vol = (x: number, y: number) => v.g(x, y, z) !== null;
    const cellen: [number, number][] = [];
    for (let y = 0; y < v.Y; y++) {
      let lo = -1;
      let hi = -1;
      for (let x = x0; x < x1; x++)
        if (vol(x, y)) {
          if (lo < 0) lo = x;
          hi = x;
        }
      if (lo < 0) continue;
      for (let x = lo - 1; x <= hi + 1; x++) if (!vol(x, y)) cellen.push([x, y]);
    }
    for (let x = x0; x < x1; x++) {
      let lo = -1;
      let hi = -1;
      for (let y = 0; y < v.Y; y++)
        if (vol(x, y)) {
          if (lo < 0) lo = y;
          hi = y;
        }
      if (lo < 0) continue;
      for (let y = lo - 1; y <= hi + 1; y++) if (!vol(x, y)) cellen.push([x, y]);
    }
    for (const [x, y] of cellen) if (z >= tot(x, y)) v.p(x, y, z, kleur(c, x, y, z));
  }
  // Een laag over de schouders, zodat er van boven niets doorschijnt.
  for (let x = x0; x < x1; x++) for (let y = 0; y < v.Y; y++) if (v.g(x, y, z1 - 1) && !v.g(x, y, z1)) v.p(x, y, z1, kleur(c, x, y, z1));
}

/**
 * Het haar weg, ook wat over de schouders en de rug hangt: elk blokje dat het kapsel tekende
 * (`k.isHaar`). Op het hoofd zelf wordt dat weer huid. Enkel voor een
 * hoofddeksel met `haar: 'alles'`, anders is dat haar al weg voor je het kan zien. Met `baard`
 * blijft wat op de kaak staat; met `tot` gaat enkel wat lager hangt weg.
 */
function wisHaar(k: HatKit, baard = false, tot = k.v.Z) {
  const { v, H } = k;
  const huid = v.g(H.cx, H.cy, H.mz);
  for (let x = H.hx0 - 9; x < H.hx1 + 9; x++)
    for (let y = 0; y < v.Y; y++)
      for (let z = 0; z < tot; z++) {
        // Enkel wat het kapsel (en zonder `baard` ook de baard) tekende en nog niet overschilderd
        // is: een rugzak, een cape of een kap in dezelfde kleur als het haar blijft staan.
        if (!k.isHaar(x, y, z) && (baard || !k.isBaard(x, y, z))) continue;
        if (baard && z < H.ez && y >= H.cy && x >= H.hx0 && x < H.hx1) continue;
        if (H.isHoofd(x, y, z)) {
          v.p(x, y, z, huid);
          continue;
        }
        // Vooraan in het gezicht (een bril, de neus) enkel wat boven de wenkbrauwen hangt.
        if (y > H.hf && z >= H.hz0 && z < H.hz1 - 3 && x > H.hx0 && x < H.hx1 - 1) continue;
        v.p(x, y, z, null);
      }
}

// ── Vrij ───────────────────────────────────────────────────────────────────

/** De VTK-hoofdband: om het voorhoofd en het haar, de onderste rij geel die vooraan in het logo opstijgt. */
function vtkband(k: HatKit) {
  const { H } = k;
  const z0 = H.hz1 - 4;
  wikkel(k, z0, z0 + 4, (x, y, z) => (z === z0 ? GEEL : (x + y) % 2 ? NAVY : NAVY2));
  k.logo((x, z, c) => voorsteVerf(k, x, z, c), H.cx, z0, GEEL, true);
}
/** Het voorste blokje in kolom (x, z) overschilderen, waar het ook staat. */
function voorsteVerf(k: HatKit, x: number, z: number, c: Paint): number {
  const y = voorste(k, x, z);
  if (y >= 0) k.v.p(x, y, z, c);
  return y;
}

/** De hoofddoek: zacht en rond, het gezicht vrij van kin tot voorhoofd, met een cape over de schouders. */
function hoofddoek(k: HatKit) {
  const { v, H } = k;
  const c = '#C98A8F';
  const plooi = '#B07378';
  const band = '#F0E6CC';
  const { hx0, hx1, hz0, hz1, cx } = H;
  wisHaar(k);
  // Wat nog naast het hoofd staat (de oren, een bril opzij), komt onder de doek.
  wis(k, hx0 - 9, 0, hz0 + 1, hx1 + 9, H.hf + 1, k.v.Z);
  wis(k, hx0 - 9, 0, hz1 - 3, hx1 + 9, k.v.Y, k.v.Z);
  // De opening voor het gezicht, met afgeronde hoeken.
  const open = (x: number, y: number, z: number) => {
    if (y < H.hf - 1 || x < hx0 + 1 || x >= hx1 - 1 || z < hz0 + 1 || z > hz1 - 4) return false;
    const hoek = (x === hx0 + 1 || x === hx1 - 2) && (z === hz0 + 1 || z === hz1 - 4);
    return !hoek;
  };
  const stof: Paint = (x, y, z) => ((x + y + z) % 7 === 0 || (x - z) % 9 === 0 ? plooi : c);
  // Over het hoofd, de oren en de wangen.
  for (let x = hx0 - 3; x < hx1 + 3; x++)
    for (let y = H.hy0 - 3; y < H.hy1 + 3; y++)
      for (let z = hz0 - 1; z < hz1 + 3; z++) {
        const d = afstand(k, x, y, z, 4);
        if (d <= 0 || d > 1.3 || open(x, y, z)) continue;
        const voor = y >= H.hf;
        v.p(x, y, z, voor && z === hz1 - 3 && x > hx0 && x < hx1 - 1 ? band : stof(x, y, z));
      }
  // Onder de kin en rond de hals.
  for (const z of [hz0 - 2, hz0 - 1])
    for (let x = hx0 - 1; x < hx1 + 1; x++)
      for (let y = H.hy0 - 1; y < H.hf + 1; y++) if (afstand(k, x, y, hz0, 2.5) <= (z === hz0 - 1 ? 1.3 : 0.6) && !H.isHoofd(x, y, z)) v.p(x, y, z, stof(x, y, z));
  // Over de schouders, vooraan met een ronde punt.
  const tot = (x: number, y: number) => {
    const punt = y > H.cy ? Math.max(0, 3 - Math.floor(Math.abs(x + 0.5 - cx) / 2)) : 0;
    return hz0 - (y < H.cy - 1 ? 7 : 6) - punt;
  };
  cape(k, hz0 - 10, hz0 - 2, stof, tot);
}

/** Een tulband: vooraan een V naar het midden van het voorhoofd, hoog en rond, met strakke plooien. */
function tulband(k: HatKit) {
  const { H } = k;
  const c = '#2E4F9E';
  const plooi = '#213C80';
  const licht = '#4A6FC4';
  const { hz1, cx, ez } = H;
  wisHaar(k, true);
  wis(k, H.hx0 - 9, 0, ez + 2, H.hx1 + 9, H.hf + 1, k.v.Z);
  // De onderrand: vooraan de V, opzij over het oor, achteraan in de nek.
  const v0 = hz1 - 4;
  const voor = (x: number) => v0 + Math.min(3, Math.floor(Math.abs(x + 0.5 - cx) / 1.5));
  const onder = (x: number, y: number) => {
    const t = tussen((H.hf - 1 - y) / (H.hf - 1 - H.hy0), 0, 1);
    return Math.round(voor(x) + (ez + 1 - voor(x)) * Math.sqrt(t));
  };
  // Plooien evenwijdig met de onderrand: vooraan geneste V's.
  const stof: Paint = (x, y, z) => {
    const r = z - onder(x, y);
    if (r % 3 !== 2) return c;
    return y > H.cy + 2 && z >= hz1 + 1 ? licht : plooi;
  };
  kap(k, v0, hz1 + 8, stof, { onder, zs: hz1 + 1, grow: 1.1, growY: 0.8, rond: 2.6, schuif: (z) => [0, Math.max(0, z - hz1) * 0.2] });
}

/** Een keppel: een schijfje dat op de kruin rust, op wat er ook ligt. */
function keppel(k: HatKit) {
  const { H, v } = k;
  const mx = H.cx;
  const my = H.cy - 2;
  for (let x = H.hx0 - 2; x < H.hx1 + 2; x++)
    for (let y = H.hy0 - 2; y < H.hy1 + 2; y++) {
      const r = Math.hypot(x + 0.5 - mx, y + 0.5 - my);
      if (r > 4.3) continue;
      const z = hoogste(k, x, y);
      const c = r > 3.6 ? '#1F2C4F' : r > 2.6 ? ((x + y) % 2 ? WIT : '#7FB7DA') : '#2B3B62';
      v.p(x, y, z + 1, c);
    }
}

/** Een taqiyah: een korte, rechte koker op de kruin met een vlakke top en een gehaakte band. */
function taqiyah(k: HatKit) {
  const { rand, H } = k;
  kap(k, rand, H.hz1 + 2, (x, y, z) => {
    if (z === rand) return (x + y) % 2 ? WIT2 : WIT;
    return (x + y + z) % 3 === 0 && z < H.hz1 + 1 ? WIT2 : WIT;
  }, { grow: 0.3, rond: 8 });
}

/** Een headwrap: hoog en naar achter gebonden, met een rustige print en een knoop vooraan. */
function headwrap(k: HatKit) {
  const { H, v } = k;
  const c = '#E0782E';
  const motief = '#F2C94C';
  const accent = '#2F8F8A';
  const knoop = '#C9653C';
  const { hz1, cx, ez } = H;
  wisHaar(k, true);
  wis(k, H.hx0 - 9, 0, ez + 2, H.hx1 + 9, H.hf + 1, k.v.Z);
  // Stipjes van twee op twee, ver uit elkaar en per rij verschoven; om het andere een accent.
  const print: Paint = (x, y, z) => {
    const u = Math.abs(x + 0.5 - cx) > 6 ? y : x;
    const rij = Math.floor(z / 4);
    const a = (((u + 4 * rij) % 8) + 8) % 8;
    if (a >= 2 || z % 4 >= 2) return c;
    return (Math.floor((u + 4 * rij) / 8) + rij) % 2 ? accent : motief;
  };
  kap(k, hz1 - 3, hz1 + 2, print, { onder: helling(k, hz1 - 3, ez + 1), grow: 0.5 });
  // De kruin: hoog, en naar achter gebonden.
  kap(k, hz1, hz1 + 9, print, { zs: hz1 + 1, grow: 1, growY: 0.6, rond: 2, schuif: (z) => [0, -Math.max(0, z - hz1) * 0.5] });
  // De knoop vooraan op de kruin, met een lusje aan elke kant.
  const kz = hz1 + 1;
  const y = voorste(k, cx, kz + 1) + 1;
  for (let x = cx - 2; x < cx + 2; x++)
    for (let z = kz; z < kz + 3; z++) v.p(x, y, z, z === kz + 2 || x === cx - 2 || x === cx + 1 ? knoop : (x + z) % 2 === 0 ? motief : c);
  for (const x of [cx - 3, spiegel(k, cx - 3)]) {
    v.p(x, y - 1, kz + 1, knoop);
    v.p(x, y - 1, kz + 2, knoop);
    v.p(x, y - 1, kz, c);
  }
}

/** Een haarband: twee blokjes breed van oor tot oor, op het haar, in een kleur die op elk haar opvalt. */
function haarband(k: HatKit) {
  const { H } = k;
  const fluweel: Paint = (x, _y, z) => ((x + 2 * z) % 5 === 0 ? '#E0607E' : '#C8375A');
  boog(k, H.hf - 4, H.ez + 2, fluweel);
  boog(k, H.hf - 3, H.ez + 2, fluweel);
}

type Hoedje = { kruin: string; top?: string; rand2: string; rand3: string };

/** Een vissershoedje: een kruin met een dichte top en een rand die opzij en achteraan afhangt. */
function hoedje(k: HatKit, o: Hoedje) {
  const { rand, F, H } = k;
  kap(k, rand, H.hz1 + 4, (x, y, z) => (z >= H.hz1 + 3 ? (o.top ?? o.kruin) : o.kruin), { grow: 0.3, rond: 5 });
  k.schijf(rand, F.rx + 2.2, F.ry + 2.2, o.rand2, 0, 0.55);
  // Vooraan enkel de binnenste rand: een tweede zou schuin van boven over de ogen vallen.
  const { v } = k;
  const { x0, x1 } = vak(k);
  for (let x = x0; x < x1; x++)
    for (let y = 0; y < v.Y; y++) {
      const d = ((x + 0.5 - H.cx) / (F.rx + 3.4)) ** 2 + ((y + 0.5 - k.ym) / (F.ry + 3.2)) ** 2;
      const binnen = ((x + 0.5 - H.cx) / (F.rx + 2.2)) ** 2 + ((y + 0.5 - k.ym) / (F.ry + 2.2)) ** 2;
      if (d <= 1 && binnen > 1 && y < H.hf - 1) v.p(x, y, rand - 1, o.rand3);
    }
}

/** Een baret: een strakke boord en een zachte, brede schijf die naar opzij afhangt, met een steeltje. */
function baret(k: HatKit) {
  const { rand, F, H, v } = k;
  const c = '#7A2335';
  const s = '#651C2C';
  const zt = H.hz1 + 1;
  kap(k, rand, rand + 2, s, { grow: 0.2, rond: 99 });
  kap(k, rand + 2, zt, c, { grow: 0.6, rond: 99 });
  // De schijf, een beetje naar de kant van de hoge x geschoven.
  const ox = 1;
  const { x0, x1 } = vak(k);
  for (let x = x0; x < x1; x++)
    for (let y = 0; y < v.Y; y++) {
      const d = ((x + 0.5 - H.cx - ox) / (F.rx + 2.6)) ** 2 + ((y + 0.5 - k.ym) / (F.ry + 2)) ** 2;
      if (d > 1) continue;
      const rand2 = d > 0.72;
      // De kant van de hoge x hangt een rij lager.
      const zak = x > H.cx + F.rx - 0.5 && rand2 ? 1 : 0;
      v.p(x, y, zt - zak, rand2 ? s : c);
      v.p(x, y, zt + 1 - zak, c);
      if (d < 0.55) v.p(x, y, zt + 2, (x + y) % 5 === 0 ? s : c);
    }
  v.p(H.cx, Math.round(k.ym), zt + 3, s);
  v.p(H.cx, Math.round(k.ym), zt + 4, s);
}

/** Een koerspetje: wit katoen met de Belgische driekleur over de kruin en een opgeslagen klepje. */
function koerspet(k: HatKit) {
  const { rand, H, F, v } = k;
  const { cx } = H;
  const streep = (x: number): string => (x >= cx - 3 && x < cx - 1 ? ZWART : x >= cx - 1 && x < cx + 1 ? GEEL : x >= cx + 1 && x < cx + 3 ? ROOD : WIT);
  kap(k, rand, H.hz1 + 3, (x) => streep(x), { rond: 2.6 });
  // Het klepje staat recht omhoog: de zwarte onderkant kijkt naar voren.
  const y = F.front;
  for (let x = cx - 5; x < cx + 5; x++) for (const z of [rand + 1, rand + 2]) v.p(x, y, z, Math.abs(x + 0.5 - cx) > 4 && z === rand + 2 ? null : ZWART);
}

/** Een bandana: strak, een donkere zoom, witte kommaatjes, en achteraan een knoop met twee slippen. */
function bandana(k: HatKit) {
  const { H, v } = k;
  const s = '#B93026';
  const { hz1, cx, ez } = H;
  const onder = helling(k, hz1 - 3, ez);
  const komma = (u: number, w: number) => {
    const a = ((u % 7) + 7) % 7;
    const b = (((w + 4 * Math.floor(u / 7)) % 8) + 8) % 8;
    return (a === 1 && b === 2) || (a === 2 && b === 2) || (a === 2 && b === 1);
  };
  kap(k, hz1 - 3, hz1 + 3, (x, y, z) => {
    const r = z - onder(x, y);
    if (r === 0) return s;
    if (r === 1) return (x + y) % 2 ? WIT : ROOD;
    if (r === 2) return ROOD;
    return komma(Math.abs(x + 0.5 - cx) > 6 ? y : x, z >= hz1 + 1 ? y + 1 : z) ? WIT : ROOD;
  }, { onder, grow: 0.2, rond: 2.4 });
  const yk = achterste(k, cx, ez + 1) - 1;
  for (let x = cx - 1; x <= cx; x++) for (let z = ez; z <= ez + 1; z++) v.p(x, yk, z, s);
  for (let t = 0; t < 3; t++)
    for (let w = 0; w < 2; w++) {
      v.p(cx - 2 - t + w, yk, ez - 1 - t, t === 2 ? s : ROOD);
      v.p(cx + 1 + t - w, yk, ez - 1 - t, t === 2 ? s : ROOD);
    }
}

/** Een grote strik opzij bovenop het hoofd, op het haar. */
function strik(k: HatKit) {
  const { H, v } = k;
  const c = '#E79AA8';
  const s = '#D07A8C';
  const bx = H.hx0 + 4;
  const by = H.hf - 6;
  const z0 = hoogsteIn(k, bx - 4, by - 1, bx + 6, by + 3) + 1;
  // Twee lussen naar links en rechts, aan de buitenkant een rij korter aan elke kant.
  for (const [x0, buiten] of [
    [bx - 4, bx - 4],
    [bx + 2, bx + 5],
  ] as const)
    for (let x = x0; x < x0 + 4; x++)
      for (let y = by; y < by + 2; y++)
        for (let z = z0; z < z0 + 4; z++) {
          if (x === buiten && (z === z0 || z === z0 + 3)) continue;
          v.p(x, y, z, z === z0 + 3 ? '#F6C2CC' : x === buiten ? s : c);
        }
  v.box(bx, by, z0, bx + 2, by + 3, z0 + 3, '#C25F72');
  // Twee korte slippen naar achter en naar beneden.
  for (const [x, d] of [
    [bx, -1],
    [bx + 1, 1],
  ] as const) {
    v.p(x, by - 1, z0, s);
    v.p(x + d, by - 2, z0 - 1, s);
  }
}

/** Twee kapjes over de oren, op de buitenkant van hoofd en haar. */
function kapjes(k: HatKit, dik: number, y0: number, y1: number, z0: number, z1: number, c: (i: number, y: number, z: number) => Color) {
  const { v } = k;
  for (const kant of [-1, 1] as const) {
    let buiten = kant < 0 ? v.X : -1;
    for (let y = y0; y < y1; y++)
      for (let z = z0; z < z1; z++) {
        const x = buitenste(k, y, z, kant);
        if (x >= 0) buiten = kant < 0 ? Math.min(buiten, x) : Math.max(buiten, x);
      }
    for (let i = 1; i <= dik; i++)
      for (let y = y0; y < y1; y++)
        for (let z = z0; z < z1; z++) {
          const ry = y === y0 || y === y1 - 1;
          const rz = z === z0 || z === z1 - 1;
          if (ry && rz) continue;
          if (i === dik && (ry || rz)) continue;
          v.p(buiten + kant * i, y, z, c(i, y - y0, z - z0));
        }
  }
}

/** Oorwarmers: pluizige kapjes en een dunne stalen beugel over de kruin. */
function oorwarmers(k: HatKit) {
  const { H } = k;
  kapjes(k, 3, H.cy - 2, H.cy + 3, H.hz0 + 3, H.hz0 + 10, (_i, y, z) => ((y + z + _i) % 2 === 0 ? '#F0E6CC' : '#E2D6B8'));
  boog(k, H.cy, H.hz0 + 9, '#AEB7C6');
}

/** Oortjes op een smalle band: per rij (van onder naar boven) de kolommen, en welke roze zijn. */
function oortjes(k: HatKit, c: string, binnen: string, vorm: number[][], roze: (d: number, r: number) => boolean) {
  const { H, v } = k;
  const y = H.hf - 5;
  boog(k, y, H.ez + 3, c);
  for (const kant of [-1, 1] as const) {
    const X = (d: number) => (kant < 0 ? H.hx0 + 1 + d : spiegel(k, H.hx0 + 1 + d));
    let z0 = 0;
    for (const rij of vorm) for (const d of rij) z0 = Math.max(z0, hoogste(k, X(d), y), hoogste(k, X(d), y - 1));
    z0 += 1;
    // Tot op het haar: geen kier onder het oor.
    for (const d of vorm[0])
      for (const yy of [y, y - 1]) for (let z = hoogste(k, X(d), yy) + 1; z < z0; z++) v.p(X(d), yy, z, c);
    vorm.forEach((rij, r) => {
      for (const d of rij) {
        v.p(X(d), y, z0 + r, roze(d, r) ? binnen : c);
        v.p(X(d), y - 1, z0 + r, c);
      }
    });
  }
}

/** Kattenoren: zwart, een driehoek met de punt naar buiten en roze binnenin. */
function kattenoren(k: HatKit) {
  oortjes(k, ZWART, '#E79AA8', [[0, 1, 2, 3, 4], [0, 1, 2, 3], [0, 1, 2], [0, 1], [0]], (d, r) => d >= 1 && d <= 3 - r && r < 3);
}

/** Konijnenoren: wit en lang met een roze midden; het ene oor knakt naar buiten. */
function konijnenoren(k: HatKit) {
  const { H, v } = k;
  const y = H.hf - 5;
  const breed = [0, 1, 2, 3];
  boog(k, y, H.ez + 3, WIT2);
  for (const kant of [-1, 1] as const) {
    const X = (d: number) => (kant < 0 ? H.hx0 + 1 + d : spiegel(k, H.hx0 + 1 + d));
    let z0 = 0;
    for (const d of breed) z0 = Math.max(z0, hoogste(k, X(d), y), hoogste(k, X(d), y - 1));
    z0 += 1;
    for (const d of breed)
      for (const yy of [y, y - 1]) for (let z = hoogste(k, X(d), yy) + 1; z < z0; z++) v.p(X(d), yy, z, WIT);
    const recht = kant < 0 ? 6 : 11;
    for (let r = 0; r < recht; r++)
      for (const d of breed) {
        const buiten = d === 0 || d === 3;
        if (r === recht - 1 && kant > 0 && buiten) continue;
        v.p(X(d), y, z0 + r, !buiten && r > 0 && r < recht - 1 ? '#F2B8C6' : WIT);
        v.p(X(d), y - 1, z0 + r, WIT);
      }
    if (kant < 0) {
      // Het geknakte oor: naar buiten en een beetje naar beneden.
      for (let t = 0; t < 6; t++) {
        const x = X(-1 - t);
        const z = z0 + recht - 1 - Math.floor(t / 2);
        for (const dz of [0, 1, 2, 3]) {
          if (t === 5 && (dz === 0 || dz === 3)) continue;
          v.p(x, y, z + dz, (dz === 1 || dz === 2) && t < 5 ? '#F2B8C6' : WIT);
          v.p(x, y - 1, z + dz, WIT);
        }
      }
    }
  }
}

/** Een fietshelm: een schaal met een staart naar achter, sleuven, een blauwe streep en een kinriem. */
function fietshelm(k: HatKit) {
  const { H, F, rand, v, ym } = k;
  const { cx, hz0, hz1, ez } = H;
  const blauw = '#2F6DA8';
  const onder = helling(k, rand, ez + 2);
  kap(k, rand, hz1 + 5, (x, y, z) => {
    if (z === onder(x, y)) return WIT2;
    if (z === hz1 && Math.abs(x + 0.5 - cx) > F.rx - 0.6) return blauw;
    return WIT;
  }, { onder, grow: 1, growY: 1.2, rond: 2.2, schuif: (z) => [0, -Math.max(0, z - rand) * 0.12] });
  // Sleuven over de kruin, van voor naar achter.
  for (const x of [cx - 4, cx - 1, cx, cx + 3])
    for (let y = Math.round(ym) - 4; y <= Math.round(ym) + 3; y++) {
      const z = hoogste(k, x, y);
      if (z > hz1 + 1) v.p(x, y, z, x === cx - 1 || x === cx ? blauw : ZWART);
    }
  // De staart achteraan, naar beneden aflopend.
  const yb = achterste(k, cx, ez + 4);
  for (let x = cx - 3; x < cx + 3; x++) for (let z = ez + 2; z <= hz1 - 1; z++) v.p(x, yb - 1, z, z === ez + 2 ? WIT2 : WIT);
  // Een klepje van één diep.
  for (let x = cx - 5; x < cx + 5; x++) v.p(x, F.front, rand + 1, WIT2);
  // De kinriem: langs de wang voor het oor naar beneden, en onder de kin door.
  const yr = H.hf - 2;
  for (const x of [H.hx0 - 1, H.hx1]) for (let z = onder(x, yr) - 1; z >= hz0; z--) v.p(x, yr, z, ZWART);
  for (let x = H.hx0 - 1; x <= H.hx1; x++) v.p(x, yr, hz0 - 1, ZWART);
}

/** Een haarnetje: een pofferig kapje in lichtblauw met een fijn net en een elastiek. */
function haarnet(k: HatKit) {
  const { H, rand } = k;
  const onder = helling(k, rand, H.ez);
  kap(k, rand, H.hz1 + 4, (x, y, z) => {
    if (z === onder(x, y)) return (x + y) % 2 ? '#7FB7DA' : '#9CC9E8';
    return (x + y + z) % 2 ? '#B7DAF0' : '#9CC9E8';
  }, { onder, grow: 1.1, rond: 2.2 });
}

/** Een feesthoedje: een kegel met stippen, een pompon, en een elastiek onder de kin. */
function feesthoed(k: HatKit) {
  const { H, v } = k;
  const { cx, cy } = H;
  const roze = '#E79AA8';
  const blauw = '#4F7FD0';
  const my = cy - 1;
  const z0 = hoogsteIn(k, cx - 4, my - 4, cx + 4, my + 4) + 1;
  const hoog = 12;
  for (let r = 0; r < hoog; r++) {
    const straal = 4.2 - (3.7 * r) / (hoog - 1);
    const sx = Math.floor(r / 4);
    for (let x = cx - 6; x <= cx + 6; x++)
      for (let y = my - 6; y <= my + 6; y++) {
        if (Math.hypot(x + 0.5 - cx - sx, y + 0.5 - my) > straal) continue;
        const stip = (x + 2 * y + 2 * r) % 5 === 0;
        v.p(x, y, z0 + r, r === 0 ? blauw : stip ? (r % 2 ? GEEL : blauw) : roze);
      }
  }
  const tx = cx - 1 + Math.floor((hoog - 1) / 4);
  v.box(tx, my - 1, z0 + hoog, tx + 2, my + 1, z0 + hoog + 2, GEEL);
  v.p(tx, my, z0 + hoog + 1, '#F5E08A');
  // Het elastiek: langs de wang voor het oor, en onder de kin door.
  const y = H.hf - 2;
  for (const x of [H.hx0 - 1, H.hx1]) for (let z = H.hz1 - 2; z >= H.hz0; z--) v.p(x, y, z, '#E6E8EE');
  for (let x = H.hx0 - 1; x <= H.hx1; x++) v.p(x, y, H.hz0 - 1, '#E6E8EE');
}

const AMBER = '#E89A12';
const VONK = '#DD6A1B';

/**
 * De vuurwerkhoed (31 december 2026), voor wie om middernacht zat te blokken: de nacht als puntmuts,
 * met gouden sterren en een gouden rand, en uit de top een knal van het vuurwerk boven de stad.
 */
function vuurwerkhoed(k: HatKit) {
  const { H, rand: r0, v, F, ym } = k;
  const { cx } = H;
  // Een gouden rand zoals bont, rond hoofd en haar.
  kap(k, r0, r0 + 3, (x, y, z) => ((x + 2 * y + z) % 4 ? GEEL : GOUD), { grow: 0.6, rond: 99 });
  const hoog = 9;
  for (let r = 0; r < hoog; r++) {
    const t = r / hoog;
    const rx = (F.rx - 0.4) * (1 - t) + 0.9;
    const ry = (F.ry - 0.4) * (1 - t) + 0.9;
    for (let x = cx - 10; x <= cx + 10; x++)
      for (let y = 0; y < v.Y; y++) if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - ym) / ry) ** 2 <= 1) v.p(x, y, r0 + 3 + r, (x + y + r) % 5 ? NAVY : NAVY2);
  }
  // Sterren op de voorkant van de kegel: een grote en een paar kleine.
  const z0 = r0 + 4;
  for (const [dx, dz, c] of [
    [-2, 2, GEEL],
    [-3, 2, GEEL],
    [-1, 2, GEEL],
    [-2, 3, GEEL],
    [-2, 1, GEEL],
    [2, 1, WIT],
    [3, 4, GEEL],
    [0, 5, WIT],
  ] as const)
    voorsteVerf(k, cx + dx, z0 + dz, c);
  // De knal: een wit hart en stralen met een losse vonk aan het eind. Hij staat in de twee
  // schuine vlakken, zodat hij van elke kant open is. Buiten het hart geen wit of lichtgeel: dat verdween
  // op de lichtblauwe tegel van je avatar.
  const my = Math.round(ym);
  const mz = r0 + hoog + 8;
  v.box(cx - 1, my - 1, r0 + 3 + hoog, cx + 1, my + 1, mz - 3, GOUD);
  const vonk = (a: number, dz: number, c: string) => {
    v.p(cx + a, my - a, mz + dz, c);
    v.p(cx + a, my + a, mz + dz, c);
  };
  for (const [a, dz, c] of [
    [0, 0, WIT],
    [0, 1, GEEL],
    [0, -1, GEEL],
    [1, 0, GEEL],
    [-1, 0, GEEL],
    [0, 3, AMBER],
    [0, 4, AMBER],
    [0, 6, ROOD],
    [1, 2, AMBER],
    [-1, 2, AMBER],
    [2, 4, AMBER],
    [-2, 4, AMBER],
    [3, 6, VONK],
    [-3, 6, VONK],
    [2, 0, AMBER],
    [-2, 0, AMBER],
    [3, 1, AMBER],
    [-3, 1, AMBER],
    [5, 1, ROOD],
    [-5, 1, ROOD],
    [4, 3, '#2F63D6'],
    [-4, 3, '#2F63D6'],
    [2, -2, AMBER],
    [-2, -2, AMBER],
    [4, -3, VONK],
    [-4, -3, VONK],
  ] as const)
    vonk(a, dz, c);
}

/** Een hoofdlamp: een riem rond hoofd en haar, vooraan een lampje. */
function hoofdlamp(k: HatKit) {
  const { H, v } = k;
  const { cx, hz1 } = H;
  const z0 = hz1 - 3;
  wikkel(k, z0, z0 + 2, (x, y, z) => ((x + y + z) % 5 ? '#2E323D' : '#3A3F4E'));
  let y = 0;
  for (let x = cx - 2; x < cx + 2; x++) for (let z = z0; z < z0 + 2; z++) y = Math.max(y, voorste(k, x, z));
  y += 1;
  v.box(cx - 3, y, z0 - 1, cx + 3, y + 1, z0 + 3, '#46506A');
  v.box(cx - 3, y + 1, z0 - 1, cx + 3, y + 2, z0 + 3, (x, _y, z) => (Math.abs(x + 0.5 - cx) < 2 && z >= z0 && z < z0 + 2 ? '#FFE08A' : '#3A4258'));
  v.p(cx - 1, y + 1, z0 + 1, '#FFFFFF');
  v.p(cx - 2, y + 1, z0 + 2, '#5A6378');
}

/** Hoever (x, y) buiten de pasvorm ligt, in blokjes, met `g` erbij; negatief erbinnen. */
function buiten(k: HatKit, x: number, y: number, g = 0): number {
  const dx = x + 0.5 - k.H.cx;
  const dy = y + 0.5 - k.ym;
  const r = Math.hypot(dx, dy);
  if (r === 0) return -(k.F.rx + g);
  const e = Math.hypot(dx / (k.F.rx + g), dy / (k.F.ry + g));
  return r - r / e;
}

/** Een rand rond de kruin: elk blokje tot `breed(x, y)` buiten de pasvorm, op hoogte `z(x, y, d)`. */
function rondRand(k: HatKit, g: number, breed: (x: number, y: number) => number, z: (x: number, y: number, d: number) => number, c: (d: number, x: number, y: number) => Color) {
  const { x0, x1 } = vak(k);
  for (let x = x0; x < x1; x++)
    for (let y = 0; y < k.v.Y; y++) {
      const d = buiten(k, x, y, g);
      if (d <= 0 || d > breed(x, y)) continue;
      k.v.p(x, y, z(x, y, d), c(d, x, y));
    }
}

/** Een zuidwester: een gele regenhoed met een rand die achteraan breed afhangt, en lintjes onder de kin. */
function zuidwester(k: HatKit) {
  const { H, rand: r0, v } = k;
  const c = '#F2C230';
  const s = '#D9A91A';
  const { cx, hz0, hz1, ez } = H;
  const onder = helling(k, r0, ez + 2);
  // Het haar achteraan onder de rand: anders piept het door de rand die daar afhangt.
  wis(k, H.hx0 - 9, 0, ez + 2, H.hx1 + 9, H.cy - 1, k.v.Z);
  kap(k, r0, hz1 + 3, (x) => (x === cx - 1 ? s : c), { onder, grow: 0.3, rond: 2.5 });
  // Achteraan onder de rand wat ruimer, zodat lang haar er niet door piept.
  kap(k, r0, r0 + 1, c, { onder, grow: 1.3, rond: 99 });
  const zrand = (x: number, y: number, d: number) => onder(x, y) - Math.round(d * diepte(k, y) * 0.6);
  rondRand(k, 0.3, (_x, y) => 1.2 + 3 * diepte(k, y), zrand, (d) => (d < 1.4 ? c : s));
  // Waar de rand afhangt, geen kier tussen twee rijen.
  rondRand(k, 0.3, (_x, y) => 1.2 + 3 * diepte(k, y), (x, y, d) => zrand(x, y, d) + 1, (d) => (d < 1.4 ? c : s));
  // Lintjes langs de wang en een strikje onder de kin.
  const y = H.hf - 3;
  for (const x of [H.hx0 - 1, H.hx1]) for (let z = H.ez; z >= hz0; z--) v.p(x, y, z, '#B8901A');
  for (let x = H.hx0 - 1; x <= H.hx1; x++) v.p(x, y, hz0 - 1, '#B8901A');
  v.p(cx - 2, y + 1, hz0 - 1, s);
  v.p(cx + 1, y + 1, hz0 - 1, s);
  v.p(cx - 1, y + 1, hz0 - 2, s);
  v.p(cx, y + 1, hz0 - 2, s);
}

/** Een koksmuts: een gladde band en een hoge, geplooide koker met een pofferige top. */
function koksmuts(k: HatKit) {
  const { H, rand: r0, ym, F } = k;
  const { cx, hz1 } = H;
  kap(k, r0, r0 + 3, '#E9ECF2', { grow: 0.2, rond: 99 });
  const plooi: Paint = (x, y) => (Math.floor(((Math.atan2(y + 0.5 - ym, x + 0.5 - cx) + Math.PI) / (2 * Math.PI)) * 18) % 2 ? WIT2 : WIT);
  kap(k, r0 + 3, hz1 + 6, plooi, { grow: 0.6, rond: 99 });
  bol(k, cx, ym, hz1 + 7.5, F.rx + 1.8, F.ry + 1.6, 3.4, (x, y, z) => ((x + y + z) % 6 === 0 ? '#E9ECF2' : WIT));
}

/** Een cowboyhoed: een hoge kruin met een deuk, een band met een gesp en een brede rand die opzij omhoog krult. */
function cowboyhoed(k: HatKit) {
  const { H, rand: r0, F, v, ym } = k;
  const c = '#B07A4A';
  const s = '#9A6A3E';
  const { cx, hz1 } = H;
  const top = hz1 + 6;
  kap(k, r0, top, (_x, _y, z) => (z === r0 + 1 || z === r0 + 2 ? '#5A3B26' : c), { grow: -0.8, growY: -0.9, rond: 6 });
  // De deuk over het midden, en vooraan geknepen.
  for (let x = cx - 9; x < cx + 9; x++)
    for (let y = 0; y < v.Y; y++) {
      const z = hoogste(k, x, y);
      if (z < hz1 + 2) continue;
      const deuk = x === cx - 1 || x === cx;
      const knijp = y > ym + F.ry - 3.5 && Math.abs(x + 0.5 - cx) > 2.5;
      if (deuk || knijp) {
        v.p(x, y, z, null);
        v.p(x, y, z - 1, s);
      }
    }
  k.voor(cx - 4, r0 + 1, GOUD);
  k.voor(cx - 4, r0 + 2, GOUD);
  // De rand: breed, opzij krult hij omhoog.
  rondRand(k, -0.8, () => 4.5, (x, _y, d) => r0 + (Math.abs(x + 0.5 - cx) > F.rx - 2 ? Math.round(d * 0.9) : 0), (d) => (d > 3.5 ? s : c));
}

/** Een bolhoed: een ronde kruin, een smalle rand die opzij krult, en een glans. */
function bolhoed(k: HatKit) {
  const { H, rand: r0, F, ym } = k;
  const c = '#262A33';
  const { cx, hz1 } = H;
  kap(k, r0, hz1 + 7, (x, y, z) => {
    if (z === r0 + 1) return '#3C4254';
    return x < cx - 3 && y > ym + 1 && z > r0 + 2 && z < hz1 + 4 ? '#3A3F4E' : c;
  }, { grow: -0.3, rond: 2.2, zs: r0 + 2 });
  rondRand(k, -0.3, () => 2, (x, _y, d) => r0 + (Math.abs(x + 0.5 - cx) > F.rx - 0.5 && d > 0.9 ? 1 : 0), () => '#2E323D');
}

/** Een bloem van vijf blokjes (een plusje) op een vlak: `bij` zet een blokje op (u, w) rond het hart. */
function bloem(bij: (u: number, w: number, c: string) => void, blad: string, hart: string) {
  bij(0, 0, hart);
  for (const [u, w] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ])
    bij(u, w, blad);
}

/** Een bloemenkrans: groen rond hoofd en haar, met vijf bloemetjes. */
function bloemenkrans(k: HatKit) {
  const { H, v } = k;
  const { cx, cy, hz1 } = H;
  const z0 = hz1 - 2;
  wikkel(k, z0, z0 + 2, (x, y, z) => ((x + y + z) % 3 === 0 ? '#3E7A3D' : '#4E8F4A'));
  const z = z0 + 1;
  // Vooraan twee, op de krans.
  for (const [bx, blad, hart] of [
    [cx - 4, '#E79AA8', GOUD],
    [cx + 3, GEEL, ROOD],
  ] as const) {
    const y = voorste(k, bx, z) + 1;
    bloem((u, w, c) => v.p(bx + u, y, z + w, c), blad, hart);
  }
  // Opzij en achteraan.
  for (const [kant, blad] of [
    [-1, WIT],
    [1, '#9B7FD9'],
  ] as const) {
    const x = buitenste(k, cy, z, kant) + kant;
    bloem((u, w, c) => v.p(x, cy + u, z + w, c), blad, kant < 0 ? ROOD : GOUD);
  }
  const ya = achterste(k, cx, z) - 1;
  bloem((u, w, c) => v.p(cx + u, ya, z + w, c), '#E79AA8', GOUD);
}

/** Een kikkermuts: een groene muts met twee bolle ogen bovenop en een brede glimlach. */
function kikkermuts(k: HatKit) {
  const { H, rand: r0, v, F } = k;
  const c = '#4FA65A';
  const { cx, hz1, ez } = H;
  kap(k, r0, hz1 + 3, (x, y, z) => ((x + y + z) % 7 === 0 ? '#47995A' : c), { onder: helling(k, r0, ez + 1), grow: 0.3, rond: 2.4 });
  for (const ex of [cx - 4, cx + 3]) {
    const ey = F.front - 4;
    const ez2 = hoogste(k, ex, ey) + 1;
    bol(k, ex + 0.5, ey + 0.5, ez2 + 1, 2.4, 2.2, 2.4, c);
    v.box(ex - 1, ey + 2, ez2, ex + 2, ey + 3, ez2 + 3, WIT);
    v.box(ex - (ex < cx ? 0 : 1), ey + 3, ez2 + 1, ex + (ex < cx ? 2 : 1), ey + 4, ez2 + 2, ZWART);
  }
  // De mond: een brede lijn over de voorkant, de hoeken een rij hoger, met een roze wangetje.
  const mz = r0 + 1;
  for (let x = cx - 5; x < cx + 5; x++) k.voor(x, Math.abs(x + 0.5 - cx) > 4 ? mz + 1 : mz, '#2E7A3E');
  k.voor(cx - 6, mz, '#F2A7B5');
  k.voor(cx + 5, mz, '#F2A7B5');
}

/** Een rendiergewei op een bruine haarband, met een takje hulst. */
function gewei(k: HatKit) {
  const { H, v } = k;
  const c = '#B48A56';
  const s = '#9C7446';
  const y = H.hf - 5;
  boog(k, y, H.ez + 3, '#8B5A3A');
  for (const kant of [-1, 1] as const) {
    const bx = kant < 0 ? H.hx0 + 3 : spiegel(k, H.hx0 + 3);
    const z0 = Math.max(hoogste(k, bx, y), hoogste(k, bx, y - 1)) + 1;
    const X = (d: number) => bx + kant * d;
    const p = (x: number, yy: number, z: number, kl: string) => {
      v.p(x, yy, z, kl);
      v.p(x, yy - 1, z, kl);
    };
    // De stam, naar buiten hellend, met takken naar voren en naar achter.
    for (const [d, dz] of [
      [0, 0],
      [0, 1],
      [0, 2],
      [1, 3],
      [1, 4],
      [2, 5],
      [2, 6],
      [3, 7],
      [3, 8],
      [4, 9],
    ])
      p(X(d), y, z0 + dz, dz % 3 === 1 ? s : c);
    // Een tak naar voren, een naar binnen en een naar achter, en bovenaan een vork.
    p(X(1), y + 1, z0 + 4, c);
    p(X(1), y + 2, z0 + 5, c);
    p(X(1), y + 3, z0 + 6, s);
    p(X(0), y, z0 + 5, c);
    p(X(-1), y, z0 + 6, c);
    v.p(X(2), y - 2, z0 + 6, s);
    v.p(X(2), y - 3, z0 + 7, c);
    v.p(X(2), y - 4, z0 + 8, c);
    p(X(3), y + 1, z0 + 9, c);
    p(X(3), y + 2, z0 + 10, c);
    p(X(5), y, z0 + 10, c);
    if (kant < 0) {
      v.p(X(-1), y + 1, z0, '#2F9E6B');
      v.p(X(1), y + 1, z0, '#2F9E6B');
      v.p(X(1), y + 1, z0 + 1, '#2F9E6B');
      v.p(X(0), y + 1, z0, ROOD);
      v.p(X(0), y + 1, z0 + 1, ROOD);
    }
  }
}

/** Een propellerpet: vier vlakken in vier kleuren, een korte klep, en bovenop een propeller. */
function propellerpet(k: HatKit) {
  const { H, rand: r0, F, v, ym } = k;
  const { cx, cy, hz1 } = H;
  const kleuren = [ROOD, GEEL, '#4F7FD0', '#2F9E6B'];
  kap(k, r0, hz1 + 4, (x, y) => kleuren[(x < cx ? 0 : 1) + (y < ym ? 2 : 0)], { rond: 2.6 });
  for (let x = Math.floor(cx - F.rx); x < cx + F.rx; x++)
    for (let t = 0; t <= 4; t++) {
      if (Math.abs(x + 0.5 - cx) > F.rx - 1.5 - Math.max(0, t - 2) * 1.2) continue;
      v.p(x, F.front - 1 + t, r0, t === 0 ? ROOD : '#B93026');
    }
  const kz = hoogste(k, cx, cy) + 1;
  v.box(cx - 1, cy - 1, kz, cx + 1, cy + 1, kz + 1, '#AEB7C6');
  v.p(cx, cy, kz + 1, '#AEB7C6');
  v.p(cx, cy, kz + 2, '#919BAE');
  for (let t = 1; t <= 5; t++) {
    const dx = Math.round(t * 0.87);
    const dy = Math.round(t * 0.5);
    const kl = t === 5 ? WIT : t % 2 ? ROOD : '#4F7FD0';
    v.p(cx + dx, cy + dy, kz + 3, kl);
    v.p(cx - dx, cy - dy, kz + 3, kl);
  }
  v.p(cx, cy, kz + 3, '#919BAE');
}

/** Een badeend die bovenop het hoofd zit, met de snavel naar voren. */
function badeend(k: HatKit) {
  const { H, v } = k;
  const { cx, cy } = H;
  const my = cy - 1;
  const z0 = hoogsteIn(k, cx - 4, my - 4, cx + 4, my + 4) + 1;
  bol(k, cx, my, z0 + 1.5, 3.4, 4.3, 2.2, (x, _y, z) => (Math.abs(x + 0.5 - cx) > 2.4 && z === z0 + 2 ? GOUD : GEEL));
  bol(k, cx, my + 2.5, z0 + 5, 2.3, 2.3, 2.3, GEEL);
  v.box(cx - 1, my + 5, z0 + 3, cx + 1, my + 6, z0 + 5, '#F08A2C');
  v.box(cx - 1, my + 6, z0 + 3, cx + 1, my + 7, z0 + 4, '#E07820');
  v.p(cx - 2, my + 4, z0 + 5, ZWART);
  v.p(cx + 1, my + 4, z0 + 5, ZWART);
  v.p(cx - 1, my - 4, z0 + 3, GEEL);
  v.p(cx, my - 4, z0 + 3, GEEL);
  v.p(cx - 1, my - 5, z0 + 4, GOUD);
  v.p(cx, my - 5, z0 + 4, GOUD);
}

/** Een werfkegel, recht op het hoofd gezet: een vierkante voet en een hoge kegel met twee witte banden. */
function werfkegel(k: HatKit) {
  const { H, v } = k;
  const { cx, cy } = H;
  const c = '#F08A2C';
  const s = '#C96A17';
  const voet = hoogsteIn(k, cx - 5, cy - 5, cx + 5, cy + 5) + 1;
  for (let x = cx - 5; x < cx + 5; x++)
    for (let y = cy - 5; y < cy + 5; y++) {
      const hoek = (x === cx - 5 || x === cx + 4) && (y === cy - 5 || y === cy + 4);
      if (!hoek) v.p(x, y, voet, s);
    }
  const hoog = 12;
  for (let r = 0; r < hoog; r++) {
    const straal = 4.3 - (3.3 * r) / (hoog - 1);
    const band = r === 4 || r === 5 || r === 8;
    for (let x = cx - 5; x < cx + 5; x++)
      for (let y = cy - 5; y < cy + 5; y++)
        if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= straal) v.p(x, y, voet + 1 + r, band ? WIT : (x + y + r) % 7 ? c : '#E27F25');
  }
}

/** Een hoge hoed: een rechte koker met een rode band, een glans en een rand die opzij krult. */
function hogehoed(k: HatKit) {
  const { H, rand: r0, F, ym } = k;
  const c = '#262A33';
  const { cx, hz1 } = H;
  kap(k, r0, hz1 + 9, (x, y, z) => {
    if (z === r0 + 1 || z === r0 + 2) return ROOD;
    return x < cx - 3 && y > ym + 1 && z < hz1 + 8 ? '#3A3F4E' : c;
  }, { grow: -0.3, rond: 99 });
  rondRand(k, -0.3, () => 2.4, (x, _y, d) => r0 + (Math.abs(x + 0.5 - cx) > F.rx - 1.5 && d > 1.2 ? 1 : 0), () => c);
}

/** Een vliegeniersmuts: leer met oorkleppen en fleece, en de vliegbril omhoog op het voorhoofd. */
function vliegenier(k: HatKit) {
  const { H, rand: r0, v } = k;
  const leer = '#A8683A';
  const fleece = '#F0E6CC';
  const messing = '#C9A43A';
  const riem = '#4A3020';
  const { cx, cy, hz0, ez } = H;
  const onder = helling(k, r0, ez - 1);
  kap(k, r0, H.hz1 + 4, (x, y, z) => {
    if (z === onder(x, y) && y > cy + 2) return fleece;
    if (z === r0 + 3) return riem;
    return (x + y + z) % 6 === 0 ? '#975C33' : leer;
  }, { onder, grow: 0.3, rond: 2.4 });
  // Oorkleppen over de oren tot aan de kaak, met fleece langs de voorkant en de onderkant.
  kapjes(k, 2, cy - 3, cy + 3, hz0 + 2, r0 + 1, (_i, y, z) => (y === 5 || z === 0 ? fleece : leer));
  for (const kant of [-1, 1] as const) {
    const x = buitenste(k, cy, hz0 + 3, kant);
    for (let z = hz0 - 2; z < hz0 + 2; z++) v.p(x, cy, z, '#6B4A35');
  }
  // De vliegbril op het voorhoofd: twee ronde glazen met een koperen rand.
  const glas = ['.mm.', 'mggm', 'mggm', '.mm.'];
  const zg = r0 + 2;
  for (const x0 of [cx - 6, cx + 2])
    glas.forEach((rij, i) => {
      for (let d = 0; d < 4; d++) {
        const ch = rij[d];
        if (ch === '.') continue;
        const x = x0 + d;
        const z = zg + 3 - i;
        const y = voorste(k, x, z) + 1;
        v.p(x, y, z, ch === 'm' ? messing : x === x0 + 1 && i === 1 ? WIT : '#7FB7DA');
      }
    });
  for (let x = cx - 2; x < cx + 2; x++) v.p(x, voorste(k, x, zg + 2) + 1, zg + 2, messing);
}

/** Een vikinghelm: staal met een bronzen band, een neusstuk tussen de ogen en twee hoorns. */
function vikinghelm(k: HatKit) {
  const { H, rand: r0, v, F } = k;
  const staal = '#AEB7C6';
  const { cx, cy, hz1, ez } = H;
  kap(k, r0, hz1 + 5, (x, y, z) => {
    if (z === r0) return (x + y) % 2 ? '#8A5A2B' : '#C77B3B';
    return (x - y + 40) % 4 === 0 ? '#919BAE' : staal;
  }, { grow: 0.3, rond: 2.2 });
  // Het neusstuk, van de band tot tussen de ogen.
  for (let z = ez + 1; z < r0; z++) for (const x of [cx - 1, cx]) v.p(x, F.front, z, z === r0 - 1 ? '#C77B3B' : staal);
  // De hoorns: naar buiten, dan omhoog, de punten naar voren.
  for (const kant of [-1, 1] as const) {
    const x0 = buitenste(k, cy, r0 + 2, kant);
    const X = (d: number) => x0 + kant * d;
    const hoorn: [number, number, string][] = [
      [1, r0 + 1, '#F0E6CC'],
      [2, r0 + 1, '#F0E6CC'],
      [3, r0 + 2, '#F0E6CC'],
      [4, r0 + 3, '#F0E6CC'],
      [4, r0 + 4, '#F0E6CC'],
      [4, r0 + 5, '#E6DABC'],
      [4, r0 + 6, '#DCCFAE'],
    ];
    for (const [d, z, c] of hoorn) {
      v.p(X(d), cy, z, c);
      v.p(X(d), cy - 1, z, c);
      if (d < 3) v.p(X(d), cy, z + 1, c);
    }
    v.p(X(4), cy + 1, r0 + 7, '#DCCFAE');
    v.p(X(3), cy + 2, r0 + 8, '#DCCFAE');
  }
}

/** Een tovenaarshoed: een slappe rand, een hoge kegel die bovenaan omknikt, sterren en een maantje. */
function tovenaarshoed(k: HatKit) {
  const { H, rand: r0, v, F, ym } = k;
  const c = '#2D2A6B';
  const s = '#252259';
  const { cx } = H;
  kap(k, r0, r0 + 3, (_x, _y, z) => (z === r0 + 1 ? GOUD : c), { grow: 0, rond: 99 });
  rondRand(k, 0, () => 3.6, (x, _y, d) => r0 - (Math.abs(x + 0.5 - cx) > F.rx - 1 && d > 2.4 ? 1 : 0), (d) => (d > 2.4 ? s : c));
  const hoog = 13;
  for (let r = 0; r < hoog; r++) {
    const t = r / hoog;
    const rx = (F.rx - 0.2) * (1 - t) + 0.5;
    const ry = (F.ry - 0.2) * (1 - t) + 0.5;
    const terug = Math.max(0, r - (hoog - 5)) * 1.1;
    const z = r0 + 3 + r;
    for (let x = cx - 10; x <= cx + 10; x++)
      for (let y = 0; y < v.Y; y++)
        if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - ym + terug) / ry) ** 2 <= 1) v.p(x, y, z, (x + y + z) % 9 === 0 ? s : c);
  }
  // Sterren en een maantje, op de voorkant van de kegel.
  const p = (x: number, z: number, kl: string) => voorsteVerf(k, x, z, kl);
  const z0 = r0 + 4;
  for (const [dx, dz] of [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ])
    p(cx + 2 + dx, z0 + 1 + dz, GEEL);
  p(cx - 2, z0 + 5, GEEL);
  p(cx + 1, z0 + 7, GEEL);
  for (const [dx, dz] of [
    [-3, 0],
    [-3, 1],
    [-3, 2],
    [-2, 3],
    [-2, -1],
  ])
    p(cx + dx, z0 + dz, '#F0E6CC');
}

/** Een idee: een lampje op een veer boven het hoofd. */
function ideelamp(k: HatKit) {
  const { H, v } = k;
  const { cx } = H;
  const by = H.hf - 5;
  boog(k, by, H.ez + 3, ZWART);
  const z0 = Math.max(hoogste(k, cx, by), hoogste(k, cx - 1, by)) + 1;
  for (let r = 0; r < 4; r++) v.p(r % 2 ? cx : cx - 1, by, z0 + r, '#919BAE');
  const vz = z0 + 4;
  v.box(cx - 2, by - 1, vz, cx + 2, by + 3, vz + 2, (_x, _y, z) => (z === vz ? '#6B7488' : '#AEB7C6'));
  const mz = vz + 5;
  bol(k, cx, by + 1, mz, 3.1, 3.1, 3.4, (_x, _y, z) => (z < mz - 2 ? GEEL : '#FFE58A'));
  // De gloeidraad vooraan, en een glinstering.
  const yv = by + 4;
  for (const [x, z] of [
    [cx - 2, mz],
    [cx - 1, mz + 1],
    [cx, mz],
    [cx + 1, mz + 1],
  ])
    v.p(x, yv, z, '#F2994A');
  v.p(cx - 2, yv, mz + 2, '#FFFFFF');
  v.p(cx - 1, yv, mz + 3, '#FFFFFF');
  // Stralen in het vlak van het gezicht: opzij, schuin omhoog en recht omhoog.
  const stralen: [number, number][] = [
    [cx - 6, mz],
    [cx - 7, mz],
    [cx + 5, mz],
    [cx + 6, mz],
    [cx - 5, mz + 4],
    [cx - 6, mz + 5],
    [cx + 4, mz + 4],
    [cx + 5, mz + 5],
    [cx - 1, mz + 5],
    [cx - 1, mz + 6],
    [cx, mz + 5],
    [cx, mz + 6],
  ];
  for (const [x, z] of stralen) v.p(x, by + 1, z, '#FFE58A');
}

/** Een regenboog over het hoofd, in het vlak van de oren, met een wolkje aan elke voet. */
function regenboog(k: HatKit) {
  const { H, v } = k;
  const banden = ['#E5534B', '#F2994A', '#FFD23F', '#4CB86B', '#4F7FD0', '#7A5BC7'];
  const mx = H.cx;
  const mz = H.ez + 2;
  const ys = [H.cy - 1, H.cy];
  // Binnen: net buiten alles wat er in dat vlak staat.
  let binnen = 0;
  for (const y of ys)
    for (let x = 0; x < v.X; x++) for (let z = mz; z < v.Z; z++) if (v.g(x, y, z)) binnen = Math.max(binnen, Math.hypot(x + 0.5 - mx, z + 0.5 - mz));
  binnen = Math.ceil(binnen) + 1;
  const ruimte = Math.min(mx - 0.5, v.X - 0.5 - mx, v.Z - 0.5 - mz);
  const n = Math.max(3, Math.min(banden.length, Math.floor(ruimte - binnen)));
  binnen = Math.min(binnen, ruimte - n);
  for (const y of ys)
    for (let x = 0; x < v.X; x++)
      for (let z = mz; z < v.Z; z++) {
        const d = Math.hypot(x + 0.5 - mx, z + 0.5 - mz);
        const band = Math.floor(d - binnen);
        if (d < binnen || band < 0 || band >= n) continue;
        v.p(x, y, z, banden[n - 1 - band]);
      }
  // Wolkjes aan de voeten.
  for (const kant of [-1, 1]) {
    const voet = mx + kant * (binnen + n / 2);
    bol(k, voet, H.cy - 0.5, mz, 2.6, 2.2, 1.7, (_x, _y, z) => (z < mz ? WIT2 : WIT));
  }
}

/**
 * Een doek om het hoofd met het gezicht vrij: over de kruin, de oren en de wangen, onder de
 * kin door. `open` zegt waar het gezicht door de opening kijkt.
 */
function omslag(k: HatKit, stof: Paint, open: (x: number, y: number, z: number) => boolean, rand: Paint = stof) {
  const { v, H } = k;
  const { hx0, hx1, hz0, hz1 } = H;
  wisHaar(k);
  wis(k, hx0 - 9, 0, hz0 + 1, hx1 + 9, H.hf + 1, v.Z);
  wis(k, hx0 - 9, 0, hz1 - 3, hx1 + 9, v.Y, v.Z);
  for (let x = hx0 - 3; x < hx1 + 3; x++)
    for (let y = H.hy0 - 3; y < H.hy1 + 3; y++)
      for (let z = hz0 - 1; z < hz1 + 3; z++) {
        const d = afstand(k, x, y, z, 4);
        if (d <= 0 || d > 1.3 || open(x, y, z)) continue;
        v.p(x, y, z, kleur(y >= H.hf && z === hz1 - 3 && x > hx0 && x < hx1 - 1 ? rand : stof, x, y, z));
      }
  for (const z of [hz0 - 2, hz0 - 1])
    for (let x = hx0 - 1; x < hx1 + 1; x++)
      for (let y = H.hy0 - 1; y < H.hf + 1; y++) if (afstand(k, x, y, hz0, 2.5) <= (z === hz0 - 1 ? 1.3 : 0.6) && !H.isHoofd(x, y, z)) v.p(x, y, z, kleur(stof, x, y, z));
}

/** De opening voor het gezicht van kin tot voorhoofd, met afgeronde hoeken. */
const gezicht = (k: HatKit, boven: number) => (x: number, y: number, z: number) => {
  const { H } = k;
  if (y < H.hf - 1 || x < H.hx0 + 1 || x >= H.hx1 - 1 || z < H.hz0 + 1 || z > boven) return false;
  return !((x === H.hx0 + 1 || x === H.hx1 - 2) && (z === H.hz0 + 1 || z === boven));
};

/** Een draakkap: een paarse kap als drakenkop, het gezicht in de open muil, met tanden, ogen, hoorns en stekels. */
function draakkap(k: HatKit) {
  const { H, v } = k;
  const c = '#7A5BC7';
  const s = '#6A4DB3';
  const stekel = '#5B3FA6';
  const { hx0, hx1, hz0, hz1, cx, hf } = H;
  const stof: Paint = (x, y, z) => ((x + y + z) % 8 === 0 ? s : c);
  const boven = hz1 - 4;
  omslag(k, stof, gezicht(k, boven));
  // De bovenkaak steekt over het voorhoofd naar voren, met tanden eronder.
  for (let d = 1; d <= 3; d++)
    for (let x = hx0 + d - 1; x < hx1 - d + 1; x++) for (let z = boven + d; z <= hz1 + 1; z++) v.p(x, hf + d, z, z === boven + d ? s : stof);
  for (let x = hx0 + 2; x < hx1 - 2; x += 2) v.p(x, hf + 1, boven, WIT);
  // Neusgaten vooraan op de snuit.
  v.p(cx - 3, hf + 3, hz1 - 1, stekel);
  v.p(cx + 2, hf + 3, hz1 - 1, stekel);
  // Ogen met een spleet, bovenop de snuit.
  for (const x of [hx0 + 1, spiegel(k, hx0 + 2)]) {
    v.p(x, hf + 1, hz1 + 2, GEEL);
    v.p(x + 1, hf + 1, hz1 + 2, GEEL);
    v.p(x, hf + 1, hz1 + 3, GEEL);
    v.p(x + 1, hf + 1, hz1 + 3, ZWART);
    v.p(x, hf + 1, hz1 + 3, x < cx ? GEEL : ZWART);
  }
  // Hoorns naar achter.
  for (const kant of [-1, 1] as const) {
    const X = (d: number) => (kant < 0 ? hx0 + 1 - d : spiegel(k, hx0 + 1 - d));
    lijn(k, [[X(0), hf - 4, hz1 + 2], [X(0), hf - 6, hz1 + 4], [X(1), hf - 9, hz1 + 6]], '#F0E6CC', 2);
    lijn(k, [[X(1), hf - 9, hz1 + 6], [X(1), hf - 11, hz1 + 6]], '#DCCFAE');
  }
  // Stekels van het voorhoofd over de kruin tot in de nek.
  for (let y = hf - 2; y >= H.hy0 - 1; y -= 3) {
    const z = hoogste(k, cx, y);
    v.p(cx - 1, y, z + 1, stekel);
    v.p(cx, y, z + 1, stekel);
    v.p(cx - 1, y, z + 2, stekel);
    v.p(cx, y - 1, z + 1, stekel);
  }
  for (let z = hz1 - 2; z > hz0; z -= 3) {
    const y = achterste(k, cx, z) - 1;
    v.p(cx - 1, y, z, stekel);
    v.p(cx, y, z, stekel);
    v.p(cx, y, z - 1, stekel);
  }
  cape(k, hz0 - 6, hz0 - 2, (x, y, z) => ((x + y + z) % 5 === 0 ? stekel : s), (_x, y) => hz0 - (y < H.cy ? 5 : 4));
}

/** Een duikhelm: een koperen bol met een groot venster vooraan, bouten, zijvensters en een kraag. */
function duikhelm(k: HatKit) {
  const { H, v } = k;
  const koper = '#C9A43A';
  const koper2 = '#B08A2A';
  const bout = '#8A6A1F';
  const { cx, cy, hz0, hz1, ez, hf } = H;
  wisHaar(k);
  wis(k, H.hx0 - 9, 0, hz0 + 1, H.hx1 + 9, hf + 1, v.Z);
  wis(k, H.hx0 - 9, 0, hz1 - 3, H.hx1 + 9, v.Y, v.Z);
  const mz = ez + 1;
  const venster = (x: number, z: number) => Math.hypot(x + 0.5 - cx, z + 0.5 - mz) <= 5.4;
  const rand2 = (x: number, z: number) => Math.hypot(x + 0.5 - cx, z + 0.5 - mz) <= 6.9;
  for (let x = H.hx0 - 5; x < H.hx1 + 5; x++)
    for (let y = H.hy0 - 5; y < H.hy1 + 5; y++)
      for (let z = hz0 - 2; z < hz1 + 6; z++) {
        const d = afstand(k, x, y, z, 5);
        if (d <= 1.1 || d > 2.4) continue;
        const voor = y > cy + 2;
        if (voor && venster(x, z)) continue;
        v.p(x, y, z, voor && rand2(x, z) ? koper2 : (x + y + z) % 7 === 0 ? koper2 : koper);
      }
  // Een rand om het venster die vooraan uitsteekt, met vier bouten.
  for (let x = cx - 8; x < cx + 8; x++)
    for (let z = mz - 8; z < mz + 8; z++) {
      if (venster(x, z) || !rand2(x, z)) continue;
      const y = voorste(k, x, z);
      if (y > cy + 2) v.p(x, y + 1, z, koper2);
    }
  for (const [x, z] of [
    [cx - 7, mz],
    [cx + 6, mz],
    [cx - 1, mz + 6],
    [cx, mz + 6],
    [cx - 1, mz - 7],
    [cx, mz - 7],
  ])
    voorsteVerf(k, x, z, bout);
  // Een glinstering op het glas, linksboven.
  v.p(cx - 3, hf + 2, mz + 4, WIT);
  v.p(cx - 2, hf + 2, mz + 4, WIT);
  v.p(cx - 4, hf + 2, mz + 3, WIT);
  // Zijvensters met donker glas.
  for (const kant of [-1, 1] as const)
    for (let y = cy - 2; y <= cy + 1; y++)
      for (let z = mz; z <= mz + 3; z++) {
        const hoek = (y === cy - 2 || y === cy + 1) && (z === mz || z === mz + 3);
        if (hoek) continue;
        const x = buitenste(k, y, z, kant);
        v.p(x, y, z, y === cy && z === mz + 2 ? '#7FB7DA' : '#2B3B62');
      }
  // Een ventiel achteraan bovenop, en een koperen kraag op de schouders.
  const yv = cy - 4;
  const zv = hoogste(k, cx, yv) + 1;
  v.box(cx - 1, yv - 1, zv, cx + 1, yv + 1, zv + 2, '#C77B3B');
  cape(k, hz0 - 5, hz0 - 2, (x, y, z) => ((x + y) % 4 === 0 && z === hz0 - 3 ? bout : '#C77B3B'), () => hz0 - 5);
}

/** Een ruimtehelm: een glazen bol met een witte rand, een witte achterkant met een navy streep, en een kraag met het VTK-logo. */
function ruimtehelm(k: HatKit) {
  const { H, v } = k;
  const { cx, cy, hz0, ez } = H;
  const mx = cx;
  const my = cy + 0.5;
  const mz = ez + 1.5;
  const R = 9.6;
  const d = (x: number, y: number, z: number) => Math.hypot(x + 0.5 - mx, (y + 0.5 - my) * 1.05, z + 0.5 - mz);
  // Het haar blijft in de bol en is door het glas te zien; wat erbuiten steekt, gaat weg.
  wisHaar(k, false, hz0 - 1);
  for (let x = 0; x < v.X; x++)
    for (let y = 0; y < v.Y; y++) for (let z = hz0 - 1; z < v.Z; z++) if (d(x, y, z) > R - 1.6 && !H.isHoofd(x, y, z)) v.p(x, y, z, null);
  for (let x = 0; x < v.X; x++)
    for (let y = 0; y < v.Y; y++)
      for (let z = hz0 - 1; z < v.Z; z++) {
        const r = d(x, y, z);
        if (r > R || r < R - 1.4) continue;
        if (y < cy - 1) v.p(x, y, z, Math.abs(x + 0.5 - mx) < 1 ? NAVY : z < mz - 3 ? WIT2 : WIT);
      }
  // De witte rand in het vlak van de oren.
  for (let x = 0; x < v.X; x++)
    for (let z = hz0 - 1; z < v.Z; z++) {
      const r = Math.hypot(x + 0.5 - mx, z + 0.5 - mz);
      if (r <= R + 0.4 && r >= R - 1.2) for (const y of [cy - 1, cy]) v.p(x, y, z, z < mz - 5 ? WIT2 : WIT);
    }
  // De rand van het glas vooraan, lichtblauw, en glinsters linksboven.
  const yg = Math.round(my + 5.5);
  const rg = Math.sqrt(R * R - (5.5 * 1.05) ** 2);
  for (let x = 0; x < v.X; x++)
    for (let z = ez - 1; z < v.Z; z++) {
      const r = Math.hypot(x + 0.5 - mx, z + 0.5 - mz);
      if (r <= rg + 0.3 && r >= rg - 0.8) v.p(x, yg, z, '#BFE3F5');
    }
  for (const [dx, dz] of [
    [-6, 4],
    [-5, 5],
    [-4, 6],
    [-3, 7],
  ] as const) {
    const x = Math.floor(mx) + dx;
    const z = Math.floor(mz) + dz;
    const dd = R * R - (x + 0.5 - mx) ** 2 - (z + 0.5 - mz) ** 2;
    if (dd > 0) {
      const y = Math.floor(my + Math.sqrt(dd) / 1.05) - 1;
      v.p(x, y, z, '#FFFFFF');
      v.p(x, y - 1, z, '#FFFFFF');
    }
  }
  // De kraag op de schouders, met het VTK-logo vooraan.
  cape(k, hz0 - 4, hz0 - 1, (_x, _y, z) => (z >= hz0 - 2 ? WIT2 : '#AEB7C6'), () => hz0 - 4);
  const zk = hz0 - 3;
  const y = voorste(k, cx, zk);
  if (y > 0) {
    for (let x = cx - 3; x < cx + 3; x++) for (let z = zk - 1; z <= zk + 1; z++) v.p(x, y, z, NAVY);
    k.logo((x, z, c) => {
      v.p(x, y, z, c);
      return y;
    }, cx, zk - 1, GEEL, true);
  }
}

/** De VTK-kraanhelm: een navy werfhelm met het logo, en bovenop een torenkraan die een baksteen ophijst. */
function kraanhelm(k: HatKit) {
  const { H, rand: r0, F, v } = k;
  const { cx, cy, hz1 } = H;
  const hc: Paint = (x, y, z) => (k.h3(x, y, z) % 7 ? NAVY2 : '#283766');
  k.schijf(r0, F.rx + 1.6, F.ry + 1.8, hc, 0.6);
  k.koepel(r0 + 1, hz1 + 6, 0, hc, 2.2);
  for (let y = 0; y < v.Y; y++)
    for (let z = hz1 + 6; z > r0 + 2; z--)
      if (v.g(cx, y, z)) {
        v.p(cx - 1, y, z + 1, NAVY);
        v.p(cx, y, z + 1, NAVY);
        break;
      }
  k.logo(k.voor, cx, r0 + 2, GEEL, true);
  const z0 = hoogste(k, cx - 1, cy - 1) + 1;
  const mast = 6;
  // De mast: twee op twee, om de rij donkerder, als een vakwerk.
  for (let z = z0; z < z0 + mast; z++) for (let x = cx - 1; x <= cx; x++) for (let y = cy - 1; y <= cy; y++) v.p(x, y, z, (x + y + z) % 2 === 0 ? GEEL : '#D9A91A');
  // De cabine met een raampje, de giek naar de ene kant, de tegengiek met het tegengewicht naar de andere.
  const kz = z0 + mast;
  v.box(cx - 1, cy - 1, kz, cx + 1, cy + 2, kz + 2, GEEL);
  v.p(cx - 1, cy + 1, kz, '#2B3B62');
  v.p(cx, cy + 1, kz, '#2B3B62');
  const gz = kz + 2;
  for (let x = cx - 1; x <= cx + 10; x++) v.p(x, cy, gz, x % 2 === 0 ? GEEL : '#D9A91A');
  for (let x = cx - 5; x < cx - 1; x++) v.p(x, cy, gz, '#D9A91A');
  v.box(cx - 6, cy - 1, gz - 2, cx - 4, cy + 1, gz, '#AEB7C6');
  v.p(cx, cy, gz + 1, GEEL);
  v.p(cx - 1, cy, gz + 2, ROOD);
  // De kabel, de haak en een baksteen.
  const hx = cx + 9;
  for (let z = gz - 1; z >= gz - 5; z--) v.p(hx, cy, z, '#46506A');
  v.p(hx, cy, gz - 6, '#46506A');
  v.box(hx - 1, cy - 1, gz - 8, hx + 2, cy + 1, gz - 6, '#B5533A');
  v.p(hx + 1, cy, gz - 7, '#C9653C');
}

// ── De lijst ───────────────────────────────────────────────────────────────

export const HOEDEN: Record<string, HatDef> = {
  vtkband: { haar: 'alles', teken: vtkband },
  hoofddoek: { haar: 'alles', teken: hoofddoek },
  tulband: { haar: 'alles', teken: tulband },
  keppel: { haar: 'alles', teken: keppel },
  taqiyah: { teken: taqiyah },
  headwrap: { haar: 'alles', teken: headwrap },
  haarband: { haar: 'alles', teken: haarband },
  vissershoedje: { teken: (k) => hoedje(k, { kruin: '#4F78B0', top: '#5A84BC', rand2: '#4F78B0', rand3: '#3E6496' }) },
  baret: { teken: baret },
  koerspet: { teken: koerspet },
  bandana: { teken: bandana },
  strik: { haar: 'alles', teken: strik },
  oorwarmers: { haar: 'alles', teken: oorwarmers },
  kattenoren: { haar: 'alles', teken: kattenoren },
  konijnenoren: { haar: 'alles', teken: konijnenoren },
  fietshelm: { teken: fietshelm },
  haarnet: { teken: haarnet },
  vtkhoedje: {
    teken: (k) => {
      hoedje(k, { kruin: NAVY, top: NAVY2, rand2: GEEL, rand3: GOUD });
      k.logo(k.voor, k.H.cx, k.rand + 2, GEEL, true);
    },
  },
  feesthoed: { haar: 'alles', teken: feesthoed },
  vuurwerkhoed: { ruim: true, teken: vuurwerkhoed },
  hoofdlamp: { haar: 'alles', teken: hoofdlamp },
  zuidwester: { teken: zuidwester },
  koksmuts: { teken: koksmuts },
  cowboyhoed: { teken: cowboyhoed },
  bolhoed: { teken: bolhoed },
  bloemenkrans: { haar: 'alles', teken: bloemenkrans },
  kikkermuts: { teken: kikkermuts },
  gewei: { haar: 'alles', teken: gewei },
  propellerpet: { teken: propellerpet },
  badeend: { haar: 'alles', teken: badeend },
  werfkegel: { haar: 'alles', teken: werfkegel },
  hogehoed: { teken: hogehoed },
  vliegenier: { teken: vliegenier },
  vikinghelm: { teken: vikinghelm },
  tovenaarshoed: { teken: tovenaarshoed },
  ideelamp: { haar: 'alles', teken: ideelamp },
  regenboog: { haar: 'alles', teken: regenboog },
  draakkap: { haar: 'alles', teken: draakkap },
  duikhelm: { haar: 'alles', teken: duikhelm },
  ruimtehelm: { haar: 'alles', teken: ruimtehelm },
  kraanhelm: { teken: kraanhelm },
};

export const NAMEN: Record<string, Naam> = {
  vtkband: { nl: 'VTK-hoofdband', en: 'VTK headband', prijs: 60 },
  hoofddoek: { nl: 'Hoofddoek', en: 'Hijab', prijs: 0 },
  tulband: { nl: 'Tulband', en: 'Turban', prijs: 0 },
  keppel: { nl: 'Keppel', en: 'Kippah', prijs: 0 },
  taqiyah: { nl: 'Taqiyah', en: 'Taqiyah', prijs: 0 },
  headwrap: { nl: 'Headwrap', en: 'Head wrap', prijs: 0 },
  haarband: { nl: 'Haarband', en: 'Alice band', prijs: 40 },
  vissershoedje: { nl: 'Vissershoedje', en: 'Bucket hat', prijs: 40 },
  baret: { nl: 'Baret', en: 'Beret', prijs: 40 },
  koerspet: { nl: 'Koerspetje', en: 'Cycling cap', prijs: 40 },
  bandana: { nl: 'Bandana', en: 'Bandana', prijs: 40 },
  strik: { nl: 'Strik', en: 'Hair bow', prijs: 40 },
  oorwarmers: { nl: 'Oorwarmers', en: 'Earmuffs', prijs: 40 },
  kattenoren: { nl: 'Kattenoren', en: 'Cat ears', prijs: 40 },
  konijnenoren: { nl: 'Konijnenoren', en: 'Bunny ears', prijs: 40 },
  fietshelm: { nl: 'Fietshelm', en: 'Bike helmet', prijs: 40 },
  haarnet: { nl: 'Haarnetje', en: 'Hair net', prijs: 40 },
  vtkhoedje: { nl: 'VTK-vissershoedje', en: 'VTK bucket hat', prijs: 60 },
  feesthoed: { nl: 'Feesthoedje', en: 'Party hat', prijs: 60 },
  hoofdlamp: { nl: 'Hoofdlamp', en: 'Headlamp', prijs: 60 },
  vuurwerkhoed: { nl: 'Vuurwerkhoed', en: 'Firework hat', prijs: 'nieuwjaar' },
  zuidwester: { nl: 'Zuidwester', en: "Sou'wester", prijs: 60 },
  koksmuts: { nl: 'Koksmuts', en: "Chef's hat", prijs: 60 },
  cowboyhoed: { nl: 'Cowboyhoed', en: 'Cowboy hat', prijs: 60 },
  bolhoed: { nl: 'Bolhoed', en: 'Bowler hat', prijs: 60 },
  bloemenkrans: { nl: 'Bloemenkrans', en: 'Flower crown', prijs: 60 },
  kikkermuts: { nl: 'Kikkermuts', en: 'Frog hat', prijs: 60 },
  gewei: { nl: 'Rendiergewei', en: 'Antlers', prijs: 60 },
  propellerpet: { nl: 'Propellerpet', en: 'Propeller cap', prijs: 60 },
  badeend: { nl: 'Badeend', en: 'Rubber duck', prijs: 60 },
  werfkegel: { nl: 'Werfkegel', en: 'Traffic cone', prijs: 120 },
  hogehoed: { nl: 'Hoge hoed', en: 'Top hat', prijs: 120 },
  vliegenier: { nl: 'Vliegeniersmuts', en: 'Aviator cap', prijs: 120 },
  vikinghelm: { nl: 'Vikinghelm', en: 'Viking helmet', prijs: 120 },
  tovenaarshoed: { nl: 'Tovenaarshoed', en: 'Wizard hat', prijs: 120 },
  ideelamp: { nl: 'Ideelamp', en: 'Bright idea', prijs: 120 },
  regenboog: { nl: 'Regenboog', en: 'Rainbow', prijs: 200 },
  draakkap: { nl: 'Draakkap', en: 'Dragon hood', prijs: 200 },
  duikhelm: { nl: 'Duikhelm', en: 'Diving helmet', prijs: 200 },
  ruimtehelm: { nl: 'Ruimtehelm', en: 'Space helmet', prijs: 300 },
  kraanhelm: { nl: 'VTK-kraanhelm', en: 'VTK crane helmet', prijs: 300 },
};
