import type { BeardKit, Fn } from '../voxel';
import type { Naam } from './namen';

/**
 * Meer baarden (20 december 2026), getekend zoals die in `baard` van `voxel.ts`. Een naam die
 * hier staat, gaat voor op `baard`; hij moet ook in `NAMEN` en in het contract
 * (`STUDY_LOOK_ITEMS.beard`) staan.
 *
 * Overgenomen uit een eerdere versie van de figuur op een kleiner raster, en hier opnieuw
 * getekend. Het hoofd (`H`): de kin is rij `hz0`, de mond `hz0 + 2`, de snor `hz0 + 3`, de
 * neus `hz0 + 4` tot `hz0 + 6`; het gezicht is het vlak `hf`. `k.laag` legt een laag op de
 * huid en laat de mond open, zoals `baard` dat voor stoppels en een korte baard doet. Wat
 * over de borst valt, staat drie diep voor het bovenstuk: zo komt een logo of een kraag die
 * daarna nog op de borst getekend wordt, achter de baard en niet erop.
 */
export const BAARDEN: Record<string, (k: BeardKit) => void> = {};
export const NAMEN: Record<string, Naam> = {};

// ── Hulpjes ────────────────────────────────────────────────────────────────

/** Baardhaar: de kleur van het haar, met hier en daar een donkerder pluk. */
const haar =
  (k: BeardKit, m = 4): Fn =>
  (x, y, z) =>
    k.h3(x, y, z) % m === 0 ? k.shade(k.c, 0.82) : k.c;

/** Stoppels: om het andere blokje een zweem haar op de huid. */
const stoppels =
  (k: BeardKit, t = 0.45): Fn =>
  (x, y, z) =>
    k.h3(x, y, z) % 2 ? k.mix(k.c, k.skin, t) : k.skin;

/** Een blokje, gespiegeld naar de andere kant van het gezicht. */
function twee(k: BeardKit, x: number, y: number, z: number, c: Fn | string) {
  const { v, H } = k;
  v.p(x, y, z, c);
  v.p(2 * H.cx - 1 - x, y, z, c);
}

/** Het buitenste blokje van het hoofd links en rechts op (y, z), of -1. */
function zijkant(k: BeardKit, y: number, z: number): [number, number] {
  const { H } = k;
  let links = -1;
  let rechts = -1;
  for (let x = H.hx0; x < H.hx1; x++)
    if (H.isHoofd(x, y, z)) {
      if (links < 0) links = x;
      rechts = x;
    }
  return [links, rechts];
}

/** De voorste y van wat er al staat in kolom (x, z) (de borst, een kraag), of -1. */
function voorkant(k: BeardKit, x: number, z: number): number {
  const { v, H } = k;
  for (let y = v.Y - 1; y >= H.hy0; y--) if (v.g(x, y, z)) return y;
  return -1;
}

/**
 * Rijen `z0` tot en met `z1` tussen `x0` en `x1` naar voren aanvullen tot `tot`: wat net
 * onder de kin over de kraag valt, komt zo even ver als wat over de borst valt.
 */
function dieper(k: BeardKit, x0: number, x1: number, z0: number, z1: number, tot: number, kleur: Fn) {
  const { v, H } = k;
  for (let z = z0; z <= z1; z++)
    for (let x = x0; x <= x1; x++) {
      let y = -1;
      for (let at = H.hf + 2; at >= H.hf - 2; at--)
        if (v.g(x, at, z)) {
          y = at;
          break;
        }
      if (y < 0) continue;
      for (let d = y + 1; d <= tot; d++) v.p(x, d, z, kleur(x, d, z));
    }
}

/** Hoe ver een baard over de borst moet komen: vier voor het bovenstuk (zie `opBorst`). */
const borstDiepte = (k: BeardKit) => Math.max(k.H.hf + 1, voorkant(k, k.H.cx, k.H.hz0 - 4) + 4);

/** De volle baard van `voxel.ts`, als basis voor wat langer is: zonder rafels onderaan, want daar loopt hij verder. */
function volleBaard(k: BeardKit) {
  const { v, H, c, h3, shade } = k;
  const { cx, hf: f, hz0: z0 } = H;
  const diep = borstDiepte(k);
  k.laag(0, 6, 7, haar(k), (x, z) => (z === z0 + 4 && Math.abs(x - cx + 0.5) < 2) || z === z0 + 5);
  for (let x = cx - 3; x < cx + 3; x++) v.p(x, f, z0 + 3, c);
  v.box(cx - 4, f - 4, z0 - 1, cx + 4, f + 1, z0, shade(c, 0.85));
  v.box(cx - 5, f + 1, z0 - 1, cx + 5, f + 2, z0 + 2, c);
  v.box(cx - 4, f - 1, z0 - 4, cx + 4, f + 2, z0 - 1, (x, y, z) => (h3(x, y, z) % 4 ? c : shade(c, 0.82)));
  dieper(k, cx - 4, cx + 3, z0 - 4, z0 - 2, diep, haar(k));
  v.p(cx - 1, f + 1, z0 + 2, '#6E2C28');
  v.p(cx, f + 1, z0 + 2, '#6E2C28');
}

/**
 * Een baard die over de borst valt: per rij z (van `boven` naar beneden tot `onder`) de
 * kolommen van `breedte(z)` rond het midden, vier diep voor wat er al staat. Zo diep, omdat
 * een logo, een kraag of een das daarna op het voorste blokje tot drie voor de borst komt:
 * dat valt dan in de baard, en niet erop.
 */
function opBorst(k: BeardKit, boven: number, onder: number, breedte: (z: number) => number, kleur: Fn) {
  const { v, H } = k;
  for (let z = boven; z >= onder; z--) {
    const half = breedte(z);
    for (let x = H.cx - half; x < H.cx + half; x++) {
      const y = voorkant(k, x, z);
      if (y < 0) continue;
      for (let d = 1; d <= 4; d++) v.p(x, y + d, z, kleur(x, y + d, z));
    }
  }
}

// ── Baarden ────────────────────────────────────────────────────────────────

/** Kinriem: een lijntje langs de kaak, van de bakkebaard tot onder de kin; geen snor. */
BAARDEN.kinriem = (k) => {
  const { v, H } = k;
  const { cx, hf: f, hz0: z0 } = H;
  const kleur = haar(k);
  // Onderaan de kin en de kaak, vooraan twee rijen aan de kant en één in het midden.
  k.laag(0, 2, 6, kleur, (x, z) => z === z0 + 1 && Math.abs(x - cx + 0.5) < 3);
  // De bakkebaarden, net voor het oor, en de kaaklijn ernaartoe.
  for (let y = H.cy + 2; y < f; y++) {
    const hoog = y <= H.cy + 3 ? z0 + 7 : y <= H.cy + 4 ? z0 + 3 : z0 + 1;
    for (let z = z0; z <= hoog; z++) {
      const [l, r] = zijkant(k, y, z);
      if (l < 0) continue;
      v.p(l, y, z, kleur(l, y, z));
      v.p(r, y, z, kleur(r, y, z));
    }
  }
};

/** Stuursnor: een snor met de punten omhoog en naar buiten gekruld. */
BAARDEN.stuursnor = (k) => {
  const { v, H, c, shade } = k;
  const { cx, hf: f, hz0: z0 } = H;
  for (let x = cx - 3; x < cx + 3; x++) v.p(x, f, z0 + 3, c);
  v.box(cx - 3, f + 1, z0 + 3, cx + 3, f + 2, z0 + 4, c);
  const punt = shade(c, 0.85);
  for (const [x, z] of [
    [cx - 4, z0 + 3],
    [cx - 5, z0 + 3],
    [cx - 6, z0 + 4],
    [cx - 6, z0 + 5],
    [cx - 5, z0 + 5],
  ])
    twee(k, x, f + 1, z, x === cx - 4 ? c : punt);
};

/** Bakkebaarden: brede bakkebaarden tot op de kaak, verbonden met een snor; de kin bloot. */
BAARDEN.bakkebaarden = (k) => {
  const { v, H, c } = k;
  const { cx, hf: f, hz0: z0 } = H;
  const kleur = haar(k);
  k.laag(1, 8, 7, kleur, (x, z) => {
    const d = Math.abs(x - cx + 0.5);
    if (z === z0 + 3) return false;
    return !(d >= 3.5 && z <= z0 + 5) && !(d >= 5.5 && z <= z0 + 6);
  });
  // De snor, en wat volume opzij.
  v.box(cx - 3, f + 1, z0 + 3, cx + 3, f + 2, z0 + 4, c);
  for (let z = z0 + 1; z <= z0 + 4; z++) {
    twee(k, cx - 6, f + 1, z, kleur);
    if (z <= z0 + 3) twee(k, cx - 5, f + 1, z, kleur);
  }
};

/** Walrus: een borstelige snor van twee rijen die de mond bedekt, met een gerafelde rand. */
BAARDEN.walrus = (k) => {
  const { v, H, c, h3, shade } = k;
  const { cx, hf: f, hz0: z0 } = H;
  const kleur = haar(k, 3);
  for (let x = cx - 4; x < cx + 4; x++) {
    v.p(x, f, z0 + 3, kleur(x, f, z0 + 3));
    for (const z of [z0 + 2, z0 + 3]) v.p(x, f + 1, z, kleur(x, f + 1, z));
    if (x >= cx - 3 && x < cx + 3) for (const z of [z0 + 2, z0 + 3]) v.p(x, f + 2, z, kleur(x, f + 2, z));
    // De gerafelde onderrand: om de andere een pluk lager.
    if ((x - cx) % 2 === 0 || h3(x, 2, z0) % 3 === 0) v.p(x, f + 1, z0 + 1, shade(c, 0.85));
  }
  twee(k, cx - 5, f + 1, z0 + 2, shade(c, 0.85));
  twee(k, cx - 5, f, z0 + 3, c);
};

/** Puntbaard: een snor met opgedraaide punten en een los puntbaardje, met huid ertussen. */
BAARDEN.puntbaard = (k) => {
  const { v, H, c, shade } = k;
  const { cx, hf: f, hz0: z0 } = H;
  const donker = shade(c, 0.85);
  // De snor.
  for (let x = cx - 3; x < cx + 3; x++) v.p(x, f, z0 + 3, c);
  v.box(cx - 3, f + 1, z0 + 3, cx + 3, f + 2, z0 + 4, c);
  twee(k, cx - 4, f + 1, z0 + 3, donker);
  twee(k, cx - 5, f + 1, z0 + 4, donker);
  // Het puntbaardje: twee breed op de kin, en een punt die naar voren en omlaag steekt.
  v.box(cx - 2, f, z0, cx + 2, f + 1, z0 + 2, c);
  v.box(cx - 1, f + 1, z0, cx + 1, f + 2, z0 + 2, c);
  v.box(cx - 1, f, z0 - 1, cx + 1, f + 2, z0, donker);
  v.box(cx - 1, f + 1, z0 - 2, cx + 1, f + 2, z0 - 1, c);
  v.p(cx - 1, f + 2, z0 - 3, donker);
  v.p(cx, f + 2, z0 - 3, donker);
};

/** Blokbaard: twee weken niet geschoren tijdens de blok. Stoppels met plukken, de kin aan een kant langer. */
BAARDEN.blokbaard = (k) => {
  const { v, H, h3 } = k;
  const { cx, hf: f, hz0: z0 } = H;
  const pluk = haar(k);
  const stop = stoppels(k, 0.4);
  k.laag(
    0,
    5,
    6,
    (x, y, z) => ((3 * x + 5 * y + 7 * z) % 5 < 2 ? pluk(x, y, z) : stop(x, y, z)),
    (x, z) => z === z0 + 4 && Math.abs(x - cx + 0.5) < 2,
  );
  // Plukken die uitsteken: de kin rechts in beeld wat langer, en hier en daar een sprietje.
  for (const [x, y, z] of [
    [cx, f + 1, z0],
    [cx + 1, f + 1, z0],
    [cx + 2, f + 1, z0],
    [cx + 1, f, z0 - 1],
    [cx + 2, f, z0 - 1],
    [cx + 2, f + 1, z0 - 1],
    [cx - 5, f + 1, z0 + 1],
    [cx + 4, f + 1, z0 + 2],
  ])
    v.p(x, y, z, h3(x, y, z) % 3 === 0 ? k.shade(k.c, 0.82) : k.c);
};

/** Lange baard: de volle baard, over de borst tot halverwege, smaller wordend en rond. */
BAARDEN.langebaard = (k) => {
  const { H } = k;
  volleBaard(k);
  const onder = H.hz0 - 12;
  opBorst(k, H.hz0 - 5, onder, (z) => {
    const rest = z - onder;
    return rest === 0 ? 2 : rest === 1 ? 3 : 4;
  }, haar(k));
};

/** Vikingvlecht: de volle baard met een vlecht over de borst, twee gele kralen, de snor hangend. */
BAARDEN.vikingvlecht = (k) => {
  const { v, H, c, shade } = k;
  const { cx, hf: f, hz0: z0 } = H;
  volleBaard(k);
  // De snor hangt aan beide kanten langs de mond naar beneden.
  for (let z = z0 - 3; z <= z0 + 3; z++) twee(k, cx - 5, f + 2, z, shade(c, 0.78));
  // De vlecht: twee breed, om de andere rij donker, met twee kralen.
  const onder = z0 - 13;
  const donker = shade(c, 0.72);
  opBorst(k, z0 - 5, onder, () => 1, (x, _y, z) => {
    if (z === z0 - 7 || z === onder + 1) return '#FFD23F';
    return (z + (x === cx - 1 ? 0 : 1)) % 2 === 0 ? donker : c;
  });
  // Het puntje onder de laatste kraal.
  const y = voorkant(k, cx, onder - 1);
  if (y >= 0) {
    v.p(cx - 1, y + 2, onder - 1, c);
    v.p(cx, y + 2, onder - 1, donker);
  }
};

/** Tovenaar: een heel lange baard tot de buik, eerst wat breder, dan naar een zachte punt. */
BAARDEN.tovenaar = (k) => {
  const { H, h3, shade, c } = k;
  volleBaard(k);
  const onder = H.hz0 - 17;
  const licht = shade(c, 1.18);
  opBorst(
    k,
    H.hz0 - 5,
    onder,
    (z) => {
      const rest = z - onder;
      return rest <= 1 ? 1 : rest <= 3 ? 2 : rest <= 6 ? 3 : rest <= 9 ? 4 : 5;
    },
    (x, y, z) => ((x - H.cx) % 3 === 1 && h3(x, y, z) % 3 !== 0 ? licht : h3(x, y, z) % 4 === 0 ? shade(c, 0.82) : c),
  );
};

/** Kerstbaard: een grote ronde witte baard met een gekrulde snor, wat de haarkleur ook is. */
BAARDEN.kerstbaard = (k) => {
  const { v, H, h3 } = k;
  const { cx, hf: f, hz0: z0 } = H;
  const wit: Fn = (x, y, z) => (h3(x, y, z) % 5 === 0 ? '#E2E0D8' : '#FBFAF6');
  const diep = borstDiepte(k);
  k.laag(0, 7, 7, wit, (x, z) => (z === z0 + 4 && Math.abs(x - cx + 0.5) < 2) || (z >= z0 + 5 && Math.abs(x - cx + 0.5) < 4.5));
  // De bol: een halve ellips voor de kin, en daaronder over de borst.
  for (let x = H.hx0; x < H.hx1; x++)
    for (let y = f - 2; y <= f + 2; y++)
      for (let z = z0 - 4; z <= z0 + 2; z++) {
        const r = Math.hypot((x + 0.5 - cx) / 6.2, (z + 0.5 - (z0 - 2)) / 5.2);
        if (r > 1 - Math.max(0, y - f) * 0.16) continue;
        if (y <= f && v.g(x, y, z) && !H.isHoofd(x, y, z)) continue;
        if (z >= z0 + 1 && Math.abs(x + 0.5 - cx) < 2.5 && y > f) continue;
        v.p(x, y, z, wit(x, y, z));
      }
  dieper(k, H.hx0, H.hx1 - 1, z0 - 4, z0 - 2, diep, wit);
  opBorst(k, z0 - 5, z0 - 8, (z) => Math.round(6.2 * Math.sqrt(Math.max(0, 1 - ((z + 0.5 - (z0 - 2)) / 6.4) ** 2))), wit);
  // De mond, een donker spleetje in het wit.
  v.p(cx - 1, f + 1, z0 + 2, '#6E2C28');
  v.p(cx, f + 1, z0 + 2, '#6E2C28');
  // De snor, met krullen naar boven.
  for (let x = cx - 3; x < cx + 3; x++) {
    v.p(x, f + 1, z0 + 3, '#FBFAF6');
    v.p(x, f, z0 + 3, '#FBFAF6');
  }
  for (const [x, z] of [
    [cx - 4, z0 + 3],
    [cx - 5, z0 + 4],
    [cx - 5, z0 + 5],
    [cx - 4, z0 + 5],
  ])
    twee(k, x, f + 1, z, x === cx - 4 && z === z0 + 5 ? '#E2E0D8' : '#FBFAF6');
};

// ── Namen en prijzen ────────────────────────────────────────────────────────

Object.assign(NAMEN, {
  kinriem: { nl: 'Kinriem', en: 'Chin strap', prijs: 40 },
  stuursnor: { nl: 'Stuursnor', en: 'Handlebar moustache', prijs: 40 },
  bakkebaarden: { nl: 'Bakkebaarden', en: 'Mutton chops', prijs: 40 },
  langebaard: { nl: 'Lange baard', en: 'Long beard', prijs: 40 },
  walrus: { nl: 'Walrus', en: 'Walrus moustache', prijs: 40 },
  puntbaard: { nl: 'Puntbaard', en: 'Pointed beard', prijs: 40 },
  blokbaard: { nl: 'Blokbaard', en: 'Exam beard', hint: ['Twee weken niet geschoren', 'Two weeks unshaven'], prijs: 40 },
  vikingvlecht: { nl: 'Vikingvlecht', en: 'Viking braid', prijs: 60 },
  tovenaar: { nl: 'Tovenaar', en: 'Wizard beard', prijs: 60 },
  kerstbaard: { nl: 'Kerstbaard', en: 'Santa beard', prijs: 60 },
} satisfies Record<string, Naam>);
