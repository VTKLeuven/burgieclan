import type { BodyKit, Color, Fn, Top } from '../voxel';
import type { Naam } from './namen';

/**
 * De prinsessenkleedjes (26 december 2026, gevraagd via de feedback van de app; nummers 1, 2 en 4
 * uit https://claude.ai/artifact/TEGpx9D4TtzJF2hb7XjGEU). Het is één stuk in de winkel met drie
 * versies (`STUDY_LOOK_VARIANTS` in het contract): wie het koopt, kiest welk kleedje hij draagt.
 *
 * Een kleedje is een bovenstuk met zijn eigen rok: `broek` is gezet, dus de gekozen broek valt
 * weg zolang je het draagt, zoals bij het kostuum. De rok is een klok van ellipsen rond de romp,
 * laag per laag, in vaste treden gekleurd naar de plooi waarin een blokje ligt.
 */

/** Een vaste ruis per blokje, zoals `h3` in `voxel.ts`, met een zout voor een tweede reeks. */
function ruis(x: number, y: number, z: number, zout: number): number {
  let n = (Math.imul(x + zout * 101, 374761393) + Math.imul(y + zout * 211, 668265263) + Math.imul(z + zout * 307, 1442695041)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return (n ^ (n >>> 16)) >>> 0;
}
const vast =
  (c: string): Fn =>
  () =>
    c;

const NAVY = '#1F2A4D';

// ── De rok ─────────────────────────────────────────────────────────────────

/** Een blokje van de rok. */
type Plek = {
  z: number;
  /** Hoogte: 0 aan de taille, 1 aan de zoom. */
  t: number;
  /** De hoek rond de romp: 0 vooraan, positief naar hoge x. */
  th: number;
  /** Waar in de plooi: 1 op de rug ervan, -1 in de vouw. */
  plooi: number;
  /** Rijen boven de zoom. */
  rij: number;
  x: number;
  y: number;
  /** Aan de buitenkant, waar je het ziet. */
  rand: boolean;
};
type Rok = {
  zTop: number;
  zoom: number;
  /** Hoeveel blokjes breder dan de romp op hoogte `t`. */
  uit: (t: number) => number;
  plooien: number;
  /** Hoe diep de plooien aan de zoom zijn, in blokjes. */
  diepte: number;
  /** Waar de rok open is, zodat je de laag eronder ziet. */
  open?: (p: Plek) => boolean;
  kleur: (p: Plek) => string;
};

/** Zoveel van de straal is hol: daar ziet niemand iets, en het scheelt rekenwerk op een telefoon. */
const HOL = 0.55;

function rok(k: BodyKit, r: Rok, stof: string) {
  const { v, R, topc } = k;
  const my = (R.yb + R.yf) / 2;
  const a0 = (R.x1 - R.x0) / 2;
  const b0 = (R.yf - R.yb) / 2;
  // Over de benen, de schoenen en de stof zelf, nooit over een arm of lang haar.
  const mag = (x: number, y: number, z: number) => {
    const c = v.g(x, y, z);
    if (!c) return true;
    if (z < R.zT0 && x >= R.x0 && x < R.x1 && y >= R.ly0 - 1 && y < R.ly1 + 2) return true;
    return c === stof || c === topc(x, y, z);
  };
  for (let z = r.zoom; z <= r.zTop; z++) {
    const t = (r.zTop - z) / Math.max(1, r.zTop - r.zoom);
    const basis = r.uit(t);
    const diepte = r.diepte * t;
    const ruim = basis + diepte;
    for (let x = Math.max(0, Math.floor(R.cx - a0 - ruim)); x < Math.min(v.X, Math.ceil(R.cx + a0 + ruim)); x++)
      for (let y = Math.max(0, Math.floor(my - b0 - ruim)); y < Math.min(v.Y, Math.ceil(my + b0 + ruim)); y++) {
        const px = x + 0.5 - R.cx;
        const py = y + 0.5 - my;
        // Eerst wat er zeker buiten of in het holle deel valt: een hoek berekenen kost het meest.
        const q = (px / (a0 + ruim)) ** 2 + (py / (b0 + ruim)) ** 2;
        if (q > 1 || q < HOL * HOL) continue;
        const th = Math.atan2(px, py);
        const plooi = Math.cos(th * r.plooien);
        const w = basis + plooi * diepte;
        const d = Math.sqrt((px / (a0 + w)) ** 2 + (py / (b0 + w)) ** 2);
        if (d > 1) continue;
        const p: Plek = { x, y, z, t, th, plooi, rij: z - r.zoom, rand: d > 1 - 1.3 / (a0 + w) };
        if (r.open?.(p) || !mag(x, y, z)) continue;
        v.p(x, y, z, r.kleur(p));
      }
  }
}

type Tinten = readonly [string, string, string, string];
/** De tint van een plooi, van de vouw (donker) tot de rug (licht). */
const tint = (plooi: number, c: Tinten) => (plooi > 0.75 ? c[3] : plooi > 0.05 ? c[2] : plooi > -0.7 ? c[1] : c[0]);

// ── Het lijfje ─────────────────────────────────────────────────────────────

/** Elk blokje van de romp dat nog stof is, opnieuw kleuren; `r` 1 is de bovenste rij, `j` de afstand tot het midden. */
function lijf(k: BodyKit, f: (b: { x: number; y: number; z: number; r: number; j: number; voor: boolean }) => Color | undefined) {
  const { v, R, topc } = k;
  const nieuw: [number, number, number, Color][] = [];
  for (let x = R.x0 - 4; x < R.x1 + 4; x++)
    for (let y = R.yb - 2; y < R.yf + 3; y++)
      for (let z = R.zT0; z < R.zT1; z++) {
        const g = v.g(x, y, z);
        if (!g || g !== topc(x, y, z)) continue;
        const c = f({ x, y, z, r: R.zT1 - z, j: Math.abs(x + 0.5 - R.cx), voor: !v.g(x, y + 1, z) });
        if (c) nieuw.push([x, y, z, c]);
      }
  for (const [x, y, z, c] of nieuw) v.p(x, y, z, c);
}

/** Blote schouders: huid tot `diep` rijen onder de schouder, vooraan met een punt, met een boord eronder. */
function hals(k: BodyKit, boord: string, diep: number, choker = false) {
  const { v, R, skin, shade, topc } = k;
  if (!choker) {
    // De schaduw van de kraag rond de nek hoort bij een shirt; hier is dat huid.
    const z = R.zT1 - 1;
    for (let x = R.x0; x < R.x1; x++)
      for (let y = R.yb - 1; y < R.yf + 3; y++) if (v.g(x, y, z) === shade(topc(x, y, z) ?? '#000000', 0.82)) v.p(x, y, z, skin);
  }
  lijf(k, ({ y, r, j, voor }) => {
    const lijn = y >= R.cy && j < 1 ? diep + 1 : diep;
    if (r <= lijn) return r === lijn && voor && j < 1 ? shade(skin, 0.9) : skin;
    return r === lijn + 1 ? boord : undefined;
  });
}

// ── De armen ───────────────────────────────────────────────────────────────

/** Een arm die iets vasthoudt, is gebogen: de onderarm wijst dan naar voren. */
const gebogen = (k: BodyKit, i: number) => k.R.handen[i].y0 !== k.R.ay0;

/**
 * De armen onderaan `reik` blokjes naar buiten, zodat de handen op de rok rusten in plaats van
 * erin te verdwijnen. Een gebogen arm, of een die een hand vasthoudt (`Pose`), blijft staan.
 */
function armenUit(k: BodyKit, reik: number) {
  const { v, R } = k;
  R.armen.forEach((a, i) => {
    if (gebogen(k, i) || !v.g(a[0], R.ay0 + 1, R.zA0) || !v.g(a[1] - 1, R.ay0 + 1, R.zA0)) return;
    const dir = i === 0 ? -1 : 1;
    const span = R.zA1 - 1 - R.zA0;
    for (let z = R.zA0; z < R.zA1; z++) {
      const off = Math.round(Math.pow((R.zA1 - 1 - z) / span, 1.15) * reik) * dir;
      if (!off) continue;
      for (let y = R.ay0; y < R.ay1; y++) {
        const oud: Color[] = [];
        for (let x = a[0]; x < a[1]; x++) {
          oud.push(v.g(x, y, z));
          v.p(x, y, z, null);
        }
        oud.forEach((c, j) => c && v.p(a[0] + j + off, y, z, c));
      }
    }
    const h = R.handen[i];
    R.handen[i] = { ...h, x0: h.x0 + reik * dir, x1: h.x1 + reik * dir, mx: h.mx + reik * dir };
  });
}

/** Een pofmouw: een bol met straal `s` rond de schouder. */
function pof(k: BodyKit, s: number, zak: number, c: (x: number, y: number, z: number, d: number) => string) {
  const { v, R } = k;
  R.armen.forEach((a, i) => {
    const mx = (a[0] + a[1]) / 2 + (i === 0 ? -0.5 : 0.5);
    const my = (R.ay0 + R.ay1) / 2;
    const mz = R.zA1 - zak;
    for (let x = Math.floor(mx - s - 1); x <= mx + s + 1; x++)
      for (let y = Math.floor(my - s - 1); y <= my + s + 1; y++)
        for (let z = Math.floor(mz - s); z <= mz + s && z < R.zT1; z++) {
          const d = Math.sqrt(((x + 0.5 - mx) / (s - 0.3)) ** 2 + ((y + 0.5 - my) / s) ** 2 + ((z + 0.5 - mz) / s) ** 2);
          if (d > 1) continue;
          // Op de arm, op de stof of in het lege, nooit in het haar of het hoofd.
          const g = v.g(x, y, z);
          const arm = x >= a[0] && x < a[1] && y >= R.ay0 && y < R.ay1;
          if (g && !arm && g !== k.topc(x, y, z)) continue;
          v.p(x, y, z, c(x, y, z, d));
        }
  });
}

/** Lange handschoenen: de blote onderarm vanaf de hand, `rijen` hoog, met een boord. */
function handschoenen(k: BodyKit, rijen: number, c: string, boord: string) {
  const { v, R, skin, shade } = k;
  const donker = shade(skin, 0.88);
  const verf = (x: number, y: number, z: number, kleur: string) => {
    const g = v.g(x, y, z);
    if (g === skin || g === donker) v.p(x, y, z, kleur);
  };
  const romp = k.vrouw ? 1 : R.se;
  R.armen.forEach((a, i) => {
    if (gebogen(k, i)) {
      const h = R.handen[i];
      for (let x = a[0]; x < a[1]; x++)
        for (let y = R.ay1; y < h.y1; y++) for (let z = h.z0; z < h.z1; z++) verf(x, y, z, y === R.ay1 ? boord : c);
      return;
    }
    for (let x = i === 0 ? 0 : R.x1 + romp; x < (i === 0 ? R.x0 - romp : v.X); x++)
      for (let y = R.ay0; y < R.ay1; y++) for (let z = R.zA0; z < R.zA0 + rijen; z++) verf(x, y, z, z === R.zA0 + rijen - 1 ? boord : c);
  });
  // De vingers om wat je vasthoudt, tekent `buildFigure` daarna opnieuw in `R.skin`.
  R.skin = c;
}

/** Een strik op de rug, met vier linten die over de rok hangen. */
function strik(k: BodyKit, z0: number, c: string, donker: string) {
  const { v, R } = k;
  const achterste = (x: number, z: number) => {
    for (let y = 0; y < v.Y; y++) if (v.g(x, y, z)) return y;
    return R.yb;
  };
  const erbij = (x: number, y: number, z: number, kleur: string) => {
    if (y >= 0 && !v.g(x, y, z)) v.p(x, y, z, kleur);
  };
  for (let j = -5; j < 5; j++) {
    const n = j < 0 ? -j : j + 1;
    const h = n === 1 ? 0 : n <= 3 ? 1 : 2;
    const x = R.cx + j;
    const y = Math.min(achterste(x, z0), R.yb) - 1;
    for (let z = z0 - h; z <= z0 + h; z++) erbij(x, y, z, n === 1 || (n === 3 && z === z0) ? donker : c);
    if (n === 1) erbij(x, y - 1, z0, donker);
  }
  for (const [dx, lang, kleur] of [
    [-3, 8, c],
    [-2, 8, donker],
    [1, 10, donker],
    [2, 10, c],
  ] as const)
    for (let z = z0 - 2; z > z0 - 2 - lang; z--) erbij(R.cx + dx, achterste(R.cx + dx, z) - 1, z, kleur);
}

// ── De kleedjes ────────────────────────────────────────────────────────────

const SATIJN: Tinten = ['#5E93CF', '#7FB2E3', '#97C6EF', '#B9DDF8'];
const LAGEN: Tinten = ['#F8C3D4', '#F4A9C2', '#EE90B0', '#E67BA1'];
/** De stof van de benen onder de rok: bijna die van de rok, zodat er nergens iets doorschijnt. */
const ONDER = { prinses: '#E9F3FC', prinses_bal: '#FFD241', prinses_tule: '#EE8FB1' };

export const KLEEDJES: Record<string, Top> = {
  // Hemelsblauw satijn: een overrok die vooraan openvalt op een witte onderrok.
  prinses: {
    mouw: 'geen',
    c: vast('#8CBDEA'),
    broek: vast(ONDER.prinses),
    teken: (k) => {
      const { R } = k;
      const zTop = R.zT0 + 2;
      armenUit(k, 4);
      hals(k, '#F3F9FF', 3, true);
      lijf(k, ({ z, j, voor }) => (voor && j < 1 && z % 2 ? '#F3F9FF' : j > 3 && j < 4 ? '#7FB2E3' : undefined));
      rok(
        k,
        {
          zTop,
          zoom: R.zb,
          uit: (t) => 6.6 * Math.pow(t, 0.55),
          plooien: 16,
          diepte: 0,
          kleur: (p) => (p.rij === 0 ? '#B9D6EF' : p.rij === 3 || p.rij === 5 ? '#A9CDEE' : p.plooi < -0.8 ? '#DCEAF7' : '#F4F9FE'),
        },
        ONDER.prinses,
      );
      const boog = (t: number) => 0.16 + 0.75 * Math.pow(t, 1.5);
      rok(
        k,
        {
          zTop,
          zoom: R.zb + 2,
          uit: (t) => 0.6 + 7.6 * Math.pow(t, 0.42),
          plooien: 9,
          diepte: 0.35,
          open: (p) => Math.abs(p.th) < boog(p.t),
          kleur: (p) => {
            if (Math.abs(p.th) - boog(p.t) < 0.13) return p.z % 3 === 0 ? '#D3E8FA' : '#FFFFFF';
            return p.rij === 0 ? '#FFFFFF' : p.rij === 1 ? '#D3E8FA' : tint(p.plooi, SATIJN);
          },
        },
        ONDER.prinses,
      );
      pof(k, 3.6, 3, (x, y, z, d) => ((x + y) % 4 === 0 ? '#7FB2E3' : z >= R.zA1 - 2 && d > 0.6 ? '#C6E3FA' : '#A2CEF3'));
      handschoenen(k, 8, '#F6FAFF', '#CFE2F4');
      strik(k, R.zT0 + 4, '#FFFFFF', '#A9CDEE');
    },
  },
  // VTK-geel: een overrok die op acht plaatsen met een navy strikje opgenomen is.
  prinses_bal: {
    mouw: 'geen',
    c: vast('#FFD23F'),
    broek: vast(ONDER.prinses_bal),
    teken: (k) => {
      const { R, v, skin } = k;
      const zTop = R.zT0 + 2;
      const hoog = zTop - R.zb;
      armenUit(k, 4);
      hals(k, '#FFE994', 2);
      lijf(k, ({ z, j, voor }) => (z === R.zT0 + 3 || z === R.zT0 + 4 ? NAVY : voor && (j + z) % 4 < 1 ? '#EDBD22' : undefined));
      rok(
        k,
        {
          zTop,
          zoom: R.zb,
          uit: (t) => 8 * Math.pow(t, 0.5) + (t < 0.55 ? 0.7 * Math.min(1, t * 5) : 0),
          plooien: 16,
          diepte: 0,
          kleur: (p) => {
            // `u` loopt van strikje tot strikje; ertussen zakt de stof door.
            const u = ((p.th / (2 * Math.PI) + 0.5) * 8 + 0.5) % 1;
            const naast = Math.min(u, 1 - u);
            const knoop = Math.abs((0.42 - p.t) * hoog);
            if (p.rand && knoop < 1.6 && (naast < 0.1 || (naast < 0.2 && knoop > 0.5))) return NAVY;
            const e = (0.42 + 0.27 * Math.sin(u * Math.PI) - p.t) * hoog;
            if (e >= 1.1) return Math.floor(e) % 4 === 3 ? '#EDBD22' : '#FFD23F';
            if (e >= 0) return '#FFF6CF';
            if (e > -1.1) return '#D9A21B';
            return p.rij === 0 ? NAVY : p.rij === 1 ? '#FFF6CF' : p.plooi < -0.85 ? '#F7D566' : '#FFE694';
          },
        },
        ONDER.prinses_bal,
      );
      // Een gedrapeerde rand onder de schouders, die ook over de armen loopt.
      for (let x = R.armen[0][0] - 1; x < R.armen[1][1] + 1; x++)
        for (let y = R.yb - 1; y < R.yf + 3; y++)
          for (let z = R.zT1 - 5; z < R.zT1 - 2; z++) {
            const arm = x < R.x0 - 1 || x >= R.x1 + 1;
            if (arm && (y < R.ay0 - 1 || y > R.ay1)) continue;
            const g = v.g(x, y, z);
            if (g ? !arm && g !== skin : !arm || !(v.g(x, y - 1, z) || v.g(x, y + 1, z) || v.g(x + 1, y, z) || v.g(x - 1, y, z))) continue;
            v.p(x, y, z, z === R.zT1 - 3 ? '#FFE994' : (x + y) % 3 === 0 ? '#EDBD22' : '#FFD23F');
          }
      for (const dx of [-1, 0]) for (const dz of [4, 5]) v.voor(R.cx + dx, R.zT1 - dz, R.yb, R.yf + 4, dz === 5 ? NAVY : '#3B5BC0');
      handschoenen(k, 9, '#F7F4EE', '#DAD5C8');
      strik(k, R.zT0 + 3, NAVY, '#3347B8');
    },
  },
  // Roze tule tot boven de enkel: vier lagen, elk met een gegolfde rand.
  prinses_tule: {
    mouw: 'geen',
    c: vast('#EE8FB0'),
    broek: vast(ONDER.prinses_tule),
    teken: (k) => {
      const { R, v, skin, shade } = k;
      const zTop = R.zT0 + 2;
      const zoom = R.zb + 5;
      R.legs.forEach(([a, b]) => {
        for (let x = a; x < b; x++)
          for (let y = R.ly0; y < R.ly1; y++)
            for (let z = R.zb; z <= zoom; z++)
              if (v.g(x, y, z) === ONDER.prinses_tule) v.p(x, y, z, y === R.ly1 - 1 && x === a + 1 ? shade(skin, 0.88) : skin);
      });
      armenUit(k, 4);
      hals(k, '#FFE3EC', 3);
      lijf(k, ({ x, y, z, r }) => {
        if (z === R.zT0 + 3 || z === R.zT0 + 4) return '#FFE3EC';
        if (r <= 4) return undefined;
        return ruis(x, y, z, 2) % 6 === 0 ? '#FFF3B0' : ruis(x, y, z, 4) % 7 === 0 ? '#FFFFFF' : undefined;
      });
      /** In welke laag een hoogte valt, en hoe ver in die laag (0 bovenaan, 1 aan haar rand). */
      const laag = (t: number) => {
        const q = Math.min(3.999, t * 4);
        const i = Math.floor(q);
        return { i, f: q - i };
      };
      const perLaag = (zTop - zoom) / 4;
      const vouw = LAGEN.map((c) => shade(c, 0.9));
      const boven = LAGEN.map((c) => shade(c, 0.94));
      rok(
        k,
        {
          zTop,
          zoom,
          uit: (t) => {
            const { i, f } = laag(t);
            return 2 + i * 1.75 + 2.6 * Math.pow(f, 0.55);
          },
          plooien: 13,
          diepte: 1.1,
          kleur: (p) => {
            const { i, f } = laag(p.t);
            if (f > 1 - 1.1 / perLaag) return p.plooi > 0 ? '#FFFFFF' : '#FFE3EC';
            if (p.rand && ruis(p.x, p.y, p.z, 7) % 23 === 0) return '#FFF3B0';
            return p.plooi < -0.35 ? vouw[i] : f < 0.3 ? boven[i] : LAGEN[i];
          },
        },
        ONDER.prinses_tule,
      );
      pof(k, 3.2, 2, (x, y) => ((x + y) % 3 === 0 ? '#F4A9C2' : '#FFD9E5'));
      strik(k, R.zT0 + 4, '#E0648F', '#C24A76');
      // Een roosje vooraan op de band.
      for (const [dx, dz] of [
        [1, 3],
        [2, 3],
        [1, 4],
        [2, 4],
      ]) {
        const c = (dx + dz) % 2 === 0 ? '#E0648F' : '#C24A76';
        const y = v.voor(R.cx + dx, R.zT0 + dz, 0, v.Y, c);
        if (y >= 0) v.p(R.cx + dx, y + 1, R.zT0 + dz, c);
      }
    },
  },
};

export const NAMEN: Record<string, Naam> = {
  prinses: { nl: 'Prinses', en: 'Princess', hint: ['3 kleedjes', '3 dresses'], versie: ['Hemelsblauw satijn', 'Sky-blue satin'], prijs: 200 },
  prinses_bal: { nl: 'Gele baljurk', en: 'Yellow ball gown', prijs: 200 },
  prinses_tule: { nl: 'Roze tule', en: 'Pink tulle', prijs: 200 },
};
