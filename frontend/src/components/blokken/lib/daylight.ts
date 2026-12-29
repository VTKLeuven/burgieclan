import { useEffect, useState } from 'react';

import { isChristmas } from './kerst';
import { useNewYear } from './nieuwjaar';
import { isNewYearsDay } from './oudjaar';
import { PIXEL, SCHEMER } from './pixel';

/**
 * Hoe donker het is in Leuven. Daarmee wordt je eiland donker na zonsondergang. Overgenomen uit
 * `src/blokken/daylight.ts` in vtk-app.
 *
 * De gewone benadering met de declinatie van de zon en de tijdsvereffening; ze zit
 * er hooguit een paar minuten naast, en daarvoor hoeft er geen locatie of API bij.
 *
 * Tot 19 december 2026 was het dag of nacht, in één klap bij zonsondergang. Nu loopt het
 * geleidelijk (`darkness`): vanaf vijf graden boven de horizon kleurt de stad warm, rond
 * zonsondergang gaan de ramen aan, en zeven graden eronder is het helemaal nacht. In de
 * winter duurt dat zo'n anderhalf uur, en 's morgens gaat het omgekeerd.
 */
const LATITUDE = (50.88 * Math.PI) / 180;
const LONGITUDE = 4.7;
/** De zon staat dan net onder de horizon, met de breking van de lucht erbij. */
const HORIZON = -0.833;
/** Boven deze hoogte (in graden) is het volle dag, eronder volle nacht. */
const DAY_FROM = 5;
const NIGHT_FROM = -7;
/** In zoveel stappen: elke stap tekent de stad opnieuw, in de winter om de vijf minuten. */
const STEPS = 16;

/** Hoe hoog de zon boven Leuven staat, in graden; negatief eronder. */
export function sunHeight(date: Date = new Date()): number {
  const day = (date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 1)) / 86_400_000;
  const angle = (2 * Math.PI * day) / 365;
  const declination =
    0.006918 -
    0.399912 * Math.cos(angle) +
    0.070257 * Math.sin(angle) -
    0.006758 * Math.cos(2 * angle) +
    0.000907 * Math.sin(2 * angle);
  const equation =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(angle) -
      0.032077 * Math.sin(angle) -
      0.014615 * Math.cos(2 * angle) -
      0.040849 * Math.sin(2 * angle));
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes() + equation + 4 * LONGITUDE;
  const hourAngle = ((minutes / 4 - 180) * Math.PI) / 180;
  const height =
    Math.sin(LATITUDE) * Math.sin(declination) + Math.cos(LATITUDE) * Math.cos(declination) * Math.cos(hourAngle);
  return (Math.asin(height) * 180) / Math.PI;
}

/** Is de zon onder? Voor wat enkel aan of uit kan (de lampen van een feest, de gloed rond de slee). */
export function isNight(date: Date = new Date()): boolean {
  return sunHeight(date) < HORIZON;
}

/** Hoe donker het is: 0 overdag, 1 's nachts, en ertussen in `STEPS` stappen. */
export function darkness(date: Date = new Date()): number {
  const share = (DAY_FROM - sunHeight(date)) / (DAY_FROM - NIGHT_FROM);
  return Math.round(Math.min(1, Math.max(0, share)) * STEPS) / STEPS;
}

/**
 * `darkness`, en die volgt de klok terwijl de pagina open staat: elke minuut, en meteen
 * wanneer je het tabblad terug opent. Een nieuwe waarde komt er enkel bij een nieuwe stap.
 * Op 1 januari blijft het de hele dag nacht, voor het vuurwerk (`oudjaar.ts`).
 */
const darknessToday = () => (isNewYearsDay() ? 1 : darkness());

export function useDarkness(): number {
  const [value, setValue] = useState(darknessToday);
  useEffect(() => {
    const update = () => setValue(darknessToday());
    const timer = window.setInterval(update, 60_000);
    const visible = () => document.visibilityState === 'visible' && update();
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);
  // Het vuurwerk staat in een donkere lucht, ook nagespeeld op de middag of met een klok die fout staat.
  return useNewYear().phase === 'off' ? value : 1;
}

/**
 * De lucht achter een eiland, als CSS: `day` overdag, `night` 's nachts, en ertussen eerst een
 * gloed en dan paars (`SCHEMER`). Met `color-mix`, zodat een variabele van het thema mag.
 */
export function skyCss(day: string, night: string, dusk: number): string {
  if (dusk <= 0) return day;
  if (dusk >= 1) return night;
  const stops: [number, string][] = [
    [0, day],
    [0.4, SCHEMER.glow],
    [0.7, SCHEMER.dusk],
    [1, night],
  ];
  const next = stops.findIndex(([at]) => at >= dusk);
  const [fromAt, from] = stops[next - 1];
  const [toAt, to] = stops[next];
  const share = (dusk - fromAt) / (toAt - fromAt);
  return `color-mix(in srgb, ${from} ${Math.round((1 - share) * 100)}%, ${to})`;
}

/** De lucht achter een eiland op een pagina: op kerstdag een winterlucht, waar de sneeuw tegen te zien is. */
export const islandSky = (dusk: number): string =>
  skyCss(isChristmas() ? PIXEL.tiles.sky : 'var(--color-surface-muted)', PIXEL.navy, dusk);
