/**
 * Het vuurwerk van oudejaarsnacht (28 december 2026): wanneer het begint en stopt, en wat er op elke
 * seconde in de lucht hangt. Er zit niets van React of van de app in, want Burgieclan heeft een kopie
 * (`npm run blokken:sync` daar) en tekent dezelfde show op een canvas.
 *
 * **Alles volgt uit de klok.** `t` is het aantal seconden sinds middernacht in Brussel (negatief ervoor),
 * en wat er dan te zien is, hangt enkel daarvan af. Er loopt dus niets dat kan wegdrijven: wie zijn
 * telefoon om 0:12 openklapt, valt midden in de show, en iedereen ziet dezelfde knallen op hetzelfde
 * moment.
 */

/** Zo lang duurt het, in seconden: een halfuur. */
export const SHOW_SECONDS = 30 * 60;
/** Zo lang voor middernacht wordt de lucht donker en komt er plaats boven de stad. */
export const SOON_SECONDS = 60;
/** Vanaf hier telt het af. */
export const COUNTDOWN = 10;
/** Na het einde vallen de laatste vonken nog. */
const TAIL_SECONDS = 4;

/** `soon`: de laatste minuut. `show`: het vuurwerk. */
export type NewYearPhase = 'off' | 'soon' | 'show';

const HOUR = 3_600_000;

/**
 * Middernacht in Brussel waarop `year` begint. Op 1 januari is het daar altijd wintertijd, dus een uur
 * voor UTC. Zo hangt dit niet af van de tijdzone van het toestel, en ook niet van `Intl`.
 */
export const newYearAt = (year: number) => Date.UTC(year, 0, 1) - HOUR;

/** Het jaar in Brussel op dit moment, juist genoeg rond de jaarwisseling. */
export const newYearOn = (now: number) => new Date(now + HOUR).getUTCFullYear();

/** De jaarwisseling die nu bezig is of als volgende komt. */
export function nearestNewYear(now: number): { year: number; at: number } {
  const year = newYearOn(now);
  const at = newYearAt(year);
  return now < at + (SHOW_SECONDS + TAIL_SECONDS) * 1000 ? { year, at } : { year: year + 1, at: newYearAt(year + 1) };
}

/** Wat er op `now` gebeurt rond een middernacht `at`, en over hoeveel milliseconden dat verandert. */
export function phaseAt(now: number, at: number): { phase: NewYearPhase; next: number } {
  const soon = at - SOON_SECONDS * 1000;
  const end = at + (SHOW_SECONDS + TAIL_SECONDS) * 1000;
  if (now < soon) return { phase: 'off', next: soon - now };
  if (now < at) return { phase: 'soon', next: at - now };
  if (now < end) return { phase: 'show', next: end - now };
  return { phase: 'off', next: Infinity };
}

// ── De bladen (`scripts/blokken/middernacht.py`) ────────────────────────────────

/** Een knal: zoveel pixels is een beeld, waar hij openspat, en hoe de beelden op het blad liggen. */
export const BURST = { w: 64, h: 78, middle: 30, columns: 7, frames: 28, fps: 14 } as const;
export const BURST_SECONDS = BURST.frames / BURST.fps;
/** Een cijfer: elke rij van het blad is er een. Beeld 0 tot 5 vormt het zich, tot 9 staat het, dan valt het. */
export const DIGIT = { w: 18, h: 26, step: 13, frames: 16, fps: 14, hold: 6, fall: 10 } as const;

/** De bladen, in de volgorde van `SLOTS`. */
export const BURST_KINDS = ['goud', 'blauw', 'rood', 'wilg', 'ring', 'groen'] as const;
export type BurstKind = (typeof BURST_KINDS)[number];

// ── De show ─────────────────────────────────────────────────────────────────

/** Zo lang stijgt een pijl voor hij openspat. */
export const RISE_SECONDS = 1.1;

/**
 * Elke plaats schiet telkens hetzelfde soort knal, om de `every` seconden en `from` seconden na
 * middernacht voor het eerst. Een plaats heeft een eigen beeld in het geheugen, dus dit zijn er
 * hoogstens zoveel tegelijk. De eerste drie gaan samen af, op de slag van twaalf.
 */
export const SLOTS: readonly { kind: number; every: number; from: number }[] = [
  { kind: 0, every: 4.3, from: 0 },
  { kind: 1, every: 4.9, from: 0.12 },
  { kind: 2, every: 4.7, from: 0.25 },
  { kind: 3, every: 5.9, from: 1.9 },
  { kind: 4, every: 5.3, from: 1.1 },
  { kind: 5, every: 5.1, from: 2.8 },
  { kind: 0, every: 6.7, from: 3.5 },
];

/** Altijd hetzelfde getal tussen 0 en 1 voor hetzelfde zaadje, op elk toestel. */
export function dice(seed: number): number {
  'worklet';
  const value = Math.sin(seed * 12.9898 + 4.1414) * 43758.5453;
  return value - Math.floor(value);
}

/**
 * Hoe vol de lucht hangt, van 0 tot 1: volop de eerste minuut, daarna in golven met rust ertussen (wie
 * dan blokt, moet nog kunnen blokken), en een slotstuk in de laatste minuut.
 */
export function density(t: number): number {
  'worklet';
  if (t < 60) return 1;
  if (t > SHOW_SECONDS - 60) return 1;
  return 0.5 + 0.2 * Math.sin(t / 13) * Math.sin(t / 47 + 1);
}

/** Een knal op dit moment: hoelang geleden hij openspatte (negatief: de pijl stijgt nog), en waar. */
export type Shot = { on: boolean; age: number; x: number; y: number; size: number; from: number };

/**
 * Wat plaats `slot` op `t` doet. `x` en `y` zijn delen van de lucht: 0 is links en boven. `from` is hoe
 * ver van zijn knal de pijl opzij vertrok, `size` hoe groot hij is.
 */
export function shotAt(slot: number, t: number): Shot {
  'worklet';
  const { every, from } = SLOTS[slot];
  const turn = Math.floor((t + RISE_SECONDS - from) / every);
  const burst = from + turn * every;
  const seed = slot * 101 + turn * 7;
  const age = t - burst;
  const on = turn >= 0 && burst < SHOW_SECONDS && age < BURST_SECONDS && dice(seed) < density(burst);
  // Zeven banen naast elkaar, en om beurten een andere: zo ontploffen er geen twee op elkaar.
  const lane = (slot * 3 + turn * 2) % SLOTS.length;
  return {
    on,
    age,
    x: (lane + 0.5 + (dice(seed + 1) - 0.5) * 0.7) / SLOTS.length,
    // Zolang het jaar er voor het eerst staat, blijven de knallen eronder.
    y: turn === 0 && slot < 3 ? 0.3 + slot * 0.18 : burst < 8 ? 0.55 + dice(seed + 2) * 0.45 : dice(seed + 2),
    size: 0.82 + dice(seed + 3) * 0.4,
    from: (dice(seed + 4) - 0.5) * 0.16,
  };
}

/** Zo lang na een knal licht de volgende de stad niet nog eens op, en zo lang dooft het licht uit. */
const FLASH_GAP = 0.5;
const FLASH_SECONDS = 0.8;

/**
 * Hoe hard de lucht oplicht, van 0 tot 1: een verse knal geeft licht op de daken. **Nooit meer dan drie
 * keer in een seconde** (WCAG 2.3.1, `vuurwerk-check.mjs`): een knal vlak na een andere geeft geen licht
 * meer bij, dus tussen twee flitsen zit altijd `FLASH_GAP`.
 */
export function flashAt(t: number): number {
  'worklet';
  let light = 0;
  for (let slot = 0; slot < SLOTS.length; slot += 1) {
    const { on, age, size } = shotAt(slot, t);
    if (!on || age < 0 || age >= FLASH_SECONDS) continue;
    let first = true;
    for (let other = 0; other < SLOTS.length && first; other += 1) {
      if (other === slot) continue;
      const before = shotAt(other, t - age);
      first = !(before.on && before.age >= 0 && before.age < FLASH_GAP);
    }
    if (first) light = Math.max(light, (1 - age / FLASH_SECONDS) * size);
  }
  return Math.min(1, light);
}

// ── Het aftellen en het jaar ────────────────────────────────────────────────

/** Het jaar komt net na de eerste knallen, en daarna om de vijf minuten. */
const YEAR_EVERY = 300;
const YEAR_FROM = 1.3;
export const YEAR_SECONDS = 6.5;

/** Welk beeld van het cijferblad het jaar nu toont, of -1 voor geen. */
export function yearFrame(t: number): number {
  'worklet';
  if (t < YEAR_FROM || t > SHOW_SECONDS) return -1;
  const at = (t - YEAR_FROM) % YEAR_EVERY;
  if (at >= YEAR_SECONDS) return -1;
  const forming = Math.floor(at * DIGIT.fps);
  if (forming < DIGIT.hold) return forming;
  const falling = Math.floor((at - YEAR_SECONDS) * DIGIT.fps) + DIGIT.frames;
  if (falling >= DIGIT.fall) return falling;
  return DIGIT.hold + (Math.floor(at * 5) % (DIGIT.fall - DIGIT.hold));
}

/** Het cijfer van het aftellen (10 tot 1), of 0 voor en erna. */
export function countdownAt(t: number): number {
  'worklet';
  return t >= 0 || t < -COUNTDOWN ? 0 : Math.ceil(-t);
}

/** Welk beeld van dat cijfer: het vormt zich snel en valt voor het volgende komt. */
export function countdownFrame(t: number): number {
  'worklet';
  const at = t - Math.floor(t);
  if (at < 0.24) return Math.min(DIGIT.hold - 1, Math.floor((at / 0.24) * DIGIT.hold));
  if (at > 0.72) return Math.min(DIGIT.frames - 1, DIGIT.fall + Math.floor(((at - 0.72) / 0.28) * (DIGIT.frames - DIGIT.fall)));
  return DIGIT.hold + (Math.floor(at * 6) % (DIGIT.fall - DIGIT.hold));
}

/** Voor wie minder beweging vraagt: een stil beeld met een paar knallen die net open staan. */
export const STILL_SHOTS: readonly { kind: number; frame: number; x: number; y: number; size: number }[] = [
  { kind: 0, frame: 7, x: 0.12, y: 0.85, size: 1.05 },
  { kind: 1, frame: 11, x: 0.92, y: 0.7, size: 1 },
  { kind: 3, frame: 13, x: 0.6, y: 1, size: 0.85 },
  { kind: 2, frame: 8, x: 0.4, y: 0.95, size: 0.7 },
];
