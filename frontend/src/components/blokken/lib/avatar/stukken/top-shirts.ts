import type { BodyKit, Color, Fn, Front, Top } from '../voxel';
import type { Naam } from './namen';

/**
 * Meer T-shirts, hemden en topjes (20 december 2026), zoals `TOPS` in `voxel.ts`, met
 * eventueel `teken` voor een print of een patroon. Een naam moet ook in `NAMEN` en in het
 * contract (`STUDY_LOOK_ITEMS.top`) staan.
 *
 * Overgenomen uit een eerdere versie van de figuur op een kleiner raster, en hier opnieuw
 * getekend. Een print op de borst staat tussen rij 4 en rij 9 onder de schouder (rij 1 is
 * de bovenste rij van de romp; het grote hoofd verbergt de eerste drie in het midden), en
 * is daar hoogstens 8 breed, vanaf rij 9 hoogstens 6: bij een vrouw met een smal postuur
 * is de taille daar zo smal. Een patroon over het hele shirt gaat met `overal`, en loopt
 * zo vanzelf mee met elk lichaam.
 */

// ── Hulpjes ────────────────────────────────────────────────────────────────

/** Dezelfde vaste ruis als `h3` in `voxel.ts`, voor een stof die al bij het laden bestaat. */
function ruis(x: number, y: number, z: number): number {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1442695041)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return (n ^ (n >>> 16)) >>> 0;
}
/** Een stof: meestal `a`, hier en daar `b`. */
const tex =
  (a: string, b: string, m = 6): Fn =>
  (x, y, z) =>
    ruis(x, y, z) % m === 0 ? b : a;
/** Gemêleerd: per blokje een tint lichter of donkerder. */
const heather =
  (a: string, licht: string, donker: string, m = 7): Fn =>
  (x, y, z) => {
    const h = ruis(x, y, z) % m;
    return h === 0 ? licht : h === 1 ? donker : a;
  };
const mod = (n: number, m: number) => ((n % m) + m) % m;
/** Een kleur half met een andere gemengd (voor een stof die al bij het laden bestaat). */
function mix2(a: string, b: string): string {
  const h = (s: string, i: number) => parseInt(s.slice(i, i + 2), 16);
  const m = (i: number) => Math.round((h(a, i) + h(b, i)) / 2).toString(16).padStart(2, '0');
  return `#${m(1)}${m(3)}${m(5)}`;
}

const WIT = '#F4F5F7';
const NAVY = '#1F2A4D';
const NAVY2 = '#22305A';
const GEEL = '#FFD23F';
const GOUD = '#EDBD22';
const ZWART = '#1D1F26';
const ROOD = '#C8372D';

type Kleuren = Readonly<Record<string, string>>;

/**
 * Een tekening vooraan: `rijen` van boven naar onder, de bovenste op rij `rij` onder de
 * schouder, elk teken een kleur uit `kleuren` (een punt laat staan). Gecentreerd rond het
 * midden, `dx` blokjes opzij (positief naar hoge x, rechts in beeld).
 */
function borst(k: BodyKit, rijen: readonly string[], kleuren: Kleuren, rij = 4, dx = 0) {
  gespannen(k);
  const w = rijen[0].length;
  const x0 = k.R.cx - Math.floor(w / 2) + dx;
  rijen.forEach((lijn, i) => {
    for (let j = 0; j < w; j++) {
      const c = kleuren[lijn[j]];
      if (c) k.F(x0 + j, k.R.zT1 - rij - i, c);
    }
  });
}

/**
 * Bij een vrouw spant de stof over de borst: de gleuf ertussen (een kolom diep, op `cx - 1`)
 * wordt gevuld. Anders valt elke verticale streep van een print daar weg, want schuin van
 * voren verbergt de rechterborst die kolom.
 */
function gespannen(k: BodyKit) {
  if (!k.vrouw) return;
  const { v, R } = k;
  const x = R.cx - 1;
  const y = R.yf + 1;
  for (let z = R.zT1 - 7; z <= R.zT1 - 5; z++) if (!v.g(x, y, z) && v.g(x - 1, y, z) && v.g(x + 1, y, z)) v.p(x, y, z, k.topc);
}

/** Zoals `F`, maar op de rug en gespiegeld, zodat wat je tekent van achteren leest. */
function rugF(k: BodyKit): Front {
  return (x, z, c) => {
    const xx = 2 * k.R.cx - 1 - x;
    const y = k.R.yb;
    if (!k.v.g(xx, y, z)) return -1;
    k.v.p(xx, y, z, c);
    return y;
  };
}

/** Hetzelfde als `borst`, op de rug. */
function rug(k: BodyKit, rijen: readonly string[], kleuren: Kleuren, rij = 4, dx = 0) {
  const B = rugF(k);
  const w = rijen[0].length;
  const x0 = k.R.cx - Math.floor(w / 2) + dx;
  rijen.forEach((lijn, i) => {
    for (let j = 0; j < w; j++) {
      const c = kleuren[lijn[j]];
      if (c) B(x0 + j, k.R.zT1 - rij - i, c);
    }
  });
}

/** Waar een blokje van het shirt zit, voor een patroon met `overal`. */
type Plek = {
  /** Op een mouw, anders op de romp. */
  arm: boolean;
  /** De rij vanaf de schouder: 1 is de bovenste rij van de romp (ook op een mouw). */
  r: number;
  /**
   * Op de romp: hoe ver rond de romp vanaf het midden vooraan, in blokjes (negatief naar
   * lage x); vooraan is `Math.floor(s)` gelijk aan `x - cx`. Op een mouw: `x + y`.
   */
  s: number;
  /** Op de rug van de romp. */
  rug: boolean;
  /** De boord onderaan een lange mouw. */
  manchet: boolean;
};

/** De halve omtrek van de romp, in de eenheid van `s`. */
const halfRond = (k: BodyKit) => k.R.x1 - k.R.x0 - 1 + (k.R.yf - 1 - k.R.yb);

/**
 * Een patroon over het hele shirt: elk blokje dat nog de kleur van de stof heeft (niet de
 * boord, niet wat `deco` erop zette), krijgt de kleur die `verf` geeft; `undefined` laat
 * het staan.
 */
function overal(k: BodyKit, verf: (x: number, y: number, z: number, p: Plek) => Color | undefined) {
  const { v, R, topc } = k;
  const hw = (R.x1 - R.x0) / 2 - 0.5;
  const dd = R.yf - 1 - R.yb;
  const xa = Math.max(0, R.armen[0][0] - 2);
  const xb = Math.min(v.X, R.armen[1][1] + 2);
  const ya = Math.max(0, R.yb - 2);
  const yb = Math.min(v.Y, R.yf + 10);
  const za = Math.max(0, R.zA0 - 4);
  const zb = Math.min(v.Z, R.zT1 + 1);
  for (let x = xa; x < xb; x++)
    for (let y = ya; y < yb; y++)
      for (let z = za; z < zb; z++) {
        const i = v.i(x, y, z);
        const g = v.a[i];
        if (!g) continue;
        const c = topc(x, y, z);
        if (!c) continue;
        const arm = x < R.armen[0][1] || x >= R.armen[1][0];
        const manchet = arm && g !== c && g === k.shade(c, 0.86);
        if (g !== c && !manchet) continue;
        let s = x + y;
        let achter = false;
        if (!arm) {
          const ax = x - R.cx + 0.5;
          const dF = R.yf - 1 - y;
          const dB = y - R.yb;
          const dS = hw - Math.abs(ax);
          const kant = ax < 0 ? -1 : 1;
          if (dF <= 0 || (dF <= dS && dF <= dB)) s = ax;
          else if (dB <= dS) {
            s = kant * (2 * hw + dd - Math.abs(ax));
            achter = true;
          } else {
            s = kant * (hw + dF);
            achter = dF > dd / 2;
          }
        }
        const n = verf(x, y, z, { arm, r: R.zT1 - z, s, rug: achter, manchet });
        if (n !== undefined) v.a[i] = n;
      }
}

/** De boord rond de hals, op de bovenste rij van de romp (zoals `hals` in `deco`). */
function boord(k: BodyKit, c: string) {
  const { v, R } = k;
  for (let x = R.cx - 3; x < R.cx + 3; x++)
    for (let y = R.cy - 3; y < R.cy + 3; y++)
      if (v.g(x, y, R.zT1 - 1) && (x < R.cx - 2 || x >= R.cx + 2 || y < R.cy - 2 || y >= R.cy + 2)) v.p(x, y, R.zT1 - 1, c);
}

/** Een band rond de hals, een rij boven de romp: de voet van een kraag. */
function kraagband(k: BodyKit, c: string) {
  const { v, R } = k;
  for (let x = R.cx - 3; x < R.cx + 3; x++)
    for (let y = R.cy - 3; y < R.cy + 3; y++) {
      if (x >= R.cx - 2 && x < R.cx + 2 && y >= R.cy - 2 && y < R.cy + 2) continue;
      if (y >= R.cy + 2 && x >= R.cx - 1 && x < R.cx + 1) continue;
      v.p(x, y, R.zT1, c);
    }
}

/** Een v-hals: huid in een v tot op rij `diep`, met een boord errond (of niet). */
function vhals(k: BodyKit, rand: string | null, diep = 5) {
  const huid = k.skin;
  for (let r = 1; r <= diep; r++) {
    const z = k.R.zT1 - r;
    // Hoe breed de v op deze rij is: bovenaan 6, onderaan 0.
    const w = Math.max(0, Math.round(((diep - r) / (diep - 1)) * 3));
    for (let x = k.R.cx - w; x < k.R.cx + w; x++) k.F(x, z, huid);
    if (rand) {
      k.F(k.R.cx - w - 1, z, rand);
      k.F(k.R.cx + w, z, rand);
    }
  }
}

/** Mouwen die tot aan de elleboog opgerold zijn: de rand van de korte mouw, een rij lager. */
function opgerold(k: BodyKit, c: string) {
  const { v, R } = k;
  for (const a of R.armen)
    for (let x = a[0] - 1; x < a[1] + 1; x++)
      for (let y = R.ay0 - 1; y < R.ay1 + 1; y++)
        for (let z = R.zA1 - 8; z < R.zA1 - 6; z++) if (v.g(x, y, z) === R.skin) v.p(x, y, z, z === R.zA1 - 8 ? k.shade(c, 0.9) : c);
}

/** Cijfers van drie breed en vijf hoog, voor een rugnummer. */
const CIJFERS: Record<string, readonly string[]> = {
  0: ['###', '#.#', '#.#', '#.#', '###'],
  1: ['.#.', '##.', '.#.', '.#.', '###'],
};
const getal = (s: string) => CIJFERS[s[0]].map((_, i) => [...s].map((d) => CIJFERS[d][i]).join('.'));

// ── Prints ─────────────────────────────────────────────────────────────────

const PI = ['#######', '.#...#.', '.#...#.', '.#...#.', '##...##'];
const INTEGRAAL = ['..##', '.#..', '.#..', '.#..', '.#..', '##..'];
const TANDWIEL = ['.#.#.#.', '.#####.', '##...##', '.#...#.', '##...##', '.#####.', '.#.#.#.'];
const ERLENMEYER = ['.wwww.', '..ww..', '.wllw.', '.wggw.', 'wgbggw', 'wwwwww'];
const KOFFIE = ['.s.s..', 's.s...', 'wbbw..', 'wwwwww', 'wwww.w', 'wwwwww', '.ww...'];
const FRIET = ['.m.y.', 'ymyyy', 'yyyyy', 'rwrwr', '.rwr.', '..r..'];
const BLIKSEM = ['...##', '..##.', '.##..', '#####', '..##.', '.##..', '##...'];
const PROMPT = ['g.....', '.g....', '..g...', '.g....', 'g..ggg'];
const KEVER = ['.#...#.', '..#k#..', '#hgLgg#', '.ggLgg.', '#ggLgg#', '..gLg..'];
const EEND = ['..yy..', '.yyko.', '.yyyoo', 'yyyyy.', '.yyyy.'];
const KASTEEL = ['.g....g.', '###..###', '#y#..#y#', '########', '#y#yy#y#', '.######.'];
const ROOS = ['..llll..', '.lrbbrl.', 'lrbaabrl', 'lrbaabrl', '.lrbbrl.', '..llll..'];

/** Een gewoon T-shirt met een print op de borst. */
const printshirt = (c: Fn, rijen: readonly string[], kleuren: Kleuren, rij = 4, dx = 0): Top => ({
  mouw: 'kort',
  c,
  teken: (k) => borst(k, rijen, kleuren, rij, dx),
});

// ── De stukken ─────────────────────────────────────────────────────────────

export const SHIRTS: Record<string, Top> = {
  tshirt_rood: { mouw: 'kort', c: tex('#C8372D', '#B9302A') },
  tshirt_vhals: {
    mouw: 'kort',
    c: heather('#A3ABBA', '#ADB4C2', '#99A1B0'),
    teken: (k) => vhals(k, '#7F889A', 6),
  },
  tshirt_lang: {
    mouw: 'lang',
    c: tex('#2F9E6B', '#2A9161'),
    teken: (k) => boord(k, '#1E7A50'),
  },
  topje: {
    mouw: 'geen',
    c: tex('#E0745A', '#D9694F'),
    teken: (k) => {
      const { R } = k;
      const rand = '#C9604A';
      overal(k, (x, y, z, p) => {
        if (p.arm) return undefined;
        const fx = x - R.cx;
        // Blote schouders: enkel twee bandjes over de schouder.
        if (x < R.x0 || x >= R.x1) return R.skin;
        if (p.r <= 4 && (fx <= -5 || fx >= 4)) return R.skin;
        if (p.r === 1) return fx === -4 || fx === -3 || fx === 2 || fx === 3 ? rand : R.skin;
        if (p.r <= 3 && fx >= -2 && fx <= 1) return R.skin;
        if (p.r === 4 && fx >= -2 && fx <= 1) return rand;
        if (p.r <= 3) return fx === -3 || fx === 2 ? rand : undefined;
        return undefined;
      });
    },
  },
  tshirt_breton: {
    mouw: 'lang',
    c: tex(WIT, '#E9ECF1'),
    teken: (k) => {
      overal(k, (x, y, z, p) => {
        if (p.manchet) return WIT;
        if (p.arm && z < k.R.zA0 + 6) return WIT;
        return p.r >= 4 && p.r % 2 === 0 ? '#2B3B62' : undefined;
      });
    },
  },
  polo: {
    mouw: 'kort',
    c: tex('#8C2F45', '#83293F'),
    teken: (k) => {
      kraagband(k, '#9A3550');
      borst(
        k,
        ['cccccccc', 'ccccpccc', 'cccbpccc', 'eccppcce', '.eebpee.', '...pp...'],
        { c: '#9A3550', e: '#F0E6CC', p: '#74243A', b: '#F0E6CC' },
        1,
      );
    },
  },
  tshirt_honkbal: {
    mouw: 'lang',
    c: tex('#F0E6CC', '#E6DABE'),
    mouwc: '#2B3B62',
    teken: (k) => {
      const hw = (k.R.x1 - k.R.x0) / 2 - 0.5;
      boord(k, '#2B3B62');
      overal(k, (x, y, z, p) => {
        if (p.arm) return undefined;
        const ax = Math.abs(x - k.R.cx + 0.5);
        if (ax > hw) return '#2B3B62';
        return p.r <= 4 && ax >= hw - (4 - p.r) ? '#2B3B62' : undefined;
      });
    },
  },
  hemd_jeans: {
    mouw: 'kort',
    c: tex('#5E86B8', '#6B93C4', 4),
    teken: (k) => {
      kraagband(k, '#79A0CE');
      opgerold(k, '#8FB0D6');
      borst(
        k,
        ['cccccccc', 'ccccpccc', 'cccbpccc', 'eccppcce', '.eepbee.', 'fbfppfbf', 'dddppddd', 'dddbpddd', '...pp...', '...pp...', '...bp...'],
        { c: '#79A0CE', e: '#4A6FA5', p: '#4A6FA5', b: WIT, f: '#4A6FA5', d: '#557DAF' },
        1,
      );
    },
  },
  hemd_roze: {
    mouw: 'kort',
    c: tex('#E8B4B8', '#DFA9AE'),
    teken: (k) => {
      const { v, R } = k;
      // Pofmouwen.
      for (const a of R.armen)
        v.box(a[0] - 1, R.ay0 - 1, R.zA1 - 4, a[1] + 1, R.ay1 + 1, R.zA1, (x, y, z) => (k.h3(x, y, z) % 4 ? '#E8B4B8' : '#DCA2A7'));
      kraagband(k, WIT);
      borst(k, ['wwwwwwww', 'wwww.www', '.ww..ww.', '...b....', '........', '...b....', '........', '...b....'], { w: WIT, b: WIT }, 1);
    },
  },
  tshirt_zakje: {
    mouw: 'kort',
    c: tex('#9DB88A', '#94AF81'),
    teken: (k) => borst(k, ['nnn', 'www', 'nnn', 'www'], { n: '#2B3B62', w: WIT }, 5, 2),
  },
  tshirt_pi: printshirt(tex('#2A8C8C', '#25807F'), PI, { '#': '#F0E6CC' }, 4),
  tshirt_integraal: printshirt(tex('#7A5BC7', '#7053BB'), INTEGRAAL, { '#': WIT }, 4),
  tshirt_sinus: {
    mouw: 'kort',
    c: tex('#1F5C6B', '#1B5361'),
    teken: (k) => {
      const golf = (s: number) => 7 + 2 * Math.sin((2 * Math.PI * s) / 9);
      overal(k, (x, y, z, p) => {
        if (p.arm) return undefined;
        const a = golf(p.s - 0.5);
        const b = golf(p.s + 0.5);
        return p.r >= Math.round(Math.min(a, b)) && p.r <= Math.round(Math.max(a, b)) ? GEEL : undefined;
      });
    },
  },
  tshirt_tandwiel: printshirt(tex('#E0A526', '#D69C1F'), TANDWIEL, { '#': '#1D2742' }, 4),
  tshirt_erlenmeyer: printshirt(tex('#9C86D6', '#927BCC'), ERLENMEYER, { w: WIT, l: '#D8E6F5', g: '#4CC27A', b: '#B9F0C8' }, 4),
  tshirt_koffie: printshirt(tex('#7A5236', '#6F4A30'), KOFFIE, { s: '#E6E9EF', w: WIT, b: '#4A2C1D' }, 4),
  tshirt_friet: printshirt(tex('#2B3B62', '#263559'), FRIET, { y: GEEL, m: WIT, r: ROOD, w: WIT }, 4),
  tshirt_bliksem: printshirt(tex('#46506A', '#3F4860'), BLIKSEM, { '#': GEEL }, 4),
  tshirt_terminal: printshirt(tex('#1D1F26', '#23262F'), PROMPT, { g: '#4CC27A' }, 4),

  tshirt_cantus: {
    mouw: 'kort',
    c: tex(WIT, '#E9ECF1'),
    teken: (k) => {
      gespannen(k);
      k.logo(k.F, k.R.cx, k.R.zT1 - 7, NAVY, true);
      handtekeningen(k);
    },
  },
  tshirt_skyline: {
    mouw: 'kort',
    c: tex('#9CC3E6', '#93BADD'),
    teken: (k) => {
      const DAKEN = [2, 3, 3, 1, 4, 4, 2, 5, 2, 3, 1, 3];
      overal(k, (x, y, z, p) => {
        if (p.arm) return undefined;
        const u = Math.floor(p.s);
        // Vooraan in het midden de toren van de Universiteitsbibliotheek, met zijn spits.
        let dak = DAKEN[mod(u, DAKEN.length)];
        if (!p.rug && (u === -1 || u === 0)) dak = 6;
        if (!p.rug && (u === -2 || u === 1)) dak = 4;
        const top = 10 - dak;
        if (p.r < top || p.r > 10) return undefined;
        if (p.r === 10 && mod(u, 3) === 1) return GEEL;
        if (p.r === top + 2 && dak >= 4 && mod(u, 2) === 0) return GEEL;
        return '#1D2742';
      });
      borst(k, ['.#', '##'], { '#': '#1D2742' }, 3, 0);
    },
  },
  tshirt_kever: printshirt(tex('#E9DFC4', '#DFD4B7'), KEVER, { '#': '#1D2742', k: '#1D2742', g: '#2F9E6B', L: '#1D2742', h: '#4CC27A' }, 4),
  tshirt_eendjes: {
    mouw: 'kort',
    c: tex('#6CC3C9', '#62B8BE'),
    teken: (k) => {
      borst(k, EEND, { y: GEEL, k: '#1D2742', o: '#E8782E' }, 4);
      overal(k, (x, y, z, p) => (!p.arm && p.r === 10 && mod(Math.floor(p.s), 2) === 0 ? WIT : undefined));
    },
  },
  tshirt_kasteel: printshirt(tex('#E3D3AE', '#D9C8A1'), KASTEEL, { '#': '#46506A', g: GOUD, y: GEEL }, 4),
  shirt_rugby: {
    mouw: 'lang',
    c: tex('#1E6B52', '#1B624B'),
    teken: (k) => {
      overal(k, (x, y, z, p) => {
        if (p.manchet) return WIT;
        return mod(Math.floor((p.r - 1) / 2), 2) === 1 ? '#F0E6CC' : undefined;
      });
      kraagband(k, WIT);
      borst(k, ['ww.pp.ww', 'wwepp.ww', '.wepbew.', '...pp...', '...pb...'], { w: WIT, e: '#D9DDE6', p: WIT, b: '#1E6B52' }, 1);
    },
  },
  shirt_voetbal: {
    mouw: 'kort',
    c: tex(ROOD, '#BF322A'),
    teken: (k) => {
      overal(k, (x, y, z, p) => {
        if (p.arm) return (y === k.R.ay0 + 1 || y === k.R.ay0 + 2) && (x === k.R.armen[0][0] || x === k.R.armen[1][1] - 1) ? WIT : undefined;
        const zij = Math.abs(p.s) > (k.R.x1 - k.R.x0) / 2 && !p.rug;
        return zij && p.r >= 3 && (y === k.R.cy - 1 || y === k.R.cy) ? WIT : undefined;
      });
      vhals(k, WIT, 4);
      borst(k, ['###', '#r#', '#r#', '.#.'], { '#': WIT, r: ROOD }, 5, 2);
      rug(k, getal('10'), { '#': WIT }, 4);
    },
  },
  hemd_hawai: {
    mouw: 'kort',
    c: (x, y, z) => {
      const u = x + y;
      const hart = (a: number, b: number) => mod(b, 4) === 1 && mod(a + 3 * Math.floor(b / 4), 6) === 1;
      if (hart(u, z)) return GEEL;
      if (hart(u - 1, z) || hart(u + 1, z) || hart(u, z - 1) || hart(u, z + 1)) return WIT;
      if (hart(u - 3, z - 1) || hart(u - 4, z - 1)) return '#4CB86A';
      return '#3A6FC0';
    },
    teken: (k) => {
      vhals(k, null, 4);
      kraagband(k, '#3A6FC0');
      borst(k, ['c......c', 'cc....cc', '.c....c.'], { c: '#2F5CA3' }, 1);
    },
  },
  tshirt_tiedye: {
    mouw: 'kort',
    c: tex('#E79AA8', '#DE8F9D'),
    teken: (k) => {
      const VERF = ['#E79AA8', '#F0A04B', '#FFD23F', '#4FB3A9', '#8E6CCF'];
      const P = halfRond(k);
      overal(k, (x, y, z, p) => {
        if (p.arm) return VERF[mod(Math.floor(z / 2), 5)];
        const s = p.rug ? (p.s > 0 ? P - p.s : -P - p.s) : p.s;
        const dz = p.r - (p.rug ? 5 : 7);
        const hoek = Math.atan2(dz, s);
        const band = Math.floor((5 * hoek) / (2 * Math.PI) + Math.hypot(s, dz) / 2.2);
        return VERF[mod(band, 5)];
      });
      boord(k, '#8E6CCF');
    },
  },
  shirt_operatie: {
    mouw: 'kort',
    c: tex('#4AA59A', '#45998F'),
    teken: (k) => {
      vhals(k, '#3C8F85', 5);
      borst(k, ['r.b', 'eee', 'ppp', 'ppp'], { r: ROOD, b: '#2F6DA8', e: '#3C8F85', p: '#45998F' }, 5, 2);
    },
  },

  shirt_bolletjes: {
    mouw: 'kort',
    c: (x, y, z) => (mod(z, 2) === 0 && mod(x + y + mod(Math.floor(z / 2), 2) * 2, 4) === 0 ? ROOD : WIT),
    teken: (k) => {
      kraagband(k, ROOD);
      boord(k, ROOD);
      borst(k, ['.zz.', '.zz.', '.z..', '.z..', '.t..'], { z: '#AEB7C6', t: '#D9DDE6' }, 1, 0);
    },
  },
  tshirt_smoking: {
    mouw: 'kort',
    c: tex(ZWART, '#23262F'),
    teken: (k) => {
      borst(
        k,
        ['.wwwwww.', 'gwwwwwwg', 'wbbwwbbw', 'wbbkkbbw', 'wbbwwbbw', 'gwwwwwwg', '.gwssg..', '..gwwg..', '...sg...', '...gg...'],
        { w: WIT, b: '#0E0F13', k: '#4A4E5A', s: ZWART, g: '#3A3E4A' },
        2,
      );
      k.F(k.R.cx + 4, k.R.zT1 - 7, WIT);
      k.F(k.R.cx + 4, k.R.zT1 - 6, '#D9DDE6');
    },
  },
  tshirt_mondriaan: {
    mouw: 'kort',
    c: tex(WIT, '#EEF0F3'),
    teken: (k) => {
      overal(k, (x, y, z, p) => {
        if (p.arm) return x < k.R.cx ? (z === k.R.zA1 - 6 ? ZWART : '#D83A2E') : undefined;
        const u = Math.floor(p.s);
        if (p.r === 6 || p.r === 11) return ZWART;
        if (p.rug) {
          if (Math.abs(u) === Math.floor(halfRond(k) / 2)) return ZWART;
          return u < 0 && p.r < 6 ? '#D83A2E' : undefined;
        }
        if (u === -3 || (u === 2 && p.r > 6)) return ZWART;
        if (u <= -4 && p.r < 6) return '#D83A2E';
        if (u >= -2 && u <= 1 && p.r > 6 && p.r < 11) return GEEL;
        if (u >= 3 && p.r > 11) return '#2F5CA3';
        return undefined;
      });
    },
  },
  tshirt_regenboog: {
    mouw: 'kort',
    c: tex('#8E6CCF', '#8463C4'),
    teken: (k) => {
      const BOOG = ['#E0453A', '#F0913A', '#FFD23F', '#4CB86A', '#3F7CC4', '#8E6CCF'];
      const h = k.R.zT1 - k.R.zT0;
      overal(k, (x, y, z, p) => BOOG[Math.min(5, Math.max(0, Math.floor(((p.r - 1) * 6) / h)))]);
    },
  },
  tshirt_melkweg: {
    mouw: 'kort',
    c: tex('#241B4A', '#2A2052'),
    teken: (k) => {
      overal(k, (x, y, z, p) => {
        if (ruis(x, y, z) % 13 === 0) return WIT;
        if (p.arm) return undefined;
        const s = p.s - 0.8 * (p.r - 7);
        const d = Math.abs(p.rug ? s + 6 : s);
        if (d < 1) return '#C266B8';
        if (d < 2) return '#7A4FB8';
        if (d < 3) return s > 0 ? '#4F7FD0' : '#4A3596';
        return undefined;
      });
      const ster = ['.s.', 'sws', '.s.'];
      borst(k, ster, { s: '#FFF1B8', w: '#FFFFFF' }, 4, -3);
      borst(k, ster, { s: '#FFF1B8', w: '#FFFFFF' }, 8, 2);
      rug(k, ster, { s: '#FFF1B8', w: '#FFFFFF' }, 5, 1);
    },
  },
  tshirt_oscilloscoop: {
    mouw: 'kort',
    c: (x, y, z) => (mod(x + y, 3) === 0 || mod(z, 3) === 0 ? '#1C3B2F' : '#10261E'),
    teken: (k) => {
      const spoor = (s: number) => 7 + 2 * Math.sin((2 * Math.PI * s) / 6);
      overal(k, (x, y, z, p) => {
        if (p.arm || p.rug) return undefined;
        const a = spoor(p.s - 0.5);
        const b = spoor(p.s + 0.5);
        const lo = Math.round(Math.min(a, b));
        const hi = Math.round(Math.max(a, b));
        if (p.r >= lo && p.r <= hi) return '#7CF2A0';
        if (p.r === lo - 1 || p.r === hi + 1) return '#3FA36A';
        return undefined;
      });
      boord(k, '#2E323D');
    },
  },
  shirt_matroos: {
    mouw: 'lang',
    c: tex(WIT, '#E9ECF1'),
    teken: (k) => {
      const { R } = k;
      overal(k, (x, y, z, p) => {
        if (p.manchet) return '#2B3B62';
        if (p.arm) return z < R.zA0 + 6 ? (z === R.zA0 + 4 ? WIT : '#2B3B62') : undefined;
        // De matrozenkraag: een vierkante lap op de rug, met een witte bies.
        if (p.rug && p.r <= 7) {
          const u = Math.abs(p.s);
          const P = halfRond(k);
          if (P - u > 5) return undefined;
          return p.r === 6 || P - u === 5 ? WIT : p.r === 7 ? undefined : '#2B3B62';
        }
        return undefined;
      });
      borst(
        k,
        ['nn.ss.nn', 'wnnssnnw', '.wnssnw.', '..wnnw..', '...rr...', '..r..r..', '..r..r..'],
        { n: '#2B3B62', w: WIT, s: k.skin, r: ROOD },
        1,
      );
    },
  },
  tshirt_skelet: {
    mouw: 'kort',
    c: tex(ZWART, '#23262F'),
    teken: (k) => {
      const BOT = '#F0F6EC';
      const SCHADUW = '#D9DDE6';
      overal(k, (x, y, z, p) => {
        if (p.arm) return (x === k.R.armen[0][0] || x === k.R.armen[1][1] - 1) && y === k.R.ay0 + 1 ? BOT : undefined;
        if (p.rug) {
          const u = Math.abs(p.s);
          const P = halfRond(k);
          if (P - u < 1) return p.r % 2 === 0 ? BOT : SCHADUW;
          if (p.r >= 4 && p.r <= 6 && P - u >= 2 && P - u <= 3) return SCHADUW;
          return [7, 9, 11].includes(p.r) && P - u >= 1 ? BOT : undefined;
        }
        if (Math.abs(p.s) > (k.R.x1 - k.R.x0) / 2 && [5, 7, 9].includes(p.r)) return BOT;
        return undefined;
      });
      borst(
        k,
        ['ccc..ccc', '...ss...', 'rrrssrrr', '...ss...', 'rrrssrrr', '...ss...', '.rrssrr.', '...ss...'],
        { c: SCHADUW, s: BOT, r: BOT },
        3,
      );
    },
  },

  tshirt_glasinlood: {
    mouw: 'kort',
    c: (x, y, z) => {
      // Ruitjes in lood, meest blauw, hier en daar een ruitje rood, goud of groen.
      const u = x + y;
      if (mod(z, 4) === 0 || mod(u, 4) === 0) return '#24262E';
      const JUWELEN = ['#3E6FC4', '#2F5CA3', '#5B8BDA', '#3E6FC4', '#C8372D', '#E8B83A', '#3BAA72', '#2F5CA3'];
      const c = JUWELEN[ruis(Math.floor(u / 4), Math.floor(z / 4), 7) % JUWELEN.length];
      return mod(u, 4) === 1 && mod(z, 4) === 3 ? mix2(c, '#FFFFFF') : c;
    },
    teken: (k) => borst(k, ROOS, { l: '#24262E', r: '#C8372D', a: GEEL, b: '#E8B83A' }, 4),
  },
  tshirt_warmtebeeld: {
    mouw: 'kort',
    c: tex('#E0453A', '#D93E33'),
    teken: (k) => {
      const WARMTE = ['#FFF6D8', GEEL, '#F0913A', '#E0453A', '#B93A8C', '#5B3FA8', '#2F3F9E'];
      const P = halfRond(k);
      const w = (k.R.x1 - k.R.x0) / 2;
      overal(k, (x, y, z, p) => {
        const ruisje = ruis(x, y, z) % 3 === 0 ? 1 : 0;
        if (p.arm) return WARMTE[Math.min(6, 3 + Math.floor((k.R.zA1 - z) / 4) + ruisje)];
        const s = p.rug ? (p.s > 0 ? P - p.s : -P - p.s) : p.s;
        const zij = Math.abs(p.s) > w - 0.5 && Math.abs(p.s) < P - w + 0.5;
        const d = Math.hypot(s, p.r - (p.rug ? 6 : 7)) / 1.6;
        return WARMTE[Math.min(6, Math.max(zij ? 3 : 0, Math.floor(d) + ruisje))];
      });
      boord(k, '#5B3FA8');
    },
  },
  tshirt_hologram: {
    mouw: 'kort',
    c: (x, y, z) => {
      const FOLIE = ['#F6C6E0', '#C9D6FF', '#BDEFF0', '#D9F5C8', '#FFF1B8', '#E3C8FF'];
      return ruis(x, y, z) % 11 === 0 ? '#FFFFFF' : FOLIE[mod(Math.floor((x + y + 1.5 * z) / 2), 6)];
    },
  },
  tshirt_lichtkrant: {
    mouw: 'kort',
    c: (x, y, z) => (mod(x + y + z, 2) === 0 ? '#262A33' : '#15171C'),
    teken: (k) => {
      const led =
        (F: Front): Front =>
        (x, z) =>
          F(x, z, mod(x + z, 2) ? '#FFE89A' : GEEL);
      gespannen(k);
      k.logo(led(k.F), k.R.cx, k.R.zT1 - 8, GEEL, false);
      k.logo(led(rugF(k)), k.R.cx, k.R.zT1 - 8, GEEL, false);
      boord(k, '#33363F');
    },
  },

  tshirt_printplaat: {
    mouw: 'kort',
    c: tex('#1E6B4E', '#1A5E44', 4),
    teken: (k) => {
      overal(k, (x, y, z, p) => (p.arm && z === k.R.zA1 - 6 ? GOUD : undefined));
      const KLEUR = { p: GEEL, t: GOUD, m: '#D9DDE6', C: '#1D1F26', d: GEEL, R: '#AEB7C6', 1: '#4FD1E8', 2: '#FF5A4A', 3: GEEL };
      borst(k, ['p.t...1.', '..t..ttp', 'tmCCCCm.', '.mCdCCmt', 'tmCCCCm.', '.t.tt.t.', '.R.t..2.'], KLEUR, 4);
      rug(k, ['p.ttt...', '..t.ttt.', 'ttt...t2', '.....tt.', 'pttt....', '...t.ttp'], KLEUR, 4);
    },
  },
  tshirt_pailletten: {
    mouw: 'kort',
    c: (x, y, z) => {
      const PAILLET = [GOUD, GEEL, '#CF9E1F', GOUD, '#FFE89A', '#CF9E1F', GOUD];
      return ruis(x, y, z) % 23 === 0 ? '#FFFFFF' : PAILLET[ruis(z, x, y) % 7];
    },
    teken: (k) => {
      const navy = (F: Front): Front => (x, z) => F(x, z, k.h3(x, 3, z) % 3 === 0 ? NAVY2 : NAVY);
      gespannen(k);
      k.logo(navy(k.F), k.R.cx, k.R.zT1 - 8, NAVY, false);
      k.logo(navy(rugF(k)), k.R.cx, k.R.zT1 - 8, NAVY, false);
    },
  },
};

/** Handtekeningen van een cantus: korte streepjes in alle kleuren, nooit over het logo. */
function handtekeningen(k: BodyKit) {
  const INKT = ['#C8372D', '#2F6DA8', '#2F9E6B', '#1D2742', '#E79AA8', '#E0A526'];
  const { R } = k;
  const B = rugF(k);
  const rijen = R.zT1 - R.zT0 - 4;
  for (const achter of [0, 1]) {
    const F = achter ? B : k.F;
    for (let i = 0; i < 11; i++) {
      const c0 = -5 + (k.h3(i, achter, 11) % 9);
      const r0 = 4 + (k.h3(i, achter, 23) % rijen);
      const stap = (k.h3(i, achter, 37) % 3) - 1;
      const lengte = 2 + (k.h3(i, achter, 41) % 2);
      const kleur = INKT[k.h3(i, achter, 53) % INKT.length];
      for (let j = 0; j < lengte; j++) {
        const c = c0 + j;
        const r = r0 + stap * j;
        if (!achter && c >= -4 && c <= 3 && r >= 4 && r <= 8) continue;
        F(R.cx + c, R.zT1 - r, kleur);
      }
    }
  }
}

export const NAMEN: Record<string, Naam> = {
  tshirt_rood: { nl: 'Rood T-shirt', en: 'Red T-shirt', prijs: 0 },
  tshirt_vhals: { nl: 'Grijze v-hals', en: 'Grey V-neck', prijs: 0 },
  tshirt_lang: { nl: 'Groene longsleeve', en: 'Green long sleeve', prijs: 0 },
  topje: { nl: 'Topje', en: 'Tank top', prijs: 0 },
  tshirt_breton: { nl: 'Bretoense streep', en: 'Breton stripes', prijs: 40 },
  polo: { nl: 'Polo', en: 'Polo shirt', prijs: 40 },
  tshirt_honkbal: { nl: 'Honkbalshirt', en: 'Baseball tee', prijs: 40 },
  hemd_jeans: { nl: 'Jeanshemd', en: 'Denim shirt', prijs: 40 },
  hemd_roze: { nl: 'Roze blouse', en: 'Pink blouse', prijs: 40 },
  tshirt_zakje: { nl: 'Zakjesshirt', en: 'Pocket tee', prijs: 40 },
  tshirt_pi: { nl: 'Pi-shirt', en: 'Pi tee', hint: ['Wiskundige ingenieurstechnieken', 'Mathematical eng.'], prijs: 40 },
  tshirt_integraal: { nl: 'Integraalshirt', en: 'Integral tee', prijs: 40 },
  tshirt_sinus: { nl: 'Sinusshirt', en: 'Sine tee', prijs: 40 },
  tshirt_tandwiel: { nl: 'Tandwielshirt', en: 'Gear tee', hint: ['Werktuigkunde', 'Mechanical'], prijs: 40 },
  tshirt_erlenmeyer: { nl: 'Erlenmeyershirt', en: 'Flask tee', hint: ['Chemie', 'Chemical'], prijs: 40 },
  tshirt_koffie: { nl: 'Koffieshirt', en: 'Coffee tee', prijs: 40 },
  tshirt_friet: { nl: 'Frietshirt', en: 'Fries tee', prijs: 40 },
  tshirt_bliksem: { nl: 'Bliksemshirt', en: 'Lightning tee', hint: ['Elektrotechniek', 'Electrical'], prijs: 40 },
  tshirt_terminal: { nl: 'Terminalshirt', en: 'Terminal tee', hint: ['Computerwetenschappen', 'Computer science'], prijs: 40 },
  tshirt_cantus: { nl: 'Cantusshirt', en: 'Cantus shirt', prijs: 60 },
  tshirt_skyline: { nl: 'Leuvense skyline', en: 'Leuven skyline', prijs: 60 },
  tshirt_kever: { nl: 'Kevershirt', en: 'Beetle tee', prijs: 60 },
  tshirt_eendjes: { nl: 'Eendjesshirt', en: 'Duck tee', prijs: 60 },
  tshirt_kasteel: { nl: 'Kasteelshirt', en: 'Castle tee', prijs: 60 },
  shirt_rugby: { nl: 'Rugbyshirt', en: 'Rugby shirt', prijs: 60 },
  shirt_voetbal: { nl: 'Voetbalshirt', en: 'Football shirt', prijs: 60 },
  hemd_hawai: { nl: 'Hawaïhemd', en: 'Hawaiian shirt', prijs: 60 },
  tshirt_tiedye: { nl: 'Tie-dye', en: 'Tie-dye', prijs: 60 },
  shirt_operatie: { nl: 'Operatieshirt', en: 'Scrubs', hint: ['Biomedisch', 'Biomedical'], prijs: 60 },
  shirt_bolletjes: { nl: 'Bolletjestrui', en: 'Polka dot jersey', prijs: 120 },
  tshirt_smoking: { nl: 'Smokingshirt', en: 'Tuxedo tee', prijs: 120 },
  tshirt_mondriaan: { nl: 'Mondriaanshirt', en: 'Mondrian tee', prijs: 120 },
  tshirt_regenboog: { nl: 'Regenboogshirt', en: 'Rainbow tee', prijs: 120 },
  tshirt_melkweg: { nl: 'Melkwegshirt', en: 'Galaxy tee', prijs: 120 },
  tshirt_oscilloscoop: { nl: 'Oscilloscoop', en: 'Oscilloscope tee', hint: ['Elektrotechniek', 'Electrical'], prijs: 120 },
  shirt_matroos: { nl: 'Matrozenshirt', en: 'Sailor top', prijs: 120 },
  tshirt_skelet: { nl: 'Skeletshirt', en: 'Skeleton tee', prijs: 120 },
  tshirt_glasinlood: { nl: 'Glas-in-lood', en: 'Stained glass', prijs: 200 },
  tshirt_warmtebeeld: { nl: 'Warmtebeeld', en: 'Thermal image', prijs: 200 },
  tshirt_hologram: { nl: 'Hologram', en: 'Hologram', prijs: 200 },
  tshirt_lichtkrant: { nl: 'VTK-lichtkrant', en: 'VTK LED shirt', prijs: 200 },
  tshirt_printplaat: { nl: 'Printplaat', en: 'Circuit board', hint: ['Elektrotechniek', 'Electrical'], prijs: 300 },
  tshirt_pailletten: { nl: 'VTK-pailletten', en: 'VTK sequins', prijs: 300 },
};
