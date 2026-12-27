'use client';

import { useCourseIndex } from '@/hooks/useCourseIndex';
import { useOwnPrograms } from '@/hooks/useOwnPrograms';
import type { Course } from '@/types/entities';
import { searchCourses } from '@/utils/courseIndex';
import { useDeferredValue, useMemo } from 'react';

/** From the first letter: the whole catalogue is in memory, so there is no request to save. */
export const COURSE_SEARCH_MIN_LENGTH = 1;
const MAX_RESULTS = 50;

/**
 * Courses for a picker (uploading, the planner, Toledo), found the way the search window finds
 * them: on names in both languages, abbreviations and codes, forgiving a typo.
 */
export function useCourseSearch(query: string): { courses: Course[]; isSearching: boolean; failed: boolean } {
    const { index, failed } = useCourseIndex();
    const ownPrograms = useOwnPrograms(index);
    const search = useDeferredValue(query.trim());

    const courses = useMemo(
        () => (index && search
            ? searchCourses(index, search, { ownPrograms })
                .flatMap((hit) => [hit.course, ...hit.equivalents])
                .slice(0, MAX_RESULTS)
            : []),
        [index, search, ownPrograms],
    );

    return {
        courses,
        isSearching: !index && !failed && query.trim() !== '',
        failed: !index && failed,
    };
}
