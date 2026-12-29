import { useSyncExternalStore } from 'react';

import { nearestNewYear, phaseAt, type NewYearPhase } from './vuurwerk';

/**
 * Whether it is New Year's Eve, for every page with an island or the building site (28 December 2026).
 * Ported from `src/blokken/middernacht.ts` in vtk-app; what hangs in the sky when is `vuurwerk.ts`, a copy.
 *
 * A page that was already open starts by itself, and a browser whose clock is wrong follows vtk.be's
 * (`noteServerTime`, from the `now` of the overview). To replay it: `localStorage['blokken.vuurwerk'] =
 * Date.now() + 30000` in the console and reload; midnight is then half a minute away, and nothing is saved.
 */
export type NewYearMoment = {
    phase: NewYearPhase;
    /** Midnight, in milliseconds on the clock of vtk.be. */
    at: number;
    /** The year that starts then. */
    year: number;
    /** How far vtk.be is ahead of this browser, in milliseconds. */
    offset: number;
    /** Replayed (`REHEARSAL_KEY`). */
    rehearsal: boolean;
};

export const REHEARSAL_KEY = 'blokken.vuurwerk';
const QUIET: NewYearMoment = { phase: 'off', at: 0, year: 0, offset: 0, rehearsal: false };
const LONGEST_TIMER = 60_000;
const SAME_CLOCK = 2_000;
const SLOW_ANSWER = 4_000;

let moment = QUIET;
let offset = 0;
let timer = 0;
const listeners = new Set<() => void>();

function rehearsalAt(): number | null {
    try {
        const at = Number(window.localStorage.getItem(REHEARSAL_KEY));
        return Number.isFinite(at) && at > 0 ? at : null;
    } catch {
        return null;
    }
}

function read(): { next: NewYearMoment; wait: number } {
    const now = Date.now();
    const pretend = rehearsalAt();
    if (pretend !== null) {
        const { phase, next: wait } = phaseAt(now, pretend);
        if (phase !== 'off' || wait !== Infinity) {
            return { next: phase === 'off' ? QUIET : { phase, at: pretend, year: nearestNewYear(now).year, offset: 0, rehearsal: true }, wait };
        }
    }
    const { at, year } = nearestNewYear(now + offset);
    const { phase, next: wait } = phaseAt(now + offset, at);
    return { next: phase === 'off' ? QUIET : { phase, at, year, offset, rehearsal: false }, wait };
}

const same = (a: NewYearMoment, b: NewYearMoment) => a.phase === b.phase && a.at === b.at && a.offset === b.offset;

function update() {
    const { next, wait } = read();
    const changed = !same(next, moment);
    if (changed) moment = next;
    window.clearTimeout(timer);
    // A few milliseconds extra: a timer that fires just too early would have to fire again.
    if (listeners.size > 0) timer = window.setTimeout(update, Math.min(LONGEST_TIMER, wait + 5));
    if (changed) listeners.forEach((listener) => listener());
}

const onVisible = () => {
    if (document.visibilityState === 'visible') update();
};

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    if (listeners.size === 1) {
        document.addEventListener('visibilitychange', onVisible);
        update();
    }
    return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        window.clearTimeout(timer);
        document.removeEventListener('visibilitychange', onVisible);
    };
}

/** Right from the first picture: whoever opens the page at 0:05 falls into the middle of it. */
function snapshot(): NewYearMoment {
    if (listeners.size === 0) {
        const { next } = read();
        if (!same(next, moment)) moment = next;
    }
    return moment;
}

export function useNewYear(): NewYearMoment {
    return useSyncExternalStore(subscribe, snapshot, () => QUIET);
}

/** The time in an answer of vtk.be (`api.ts`), against when it was asked and came in here. */
export function noteServerTime(now: unknown, sentAt: number, receivedAt: number): void {
    const at = typeof now === 'string' ? Date.parse(now) : NaN;
    if (!Number.isFinite(at) || receivedAt < sentAt || receivedAt - sentAt > SLOW_ANSWER) return;
    const found = at - (sentAt + receivedAt) / 2;
    // A little wobble does not shift the show while it runs.
    if (Math.abs(found - offset) <= SAME_CLOCK) return;
    offset = Math.abs(found) <= SAME_CLOCK ? 0 : Math.round(found);
    update();
}
