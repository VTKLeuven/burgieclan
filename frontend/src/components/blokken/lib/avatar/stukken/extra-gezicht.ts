import type { BodyKit, Grid } from '../voxel';
import type { Naam } from './namen';

/**
 * Wat in je gezicht zit, als extra (20 december 2026): een andere vorm van de ogen (plaats
 * `ogen`), van de oren (`oorvorm`), van de neus (`neusvorm`) of van de mond (`mond`), en wat
 * aan je oren hangt (`oren`, zoals de oorringen) of op je neus zit (`neus`). Zo kan je
 * flaporen en oorbellen dragen, of een wipneus met een neusring. Overgenomen uit een eerdere
 * versie van de figuur op een kleiner raster, en hier opnieuw getekend voor dit gezicht.
 *
 * Alles wordt getekend na het hoofd, het haar, de baard en de kleren, dus over het gezicht van
 * `gezicht` in `voxel.ts` heen: een stuk wist eerst wat het vervangt. Op de huid kleurt het
 * enkel wat huid is of wat `gezicht` erop zette (`vrij`), zodat haar over het voorhoofd en een
 * wenkbrauw blijven staan. Een mond komt wel over een baard: wie een gouden tand koopt, wil
 * hem zien.
 *
 * Het gezicht (`H`): de figuur kijkt naar +y, het gezicht ligt op y = `hf`, het midden zit
 * tussen x = cx - 1 en cx. De ogen staan op x cx - 5 tot cx - 3 en cx + 2 tot cx + 4, op de
 * rijen `ez` en `ez` + 1, de wenkbrauwen op `ez` + 3 en + 4, de neus rond z0 + 5 (z0 = `hz0`,
 * de kin), de mond op z0 + 1 tot z0 + 3, en de oren een blokje naast het hoofd (x = hx0 - 1
 * en hx1), y cy - 1 tot cy + 1, z0 + 4 tot z0 + 8.
 *
 * Een naam moet ook in `NAMEN` (met `plaats`) en in het contract (`STUDY_LOOK_ITEMS.extras`)
 * staan.
 */

type Kleur = string | null;
/** Een kleur en hoe ver ze uitsteekt (0: op de huid of in het vlak van het oor). */
type Inkt = [Kleur | ((p: Pen) => Kleur), number];

/** Kleuren uit `gezicht` in voxel.ts (hier een kopie: uit voxel.ts mag hier enkel een type komen). */
const WIT = '#F4F5F7';
const PUPIL = '#14161C';
const WIMPER = '#1B1F2A';
const MONDHOLTE = '#6E2C28';

const GOUD = '#EDBD22';
const ZILVER = '#9EA9BB';
const ZILVER2 = '#7C8799';
const STAAL = '#AEB7C6';
const STAAL2 = '#7F8899';
const ROOD = '#E2412F';
const GEEL = '#FFD23F';
const NAVY = '#1F2A4D';

// ── Het penseel ───────────────────────────────────────────────────────────

type Pen = {
  k: BodyKit;
  v: Grid;
  /** Kleuren van de huid en van wat `gezicht` erop zette: daar mag een stuk overheen. */
  huid: Set<string>;
  /** Wat een stuk van hier al schilderde op deze figuur (zie `GESCHILDERD`). */
  klaar: Set<number>;
  iris: string;
  /** De huid in de schaduw, zoals de binnenkant van het oor en onder de neus. */
  schaduw: string;
};

/**
 * Per figuur wat de stukken van hier al schilderden, zodat een neusring over een andere neus
 * kan en een mond niet over een neusring: een stuk wordt na een ander getekend.
 */
const GESCHILDERD = new WeakMap<Grid, Set<number>>();

function pen(k: BodyKit): Pen {
  const { v, H, skin, mix, shade } = k;
  let klaar = GESCHILDERD.get(v);
  if (!klaar) {
    klaar = new Set();
    GESCHILDERD.set(v, klaar);
  }
  const schaduw = shade(skin, 0.8);
  const huid = new Set<string>([
    skin,
    schaduw,
    shade(skin, 0.9),
    WIT,
    PUPIL,
    WIMPER,
    MONDHOLTE,
    mix(skin, '#E58A92', 0.25),
    mix(skin, '#E58A92', 0.3),
    mix(skin, '#8A4A2A', 0.45),
    mix(skin, '#C2475A', 0.55),
    mix(skin, '#9A3E36', 0.42),
    mix(skin, '#D9707E', 0.4),
  ]);
  // De oogkleur staat niet in de kit: lees ze van de iris (twee rijen dezelfde kleur), van het
  // linkeroog eerst, want een kapsel opzij kan het rechter bedekken.
  let iris = '#4A2E1E';
  for (const x of [H.cx + 3, H.cx - 4]) {
    const a = v.g(x, H.hf, H.ez);
    if (a && a !== skin && a === v.g(x, H.hf, H.ez + 1)) {
      iris = a;
      break;
    }
  }
  huid.add(iris);
  return { k, v, huid, klaar, iris, schaduw };
}

/** Het voorste blokje in kolom (x, z), of -1. */
function voorste(v: Grid, x: number, z: number): number {
  for (let y = v.Y - 1; y >= 0; y--) if (v.g(x, y, z)) return y;
  return -1;
}

/** Of een stuk dit blokje mag overschilderen: huid, iets van `gezicht` of van een stuk hier. */
function vrij(p: Pen, x: number, y: number, z: number): boolean {
  const c = p.v.g(x, y, z);
  if (!c) return false;
  return p.klaar.has(p.v.i(x, y, z)) || p.huid.has(c);
}

function zet(p: Pen, x: number, y: number, z: number, c: Kleur) {
  if (!p.v.ok(x, y, z)) return;
  p.v.p(x, y, z, c);
  p.klaar.add(p.v.i(x, y, z));
}

/** Kleur het voorste blokje in kolom (x, z), als dat huid is (en geen haar of wenkbrauw). */
function opHuid(p: Pen, x: number, z: number, c: string): boolean {
  const y = voorste(p.v, x, z);
  if (y < 0 || !vrij(p, x, y, z)) return false;
  zet(p, x, y, z, c);
  return true;
}

const inkt = (p: Pen, i: Inkt): [Kleur, number] => [typeof i[0] === 'function' ? i[0](p) : i[0], i[1]];

/** Hoe licht een kleur is, van 0 tot 1. */
function licht(c: string): number {
  const n = parseInt(c.slice(1), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

/** Dezelfde tint, fel en licht: voor ogen die gloeien. Een grijze blijft grijs. */
function fel(c: string): string {
  const n = parseInt(c.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l0 = (max + min) / 2;
  const s0 = d === 0 ? 0 : d / (1 - Math.abs(2 * l0 - 1));
  let h = 0;
  if (d) h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  const s = s0 < 0.12 ? s0 : Math.max(s0, 0.8);
  const l = 0.62;
  const C = (1 - Math.abs(2 * l - 1)) * s;
  const X = C * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - C / 2;
  const rgb = h < 60 ? [C, X, 0] : h < 120 ? [X, C, 0] : h < 180 ? [0, C, X] : h < 240 ? [0, X, C] : h < 300 ? [X, 0, C] : [C, 0, X];
  return `#${rgb.map((q) => Math.round((q + m) * 255).toString(16).padStart(2, '0')).join('')}`;
}

// ── Ogen ──────────────────────────────────────────────────────────────────

/**
 * Een oog als patroon: het oog rechts van de figuur (links in beeld), in rijen van `ez` + 3
 * (de wenkbrauw, die blijft staan) naar beneden en kolommen x = cx - 7 tot cx - 2, dus het wit
 * in kolom 2 en de iris in 3 en 4. Het linkeroog is het spiegelbeeld, of `ander`, ook getekend
 * als een rechteroog.
 *
 * Tekens: W wit, I iris, P pupil, w lichte iris, L lijn, S huid in de schaduw, s dieper, `-`
 * gewoon huid; l een wimper en r het roze onder het oog, enkel bij een vrouw, en v de vleugel
 * van haar wimpers, niet achter een bril (zoals in `gezicht`).
 */
type Oog = {
  rijen: string[];
  ander?: string[];
  kleuren?: (p: Pen) => Record<string, Kleur>;
};

/** Het oog van `gezicht`, voor een stuk dat maar één oog verandert. */
const GEWOON = ['v.....', '.vlll.', '.vWIP.', '..WII.', '..r...'];

function ogen(p: Pen, o: Oog) {
  const { H, skin, vrouw, look, mix, shade } = p.k;
  const kleuren: Record<string, Kleur> = {
    W: WIT,
    I: p.iris,
    P: PUPIL,
    w: mix(p.iris, '#FFFFFF', 0.55),
    L: WIMPER,
    S: shade(skin, 0.84),
    s: mix(shade(skin, 0.72), '#5A2E3A', 0.3),
    '-': skin,
    l: vrouw ? WIMPER : null,
    v: vrouw && !look.glasses ? WIMPER : null,
    r: vrouw ? mix(skin, '#E58A92', 0.25) : null,
    ...o.kleuren?.(p),
  };
  const weg = new Set([WIT, PUPIL, WIMPER, p.iris, mix(skin, '#E58A92', 0.25)]);
  for (const kant of [0, 1]) {
    const xAt = (i: number) => (kant === 0 ? H.cx - 7 + i : H.cx + 6 - i);
    // Eerst het oog van `gezicht` weg: wit, iris, pupil, wimpers en het roze eronder.
    for (let z = H.ez - 1; z <= H.ez + 3; z++)
      for (let i = 0; i < 6; i++) {
        const x = xAt(i);
        const y = voorste(p.v, x, z);
        if (y >= 0 && weg.has(p.v.g(x, y, z) ?? '') && vrij(p, x, y, z)) zet(p, x, y, z, skin);
      }
    const rijen = kant === 1 && o.ander ? o.ander : o.rijen;
    rijen.forEach((rij, j) => {
      [...rij].forEach((ch, i) => {
        const c = kleuren[ch];
        if (c) opHuid(p, xAt(i), H.ez + 3 - j, c);
      });
    });
  }
}

const OGEN: [string, string, string, number, Oog][] = [
  ['oog_groot', 'Grote ogen', 'Big eyes', 0, { rijen: ['v.....', '.vlll.', '.vWIP.', '..WII.', '..WII.'] }],
  ['oog_amandel', 'Amandelogen', 'Almond eyes', 0, { rijen: ['v.....', '.vlll.', '.LWIP.', '..SII.'] }],
  ['oog_glad', 'Glad ooglid', 'Smooth lid', 0, { rijen: ['v.....', '.v....', '.vLLL.', '..WIP.'] }],
  ['oog_overhangend', 'Overhangend ooglid', 'Hooded eyes', 0, { rijen: ['v.....', '.v....', '.vSSS.', '..WIP.'] }],
  ['oog_diep', 'Diepliggende ogen', 'Deep-set eyes', 0, { rijen: ['......', '.ssss.', '.sWIP.', '..WII.'] }],
  ['oog_opwaarts', 'Opwaartse ogen', 'Upturned eyes', 0, { rijen: ['v.....', '.L....', '..WIP.', '..-II.'] }],
  ['oog_afhangend', 'Afhangende ogen', 'Downturned eyes', 0, { rijen: ['......', '...ll.', '..-IP.', '.LWII.'] }],
  ['oog_knipoog', 'Knipoog', 'Wink', 40, { rijen: GEWOON, ander: ['......', '......', '.L..L.', '..LL..'] }],
  ['oog_sterren', 'Sterrenblik', 'Starry-eyed', 40, { rijen: ['v.....', '.vlll.', '.vWII.', '..IPI.', '..IIW.'] }],
  ['oog_zijblik', 'Zijblik', 'Side-eye', 40, { rijen: ['......', '......', '..SSS.', '..IWW.'], ander: ['......', '......', '..SSS.', '..WWI.'] }],
  ['oog_eyeliner', 'Eyeliner', 'Winged liner', 40, { rijen: ['L.....', '.LLLL.', '..WIP.', '..WII.'] }],
  ['oog_wimpers', 'Lange wimpers', 'Long lashes', 40, { rijen: ['L.....', 'LLLLL.', '.LWIP.', '..WII.', '..L.L.'] }],
  ['oog_blij', 'Blije oogjes', 'Happy eyes', 40, { rijen: ['......', '......', '..LLL.', '.L...L'] }],
  ['oog_wallen', 'Blokwallen', 'Exam-week bags', 40, { rijen: ['v.....', '.vlll.', '..SSS.', '..WIP.', '.ssss.'] }],
  ['oog_uitgeteld', 'Uitgeteld', 'Knocked out', 40, { rijen: ['......', '......', '..L.L.', '...L..', '..L.L.'] }],
  [
    'oog_cyborg',
    'Cyborgoog',
    'Cyborg eye',
    60,
    {
      rijen: GEWOON,
      ander: ['......', '.MMMM.', '.MhRM.', '.MRRM.', '..mm..'],
      kleuren: () => ({ M: STAAL, m: STAAL2, R: ROOD, h: '#FFD3C4' }),
    },
  ],
  [
    'oog_gloei',
    'Gloeiogen',
    'Glowing eyes',
    60,
    {
      rijen: ['......', '...gg.', '..gWWg', '..gWwg', '...gg.'],
      kleuren: (p) => {
        const c = fel(p.iris);
        return { g: p.k.mix(p.k.skin, c, 0.6), W: '#FFFFFF', w: p.k.mix(c, '#FFFFFF', 0.5) };
      },
    },
  ],
  ['oog_sterpupil', 'Sterpupillen', 'Star pupils', 60, { rijen: ['......', '......', '..IYI.', '..YWY.', '..IYI.'], kleuren: () => ({ Y: GEEL }) }],
  ['oog_hartjes', 'Hartjesogen', 'Heart eyes', 60, { rijen: ['......', '......', '..HhH.', '..HHH.', '...H..'], kleuren: () => ({ H: ROOD, h: '#FF8A7A' }) }],
  ['oog_kat', 'Kattenogen', 'Cat eyes', 60, { rijen: ['......', '..lll.', '.LCKC.', '..CKC.'], kleuren: () => ({ C: '#C9D63A', K: '#1D2742' }) }],
];

// ── Oren ──────────────────────────────────────────────────────────────────

/**
 * Een oor als patroon, van opzij: rijen van z0 + `top` naar beneden, kolommen y = cy - 3 tot
 * cy + 3 (van achter naar voren), dus het oor van `gezicht` in kolom 2 tot 4. Elk teken is een
 * kleur en hoe ver het uitsteekt: 0 is het vlak van het oor, 1 een blokje verder, -1 de zijkant
 * van het hoofd (enkel waar huid is). `rijen` komt aan beide oren, of `ander` aan het linker
 * (hoge x); een lege lijst: aan dat oor niets.
 *
 * Een andere vorm (`vorm`) haalt eerst het oor van `gezicht` weg en tekent niet over haar: zo
 * steekt een elfenoor door het haar en verdwijnt een flapoor onder lang haar. Wat aan een oor
 * hangt, komt er altijd, zoals de oorringen.
 */
type Oor = {
  top: number;
  rijen: string[];
  ander?: string[];
  inkt?: Record<string, Inkt>;
  vorm?: boolean;
};

const OOR_BASIS: Record<string, Inkt> = {
  E: [(p) => p.k.skin, 0],
  e: [(p) => p.k.skin, 1],
  f: [(p) => p.k.skin, 2],
  i: [(p) => p.schaduw, 0],
  j: [(p) => p.schaduw, 1],
};

function oren(p: Pen, o: Oor) {
  const { H, skin } = p.k;
  const tekens = { ...OOR_BASIS, ...o.inkt };
  for (const kant of [0, 1]) {
    const rijen = kant === 1 && o.ander ? o.ander : o.rijen;
    if (!rijen.length) continue;
    const x0 = kant === 0 ? H.hx0 - 1 : H.hx1;
    const uit = kant === 0 ? -1 : 1;
    if (o.vorm)
      for (let y = H.cy - 1; y <= H.cy + 1; y++)
        for (let z = H.hz0 + 4; z <= H.hz0 + 8; z++) {
          const c = p.v.g(x0, y, z);
          if (c === skin || c === p.schaduw) p.v.p(x0, y, z, null);
        }
    rijen.forEach((rij, j) => {
      const z = H.hz0 + o.top - j;
      [...rij].forEach((ch, i) => {
        const t = tekens[ch];
        if (!t) return;
        const [c, diep] = inkt(p, t);
        if (!c) return;
        const x = x0 + uit * diep;
        const y = H.cy - 3 + i;
        if (diep < 0) {
          if (vrij(p, x, y, z)) zet(p, x, y, z, c);
          return;
        }
        if (o.vorm && p.v.g(x, y, z) && !p.klaar.has(p.v.i(x, y, z))) return;
        zet(p, x, y, z, c);
      });
    });
  }
}

const GEWOON_OOR = ['..EEE..', '..EEi..', '..EEi..', '..EEE..', '..EEE..'];

const OORVORMEN: [string, string, string, number, Oor][] = [
  ['oor_groot', 'Grote oren', 'Large ears', 0, { vorm: true, top: 9, rijen: ['..eee..', '.eEEE..', '.eEEi..', '.eEEi..', '.eEEE..', '..EEE..', '...E...'] }],
  ['oor_flap', 'Flaporen', 'Sticking-out ears', 0, { vorm: true, top: 8, rijen: ['..Eef..', '..Ejf..', '..Ejf..', '..Eef..', '..Ee...'] }],
  ['oor_elf', 'Elfenoren', 'Elf ears', 60, { vorm: true, top: 11, rijen: ['.e.....', '.Ee....', '..EE...', ...GEWOON_OOR] }],
  [
    'oor_cyborg',
    'Cyborgoor',
    'Cyborg ear',
    60,
    {
      vorm: true,
      top: 9,
      rijen: [],
      ander: ['..a....', '..MMM..', '..MSr..', '..MSS..', '..MMM..', '...m...'],
      inkt: { a: [STAAL2, 0], M: [STAAL, 0], m: [STAAL2, 0], S: [STAAL2, 1], r: [ROOD, 1] },
    },
  ],
  [
    'oor_draak',
    'Drakenvinnen',
    'Dragon fins',
    60,
    {
      vorm: true,
      top: 11,
      rijen: ['f......', 'f.f....', 'fwf....', 'fwwEEE.', '.fwEEi.', '.fwEEi.', '..fEEE.', '...EEE.'],
      inkt: { f: ['#2F9E6B', 1], w: ['#8FD8B0', 1] },
    },
  ],
];

const OORBELLEN: [string, string, string, number, Oor][] = [
  ['oor_goudknop', 'Gouden knopjes', 'Gold studs', 0, { top: 4, rijen: ['...g...'], inkt: { g: [GOUD, 1] } }],
  ['oor_zilverknop', 'Zilveren knopjes', 'Silver studs', 0, { top: 4, rijen: ['...s...'], inkt: { s: [ZILVER, 1] } }],
  ['oor_parel', 'Pareltjes', 'Pearl studs', 0, { top: 4, rijen: ['...w...', '...W...'], inkt: { w: ['#F3EBDD', 1], W: ['#D9CCB4', 1] } }],
  ['oor_ringetjes', 'Kleine ringetjes', 'Huggie hoops', 0, { top: 4, rijen: ['...g...', '...GG..'], inkt: { g: [GOUD, 1], G: [GOUD, 0] } }],
  ['oor_zilverring', 'Zilveren ringen', 'Silver hoops', 0, { top: 3, rijen: ['...S...', '..S.S..', '...s...'], inkt: { S: [ZILVER, 0], s: [ZILVER2, 0] } }],
  [
    'oor_gaatjes',
    'Drie gaatjes',
    'Three piercings',
    0,
    { top: 8, rijen: ['..s....', '..s....', '.......', '.......', '...s...'], ander: ['.......', '.......', '.......', '.......', '...s...'], inkt: { s: [ZILVER, 1] } },
  ],
  [
    'oor_hoortoestel',
    'Hoortoestel',
    'Hearing aids',
    0,
    { top: 9, rijen: ['..hh...', '.Hh....', '.H.....', '.H.....', '.H.....'], inkt: { H: ['#8F99AA', 0], h: ['#C3CAD6', 0] } },
  ],
  [
    'oor_implantaat',
    'Cochleair implantaat',
    'Cochlear implants',
    0,
    {
      top: 11,
      rijen: ['CC.....', 'CCt....', '..t....', '.H.....', '.H.....', '.H.....', '.H.....'],
      inkt: { C: ['#4A5366', 0], t: ['#8F99AA', 0], H: ['#8F99AA', 0] },
    },
  ],
  ['oor_hangers', 'Hangers', 'Drop earrings', 40, { top: 3, rijen: ['...G...', '...b...', '..bB...'], inkt: { G: [GOUD, 0], b: ['#3FA9D8', 0], B: ['#8FD3F0', 0] } }],
  ['oor_oortjes', 'Oortjes', 'Earbuds', 40, { top: 6, rijen: ['...WW..', '....W..', '....W..', '....W..', '....W..'], inkt: { W: [WIT, 1] } }],
  ['oor_oordopjes', 'Oordopjes', 'Foam earplugs', 40, { top: 6, rijen: ['...o...', '...o...'], inkt: { o: ['#F5A623', 1] } }],
  [
    'oor_potlood',
    'Potlood achter je oor',
    'Pencil behind the ear',
    40,
    { top: 9, rijen: [], ander: ['eYYYYwk'], inkt: { e: ['#E79AA8', 0], Y: [GEEL, 0], w: ['#E9C9A0', 0], k: ['#2A2330', 0] } },
  ],
  ['oor_industrial', 'Industrial', 'Industrial bar', 40, { top: 9, rijen: ['.S.....', '..ss...', '....sS.'], inkt: { S: [ZILVER, 1], s: [STAAL, 1] } }],
  ['oor_moertjes', 'Moertjes', 'Hex nuts', 40, { top: 3, rijen: ['...G...', '..nnn..', '..n.n..', '..nnn..'], inkt: { G: [GOUD, 0], n: [STAAL, 0] } }],
  ['oor_vtk', 'VTK-oorbellen', 'VTK earrings', 40, { top: 3, rijen: ['...n...', '..YY...', '..YY...'], inkt: { n: [NAVY, 0], Y: [GEEL, 0] } }],
  [
    'oor_schotel',
    'Schotelantenne',
    'Satellite dish',
    60,
    { top: 9, rijen: [], ander: ['..ddd..', '.dcccd.', '.dcDcd.', '.dcccd.', '..ddd..', '...a...'], inkt: { d: ['#E3E7EE', 2], c: ['#C6CCD6', 1], D: [STAAL2, 3], a: [STAAL2, 1] } },
  ],
  [
    'oor_planeet',
    'Planeetjes',
    'Planet earrings',
    60,
    { top: 3, rijen: ['...G...', '...oo..', '.rroorr', '...oo..'], inkt: { G: [GOUD, 0], o: ['#E8862A', 0], r: ['#F0E0B0', 0] } },
  ],
];

// ── Neus ──────────────────────────────────────────────────────────────────

/**
 * Een neus als patroon: rijen van z0 + 8 (tussen de ogen) naar beneden, kolommen x = cx - 3 tot
 * cx + 2, dus het midden in kolom 2 en 3. Elk teken is een kleur en hoe ver het uitsteekt: 0
 * kleurt de huid, 1 is een blokje voor het gezicht, 2 twee (en het blokje ertussen). Recht van
 * voren zie je geen diepte, enkel kleur: een neus leest door zijn schaduw, en het licht komt van
 * links, zoals in `gezicht`.
 */
type Neus = {
  rijen: string[];
  inkt?: Record<string, Inkt>;
  /** De neus van `gezicht` eerst weg: een andere neus, of iets dat ze vervangt. */
  vorm?: boolean;
  ook?: (p: Pen) => void;
};

const NEUS_BASIS: Record<string, Inkt> = {
  '1': [(p) => p.k.skin, 1],
  '2': [(p) => p.k.skin, 2],
  '3': [(p) => p.k.skin, 3],
  '4': [(p) => p.k.skin, 4],
  a: [(p) => p.k.shade(p.k.skin, 0.9), 1],
  h: [(p) => p.k.mix(p.k.skin, '#FFFFFF', 0.18), 1],
  s: [(p) => p.k.shade(p.k.skin, 0.9), 0],
  S: [(p) => p.schaduw, 0],
  n: [(p) => p.k.mix(p.schaduw, '#3A2020', 0.45), 0],
  L: [(p) => p.k.mix(p.k.skin, '#FFFFFF', 0.18), 0],
};

function neus(p: Pen, n: Neus) {
  const { H, skin, shade } = p.k;
  const f = H.hf;
  if (n.vorm)
    for (let x = H.cx - 2; x <= H.cx + 1; x++)
      for (let z = H.hz0 + 3; z <= H.hz0 + 8; z++) {
        for (let y = f + 1; y <= f + 4; y++) if (p.v.g(x, y, z) === skin && !H.isHoofd(x, y, z)) p.v.p(x, y, z, null);
        const c = p.v.g(x, f, z);
        if (c === p.schaduw || c === shade(skin, 0.9)) zet(p, x, f, z, skin);
      }
  const tekens = { ...NEUS_BASIS, ...n.inkt };
  n.rijen.forEach((rij, j) => {
    const z = H.hz0 + 8 - j;
    [...rij].forEach((ch, i) => {
      const t = tekens[ch];
      if (!t) return;
      const [c, diep] = inkt(p, t);
      if (!c) return;
      const x = H.cx - 3 + i;
      if (diep === 0) opHuid(p, x, z, c);
      else for (let y = f + 1; y <= f + diep; y++) zet(p, x, y, z, c);
    });
  });
  n.ook?.(p);
}

/** Snorharen bij een kattensnoet: donker op een lichte huid, licht op een donkere. */
function snorharen(p: Pen) {
  const { H, skin } = p.k;
  const c = licht(skin) > 0.47 ? '#2A2330' : '#EDE6DA';
  for (const [dx, dz] of [
    [-6, 4],
    [-5, 4],
    [-4, 4],
    [-5, 3],
    [-4, 3],
  ]) {
    opHuid(p, H.cx + dx, H.hz0 + dz, c);
    opHuid(p, H.cx - 1 - dx, H.hz0 + dz, c);
  }
}

const NEUSVORMEN: [string, string, string, number, Neus][] = [
  ['neus_knop', 'Knopneus', 'Button nose', 0, { vorm: true, rijen: ['', '', '', '..h1..', '..sS..'] }],
  ['neus_breed', 'Brede neus', 'Broad nose', 0, { vorm: true, rijen: ['', '', '', '.a11a.', '.S..S.'] }],
  ['neus_recht', 'Rechte neus', 'Straight nose', 0, { vorm: true, rijen: ['..1...', '..1s..', '..1s..', '..1s..', '...S..'] }],
  ['neus_arend', 'Arendsneus', 'Aquiline nose', 0, { vorm: true, rijen: ['', '..1s..', '..2s..', '..1s..', '..1S..'] }],
  ['neus_wip', 'Wipneus', 'Upturned nose', 0, { vorm: true, rijen: ['', '', '', '..1s..', '..nn..'] }],
  ['neus_punt', 'Puntneus', 'Pointed nose', 0, { vorm: true, rijen: ['', '', '..1s..', '..Ps..', '...S..'], inkt: { P: [(p) => p.k.mix(p.k.skin, '#FFFFFF', 0.22), 2] } }],
  ['neus_plat', 'Platte neus', 'Flat nose', 0, { vorm: true, rijen: ['', '', '', '..LL..', '.sSSs.'] }],
  ['neus_scheef', 'Scheve neus', 'Crooked nose', 0, { vorm: true, rijen: ['', '..1s..', '...1s.', '..1s..', '...S..'] }],
  [
    'neus_smoes',
    'Smoesjesneus',
    "Fibber's nose",
    40,
    // Vier blokjes lang, met een roze punt: van voren zie je enkel de punt.
    { vorm: true, rijen: ['', '', '..1s..', '..4S..', '..SS..'], ook: (p) => zet(p, p.k.H.cx - 1, p.k.H.hf + 4, p.k.H.hz0 + 5, p.k.mix(p.k.skin, '#E58A92', 0.4)) },
  ],
];

const NEUZEN: [string, string, string, number, Neus][] = [
  ['neus_ring', 'Neusring', 'Nose ring', 40, { rijen: ['', '', '', '....G.', '....g.'], inkt: { G: [GOUD, 0], g: [GOUD, 1] } }],
  ['neus_septum', 'Septum', 'Septum ring', 40, { rijen: ['', '', '', '', '', '..ss..'], inkt: { s: [ZILVER, 1] } }],
  ['neus_knopje', 'Neusknopje', 'Nose stud', 40, { rijen: ['', '', '', '....D.'], inkt: { D: ['#F2FAFF', 0] } }],
  ['neus_pleister', 'Pleister', 'Plaster', 40, { rijen: ['', '', '.PppP.'], inkt: { P: ['#D9A270', 0], p: ['#F4E4CC', 1] } }],
  ['neus_koud', 'Koude neus', 'Cold nose', 40, { rijen: ['', '', '', '..Rr..', '...r..'], inkt: { R: [(p) => p.k.mix(p.k.skin, ROOD, 0.5), 1], r: [(p) => p.k.mix(p.k.skin, ROOD, 0.35), 0] } }],
  ['neus_zonnecreme', 'Zonnecrème', 'Sunscreen', 40, { rijen: ['', '..W...', '..WW..', '..w...'], inkt: { W: [WIT, 0], w: [WIT, 1] } }],
  ['neus_inkt', 'Inktvlek', 'Ink smudge', 40, { rijen: ['', '', '...b..', '...Bb.'], inkt: { B: ['#2C4A9E', 0], b: ['#4F7FD0', 0] } }],
  ['neus_clown', 'Clownsneus', 'Clown nose', 60, { vorm: true, rijen: ['', '', '', '..Rh..', '..RR..'], inkt: { R: [ROOD, 2], h: ['#FF8A78', 2] } }],
  ['neus_kat', 'Kattensnoet', 'Cat nose', 60, { vorm: true, rijen: ['', '', '', '.pPPp.', '..PP..'], inkt: { p: ['#E88AA0', 0], P: ['#E88AA0', 1] }, ook: snorharen }],
  ['neus_varken', 'Varkenssnuit', 'Pig snout', 60, { vorm: true, rijen: ['', '', '..pp..', '.pkkp.', '..pp..'], inkt: { p: ['#F29AAE', 2], k: ['#B5506A', 2] } }],
  ['neus_eend', 'Eendenbek', 'Duck bill', 60, { vorm: true, rijen: ['', '', '', '..oo..', '.OOOO.', '.OOOO.'], inkt: { o: ['#F2A33A', 1], O: ['#F2A33A', 3] } }],
  ['neus_robot', 'Robotneus', 'Robot nose', 60, { vorm: true, rijen: ['', '', '..s...', '..ss..', '..sr..'], inkt: { s: [STAAL, 1], r: [ROOD, 2] } }],
];

// ── Mond ──────────────────────────────────────────────────────────────────

/**
 * Een mond als patroon: rijen van z0 + 3 (de mondhoeken van een lach) naar beneden, kolommen
 * x = cx - 3 (+ `x0`) en verder, zodat het midden in kolom 2 en 3 ligt. Tekens in `uit` steken
 * een blokje uit. De gewone kleuren volgen de huid: U bovenlip, D onderlip, h glans, K lijn, T
 * tanden, O open mond, G tong.
 *
 * De mond van `gezicht` gaat eerst weg; wat ervoor in de plaats komt, is wat ernaast staat (huid
 * of baard). Een mond komt op wat vooraan staat, ook een baard, maar niet op een neus van hier.
 */
type Mond = {
  rijen: string[];
  x0?: number;
  kleuren?: (p: Pen) => Record<string, Kleur>;
  uit?: string;
  ook?: (p: Pen) => void;
};

function mond(p: Pen, m: Mond) {
  const { H, skin, mix } = p.k;
  const f = H.hf;
  const z0 = H.hz0;
  const eerder = new Set(p.klaar);
  const weg = new Set([mix(skin, '#C2475A', 0.55), mix(skin, '#9A3E36', 0.42), mix(skin, '#D9707E', 0.4), WIT, MONDHOLTE]);
  for (let z = z0; z <= z0 + 3; z++) {
    const yb = voorste(p.v, H.cx - 4, z);
    const naast = (yb >= 0 ? p.v.g(H.cx - 4, yb, z) : null) ?? skin;
    for (let x = H.cx - 3; x <= H.cx + 2; x++) {
      if (weg.has(p.v.g(x, f, z) ?? '')) zet(p, x, f, z, naast);
      if (weg.has(p.v.g(x, f + 1, z) ?? '')) zet(p, x, f + 1, z, null);
    }
  }
  const donker = licht(skin) < 0.35;
  const D = donker ? mix(skin, '#C8707A', 0.5) : mix(skin, '#C2586A', 0.38);
  const kleuren: Record<string, Kleur> = {
    U: donker ? mix(p.schaduw, '#12080A', 0.4) : mix(p.schaduw, '#7A2E36', 0.38),
    D,
    K: donker ? '#0B0708' : mix(p.schaduw, '#3A1620', 0.55),
    T: WIT,
    O: '#5A2430',
    G: '#E07A86',
    h: mix(D, '#FFFFFF', 0.45),
    ...m.kleuren?.(p),
  };
  m.rijen.forEach((rij, j) => {
    const z = z0 + 3 - j;
    [...rij].forEach((ch, i) => {
      const c = kleuren[ch];
      if (!c) return;
      const x = H.cx - 3 + (m.x0 ?? 0) + i;
      const yb = voorste(p.v, x, z);
      if (yb > f + 1 || (yb >= 0 && eerder.has(p.v.i(x, yb, z)))) return;
      if (m.uit?.includes(ch)) {
        const y = yb >= f ? yb + 1 : f + 1;
        if (!eerder.has(p.v.i(x, y, z))) zet(p, x, y, z, c);
      } else if (yb >= f - 1) zet(p, x, yb, z, c);
    });
  });
  m.ook?.(p);
}

/** Een vlammetje uit de mond, schuin naar voren. */
function vuur(p: Pen) {
  const { H } = p.k;
  const x = H.cx - 1;
  const vlam: [number, number, number, string][] = [
    [0, 0, 1, '#E2412F'],
    [1, 0, 1, '#E2412F'],
    [0, 0, 2, '#F28C28'],
    [1, 0, 2, '#F28C28'],
    [0, 1, 2, '#F28C28'],
    [0, 0, 3, '#FFB23A'],
    [1, 1, 3, '#FFD23F'],
    [0, 1, 3, '#FFD23F'],
    [1, 2, 4, '#FFF1A8'],
  ];
  for (const [dx, dz, dy, c] of vlam) zet(p, x + dx, H.hf + dy, H.hz0 + 2 + dz, c);
}

/** Lippenstift: de lippen in een kleur, de lijn ertussen donkerder, en een glans. */
const lippenstift =
  (R: string, h: string) =>
  (p: Pen): Record<string, Kleur> => ({ R, h, k: p.k.shade(R, 0.72) });
const LIPPEN = ['..RR..', '.kkkk.', '.RhRR.'];

const MONDEN: [string, string, string, number, Mond][] = [
  ['mond_vol', 'Volle lippen', 'Full lips', 0, { rijen: ['.U..U.', 'KUUUUK', '.DhDD.'] }],
  ['mond_dun', 'Dunne lippen', 'Thin lips', 0, { rijen: ['......', '.KKKK.'] }],
  ['mond_klein', 'Kleine mond', 'Small mouth', 0, { rijen: ['......', '..UU..', '..D...'] }],
  ['mond_scheef', 'Scheve glimlach', 'Smirk', 0, { rijen: ['....K.', '.KKK..', '..D...'] }],
  ['mond_open', 'Open lach', 'Open laugh', 0, { rijen: ['K....K', '.TTTT.', '.OGGO.'] }],
  ['mond_rood', 'Rode lippenstift', 'Red lipstick', 0, { rijen: LIPPEN, kleuren: lippenstift('#C8372D', '#EE8A80') }],
  ['mond_roze', 'Roze lippenstift', 'Pink lipstick', 0, { rijen: LIPPEN, kleuren: lippenstift('#E0809A', '#F7C6D2') }],
  ['mond_bordeaux', 'Bordeaux', 'Wine lipstick', 0, { rijen: LIPPEN, kleuren: lippenstift('#7A2234', '#B05468') }],
  [
    'mond_nude',
    'Nude glans',
    'Nude gloss',
    0,
    { rijen: ['..RR..', '.kkkk.', '.RWRR.'], kleuren: (p) => ({ R: p.k.mix(p.k.skin, '#B5655A', 0.42), k: p.k.mix(p.k.skin, '#7A3A34', 0.5), W: p.k.mix(p.k.skin, '#FFFFFF', 0.6) }) },
  ],
  ['mond_beugel', 'Beugel', 'Braces', 40, { rijen: ['K....K', '.TSTS.', '..DD..'], kleuren: () => ({ S: '#9AA6B8' }) }],
  [
    'mond_kus',
    'Kusmondje',
    'Kissy lips',
    40,
    { rijen: ['......', '..RR..', '..RR..'], uit: 'R', kleuren: (p) => ({ R: p.k.mix(p.schaduw, '#D0405A', 0.55) }) },
  ],
  ['mond_verbaasd', 'Verbaasd', 'Surprised', 40, { rijen: ['..UU..', '.UOOU.', '..UU..'] }],
  ['mond_melksnor', 'Melksnor', 'Milk moustache', 40, { rijen: ['WWWWWW', 'WUUUUW', '..DD..'], kleuren: () => ({ W: WIT }) }],
  ['mond_glitter', 'Glitterlippen', 'Glitter lips', 40, { rijen: ['..Rg..', '.gRgR.', '.RgRg.'], kleuren: () => ({ R: '#E0809A', g: '#FFE9A0' }) }],
  ['mond_zwart', 'Zwarte lippenstift', 'Black lipstick', 40, { rijen: LIPPEN, kleuren: lippenstift('#2A2330', '#5A5468') }],
  [
    'mond_potlood',
    'Potlood',
    'Pencil bite',
    40,
    {
      x0: -2,
      rijen: ['..........', 'eYYYYYYYwk', '..........'],
      uit: 'eYwk',
      kleuren: () => ({ Y: GEEL, e: '#E79AA8', w: '#E9C9A0', k: '#2A2330' }),
    },
  ],
  ['mond_kauwgom', 'Kauwgombel', 'Bubble gum', 40, { rijen: ['..pp..', '.pPpp.', '.pppp.', '..pp..'], uit: 'pP', kleuren: () => ({ p: '#F29AC0', P: '#FFD6E8' }) }],
  ['mond_vampier', 'Vampiertanden', 'Vampire fangs', 60, { rijen: ['......', 'RRRRRR', '.T..T.', '.T..T.'], kleuren: (p) => ({ R: p.k.mix(p.schaduw, '#7A1A2A', 0.6) }) }],
  ['mond_tong', 'Tong uit', 'Tongue out', 60, { rijen: ['......', '.KKKK.', '..GG..', '..GG..'], uit: 'G', kleuren: () => ({ G: '#E86A80' }) }],
  ['mond_goudtand', 'Gouden tand', 'Gold tooth', 60, { rijen: ['K....K', '.TGTT.', '..DD..'], kleuren: () => ({ G: GOUD }) }],
  ['mond_robot', 'Robotmond', 'Robot mouth', 60, { rijen: ['.SSSS.', '.SYSY.', '.SSSS.'], kleuren: () => ({ S: STAAL, Y: GEEL }) }],
  ['mond_draak', 'Drakenadem', 'Dragon breath', 60, { rijen: ['.K..K.', '.KOOK.', '..DD..'], ook: vuur }],
];

// ── Het register ──────────────────────────────────────────────────────────

export const GEZICHT: Record<string, { teken: (k: BodyKit) => void }> = {};
export const NAMEN: Record<string, Naam> = {};

/** In deze volgorde getekend: eerst de oren, dan de ogen, de neus en als laatste de mond. */
function register<T>(plaats: string, lijst: [string, string, string, number, T][], teken: (p: Pen, o: T) => void) {
  for (const [key, nl, en, prijs, o] of lijst) {
    GEZICHT[key] = { teken: (k) => teken(pen(k), o) };
    NAMEN[key] = { nl, en, prijs, plaats };
  }
}
register('oorvorm', OORVORMEN, oren);
register('oren', OORBELLEN, oren);
register('ogen', OGEN, ogen);
register('neusvorm', NEUSVORMEN, neus);
register('neus', NEUZEN, neus);
register('mond', MONDEN, mond);
