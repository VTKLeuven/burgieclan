import { STUDY_BUILDINGS, stopwatchBuilding, type AppStudyBuild, type AppStudyLandmark, type AppStudyWrapped } from '../vtkContract';

/**
 * Het verhaal van Blok Wrapped (28 december 2026), zonder scherm: welke kaarten er zijn, wat
 * erop staat, en wanneer elk gebouw van je stad verschijnt. De app, Burgieclan en het filmpje
 * lezen dit allemaal, zodat ze hetzelfde vertellen.
 *
 * De toon: een feit per kaart, geen oordeel. Wie drie uur blokte, krijgt hetzelfde verhaal als
 * wie er driehonderd zat; een kaart waar niets over te zeggen valt, is er niet.
 */

/** De taal, en hoe de app zelf een duur en een gebouw noemt. */
export type Words = {
  t: (nl: string, en: string) => string;
  span: (seconds: number) => string;
  buildingName: (key: string) => string;
};

export type CardKind = 'uren' | 'stuk' | 'ritme' | 'vak' | 'stad' | 'slot';

/** Hoelang een kaart staat, in milliseconden; die van je stad hangt af van wat je bouwde. */
const CARD_MS = 6000;
/** Na het bouwen: de avond valt, en dan blijft je stad nog even staan. */
export const DUSK_MS = 1400;
const HOLD_MS = 2200;

export function cardsOf(wrapped: AppStudyWrapped): { kind: CardKind; ms: number }[] {
  const timeline = cityTimeline(wrapped.builds, wrapped.landmarks);
  return [
    { kind: 'uren', ms: CARD_MS },
    ...(wrapped.longestSeconds >= 60 ? [{ kind: 'stuk' as const, ms: CARD_MS }] : []),
    { kind: 'ritme', ms: CARD_MS },
    ...(wrapped.subjects.length > 0 ? [{ kind: 'vak' as const, ms: CARD_MS }] : []),
    ...(timeline.ms > 0 ? [{ kind: 'stad' as const, ms: timeline.ms + DUSK_MS + HOLD_MS }] : []),
    { kind: 'slot', ms: CARD_MS },
  ];
}

/** Zijn dit de cijfers van deze Wrapped? Wat er nog bewaard stond, kan van je vorige blok zijn. */
export const isOf = (wrapped: Pick<AppStudyWrapped, 'from' | 'to'>, ready: Pick<AppStudyWrapped, 'from' | 'to'>) => wrapped.from === ready.from && wrapped.to === ready.to;

/** Voor delen: zolang er een bezig is, en nog even daarna, doet een volgende tik niets (`null`). */
export function oneAtATime(rest = 700) {
  let busy = false;
  return async <T>(work: () => Promise<T>): Promise<T | null> => {
    if (busy) return null;
    busy = true;
    try {
      return await work();
    } finally {
      setTimeout(() => (busy = false), rest);
    }
  };
}

// ── Woorden ─────────────────────────────────────────────────────────────────

const MONTHS_NL = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "14 december", uit `yyyy-mm-dd`. */
export function dayLabel({ t }: Pick<Words, 't'>, date: string): string {
  const [, month, day] = date.split('-').map(Number);
  return `${day} ${t(MONTHS_NL[month - 1], MONTHS_EN[month - 1])}`;
}

export const periodLabel = (words: Pick<Words, 't'>, { from, to }: Pick<AppStudyWrapped, 'from' | 'to'>) =>
  words.t(`${dayLabel(words, from)} tot ${dayLabel(words, to)}`, `${dayLabel(words, from)} to ${dayLabel(words, to)}`);

/** Vanaf tien uur enkel hele uren, naar beneden: "143 uur". Daaronder telt elke minuut: "7u 20". */
export function hoursLabel({ t, span }: Pick<Words, 't' | 'span'>, seconds: number): string {
  if (seconds < 10 * 3600) return span(seconds);
  return `${Math.floor(seconds / 3600)} ${t('uur', 'hours')}`;
}

export const daysLabel = ({ t }: Pick<Words, 't'>, days: number) =>
  days === 1 ? t('op 1 dag', 'on 1 day') : t(`op ${days} dagen`, `on ${days} days`);

export const builtLabel = ({ t }: Pick<Words, 't'>, count: number) => (count === 1 ? t('gebouw', 'building') : t('gebouwen', 'buildings'));

export function rhythmText({ t }: Pick<Words, 't'>, wrapped: AppStudyWrapped): { before: string; title: string; line: string } {
  const total = wrapped.hours.reduce((sum, seconds) => sum + seconds, 0) || 1;
  const share = (seconds: number) => `${Math.round((seconds / total) * 100)}%`;
  if (wrapped.rhythm === 'uil') {
    const late = share(wrapped.lateSeconds);
    return { before: t('Jij was een', 'You were a'), title: t('Nachtuil', 'Night owl'), line: t(`${late} van je tijd viel na 22 uur.`, `${late} of your time was after 10 pm.`) };
  }
  if (wrapped.rhythm === 'haan') {
    const early = share(wrapped.earlySeconds);
    return { before: t('Jij was een', 'You were an'), title: t('Vroege vogel', 'Early bird'), line: t(`${early} van je tijd viel voor 9 uur.`, `${early} of your time was before 9 am.`) };
  }
  const peak = peakHour(wrapped.hours);
  return {
    before: t('Jij studeerde', 'You studied'),
    title: t('Overdag', 'By day'),
    line: t(`Het vaakst tussen ${peak} en ${(peak + 1) % 24} uur.`, `Mostly from ${clock12(peak)} to ${clock12(peak + 1)}.`),
  };
}

export const peakHour = (hours: number[]) => hours.indexOf(Math.max(...hours));
const clock12 = (hour: number) => `${hour % 12 === 0 ? 12 : hour % 12} ${hour % 24 < 12 ? 'am' : 'pm'}`;

// ── De muur van je uren ─────────────────────────────────────────────────────

/** Wat een steen waard kan zijn, in minuten. */
const BRICK_MINUTES = [5, 10, 15, 30, 60, 120, 180, 240, 300, 360, 480, 720];
export const WALL_COLUMNS = 7;
const WALL_ROWS = 9;

/** Je uren als bakstenen: de kleinste steen waarmee de muur op het scherm past. Afgerond, met minstens een steen. */
export function wallOf(seconds: number): { bricks: number; minutes: number } {
  const most = WALL_COLUMNS * WALL_ROWS;
  const minutes = BRICK_MINUTES.find((size) => seconds / 60 / size <= most) ?? BRICK_MINUTES[BRICK_MINUTES.length - 1];
  return { bricks: Math.min(most, Math.max(1, Math.round(seconds / 60 / minutes))), minutes };
}

export const brickLabel = ({ t, span }: Pick<Words, 't' | 'span'>, minutes: number) => {
  const size = minutes < 60 ? span(minutes * 60) : minutes === 60 ? t('een uur', 'an hour') : t(`${minutes / 60} uur`, `${minutes / 60} hours`);
  return t(`Elke steen is ${size}.`, `Every brick is ${size}.`);
};

// ── Je langste stuk ─────────────────────────────────────────────────────────

/** Het grootste gebouw dat in je langste stuk past; `fits` is vals als zelfs het kleinste niet lukt. */
export function longestBuilding(wrapped: AppStudyWrapped): { key: string; fits: boolean } {
  return { key: stopwatchBuilding(wrapped.longestSeconds, wrapped.from), fits: wrapped.longestSeconds >= STUDY_BUILDINGS[0].minutes * 60 };
}

// ── Je stad in tien seconden ────────────────────────────────────────────────

export const CITY_MS = 10_000;
/** Met weinig gebouwen is tien seconden wachten; dan duurt elk gebouw niet langer dan dit. */
const SLOWEST_MS = 1250;

export type CityTimeline = {
  /** Hoelang het bouwen duurt; 0 als er niets te bouwen valt. */
  ms: number;
  /** Per gebouw, in de volgorde van `builds`: wanneer het begint, na hoelang het af is, en in hoeveel beelden. */
  rises: { at: number; ms: number; steps: number }[];
  /** De nummers in `builds` in de volgorde waarin je ze bouwde. */
  order: number[];
};

/**
 * Wanneer elk gebouw verschijnt. `builds` staat in de volgorde van de percelen; hier telt wanneer
 * je eraan begon. Het gaat traag van start en versnelt, zodat je de eerste gebouwen ziet groeien.
 */
export function cityTimeline(builds: AppStudyBuild[], landmarks: AppStudyLandmark[]): CityTimeline {
  const count = builds.length;
  const order = builds.map((_, index) => index).sort((a, b) => (builds[a].startedAt < builds[b].startedAt ? -1 : builds[a].startedAt > builds[b].startedAt ? 1 : a - b));
  if (count === 0) return { ms: landmarks.length > 0 ? 5 * SLOWEST_MS : 0, rises: [], order };
  const ms = Math.min(CITY_MS, Math.max(3, count) * SLOWEST_MS);
  const rise = Math.min(1500, Math.max(260, (ms / count) * 2.2));
  const steps = count <= 42 ? 5 : count <= 120 ? 3 : 1;
  const rises = new Array<CityTimeline['rises'][number]>(count);
  order.forEach((index, turn) => {
    rises[index] = { at: Math.pow(turn / count, 0.78) * (ms - rise), ms: rise, steps };
  });
  return { ms, rises, order };
}

/** Hoever gebouw `index` staat na `at` milliseconden: 0 is er nog niet, 1 is af. */
export function shareAt({ rises }: CityTimeline, index: number, at: number): number {
  const { at: start, ms, steps } = rises[index];
  if (at < start) return 0;
  return Math.min(steps, 1 + Math.floor(((at - start) / ms) * steps)) / steps;
}

/** De grote bouwwerken groeien het hele filmpje mee, in zes stappen. */
export function landmarkShareAt({ ms }: CityTimeline, at: number): number {
  return Math.min(6, 1 + Math.floor((Math.max(0, at) / ms) * 6)) / 6;
}

const DAYS = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit' });
const days = new Map<string, string>();
/** De dag in Brussel van een moment, als `yyyy-mm-dd`, zoals in je statistieken. Het filmpje vraagt het honderden keren. */
export function dayOf(at: string): string {
  let day = days.get(at);
  if (!day) {
    const parts = Object.fromEntries(DAYS.formatToParts(new Date(at)).map(({ type, value }) => [type, value]));
    days.set(at, (day = `${parts.year}-${parts.month}-${parts.day}`));
  }
  return day;
}

/** Waar het verhaal van je stad staat: het hoeveelste gebouw, op welke dag, en hoeveel van je uren. */
export function cityMoment(wrapped: AppStudyWrapped, { rises, order, ms }: CityTimeline, at: number): { built: number; date: string; share: number } {
  const { builds, from, to } = wrapped;
  if (at >= ms || order.length === 0) return { built: wrapped.built, date: at >= ms ? to : from, share: order.length === 0 ? Math.min(1, at / ms) : 1 };
  let last = -1;
  let seconds = 0;
  let finished = 0;
  let total = 0;
  for (let turn = 0; turn < order.length; turn += 1) {
    const build = builds[order[turn]];
    total += build.seconds;
    if (rises[order[turn]].at > at) continue;
    last = turn;
    seconds += build.seconds;
    if (build.completed) finished += 1;
  }
  // Stonden er meer dan er op het eiland passen, dan begint de teller daar.
  const shown = builds.reduce((count, build) => count + (build.completed ? 1 : 0), 0);
  return {
    built: wrapped.built - shown + finished,
    date: last < 0 ? from : dayOf(builds[order[last]].startedAt),
    share: total > 0 ? seconds / total : 1,
  };
}

/**
 * De grote bouwwerken staan enkel op een stad tot 120 gebouwen: een groter plan heeft er geen
 * plaats voor. Dan gaan de gebouwen voor, want daar gaat het verhaal over.
 */
export const landmarksIn = (wrapped: AppStudyWrapped): AppStudyLandmark[] => (wrapped.builds.length > 120 ? [] : wrapped.landmarks);
