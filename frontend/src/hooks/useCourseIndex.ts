'use client';

import { apiGet, isErrorResponse } from '@/hooks/useApi';
import { convertToCourseIndex, type CourseIndex } from '@/utils/courseIndex';
import { captureException } from '@sentry/nextjs';
import { useEffect, useSyncExternalStore } from 'react';

const ENDPOINT = '/api/course-index';
/** After this long the next page that needs it asks again; the old one stays in use meanwhile. */
const FRESH_MS = 5 * 60_000;

interface State {
    index: CourseIndex | null;
    failed: boolean;
}

const NOTHING: State = { index: null, failed: false };
let state: State = NOTHING;
let loadedAt = 0;
let pending: Promise<void> | null = null;
const listeners = new Set<() => void>();

function publish(next: State) {
    state = next;
    listeners.forEach((listener) => listener());
}

/** Fetches the curriculum unless a fresh copy is there. One copy for the whole tab. */
export function loadCourseIndex(): Promise<void> {
    if (state.index && Date.now() - loadedAt < FRESH_MS) return Promise.resolve();
    pending ??= (async () => {
        try {
            const payload = await apiGet(ENDPOINT);
            const index = isErrorResponse(payload) ? null : convertToCourseIndex(payload);
            if (index) {
                loadedAt = Date.now();
                publish({ index, failed: false });
            } else {
                publish({ ...state, failed: true });
            }
        } catch (error) {
            captureException(error, { extra: { context: 'Loading the course index' } });
            publish({ ...state, failed: true });
        } finally {
            pending = null;
        }
    })();
    return pending;
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

/** The curriculum in the browser's memory; `index` is null until it has arrived. */
export function useCourseIndex(enabled = true): State {
    useEffect(() => {
        if (enabled) void loadCourseIndex();
    }, [enabled]);
    return useSyncExternalStore(subscribe, () => state, () => NOTHING);
}
