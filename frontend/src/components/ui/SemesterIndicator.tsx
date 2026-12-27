'use client';

import { cn } from '@/lib/utils';
import { useTranslation } from 'react-i18next';

interface SemesterIndicatorProps {
    semesters?: string[] | string;
    size?: number;
    className?: string;
    /** Beside the same thing in words: drawn only, without a name of its own. */
    decorative?: boolean;
}

/**
 * When a course is taught, as KU Leuven's own programme guide draws it: the left half of a disc for
 * the first semester, the right half for the second, the whole disc for a year course. The halves
 * keep their side of the middle, so a column of them reads at a glance.
 *
 * Nothing at all when it is unknown: courses whose KU Leuven offerPeriod is neither 1, 2 nor 3
 * (notably the ones marked "not offered") arrive with an empty semesters array, and claiming a
 * semester there is worse than an empty cell.
 */
export default function SemesterIndicator({ semesters, size = 16, className, decorative = false }: SemesterIndicatorProps) {
    const { t } = useTranslation();
    const list = Array.isArray(semesters) ? semesters : semesters ? [semesters] : [];
    const first = list.includes('Semester 1');
    const second = list.includes('Semester 2');
    if (!first && !second) return null;

    const label = first && second
        ? t('curriculum-navigator.whole-year')
        : t(first ? 'curriculum-navigator.first-semester' : 'curriculum-navigator.second-semester');

    return (
        <span
            className={cn('inline-flex shrink-0', className)}
            {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label, title: label })}
        >
            <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                {first && <path d="M8 1a7 7 0 0 0 0 14z" />}
                {second && <path d="M8 1a7 7 0 0 1 0 14z" />}
            </svg>
        </span>
    );
}
