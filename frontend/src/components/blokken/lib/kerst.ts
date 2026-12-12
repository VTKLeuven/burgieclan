import { todayInLeuven } from './lang';
import { sleighSize, type Heading, type Plan } from './sprites';

/**
 * Christmas Day in the pixel city: on 25 December, in Brussels, every city lies in the snow, also
 * without the Winter theme, and Santa flies over your city in his sleigh (`Kerstman.tsx`). Only a
 * picture: the theme someone bought stays what vtk.be says, and the shop shows each theme as it is.
 * Ported from `src/blokken/kerst.ts` in vtk-app; the comments of the flight stay in Dutch, as there.
 */
export function isChristmas(): boolean {
    return todayInLeuven().endsWith('-12-25');
}

/** The theme of your city today: on Christmas Day, winter. */
export function themeToday(theme: string | null | undefined): string {
    return isChristmas() ? 'winter' : (theme ?? 'gewoon');
}

/**
 * Zijn vlucht: een ronde met rechte stukken langs `x` en `y`, want de slee kan maar vier kanten
 * op kijken, over de huizen binnen de ring. Telkens `x`, `y` en de hoogte, om de `STEP` blokjes.
 * `facing` is per stuk een plaats in `SLEIGH_HEADINGS`.
 */
export type Flight = { points: number[]; count: number; length: number; facing: number[]; speed: number };

/** Waar de slee naartoe kan kijken: telkens een kwart verder gedraaid, zoals `HEADINGS` in BlokEiland. */
export const SLEIGH_HEADINGS: Heading[] = ['x+', 'y+', 'x-', 'y-'];

const STEP = 2;
/** Hoe ver van het midden hij vliegt, als deel van de stad. */
const REACH = 0.7;
/** Hoe hoog (boven de gewone gebouwen), en hoeveel hij in één ronde twee keer duikt en weer stijgt. */
const HEIGHT = 110;
const SWOOP = 14;
/** Een ronde duurt zo lang, maar hij gaat nooit trager dan een snelle auto. */
const LAP = 17;
/** Hoeveel hij op en neer deint. */
export const BOB = 2.5;
/** De slee is groter dan het verkeer, want hij vliegt dichter bij je. */
const NEAR = 1.6;
/** Op een volle stad op een telefoon wordt hij niet kleiner dan dit, anders herken je hem niet meer. */
const SMALLEST = 1;

/** Hoe groot de slee getekend wordt: zoveel punten per pixel van zijn tekening. */
export function sleighPixel(scale: number, grow: number): number {
  return Math.max(scale * grow * NEAR, SMALLEST);
}

/** Eén keer per stadsplan, zodat de animatie bij elke render dezelfde vlucht krijgt. */
const flights = new WeakMap<Plan, Flight>();

export function flightOf(plan: Plan): Flight {
  const known = flights.get(plan);
  if (known) return known;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const lane of plan.drives) {
    for (let at = 0; at < lane.points.length; at += 3) {
      minX = Math.min(minX, lane.points[at]);
      maxX = Math.max(maxX, lane.points[at]);
      minY = Math.min(minY, lane.points[at + 1]);
      maxY = Math.max(maxY, lane.points[at + 1]);
    }
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = ((maxX - minX) / 2) * REACH;
  const ry = ((maxY - minY) / 2) * REACH;

  // Een vierkant met ronde hoeken (een superellips), eerst fijn, dan op gelijke afstanden.
  const SAMPLES = 720;
  const raw: number[] = [];
  for (let at = 0; at < SAMPLES; at += 1) {
    const angle = (at / SAMPLES) * 2 * Math.PI;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    raw.push(cx + rx * Math.sign(cos) * Math.sqrt(Math.abs(cos)), cy + ry * Math.sign(sin) * Math.sqrt(Math.abs(sin)));
  }
  const along = [0];
  for (let at = 1; at <= SAMPLES; at += 1) {
    const a = ((at - 1) % SAMPLES) * 2;
    const b = (at % SAMPLES) * 2;
    along.push(along[at - 1] + Math.hypot(raw[b] - raw[a], raw[b + 1] - raw[a + 1]));
  }
  const length = along[SAMPLES];
  const count = Math.max(24, Math.round(length / STEP));
  const points: number[] = [];
  let segment = 0;
  for (let at = 0; at < count; at += 1) {
    const target = (at / count) * length;
    while (along[segment + 1] < target) segment += 1;
    const a = segment * 2;
    const b = ((segment + 1) % SAMPLES) * 2;
    const rest = (target - along[segment]) / Math.max(1e-6, along[segment + 1] - along[segment]);
    const height = HEIGHT + SWOOP * Math.sin((at / count) * 4 * Math.PI);
    points.push(raw[a] + (raw[b] - raw[a]) * rest, raw[a + 1] + (raw[b + 1] - raw[a + 1]) * rest, height);
  }

  // Waar hij naartoe kijkt, met dezelfde regel als het verkeer (`measure` in BlokEiland): over een
  // langer stuk gekeken, en pas draaien als het duidelijk is.
  const directions = SLEIGH_HEADINGS.length;
  const facing: number[] = [];
  const point = (index: number) => ((index + count) % count) * 3;
  for (let part = 0; part < count; part += 1) {
    const angle = Math.atan2(points[point(part + 2) + 1] - points[point(part - 1) + 1], points[point(part + 2)] - points[point(part - 1)]);
    const turn = (angle / (2 * Math.PI)) * directions;
    const before = facing[part - 1];
    const off = before === undefined ? 1 : Math.abs(((turn - before + directions * 1.5) % directions) - directions / 2);
    facing.push(off < 0.62 ? before : (Math.round(turn) + directions) % directions);
  }
  const flight = { points, count, length, facing, speed: Math.max(26, length / LAP) };
  flights.set(plan, flight);
  return flight;
}

/**
 * Hoeveel lucht de stad boven haar bodem nodig heeft, zodat de slee nooit boven de rand uitvliegt.
 * `grow` is hoeveel keer groter dan de stad hij getekend wordt: `sleighPixel / scale`.
 */
export function skyFor(flight: Flight, plan: Plan, grow: number): number {
  const sleigh = sleighSize();
  let need = 0;
  for (let at = 0; at < flight.count; at += 1) {
    const x = flight.points[at * 3];
    const y = flight.points[at * 3 + 1];
    const z = flight.points[at * 3 + 2] + BOB + 2;
    need = Math.max(need, z - plan.top - 1 - (x + y) / 2 - grow * (sleigh.depth / 4 - sleigh.h));
  }
  return Math.ceil(need);
}

/** Waar hij is na `run` blokjes langs zijn vlucht: `x`, `y`, de hoogte, en het stuk van de baan. */
export function flyAt(flight: Flight, run: number) {
  const { points, count, length } = flight;
  const along = ((((run % length) + length) % length) / length) * count;
  const from = Math.floor(along) % count;
  const next = (from + 1) % count;
  const rest = along - Math.floor(along);
  return {
    x: points[from * 3] + (points[next * 3] - points[from * 3]) * rest,
    y: points[from * 3 + 1] + (points[next * 3 + 1] - points[from * 3 + 1]) * rest,
    z: points[from * 3 + 2] + (points[next * 3 + 2] - points[from * 3 + 2]) * rest,
    part: from,
  };
}

/** Elke keer hetzelfde getal tussen 0 en 1, zoals `chance` in BlokEiland. */
export function chance(seed: number): number {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
}
