import type { Picture } from './avatar/voxel';

/**
 * De maand van de examens als pixeltekening (29 december 2026): een kalender aan de muur, zoals de andere
 * drie tegels van een groep een tekening zijn. De eerste versie was een klein raster met gekleurde vakjes en
 * dat vond de gebruiker lelijk: elke dag had er een kleur per persoon. Nu is een dag met een examen geel, een
 * drukke dag voller, en een dag waarop je zelf examen hebt navy.
 */
export const CALENDAR = { w: 96, h: 70 } as const;

/** Hoe vol een dag is: 0 niets, 1 een examen, 2 een drukke dag, 3 een examen van jou. */
export type CalendarMark = 0 | 1 | 2 | 3;

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb;
export const CALENDAR_WALL = '#CFE3F3';
const WALL = rgb(CALENDAR_WALL);
const WALL_SHADE = rgb('#B7D0E4');
const PAPER = rgb('#FFFFFF');
const EDGE = rgb('#D9DDE6');
const EDGE2 = rgb('#AEB7C6');
const NAVY = rgb('#0E1A36');
const YELLOW = rgb('#FFD23F');
const PALE = rgb('#FFE9A8');
const QUIET = rgb('#919BAE');
const RING = rgb('#46506A');

/** Cijfers van 3 bij 5 en letters van 5 hoog, rij per rij. */
const FONT: Record<string, string[]> = {
  '0': ['###', '#.#', '#.#', '#.#', '###'],
  '1': ['.#.', '##.', '.#.', '.#.', '###'],
  '2': ['###', '..#', '###', '#..', '###'],
  '3': ['###', '..#', '.##', '..#', '###'],
  '4': ['#.#', '#.#', '###', '..#', '..#'],
  '5': ['###', '#..', '###', '..#', '###'],
  '6': ['###', '#..', '###', '#.#', '###'],
  '7': ['###', '..#', '..#', '.#.', '.#.'],
  '8': ['###', '#.#', '###', '#.#', '###'],
  '9': ['###', '#.#', '###', '..#', '###'],
  A: ['.##.', '#..#', '####', '#..#', '#..#'],
  B: ['###.', '#..#', '###.', '#..#', '###.'],
  C: ['.###', '#...', '#...', '#...', '.###'],
  D: ['###.', '#..#', '#..#', '#..#', '###.'],
  E: ['####', '#...', '###.', '#...', '####'],
  F: ['####', '#...', '###.', '#...', '#...'],
  G: ['.###', '#...', '#.##', '#..#', '.###'],
  H: ['#..#', '#..#', '####', '#..#', '#..#'],
  I: ['#', '#', '#', '#', '#'],
  J: ['..##', '...#', '...#', '#..#', '.##.'],
  K: ['#..#', '#.#.', '##..', '#.#.', '#..#'],
  L: ['#...', '#...', '#...', '#...', '####'],
  M: ['#...#', '##.##', '#.#.#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#'],
  O: ['.##.', '#..#', '#..#', '#..#', '.##.'],
  P: ['###.', '#..#', '###.', '#...', '#...'],
  R: ['###.', '#..#', '###.', '#.#.', '#..#'],
  S: ['.###', '#...', '.##.', '...#', '###.'],
  T: ['###', '.#.', '.#.', '.#.', '.#.'],
  U: ['#..#', '#..#', '#..#', '#..#', '.##.'],
  V: ['#...#', '#...#', '#...#', '.#.#.', '..#..'],
  Y: ['#...#', '.#.#.', '..#..', '..#..', '..#..'],
};

/**
 * `weeks` zijn de weken van maandag tot zondag, met `null` buiten de maand; `marks` heeft per dag van de
 * maand hoe vol hij is (plaats 0 is dag 1). `title` is de maand, in letters die `FONT` kent.
 */
export function calendarPicture(title: string, weeks: readonly (readonly (number | null)[])[], marks: readonly CalendarMark[]): Picture {
  const { w, h } = CALENDAR;
  const d = new Uint8ClampedArray(w * h * 4);
  const box = (x: number, y: number, bw: number, bh: number, [r, g, b]: Rgb) => {
    for (let yy = Math.max(0, y); yy < Math.min(h, y + bh); yy += 1) {
      for (let xx = Math.max(0, x); xx < Math.min(w, x + bw); xx += 1) {
        const at = (yy * w + xx) * 4;
        d[at] = r;
        d[at + 1] = g;
        d[at + 2] = b;
        d[at + 3] = 255;
      }
    }
  };
  const widthOf = (text: string) => Array.from(text).reduce((sum, char) => sum + (FONT[char]?.[0].length ?? 2) + 1, -1);
  const write = (text: string, x: number, y: number, color: Rgb) => {
    let left = x;
    for (const char of text) {
      const glyph = FONT[char];
      glyph?.forEach((row, dy) => Array.from(row).forEach((bit, dx) => bit === '#' && box(left + dx, y + dy, 1, 1, color)));
      left += (glyph?.[0].length ?? 2) + 1;
    }
  };
  box(0, 0, w, h, WALL);

  // Het blad: met een schaduw op de muur en de bladen eronder, die onderaan uitsteken.
  const sheet = { x: 11, y: 5, w: 74, h: 59 };
  box(sheet.x + 2, sheet.y + 3, sheet.w, sheet.h, WALL_SHADE);
  box(sheet.x, sheet.y, sheet.w, sheet.h, EDGE2);
  box(sheet.x, sheet.y, sheet.w, sheet.h - 1, EDGE);
  box(sheet.x, sheet.y, sheet.w, sheet.h - 2, PAPER);
  box(sheet.x, sheet.y, sheet.w, 11, NAVY);
  write(title, sheet.x + Math.round((sheet.w - widthOf(title)) / 2), sheet.y + 4, YELLOW);
  // De ringen bovenaan.
  for (const x of [6, 14, 22, 50, 58, 66]) {
    box(sheet.x + x, sheet.y - 3, 2, 5, RING);
    box(sheet.x + x, sheet.y - 3, 1, 4, EDGE);
  }

  const pitch = weeks.length > 5 ? 7 : 8;
  const top = sheet.y + 13;
  weeks.forEach((week, row) =>
    week.forEach((day, column) => {
      if (!day) return;
      const mark = marks[day - 1] ?? 0;
      const x = sheet.x + 2 + column * 10;
      const y = top + row * pitch;
      if (mark) box(x, y, 9, 7, mark === 3 ? NAVY : mark === 2 ? YELLOW : PALE);
      const text = String(day);
      write(text, x + (day > 9 ? 1 : 3), y + 1, mark === 3 ? YELLOW : mark ? NAVY : QUIET);
    }),
  );
  return { w, h, d };
}
