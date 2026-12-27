'use client';

import { useTranslation } from 'react-i18next';

/**
 * When a course is taught, in words: "1e helft", "2e helft" or "Jaarvak". Nothing when KU Leuven does
 * not say, which it does for courses that are not offered this year.
 */
export default function SemesterLabel({ semesters, className }: { semesters?: string[]; className?: string }) {
    const { t } = useTranslation();
    const first = semesters?.includes('Semester 1');
    const second = semesters?.includes('Semester 2');
    if (!first && !second) return null;

    return (
        <span className={className}>
            {first && second ? t('course-page.year-course') : t(first ? 'courses-table.first-half' : 'courses-table.second-half')}
        </span>
    );
}
