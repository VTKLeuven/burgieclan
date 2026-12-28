import type { AppStudyWrapped } from '../vtkContract';
import { pngFile, RunZlib } from '../avatar/png';
import { renderFigure } from '../avatar/voxel';
import { lookAt } from '../sprites';
import { birdPicture } from './birds';
import { CityCanvas, planCity } from './city';
import { artOf, forgetRasters } from './decode';
import { FilmWriter, type Rect } from './mp4';
import { color, fillBox, mixColors, sheet, stampLogo, stampPicture, textWidth, write, type Sheet } from './raster';
import { cityMoment, dayLabel, daysLabel, hoursLabel, builtLabel, periodLabel, rhythmText, type Words } from './story';

/**
 * Wat je deelt van Blok Wrapped: een beeld van 1080 bij 1920 en een filmpje van 720 bij 1280,
 * waarin je stad opgebouwd wordt. Het laatste beeld van het filmpje is het beeld.
 *
 * Er staat niets op over anderen, en ook je naam en je vakken niet. Alles staat in eenheden van
 * een vel van 360 bij 640. Boven en onder blijft er plaats: daar legt Instagram zijn knoppen.
 *
 * Alles is een generator die na elk stukje werk zegt hoever ze is (0 tot 1): op een telefoon
 * duurt dit seconden, en ondertussen moet het verhaal doorlopen (`runSteps`).
 */
export const FILM = { w: 720, h: 1280, fps: 15 };
export const POSTER = { w: 1080, h: 1920 };

/** De kleuren van `WRAPPED` in de tokens; dit bestand kent het thema van de app niet. */
export type FilmColors = Record<'day' | 'dusk' | 'night' | 'ink' | 'light' | 'lightSoft' | 'accent' | 'star' | 'hillDay' | 'hillNight', string>;
type Steps<T> = Generator<number, T, void>;

/** Waar je stad staat; de kaart in de app legt haar op dezelfde plaats. */
export const CITY = { x: 6, y: 196, w: 348, h: 250 };
/** De heuvel: waar zijn top ligt, en hoeveel lager hij aan de rand is. */
export const HILL = { top: 556, side: 34 };
const FEET = 592;
const TITLE = 88;
const HOURS = { y: 150, size: 60 };
const LINE = 178;
const TEXTS = [
  { x: 14, y: 62, w: 316, h: 126 },
  { x: 14, y: 450, w: 230, h: 110 },
];
const STATS = { x: 24, y: 482, step: 33 };
/** Elke keer hetzelfde getal tussen 0 en 1. */
const chance = (seed: number) => {
  const value = Math.sin(seed * 78.233 + 1.7) * 43758.5453;
  return value - Math.floor(value);
};

/** De sterren aan de hemel, op het vel van 360 bij 640. */
export const STARS = Array.from({ length: 46 }, (_, index) => ({
  x: chance(index * 3 + 1) * 356,
  y: 20 + chance(index * 7 + 2) * 500,
  size: index % 5 === 0 ? 2 : 1.34,
}));

/** Zoveel stappen van dag naar nacht: elk hertekent de hele stad. */
const DUSK_STEPS = 5;
/** Hoelang de lege stad er staat, en hoelang het einde. */
const START_MS = 700;
const DUSK_MS = 1000;
const END_MS = 4000;

type Moment = { dusk: number; hours: string; line: string; stats: number };
export type Stat = { value: string; label: string };

/** Wat er onderaan op het beeld staat; wat er niet was, staat er niet. */
export function statsOf(wrapped: AppStudyWrapped, words: Words): Stat[] {
  const { t, span } = words;
  return [
    ...(wrapped.longestSeconds >= 60 ? [{ value: span(wrapped.longestSeconds), label: t('langste stuk', 'longest stretch') }] : []),
    ...(wrapped.built > 0 ? [{ value: String(wrapped.built), label: builtLabel(words, wrapped.built) }] : []),
    ...(wrapped.rhythm === 'dag' ? [] : [{ value: rhythmText(words, wrapped).title, label: '' }]),
  ];
}

/** De tekst onder je uren op het einde. */
const closingLine = (wrapped: AppStudyWrapped, words: Words) =>
  words.t(`geblokt ${daysLabel(words, wrapped.days)}`, `of studying ${daysLabel(words, wrapped.days)}`);

class Scene {
  readonly on: Sheet;
  readonly city: CityCanvas;
  private readonly unit: number;
  private readonly corner: { x: number; y: number };
  private readonly wrapped: AppStudyWrapped;
  private readonly words: Words;
  private readonly colors: FilmColors;
  private readonly stats: Stat[];
  readonly plan: ReturnType<typeof planCity>;

  constructor(wrapped: AppStudyWrapped, words: Words, colors: FilmColors, w: number, h: number) {
    this.wrapped = wrapped;
    this.words = words;
    this.colors = colors;
    this.unit = w / 360;
    this.on = sheet(w, h, color(colors.day));
    this.plan = planCity(wrapped);
    const u = this.unit;
    this.city = new CityCanvas(this.plan, wrapped.theme, CITY.w * u, CITY.h * u);
    this.corner = {
      x: Math.round(CITY.x * u + (CITY.w * u - this.city.w) / 2),
      y: Math.round(CITY.y * u + (CITY.h * u - this.city.h) / 2),
    };
    this.stats = statsOf(wrapped, words);
  }

  private sky(dusk: number): number {
    const { day, dusk: evening, night } = this.colors;
    return dusk < 0.5 ? mixColors(color(day), color(evening), dusk * 2) : mixColors(color(evening), color(night), dusk * 2 - 1);
  }
  private ink(dusk: number): number {
    return color(dusk >= 0.5 ? this.colors.light : this.colors.ink);
  }

  /** Het hele vel, met de stad zoals ze op `at` staat. */
  *paint(moment: Moment, at: number): Generator<void> {
    const { on, unit: u, colors, words } = this;
    const { dusk } = moment;
    const sky = this.sky(dusk);
    yield* this.city.repaint(dusk, at);
    on.px.fill(sky);
    yield* this.city.layAll(on, this.corner.x, this.corner.y, sky);
    if (dusk >= 1) this.stars(color(colors.star), sky);
    this.hill(mixColors(color(colors.hillDay), color(colors.hillNight), dusk));
    write(on, 'semibold', words.t('Mijn blok', 'My exam period'), 24 * u, TITLE * u, 20 * u, this.ink(dusk));
    write(on, 'semibold', periodLabel(words, this.wrapped), 24 * u, (FEET + 24) * u, 11 * u, color(dusk >= 0.5 ? colors.lightSoft : colors.ink));
    this.people(dusk);
    yield;
    this.header(moment);
    this.footer(moment);
  }

  /** De uren en de regel eronder; geeft terug wat er veranderde. */
  header({ dusk, hours, line }: Moment): Rect[] {
    const { on, unit: u } = this;
    const top = Math.round((HOURS.y - HOURS.size * 0.8) * u);
    const box = { x: 0, y: top, w: on.w, h: Math.round((LINE + 8) * u) - top };
    fillBox(on, box.x, box.y, box.w, box.h, this.sky(dusk));
    let size = HOURS.size;
    while (textWidth('bold', hours, size) > 312) size -= 2;
    write(on, 'bold', hours, 22 * u, HOURS.y * u, size * u, dusk >= 0.5 ? color(this.colors.accent) : this.ink(dusk));
    write(on, 'semibold', line, 24 * u, LINE * u, 17 * u, this.ink(dusk));
    return [box];
  }

  /** De eerste `stats` regels onderaan. */
  footer({ dusk, stats }: Moment): Rect[] {
    const { on, unit: u } = this;
    return this.stats.slice(0, stats).flatMap(({ value, label }, index) => {
      const y = (STATS.y + index * STATS.step) * u;
      const big = write(on, 'bold', value, STATS.x * u, y, 25 * u, this.ink(dusk));
      const small = label ? [write(on, 'semibold', label, STATS.x * u + textWidth('bold', value, 25 * u) + 7 * u, y, 14 * u, color(dusk >= 0.5 ? this.colors.lightSoft : this.colors.ink))] : [];
      return [big, ...small];
    });
  }
  get statCount() {
    return this.stats.length;
  }

  /** Een stuk van de stad dat veranderde. */
  patch(rect: Rect, dusk: number): Rect {
    this.city.lay(this.on, this.corner.x, this.corner.y, this.sky(dusk), rect);
    return { ...rect, x: rect.x + this.corner.x, y: rect.y + this.corner.y };
  }

  private hill(paint: number) {
    const { on, unit: u } = this;
    for (let x = 0; x < on.w; x += 1) {
      const side = (x / on.w) * 2 - 1;
      const y = (HILL.top + HILL.side * side * side) * u;
      fillBox(on, x, y, 1, on.h - y, paint);
    }
  }

  /** Vierkante sterren, enkel waar de lucht (`only`) nog leeg is: niet over de stad en niet bij de tekst. */
  private stars(paint: number, only: number) {
    const { on, unit: u } = this;
    for (const star of STARS) {
      const x = Math.round(star.x * u);
      const y = Math.round(star.y * u);
      const size = Math.round(star.size * u);
      if (TEXTS.some((box) => x > box.x * u && x < (box.x + box.w) * u && y > box.y * u && y < (box.y + box.h) * u)) continue;
      if ((on.px[y * on.w + x] !== only || on.px[(y + size) * on.w + x + size] !== only)) continue;
      fillBox(on, x, y, size, size, paint);
    }
  }

  /** Je figuur op de heuvel, met de uil of de haan ernaast, en het logo. */
  private people(dusk: number) {
    const { on, unit: u, wrapped, colors } = this;
    const { look, rhythm } = wrapped;
    const right = 336;
    let x = right * u;
    if (look) {
      const picture = renderFigure(look, 'figuur');
      const scale = Math.round(1.5 * u);
      x -= picture.w * scale;
      stampPicture(on, picture, x, FEET * u - picture.h * scale, scale);
      x -= 4 * u;
    }
    const bird = birdPicture(rhythm);
    if (bird) {
      const scale = Math.round((look ? 2 : 4) * u);
      stampPicture(on, bird, x - bird.w * scale, FEET * u - bird.h * scale, scale);
    }
    stampLogo(on, 24 * u, (FEET + 6) * u, 34 * u, color(dusk >= 0.5 ? colors.accent : colors.ink));
  }
}

/** `poster`: het beeld om te delen. `night`: enkel je stad bij nacht (het vak `CITY`), zonder lucht, voor de kaart van je stad. */
export type Posters = { poster: Uint8Array; night: Uint8Array };

export function* posterSteps(wrapped: AppStudyWrapped, words: Words, colors: FilmColors): Steps<Posters> {
  const scene = new Scene(wrapped, words, colors, POSTER.w, POSTER.h);
  yield 0.1;
  yield* decodeAll(scene.plan, wrapped.theme, 1, 0.1, 0.4);
  yield* during(0.5, scene.paint({ dusk: 1, hours: hoursLabel(words, wrapped.seconds), line: closingLine(wrapped, words), stats: scene.statCount }, Infinity));

  const u = POSTER.w / 360;
  const night = yield* pngSteps(scene.on, { x: CITY.x * u, y: CITY.y * u, w: CITY.w * u, h: CITY.h * u }, color(colors.night), 0.6, 0.8);
  const poster = yield* pngSteps(scene.on, { x: 0, y: 0, w: scene.on.w, h: scene.on.h }, null, 0.8, 1);
  return { poster, night };
}

/** Een stuk van een vel als PNG; wat precies `clear` is, wordt doorzichtig. */
function* pngSteps(on: Sheet, area: Rect, clear: number | null, start: number, end: number): Steps<Uint8Array> {
  const { w, h } = area;
  const depth = clear === null ? 3 : 4;
  const stride = w * depth + 1;
  const zlib = new RunZlib(w * h);
  const { px } = on;
  const ROWS = 48;
  for (let from = 0; from < h; from += ROWS) {
    const rows = Math.min(ROWS, h - from);
    const raw = new Uint8Array(stride * rows);
    for (let row = 0; row < rows; row += 1) {
      const y = from + row;
      const first = (area.y + y) * on.w + area.x;
      // Gelijk aan de rij erboven: filter Up, en dan is het verschil overal nul.
      let same = y > 0;
      for (let x = 0; same && x < w; x += 1) same = px[first + x] === px[first + x - on.w];
      raw[row * stride] = same ? 2 : 1;
      if (same) continue;
      let before = 0;
      let solid = 0;
      let to = row * stride + 1;
      for (let x = 0; x < w; x += 1) {
        const value = px[first + x];
        if (value !== before || x === 0) {
          raw[to] = (value >> 16) - (before >> 16);
          raw[to + 1] = (value >> 8) - (before >> 8);
          raw[to + 2] = value - before;
          before = value;
          if (clear !== null) {
            const alpha = value === clear ? 0 : 255;
            raw[to + 3] = alpha - solid;
            solid = alpha;
          }
        }
        to += depth;
      }
    }
    zlib.add(raw);
    yield start + ((end - start) * (from + rows)) / h;
  }
  return pngFile(w, h, clear === null ? 2 : 6, zlib.finish());
}

/** Het filmpje, als mp4. */
export function* filmSteps(wrapped: AppStudyWrapped, words: Words, colors: FilmColors): Steps<Uint8Array> {
  const { w, h, fps } = FILM;
  const scene = new Scene(wrapped, words, colors, w, h);
  const { timeline } = scene.plan;
  const frame = 1000 / fps;
  const film = new FilmWriter(w, h, fps);
  const all: Rect[] = [{ x: 0, y: 0, w, h }];
  const total = START_MS + timeline.ms + DUSK_MS + END_MS;
  const progress = (at: number) => 0.2 + (0.8 * at) / total;
  yield 0;
  yield* decodeAll(scene.plan, wrapped.theme, 0, 0, 0.2);

  const momentAt = (at: number): Moment => {
    const { share, date } = cityMoment(wrapped, timeline, at);
    const seconds = wrapped.seconds * share;
    // Tijdens het tellen altijd in dezelfde vorm als het einde.
    const hours = wrapped.seconds >= 36000 ? `${Math.floor(seconds / 3600)} ${words.t('uur', 'hours')}` : words.span(seconds);
    return { dusk: 0, hours: at < 0 ? words.span(0).replace(/^0 min$/, hoursZero(wrapped, words)) : hours, line: dayLabel(words, date), stats: 0 };
  };

  let moment = momentAt(-1);
  yield* during(0.2, scene.paint(moment, -1));
  yield* during(0.2, film.addSteps(scene.on.px, all));
  for (let at = frame; at < START_MS; at += frame) film.add(scene.on.px, []);
  yield progress(START_MS);

  for (let at = 0; at < timeline.ms; at += frame) {
    const dirty = scene.city.advance(at).map((rect) => scene.patch(rect, 0));
    const next = momentAt(at);
    if (next.hours !== moment.hours || next.line !== moment.line) dirty.push(...scene.header(next));
    moment = next;
    film.add(scene.on.px, dirty);
    yield progress(START_MS + at);
  }

  const last = { hours: hoursLabel(words, wrapped.seconds), line: closingLine(wrapped, words), stats: 0 };
  const steps = Math.round(DUSK_MS / frame);
  let shown = 0;
  for (let step = 1; step <= steps; step += 1) {
    const stage = Math.ceil((step / steps) * DUSK_STEPS);
    if (stage !== shown) {
      shown = stage;
      const dusk = stage / DUSK_STEPS;
      const now = progress(START_MS + timeline.ms + step * frame);
      yield* during(now, scene.paint({ ...last, dusk }, Infinity));
      yield* during(now, film.addSteps(scene.on.px, all));
    } else film.add(scene.on.px, []);
    yield progress(START_MS + timeline.ms + step * frame);
  }

  // De cijfers komen een voor een; daarna staat alles stil, precies zoals het beeld.
  const every = Math.round(350 / frame);
  for (let step = 0; step * frame < END_MS; step += 1) {
    const stats = Math.min(scene.statCount, Math.floor(step / every));
    const dirty = stats > last.stats ? scene.footer({ ...last, dusk: 1, stats }) : [];
    last.stats = Math.max(stats, last.stats);
    film.add(scene.on.px, dirty);
  }
  yield 0.99;
  forgetRasters();
  return film.finish();
}

const hoursZero = (wrapped: AppStudyWrapped, { t }: Words) => (wrapped.seconds >= 36000 ? `0 ${t('uur', 'hours')}` : '0 min');

/** Werk dat zelf geen voortgang kent: die blijft dan staan waar ze was. */
function* during(share: number, steps: Generator<void>): Steps<void> {
  while (!steps.next().done) yield share;
}

/** Pakt elk beeld uit dat straks nodig is, een voor een, zodat geen enkele stap lang duurt. */
function* decodeAll(plan: ReturnType<typeof planCity>, theme: string, dusk: number, from: number, to: number): Steps<void> {
  const look = lookAt(theme, dusk);
  for (let place = 0; place < plan.places.length; place += 1) {
    const sprite = plan.spriteAt(place, Infinity, look);
    if (sprite) artOf(sprite);
    if (place % 4 === 3) yield from + ((to - from) * place) / plan.places.length;
  }
}

/**
 * Doet het werk in stukjes van `budget` milliseconden, met tussendoor `rest` voor de app.
 * `null` als `signal` het afbrak.
 */
export async function runSteps<T>(steps: Steps<T>, onProgress: (share: number) => void, signal: AbortSignal, { budget = 12, rest = 0 } = {}): Promise<T | null> {
  for (;;) {
    if (signal.aborted) return null;
    const until = Date.now() + budget;
    let share = 0;
    do {
      const { done, value } = steps.next();
      if (done) return value;
      share = value;
    } while (Date.now() < until);
    onProgress(share);
    await new Promise((resolve) => setTimeout(resolve, rest));
  }
}
