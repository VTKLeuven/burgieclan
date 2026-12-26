import { useEffect, useMemo, useState } from 'react';
import { todayInLeuven } from './lang';
import type { AppStudyLook } from './vtkContract';

/**
 * Who walks over an island (26 December 2026): not everyone at once, a few at a time. Every so many
 * seconds one goes inside and someone else comes out. Ported from `src/blokken/stroll.ts` in vtk-app.
 *
 * Everyone stands in a ring, and a window of `count` places moves one place along it per step. Whoever
 * keeps walking keeps their place (and so their street). The ring has another order every day, so it
 * is not always the same people in front.
 */
export type Stroller = { key: string; look: AppStudyLook };

const TURN_MS = 40_000;

function hash(text: string): number {
    let value = 2166136261;
    for (let index = 0; index < text.length; index += 1) value = Math.imul(value ^ text.charCodeAt(index), 16777619);
    return value >>> 0;
}

/** Today's ring. With `sometimes` there are empty places in it, so there are also moments nobody is out. */
export function strollRing(people: Stroller[], date: string, sometimes: boolean): (Stroller | null)[] {
    const shuffled = [...people].sort((a, b) => hash(date + a.key) - hash(date + b.key) || (a.key < b.key ? -1 : 1));
    if (!sometimes) return shuffled;
    return shuffled.flatMap((person, index) => (index % 2 === 1 || index === shuffled.length - 1 ? [person, null, null, null] : [person]));
}

/** Who is out at step `turn`, each on a fixed place from 0 to `count`; `null` is an empty place. */
export function strollersAt(ring: (Stroller | null)[], count: number, turn: number): (Stroller | null)[] {
    if (ring.length <= count) return ring;
    const places: (Stroller | null)[] = Array.from({ length: count }, () => null);
    for (let step = turn; step < turn + count; step += 1) places[step % count] = ring[step % ring.length];
    return places;
}

/** `strollersAt`, moving along by itself. */
export function useStrollers(people: Stroller[], count: number, { sometimes = false }: { sometimes?: boolean } = {}): (Stroller | null)[] {
    const [turn, setTurn] = useState(() => Math.floor(Date.now() / TURN_MS));
    const date = todayInLeuven();
    const ring = useMemo(() => strollRing(people, date, sometimes), [people, date, sometimes]);
    const moving = ring.length > count;
    useEffect(() => {
        if (!moving) return;
        const timer = window.setInterval(() => setTurn(Math.floor(Date.now() / TURN_MS)), TURN_MS / 4);
        return () => window.clearInterval(timer);
    }, [moving]);
    return useMemo(() => strollersAt(ring, count, turn), [ring, count, turn]);
}
