'use client';

import ComboboxController from '@/components/ui/ComboboxController';
import { useUser } from '@/components/UserContext';
import { COURSE_SEARCH_MIN_LENGTH, useCourseSearch } from '@/hooks/useCourseSearch';
import type { Course } from '@/types/entities';
import { courseTitle, sortCoursesByName } from '@/utils/courseName';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

export type PickedCourse = Pick<Course, 'id' | 'code' | 'name' | 'nameNl' | 'nameEn' | 'language'>;

export const courseLabel = (course: PickedCourse): string => {
    const title = courseTitle(course);
    return title && course.code ? `${title} (${course.code})` : title || course.code || `#${course.id}`;
};

/** Any course of the onderwijsaanbod: the reader's own courses at once, the rest by searching. */
export default function CoursePicker({ value, onChange, disabled }: {
    value: PickedCourse | null;
    onChange: (course: PickedCourse | null) => void;
    disabled?: boolean;
}) {
    const { t, i18n } = useTranslation();
    const { user } = useUser();
    const [query, setQuery] = useState('');
    const { courses: found, isSearching } = useCourseSearch(query);
    const searching = query.trim().length >= COURSE_SEARCH_MIN_LENGTH;

    const courses = useMemo<PickedCourse[]>(() => {
        if (searching) return found;
        const own = sortCoursesByName(user?.favoriteCourses ?? [], i18n.language);
        const all = value && !own.some((course) => course.id === value.id) ? [value, ...own] : own;
        const needle = query.trim().toLowerCase();
        return needle ? all.filter((course) => courseLabel(course).toLowerCase().includes(needle)) : all;
    }, [searching, found, user?.favoriteCourses, i18n.language, value, query]);

    const options = useMemo(() => courses.map((course) => ({ id: course.id, name: courseLabel(course) })), [courses]);

    return (
        <ComboboxController
            name={t('toledo.form.course')}
            placeholder={t('toledo.form.course_placeholder')}
            value={value?.id}
            options={options}
            onQueryChange={setQuery}
            optionsLoading={searching && isSearching}
            onChange={(id) => onChange(courses.find((course) => course.id === id) ?? null)}
            onBlur={() => {}}
            disabled={disabled}
        />
    );
}
