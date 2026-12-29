import { useEffect, useState } from 'react';

/**
 * Overgenomen uit `src/blokken/nieuwjaar.ts` in vtk-app.
 *
 * Oud en nieuw in de pixelstad (december 2026, 5A en 5B uit
 * https://claude.ai/artifact/AVSwND5KzToAVpHu7XeJPN). Op 31 december gaat er 's avonds af en toe
 * een pijl af boven elk eiland, de laatste tien seconden tellen af, om middernacht barst het los,
 * en heel 1 januari staat het nieuwe jaar in vonken in de lucht. Alles volgt de klok in Brussel,
 * en het jaartal komt uit de datum: dit klopt elk jaar vanzelf.
 */
export type NewYearPhase = 'avond' | 'aftellen' | 'middernacht' | 'nieuwjaar';
export type NewYear = { phase: NewYearPhase; year: number };

const HOUR = 3600;
const DAY = 24 * HOUR;
/** Vanaf dan de eerste pijlen, als het ook al donker is. */
const EVENING = 16 * HOUR;
export const COUNTDOWN = 10;
/** Zo lang duurt het grote vuurwerk na middernacht. */
const MIDNIGHT = HOUR / 2;

const CLOCK = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Brussels',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
  hourCycle: 'h23',
});

function brussels(now: Date) {
  const parts: Record<string, number> = {};
  for (const { type, value } of CLOCK.formatToParts(now)) parts[type] = Number(value);
  const seconds = (parts.hour % 24) * HOUR + parts.minute * 60 + parts.second + now.getMilliseconds() / 1000;
  return { year: parts.year, month: parts.month, day: parts.day, seconds };
}

/** Wat er nu bezig is, en `null` op elke andere dag. */
export function newYearAt(now: Date = new Date()): NewYear | null {
  const { year, month, day, seconds } = brussels(now);
  if (month === 12 && day === 31 && seconds >= EVENING) {
    return { phase: seconds >= DAY - COUNTDOWN ? 'aftellen' : 'avond', year: year + 1 };
  }
  if (month === 1 && day === 1) return { phase: seconds < MIDNIGHT ? 'middernacht' : 'nieuwjaar', year };
  return null;
}

/** Op 1 januari blijft het de hele dag nacht in de stad: vuurwerk zie je enkel in het donker. */
export const isNewYearsDay = (now: Date = new Date()): boolean => {
  const { month, day } = brussels(now);
  return month === 1 && day === 1;
};

/** Hoeveel seconden nog tot het nieuwe jaar, van 10 tot 1. */
export const secondsLeft = (now: Date = new Date()): number => Math.max(1, Math.min(COUNTDOWN, Math.ceil(DAY - brussels(now).seconds)));

/** Tot de volgende overgang, in milliseconden: dan moet het beeld precies op tijd mee. */
function untilNext(now: Date): number {
  const { seconds } = brussels(now);
  const next = [MIDNIGHT, EVENING, DAY - COUNTDOWN, DAY].find((at) => at > seconds) ?? DAY;
  return (next - seconds) * 1000;
}

/** `newYearAt`, en die volgt de klok terwijl de pagina open staat. */
export function useNewYear(): NewYear | null {
  const [value, setValue] = useState(newYearAt);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      const now = new Date();
      const next = newYearAt(now);
      setValue((last) => (last?.phase === next?.phase && last?.year === next?.year ? last : next));
      clearTimeout(timer);
      timer = setTimeout(update, Math.min(60_000, untilNext(now) + 20));
    };
    update();
    const visible = () => document.visibilityState === 'visible' && update();
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);
  return value;
}
