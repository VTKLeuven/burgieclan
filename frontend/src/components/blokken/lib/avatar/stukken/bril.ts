import type { FaceKit } from '../voxel';
import type { Naam } from './namen';

/**
 * Meer brillen (20 december 2026), getekend zoals die in `bril` van `voxel.ts`. Een naam die
 * hier staat, gaat voor op `bril`; hij moet ook in `NAMEN` en in het contract
 * (`STUDY_LOOK_ITEMS.glasses`) staan.
 *
 * Overgenomen uit een eerdere versie van de figuur op een kleiner raster, en hier opnieuw
 * getekend. Een glas is vijf breed (`glas`): de kolom naast het oog, het oog zelf (drie) en
 * de kolom naast de neus; de brug zit op de twee kolommen in het midden (`cx - 1` en `cx`).
 * Een montuur ligt plat op het gezicht (`hf`): een blokje ervoor valt schuin bekeken een
 * halve rij lager en een kolom opzij, en zou zo over een oog vallen. Enkel wat echt uitsteekt
 * (een skibril, loepjes, een nachtkijker, een snorkel) staat ervoor. Glas kleurt wat eronder
 * ligt (`tint`), zodat de ogen er doorheen te zien blijven; enkel een zonnebril, een masker
 * of een ooglapje is bewust dicht.
 */
export const BRILLEN: Record<string, (k: FaceKit) => void> = {};
export const NAMEN: Record<string, Naam> = {};

// ── Kleuren ────────────────────────────────────────────────────────────────

const VTK_GEEL = '#FFD23F';
const VTK_NAVY = '#14213D';
const GOUD = '#C9A43A';
const GOUD_DONKER = '#A8862A';
const GOUD_LICHT = '#E8C95A';
const WIT = '#F4F5F7';
const ZWART = '#23262F';
/** Helder glas: kleurt wat erachter ligt maar een beetje. */
const GLAS = '#CDEFFF';

// ── Hulpjes ────────────────────────────────────────────────────────────────

/** Een kleur, of per plaats een kleur (met wat er al staat, voor glas); `null` zet niets. */
type Pen = string | null | ((x: number, z: number, onder: string | null) => string | null);
type Waar = {
  /** De rij van de bovenste regel; standaard `ez + 2`, de rij boven de ogen. */
  z?: number;
  /** Het vlak; standaard het gezicht. */
  y?: number;
  /** Kolommen opzij, naar de neus toe. */
  dx?: number;
  /** Enkel aan een kant: `laag` is links in beeld (zijn rechteroog), `hoog` rechts. */
  kant?: 'laag' | 'hoog';
};

/** De kolom aan de andere kant van het gezicht. */
const spiegel = (k: FaceKit, x: number) => 2 * k.H.cx - 1 - x;

function zet(k: FaceKit, x: number, y: number, z: number, pen: Pen) {
  const c = typeof pen === 'function' ? pen(x, z, k.v.g(x, y, z)) : pen;
  if (c) k.v.p(x, y, z, c);
}

/**
 * Een tekening per glas, rij per rij van boven naar onder, gespiegeld naar het andere oog.
 * De eerste kolom is de buitenkant (naast het oog), de vijfde de kant van de neus.
 */
function glas(k: FaceKit, rijen: readonly string[], pennen: Readonly<Record<string, Pen>>, o: Waar = {}) {
  const { H } = k;
  const x0 = H.cx - 6 + (o.dx ?? 0);
  const top = o.z ?? H.ez + 2;
  const y = o.y ?? H.hf;
  rijen.forEach((rij, r) => {
    for (let c = 0; c < rij.length; c++) {
      const pen = pennen[rij[c]];
      if (pen === undefined) continue;
      const x = x0 + c;
      if (o.kant !== 'hoog') zet(k, x, y, top - r, pen);
      if (o.kant !== 'laag') zet(k, spiegel(k, x), y, top - r, pen);
    }
  });
}

/** Een rij van `x0` tot en met `x1` (en gespiegeld, standaard). */
function rij(k: FaceKit, x0: number, x1: number, z: number, pen: Pen, y = k.H.hf, beide = true) {
  for (let x = x0; x <= x1; x++) {
    zet(k, x, y, z, pen);
    if (beide) zet(k, spiegel(k, x), y, z, pen);
  }
}

/** De brug over de neus, op de twee middelste kolommen. */
function brug(k: FaceKit, z: number, pen: Pen, y = k.H.hf) {
  zet(k, k.H.cx - 1, y, z, pen);
  zet(k, k.H.cx, y, z, pen);
}

/** Glas: wat eronder ligt in de kleur van het glas, `t` van 0 (helder) tot 1 (dicht). */
const tint =
  (k: FaceKit, kleur: string, t: number): Pen =>
  (_x, _z, onder) =>
    onder ? k.mix(onder, kleur, t) : kleur;

/** Een kleur die per blokje wat schommelt, zonder toeval. */
const korrel =
  (k: FaceKit, a: string, b: string, m = 4): Pen =>
  (x, z) =>
    k.h3(x, 7, z) % m === 0 ? b : a;

/**
 * Pootjes langs de zijkant tot net voor het oor, op rij `z`, zoals de brillen in `voxel.ts`:
 * telkens het buitenste blokje, dus over het haar. `tip` kleurt het eind bij het oor.
 */
function poten(k: FaceKit, z: number, kleur: string, tip?: string) {
  const { v, H } = k;
  for (let y = H.cy + 1; y < H.hf; y++) {
    const c = tip && y < H.cy + 3 ? tip : kleur;
    v.zij(H.hx0 - 1, H.hx1, y, z, c);
    for (let x = H.hx1 + 1; x >= H.hx0; x--)
      if (v.g(x, y, z)) {
        v.p(x, y, z, c);
        break;
      }
  }
}

/** De afgeronde hoeken naast het gezicht, rijen `z0` tot en met `z1`: het voorste blokje. */
function hoek(k: FaceKit, z0: number, z1: number, pen: Pen) {
  const { v, H } = k;
  for (let z = z0; z <= z1; z++)
    for (const x of [H.hx0, H.hx1 - 1])
      for (let y = H.hf; y >= H.hy0; y--)
        if (v.g(x, y, z)) {
          zet(k, x, y, z, pen);
          break;
        }
}

/**
 * Een band rond het hoofd, `dik` rijen vanaf `z`: telkens het buitenste blokje opzij en
 * achteraan, dus over het haar en de oren. Voor een masker, een skibril of een zwembril.
 */
function riem(k: FaceKit, z0: number, pen: Pen, dik = 1) {
  const { v, H } = k;
  for (let z = z0; z < z0 + dik; z++) {
    for (let y = Math.max(0, H.hy0 - 10); y < H.hf; y++) {
      for (let x = 0; x < H.cx; x++)
        if (v.g(x, y, z)) {
          zet(k, x, y, z, pen);
          break;
        }
      for (let x = v.X - 1; x >= H.cx; x--)
        if (v.g(x, y, z)) {
          zet(k, x, y, z, pen);
          break;
        }
    }
    for (let x = 0; x < v.X; x++)
      for (let y = 0; y < H.cy; y++)
        if (v.g(x, y, z)) {
          zet(k, x, y, z, pen);
          break;
        }
  }
}

/** Een band over de kruin, op de twee middelste kolommen, van voor tot op rij `vanaf` achteraan. */
function kruin(k: FaceKit, pen: Pen, vanaf: number) {
  const { v, H } = k;
  for (const x of [H.cx - 1, H.cx]) {
    for (let y = 0; y <= H.hf; y++)
      for (let z = v.Z - 1; z >= vanaf; z--)
        if (v.g(x, y, z)) {
          zet(k, x, y, z, pen);
          break;
        }
    for (let z = vanaf; z < v.Z; z++)
      for (let y = 0; y < H.cy; y++)
        if (v.g(x, y, z)) {
          zet(k, x, y, z, pen);
          break;
        }
  }
}

/** Het voorste blokje in kolom (x, z), ook als dat haar is dat voor het voorhoofd hangt. */
function voorste(k: FaceKit, x: number, z: number, pen: Pen) {
  const { v, H } = k;
  for (let y = H.hf + 3; y >= H.hy0; y--)
    if (v.g(x, y, z)) {
      zet(k, x, y, z, pen);
      return;
    }
}

// ── Gewone monturen: de ogen blijven zichtbaar ──────────────────────────────

/** VTK-halfrand: een navy wenkbrauwlijn met een gouden draad eronder, gele puntjes aan de pootjes. */
BRILLEN.vtkhalfrand = (k) => {
  const { ez } = k.H;
  glas(k, ['NNNNN', 'N...g', 'g...g', '.ggg.'], { N: VTK_NAVY, g: GOUD });
  brug(k, ez + 1, VTK_NAVY);
  poten(k, ez + 1, VTK_NAVY, VTK_GEEL);
};

/** Dun metaal: een gouden draadje met ronde hoeken, een lichtere bovenrand en neuspads. */
BRILLEN.dunmetaal = (k) => {
  const { ez, hf } = k.H;
  glas(k, ['.lll.', 'g...g', 'g...g', '.ggg.'], { g: GOUD, l: GOUD_LICHT });
  brug(k, ez + 1, GOUD);
  // Neuspads: een blokje voor het gezicht, naast de neus.
  glas(k, ['....p'], { p: '#E3E7EE' }, { y: hf + 1, z: ez - 1 });
  poten(k, ez + 1, GOUD);
};

/** Oversized: groot en bordeaux, van de wenkbrauwen tot op de wangen. */
BRILLEN.oversized = (k) => {
  const { ez } = k.H;
  const c = '#8E2B3A';
  glas(k, ['lllll', 'f...f', 'f...f', 'f...f', 'f...f', '.fff.'], { f: c, l: k.shade(c, 1.15) }, { z: ez + 3 });
  brug(k, ez + 2, c);
  poten(k, ez + 2, c);
};

/** Randloos: enkel de randen van het glas, een brugje, montagepuntjes en een glinstering. */
BRILLEN.randloos = (k) => {
  const { ez } = k.H;
  const c = '#919BAE';
  glas(k, ['.ggg.', 'm...m', 'g...g', '.hgg.'], { g: tint(k, '#B5D3EA', 0.45), m: c, h: '#F4F9FF' });
  brug(k, ez + 1, c);
  poten(k, ez + 1, c);
};

/** Plakbandbril: een zwart montuur, met wit plakband rond de brug. */
BRILLEN.plakband = (k) => {
  const { ez } = k.H;
  const f = '#1B1E26';
  glas(k, ['fffff', 'f...f', 'f...f', 'fffff'], { f });
  // Het plakband om de brug: drie rijen, de randen wat grijzer.
  brug(k, ez + 2, '#D9DDE6');
  brug(k, ez + 1, WIT);
  brug(k, ez, '#E3E6EC');
  poten(k, ez + 1, f);
};

/** Leesbril: halve maantjes onder de ogen, een brug op het puntje van de neus, en een kettinkje. */
BRILLEN.lees = (k) => {
  const { v, H } = k;
  const { ez, hf } = H;
  const c = '#2F5DA8';
  glas(k, ['fgggf', '.fff.'], { f: c, g: tint(k, GLAS, 0.4) }, { z: ez - 1 });
  brug(k, ez - 1, c, hf + 1);
  // De pootjes klimmen van het scharnier schuin naar het oor.
  for (let y = H.cy + 1; y < hf; y++) {
    const z = Math.min(ez + 1, ez - 1 + (hf - 1 - y));
    v.zij(H.hx0 - 1, H.hx1, y, z, c);
    for (let x = H.hx1 + 1; x >= H.hx0; x--)
      if (v.g(x, y, z)) {
        v.p(x, y, z, c);
        break;
      }
  }
  // Het kettinkje hangt aan de pootjes in een boog onder het oor.
  const ketting = [GOUD_LICHT, GOUD];
  [
    [hf - 1, ez - 2],
    [hf - 2, ez - 3],
    [hf - 3, ez - 4],
    [hf - 4, ez - 4],
    [hf - 5, ez - 3],
  ].forEach(([y, z], i) => {
    v.p(H.hx0 - 1, y, z, ketting[i % 2]);
    v.p(H.hx1, y, z, ketting[i % 2]);
  });
};

/** Slimme bril: grafiet, een dikker pootje met de batterij, een cameraatje en een lichtend prisma. */
BRILLEN.slim = (k) => {
  const { v, H } = k;
  const { ez, hf } = H;
  const f = '#2E323D';
  glas(k, ['.fff.', 'f...f', 'f...f', '.fff.'], { f });
  brug(k, ez + 1, f);
  poten(k, ez + 1, '#46506A');
  // De batterij: het rechterpootje (hoog in x) twee rijen dik.
  for (let y = H.cy + 1; y < hf - 1; y++)
    for (let x = H.hx1 + 1; x >= H.hx0; x--)
      if (v.g(x, y, ez + 2)) {
        v.p(x, y, ez + 2, '#46506A');
        break;
      }
  // Het prisma voor de bovenhoek van het glas, en de camera aan het scharnier.
  const x0 = spiegel(k, H.cx - 6);
  v.p(x0 - 1, hf + 1, ez + 2, '#7FE9EE');
  v.p(x0, hf + 1, ez + 2, '#B8F6F8');
  v.p(x0, hf, ez + 3, ZWART);
  v.p(x0, hf + 1, ez + 3, '#FFFFFF');
};

// ── Zonnebrillen: bewust dicht ──────────────────────────────────────────────

/** Een zonnebril zoals `zon`: vijf breed, vier hoog, de onderhoeken af, met een glinstering. */
function zonnebril(k: FaceKit, f: Pen, g: Pen, h: Pen, tip?: string) {
  const { ez } = k.H;
  glas(k, ['fffff', 'fhggf', 'fgggf', '.fff.'], { f, g, h });
  brug(k, ez + 2, f);
  brug(k, ez + 1, f);
  poten(k, ez + 1, typeof f === 'string' ? f : ZWART, tip);
}

/** VTK-zonnebril: een geel montuur met navy glazen. */
BRILLEN.vtkzon = (k) => zonnebril(k, VTK_GEEL, VTK_NAVY, '#4F7FD0', VTK_NAVY);

/** Pilotenbril: druppels die naar buiten hangen, een gouden draadje en groen glas dat onderaan oplicht. */
BRILLEN.piloten = (k) => {
  const { ez } = k.H;
  const g: Pen = (_x, z) => k.mix('#2F3B2E', '#6E7B5A', Math.max(0, Math.min(1, (ez + 1 - z) / 3)));
  glas(k, ['fffff', 'fhggf', 'fgggf', 'fggf.', '.ff..'], { f: GOUD, g, h: '#8E9C78' });
  brug(k, ez + 2, GOUD);
  poten(k, ez + 1, GOUD);
};

/** Ronde zonnebril: donkere rondjes in een gouden draadje. */
BRILLEN.rondzon = (k) => {
  const { ez } = k.H;
  glas(k, ['.fff.', 'fhggf', 'fgggf', '.sss.'], { f: GOUD, s: GOUD_DONKER, g: '#1F2330', h: '#6E7C99' });
  brug(k, ez + 1, GOUD);
  poten(k, ez + 1, GOUD);
};

/** Cat-eye zonnebril: wit, donker glas, en een vleugeltje van twee aan de buitenkant. */
BRILLEN.kattenoogzon = (k) => {
  const { H } = k;
  const { ez, hf } = H;
  glas(k, ['w....', 'wwwww', 'whggw', 'wgggw', 'ssss.'], { w: WIT, s: '#D9DDE6', g: '#2A2F3A', h: '#8796B4' }, { z: ez + 3 });
  for (const x of [H.hx0, H.hx1 - 1]) {
    k.v.p(x, hf, ez + 3, WIT);
    k.v.p(x, hf, ez + 4, WIT);
  }
  brug(k, ez + 1, WIT);
  poten(k, ez + 1, WIT);
};

/** Smalle zonnebril: jaren negentig, enkel een bovenrand en de buitenkant, oranjerood glas. */
BRILLEN.smal = (k) => {
  const { ez } = k.H;
  const f = ZWART;
  glas(k, ['fffff', 'fgggg', 'fgggg'], { f, g: tint(k, '#D9543A', 0.72) });
  brug(k, ez + 2, f);
  poten(k, ez + 2, f);
};

/** Spiegelbril: per rij een andere kleur, met een schuine glinstering. */
BRILLEN.spiegel = (k) => {
  const { ez } = k.H;
  const f = '#46506A';
  const rijen = ['#4F7FD0', '#7A5BC7', '#E79AA8'];
  const g: Pen = (_x, z) => rijen[Math.min(2, Math.max(0, ez + 2 - z))];
  glas(k, ['fffff', 'fhggf', 'fghgf', 'fgggf', '.fff.'], { f, g, h: '#FFFFFF' }, { z: ez + 3 });
  brug(k, ez + 2, f);
  poten(k, ez + 2, f);
};

/** Roze bril: ronde glazen in een gouden draadje, alles door een roze bril. */
BRILLEN.rozebril = (k) => {
  const { ez } = k.H;
  glas(k, ['.fff.', 'fgggf', 'fgggf', '.sss.'], { f: GOUD, s: GOUD_DONKER, g: tint(k, '#F2A7B5', 0.5) });
  brug(k, ez + 1, GOUD);
  poten(k, ez + 1, GOUD);
};

/** 3D-bril: wit karton met een brede bovenrand, links rood en rechts cyaan. */
BRILLEN.driede = (k) => {
  const { ez } = k.H;
  glas(k, ['fffff', 'fffff', 'f...f', 'f...f', 'fffff'], { f: WIT }, { z: ez + 3 });
  glas(k, ['ggg', 'ggg'], { g: tint(k, '#D5453A', 0.6) }, { z: ez + 1, dx: 1, kant: 'laag' });
  glas(k, ['ggg', 'ggg'], { g: tint(k, '#3FB7C9', 0.6) }, { z: ez + 1, dx: 1, kant: 'hoog' });
  for (let z = ez - 1; z <= ez + 3; z++) if (z !== ez - 1) brug(k, z, WIT);
  poten(k, ez + 2, WIT);
};

/** Ooglapje over zijn rechteroog; het touwtje loopt schuin over het voorhoofd en rond het hoofd. */
BRILLEN.ooglapje = (k) => {
  const { H } = k;
  const { ez, cx } = H;
  const c = ZWART;
  glas(k, ['.ppp.', 'ppppp', 'ppppp', '.ppp.'], { p: c }, { kant: 'laag' });
  glas(k, ['..s..'], { s: '#3A3F4C' }, { kant: 'laag', z: ez + 1 });
  // Over het voorhoofd: van de binnenhoek van de lap schuin omhoog naar de andere kant.
  for (const [x, z] of [
    [cx - 1, ez + 2],
    [cx, ez + 3],
    [cx + 1, ez + 3],
    [cx + 2, ez + 4],
    [cx + 3, ez + 4],
    [cx + 4, ez + 5],
    [cx + 5, ez + 5],
    [cx + 6, ez + 5],
  ])
    voorste(k, x, z, c);
  voorste(k, cx - 7, ez + 2, c);
  // Rond het hoofd: links op de hoogte van de lap, rechts klimt het mee naar het voorhoofd.
  const { v } = k;
  for (let y = Math.max(0, H.hy0 - 10); y < H.hf; y++) {
    for (let x = 0; x < cx; x++)
      if (v.g(x, y, ez + 2)) {
        v.p(x, y, ez + 2, c);
        break;
      }
    const z = y > H.cy ? ez + 2 + Math.round((3 * (y - H.cy)) / (H.hf - H.cy)) : ez + 2;
    for (let x = v.X - 1; x >= cx; x--)
      if (v.g(x, y, z)) {
        v.p(x, y, z, c);
        break;
      }
  }
  for (let x = 0; x < v.X; x++)
    for (let y = 0; y < H.cy; y++)
      if (v.g(x, y, ez + 2)) {
        v.p(x, y, ez + 2, c);
        break;
      }
};

/** Zwembril: twee kommetjes met blauw spiegelglas, een neusbandje en een dun bandje. */
BRILLEN.zwembril = (k) => {
  const { ez } = k.H;
  const s = ZWART;
  riem(k, ez + 1, s);
  glas(k, ['.rrr.', 'rhggr', 'rgggr', '.rrr.'], { r: '#7FB7DA', g: tint(k, '#2F86C8', 0.62), h: '#E8F6FF' });
  brug(k, ez + 1, s);
};

/** Koersbril: één schild van hoek tot hoek dat opzij doorloopt, van oranje naar rood, met een witte bovenbalk. */
BRILLEN.koers = (k) => {
  const { H } = k;
  const { ez, cx } = H;
  const g: Pen = (_x, z) => k.mix('#F2994A', '#E5534B', Math.max(0, Math.min(1, (ez + 2 - z) / 3)));
  glas(k, ['ggggg', 'gghgg', 'ghggg', 'gggg.'], { g, h: '#FFFFFF' });
  for (let z = ez; z <= ez + 2; z++) brug(k, z, g);
  rij(k, cx - 7, cx - 1, ez + 3, WIT);
  hoek(k, ez - 1, ez + 2, g);
  hoek(k, ez + 3, ez + 3, WIT);
  poten(k, ez + 2, WIT);
};

/** Skibril: één brede bril voor het gezicht, wit montuur, spiegelglas van oranje naar blauw, een brede band. */
BRILLEN.ski = (k) => {
  const { H } = k;
  const { ez, hf, cx } = H;
  const kleuren = ['#F2994A', '#E0607E', '#8E5BC7', '#4F7FD0'];
  riem(k, ez + 1, (_x, z) => (z === ez + 1 ? ZWART : '#3A3F4C'), 2);
  for (let x = H.hx0; x < H.hx1; x++)
    for (let z = ez - 1; z <= ez + 3; z++) {
      const neus = z === ez - 1 && Math.abs(x - cx + 0.5) < 2;
      if (neus) continue;
      const rand = x === H.hx0 || x === H.hx1 - 1 || z === ez - 1 || z === ez + 3;
      const i = Math.min(3, ez + 2 - z + (Math.abs(x - cx + 0.5) > 4 ? 1 : 0));
      k.v.p(x, hf + 1, z, rand ? WIT : kleuren[Math.max(0, i)]);
    }
  k.v.p(H.hx0 + 2, hf + 1, ez + 2, '#FFFFFF');
  k.v.p(H.hx0 + 3, hf + 1, ez + 1, '#FFFFFF');
  // De zijkanten van de bril, terug naar de band.
  for (const x of [H.hx0, H.hx1 - 1]) for (let z = ez - 1; z <= ez + 3; z++) k.v.p(x, hf, z, WIT);
};

/** Pixelbril: een zwarte balk en twee glazen met een trapje onderaan, de glinstering schuin. */
BRILLEN.pixel = (k) => {
  const { ez } = k.H;
  const b = '#14161C';
  glas(k, ['bbbbb', 'bwbbb', 'bbwbb', '.bbb.'], { b, w: WIT });
  brug(k, ez + 2, b);
  brug(k, ez + 1, b);
  poten(k, ez + 2, b);
};

/** Duikbril: één zwarte rand rond beide ogen met een neuszakje, en een snorkel opzij. */
BRILLEN.duikbril = (k) => {
  const { v, H } = k;
  const { ez, hf, cx, hz0 } = H;
  const r = ZWART;
  const o = '#F08A2C';
  riem(k, ez + 1, r);
  const glasje = tint(k, '#7CC6EA', 0.42);
  glas(k, ['rrrrr', 'rhggg', 'rgggg', 'rgggg', 'rrrr.'], { r, g: glasje, h: '#FFFFFF' }, { z: ez + 3 });
  for (let z = ez; z <= ez + 2; z++) brug(k, z, glasje);
  brug(k, ez + 3, r);
  // Het neuszakje: de rand loopt rond de neus naar beneden.
  for (const x of [cx - 2, cx + 1]) v.p(x, hf, ez - 2, r);
  brug(k, ez - 2, r);
  // De snorkel: het mondstuk in de mondhoek, de buis opzij en dan langs het hoofd omhoog.
  const mond = hz0 + 2;
  for (const x of [cx - 3, cx - 2]) v.p(x, hf + 1, mond, r);
  for (let x = cx - 4; x >= H.hx0 - 2; x--) v.p(x, hf + 1, mond, o);
  for (const y of [hf, hf - 1]) v.p(H.hx0 - 2, y, mond, o);
  const boven = H.hz1 + 2;
  for (let z = mond + 1; z <= boven; z++) v.p(H.hx0 - 2, hf - 1, z, z >= boven - 1 || z === ez + 1 ? r : o);
};

/** Slaapmasker: een paarse band over de ogen met twee geborduurde gesloten oogjes. */
BRILLEN.slaapmasker = (k) => {
  const { ez } = k.H;
  const m = '#A68BD9';
  const d = '#4A3A7A';
  const s = '#C2ADEB';
  riem(k, ez + 1, m, 2);
  // Geborduurde gesloten oogjes: een boogje met twee wimpers eronder.
  glas(k, ['sssss', 'mmmmm', 'dmmmd', 'mdddm', 'mdmdm'], { m, d, s }, { z: ez + 3 });
  for (let z = ez - 1; z <= ez + 3; z++) brug(k, z, z === ez + 3 ? s : m);
  hoek(k, ez - 1, ez + 3, (_x, z) => (z === ez + 3 ? s : m));
};

/** Aulabril: witte glazen met grote geschilderde pupillen: klaarwakker in de aula terwijl jij slaapt. */
BRILLEN.aula = (k) => {
  const { ez } = k.H;
  const f = '#46506A';
  glas(k, ['fffff', 'fwkhf', 'fwkkf', 'fwwwf', '.fff.'], { f, w: WIT, k: '#14161C', h: '#FFFFFF' }, { z: ez + 3 });
  brug(k, ez + 2, f);
  poten(k, ez + 2, f);
};

/** Regenboogbril: ronde glazen in wit, met banden rood, geel en blauwgroen. */
BRILLEN.regenboogbril = (k) => {
  const { ez } = k.H;
  glas(k, ['.fff.', 'frrrf', 'fyyyf', 'ftttf', '.fff.'], { f: WIT, r: tint(k, '#E5534B', 0.7), y: tint(k, '#FFD23F', 0.7), t: tint(k, '#2FA39A', 0.7) }, { z: ez + 3 });
  brug(k, ez + 1, WIT);
  poten(k, ez + 2, WIT);
};

/** Komkommers: twee schijfjes op de ogen, een dag in de spa voor de examens. */
BRILLEN.komkommers = (k) => {
  const { ez } = k.H;
  glas(k, ['.rrr.', 'rfsfr', 'rsfsr', 'rfsfr', '.rrr.'], { r: '#2E7A3E', f: '#A8D88A', s: '#E8F3C8' }, { z: ez + 3 });
};

/** Vermomming: een zwart montuur met borstelige wenkbrauwen, een grote neus en een snor. */
BRILLEN.vermomming = (k) => {
  const { v, H } = k;
  const { ez, hf, cx, hz0 } = H;
  const f = '#1B1E26';
  glas(k, ['fffff', 'f...f', 'f...f', 'fffff'], { f });
  brug(k, ez + 1, f);
  // Borstelige wenkbrauwen.
  glas(k, ['b.bb.', 'bbbbb'], { b: f }, { z: ez + 4 });
  // De neus: twee breed, drie hoog, twee diep, onderaan donkerder.
  for (const y of [hf + 1, hf + 2]) for (let z = hz0 + 4; z <= hz0 + 6; z++) for (const x of [cx - 1, cx]) v.p(x, y, z, z === hz0 + 4 ? '#D98A72' : '#F0A890');
  // Een borstelige snor onder de neus.
  rij(k, cx - 5, cx - 1, hz0 + 3, f, hf + 1);
  rij(k, cx - 4, cx - 2, hz0 + 2, f, hf + 1);
  poten(k, ez + 1, f);
};

/** Sterrenbril: twee gouden sterren, het glas tint de ogen amber. */
BRILLEN.sterren = (k) => {
  const { ez } = k.H;
  const r = '#EDBD22';
  // Zeven breed: de armen raken in het midden (de brug) en steken opzij buiten het gezicht.
  glas(
    k,
    ['...r...', '..rhr..', 'rrgggrr', '.rgggr.', '.rgggr.', '.rr.rr.', '.r...r.'],
    { r, g: tint(k, '#FFB52E', 0.5), h: '#FFF6C8' },
    { z: ez + 4, dx: -1 },
  );
  poten(k, ez + 2, r);
};

/** Monocle: een gouden ring rond zijn linkeroog, en een kettinkje langs de wang naar de kraag. */
BRILLEN.monocle = (k) => {
  const { v, H } = k;
  const { ez, hf } = H;
  const r = '#D9A91A';
  glas(k, ['.rlr.', 'r...r', 'r...r', '.rrr.'], { r, l: GOUD_LICHT }, { kant: 'hoog' });
  const x = spiegel(k, H.cx - 6);
  const ketting = ['#B8902E', r];
  [
    [x, hf, ez - 2],
    [x + 1, hf - 1, ez - 3],
    [x + 1, hf - 1, ez - 4],
    [x + 2, hf - 2, ez - 5],
    [x + 2, hf - 2, ez - 6],
    [x + 2, hf - 3, ez - 7],
    [x + 2, hf - 3, ez - 8],
    [x + 1, hf - 4, ez - 9],
  ].forEach(([px, py, pz], i) => {
    if (i === 0 || !v.g(px, py, pz)) v.p(px, py, pz, ketting[i % 2]);
  });
};

/** Rolluikbril: neongroene latjes, de ogen kijken tussen de spleten door. */
BRILLEN.rolluik = (k) => {
  const { ez, cx } = k.H;
  const f = '#7DDB5A';
  const s = '#5FB843';
  glas(k, ['fffff', 's...s', 'fffff', 's...s', 'fffff'], { f, s });
  rij(k, cx - 2, cx - 1, ez + 2, f);
  rij(k, cx - 2, cx - 1, ez, f);
  poten(k, ez + 2, f);
};

/** Zonnepaneelbril: donkerblauwe cellen met zilveren banen: een zonnebril die oplaadt. */
BRILLEN.zonnepaneel = (k) => {
  const { ez } = k.H;
  const f = '#919BAE';
  glas(k, ['fffff', 'fhccf', 'fbbbf', 'fcccf', 'fffff'], { f, c: '#23408A', b: '#C9D1DE', h: '#6F9BE0' }, { z: ez + 3 });
  brug(k, ez + 2, f);
  poten(k, ez + 2, f);
};

// ── Opvallend ───────────────────────────────────────────────────────────────

/** VTK-feestbril: een gele plaat met navy glazen, met bovenop de zaag van het logo. */
BRILLEN.vtkfeest = (k) => {
  const { H } = k;
  const { ez, cx } = H;
  glas(k, ['yyyyy', 'yhnny', 'ynnny', '.ggg.'], { y: VTK_GEEL, n: VTK_NAVY, h: WIT, g: GOUD });
  brug(k, ez + 2, VTK_GEEL);
  brug(k, ez + 1, VTK_GEEL);
  // De zaag uit het logo: tanden die naar rechts hoger worden, de hoogste steekt buiten het hoofd.
  const zaag = ['.............x', '..........x.xx', '......x..xx.xx', '..x..xx.xxx.xx', 'xxxxxxxxxxxx..'];
  zaag.forEach((rij, r) => {
    for (let c = 0; c < rij.length; c++) {
      if (rij[c] !== 'x') continue;
      const x = cx - 6 + c;
      const z = ez + 7 - r;
      // Buiten het hoofd staat de hoogste tand los in de lucht, naast het haar.
      if (x >= H.hx1) k.v.p(x, H.hf, z, VTK_GEEL);
      else voorste(k, x, z, VTK_GEEL);
    }
  });
  poten(k, ez + 1, VTK_GEEL);
};

/** Vizier: één lichtende cyaan band voor de ogen, in een donkere behuizing die opzij naar achter loopt. */
BRILLEN.vizier = (k) => {
  const { v, H } = k;
  const { ez, hf, cx } = H;
  const h = '#2B3B62';
  for (let x = H.hx0; x < H.hx1; x++) {
    v.p(x, hf + 1, ez - 1, h);
    v.p(x, hf + 1, ez + 2, h);
    const kern = x === cx - 5 || x === cx - 4;
    for (const z of [ez, ez + 1]) v.p(x, hf + 1, z, kern ? '#C9F6F8' : '#5FE0E6');
  }
  for (const x of [H.hx0, H.hx1 - 1]) for (let z = ez - 1; z <= ez + 2; z++) v.p(x, hf, z, h);
  hoek(k, ez - 1, ez + 2, h);
  poten(k, ez + 1, h);
  poten(k, ez, h);
};

/** Maskerade: een gouden masker met kant langs de bovenrand, en een veer die boven het hoofd uitsteekt. */
BRILLEN.maskerade = (k) => {
  const { v, H } = k;
  const { ez, hf } = H;
  const g = '#EDBD22';
  const l = ZWART;
  const kant: Pen = (x, z) => ((x + z) % 2 === 0 ? l : g);
  riem(k, ez + 2, l);
  glas(k, ['k....', 'kkkk.', 'ggggg', 'g...g', 'g...g', '.ggg.'], { k: kant, g }, { z: ez + 4 });
  for (let z = ez; z <= ez + 2; z++) brug(k, z, g);
  hoek(k, ez, ez + 2, g);
  // De veer: een schacht schuin omhoog naast het hoofd, paars buiten en blauwgroen binnen.
  const schacht = '#F0E6CC';
  const paars = '#7A5BC7';
  const groen = '#2F8F8A';
  const z0 = ez + 4;
  for (let i = 0; i < 10; i++) {
    const sx = H.hx0 - 1 - Math.floor((i + 1) / 3);
    v.p(sx, hf, z0 + i, schacht);
    if (i >= 1 && i <= 8) v.p(sx - 1, hf, z0 + i, paars);
    if (i >= 2 && i <= 7 && !v.g(sx + 1, hf, z0 + i)) v.p(sx + 1, hf, z0 + i, groen);
  }
  v.p(H.hx0 - 5, hf, z0 + 10, paars);
};

/** Scoopbril: een groen oplichtend scherm met een sinus die van het ene glas naar het andere loopt. */
BRILLEN.scoop = (k) => {
  const { ez, cx } = k.H;
  const f = '#1B1E26';
  glas(k, ['fffff', 'fgggf', 'fgggf', 'fgggf', 'fffff'], { f, g: korrel(k, '#0F2A22', '#1E4A3A', 3) }, { z: ez + 3 });
  brug(k, ez + 1, f);
  // De sinus: een top in het ene glas en een dal in het andere.
  const golf = [1, 2, 1];
  for (let i = 0; i < 3; i++) {
    k.v.p(cx - 5 + i, k.H.hf, ez + golf[i], '#7DFF9A');
    k.v.p(cx + 2 + i, k.H.hf, ez + 2 - golf[i], '#7DFF9A');
  }
  poten(k, ez + 2, f);
};

/** Heelalbril: ronde glazen in diep paars met sterren en een roze nevel, in elk glas anders. */
BRILLEN.heelal = (k) => {
  const { v, H } = k;
  const { ez, hf, cx } = H;
  const f = ZWART;
  glas(k, ['.fff.', 'fgggf', 'fgggf', 'fgggf', '.fff.'], { f, g: '#2A1E5C' }, { z: ez + 3 });
  brug(k, ez + 1, f);
  const sterren: [number, number, string][] = [
    [cx - 5, ez + 2, '#FFFFFF'],
    [cx - 3, ez, '#FFFFFF'],
    [cx - 4, ez + 1, VTK_GEEL],
    [cx - 5, ez, '#C0609A'],
    [cx - 4, ez, '#7A3E8A'],
    [cx + 4, ez + 2, '#FFFFFF'],
    [cx + 2, ez + 1, '#FFFFFF'],
    [cx + 3, ez, VTK_GEEL],
    [cx + 4, ez + 1, '#C0609A'],
    [cx + 3, ez + 2, '#7A3E8A'],
  ];
  for (const [x, z, c] of sterren) v.p(x, hf, z, c);
  poten(k, ez + 2, f);
};

/** Loepbril: een dun montuur met twee loepjes voor de ogen en een lampje op de brug. Om te solderen of te opereren. */
BRILLEN.loep = (k) => {
  const { v, H } = k;
  const { ez, hf, cx } = H;
  const f = ZWART;
  glas(k, ['fffff', 'f...f', 'f...f', 'fffff'], { f });
  brug(k, ez + 1, f);
  for (const x of [cx - 4, cx - 3]) {
    for (const z of [ez, ez + 1]) {
      v.p(x, hf + 1, z, GOUD);
      v.p(spiegel(k, x), hf + 1, z, GOUD);
      const lens = x === cx - 4 && z === ez + 1 ? '#FFFFFF' : '#7FB7DA';
      v.p(x, hf + 2, z, lens);
      v.p(spiegel(k, x), hf + 2, z, lens);
    }
  }
  brug(k, ez + 2, '#FFFFFF', hf + 1);
  brug(k, ez + 2, f);
  poten(k, ez + 1, f);
};

/** Robotoog: een stalen plaat over zijn linkeroog met een rood lichtend oog, en een kabel naar het oor. */
BRILLEN.robotoog = (k) => {
  const { v, H } = k;
  const { ez, hf } = H;
  const s = '#AEB7C6';
  glas(k, ['bssss', 'ssrrs', 'ssrrs', 'ddddb'], { s, d: '#919BAE', b: '#6B7488', r: '#E5322B' }, { kant: 'hoog' });
  v.p(spiegel(k, H.cx - 4), hf, ez + 1, '#FF9A8A');
  brug(k, ez + 1, '#919BAE');
  // De kabel: van de hoek langs de zijkant tot aan het oor.
  const kabel = '#46506A';
  for (let y = H.cy + 2; y < hf; y++)
    for (let x = H.hx1 + 1; x >= H.hx0; x--)
      if (v.g(x, y, ez + 2)) {
        v.p(x, y, ez + 2, kabel);
        break;
      }
};

// ── Gadgets ─────────────────────────────────────────────────────────────────

/** Steampunkbril: koperen ringen met klinknagels, amberkleurig glas, een klapvergrootglas en een leren band. */
BRILLEN.steampunk = (k) => {
  const { v, H } = k;
  const { ez, hf } = H;
  const m = GOUD;
  riem(k, ez + 1, '#6B4A35', 2);
  // Gespen: opzij net achter het gezicht.
  for (const y of [H.cy + 1, H.cy + 2])
    for (const z of [ez + 1, ez + 2]) {
      v.zij(H.hx0 - 3, H.hx1, y, z, m);
      for (let x = H.hx1 + 2; x >= H.hx0; x--)
        if (v.g(x, y, z)) {
          v.p(x, y, z, m);
          break;
        }
    }
  glas(k, ['.kmk.', 'mgggm', 'kgggk', '.sss.'], { m, s: '#8A6A1F', k: '#9A5A2B', g: tint(k, '#B5651D', 0.55) });
  brug(k, ez + 1, m);
  // Het vergrootglas hangt aan een armpje over de bovenste buitenhoek van het linkse glas.
  v.p(H.hx0 + 1, hf + 1, ez + 3, m);
  v.p(H.hx0 + 2, hf + 1, ez + 3, m);
  v.p(H.hx0 + 1, hf + 1, ez + 2, m);
  v.p(H.hx0 + 2, hf + 1, ez + 2, '#CFEFFF');
};

/** Nachtkijker: twee buisjes met lichtgroene lenzen, op een band rond het hoofd en over de kruin. */
BRILLEN.nachtkijker = (k) => {
  const { v, H } = k;
  const { ez, hf, cx } = H;
  const h = '#3A4048';
  riem(k, ez + 2, h, 2);
  kruin(k, h, ez + 2);
  for (const x of [cx - 5, cx - 4, cx - 3]) {
    for (let z = ez - 1; z <= ez + 2; z++) {
      v.p(x, hf + 1, z, '#2E323D');
      v.p(spiegel(k, x), hf + 1, z, '#2E323D');
    }
    for (const z of [ez, ez + 1]) {
      const lens = x === cx - 4 && z === ez + 1 ? '#E0FFC8' : '#8CFF5A';
      v.p(x, hf + 2, z, lens);
      v.p(spiegel(k, x), hf + 2, z, lens);
    }
  }
  for (const z of [ez + 2, ez + 3]) brug(k, z, h, hf + 1);
  glas(k, ['hhhhh'], { h }, { z: ez + 3 });
  hoek(k, ez + 2, ez + 3, h);
};

/** Diamantbril: een zonnebril met een montuur van ijs, en fonkels die ervoor zweven. */
BRILLEN.diamant = (k) => {
  const { v, H } = k;
  const { ez, hf, cx } = H;
  const ijs = ['#FFFFFF', '#CFE9F7', '#9FD3EE'];
  const f: Pen = (x, z) => ijs[((x < cx ? x : spiegel(k, x)) + z) % 3];
  glas(k, ['fffff', 'fhggf', 'fgggf', '.ffff'], { f, g: '#1F2330', h: '#8796B4' });
  brug(k, ez + 2, f);
  brug(k, ez + 1, f);
  for (const [x, z] of [
    [H.hx0, ez + 4],
    [H.hx1 - 1, ez + 5],
    [cx - 3, ez + 6],
    [cx + 2, ez - 2],
  ])
    v.p(x, hf + 1, z, '#FFFFFF');
  poten(k, ez + 2, ijs[1]);
};

/** Laserbril: donkerrood met lichtend glas, en twee laserstralen recht vooruit. */
BRILLEN.laser = (k) => {
  const { v, H } = k;
  const { ez, hf, cx } = H;
  const f = '#3A1D24';
  glas(k, ['fffff', 'fgggf', 'fgggf', '.fff.'], { f, g: '#C8372D' });
  brug(k, ez + 1, f);
  for (let y = hf + 1; y < v.Y; y++) {
    const eind = y >= v.Y - 2;
    const c = eind ? (y === v.Y - 1 ? '#FFE3DE' : '#FF9A8A') : (y - hf) % 2 === 0 ? '#FFC2B8' : '#FF4B3E';
    v.p(cx - 4, y, ez + 1, c);
    v.p(spiegel(k, cx - 4), y, ez + 1, c);
  }
  poten(k, ez + 1, f);
};

/** V, T en K, elk drie breed, een kolom ertussen. */
const VTK_LETTERS = ['#.#.###.#.#', '#.#..#..##.', '.#...#..#.#'];

/** VTK-ledbril: een navy ledpaneel voor de ogen met VTK in geel, en zwakke puntjes waar niets brandt. */
BRILLEN.vtkled = (k) => {
  const { v, H } = k;
  const { ez, hf } = H;
  const x0 = H.hx0;
  const x1 = H.hx1 - 1;
  for (let x = x0; x <= x1; x++)
    for (let z = ez - 1; z <= ez + 3; z++) {
      const rand = x === x0 || x === x1 || z === ez - 1 || z === ez + 3;
      const letter = VTK_LETTERS[ez + 2 - z]?.[x - x0 - 2] === '#';
      v.p(x, hf + 1, z, letter ? VTK_GEEL : rand ? VTK_NAVY : (x + z) % 2 === 0 ? '#3A3A2A' : '#1A2547');
    }
  for (let z = ez - 1; z <= ez + 3; z++) {
    v.p(x0, hf, z, VTK_NAVY);
    v.p(x1, hf, z, VTK_NAVY);
  }
  poten(k, ez + 2, VTK_NAVY);
};

// ── Namen en prijzen ────────────────────────────────────────────────────────

Object.assign(NAMEN, {
  vtkhalfrand: { nl: 'VTK-halfrand', en: 'VTK half-rim', prijs: 0 },
  dunmetaal: { nl: 'Dun metaal', en: 'Thin metal', prijs: 0 },
  oversized: { nl: 'Oversized', en: 'Oversized', prijs: 0 },
  randloos: { nl: 'Randloos', en: 'Rimless', prijs: 0 },
  vtkzon: { nl: 'VTK-zonnebril', en: 'VTK shades', prijs: 40 },
  piloten: { nl: 'Pilotenbril', en: 'Aviators', prijs: 40 },
  rondzon: { nl: 'Ronde zonnebril', en: 'Round shades', prijs: 40 },
  kattenoogzon: { nl: 'Kattenoog-zonnebril', en: 'Cat-eye shades', prijs: 40 },
  smal: { nl: 'Smalle zonnebril', en: 'Slim shades', prijs: 40 },
  spiegel: { nl: 'Spiegelbril', en: 'Mirror shades', prijs: 40 },
  rozebril: { nl: 'Roze bril', en: 'Rose-tinted glasses', prijs: 40 },
  plakband: { nl: 'Plakbandbril', en: 'Taped glasses', prijs: 40 },
  lees: { nl: 'Leesbril', en: 'Reading glasses', prijs: 40 },
  driede: { nl: '3D-bril', en: '3D glasses', prijs: 40 },
  ooglapje: { nl: 'Ooglapje', en: 'Eye patch', prijs: 40 },
  zwembril: { nl: 'Zwembril', en: 'Swim goggles', prijs: 40 },
  koers: { nl: 'Koersbril', en: 'Cycling shades', prijs: 40 },
  ski: { nl: 'Skibril', en: 'Ski goggles', prijs: 60 },
  sterren: { nl: 'Sterrenbril', en: 'Star glasses', prijs: 60 },
  monocle: { nl: 'Monocle', en: 'Monocle', prijs: 60 },
  rolluik: { nl: 'Rolluikbril', en: 'Shutter shades', prijs: 60 },
  pixel: { nl: 'Pixelbril', en: 'Pixel shades', prijs: 60 },
  duikbril: { nl: 'Duikbril', en: 'Snorkel mask', prijs: 60 },
  slaapmasker: { nl: 'Slaapmasker', en: 'Sleep mask', prijs: 60 },
  aula: { nl: 'Aulabril', en: 'Lecture specs', hint: ['Klaarwakker in de aula', 'Wide awake in class'], prijs: 60 },
  regenboogbril: { nl: 'Regenboogbril', en: 'Rainbow shades', prijs: 60 },
  komkommers: { nl: 'Komkommers', en: 'Cucumber slices', prijs: 60 },
  vermomming: { nl: 'Vermomming', en: 'Disguise', prijs: 60 },
  zonnepaneel: { nl: 'Zonnepaneelbril', en: 'Solar shades', hint: ['Energie', 'Energy'], prijs: 60 },
  vtkfeest: { nl: 'VTK-feestbril', en: 'VTK party glasses', prijs: 120 },
  vizier: { nl: 'Vizier', en: 'Visor', prijs: 120 },
  maskerade: { nl: 'Maskerade', en: 'Masquerade mask', prijs: 120 },
  slim: { nl: 'Slimme bril', en: 'Smart glasses', hint: ['Computerwetenschappen', 'Computer science'], prijs: 120 },
  scoop: { nl: 'Scoopbril', en: 'Scope shades', hint: ['Elektrotechniek', 'Electrical'], prijs: 120 },
  heelal: { nl: 'Heelalbril', en: 'Galaxy shades', prijs: 120 },
  loep: { nl: 'Loepbril', en: 'Loupes', hint: ['Biomedisch', 'Biomedical'], prijs: 120 },
  robotoog: { nl: 'Robotoog', en: 'Robot eye', hint: ['Werktuigkunde', 'Mechanical'], prijs: 120 },
  steampunk: { nl: 'Steampunkbril', en: 'Steampunk goggles', prijs: 200 },
  nachtkijker: { nl: 'Nachtkijker', en: 'Night vision', prijs: 200 },
  diamant: { nl: 'Diamantbril', en: 'Diamond shades', prijs: 200 },
  laser: { nl: 'Laserbril', en: 'Laser eyes', prijs: 200 },
  vtkled: { nl: 'VTK-ledbril', en: 'VTK LED glasses', prijs: 300 },
} satisfies Record<string, Naam>);
