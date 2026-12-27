'use client';

import { apiGet, isErrorResponse } from '@/hooks/useApi';
import type { Course } from '@/types/entities';
import { searchCourses } from '@/utils/courseSearch';
import { useEffect, useMemo, useSyncExternalStore } from 'react';

/** Every course with only what it is searched by (CourseIndexController in the backend). */
const ENDPOINT = '/api/course_index';
/** Courses change when an admin imports them, a few times a year. */
const MAX_AGE_MS = 30 * 60_000;
const MAX_RESULTS = 30;

type CourseIndex = { courses: Course[] | null; failed: boolean };

// One list for the whole tab, outside React: the palette and every course picker share it, and a
// write elsewhere (which clears the API cache) does not make it any older.
let index: CourseIndex = { courses: null, failed: false };
let loadedAt = 0;
let pending: Promise<void> | null = null;
const listeners = new Set<() => void>();

const setIndex = (next: CourseIndex) => {
    index = next;
    listeners.forEach((listener) => listener());
};

/** Fetches the list unless it is there already; after a failure the next call tries again. */
export function loadCourseIndex(): void {
    if (pending || (index.courses && Date.now() - loadedAt < MAX_AGE_MS)) return;
    pending = apiGet(ENDPOINT)
        .then((response) => {
            const courses = response !== null && !isErrorResponse(response)
                ? (response as { courses?: Course[] }).courses
                : undefined;
            if (!courses) throw new Error('No courses in the response');
            loadedAt = Date.now();
            setIndex({ courses, failed: false });
        })
        // An older list still beats none.
        .catch(() => setIndex({ courses: index.courses, failed: index.courses === null }))
        .finally(() => { pending = null; });
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};
const NOT_LOADED: CourseIndex = { courses: null, failed: false };

export const useCourseIndex = (): CourseIndex => useSyncExternalStore(subscribe, () => index, () => NOT_LOADED);

/**
 * Searches all courses, by title in either language, code or initials. The list comes in once;
 * after that every letter is answered at once, without a request.
 */
export function useCourseSearch(query: string, limit = MAX_RESULTS) {
    const { courses: all, failed } = useCourseIndex();
    const search = query.trim();

    useEffect(() => {
        if (search) loadCourseIndex();
    }, [search]);

    const courses = useMemo(() => (all && search ? searchCourses(all, search, limit) : []), [all, search, limit]);

    return {
        courses,
        isSearching: search !== '' && all === null && !failed,
        failed: search !== '' && failed,
    };
}
