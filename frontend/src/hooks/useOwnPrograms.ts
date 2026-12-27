'use client';

import { useUser } from '@/components/UserContext';
import { ownProgramIds, type CourseIndex } from '@/utils/courseIndex';
import { useMemo } from 'react';

const NONE: ReadonlySet<number> = new Set();

/** The programmes the reader seems to be in, from what they starred. */
export function useOwnPrograms(index: CourseIndex | null): ReadonlySet<number> {
    const { user } = useUser();
    return useMemo(
        () => (index && user ? ownProgramIds(index, user.favoritePrograms, user.favoriteCourses) : NONE),
        [index, user],
    );
}
