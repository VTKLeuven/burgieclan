import type { AppStudyLook } from '../vtkContract';
import type { StreetSprite } from '../sprites';
import { pngUri } from './png';
import { buildFigure, Grid, HAIR, iso, SKINS, type Picture } from './voxel';

/**
 * Jij op straat (december 2026): een figuurtje zo groot als de wandelaars van `mens()` in
 * `scripts/blokken/straat.py` (twee bij twee blokjes, elf hoog), in de kleuren van je figuur.
 * Die kleuren komen uit de grote figuur (`buildFigure`): wat je van voren het meest ziet van
 * je schoenen, je broek, je bovenstuk, je haar en wat je op je hoofd hebt.
 *
 * Vier richtingen en twee passen, als `StreetSprite`: zo loopt het in `BlokEiland` mee met
 * de andere wandelaars (`steps`). Getekend wordt het in de wachtrij van `render.ts`
 * (`useMiniWalker`), want de grote figuur bouwen kost op een telefoon wat tijd.
 */

/** De kleuren van het figuurtje, van onder naar boven. */
export type MiniColors = {
  shoes: string;
  shins: string;
  thighs: string;
  top: string;
  skin: string;
  hair: string | null;
  /** Lang haar valt tot op de rug. */
  long: boolean;
  beard: string | null;
  hat: string | null;
  /** Een hoog hoofddeksel krijgt een rij extra. */
  tall: boolean;
};

/** De kleur die het vaakst voorkomt, bij gelijkspel de eerste. */
function most(counts: Map<string, number>): string | null {
  let best: string | null = null;
  let score = 0;
  for (const [color, count] of counts)
    if (count > score) {
      best = color;
      score = count;
    }
  return best;
}

/** Wat je van voren het meest ziet tussen kolommen `x0` en `x1` en hoogtes `z0` en `z1`. */
function seenFront(v: Grid, x0: number, x1: number, z0: number, z1: number): string | null {
  const counts = new Map<string, number>();
  for (let x = x0; x < x1; x++)
    for (let z = z0; z < z1; z++)
      for (let y = v.Y - 1; y >= 0; y--) {
        const color = v.g(x, y, z);
        if (color) {
          counts.set(color, (counts.get(color) ?? 0) + 1);
          break;
        }
      }
  return most(counts);
}

/** Wat je van boven het meest ziet boven op het hoofd, en hoe hoog het hoogste blokje daar zit. */
function seenTop(v: Grid, x0: number, x1: number, y0: number, y1: number): { color: string | null; high: number } {
  const counts = new Map<string, number>();
  let high = -1;
  for (let x = x0; x < x1; x++)
    for (let y = y0; y < y1; y++)
      for (let z = v.Z - 1; z >= 0; z--) {
        const color = v.g(x, y, z);
        if (color) {
          counts.set(color, (counts.get(color) ?? 0) + 1);
          high = Math.max(high, z);
          break;
        }
      }
  return { color: most(counts), high };
}

/** Het midden van de figuur, zoals `buildFigure` het neerzet. */
const CX = 20;
const CY = 15;

export function miniColors(look: AppStudyLook): MiniColors {
  const v = buildFigure(look);
  const { zb, zT0, zT1, hz1 } = v.meta;
  const skin = SKINS[Math.max(0, Math.min(SKINS.length - 1, Math.round(look.skin)))] ?? SKINS[2];
  const hairColor = HAIR[look.hairColor] ?? HAIR.bruin;
  const knee = zb + Math.round((zT0 - zb) / 2);
  const crown = seenTop(v, CX - 4, CX + 4, CY - 3, CY + 3);
  const bald = crown.color === skin;
  // Wat op de rug hangt tussen schouders en kin: haar dat tot daar valt.
  const back = (() => {
    for (let y = 0; y < v.Y; y++) {
      const color = v.g(CX, y, zT1 - 2);
      if (color) return color;
    }
    return null;
  })();
  return {
    shoes: seenFront(v, CX - 8, CX + 8, zb, zb + 2) ?? skin,
    shins: seenFront(v, CX - 8, CX + 8, zb + 3, knee) ?? skin,
    thighs: seenFront(v, CX - 8, CX + 8, knee, zT0) ?? skin,
    top: seenFront(v, CX - 3, CX + 3, zT0 + 2, zT1 - 4) ?? skin,
    skin,
    // Onder een hoed zie je het haar enkel achteraan; kaal is geen haar.
    hair: look.head ? hairColor : bald ? null : (crown.color ?? hairColor),
    long: back === hairColor,
    beard: look.beard ? hairColor : null,
    hat: look.head ? crown.color : null,
    tall: look.head ? crown.high > hz1 + 3 : false,
  };
}

/** Het figuurtje, met het gezicht naar +y; `frame` 0 of 1 is een pas. */
function model(colors: MiniColors, frame: number): Grid {
  const v = new Grid(4, 4, 12);
  // De benen, elk één blokje breed: het ene been een stap naar voren, het andere naar achteren.
  for (const x of [1, 2]) {
    const step = (x === 1) === (frame === 0) ? 1 : -1;
    for (const y of [1, 2]) {
      v.p(x, y + step, 0, colors.shoes);
      v.p(x, y + (step > 0 ? 1 : 0), 1, colors.shins);
      v.p(x, y, 2, colors.thighs);
    }
  }
  for (let z = 3; z < 7; z++) for (const x of [1, 2]) for (const y of [1, 2]) v.p(x, y, z, colors.top);
  for (let z = 7; z < 9; z++) for (const x of [1, 2]) for (const y of [1, 2]) v.p(x, y, z, colors.skin);
  if (colors.beard) for (const x of [1, 2]) v.p(x, 2, 7, colors.beard);
  const crown = colors.hat ?? colors.hair;
  if (colors.hair) {
    for (const x of [1, 2]) {
      v.p(x, 1, 8, colors.hair);
      if (colors.long) {
        v.p(x, 1, 7, colors.hair);
        v.p(x, 1, 6, colors.hair);
      }
    }
  }
  if (crown) for (const x of [1, 2]) for (const y of [1, 2]) v.p(x, y, 9, crown);
  if (colors.hat && colors.tall) for (const x of [1, 2]) for (const y of [1, 2]) v.p(x, y, 10, colors.hat);
  return v;
}

/** Een kwartslag om de verticale as, `turns` keer; zoals `turn` in `voxel.ts`, maar voor dit kleine raster. */
function turned(v: Grid, turns: number): Grid {
  let w = v;
  for (let n = 0; n < turns; n++) {
    const r = new Grid(w.Y, w.X, w.Z);
    for (let x = 0; x < w.X; x++) for (let y = 0; y < w.Y; y++) for (let z = 0; z < w.Z; z++) r.p(w.Y - 1 - y, x, z, w.g(x, y, z));
    w = r;
  }
  return w;
}

/**
 * Hoe het er 's avonds uitziet: van dag (0) naar nacht (1), zoals de wandelaars in
 * `sprites.json` (`gewoon-dag` naar `gewoon-nacht`: donkerder en blauwer).
 */
function dim(color: string, dusk: number): string {
  if (dusk <= 0) return color;
  const channel = (at: number, factor: number, lift: number) => {
    const day = parseInt(color.slice(at, at + 2), 16);
    const night = day * factor + lift;
    return Math.round(day + (night - day) * dusk);
  };
  const hex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${hex(channel(1, 0.33, 14))}${hex(channel(3, 0.36, 20))}${hex(channel(5, 0.4, 52))}`;
}

function dimmed(colors: MiniColors, dusk: number): MiniColors {
  const d = (color: string) => dim(color, dusk);
  const o = (color: string | null) => (color ? d(color) : null);
  return { ...colors, shoes: d(colors.shoes), shins: d(colors.shins), thighs: d(colors.thighs), top: d(colors.top), skin: d(colors.skin), hair: o(colors.hair), beard: o(colors.beard), hat: o(colors.hat) };
}

/**
 * Schuin van boven, zonder de rand die `iso` rond een beeld laat: onderaan staat de voorste
 * hoek van het vakje, zoals bij elke `StreetSprite`.
 */
function tight(v: Grid): Picture {
  const im = iso(v);
  const w = v.X + v.Y;
  const h = (v.X + v.Y) / 2 + v.Z;
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) d.set(im.d.subarray(((y + 1) * im.w + 1) * 4, ((y + 1) * im.w + 1 + w) * 4), y * w * 4);
  return { w, h, d };
}

/** Zoals in `BlokEiland.tsx`: telkens een kwartslag verder, te beginnen bij `x+`. */
const ORDER = ['x+', 'y+', 'x-', 'y-'] as const;
/** Hoeveel kwartslagen (zoals `turn`) van +y naar elke richting. */
const TURNS: Record<(typeof ORDER)[number], number> = { 'y+': 0, 'x-': 1, 'y-': 2, 'x+': 3 };

/** Eén beeld: `frame` 0 of 1 is een pas, `dusk` van 0 (dag) tot 1 (nacht). */
export function miniPicture(colors: MiniColors, heading: (typeof ORDER)[number], frame: number, dusk = 0): Picture {
  return tight(turned(model(dimmed(colors, dusk), frame % 2), TURNS[heading]));
}

/**
 * Beide passen in de vier richtingen, in de volgorde van `HEADINGS` van het eiland
 * (`x+`, `y+`, `x-`, `y-`), eerst de ene pas en dan de andere: zo verwacht `Mover` het
 * bij `steps`. Vier keer vergroot, zodat het niet uitvloeit.
 */
export function miniWalker(look: AppStudyLook, dusk = 0, colors: MiniColors = miniColors(look)): StreetSprite[] {
  return [0, 1].flatMap((frame) =>
    ORDER.map((heading) => {
      const picture = miniPicture(colors, heading, frame, dusk);
      return { uri: pngUri(picture, 4), w: picture.w, h: picture.h, x: 4, y: 4 };
    }),
  );
}
