import type { BodyKit, Color, Shoe } from '../voxel';
import type { Naam } from './namen';

/**
 * Meer schoenen (20 december 2026), zoals `SHOES` in `voxel.ts`, met eventueel `teken` voor
 * wat er meer is dan een schoen in drie kleuren. Een naam moet ook in `NAMEN` en in het
 * contract (`STUDY_LOOK_ITEMS.shoes`) staan.
 *
 * Overgenomen uit een eerdere versie van de figuur op een kleiner raster, en hier opnieuw
 * getekend. `teken` wist eerst de gewone schoen (`wis`) en tekent dan de eigen vorm
 * (`voet`), zodat een hak, een ijzer of wieltjes onder de voet kunnen: niets komt onder de
 * grond, dus wat onder de zool hoort, staat in de onderste rijen en de schoen erboven.
 *
 * Een voet (`Voet`): de kolommen van het been (`x0` tot `x1`, `uit` de buitenste), de hiel
 * een rij achter het been (`hiel`), het been van `y0` tot `y1`, en de neus twee rijen
 * ervoor (`neus` is de voorste). De figuur kijkt naar +y.
 */

// ── De voet ────────────────────────────────────────────────────────────────

type Voet = {
  x0: number;
  x1: number;
  /** Hoe breed het been is. */
  w: number;
  /** De buitenste en binnenste kolom, en naar buiten: -1 bij lage x. */
  uit: number;
  in: number;
  dir: -1 | 1;
  /** De middelste kolom; bij een even breedte de binnenste van de twee. */
  mid: number;
  /** De rij achter het been, het been van `y0` tot `y1`, en de voorste rij van de neus. */
  hiel: number;
  y0: number;
  y1: number;
  neus: number;
  /** De middelste rij van het been, geteld van de hiel (zoals `Plek.a`). */
  ma: number;
  zb: number;
  /** Hoger dan dit tekent niets (een rij onder een rok of het kruis). */
  dak: number;
  /** Hoeveel rijen een laars tot onder de knie hoog is. */
  kuit: number;
  /**
   * Een wijde broek (of iets anders) valt over de schoen: dan blijft de ring rond het been
   * (een kolom naar buiten, een rij ervoor en twee erachter) vanaf de derde rij van de broek.
   */
  wijd: boolean;
  /** De kleur van het been net boven een gewone schoen: de broek of de huid. */
  been: (x: number, y: number) => Color;
};

/** Waar een blokje ligt op de voet. */
type Plek = {
  /** De rij boven de grond: 0 is de zool. */
  r: number;
  /** Hoeveel rijen van de hiel (0 is de hiel, negatief erachter). */
  a: number;
  /** Hoeveel rijen van de neus (0 is de voorste rij, negatief ervoor). */
  v: number;
  /** De kolom van buiten naar binnen: 0 is de buitenkant, negatief erbuiten. */
  o: number;
  /** Voor het been (de neus en wat ervoor ligt). */
  voor: boolean;
  /** In het been zelf. */
  been: boolean;
  uit: boolean;
  in: boolean;
  mid: boolean;
  /** De middelste kolom, of de twee middelste bij een even breedte. */
  midden: boolean;
};

/** Een kleur voor een blokje; `undefined` laat staan wat er staat, `null` maakt het leeg. */
type Verf = (p: Plek, x: number, y: number, z: number) => Color | undefined;

function voeten(k: BodyKit): Voet[] {
  const { R, v } = k;
  const zb = R.zb;
  const legH = R.zT0 - zb - 2;
  // Het laagste blokje tussen de benen: een rok, of anders het kruis.
  const gx = R.legs[0][1];
  let laag = R.zT0;
  for (let z = zb + 2; z < R.zT0; z++)
    if (v.g(gx, R.ly0 + 1, z)) {
      laag = z;
      break;
    }
  const dak = laag - 1;
  const diep = R.ly1 - R.ly0;
  return R.legs.map((l, i) => {
    const x0 = l[0];
    const x1 = l[1];
    const w = x1 - x0;
    const dir = i === 0 ? -1 : 1;
    const uit = i === 0 ? x0 : x1 - 1;
    const kleur: Color[] = [];
    for (let x = x0; x < x1; x++) for (let y = R.ly0; y < R.ly1; y++) kleur.push(v.g(x, y, zb + 3));
    const wijd = v.g(uit + dir, R.ly0 + 1, zb + 2) !== null;
    return {
      x0,
      x1,
      w,
      uit,
      in: i === 0 ? x1 - 1 : x0,
      dir,
      mid: i === 0 ? x0 + Math.floor(w / 2) : x1 - 1 - Math.floor(w / 2),
      hiel: R.ly0 - 1,
      y0: R.ly0,
      y1: R.ly1,
      neus: R.ly1 + 1,
      ma: 1 + Math.floor(diep / 2),
      zb,
      dak,
      kuit: Math.max(3, Math.min(Math.round(legH * 0.45) + 1, dak - zb)),
      wijd,
      been: (x, y) => kleur[(x - x0) * diep + (y - R.ly0)] ?? k.skin,
    };
  });
}

function plek(f: Voet, x: number, y: number, z: number): Plek {
  const o = (x - f.uit) * -f.dir;
  return {
    r: z - f.zb,
    a: y - f.hiel,
    v: f.neus - y,
    o,
    voor: y >= f.y1,
    been: y >= f.y0 && y < f.y1 && o >= 0 && o < f.w,
    uit: o === 0,
    in: o === f.w - 1,
    mid: x === f.mid,
    midden: f.w % 2 === 1 ? x === f.mid : x === f.mid || x === f.mid + f.dir,
  };
}

/** In de ring rond het been, maar niet in het been zelf: daar valt een wijde broek. */
function onderBroek(f: Voet, x: number, y: number): boolean {
  const inBeen = x >= f.x0 && x < f.x1 && y >= f.y0 && y < f.y1;
  const ox = f.uit + f.dir;
  const inX = x >= Math.min(f.x0, ox) && x <= Math.max(f.x1 - 1, ox);
  return !inBeen && inX && y >= f.hiel - 1 && y <= f.y1;
}

/** Een blokje bij de voet, maar nooit hoger dan het dak en nooit over een wijde broek. */
function zet(k: BodyKit, f: Voet, x: number, y: number, z: number, c: Color | undefined) {
  if (c === undefined || z >= f.dak) return;
  if (f.wijd && z >= f.zb + 2 && onderBroek(f, x, y)) return;
  k.v.p(x, y, z, c);
}

/** De gewone schoen weg: het been komt tot op de grond, en wat erbuiten stak, is leeg. */
function wis(k: BodyKit, f: Voet) {
  for (let x = f.x0; x < f.x1; x++)
    for (let y = f.hiel; y <= f.neus; y++)
      for (let z = f.zb; z < f.zb + 3; z++) {
        if (y >= f.y0 && y < f.y1) k.v.p(x, y, z, f.been(x, y));
        else if (!(f.wijd && z >= f.zb + 2)) k.v.p(x, y, z, null);
      }
}

type Vorm = {
  /** De onderste rij (standaard 0); wat eronder komt, tekent de schoen zelf. */
  van?: number;
  /** Tot welke rij om het been (standaard 3, zoals een gewone schoen). */
  hoog?: number;
  /** Hoeveel rijen hoog de neus voor het been is, vanaf `van` (standaard 2). */
  neus?: number;
  /** Zoveel rijen langer naar voren. */
  langer?: number;
  /** Zoveel kolommen breder naar buiten (nooit naar binnen: dan raken de voeten elkaar). */
  breder?: number;
  /** De hoeken bovenaan de voorste rij eraf (standaard ja). */
  rond?: boolean;
};

/** De schoen zelf: de hiel, het been tot `hoog` en de neus ervoor, elk blokje met `verf`. */
function voet(k: BodyKit, f: Voet, vorm: Vorm, verf: Verf) {
  const van = vorm.van ?? 0;
  const hoog = vorm.hoog ?? 3;
  const neus = vorm.neus ?? 2;
  const breder = vorm.breder ?? 0;
  const rond = vorm.rond ?? true;
  const xa = Math.min(f.x0, f.uit + f.dir * breder);
  const xb = Math.max(f.x1 - 1, f.uit + f.dir * breder);
  const voorste = f.neus + (vorm.langer ?? 0);
  const tot = Math.max(hoog, van + neus);
  for (let x = xa; x <= xb; x++)
    for (let y = f.hiel; y <= voorste; y++)
      for (let r = van; r < tot; r++) {
        const voor = y >= f.y1;
        if (voor ? r >= van + neus : r >= hoog) continue;
        if (rond && neus > 1 && y === voorste && r === van + neus - 1 && (x === xa || x === xb)) continue;
        const z = f.zb + r;
        zet(k, f, x, y, z, verf(plek(f, x, y, z), x, y, z));
      }
}

/** Een laag rond de schacht, van rij `r0` tot `r1`: naar buiten, ervoor en eventueel erachter. */
function schil(k: BodyKit, f: Voet, r0: number, r1: number, verf: Verf, achter = false) {
  const ox = f.uit + f.dir;
  for (let r = r0; r < r1; r++) {
    const z = f.zb + r;
    const doe = (x: number, y: number) => zet(k, f, x, y, z, verf(plek(f, x, y, z), x, y, z));
    for (let y = achter ? f.hiel - 1 : f.hiel; y <= f.y1; y++) doe(ox, y);
    for (let x = f.x0; x < f.x1; x++) {
      doe(x, f.y1);
      if (achter) doe(x, f.hiel - 1);
    }
  }
}

/** Kousen of sokken: enkel op blote huid, de onderste `rijen` rijen van het been. */
function sok(k: BodyKit, f: Voet, rijen: number, verf: (r: number, x: number, y: number) => Color) {
  const skinD = k.shade(k.skin, 0.88);
  for (let r = 0; r < rijen; r++)
    for (let x = f.x0; x < f.x1; x++)
      for (let y = f.y0; y < f.y1; y++) {
        const z = f.zb + r;
        const c = k.v.g(x, y, z);
        if (c === k.skin || c === skinD) zet(k, f, x, y, z, verf(r, x, y));
      }
}

/** Tenen: om en om huid en schaduw, vanaf de grote teen aan de binnenkant. */
const teen = (k: BodyKit, f: Voet, x: number) => (Math.abs(x - f.in) % 2 === 0 ? k.skin : k.shade(k.skin, 0.88));

/** Voor elke voet: de gewone schoen weg, en dan `teken`. */
function elk(k: BodyKit, teken: (f: Voet) => void) {
  const fs = voeten(k);
  for (const f of fs) wis(k, f);
  for (const f of fs) teken(f);
}

/** Hoe hoog een laars mag: `n` rijen, maar nooit tot aan een rok of het kruis. */
const tot = (f: Voet, n: number) => Math.max(2, Math.min(n, f.dak - f.zb));

// ── Wat er vaak terugkomt ──────────────────────────────────────────────────

const WIT = '#F4F5F7';
const ZWART = '#22252D';
const NAVY = '#1A2A52';
const GEEL = '#FFD23F';

type Sneaker = { boven: string; zool: string; neus?: string; hiel: string; veter: string; flits?: string; sok?: string };

/** Een sneaker: de zool, een hielstuk, een veter over de wreef en eventueel een vlak opzij. */
function sneaker(k: BodyKit, f: Voet, c: Sneaker) {
  voet(k, f, {}, (p) => {
    if (p.r === 0) return c.zool;
    if (p.a === 0) return c.hiel;
    if (p.midden && ((p.v === 1 && p.r === 1) || (p.v === 2 && p.r === 2))) return c.veter;
    if (c.neus && p.v === 0) return c.neus;
    if (c.flits && p.uit && ((p.r === 1 && p.a >= 2 && p.a <= 4) || (p.r === 2 && p.a === 1))) return c.flits;
    return c.boven;
  });
  sok(k, f, 4, () => c.sok ?? WIT);
}

type Hak = { schoen: string; zool: string; hak: string; punt: string; glans?: string };

/**
 * Een pump: de voorvoet op de grond, de hiel twee rijen hoger op een naaldhak, en de wreef
 * bloot. De zool loopt schuin op van de bal van de voet naar de hiel.
 */
function pump(k: BodyKit, f: Voet, c: Hak) {
  voet(k, f, { hoog: 4 }, (p, x, y) => {
    if (p.a === 0) {
      if (p.r === 0) return p.mid ? c.punt : null;
      if (p.r === 1) return p.mid ? c.hak : null;
      if (c.glans && p.uit && p.r === 3) return c.glans;
      return c.schoen;
    }
    // Hoe hoog de zool hier ligt: op de grond vooraan, twee rijen hoog onder de hiel.
    const bodem = p.v <= 2 ? 0 : p.v === 3 ? 1 : 2;
    if (p.r < bodem) return null;
    if (p.r === bodem) return bodem === 0 ? c.zool : c.schoen;
    if (p.r === bodem + 1 && (p.voor || p.uit || p.in)) return c.glans && p.v === 0 && p.uit ? c.glans : c.schoen;
    return p.been ? f.been(x, y) : null;
  });
}

/** Een sandaal: een zool van kurk, riempjes over de tenen, de wreef en de hiel, de voet bloot. */
function sandaal(k: BodyKit, f: Voet, huid: (x: number, y: number) => Color, tenen: (x: number) => Color) {
  const riem = '#4A3426';
  voet(k, f, {}, (p, x, y) => {
    if (p.r === 0) return p.uit || p.in ? '#A8814F' : '#C9A26B';
    if (p.a === 0) return p.r === 1 ? riem : null;
    if (p.v === 0) return tenen(x);
    if (p.v === 1) return riem;
    if (p.v === 2 && p.r === 2) return riem;
    return huid(x, y);
  });
}

// ── De schoenen ────────────────────────────────────────────────────────────

export const SCHOENEN: Record<string, Shoe> = {
  vtksneakers: {
    c: NAVY,
    zool: WIT,
    accent: GEEL,
    teken: (k) => elk(k, (f) => sneaker(k, f, { boven: NAVY, zool: WIT, hiel: GEEL, veter: GEEL, flits: GEEL })),
  },
  hogecanvas: {
    c: ZWART,
    zool: '#E9E2D0',
    accent: WIT,
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, { hoog: tot(f, 5) }, (p) => {
          if (p.r === 0) return p.v === 0 ? WIT : '#E9E2D0';
          if (p.v === 0) return WIT;
          // Veters om de andere rij, en het ronde merkje aan de binnenkant.
          if (p.v === 2 && p.midden && p.r >= 2 && p.r % 2 === 0) return WIT;
          if (p.in && p.r === 3 && p.a === f.ma) return WIT;
          return ZWART;
        });
        sok(k, f, 6, () => WIT);
      }),
  },
  loopschoenen: {
    c: '#3E7BD6',
    zool: WIT,
    accent: '#F06A4A',
    teken: (k) =>
      elk(k, (f) => {
        sneaker(k, f, { boven: '#3E7BD6', zool: WIT, neus: WIT, hiel: '#2B3B62', veter: WIT });
        // Een oranje streep die van de hiel schuin naar voren zakt, aan beide kanten.
        voet(k, f, {}, (p) => {
          if (!(p.uit || p.in) || p.voor) return undefined;
          if ((p.r === 2 && (p.a === 1 || p.a === 2)) || (p.r === 1 && (p.a === 3 || p.a === 4))) return '#F06A4A';
          return undefined;
        });
      }),
  },
  chelsea: {
    c: '#9A5B32',
    zool: '#2B2622',
    accent: '#3B2A21',
    teken: (k) =>
      elk(k, (f) => {
        const hoog = tot(f, 6);
        voet(k, f, { hoog }, (p) => {
          if (p.r === 0) return '#2B2622';
          // Het elastiek opzij, van de enkel tot boven.
          if ((p.uit || p.in) && p.r >= 2 && p.a === f.ma) return '#3B2A21';
          if (p.v === 0) return '#8A4F2A';
          return '#9A5B32';
        });
        // Een lusje achteraan, boven de schacht.
        zet(k, f, f.mid, f.hiel, f.zb + hoog, '#6B4A35');
      }),
  },
  veterboots: {
    c: ZWART,
    zool: '#1A1B20',
    accent: '#46506A',
    teken: (k) =>
      elk(k, (f) => {
        const hoog = tot(f, 7);
        voet(k, f, { hoog }, (p, _x, y) => {
          if (p.r === 0) return (p.uit || p.in) && y % 2 === 0 ? '#3A3F4B' : '#1A1B20';
          if (p.r === hoog - 1) return '#2E323D';
          if (p.midden && ((p.v === 1 && p.r === 1) || (p.v === 2 && p.r >= 2 && p.r % 2 === 0))) return '#5A6584';
          return ZWART;
        });
      }),
  },
  ballerinas: {
    c: ZWART,
    zool: '#1A1B20',
    accent: '#46506A',
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, { hoog: 2 }, (p) => {
          if (p.r === 0) return '#1A1B20';
          // De wreef is bloot, en vooraan een strikje.
          if (p.v === 2 && !p.uit && !p.in) return k.skin;
          if (p.v === 0 && p.mid) return '#5A6584';
          return ZWART;
        });
      }),
  },
  loafers: {
    c: '#6B2A2A',
    zool: '#2B2622',
    accent: '#E2B547',
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, {}, (p) => {
          if (p.r === 0) return p.voor ? '#4A1E1E' : '#2B2622';
          // Een band over de wreef met een gouden gesp.
          if (p.v === 1 && p.r === 1) return p.mid ? '#E2B547' : '#521F1F';
          if (p.v === 2 && p.r === 2) return '#521F1F';
          return '#6B2A2A';
        });
      }),
  },
  retro: {
    c: '#F0E6CC',
    zool: '#B5703A',
    accent: '#2F9E6B',
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, {}, (p) => {
          if (p.r === 0) return '#B5703A';
          if (p.a === 0) return '#2F9E6B';
          if (p.uit && ((p.r === 1 && p.a >= 1 && p.a <= 3) || (p.r === 2 && p.a === 2))) return '#2F9E6B';
          if (p.midden && ((p.v === 1 && p.r === 1) || (p.v === 2 && p.r === 2))) return WIT;
          if (p.v === 1 && p.r === 1) return '#DCCFAE';
          return '#F0E6CC';
        });
        sok(k, f, 4, () => WIT);
      }),
  },
  sandalen: {
    c: '#C9A26B',
    zool: '#A8814F',
    accent: '#4A3426',
    teken: (k) =>
      elk(k, (f) =>
        sandaal(
          k,
          f,
          () => k.skin,
          (x) => teen(k, f, x),
        ),
      ),
  },
  wandelschoenen: {
    c: '#8A5A3C',
    zool: '#2B2622',
    accent: '#C8372D',
    teken: (k) =>
      elk(k, (f) => {
        const hoog = tot(f, 5);
        voet(k, f, { hoog }, (p, _x, y) => {
          if (p.r === 0) return (p.uit || p.in) && y % 2 === 0 ? '#4A3F38' : '#2B2622';
          if (p.midden && ((p.v === 1 && p.r === 1) || (p.v === 2 && p.r >= 2 && p.r < hoog - 1))) return '#C8372D';
          if (p.voor) return '#6B4A35';
          if (p.r === hoog - 1) return '#3B2A21';
          return '#8A5A3C';
        });
        // Een gevulde kraag rond de enkel.
        schil(k, f, hoog - 1, hoog, () => '#3B2A21');
      }),
  },
  pumps: {
    c: '#C8372D',
    zool: '#2B2226',
    accent: '#2B2226',
    teken: (k) => elk(k, (f) => pump(k, f, { schoen: '#C8372D', zool: '#2B2226', hak: '#A92A2A', punt: '#1D2742' })),
  },
  net: {
    c: '#1E2028',
    zool: '#3A2A22',
    accent: '#4A4E5C',
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, {}, (p) => {
          if (p.r === 0) return '#3A2A22';
          // Een glimmende neus en veters op de wreef.
          if (p.v === 0 && p.mid) return '#6A7080';
          if (p.v === 2 && p.r === 2) return p.midden ? '#4A4E5C' : '#2A2D36';
          return '#1E2028';
        });
        // Een spitse neus.
        zet(k, f, f.mid, f.neus + 1, f.zb, '#1E2028');
      }),
  },
  skate: {
    c: '#7C8393',
    zool: '#B5703A',
    accent: WIT,
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, { hoog: tot(f, 4) }, (p) => {
          if (p.r === 0) return '#B5703A';
          // Een dikke kraag rond de enkel.
          if (p.r === 3) return '#5C6375';
          if ((p.v === 1 && p.r === 1) || (p.v === 2 && p.r === 2)) return p.midden ? WIT : ZWART;
          return '#7C8393';
        });
        // De tong steekt boven de schoen uit.
        for (let x = f.x0; x < f.x1; x++) if (plek(f, x, f.y1, f.zb).midden) zet(k, f, x, f.y1, f.zb + 2, '#7C8393');
      }),
  },
  teenslippers: {
    c: '#2F6DA8',
    zool: '#2F6DA8',
    accent: WIT,
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, {}, (p, x) => {
          if (p.r === 0) return p.uit || p.in ? '#24588A' : '#2F6DA8';
          if (p.a === 0) return null;
          // Het riempje tussen de tenen, en schuin naar opzij.
          if (p.v === 0) return p.mid ? WIT : teen(k, f, x);
          if (p.v === 1 && p.r === 1 && (p.uit || p.in)) return WIT;
          return k.skin;
        });
      }),
  },
  espadrilles: {
    c: '#2E4170',
    zool: '#C4A86E',
    accent: WIT,
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, {}, (p, x, y) => {
          if (p.r === 0) return (x + y) % 2 === 0 ? '#C4A86E' : '#D9C08A';
          if (p.voor && p.v === 0) return '#2E4170';
          return y % 2 === 1 ? WIT : '#2E4170';
        });
      }),
  },
  plateau: {
    c: WIT,
    zool: '#E9E2D0',
    accent: '#E79AA8',
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, { hoog: tot(f, 4), neus: 3 }, (p) => {
          if (p.r === 0) return '#E9E2D0';
          if (p.r === 1) return p.uit ? '#E79AA8' : WIT;
          if (p.a === 0) return '#E79AA8';
          if (p.midden && ((p.v === 1 && p.r === 2) || (p.v === 2 && p.r === 3))) return '#DCE0E9';
          return WIT;
        });
        sok(k, f, 5, () => WIT);
      }),
  },
  enkellaarsjes: {
    c: '#8A7462',
    zool: '#2B2226',
    accent: '#C9D1DE',
    teken: (k) =>
      elk(k, (f) => {
        const hoog = tot(f, 6);
        voet(k, f, { hoog }, (p) => {
          if (p.r === 0) return p.a <= 1 || p.v <= 2 ? '#2B2226' : null;
          if ((p.uit || p.in) && p.r >= 2 && p.a === f.ma) return '#C9D1DE';
          if (p.v === 0 || p.r === hoog - 1) return '#76604F';
          return '#8A7462';
        });
      }),
  },
  hogelaarzen: {
    c: '#8A4B2A',
    zool: '#2B2622',
    accent: '#6B3A20',
    teken: (k) =>
      elk(k, (f) => {
        const hoog = f.kuit;
        voet(k, f, { hoog }, (p) => {
          if (p.r === 0) return '#2B2622';
          if (p.r === hoog - 1) return '#6B3A20';
          if (p.v === 2 && p.mid && p.r >= 3 && p.r % 2 === 1) return '#A8603A';
          return '#8A4B2A';
        });
      }),
  },
  bandschoentjes: {
    c: '#1E2028',
    zool: '#1E2028',
    accent: '#C9D1DE',
    teken: (k) =>
      elk(k, (f) => {
        const skinD = k.shade(k.skin, 0.88);
        const bloot = (x: number, y: number) => {
          const c = f.been(x, y);
          return c === k.skin || c === skinD;
        };
        voet(k, f, {}, (p, x, y) => {
          if (p.r === 0) return p.v === 0 && p.mid ? '#5A6070' : '#14161C';
          if (p.r === 1 || p.a === 0) return '#1E2028';
          // Een bandje over de wreef met een zilveren gespje; ervoor een wit sokje.
          if (p.a === f.ma) return p.uit ? '#C9D1DE' : '#1E2028';
          return bloot(x, y) ? WIT : '#1E2028';
        });
        // Witte sokjes met een ruche, enkel op blote benen.
        if (bloot(f.mid, f.y0 + 1)) {
          sok(k, f, 4, () => WIT);
          schil(k, f, 3, 4, (p, x, y) => ((x + y) % 2 === 0 ? WIT : '#DCE0E8'), true);
        }
      }),
  },
  vtksokken: {
    c: WIT,
    zool: '#C9CED9',
    accent: NAVY,
    teken: (k) =>
      elk(k, (f) => {
        sneaker(k, f, { boven: WIT, zool: '#C9CED9', hiel: NAVY, veter: GEEL });
        // Kousen tot onder de knie, met een gele band onder de boord.
        const top = f.kuit + 1;
        sok(k, f, top, (r) => (r === top - 2 || r === top - 3 ? GEEL : NAVY));
      }),
  },
  bootschoenen: {
    c: '#B5824E',
    zool: WIT,
    accent: '#6B4A35',
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, {}, (p) => {
          if (p.r === 0) return WIT;
          if (p.a === 0 || (p.uit && p.a === 1)) return '#6B4A35';
          // Een leren veter rond de kraag en over de wreef, en een naad op de neus.
          if (p.r === 2 && (p.uit || p.in) && p.a % 2 === 0) return '#6B4A35';
          if (p.v === 2 && p.r === 2) return p.midden ? '#6B4A35' : '#B5824E';
          if (p.v === 1 && p.r === 1) return '#C99A66';
          return '#B5824E';
        });
      }),
  },
  vtkslippers: {
    c: NAVY,
    zool: NAVY,
    accent: GEEL,
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, {}, (p, x) => {
          if (p.r === 0) return p.uit ? '#0E1A36' : NAVY;
          if (p.a === 0) return null;
          if (p.v === 0) return teen(k, f, x);
          // De band is twee hoog, met een navy inkeping bovenaan.
          if (p.v === 1 || p.v === 2) return p.r === 2 && p.midden ? NAVY : GEEL;
          return k.skin;
        });
      }),
  },
  werkschoenen: {
    c: '#B08850',
    zool: ZWART,
    accent: '#AEB7C6',
    teken: (k) =>
      elk(k, (f) => {
        const hoog = tot(f, 5);
        voet(k, f, { hoog }, (p, _x, y) => {
          if (p.r === 0) return (p.uit || p.in) && y % 2 === 0 ? '#3A3F4B' : ZWART;
          // Een stalen neus.
          if (p.voor) return p.v === 0 ? '#AEB7C6' : '#C9D1DE';
          if (p.r === hoog - 1) return '#9A7442';
          if (p.v === 2 && p.midden && p.r >= 2) return p.r % 2 === 0 ? '#2B2622' : '#B08850';
          if (p.uit && p.r === hoog - 2) return '#DCE0E9';
          return '#B08850';
        });
      }),
  },
  regenlaarzen: {
    c: '#F2C230',
    zool: '#2B2622',
    accent: '#D9A92A',
    teken: (k) =>
      elk(k, (f) => {
        const hoog = Math.max(3, f.kuit - 1);
        const kleur: Verf = (p) => {
          if (p.r === 0) return '#2B2622';
          if (p.r === hoog - 1) return '#D9A92A';
          if (p.v === 1 && p.r >= 2 && p.mid && (p.r === 2 || p.r === 3)) return '#FFE27A';
          return '#F2C230';
        };
        voet(k, f, { hoog }, kleur);
        // De schacht is ruimer dan het been.
        schil(k, f, 2, hoog, kleur);
      }),
  },
  pantoffels: {
    c: '#8A3A3A',
    zool: '#3B2A21',
    accent: '#F0E6CC',
    teken: (k) =>
      elk(k, (f) => {
        const ruit = (x: number, y: number, z: number) => ((x + y + z) % 2 === 0 ? '#8A3A3A' : '#6E2B2B');
        voet(k, f, { neus: 3 }, (p, x, y, z) => {
          if (p.r === 0) return '#3B2A21';
          // Een dikke, zachte neus; achteraan is hij open.
          if (p.v <= 2) return ruit(x, y, z);
          if (p.a === 0) return p.r === 1 ? '#F0E6CC' : null;
          return p.r === 1 ? '#F0E6CC' : f.been(x, y);
        });
      }),
  },
  klompen: {
    c: '#E3C27A',
    zool: '#C9A35C',
    accent: '#C9A35C',
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, { neus: 3, breder: 1, langer: 1 }, (p, x, y) => {
          if (p.r === 0) return '#C9A35C';
          // Bovenaan is de klomp open waar het been erin gaat.
          if (p.r === 2 && p.been) return f.been(x, y);
          return '#E3C27A';
        });
        // De neus krult op.
        zet(k, f, f.mid, f.neus + 2, f.zb + 1, '#C9A35C');
        zet(k, f, f.mid, f.neus + 2, f.zb + 2, '#E3C27A');
        zet(k, f, f.mid, f.neus + 2, f.zb + 3, '#E3C27A');
      }),
  },
  sokkensandalen: {
    c: WIT,
    zool: '#C9A26B',
    accent: '#4A3426',
    teken: (k) =>
      elk(k, (f) => {
        sandaal(
          k,
          f,
          () => WIT,
          (x) => (Math.abs(x - f.in) % 2 === 0 ? WIT : '#DCE0E8'),
        );
        sok(k, f, 6, (r) => (r === 5 ? '#2F6DA8' : r === 4 ? '#C8372D' : WIT));
      }),
  },
  cowboylaarzen: {
    c: '#A8693A',
    zool: '#8C5530',
    accent: '#7A4A26',
    teken: (k) =>
      elk(k, (f) => {
        const hoog = Math.max(4, f.kuit - 1);
        voet(k, f, { hoog }, (p) => {
          // Een schuine hak achteraan, een zool vooraan, en ertussen licht.
          if (p.r === 0) return p.a <= 1 ? '#3B2A21' : p.v <= 2 ? '#8C5530' : null;
          // De schacht zakt bovenaan in vooraan en achteraan.
          if (p.r === hoog - 1 && p.midden && (p.a === 0 || p.v === 2)) return null;
          if (p.r >= hoog - 2) return '#7A4A26';
          // Sierstiksels: een boog opzij en een lijn vooraan.
          if (p.r >= 3 && (p.uit || p.in) && !p.voor && (p.r === 3 ? p.a === f.ma : Math.abs(p.a - f.ma) === 1)) return '#D9A066';
          if (p.v === 2 && p.mid && p.r >= 3) return '#7A4A26';
          return '#A8693A';
        });
        // Een spitse neus.
        zet(k, f, f.mid, f.neus + 1, f.zb, '#8C5530');
      }),
  },
  voetbalschoenen: {
    c: '#F05A3C',
    zool: '#DCE0E9',
    accent: ZWART,
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, { neus: 3 }, (p) => {
          // Noppen onder de hoeken, met licht ertussen.
          if (p.r === 0) return (p.uit || p.in) && (p.a === 0 || p.a === f.ma || p.v === 1) ? '#DCE0E9' : null;
          if (p.a === 0) return ZWART;
          if (p.midden && p.r === 2 && (p.v === 1 || p.v === 2)) return WIT;
          if (p.uit && p.r === 2 && !p.voor && p.a >= 2) return ZWART;
          return '#F05A3C';
        });
      }),
  },
  sokkengat: {
    c: '#9AA2B1',
    zool: '#7C8494',
    accent: '#C8372D',
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, {}, (p) => {
          if (p.a === 0 && p.r === 2) return null;
          // De grote teen steekt erdoor, en de hiel is gestopt met rood.
          if (p.v === 0 && p.in && p.r === 1) return k.skin;
          if (p.a === 0 && p.uit && p.r === 1) return '#C8372D';
          if (p.r === 0 || p.v === 0 || p.a === 0) return '#7C8494';
          return '#9AA2B1';
        });
        sok(k, f, 5, (r) => (r === 4 ? '#7C8494' : '#9AA2B1'));
      }),
  },
  blotevoeten: {
    c: '#E6B48E',
    zool: '#E6B48E',
    accent: '#E6B48E',
    teken: (k) =>
      elk(k, (f) => {
        const licht = k.mix(k.skin, '#FFFFFF', 0.35);
        voet(k, f, {}, (p, x) => {
          if (p.a === 0 && p.r === 2) return null;
          if (p.v === 0 && p.r === 1) return p.in ? licht : teen(k, f, x);
          if (p.r === 0) return k.shade(k.skin, 0.94);
          return k.skin;
        });
      }),
  },
  schaatsen: {
    c: WIT,
    zool: '#8C96AA',
    accent: '#9AA2B1',
    teken: (k) =>
      elk(k, (f) => {
        const hoog = tot(f, 7);
        // Het ijzer: een lemmet op de grond, twee steunen, en ertussen niets.
        voet(k, f, { hoog: 2 }, () => null);
        for (let y = f.hiel; y <= f.neus; y++) zet(k, f, f.mid, y, f.zb, '#8C96AA');
        zet(k, f, f.mid, f.neus + 1, f.zb + 1, '#8C96AA');
        for (const y of [f.hiel, f.hiel + 1, f.y1 - 1, f.y1]) zet(k, f, f.mid, y, f.zb + 1, '#5C6375');
        voet(k, f, { van: 2, hoog }, (p) => {
          if (p.r === 2) return '#DCE0E9';
          if (p.r === hoog - 1) return '#DCE0E9';
          if (p.v === 2 && p.mid && p.r >= 4) return '#9AA2B1';
          return WIT;
        });
        schil(k, f, hoog - 1, hoog, () => '#DCE0E9');
      }),
  },
  apresski: {
    c: '#E2742F',
    zool: '#46506A',
    accent: '#F4F0E6',
    teken: (k) =>
      elk(k, (f) => {
        const hoog = Math.max(4, f.kuit - 1);
        const kleur: Verf = (p, x, y, z) => {
          if (p.r === 0) return '#46506A';
          if (p.r >= hoog - 2) return k.h3(x, y, z) % 4 === 0 ? '#E6DFCF' : '#F4F0E6';
          return p.r % 2 === 0 ? '#C9622A' : '#E2742F';
        };
        voet(k, f, { hoog }, kleur);
        schil(k, f, 2, hoog - 2, kleur);
        // Een dikke boord van pels.
        schil(k, f, hoog - 2, hoog, kleur, true);
      }),
  },
  rubberklompen: {
    c: '#8FCB3F',
    zool: '#7AB536',
    accent: '#6EA12C',
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, { neus: 3, breder: 1 }, (p, x, y) => {
          if (p.r === 0) return '#7AB536';
          if (p.a === 0) return p.r === 1 ? '#6EA12C' : null;
          // Achteraan open: het bandje om de hiel, en vooraan gaatjes.
          if (p.r === 2 && p.a < f.ma + 1) return p.been ? f.been(x, y) : '#8FCB3F';
          if (p.r === 2 && (x + y) % 2 === 0 && p.o >= 0) return '#6EA12C';
          return '#8FCB3F';
        });
        zet(k, f, f.uit + f.dir, f.y0, f.zb + 1, WIT);
      }),
  },
  skischoenen: {
    c: '#2F6DA8',
    zool: ZWART,
    accent: '#C9D1DE',
    teken: (k) =>
      elk(k, (f) => {
        const hoog = f.kuit;
        const kleur: Verf = (p) => {
          if (p.r === 0) return ZWART;
          if (p.r === hoog - 1) return ZWART;
          // Gespen vooraan, om de andere rij.
          if (p.v === 1 && p.r >= 2 && p.r % 2 === 0 && p.midden) return '#C9D1DE';
          return p.been ? '#2F6DA8' : '#285E92';
        };
        voet(k, f, { hoog, langer: 1 }, kleur);
        schil(k, f, 2, hoog, kleur);
        for (let x = f.x0; x < f.x1; x++) zet(k, f, x, f.hiel - 1, f.zb, ZWART);
      }),
  },
  konijnen: {
    c: WIT,
    zool: '#DCE0E9',
    accent: '#E79AA8',
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, { neus: 3, breder: 1 }, (p, x, y) => {
          if (p.r === 0) return '#DCE0E9';
          // Een snoetje: oogjes en een roze neus.
          if (p.v === 0 && p.r === 1 && p.mid) return '#E79AA8';
          if (p.v === 0 && p.r === 2 && Math.abs(x - f.mid) === 1) return '#1D2742';
          if (p.r === 2 && p.been) return f.been(x, y);
          return WIT;
        });
        // Twee oortjes, roze vanbinnen.
        for (const x of [f.mid - 1, f.mid + 1])
          for (let z = f.zb + 3; z < f.zb + 6; z++) {
            zet(k, f, x, f.y1, z, WIT);
            zet(k, f, x, f.neus, z, z > f.zb + 3 ? '#E79AA8' : WIT);
          }
      }),
  },
  clown: {
    c: '#C8372D',
    zool: WIT,
    accent: GEEL,
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, { neus: 3, langer: 3, breder: 1 }, (p) => {
          if (p.r === 0) return WIT;
          if (p.midden && p.r === 2 && (p.v === 1 || p.v === 2)) return GEEL;
          if (p.v <= -2 && (p.r === 2 || p.o < 0 || p.in)) return '#A92A2A';
          return '#C8372D';
        });
      }),
  },
  harnas: {
    c: '#C9D1DE',
    zool: '#7C8393',
    accent: '#E2B547',
    teken: (k) =>
      elk(k, (f) => {
        const plaat = (a: number) => (a % 2 === 0 ? '#C9D1DE' : '#8C96AA');
        const hoog = tot(f, 4);
        voet(k, f, { hoog }, (p) => {
          if (p.r === 0 && !p.voor) return '#7C8393';
          return plaat(p.a);
        });
        // Een spitse neus, en een scheen met gouden klinknagels.
        zet(k, f, f.mid, f.neus + 1, f.zb, '#AEB7C6');
        schil(k, f, hoog - 1, hoog, (p) => (p.o < 0 && p.a === f.ma ? '#E2B547' : '#C9D1DE'));
      }),
  },
  goud: {
    c: '#D4A537',
    zool: WIT,
    accent: '#F5D77A',
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, {}, (p, x, y, z) => {
          if (p.r === 0) return WIT;
          if (p.a === 0) return '#A87B1F';
          if (p.midden && ((p.v === 1 && p.r === 1) || (p.v === 2 && p.r === 2))) return '#FFF3B0';
          // Glans die schuin over het metaal loopt.
          if ((x + y + z) % 4 === 0) return '#F5D77A';
          return p.r === 1 ? '#C9962C' : '#D4A537';
        });
        sok(k, f, 4, () => WIT);
      }),
  },
  eendenpoten: {
    c: '#F08A24',
    zool: '#D9731A',
    accent: '#D9731A',
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, {}, (p) => (p.a === 0 && p.r === 2 ? null : p.r === 0 ? '#D9731A' : '#F08A24'));
        // Drie tenen met vliezen ertussen, breder naar buiten (een oneven breedte, zodat er een midden is).
        const breed = f.w % 2 === 1 ? 2 : 1;
        const xa = Math.min(f.x0, f.uit + f.dir * breed);
        const xb = Math.max(f.x1 - 1, f.uit + f.dir * breed);
        const m = (xa + xb) / 2;
        for (let x = xa; x <= xb; x++) {
          const isTeen = x === xa || x === xb || x === m;
          zet(k, f, x, f.neus + 1, f.zb, isTeen ? '#F08A24' : '#D9731A');
          if (isTeen) zet(k, f, x, f.neus + 2, f.zb, '#F08A24');
          if (x < f.x0 || x >= f.x1) zet(k, f, x, f.neus, f.zb, '#D9731A');
        }
      }),
  },
  raket: {
    c: '#C9D1DE',
    zool: '#46506A',
    accent: '#C8372D',
    teken: (k) =>
      elk(k, (f) => {
        const hoog = tot(f, 6);
        // Vlammen onder de voet: de laars zweeft erboven.
        voet(k, f, { hoog: 1, neus: 1 }, (p, x, y) => {
          if (p.uit || p.in || p.a === 0 || p.v === 0) return (x + y) % 2 === 0 ? '#F08A24' : GEEL;
          return (x + y) % 3 === 0 ? '#FFF3B0' : GEEL;
        });
        voet(k, f, { van: 1, hoog }, (p, x, y) => {
          if (p.r === 1) return (x + y) % 2 === 0 ? '#46506A' : '#919BAE';
          if (p.r === hoog - 1 || (p.v === 1 && p.r === 2)) return '#C8372D';
          return '#C9D1DE';
        });
        // Een vin achteraan.
        for (let z = f.zb + 1; z < f.zb + 4; z++) zet(k, f, f.mid, f.hiel - 1, z, '#46506A');
      }),
  },
  glazen: {
    c: '#CFE8F7',
    zool: '#8FC3E6',
    accent: '#FFFFFF',
    teken: (k) => elk(k, (f) => pump(k, f, { schoen: '#CFE8F7', zool: '#8FC3E6', hak: '#8FC3E6', punt: '#6FA9D6', glans: '#FFFFFF' })),
  },
  rolschaatsen: {
    c: WIT,
    zool: '#7C8393',
    accent: '#E79AA8',
    teken: (k) =>
      elk(k, (f) => {
        const hoog = tot(f, 7);
        // Vier wieltjes per voet, met licht ertussen, en een plaat erop.
        voet(k, f, { hoog: 1, neus: 1 }, (p) => ((p.uit || p.in) && (p.a <= 1 || p.v <= 1) ? '#D9607A' : null));
        voet(k, f, { van: 1, hoog: 2, neus: 1 }, () => '#7C8393');
        voet(k, f, { van: 2, hoog }, (p) => {
          if (p.v === 2 && p.mid && p.r >= 3) return '#E79AA8';
          if (p.r === hoog - 1) return '#E79AA8';
          return WIT;
        });
        // Een rode stopper vooraan.
        zet(k, f, f.mid, f.neus + 1, f.zb, '#C8372D');
        zet(k, f, f.mid, f.neus + 1, f.zb + 1, '#C8372D');
      }),
  },
  maanlaarzen: {
    c: WIT,
    zool: '#AEB7C6',
    accent: '#4F7FD0',
    teken: (k) =>
      elk(k, (f) => {
        const hoog = Math.max(4, f.kuit - 1);
        const kleur: Verf = (p) => {
          if (p.r === 0) return '#AEB7C6';
          if (p.r === hoog - 1) return p.v === 1 && p.midden ? '#C9D1DE' : '#4F7FD0';
          return p.r % 2 === 0 ? '#DCE0E9' : WIT;
        };
        voet(k, f, { hoog, breder: 1 }, kleur);
        schil(k, f, 2, hoog, kleur, true);
      }),
  },
  zwemvliezen: {
    c: ZWART,
    zool: '#F2C230',
    accent: '#D9A92A',
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, {}, (p) => (p.r === 0 ? '#F2C230' : ZWART));
        // Het vlies: vijf rijen voor de voet, vanaf de derde breder naar buiten.
        for (let rij = 1; rij <= 5; rij++) {
          const xa = rij >= 3 ? Math.min(f.x0, f.uit + f.dir) : f.x0;
          const xb = rij >= 3 ? Math.max(f.x1 - 1, f.uit + f.dir) : f.x1 - 1;
          for (let x = xa; x <= xb; x++) {
            if (rij === 5 && (x === xa || x === xb)) continue;
            zet(k, f, x, f.neus + rij, f.zb, (x + rij) % 3 === 0 ? '#D9A92A' : '#F2C230');
          }
        }
      }),
  },
  springveren: {
    c: WIT,
    zool: '#4F7FD0',
    accent: '#4F7FD0',
    teken: (k) =>
      elk(k, (f) => {
        const hoog = tot(f, 6);
        voet(k, f, { hoog: 3, neus: 3 }, () => null);
        // Een voetje op de grond, en daarop een veer zo breed als het been: per rij een halve
        // winding, eerst de voorste helft en dan de achterste, zodat ze opzij zigzagt.
        const cy = f.hiel + Math.floor((f.neus - f.hiel) / 2);
        for (let x = f.x0; x < f.x1; x++)
          for (let y = cy - 2; y <= cy + 2; y++) {
            zet(k, f, x, y, f.zb, '#46506A');
            const ring = x === f.x0 || x === f.x1 - 1 || y === cy - 2 || y === cy + 2;
            if (ring && y >= cy) zet(k, f, x, y, f.zb + 1, '#C9D1DE');
            if (ring && y <= cy) zet(k, f, x, y, f.zb + 2, '#7C8393');
          }
        voet(k, f, { van: 3, hoog }, (p) => {
          if (p.r === 3) return p.v === 0 ? '#3E6BB8' : '#4F7FD0';
          if (p.a === 0) return '#4F7FD0';
          if (p.midden && p.v === 2) return '#4F7FD0';
          return WIT;
        });
        sok(k, f, hoog + 1, () => WIT);
      }),
  },
  zweef: {
    c: WIT,
    zool: '#7FE3FF',
    accent: '#7FE3FF',
    teken: (k) =>
      elk(k, (f) => {
        const hoog = tot(f, 5);
        voet(k, f, { hoog: 2, neus: 2 }, () => null);
        // Een ring van licht op de grond, rond de voet (niet naar binnen), en daartussen niets.
        const xa = Math.min(f.x0, f.uit + f.dir);
        const xb = Math.max(f.x1 - 1, f.uit + f.dir);
        for (let x = xa; x <= xb; x++)
          for (let y = f.hiel - 1; y <= f.neus + 1; y++) {
            const randX = x === xa || x === xb;
            const randY = y === f.hiel - 1 || y === f.neus + 1;
            if (randX !== randY) zet(k, f, x, y, f.zb, '#7FE3FF');
          }
        voet(k, f, { van: 2, hoog }, (p) => {
          if (p.r === 2) return '#7FE3FF';
          if (p.a === 0) return '#C9CED9';
          if (p.midden && ((p.v === 1 && p.r === 3) || (p.v === 2 && p.r === 4))) return '#7FE3FF';
          return WIT;
        });
        sok(k, f, hoog + 1, () => WIT);
      }),
  },
  vtklicht: {
    c: NAVY,
    zool: GEEL,
    accent: GEEL,
    teken: (k) =>
      elk(k, (f) => {
        voet(k, f, {}, (p, x, y) => {
          // De zool licht op, met lichtjes erin; het vlak opzij licht mee.
          if (p.r === 0) return (x + y) % 3 === 0 ? '#FFF3B0' : GEEL;
          if (p.a === 0) return '#EDBD22';
          if (p.midden && ((p.v === 1 && p.r === 1) || (p.v === 2 && p.r === 2))) return GEEL;
          if (p.uit && p.r === 1 && p.a >= 2 && !p.voor) return GEEL;
          return NAVY;
        });
        sok(k, f, 4, () => WIT);
      }),
  },
};

export const NAMEN: Record<string, Naam> = {
  vtksneakers: { nl: 'VTK-sneakers', en: 'VTK sneakers', prijs: 0 },
  hogecanvas: { nl: 'Hoge canvas', en: 'Canvas high-tops', prijs: 0 },
  loopschoenen: { nl: 'Loopschoenen', en: 'Running shoes', prijs: 0 },
  chelsea: { nl: 'Chelsea boots', en: 'Chelsea boots', prijs: 0 },
  veterboots: { nl: 'Veterboots', en: 'Lace-up boots', prijs: 0 },
  ballerinas: { nl: "Ballerina's", en: 'Ballet flats', prijs: 0 },
  loafers: { nl: 'Loafers', en: 'Loafers', prijs: 0 },
  retro: { nl: 'Retrosneakers', en: 'Retro sneakers', prijs: 40 },
  sandalen: { nl: 'Sandalen', en: 'Sandals', prijs: 40 },
  wandelschoenen: { nl: 'Wandelschoenen', en: 'Hiking boots', prijs: 40 },
  pumps: { nl: 'Pumps', en: 'Pumps', prijs: 40 },
  net: { nl: 'Nette schoenen', en: 'Oxfords', prijs: 40 },
  skate: { nl: 'Skateschoenen', en: 'Skate shoes', prijs: 40 },
  teenslippers: { nl: 'Teenslippers', en: 'Flip-flops', prijs: 40 },
  espadrilles: { nl: 'Espadrilles', en: 'Espadrilles', prijs: 40 },
  plateau: { nl: 'Plateausneakers', en: 'Platform sneakers', prijs: 40 },
  enkellaarsjes: { nl: 'Enkellaarsjes', en: 'Heeled ankle boots', prijs: 40 },
  hogelaarzen: { nl: 'Hoge laarzen', en: 'Knee boots', prijs: 40 },
  bandschoentjes: { nl: 'Bandschoentjes', en: 'Mary Janes', prijs: 40 },
  vtksokken: { nl: 'VTK-sportsokken', en: 'VTK sports socks', prijs: 40 },
  bootschoenen: { nl: 'Bootschoenen', en: 'Boat shoes', prijs: 40 },
  vtkslippers: { nl: 'VTK-badslippers', en: 'VTK slides', prijs: 40 },
  werkschoenen: { nl: 'Werkschoenen', en: 'Work boots', prijs: 60 },
  regenlaarzen: { nl: 'Regenlaarzen', en: 'Rain boots', prijs: 60 },
  pantoffels: { nl: 'Pantoffels', en: 'Slippers', prijs: 60 },
  klompen: { nl: 'Klompen', en: 'Wooden clogs', prijs: 60 },
  sokkensandalen: { nl: 'Sokken in sandalen', en: 'Socks in sandals', prijs: 60 },
  cowboylaarzen: { nl: 'Cowboylaarzen', en: 'Cowboy boots', prijs: 60 },
  voetbalschoenen: { nl: 'Voetbalschoenen', en: 'Football boots', prijs: 60 },
  sokkengat: { nl: 'Sokken met een gat', en: 'Holey socks', prijs: 60 },
  blotevoeten: { nl: 'Blote voeten', en: 'Bare feet', prijs: 60 },
  schaatsen: { nl: 'Schaatsen', en: 'Ice skates', prijs: 60 },
  apresski: { nl: 'Après-skilaarzen', en: 'Après-ski boots', prijs: 60 },
  rubberklompen: { nl: 'Rubberklompen', en: 'Foam clogs', prijs: 60 },
  skischoenen: { nl: 'Skischoenen', en: 'Ski boots', prijs: 120 },
  konijnen: { nl: 'Konijnenpantoffels', en: 'Bunny slippers', prijs: 120 },
  clown: { nl: 'Clownsschoenen', en: 'Clown shoes', prijs: 120 },
  harnas: { nl: 'Harnasschoenen', en: 'Sabatons', prijs: 120 },
  goud: { nl: 'Gouden sneakers', en: 'Golden sneakers', prijs: 120 },
  eendenpoten: { nl: 'Eendenpoten', en: 'Duck feet', prijs: 120 },
  raket: { nl: 'Raketlaarzen', en: 'Rocket boots', prijs: 120 },
  glazen: { nl: 'Glazen muiltjes', en: 'Glass slippers', prijs: 120 },
  rolschaatsen: { nl: 'Rolschaatsen', en: 'Roller skates', prijs: 200 },
  maanlaarzen: { nl: 'Maanlaarzen', en: 'Moon boots', prijs: 200 },
  zwemvliezen: { nl: 'Zwemvliezen', en: 'Flippers', prijs: 200 },
  springveren: { nl: 'Springveren', en: 'Spring shoes', prijs: 200 },
  zweef: { nl: 'Zweefschoenen', en: 'Hover shoes', prijs: 300 },
  vtklicht: { nl: 'VTK-lichtsneakers', en: 'VTK light-up sneakers', prijs: 300 },
};
