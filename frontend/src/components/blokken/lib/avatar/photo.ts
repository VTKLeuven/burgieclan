import type { AppStudyLook } from '../vtkContract';
import { pngUri } from './png';
import { blank, buildFigure, crop, fillRect, front, noise, paste, type Picture, type Pose } from './voxel';

/**
 * De groepsfoto zelf (29 december 2026; tot dan in `render.ts`), zonder React en zonder wachtrij: vtk.be
 * tekent ze met exact dezelfde code en houdt ze bij (`lib/app-api/avatar/` in vtk-website-new, een kopie die
 * `npm run contract:check` vergelijkt). Pas je hier, in `voxel.ts`, `png.ts` of `stukken/` iets aan, haal het
 * daar dan op met `node scripts/sync-avatar.mjs`.
 */

/** Een vaste sleutel voor een figuur, onafhankelijk van de volgorde van de velden. */
export function lookKey(look: AppStudyLook): string {
  return [
    look.body,
    look.height,
    look.build,
    look.muscles,
    look.skin,
    look.brows,
    look.nose,
    look.mouth,
    look.jaw,
    look.freckles,
    look.eyes,
    look.hair,
    look.hairColor,
    look.beard ?? '',
    look.glasses ?? '',
    look.top,
    look.bottom,
    look.shoes,
    look.head ?? '',
    [...(look.extras ?? [])].sort().join('+'),
  ].join('|');
}

/** Zoveel figuren en poses houden we bij. */
const MAX_FIGURES = 400;

export const fronts = new Map<string, Picture>();

/** Iedereen recht van voren, bijgesneden: hetzelfde beeld als het portret, maar helemaal. */
export function frontOf(look: AppStudyLook): Picture {
  const key = lookKey(look);
  const known = fronts.get(key);
  if (known) return known;
  const picture = crop(front(buildFigure(look)), 0);
  if (fronts.size >= MAX_FIGURES) fronts.delete(fronts.keys().next().value as string);
  fronts.set(key, picture);
  return picture;
}

/** Hoever twee mensen naast elkaar staan, en hoeveel hoger een rij erachter staat. */
const STEP = 22;
const ROW_UP = 21;
const MAX_PER_ROW = 9;
/**
 * Vanaf zoveel mensen wordt de foto een panorama (het praesidium is met tachtig): hoogstens
 * `WIDE_PER_ROW` naast elkaar en de rijen verder uit elkaar, zodat elk gezicht boven de
 * rij ervoor uitkomt. In de app veeg je erdoor op een vaste grootte, in plaats van
 * iedereen te verkleinen tot hij in de kaart past.
 */
export const WIDE_FROM = 19;
const WIDE_PER_ROW = 26;
const WIDE_ROW_UP = 22;

/** Hoe scherp de foto getekend wordt om over het hele scherm in te zoomen; in de lijst volstaat `INLINE_SCALE`. */
export const INLINE_SCALE = 3;
export const photoScale = (count: number) => (count > 30 ? INLINE_SCALE : count > 18 ? 4 : 5);

export type GroupPhoto = {
  uri: string;
  w: number;
  h: number;
  /** Een panorama voor een grote groep (`WIDE_FROM`): de app toont ze om door te vegen. */
  wide: boolean;
  /** Waar elk lid staat, in pixels van het beeld (voor een tik op iemand). */
  people: { id: string; x: number; y: number; w: number; h: number }[];
  /** Waar een koppel elkaars hand vasthoudt, in pixels van het beeld: daar stijgen de hartjes op. */
  hands: { x: number; y: number }[];
};

/** `holdsHandWith`: de `id` van wie dit lid de hand geeft (een easter egg uit de admin). */
export type Member = { id: string; look: AppStudyLook; holdsHandWith?: string };

/** Hoeveel pixels een koppel verder uit elkaar staat dan de rest, zodat de armen ertussen passen. */
const SPREAD = 3;

/**
 * Een figuur die een hand vasthoudt, recht van voren. `left` is waar het bijgesneden beeld
 * begint in het rooster van de figuur, zodat ze op dezelfde plek staat als zonder pose;
 * `reach` geeft per hoogte (in blokjes) hoever het beeld links en rechts reikt.
 */
type Posed = { picture: Picture; left: number; zT0: number; reach: (z0: number, z1: number) => { lo: number; hi: number } };
export const posed = new Map<string, Posed>();
export const posedKey = (look: AppStudyLook, pose: Pose) => `${pose.hold}:${pose.reach}:${pose.lift}:${lookKey(look)}`;

export function posedFront(look: AppStudyLook, pose: Pose): Posed {
  const key = posedKey(look, pose);
  const known = posed.get(key);
  if (known) return known;
  const v = buildFigure(look, false, pose);
  const im = front(v);
  let left = im.w;
  for (let y = 0; y < im.h; y++)
    for (let x = 0; x < left; x++)
      if (im.d[(y * im.w + x) * 4 + 3]) {
        left = x;
        break;
      }
  const reach = (z0: number, z1: number) => {
    let lo = im.w;
    let hi = -1;
    for (let z = z0; z <= z1; z++) {
      const y = im.h - 1 - z;
      if (y < 0 || y >= im.h) continue;
      for (let x = 0; x < im.w; x++)
        if (im.d[(y * im.w + x) * 4 + 3]) {
          lo = Math.min(lo, x);
          hi = Math.max(hi, x);
        }
    }
    return { lo, hi };
  };
  const result = { picture: crop(im, 0), left, zT0: v.meta.zT0, reach };
  if (posed.size >= MAX_FIGURES) posed.delete(posed.keys().next().value as string);
  posed.set(key, result);
  return result;
}

/** De koppels in deze groep: twee leden die naar elkaar wijzen, elk in hoogstens één. */
export function couplesOf(members: Member[]): [number, number][] {
  const index = new Map(members.map((member, i) => [member.id, i]));
  const pairs: [number, number][] = [];
  const taken = new Set<number>();
  members.forEach((member, i) => {
    const j = member.holdsHandWith ? index.get(member.holdsHandWith) : undefined;
    if (j === undefined || j === i || taken.has(i) || taken.has(j)) return;
    if (members[j].holdsHandWith !== member.id) return;
    pairs.push([i, j]);
    taken.add(i);
    taken.add(j);
  });
  return pairs;
}

/** Hoe de groep staat: vooraan de eerste, en per rij erachter wat hoger en een halve stap opzij. */
function arrange(count: number, wide: boolean): { row: number; col: number; perRow: number }[] {
  const rows = wide ? Math.max(2, Math.ceil(count / WIDE_PER_ROW)) : Math.max(1, Math.ceil(count / MAX_PER_ROW));
  const perRow = Math.ceil(count / rows);
  return Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / perRow);
    const inRow = row === rows - 1 ? count - row * perRow : perRow;
    return { row, col: index - row * perRow, perRow: inRow };
  });
}

/**
 * Het kasteel van Arenberg achter de groep, zoals op elke groepsfoto van het praesidium:
 * rozige baksteen met witte banden en hoekstenen, een steil leien dak vol witte
 * dakkapellen en een halfrond raam, links de trapgevel met de gotische erker en zijn
 * spits, op de nok het klokkentorentje, de poort, en de twee hoektorens met een
 * piramidedak, een uivormige bol en een gouden windvaan.
 */
function castle(im: Picture, cx: number, ground: number, width: number, wallH: number) {
  const brick = (x: number, y: number) => {
    const n = noise(x, y, 3) % 9;
    return n === 0 ? '#A8695A' : n === 1 ? '#C99280' : (y + (Math.floor(y / 2) % 2 ? 0 : 2) + x) % 4 === 0 ? '#B47562' : '#BD7F6B';
  };
  const slate = (x: number, y: number) => (noise(x, y, 4) % 6 === 0 ? '#3E4455' : x % 3 === 0 ? '#4A5163' : '#525A6D');
  const stone = (x: number, y: number) => (noise(x, y, 7) % 7 === 0 ? '#D3CBBB' : '#ECE6D8');
  const greyStone = (x: number, y: number) => (noise(x, y, 8) % 5 === 0 ? '#8F95A0' : '#A3A8B1');
  const glass = '#3A4459';
  const gold = '#E2B43A';
  const px = (x: number, y: number, color: string | ((x: number, y: number) => string)) => fillRect(im, x, y, 1, 1, color);

  /** Een kruisraam: wit kader, donker glas, een witte stijl en dorpel. */
  const crossWindow = (x: number, y: number, w = 5, h = 8) => {
    fillRect(im, x, y, w, h, stone);
    fillRect(im, x + 1, y + 1, w - 2, h - 2, glass);
    fillRect(im, x + Math.floor(w / 2), y + 1, 1, h - 2, stone);
    fillRect(im, x + 1, y + Math.floor(h / 3), w - 2, 1, stone);
  };
  /** Een spitsboograam, zoals op de benedenverdieping rechts. */
  const pointedWindow = (x: number, y: number, h = 9) => {
    fillRect(im, x, y + 1, 5, h - 1, stone);
    fillRect(im, x + 1, y, 3, 1, stone);
    fillRect(im, x + 1, y + 2, 3, h - 3, glass);
    fillRect(im, x + 2, y + 1, 1, 1, glass);
    fillRect(im, x + 2, y + 2, 1, h - 3, stone);
  };

  const x0 = Math.round(cx - width / 2);
  const x1 = x0 + Math.round(width);
  const top = ground - wallH;
  const tw = 22;
  const bx0 = x0 + tw;
  const bx1 = x1 - tw;
  const bw = bx1 - bx0;
  const floor = 12;

  // Het dak van het hoofdgebouw: steil, met een vlakke nok.
  const roofH = 17;
  const ridge = top - roofH;
  for (let k = 0; k < roofH; k++) {
    const inset = Math.floor(k * 0.45);
    fillRect(im, bx0 - 2 + inset, top - 1 - k, bw + 4 - inset * 2, 1, slate);
  }
  fillRect(im, bx0 + 6, ridge, bw - 12, 1, '#3A4050');

  // Het klokkentorentje op de nok, wat links van het midden.
  const clockX = Math.round(bx0 + bw * 0.2 + 34);
  fillRect(im, clockX - 3, ridge - 9, 7, 9, stone);
  fillRect(im, clockX - 1, ridge - 7, 3, 3, '#FFFFFF');
  px(clockX, ridge - 6, glass);
  for (let k = 0; k < 8; k++) fillRect(im, clockX - 3 + Math.floor(k / 2), ridge - 10 - k, 7 - Math.floor(k / 2) * 2, 1, slate);
  fillRect(im, clockX, ridge - 20, 1, 3, '#3A4050');
  px(clockX, ridge - 21, gold);

  // De muur, met witte banden per verdieping en een witte plint.
  fillRect(im, bx0, top, bw, wallH, brick);
  for (let y = ground - floor; y > top; y -= floor) fillRect(im, bx0, y, bw, 1, stone);
  fillRect(im, bx0, ground - 3, bw, 3, stone);
  fillRect(im, bx0, top, bw, 1, stone);

  // De trapgevel met de erker ervoor, links, en de poort rechts van het midden.
  const gw = 26;
  const gx = Math.round(bx0 + bw * 0.2);
  const gateX = Math.round(bx0 + bw * 0.6);
  const busy = (x: number) => (x > gx - 3 && x < gx + gw + 2) || (x > gateX - 4 && x < gateX + 14);

  // Ramen in de muur: kruisramen boven, spitsbogen beneden rechts.
  for (let x = bx0 + 4; x < bx1 - 6; x += 9) {
    if (busy(x)) continue;
    for (let y = ground - floor; y > top + 4; y -= floor) {
      const low = y === ground - floor;
      if (low && x > bx0 + bw * 0.45) pointedWindow(x, y - 9);
      else crossWindow(x, y - 9);
    }
  }

  // Witte dakkapellen met een getrapte top, en in het midden rechts een halfrond raam.
  const halfX = Math.round(bx0 + bw * 0.62);
  for (let x = bx0 + 6; x < bx1 - 8; x += 13) {
    if ((x > gx - 6 && x < gx + gw + 2) || Math.abs(x + 3 - halfX) < 10) continue;
    const y = top - 8;
    fillRect(im, x, y, 7, 8, stone);
    fillRect(im, x + 2, y + 2, 3, 5, glass);
    fillRect(im, x + 1, y - 1, 5, 1, stone);
    fillRect(im, x + 2, y - 2, 3, 1, stone);
    px(x + 3, y - 3, stone);
    px(x + 3, y - 4, '#B8B0A0');
  }
  for (let dy = 0; dy <= 6; dy++) {
    const half = Math.round(Math.sqrt(36 - dy * dy));
    fillRect(im, halfX - half, top - 2 - dy, half * 2 + 1, 1, stone);
    if (dy < 5) {
      const inner = Math.round(Math.sqrt(Math.max(0, 25 - dy * dy)));
      fillRect(im, halfX - inner + 1, top - 2 - dy, Math.max(0, inner * 2 - 1), 1, glass);
    }
  }
  fillRect(im, halfX, top - 6, 1, 5, stone);
  fillRect(im, halfX - 3, top - 4, 1, 3, stone);
  fillRect(im, halfX + 3, top - 4, 1, 3, stone);

  // De trapgevel: baksteen met witte treden, hoger dan de nok.
  const gTop = ridge - 6;
  fillRect(im, gx, gTop + 12, gw, ground - gTop - 12, brick);
  for (let step = 0; step < 6; step++) {
    const inset = step * 2;
    const y = gTop + 12 - step * 2;
    fillRect(im, gx + inset, y - 2, gw - inset * 2, 2, brick);
    fillRect(im, gx + inset - 1, y - 2, 2, 1, stone);
    fillRect(im, gx + gw - inset - 1, y - 2, 2, 1, stone);
  }
  fillRect(im, gx + 12, gTop - 2, 2, 2, stone);
  for (let y = ground - floor; y > gTop + 8; y -= floor) fillRect(im, gx, y, gw, 1, stone);
  crossWindow(gx + 4, gTop + 6, 4, 6);
  crossWindow(gx + gw - 8, gTop + 6, 4, 6);

  // De gotische erker voor de gevel, in grijze steen, met een hoge spits en pinakels.
  const ox = gx + gw / 2;
  const oTop = top + 2;
  const ow = 12;
  const oLeft = Math.round(ox - ow / 2);
  fillRect(im, oLeft, oTop, ow, ground - oTop - 5, greyStone);
  for (let x = oLeft + 2; x < oLeft + ow - 1; x += 3) fillRect(im, x, oTop + 4, 1, ground - oTop - 14, glass);
  for (let y = oTop + 3; y < ground - 8; y += 9) fillRect(im, oLeft, y, ow, 1, '#C7CBD2');
  // De voet versmalt naar onder, zoals een erker.
  for (let k = 0; k < 5; k++) fillRect(im, oLeft + 1 + k, ground - 5 + k, ow - 2 - k * 2, 1, greyStone);
  const spireH = 20;
  for (let k = 0; k < spireH; k++) {
    const half = Math.max(0, Math.round(((spireH - k) / spireH) * (ow / 2 + 1)));
    fillRect(im, Math.round(ox - half), oTop - 1 - k, half * 2, 1, (xx, yy) => (noise(xx, yy, 9) % 4 === 0 ? '#7E8591' : '#8C929D'));
  }
  for (const pin of [oLeft - 1, oLeft + ow]) fillRect(im, pin, oTop - 6, 1, 6, greyStone);

  // De poort: een stenen omlijsting met een boog en een houten deur, een balkon erboven.
  fillRect(im, gateX, ground - 15, 11, 15, stone);
  fillRect(im, gateX + 2, ground - 12, 7, 12, '#7A5236');
  fillRect(im, gateX + 3, ground - 13, 5, 1, '#7A5236');
  fillRect(im, gateX + 5, ground - 12, 1, 12, '#6A4630');
  fillRect(im, gateX - 2, ground - floor - 3, 15, 1, '#3A4050');
  crossWindow(gateX + 3, ground - floor * 2 + 3, 5, 8);

  // De hoektorens: hoger, met witte hoekstenen, een piramidedak, een bol en een windvaan.
  for (const tx of [x0, x1 - tw]) {
    const tTop = top - 14;
    fillRect(im, tx, tTop, tw, ground - tTop, brick);
    for (let y = tTop; y < ground; y += 3) {
      const wide = Math.floor((y - tTop) / 3) % 2 === 0;
      fillRect(im, tx, y, wide ? 3 : 2, 2, stone);
      fillRect(im, tx + tw - (wide ? 3 : 2), y, wide ? 3 : 2, 2, stone);
    }
    for (let y = ground - floor; y > tTop; y -= floor) fillRect(im, tx + 2, y, tw - 4, 1, stone);
    fillRect(im, tx, ground - 3, tw, 3, stone);
    for (let y = ground - floor; y > tTop + 6; y -= floor) {
      crossWindow(tx + 5, y - 9, 5, 8);
      crossWindow(tx + tw - 10, y - 9, 5, 8);
    }
    // Het piramidedak, met een dakkapel onderaan.
    const ph = 19;
    for (let k = 0; k < ph; k++) {
      const half = Math.max(1, Math.round((tw / 2 + 2) * (1 - k / ph)));
      fillRect(im, Math.round(tx + tw / 2 - half), tTop - 1 - k, half * 2, 1, slate);
    }
    fillRect(im, tx + tw / 2 - 3, tTop - 7, 6, 7, stone);
    fillRect(im, tx + tw / 2 - 1, tTop - 5, 2, 4, glass);
    px(tx + tw / 2 - 1, tTop - 8, stone);
    px(tx + tw / 2, tTop - 8, stone);
    // De bol, een smalle hals, de pijl en de gouden vaan.
    const by = tTop - ph - 5;
    for (let dy = -5; dy <= 4; dy++) {
      const r = dy < 0 ? Math.round(Math.sqrt(25 - dy * dy) * (1 + dy / 12)) : Math.round(Math.sqrt(Math.max(0, 20 - dy * dy)));
      if (r > 0) fillRect(im, Math.round(tx + tw / 2 - r), by + dy, r * 2, 1, slate);
    }
    fillRect(im, Math.round(tx + tw / 2 - 2), by - 3, 2, 2, '#6B7386');
    fillRect(im, Math.round(tx + tw / 2) - 1, by - 9, 2, 4, '#3A4050');
    fillRect(im, Math.round(tx + tw / 2) - 1, by - 12, 2, 3, gold);
    px(Math.round(tx + tw / 2) + 1, by - 11, gold);
  }
}

type GroupLayout = {
  wide: boolean;
  rowUp: number;
  spots: { row: number; col: number; perRow: number }[];
  couples: [number, number][];
  w: number;
  h: number;
  heads: number;
  ground: number;
  grass: number;
  centerOf: number[];
};

export function layoutGroup(members: Member[], pictures: Picture[]): GroupLayout {
  const wide = members.length >= WIDE_FROM;
  const rowUp = wide ? WIDE_ROW_UP : ROW_UP;
  // Zoals een fotograaf: de kleinsten vooraan, de grootsten achteraan.
  // Wie in welke rij staat, volgt de lengte; binnen een rij blijft de volgorde van de groep.
  const placed = arrange(members.length, wide);
  // Een koppel staat vooraan, naast elkaar (een easter egg uit de admin): achteraan zou de
  // rij ervoor hun handen verbergen. Daarna, zoals altijd, de kleinsten.
  const couples = couplesOf(members);
  const pairOf = new Map<number, number>();
  for (const [a, b] of couples) {
    pairOf.set(a, Math.min(a, b));
    pairOf.set(b, Math.min(a, b));
  }
  const byHeight = members
    .map((_, i) => i)
    .sort((a, b) => {
      const pa = pairOf.get(a);
      const pb = pairOf.get(b);
      if ((pa === undefined) !== (pb === undefined)) return pa === undefined ? 1 : -1;
      if (pa !== undefined && pb !== undefined) return pa - pb || a - b;
      return pictures[a].h - pictures[b].h || a - b;
    });
  const rowOf: number[] = [];
  byHeight.forEach((member, k) => (rowOf[member] = placed[k].row));
  // Binnen een rij de volgorde van de groep, met wie samen staat naast elkaar.
  const sortKey = (i: number) => pairOf.get(i) ?? i;
  const spots: typeof placed = [];
  const inRow = new Map<number, number>();
  members
    .map((_, i) => i)
    .sort((a, b) => sortKey(a) - sortKey(b) || a - b)
    .forEach((i) => {
      const row = rowOf[i];
      const col = inRow.get(row) ?? 0;
      inRow.set(row, col + 1);
      spots[i] = { row, col, perRow: placed.filter((spot) => spot.row === row).length };
    });
  const rows = spots.reduce((max, spot) => Math.max(max, spot.row + 1), 1);
  const widest = spots.reduce((max, spot) => Math.max(max, spot.perRow), 1);
  const tallest = pictures.reduce((max, picture) => Math.max(max, picture.h), 60);
  const margin = 12;
  const w = Math.max(230, (widest - 1) * STEP + 40 + margin * 2 + STEP / 2);
  // Van boven: de spitsen van het kasteel, de hoofden van de achterste rij, en de voeten vooraan.
  const heads = margin + 52;
  const ground = heads + (rows - 1) * rowUp + tallest;
  const h = ground + 10;
  const grass = Math.round(ground - tallest * 0.45);
  const centerOf = spots.map((spot) => {
    const rowWidth = (spot.perRow - 1) * STEP;
    return w / 2 - rowWidth / 2 + spot.col * STEP + (spot.row % 2 ? STEP / 2 : 0);
  });
  return { wide, rowUp, spots, couples, w, h, heads, ground, grass, centerOf };
}

export function couplePlan(members: Member[], pictures: Picture[], layout: GroupLayout) {
  const { spots, couples, centerOf } = layout;
  const plans: { L: number; R: number; plainL: Posed; plainR: Posed; originL: number; originR: number; poseL: Pose; poseR: Pose }[] = [];
  for (const [a, b] of couples) {
    if (spots[a].row !== spots[b].row) continue;
    const [L, R] = centerOf[a] < centerOf[b] ? [a, b] : [b, a];
    centerOf[L] -= SPREAD;
    centerOf[R] += SPREAD;
    const plainL = posedFront(members[L].look, {});
    const plainR = posedFront(members[R].look, {});
    const lift = Math.abs(plainL.zT0 - plainR.zT0);
    const liftL = plainL.zT0 < plainR.zT0 ? lift : 0;
    const liftR = plainR.zT0 < plainL.zT0 ? lift : 0;
    // Waar het rooster van elk begint: daar staat het beeld zonder pose.
    const originL = centerOf[L] - pictures[L].w / 2 - plainL.left;
    const originR = centerOf[R] - pictures[R].w / 2 - plainR.left;
    // De hand komt `reach + 1` blokjes verder dan de arm zonder pose: reken uit hoever ze
    // moeten reiken, en teken elk maar één keer (Hermes heeft geen JIT).
    const zl = plainL.zT0 - 5;
    const zr = plainR.zT0 - 5;
    const gap = originR + plainR.reach(zr, zr + 2).lo - (originL + plainL.reach(zl, zl + 2).hi);
    const extraL = Math.ceil(liftL / 3);
    const extraR = Math.ceil(liftR / 3);
    const reach = Math.min(11, Math.max(3, Math.ceil((gap - 2 - extraL - extraR) / 2)));
    const poseL: Pose = { hold: 1, reach: reach + extraL, lift: liftL };
    const poseR: Pose = { hold: 0, reach: reach + extraR, lift: liftR };
    plans.push({ L, R, plainL, plainR, originL, originR, poseL, poseR });
  }
  return plans;
}

/**
 * De groepsfoto: iedereen met een figuur, recht van voren, in rijen op het gras voor het
 * kasteel van Arenberg. Wie achteraan staat, staat hoger en een halve stap opzij, zodat
 * elk hoofd te zien is.
 */
export function drawGroupPhoto(members: Member[]): Omit<GroupPhoto, 'uri'> & { picture: Picture } {
  const pictures = members.map((member) => frontOf(member.look));
  const layout = layoutGroup(members, pictures);
  const { wide, rowUp, spots, w, h, heads, ground, grass, centerOf } = layout;
  const im = blank(w, h, '#DDE8F1');
  // Bomen achter het kasteel, het kasteel, en het gras.
  for (let x = 0; x < w; x++) {
    const crown = Math.round(Math.sin(x / 7) * 3 + Math.sin(x / 3.3) * 2);
    const from = heads + 4 + crown;
    fillRect(im, x, from, 1, grass - from, (xx, yy) => (noise(xx, yy, 5) % 4 === 0 ? '#4E8A3E' : '#5C9A48'));
  }
  castle(im, w / 2, grass, w - 36, grass - (heads - 4));
  fillRect(im, 0, grass, w, h - grass, (x, y) => (noise(x, y, 6) % 7 === 0 ? '#6FA44E' : '#7DB35A'));

  // Een koppel: wat verder uit elkaar, en de binnenste arm schuin naar de ander tot de
  // handen elkaar raken. Wie kleiner is, heft de hand tot die van de ander.
  const holding = new Map<number, Posed>();
  const hands: GroupPhoto['hands'] = [];
  for (const { L, R, plainL, plainR, originL, originR, poseL, poseR } of couplePlan(members, pictures, layout)) {
    const withL = posedFront(members[L].look, poseL);
    const withR = posedFront(members[R].look, poseR);
    holding.set(L, { ...withL, left: originL + withL.left });
    holding.set(R, { ...withR, left: originR + withR.left });
    const feet = ground - spots[L].row * rowUp;
    const zHand = Math.max(plainL.zT0, plainR.zT0) - 5;
    hands.push({
      x: (originL + withL.reach(zHand, zHand + 2).hi + originR + withR.reach(zHand, zHand + 2).lo + 1) / 2,
      y: feet - zHand - 2,
    });
  }

  const people: GroupPhoto['people'] = [];
  // Achteraan eerst, zodat wie vooraan staat ervoor komt.
  const order = spots.map((spot, index) => ({ spot, index })).sort((a, b) => b.spot.row - a.spot.row || a.spot.col - b.spot.col);
  for (const { spot, index } of order) {
    const held = holding.get(index);
    const picture = held?.picture ?? pictures[index];
    const feet = ground - spot.row * rowUp;
    const x = held ? Math.round(held.left) : Math.round(centerOf[index] - picture.w / 2);
    const y = feet - picture.h;
    paste(im, picture, x, y);
    // Waar je tikt, blijft het lijf: een arm opzij maakt het vak niet breder.
    people.push({ id: members[index].id, x: Math.round(centerOf[index] - pictures[index].w / 2), y, w: pictures[index].w, h: picture.h });
  }
  return { picture: im, w, h, wide, people, hands };
}

/** De groepsfoto als beeld, `scale` keer vergroot. */
export function composeGroupPhoto(members: Member[], scale: number): GroupPhoto {
  const { picture, ...photo } = drawGroupPhoto(members);
  return { ...photo, uri: pngUri(picture, scale) };
}
