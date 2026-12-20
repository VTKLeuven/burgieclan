import type { BodyKit, Front, Paint } from '../voxel';
import type { Naam } from './namen';

/**
 * Meer extra's rond de hals (plaats `hals`) en gezichtsverf (plaats `gezicht`), 20 december
 * 2026. Elk tekent zichzelf met de `BodyKit`, na het hoofd, het haar en de kleren, en voor
 * een bril en een hoofddeksel. Een naam moet ook in `NAMEN` (met `plaats`) en in het contract
 * (`STUDY_LOOK_ITEMS.extras`) staan.
 *
 * Overgenomen uit een eerdere versie van de figuur op een kleiner raster (25 halsstukken en
 * 25 soorten schmink), en hier opnieuw getekend. De VTK-sjaal, de das, de stethoscoop en de
 * bloemenslinger staan al in `voxel.ts`; sproeten zijn `look.freckles`.
 *
 * Het lijf (`R`): de romp van `x0` tot `x1`, van `yb` (rug) tot `yf` (borst), van `zT0` tot
 * `zT1`; de hals zit rond (`cx`, `cy`) tussen `zT1 - 1` en de kin (`H.hz0`). De figuur kijkt
 * naar +y, een lage x is haar rechterkant.
 */

// ── Kleuren ─────────────────────────────────────────────────────────────────

const NAVY = '#1F2A4D';
const NAVY2 = '#22305A';
const GEEL = '#FFD23F';
const GOUD = '#EDBD22';
const GOUD2 = '#CF9E1F';
const WIT = '#F4F5F7';
const ZWART = '#23262F';
const STAAL = '#AEB7C6';

type Kit = BodyKit;

/** Hoe licht een kleur is, van 0 tot 1. */
function licht(c: string): number {
  const n = parseInt(c.slice(1), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

// ── Rond de hals: hulpjes ───────────────────────────────────────────────────

/**
 * Het voorste blokje van het lijf in kolom (x, z): de romp, de huid of wat erop gedrukt
 * staat, maar niet een baard die er onder de kin voor hangt. -1 als er niets is.
 */
function romp(k: Kit, x: number, z: number): number {
  const { v, R } = k;
  const huid = k.shade(k.skin, 0.88);
  for (let y = R.yf + 2; y >= R.yb - 1; y--) {
    const c = v.g(x, y, z);
    if (!c) continue;
    if (y < R.yf || z < R.zT1 - 4 || c === k.topc(x, y, z) || c === k.skin || c === huid) return y;
  }
  return -1;
}

/**
 * Een plat stuk voor de borst: rijen van boven naar onder vanaf `ztop`, kolommen vanaf `x0`,
 * `uit` blokjes voor het lijf en `dik` blokjes diep. Geeft de y van de voorkant, of -1.
 */
function plak(k: Kit, rijen: string[], kleuren: Record<string, Paint>, x0: number, ztop: number, uit = 1, dik = 1): number {
  let y = -1;
  rijen.forEach((rij, i) => {
    for (let j = 0; j < rij.length; j++) if (rij[j] !== '.') y = Math.max(y, romp(k, x0 + j, ztop - i));
  });
  if (y < 0) return -1;
  const yv = y + uit;
  rijen.forEach((rij, i) => {
    for (let j = 0; j < rij.length; j++) {
      const ch = rij[j];
      if (ch === '.') continue;
      for (let d = 0; d < dik; d++) k.v.p(x0 + j, yv - d, ztop - i, kleuren[ch]);
    }
  });
  return yv;
}

/**
 * Een rol rond de hals, zoals de sjaal: van `z0` tot `z1` (zonder het einde), `rx` blokjes
 * opzij van het midden, van y = `achter` tot y = `voor`. Onder de schouders legt ze zich over
 * het lijf; achter de hals blijft wat er al hangt (lang haar, een kap) erover.
 */
function rol(k: Kit, z0: number, z1: number, rx: number, achter: number, voor: number, kleur: Paint) {
  const { v, R } = k;
  for (let x = R.cx - rx; x < R.cx + rx; x++)
    for (let y = achter; y <= voor; y++)
      for (let z = z0; z < z1; z++) {
        if ((x === R.cx - rx || x === R.cx + rx - 1) && (y === achter || y === voor)) continue;
        const c = v.g(x, y, z);
        if (z < R.zT1) {
          if (y < R.yf && !(c && y >= R.yb)) continue;
        } else if (c && y < R.cy - 2) continue;
        v.p(x, y, z, kleur);
      }
}

/** Een uiteinde dat vooraan hangt: kolommen `x0` tot `x1` (zonder het einde), van `ztop` tot en met `zbot`. */
function slip(k: Kit, x0: number, x1: number, ztop: number, zbot: number, kleur: Paint, franje?: string, uit = 1) {
  let laatste = -1;
  for (let z = ztop; z >= zbot; z--) {
    let y = -1;
    for (let x = x0; x < x1; x++) y = Math.max(y, romp(k, x, z));
    if (y < 0) continue;
    laatste = y + uit;
    for (let x = x0; x < x1; x++) k.v.p(x, laatste, z, kleur);
  }
  if (!franje || laatste < 0) return;
  for (let x = x0; x < x1; x++) {
    k.v.p(x, laatste, zbot - 1, franje);
    if ((x - x0) % 2 === 0) k.v.p(x, laatste, zbot - 2, franje);
  }
}

/** Hetzelfde uiteinde, maar over de schouder naar achteren gegooid: het hangt op de rug. */
function rugslip(k: Kit, x0: number, x1: number, ztop: number, zbot: number, kleur: Paint, franje?: string) {
  const { v, R } = k;
  let laatste = -1;
  for (let z = ztop; z >= zbot; z--) {
    let y = v.Y;
    for (let x = x0; x < x1; x++)
      for (let yy = R.yb - 1; yy < R.yf; yy++)
        if (v.g(x, yy, z)) {
          y = Math.min(y, yy);
          break;
        }
    if (y === v.Y) continue;
    laatste = y - 1;
    for (let x = x0; x < x1; x++) if (!v.g(x, laatste, z)) v.p(x, laatste, z, kleur);
  }
  if (!franje || laatste < 0) return;
  for (let x = x0; x < x1; x++) {
    v.p(x, laatste, zbot - 1, franje);
    if ((x - x0) % 2 === 0) v.p(x, laatste, zbot - 2, franje);
  }
}

/**
 * Een boog over de borst, van de ene schouder naar de andere, als (x, z) van links naar
 * rechts: `w` blokjes opzij van de hals, `d` rijen diep. `vorm` 2 is een U, 1 een V.
 */
function boog(k: Kit, w: number, d: number, vorm = 2): [number, number][] {
  const { cx, zT1 } = k.R;
  const links: [number, number][] = [];
  let vorige = cx - 1 - w;
  for (let r = 0; r <= d; r++) {
    const hw = Math.round(w * Math.pow(Math.max(0, 1 - Math.pow(r / d, vorm)), 1 / vorm));
    const x = cx - 1 - hw;
    const z = zT1 - 1 - r;
    // Waar de boog vlak wordt, vult ze de rij bij.
    for (let xx = vorige + 1; xx < x; xx++) links.push([xx, z]);
    links.push([x, z]);
    vorige = x;
  }
  const rechts = links.map(([x, z]): [number, number] => [2 * cx - 1 - x, z]).reverse();
  return [...links, ...rechts];
}

/**
 * Een koord rond de hals: op de schouders en achter de hals (enkel waar nog niets is, zodat
 * lang haar erover valt), en vooraan als boog over de borst. `kleur` krijgt het hoeveelste
 * blokje van de boog. Geeft de punten van de boog met hun y.
 */
function koord(k: Kit, w: number, d: number, kleur: (i: number) => Paint, vorm = 2, uit = 1): [number, number, number][] {
  const { v, R } = k;
  const { cx, cy, zT1 } = R;
  const xl = cx - 1 - w;
  const xr = cx + w;
  const leeg = (x: number, y: number, z: number, c: Paint) => {
    if (!v.g(x, y, z)) v.p(x, y, z, c);
  };
  for (let x = xl; x <= xr; x++) leeg(x, cy - 3, zT1, kleur(x));
  for (let y = cy - 3; y < R.yf - 1; y++) {
    leeg(xl, y, zT1, kleur(y));
    leeg(xr, y, zT1, kleur(y + 1));
  }
  const punten: [number, number, number][] = [];
  boog(k, w, d, vorm).forEach(([x, z], i) => {
    const y = romp(k, x, z);
    if (y < 0) return;
    v.p(x, y + uit, z, kleur(i));
    punten.push([x, y + uit, z]);
  });
  return punten;
}

/** De onderste rij van een boog: waar een hanger aan komt. */
const onderaan = (k: Kit, d: number) => k.R.zT1 - 1 - d;

/** Een knit: om de twee rijen schuift de steek op. */
const brei =
  (a: string, b: string) =>
  (x: number, y: number, z: number): string =>
    (x + y + (z % 2)) % 2 === 0 ? a : b;

// ── De halsstukken ──────────────────────────────────────────────────────────

/** Een sjaal met twee uiteinden vooraan, ongelijk lang. */
function sjaal2(k: Kit, kleur: Paint, franje: string, lang = 10, kort = 7) {
  const { R } = k;
  rol(k, R.zT1 - 2, R.zT1 + 2, 5, R.yb - 1, R.yf, kleur);
  slip(k, R.cx - 4, R.cx - 1, R.zT1 - 2, R.zT1 - lang, kleur, franje);
  slip(k, R.cx + 1, R.cx + 4, R.zT1 - 2, R.zT1 - kort, kleur, franje, 2);
}

function wolsjaal(k: Kit) {
  sjaal2(k, brei('#D2992E', '#C08A26'), '#B07A1E');
}

function strepensjaal(k: Kit) {
  const strepen = ['#2B3B62', '#2A8C8C', '#EDE4D0', '#C8372D', '#E0A526'];
  sjaal2(k, (_x, _y, z) => strepen[((z % 5) + 5) % 5], '#EDE4D0', 11, 8);
}

function ruitsjaal(k: Kit) {
  // Rood met groene banden, marine waar ze kruisen, en om de vijf rijen een gele lijn.
  const ruit = (x: number, y: number, z: number) => {
    if (z % 5 === 0) return '#E0A526';
    const a = (x + y) % 3 === 0;
    const b = Math.floor(z / 2) % 2 === 1;
    return a && b ? '#1D2742' : a || b ? '#2F6B4A' : '#B93026';
  };
  sjaal2(k, ruit, '#B93026', 10, 7);
}

function strik(k: Kit) {
  const { v, R } = k;
  const { cx, zT1 } = R;
  const y = plak(k, ['bb....bb', 'bbbkkbbb', 'bb....bb'], { b: '#1D1F26', k: '#3A3E4A' }, cx - 4, zT1, 1);
  if (y < 0) return;
  // De knoop steekt een blokje verder uit, en erachter loopt het bandje naar de hals.
  v.p(cx - 1, y + 1, zT1 - 1, '#3A3E4A');
  v.p(cx, y + 1, zT1 - 1, '#2C2F38');
  for (let yy = R.cy; yy < y; yy++) for (const x of [cx - 1, cx]) if (!v.g(x, yy, zT1)) v.p(x, yy, zT1, '#1D1F26');
}

function ketting(k: Kit) {
  const d = 6;
  koord(k, 2, d, (i) => (i % 2 ? GOUD : GOUD2), 1.6);
  // Een hangertje: een gouden druppel met een licht puntje.
  plak(k, ['GY', 'GG', '.G'], { G: GOUD2, Y: GEEL }, k.R.cx - 1, onderaan(k, d) - 1, 1);
}

function nekkoptelefoon(k: Kit) {
  const { v, R } = k;
  const { cx, cy, zT1 } = R;
  const c = '#2E323D';
  const blauw = '#4F7FD0';
  // De band achter de hals, op de schouders.
  for (let x = cx - 5; x < cx + 5; x++) if (!v.g(x, cy - 3, zT1)) v.p(x, cy - 3, zT1, c);
  for (const x of [cx - 5, cx + 4]) for (let y = cy - 3; y < R.yf - 2; y++) if (!v.g(x, y, zT1)) v.p(x, y, zT1, c);
  // De schelpen rusten vooraan op de sleutelbeenderen, de buitenkant in het blauw.
  for (const [x0, buiten] of [
    [cx - 7, cx - 7],
    [cx + 4, cx + 6],
  ]) {
    for (let x = x0; x < x0 + 3; x++)
      for (let y = R.yf - 2; y <= R.yf; y++)
        for (let z = zT1 - 2; z < zT1 + 2; z++) {
          const rand = z === zT1 - 2 || z === zT1 + 1;
          v.p(x, y, z, x === buiten && !rand ? blauw : y === R.yf && !rand && x !== buiten ? '#454B5A' : c);
        }
  }
}

function lanyard(k: Kit) {
  const { v, R, H } = k;
  const d = 6;
  koord(k, 2, d, (i) => (i % 2 ? GEEL : NAVY), 1.3);
  const zc = onderaan(k, d);
  plak(k, ['ss'], { s: STAAL }, R.cx - 1, zc - 1, 1);
  // Je studentenkaart, met jezelf erop: je haar en je huid.
  let haar = '#5A3B26';
  for (let z = v.Z - 1; z >= H.hz0; z--) {
    const c = v.g(H.cx, H.cy, z);
    if (c) {
      haar = c;
      break;
    }
  }
  plak(
    k,
    ['NNNNYN', 'chhhcc', 'cssscg', 'cssscc', 'ccccgc', 'cggggc'],
    { N: NAVY, Y: GEEL, c: '#CFE0F4', h: haar, s: k.skin, g: '#6F86AC' },
    R.cx - 3,
    zc - 2,
    1,
    2,
  );
}

function bandana(k: Kit) {
  const { R } = k;
  const doek = (x: number, y: number, z: number) => ((x * 3 + y + z * 2) % 5 === 0 ? WIT : '#24508F');
  rol(k, R.zT1 - 1, R.zT1 + 2, 4, R.cy - 4, R.yf - 1, doek);
  // De punt vooraan, met de knoop erboven.
  plak(k, ['kkkkkkkk', 'bbbbbbbb', '.bbbbbb.', '..bbbb..', '...bb...'], { k: '#1B3F73', b: doek }, R.cx - 4, R.zT1 - 1, 1);
}

function parelketting(k: Kit) {
  // Parelmoer met een schaduw tussen twee parels, zodat ze ook op een wit shirt lezen.
  const parel = (i: number) => (i % 2 === 1 ? '#B9B0A2' : i % 4 === 0 ? '#FFFDF7' : '#EDE6D8');
  koord(k, 2, 4, parel, 2);
  koord(k, 3, 7, (i) => parel(i + 1), 2);
}

function fototoestel(k: Kit) {
  const { v, R } = k;
  const d = 8;
  koord(k, 2, d, () => '#262A33', 1.4);
  const zc = onderaan(k, d) - 1;
  const y = plak(k, ['ssssrs', 'bbbbbb', 'bbbbbb', 'bbbbbb'], { s: STAAL, r: '#C8372D', b: '#262A33' }, R.cx - 3, zc, 1, 2);
  if (y < 0) return;
  // De lens steekt uit, met het glas erin.
  for (let x = R.cx - 2; x < R.cx + 1; x++)
    for (let z = zc - 3; z < zc; z++) {
      const glas = x === R.cx - 1 && z === zc - 2;
      v.p(x, y + 1, z, glas ? '#9CC3E6' : '#46506A');
      if (glas) v.p(x, y + 2, z, '#46506A');
    }
}

function medaille(k: Kit) {
  const { R } = k;
  const d = 5;
  koord(k, 2, d, () => NAVY, 1);
  // Het lint: links navy, rechts geel.
  boog(k, 2, d, 1).forEach(([x, z]) => {
    if (x < R.cx) return;
    const y = romp(k, x, z);
    if (y >= 0) k.v.p(x, y + 1, z, GEEL);
  });
  plak(k, ['.gg.', 'gyrg', 'grrg', '.gg.'], { g: GOUD, y: '#FFE89A', r: GOUD2 }, R.cx - 2, onderaan(k, d) - 1, 1, 2);
}

function langesjaal(k: Kit) {
  const { v, R } = k;
  const navy = (x: number, y: number, z: number) => (k.h3(x, y, z) % 7 === 0 ? NAVY2 : NAVY);
  const streep = (x: number, y: number, z: number) => (z % 4 === 0 ? GEEL : navy(x, y, z));
  rol(k, R.zT1 - 2, R.zT1 + 2, 6, R.yb - 1, R.yf, navy);
  // Twee keer rond: een tweede lus hangt onder de kin over de borst.
  plak(k, ['nnnnnnnnnn', '.nnnnnnnn.'], { n: (x, y, z) => shadeN(k, x, y, z) }, R.cx - 5, R.zT1 - 2, 2);
  slip(k, R.cx - 4, R.cx - 1, R.zT1 - 4, R.zT1 - 15, streep, GEEL, 1);
  // Het andere uiteinde over de schouder, op de rug.
  rugslip(k, R.cx + 1, R.cx + 4, R.zT1 - 1, R.zT1 - 12, streep, GEEL);
  if (!v.g(R.cx + 1, R.yb - 1, R.zT1)) v.p(R.cx + 1, R.yb - 1, R.zT1, navy);
}
const shadeN = (k: Kit, x: number, y: number, z: number) => (k.h3(x, y, z) % 5 === 0 ? NAVY : NAVY2);

function breisjaal(k: Kit) {
  const { R } = k;
  const steek = (x: number, y: number, z: number) => {
    if (z === R.zT1 - 9 || z === R.zT1 - 10 || z === R.zT1 - 7 || z === R.zT1 - 8) return z % 2 ? GEEL : '#F2C533';
    return (x + z) % 2 === 0 ? NAVY : '#2B3866';
  };
  rol(k, R.zT1 - 2, R.zT1 + 2, 6, R.yb - 1, R.yf + 1, (x, _y, z) => ((x + z) % 2 === 0 ? NAVY : '#2B3866'));
  slip(k, R.cx - 5, R.cx - 1, R.zT1 - 2, R.zT1 - 10, steek, undefined, 2);
  slip(k, R.cx + 1, R.cx + 5, R.zT1 - 2, R.zT1 - 8, steek, undefined, 1);
  // Een gele pompon onder elk uiteinde.
  plak(k, ['yy', 'YY'], { y: GEEL, Y: '#E8B92A' }, R.cx - 4, R.zT1 - 11, 2, 2);
  plak(k, ['yy', 'YY'], { y: GEEL, Y: '#E8B92A' }, R.cx + 2, R.zT1 - 9, 1, 2);
}

function boa(k: Kit) {
  const { v, R } = k;
  const pluis = (x: number, y: number, z: number) => {
    const n = k.h3(x, y, z) % 5;
    return n === 0 ? '#F2B8C2' : n === 1 ? '#C9758C' : '#E08BA2';
  };
  rol(k, R.zT1 - 2, R.zT1 + 2, 6, R.yb - 2, R.yf + 1, pluis);
  // Twee pluimen die golvend over de borst hangen, met hier en daar een veertje dat uitsteekt.
  for (const [x0, lang] of [
    [R.cx - 4, 13],
    [R.cx + 1, 11],
  ]) {
    for (let z = R.zT1 - 2; z >= R.zT1 - lang; z--) {
      const golf = Math.floor((R.zT1 - 2 - z) / 3) % 2 === 1 ? (x0 < R.cx ? -1 : 1) : 0;
      const x1 = x0 + golf;
      let y = -1;
      for (let x = x1; x < x1 + 3; x++) y = Math.max(y, romp(k, x, z));
      if (y < 0) continue;
      for (let x = x1; x < x1 + 3; x++) for (let d = 1; d <= 2; d++) v.p(x, y + d, z, pluis(x, y + d, z));
      if (k.h3(x1, y, z) % 3 === 0) v.p(x0 < R.cx ? x1 - 1 : x1 + 3, y + 2, z, '#F2B8C2');
      if (k.h3(x1, y, z) % 4 === 1) v.p(x1 + 1, y + 3, z, '#F2B8C2');
    }
  }
}

function nekkussen(k: Kit) {
  const { v, R } = k;
  const { cx, cy, zT1 } = R;
  const rx = 8;
  const ry = 7;
  const binnen = (x: number, y: number, ax: number, ay: number) => ((x + 0.5 - cx) / ax) ** 2 + ((y + 0.5 - cy) / ay) ** 2 <= 1;
  for (let z = zT1; z < zT1 + 3; z++)
    for (let x = cx - rx; x < cx + rx; x++)
      for (let y = cy - ry; y < cy + ry; y++) {
        // Een U: dik, rond, en open vooraan.
        const plat = z === zT1 + 2 ? 1 : 0;
        if (!binnen(x, y, rx - plat, ry - plat) || binnen(x, y, rx - 3, ry - 3)) continue;
        if (y + 0.5 - cy > 2 && Math.abs(x + 0.5 - cx) < 4) continue;
        // Over lang haar opzij, maar niet in het hoofd, en achter de hals blijft wat er hangt.
        if (k.H.isHoofd(x, y, z) || (y < cy - 2 && v.g(x, y, z))) continue;
        const naad = z === zT1 + 1 && !binnen(x, y, rx - 1, ry - 1);
        v.p(x, y, z, naad ? '#18233F' : k.h3(x, y, z) % 6 === 0 ? GEEL : '#2B3B62');
      }
}

function kerstlichtjes(k: Kit) {
  const lampjes = ['#FFD86B', '#E8574A', '#4CC27A', '#4F7FD0'];
  for (const [w, d] of [
    [2, 6],
    [4, 9],
  ]) {
    koord(k, w, d, () => '#2F5D3A', 2).forEach(([x, y, z], i) => {
      if (i % 2 === 0) k.v.p(x, y + 1, z, lampjes[(i / 2 + d) % lampjes.length]);
    });
  }
}

function molensteenkraag(k: Kit) {
  const { v, R } = k;
  const { cx, cy, zT1 } = R;
  const rx = 9.5;
  const ry = 8;
  const binnen = (x: number, y: number, a: number, b: number) => ((x + 0.5 - cx) / a) ** 2 + ((y + 0.5 - cy) / b) ** 2 <= 1;
  for (let z = zT1 - 1; z < zT1 + 2; z++)
    for (let x = Math.floor(cx - rx); x < Math.ceil(cx + rx); x++)
      for (let y = Math.floor(cy - ry); y < Math.ceil(cy + ry); y++) {
        const a = z === zT1 ? rx : rx - 0.6;
        const b = z === zT1 ? ry : ry - 0.6;
        if (!binnen(x, y, a, b)) continue;
        // De plooien lopen als spaken naar buiten; de rand is een tint blauwer.
        const hoek = Math.atan2(y + 0.5 - cy, x + 0.5 - cx);
        const plooi = Math.floor(((hoek + Math.PI) / (2 * Math.PI)) * 28) % 2 === 0;
        const rand = !binnen(x, y, a - 1.2, b - 1.2);
        // Achter de hals valt lang haar erover.
        if (y < cy - 2 && v.g(x, y, z) && z >= zT1) continue;
        v.p(x, y, z, rand ? (plooi ? '#C3C9D6' : WIT) : plooi ? '#DCE0E8' : '#FFFFFF');
      }
}

function ambtsketen(k: Kit) {
  const { R } = k;
  const schakel = (i: number) => (i % 2 === 0 ? GOUD : GEEL);
  const d = 7;
  koord(k, 4, d, (i) => schakel(i + 1), 1.8);
  koord(k, 3, d, schakel, 1.8);
  // Het wapen van Leuven: rood met een zilveren balk, in goud gevat.
  plak(
    k,
    ['gggggg', 'grrrrg', 'gwwwwg', 'grrrrg', '.grrg.', '..gg..'],
    { g: GOUD, r: '#C8372D', w: WIT },
    R.cx - 3,
    onderaan(k, d) - 1,
    1,
    2,
  );
}

/** Het grote logo van VTK, gespiegeld zodat het van achteren leest. */
function cape(k: Kit) {
  const { v, R, H } = k;
  const { cx, cy, zT1 } = R;
  const yIn = Math.min(R.yb, R.ly0) - 1;
  const links = R.armen[0][0] - 1;
  const rechts = R.armen[1][1] + 1;
  const knie = R.zb + 2 + Math.round((R.zT0 - R.zb - 2) * 0.4);
  const doek = (x: number) => (x % 3 === 0 ? '#16203F' : NAVY);
  for (let z = knie; z < zT1; z++) {
    const breder = Math.floor((zT1 - 1 - z) / 6);
    for (let x = links - breder; x < rechts + breder; x++) {
      if (!v.g(x, yIn, z)) v.p(x, yIn, z, GEEL);
      if (!v.g(x, yIn - 1, z)) v.p(x, yIn - 1, z, doek(x));
    }
  }
  // Over de schouders, en een staande kraag achter het hoofd.
  for (let x = R.x0 - 1; x < R.x1 + 1; x++) for (let y = H.hy0 - 1; y < cy - 1; y++) if (!v.g(x, y, zT1)) v.p(x, y, zT1, NAVY);
  for (let x = cx - 5; x < cx + 5; x++) for (let z = zT1 + 1; z < zT1 + 4; z++) if (!v.g(x, H.hy0 - 1, z)) v.p(x, H.hy0 - 1, z, z === zT1 + 3 ? GEEL : NAVY);
  // Een gouden ketting over de borst.
  for (let x = cx - 4; x < cx + 4; x++) {
    const y = romp(k, x, zT1 - 3);
    if (y >= 0) v.p(x, y + 1, zT1 - 3, x % 2 === 0 ? GOUD : GEEL);
  }
  // Het logo in het geel op de rug.
  const rug: Front = (x, z, c) => {
    const xm = 2 * cx - 1 - x;
    if (v.g(xm, yIn - 1, z)) v.p(xm, yIn - 1, z, c);
    return yIn - 1;
  };
  k.logo(rug, cx, zT1 - 9, GEEL, false);
}

function uil(k: Kit) {
  const { v, R } = k;
  // Op de linkerschouder (hoge x), die je schuin ziet.
  const x0 = R.armen[1][0];
  const diep = 4;
  const y0 = R.yf - diep;
  const z0 = R.zA1;
  const BRUIN = '#8A5A34';
  const VLEUGEL = '#6B4426';
  const BUIK = '#F3E6C8';
  const ORANJE = '#F08A2C';
  // Vooraan, van boven naar onder: oorpluimen, kop, ogen met de bek ertussen, buik, pootjes.
  const gezicht = ['b...b', 'bbbbb', 'wwbww', 'wnonw', 'fgogf', 'fgbgf', 'fgggf', 'fgggf', '.o.o.'];
  const kleuren: Record<string, string> = { b: BRUIN, w: '#FFFFFF', n: NAVY, o: ORANJE, f: VLEUGEL, g: BUIK };
  gezicht.forEach((rij, i) => {
    const z = z0 + gezicht.length - 1 - i;
    [...rij].forEach((ch, j) => {
      if (ch === '.') return;
      const x = x0 + j;
      const poot = i === gezicht.length - 1;
      const pluim = i === 0;
      for (let d = 0; d < diep; d++) {
        const y = y0 + d;
        if ((poot || pluim) && d !== diep - 2) continue;
        const voor = d === diep - 1;
        const kant = j === 0 || j === rij.length - 1;
        const c = voor || poot ? kleuren[ch] : kant && i >= 4 ? VLEUGEL : k.h3(x, y, z) % 5 === 0 ? VLEUGEL : BRUIN;
        v.p(x, y, z, c);
      }
    });
  });
}

// ── Gezichtsverf ────────────────────────────────────────────────────────────

/**
 * Een ontwerp op het gezicht. `voor` zijn rijen van boven (z = hz0 + 12) naar onder (de
 * kin), elk 14 kolommen van `hx0` tot `hx1`: de ogen staan op kolom 2-4 en 9-11 (rij 7 en
 * 6 van onder), de wenkbrauwen op 1-4 en 9-12, de neus op 6-7, de mond op 4-9 (rij 1 tot 3).
 * `zij` is de wang aan hoge x, die je schuin ziet: kolom 0 ligt net achter het gezicht
 * (y = hf - 1), elke kolom een verder naar achter; `links` hetzelfde aan lage x. Een punt is
 * niets. Wat aan een kant staat, staat aan hoge x.
 */
type Ontwerp = {
  voor?: string[];
  zij?: string[];
  links?: string[];
  kleuren?: (k: Kit) => Record<string, string>;
};
const BOVEN = 12;

function basis(k: Kit): Record<string, string> {
  const lichtehuid = licht(k.skin) > 0.55;
  return {
    N: NAVY,
    Y: GEEL,
    G: GOUD,
    W: '#FFFFFF',
    T: WIT,
    K: ZWART,
    R: '#C8372D',
    B: k.mix(k.skin, '#E8707A', 0.42),
    b: k.mix(k.skin, '#E8707A', 0.24),
    P: '#E2546A',
    p: '#F29AAE',
    S: STAAL,
    s: '#7F8899',
    O: '#E2412F',
    V: '#7A5BC7',
    v: '#B9A6EC',
    n: '#4F7FD0',
    o: '#E8862A',
    A: lichtehuid ? NAVY : GEEL,
    a: lichtehuid ? GEEL : NAVY,
    D: lichtehuid ? '#E0A21B' : GOUD,
    d: lichtehuid ? '#FFFFFF' : '#FFF1B0',
  };
}

/**
 * Of een blokje huid is, en hoeveel donkerder dan de huid zelf: de huid, de schaduw van de
 * neus, de blos en de sproeten. 0 als het iets anders is (een oog, de mond, haar, een baard).
 */
function huid(k: Kit, c: string): number {
  if (c === k.skin) return 1;
  if (c === k.shade(k.skin, 0.8)) return 0.8;
  if (c === k.shade(k.skin, 0.9)) return 0.9;
  if (c === k.mix(k.skin, '#E58A92', 0.3) || c === k.mix(k.skin, '#E58A92', 0.25) || c === k.mix(k.skin, '#8A4A2A', 0.45)) return 1;
  return 0;
}

function schilder(k: Kit, o: Ontwerp) {
  const { v, H } = k;
  const kleuren = { ...basis(k), ...o.kleuren?.(k) };
  const zet = (x: number, y: number, z: number, ch: string) => {
    const c = v.g(x, y, z);
    const f = c ? huid(k, c) : 0;
    if (!f) return;
    const kleur = kleuren[ch];
    v.p(x, y, z, f === 1 ? kleur : k.shade(kleur, f));
  };
  o.voor?.forEach((rij, i) => {
    const z = H.hz0 + BOVEN - i;
    [...rij].forEach((ch, j) => {
      if (ch === '.') return;
      const x = H.hx0 + j;
      // Het voorste blokje: het hoofd, of de neus die ervoor steekt.
      for (let y = H.hy1 + 2; y >= H.hy0; y--) {
        if (!v.g(x, y, z)) continue;
        if (H.isHoofd(x, y, z) || y > H.hf) zet(x, y, z, ch);
        break;
      }
    });
  });
  for (const [kaart, kant] of [
    [o.zij, 1],
    [o.links, -1],
  ] as const)
    kaart?.forEach((rij, i) => {
      const z = H.hz0 + BOVEN - i;
      [...rij].forEach((ch, j) => {
        if (ch === '.') return;
        const y = H.hf - 1 - j;
        // Het buitenste blokje aan die kant; een oor ervoor laat het met rust.
        for (let s = 0; s < 6; s++) {
          const x = kant === 1 ? H.hx1 - s : H.hx0 - 1 + s;
          if (!v.g(x, y, z)) continue;
          if (H.isHoofd(x, y, z)) zet(x, y, z, ch);
          break;
        }
      });
    });
}

const E = '..............';
/** Rijen vanaf de bovenkant (rij 12); wat onderaan ontbreekt, is leeg. */
const kaart = (...rijen: string[]) => [...rijen, ...Array<string>(Math.max(0, 13 - rijen.length)).fill(E)];
/** Rijen voor een kant, vanaf de bovenkant (rij 12). */
const kant = (...rijen: string[]) => rijen;

const verf = (o: Ontwerp) => ({ teken: (k: Kit) => schilder(k, o) });

const VERF: Record<string, Ontwerp> = {
  verf_blos: {
    voor: kaart(E, E, E, E, E, E, E, '.b.........b..', '.BBb......bBB.', '.bBb......bBb.', '..b........b..'),
  },
  verf_vtk: {
    voor: kaart(E, E, E, E, E, E, E, 'NNNNN....NNNNN', 'YYYY......YYYY'),
    zij: kant('', '', '', '', '', '', '', 'NNN', 'YYY'),
    links: kant('', '', '', '', '', '', '', 'NNN', 'YYY'),
  },
  verf_moedervlek: {
    voor: kaart(E, E, E, E, E, E, E, E, '..........M...'),
    kleuren: (k) => ({ M: k.mix(k.shade(k.skin, 0.85), '#1A0E08', 0.6) }),
  },
  verf_belgie: {
    voor: kaart(E, E, E, E, E, E, E, '.KYR......KYR.', '.KYR......KYR.', '.KYR......KYR.'),
  },
  verf_litteken: {
    voor: kaart(E, E, E, E, E, E, E, '...........lL.', '............L.', '...........L.l', '..........L...', '.........lL...', '..........l...'),
    kleuren: (k) => ({ L: k.mix(k.skin, '#C0566E', 0.6), l: k.mix(k.skin, '#5A2630', 0.55) }),
  },
  verf_logo: {
    // Het kleine logo (zie `logo` in voxel.ts) op een navy vlak, om de hoek van de wang.
    voor: kaart(E, E, E, E, E, E, E, '..........NNNN', '..........NYNY', '..........NYYN', '..........NNYY', '..........NNNN'),
    zij: kant('', '', '', '', '', '', '', 'NNNN', 'NYYN', 'YYYN', 'YYYN', 'NNNN'),
  },
  verf_urenloop: {
    voor: kaart(E, E, E, E, E, E, E, '.AAA......A.A.', '...A......A.A.', '.AAA......AAA.', '.A..........A.', '.AAA........A.'),
  },
  verf_finish: {
    voor: kaart(E, E, E, E, E, E, E, '..........KWKW', '..........WKWK', '..........KWKW', '..........WKWK'),
    zij: kant('', '', '', '', '', '', '', 'KWK', 'WKW', 'KWK', 'WKW'),
  },
  verf_hartjes: {
    voor: kaart(E, E, E, E, E, E, E, '.........PP.PP', '.P.P.....PPPPP', '.PPP......PPP.', '..P........P..'),
  },
  verf_sterretjes: {
    voor: kaart(E, E, E, E, E, '............d.', '.D............', 'DdD........D..', '.D........DdD.', '.......D..DdD.', '...........D..'),
    kleuren: () => ({}),
  },
  verf_glitter: {
    voor: kaart(E, E, E, E, '.d..........d.', 'd............D', '.D..........d.', 'd.D........D.d', '.d.D......d.D.', 'D..........d..'),
    zij: kant('', '', '', '', 'd', '.D', 'd.', '.d', 'D'),
  },
  verf_leuven: {
    voor: kaart(E, E, E, E, E, E, E, 'RRRRR....RRRRR', 'TTTT......TTTT', 'RRR........RRR'),
    zij: kant('', '', '', '', '', '', '', 'RRR', 'TTT', 'RRR'),
    links: kant('', '', '', '', '', '', '', 'RRR', 'TTT', 'RRR'),
  },
  verf_pi: {
    voor: kaart(E, E, E, E, E, E, E, '.........AAAAA', '..........A.A.', '..........A.A.', '..........A..A'),
  },
  verf_integraal: {
    voor: kaart(E, E, E, E, '.............A', '............A.', '............A.', '............A.', '............A.', '...........A..', '..........A...'),
  },
  verf_printplaat: {
    voor: kaart(E, E, E, E, E, E, E, '.........GGGGG', '.........cccGc', '.........GGcGc', '.........cGcGG', '..........GGG.'),
    zij: kant('', '', '', '', '', '', '', 'GGG', 'ccc', 'GcG', 'cGG'),
    kleuren: () => ({ G: '#2F7D4A', c: GOUD }),
  },
  verf_hoogspanning: {
    voor: kaart(E, E, E, E, E, E, '.............A', '............Aa', '...........Aa.', '..........AAAA', '...........Aa.', '..........Aa..', '..........A...'),
  },
  verf_oscilloscoop: {
    voor: kaart(E, E, E, E, E, E, E, '.........KKKKK', '.........KgKKK', '.........gKgKK', '.........KKKgK', '.........KKKKK'),
    zij: kant('', '', '', '', '', '', '', 'KKK', 'gKK', 'KgK', 'KKg', 'KKK'),
    kleuren: () => ({ K: '#14202E', g: '#5BE37A' }),
  },
  verf_regenboog: {
    voor: kaart(E, E, E, E, E, E, E, '.RRR......RRR.', 'RYYYR....RYYYR', 'Yn.nY....Yn.nY', 'n...n....n...n'),
  },
  verf_vlinder: {
    voor: kaart(E, E, E, 'VV..........VV', 'VvV........VvV', 'Vv..........vV', 'Vv..........vV', 'VvVV......VVvV', '.VV........VV.', '..V........V..'),
    zij: kant('', '', '', 'V', 'vV', 'V', 'V', 'V'),
    links: kant('', '', '', 'V', 'vV', 'V', 'V', 'V'),
  },
  verf_neon: {
    voor: kaart(E, E, E, E, E, '.............p', 'g...........p.', '.g.p......p.g.', 'y.g.p....p.g.y', '.y.g......g.y.', '..y........y..'),
    kleuren: () => ({ g: '#7CFF5A', p: '#FF4FD8', y: '#F4FF3A' }),
  },
  verf_supporter: {
    voor: [
      'NNNNNNNNNNNNNN',
      'NNNNNNNNNNNNNN',
      'NNNNNNNNNNNNNN',
      'NNNNNNNNNNNNNN',
      'NNNNNNNNNNNNNN',
      'NNNNNNNNNNNNNN',
      'NNNNNNNNNNNNNN',
      'N.YN.YN.YN.YNN',
      'YYYYYYYYYYYYYY',
      'YYYYYYYYYYYYYY',
      'YYYYYYYYYYYYYY',
      'YYYYYYYYYYYYYY',
      'YYYYYYYYYYYYYY',
    ],
    zij: kant('NNNNNN', 'NNNNNN', 'NNNNNN', 'NNNNNN', 'NNNNNN', 'NNNNNN', 'NNNNNN', 'YN.YN.', 'YYYYYY', 'YYYYYY', 'YYYYYY', 'YYYYYY', 'YYYYYY'),
    links: kant('NNNNNN', 'NNNNNN', 'NNNNNN', 'NNNNNN', 'NNNNNN', 'NNNNNN', 'NNNNNN', 'YN.YN.', 'YYYYYY', 'YYYYYY', 'YYYYYY', 'YYYYYY', 'YYYYYY'),
  },
  verf_sterrenhemel: {
    voor: kaart(
      'bbbbbbbbbbbbbb',
      'bWbbbbbVbbbbTb',
      'bbbbbbbbbbbbbb',
      'bbbTbbbbbbbbbb',
      'bbbbbbbbbbbVbb',
      'Vbbbbbbbbbbbbb',
      'bbbbbbbbbbbbbW',
      'bTbbbbbbbbbbbb',
      'bbbVbbbbbbTbbb',
      '.bbb......bbb.',
      '..b........b..',
    ),
    zij: kant('bbbb', 'bTbb', 'bbbV', 'bbbb', 'Vbbb', 'bbbb', 'bWbb', 'bbbb', 'bbTb', 'bbb', 'bb'),
    links: kant('bbbb', 'bbTb', 'Vbbb', 'bbbb', 'bbbV', 'bbbb', 'bbWb', 'bbbb', 'bTbb', 'bbb', 'bb'),
    kleuren: () => ({ b: '#1C2560', V: '#7A5BC7', T: '#FFFFFF', W: GEEL }),
  },
  verf_cyborg: {
    voor: kaart(
      '........SSSSSS',
      '.......SsSSSsS',
      '.......S.....S',
      '.......S.....S',
      '.......S...SSS',
      '........O...OS',
      '........O...OS',
      '.......SSOOOSS',
      '.......SsSSSsS',
      '..........SSSS',
      '..........SsSS',
      '..........SSSS',
      '...........sS.',
    ),
    zij: kant('SSSS', 'SsSS', 'SSSs', 'SSSS', 'sSSS', 'SSOS', 'SSOS', 'SsSS', 'SSSS', 'SSsS', 'SSSS', 'sSSS', 'SSS'),
  },
  verf_tijger: {
    voor: [
      'ooKooooooooKoo',
      'oKoooooooooooK',
      'Kooooo.Kooooo.',
      'ooooooKooooooo',
      'oKooooooooooKo',
      'Koooooo.oooooK',
      'oKoooooooooooo',
      'ooKooooooooKoo',
      'Kooo..oo..oooK',
      'oKoTTTTTTTToKo',
      'ooTTTTTTTTTToo',
      '.oTTTTTTTTTTo.',
      '...TTTTTTTT...',
    ],
    zij: kant('oKoo', 'ooKo', 'oooK', 'Kooo', 'oKoo', 'ooKo', 'oooo', 'oKoo', 'ooKo', 'oooK', 'oooo', 'ooo', 'oo'),
    links: kant('oKoo', 'ooKo', 'oooK', 'Kooo', 'oKoo', 'ooKo', 'oooo', 'oKoo', 'ooKo', 'oooK', 'oooo', 'ooo', 'oo'),
  },
};

// ── Het register ────────────────────────────────────────────────────────────

export const HALS: Record<string, { teken: (k: BodyKit) => void }> = {
  wolsjaal: { teken: wolsjaal },
  strik: { teken: strik },
  ketting: { teken: ketting },
  nekkoptelefoon: { teken: nekkoptelefoon },
  strepensjaal: { teken: strepensjaal },
  ruitsjaal: { teken: ruitsjaal },
  lanyard: { teken: lanyard },
  bandana: { teken: bandana },
  parelketting: { teken: parelketting },
  fototoestel: { teken: fototoestel },
  medaille: { teken: medaille },
  langesjaal: { teken: langesjaal },
  breisjaal: { teken: breisjaal },
  boa: { teken: boa },
  nekkussen: { teken: nekkussen },
  kerstlichtjes: { teken: kerstlichtjes },
  molensteenkraag: { teken: molensteenkraag },
  ambtsketen: { teken: ambtsketen },
  cape: { teken: cape },
  uil: { teken: uil },
  ...Object.fromEntries(Object.entries(VERF).map(([naam, o]) => [naam, verf(o)])),
};

const hals = (nl: string, en: string, prijs: number, hint?: [string, string]): Naam => ({ nl, en, prijs, plaats: 'hals', ...(hint ? { hint } : {}) });
const gezicht = (nl: string, en: string, prijs: number): Naam => ({ nl, en, prijs, plaats: 'gezicht' });

export const NAMEN: Record<string, Naam> = {
  wolsjaal: hals('Wollen sjaal', 'Wool scarf', 0),
  strik: hals('Strik', 'Bow tie', 0),
  ketting: hals('Ketting', 'Necklace', 0),
  nekkoptelefoon: hals('Koptelefoon om je nek', 'Headphones round your neck', 0),
  strepensjaal: hals('Streepjessjaal', 'Striped scarf', 40),
  ruitsjaal: hals('Ruitjessjaal', 'Tartan scarf', 40),
  lanyard: hals('VTK-lanyard', 'VTK lanyard', 40, ['Met je studentenkaart', 'With your student card']),
  bandana: hals('Bandana', 'Bandana', 40),
  parelketting: hals('Parelketting', 'Pearl necklace', 40),
  fototoestel: hals('Fototoestel', 'Camera', 40),
  medaille: hals('Medaille', 'Medal', 40),
  langesjaal: hals('Lange VTK-sjaal', 'Long VTK scarf', 60, ['Twee keer rond', 'Wrapped twice']),
  breisjaal: hals('Gebreide VTK-sjaal', 'Knitted VTK scarf', 60),
  boa: hals('Boa', 'Feather boa', 60),
  nekkussen: hals('Nekkussen', 'Neck pillow', 60),
  kerstlichtjes: hals('Kerstlichtjes', 'Fairy lights', 60),
  molensteenkraag: hals('Molensteenkraag', 'Ruff', 120),
  ambtsketen: hals('Ambtsketen', 'Chain of office', 120, ['Met het wapen van Leuven', 'With the arms of Leuven']),
  cape: { nl: 'VTK-cape', en: 'VTK cape', prijs: 120, plaats: 'rug' },
  uil: { nl: 'Uil', en: 'Owl', prijs: 120, plaats: 'schouder', hint: ['Op je schouder', 'On your shoulder'] },
  verf_blos: gezicht('Blos', 'Blush', 0),
  verf_vtk: gezicht('VTK-strepen', 'VTK stripes', 0),
  verf_moedervlek: gezicht('Moedervlek', 'Beauty mark', 0),
  verf_belgie: gezicht('Belgische driekleur', 'Belgian tricolour', 0),
  verf_litteken: gezicht('Litteken', 'Scar', 0),
  verf_logo: gezicht('VTK-logo', 'VTK logo', 40),
  verf_urenloop: gezicht('24 urenloop', '24-hour run', 40),
  verf_finish: gezicht('Finishvlag', 'Chequered flag', 40),
  verf_hartjes: gezicht('Hartjes', 'Hearts', 40),
  verf_sterretjes: gezicht('Sterretjes', 'Stars', 40),
  verf_glitter: gezicht('Glitter', 'Glitter', 40),
  verf_leuven: gezicht('Leuvense kleuren', 'Leuven colours', 40),
  verf_pi: gezicht('Pi', 'Pi', 40),
  verf_integraal: gezicht('Integraal', 'Integral', 40),
  verf_printplaat: gezicht('Printplaat', 'Circuit board', 60),
  verf_hoogspanning: gezicht('Hoogspanning', 'High voltage', 60),
  verf_oscilloscoop: gezicht('Oscilloscoop', 'Oscilloscope', 60),
  verf_regenboog: gezicht('Regenboog', 'Rainbow', 60),
  verf_vlinder: gezicht('Vlinder', 'Butterfly', 60),
  verf_neon: gezicht('Neon', 'Neon', 60),
  verf_supporter: gezicht('VTK-supporter', 'VTK supporter', 120),
  verf_sterrenhemel: gezicht('Sterrenhemel', 'Starry sky', 120),
  verf_cyborg: gezicht('Cyborg', 'Cyborg', 120),
  verf_tijger: gezicht('Tijger', 'Tiger', 120),
};
