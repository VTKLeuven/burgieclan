import { useMemo, useSyncExternalStore } from 'react';
import { getPref, setPref } from './groups';
import type { AppStudyNote } from './lib/vtkContract';

/**
 * Which visits on your island you saw already (29 December 2026), so the button on My Leuven stands out while there is
 * a new one. In this browser: vtk.be only knows that something is there. A visit stays for a week at most, so a short
 * list is enough. Ported from `src/blokken/seenVisits.ts` in vtk-app.
 */
const PREF = 'visits.seen';
const KEEP = 200;
const listeners = new Set<() => void>();

const read = () => getPref(PREF) ?? '';
const idsOf = (stored: string) => stored.split(',').filter(Boolean);

export function markVisitsSeen(notes: AppStudyNote[]): void {
    const seen = idsOf(read());
    const added = notes.map((note) => note.id).filter((id) => !seen.includes(id));
    if (added.length === 0) return;
    setPref(PREF, [...seen, ...added].slice(-KEEP).join(','));
    listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** The visits you have not seen yet. */
export function useNewVisits(notes: AppStudyNote[] | undefined): AppStudyNote[] {
    const stored = useSyncExternalStore(subscribe, read, () => '');
    return useMemo(() => {
        const seen = new Set(idsOf(stored));
        return (notes ?? []).filter((note) => !seen.has(note.id));
    }, [notes, stored]);
}
