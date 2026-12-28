import type { AppStudyWrappedRhythm } from '../vtkContract';
import type { CardKind } from './story';

/**
 * De beweging van Blok Wrapped: alles is een functie van hoelang de kaart al staat (`t`, in
 * milliseconden). Daardoor houdt ingedrukt houden echt alles stil, en staat met "verminder
 * beweging" elke kaart meteen op haar einde. De app rekent dit op de UI-thread, Burgieclan gewoon.
 */

/** Hoever `t` in een stuk van `ms` zit dat op `from` begint, van 0 tot 1. */
export const ramp = (t: number, from: number, ms: number): number => {
  'worklet';
  return Math.min(1, Math.max(0, (t - from) / ms));
};
export const easeOut = (x: number): number => {
  'worklet';
  return 1 - (1 - x) ** 3;
};
export const easeInOut = (x: number): number => {
  'worklet';
  return x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2;
};
/** Vallen met een klein stuitje: van 0 (boven) naar 1 (ligt). */
export const land = (x: number): number => {
  'worklet';
  if (x < 0.7) return (x / 0.7) ** 2;
  const rest = (x - 0.7) / 0.3;
  return 1 - 0.06 * 4 * rest * (1 - rest);
};
/**
 * Van hoe hoog iets valt dat `top` boven de voeten uitkomt (beide in eenheden van het vel): vlak
 * onder de tekst, zodat er niets door de woorden valt.
 */
export const dropFrom = (top: number): number => Math.max(90, 340 - top);

/** Een sprongetje: 0, omhoog tot 1, en terug naar 0. */
export const hop = (x: number): number => {
  'worklet';
  return 4 * x * (1 - x);
};

// ── De lucht: een dag, over het hele verhaal ────────────────────────────────

/** De plaatsen van de luchten in `WRAPPED`: ochtend, dag, namiddag, schemer, nacht. */
export const SKY = { dawn: 0, day: 1, noon: 2, dusk: 3, night: 4 } as const;
/** Vanaf hier is de lucht donker genoeg voor lichte tekst. */
export const LIGHT_FROM = 2.7;
/** De kaart van je ritme: een hele dag trekt voorbij, en dan blijft jouw moment staan. */
export const SWEEP = { from: 300, ms: 3600, back: 900 } as const;
const GLIDE_MS = 450;

/** Welke lucht er op dit moment hangt. `before` is die van de vorige kaart; ze schuift daar vanaf. */
export function skyAt(kind: CardKind, rhythm: AppStudyWrappedRhythm, t: number, buildMs: number, duskMs: number, before: number): number {
  'worklet';
  let sky = 1;
  if (kind === 'uren') sky = 0;
  else if (kind === 'vak') sky = 2;
  else if (kind === 'slot') sky = 4;
  else if (kind === 'ritme') {
    const end = rhythm === 'uil' ? 4 : rhythm === 'haan' ? 0 : 1;
    const day = 4 * ramp(t, SWEEP.from, SWEEP.ms);
    sky = day + (end - day) * easeInOut(ramp(t, SWEEP.from + SWEEP.ms, SWEEP.back));
  } else if (kind === 'stad') sky = 1 + 3 * easeInOut(ramp(t, buildMs, duskMs));
  return before + (sky - before) * easeInOut(ramp(t, 0, GLIDE_MS));
}

/** De uren van de dag op de kaart van je ritme, van 4:00 tot 4:00. */
export const DAY_HOURS = Array.from({ length: 24 }, (_, index) => (index + 4) % 24);
/** Wanneer de toren van het zoveelste uur opkomt: als de zon of de maan erboven staat. */
export const towerFrom = (index: number): number => {
  'worklet';
  return SWEEP.from + (index / 24) * SWEEP.ms;
};
