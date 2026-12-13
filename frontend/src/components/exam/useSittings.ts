'use client'

import { EDITOR_FIELD } from '@/components/collab/useCollabSession';
import { EXAM_QUESTION } from '@/components/exam/ExamQuestion';
import type { ExamSitting } from '@/types/entities';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';

/**
 * The shared array of days, next to the editor content in the same Y.Doc. The collab server
 * keeps it with the document and rolls it back together with the questions (JSON_FIELDS in
 * collab/src/server.ts).
 *
 * Each day is a Y.Map with an id and a label, so renaming one while someone else adds another
 * merges instead of one of the two edits getting lost.
 */
export const SITTINGS_FIELD = 'sittings';

/**
 * The origin of every change made to the days here. The editor's undo history tracks it next to
 * its own, so Ctrl/Cmd+Z in the questions also takes back adding, renaming or removing a day
 * (see LiveExam in ExamEditor.tsx). Other people's changes have another origin and stay.
 */
export const SITTINGS_ORIGIN = 'exam-sittings';

/**
 * Origin used when merging concurrent duplicate days. Intentionally outside `UndoManager`'s
 * tracked origins so undoing an edit does not resurrect a merged duplicate.
 */
const SITTINGS_MERGE_ORIGIN = 'exam-sittings-merge';

export const MAX_SITTING_LABEL = 40;

export function normalizeSittingLabel(label: string): string {
    return label.trim().toLocaleLowerCase();
}

interface IndexedSitting extends ExamSitting {
    index: number;
}

function readIndexed(array: Y.Array<unknown>): IndexedSitting[] {
    const result: IndexedSitting[] = [];
    array.toArray().forEach((item, index) => {
        if (!(item instanceof Y.Map)) {
            return;
        }
        const id: unknown = item.get('id');
        const label: unknown = item.get('label');
        if (typeof id === 'string' && typeof label === 'string') {
            result.push({ index, id, label });
        }
    });
    return result;
}

function read(array: Y.Array<unknown>): ExamSitting[] {
    return readIndexed(array).map(({ id, label }) => ({ id, label }));
}

function newId(): string {
    return typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : Math.random().toString(36).slice(2);
}

/**
 * Merges exact-twin sitting days (same trimmed, case-insensitive label) that arrived concurrently
 * from multiple clients. Every client picks the same winner (lowest `id`, breaking exact-id ties
 * by earliest index), migrates any question sitting marks from losing ids to the winner, and
 * removes the duplicate entries in one atomic Yjs transaction.
 *
 * Returns a map of `removedId -> keptId` for any merged twins.
 */
export function mergeDuplicateSittings(doc: Y.Doc): Map<string, string> {
    const array = doc.getArray<unknown>(SITTINGS_FIELD);
    const groups = new Map<string, IndexedSitting[]>();

    for (const sitting of readIndexed(array)) {
        const key = normalizeSittingLabel(sitting.label);
        if (key === '') {
            continue;
        }
        const group = groups.get(key);
        if (group) {
            group.push(sitting);
        } else {
            groups.set(key, [sitting]);
        }
    }

    const merges = new Map<string, string>();
    const indicesToDelete: number[] = [];

    for (const group of groups.values()) {
        if (group.length <= 1) {
            continue;
        }
        const sorted = [...group].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : a.index - b.index));
        const winner = sorted[0];
        for (let i = 1; i < sorted.length; i++) {
            const loser = sorted[i];
            indicesToDelete.push(loser.index);
            if (loser.id !== winner.id) {
                merges.set(loser.id, winner.id);
            }
        }
    }

    if (indicesToDelete.length === 0) {
        return merges;
    }

    doc.transact(() => {
        if (merges.size > 0) {
            const content = doc.getXmlFragment(EDITOR_FIELD);
            for (const node of content.toArray()) {
                if (!(node instanceof Y.XmlElement) || node.nodeName !== EXAM_QUESTION) {
                    continue;
                }
                const raw: unknown = node.getAttribute(SITTINGS_FIELD);
                if (!Array.isArray(raw)) {
                    continue;
                }

                let changed = false;
                const next: string[] = [];
                for (const entry of raw) {
                    if (typeof entry !== 'string') {
                        continue;
                    }
                    const mapped = merges.get(entry) ?? entry;
                    if (mapped !== entry) {
                        changed = true;
                    }
                    if (!next.includes(mapped)) {
                        next.push(mapped);
                    }
                }

                if (changed) {
                    // y-tiptap stores array attributes (like `sittings`) directly on Y.XmlElement,
                    // even though Yjs's TS declaration narrows `setAttribute` to `string`.
                    node.setAttribute(SITTINGS_FIELD, next as unknown as string);
                }
            }
        }

        // Delete from highest index down so earlier offsets do not shift.
        indicesToDelete.sort((a, b) => b - a);
        for (const index of indicesToDelete) {
            array.delete(index, 1);
        }
    }, SITTINGS_MERGE_ORIGIN);

    return merges;
}

export interface UseSittingsOptions {
    /** Only editable, synced sessions may mutate the Y.Doc to merge concurrent duplicates. */
    editable?: boolean;
    /** Called when duplicate sittings are merged so callers can remap a selected sitting id. */
    onMerge?: (merges: ReadonlyMap<string, string>) => void;
}

export function useSittings(doc: Y.Doc | null, options: UseSittingsOptions = {}) {
    const { editable = false, onMerge } = options;
    const [sittings, setSittings] = useState<ExamSitting[]>([]);
    const onMergeRef = useRef(onMerge);

    useEffect(() => {
        onMergeRef.current = onMerge;
    }, [onMerge]);

    useEffect(() => {
        if (!doc) {
            return;
        }

        const array = doc.getArray<unknown>(SITTINGS_FIELD);
        let merging = false;

        const update = () => {
            if (editable && !merging) {
                merging = true;
                try {
                    const merges = mergeDuplicateSittings(doc);
                    if (merges.size > 0) {
                        onMergeRef.current?.(merges);
                    }
                } finally {
                    merging = false;
                }
            }
            setSittings(read(array));
        };

        update();
        array.observeDeep(update);

        return () => array.unobserveDeep(update);
    }, [doc, editable]);

    const add = useCallback((label: string): string | null => {
        const trimmed = label.trim().slice(0, MAX_SITTING_LABEL);
        if (!doc || trimmed === '') {
            return null;
        }

        const array = doc.getArray<unknown>(SITTINGS_FIELD);
        const normalized = normalizeSittingLabel(trimmed);
        const existing = read(array).find((sitting) => normalizeSittingLabel(sitting.label) === normalized);
        if (existing) {
            return existing.id;
        }

        const id = newId();
        const sitting = new Y.Map<string>();
        sitting.set('id', id);
        sitting.set('label', trimmed);
        doc.transact(() => array.push([sitting]), SITTINGS_ORIGIN);
        return id;
    }, [doc]);

    const rename = useCallback((id: string, label: string): boolean => {
        const trimmed = label.trim().slice(0, MAX_SITTING_LABEL);
        if (!doc || trimmed === '') {
            return true;
        }

        const array = doc.getArray<unknown>(SITTINGS_FIELD);
        const normalized = normalizeSittingLabel(trimmed);
        const existing = read(array).find(
            (sitting) => sitting.id !== id && normalizeSittingLabel(sitting.label) === normalized,
        );
        if (existing) {
            return false;
        }

        const item = array.toArray()
            .find((candidate) => candidate instanceof Y.Map && candidate.get('id') === id);
        if (item instanceof Y.Map && item.get('label') !== trimmed) {
            doc.transact(() => item.set('label', trimmed), SITTINGS_ORIGIN);
        }
        return true;
    }, [doc]);

    const remove = useCallback((id: string) => {
        if (!doc) {
            return;
        }

        const array = doc.getArray<unknown>(SITTINGS_FIELD);
        const index = array.toArray().findIndex((candidate) => candidate instanceof Y.Map && candidate.get('id') === id);
        if (index >= 0) {
            doc.transact(() => array.delete(index, 1), SITTINGS_ORIGIN);
        }
    }, [doc]);

    return { sittings, add, rename, remove };
}
