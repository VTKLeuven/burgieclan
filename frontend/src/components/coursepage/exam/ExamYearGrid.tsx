'use client';

import Link from '@/components/ui/Link';
import { cn } from '@/lib/utils';
import type { Exam } from '@/types/entities';
import { EXAM_PERIODS } from '@/utils/examPeriods';
import { ChevronDown, NotebookPen } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * How many academic years stay visible before older years fold behind a toggle, keeping courses
 * with a decade of reconstructions compact on the course page.
 */
const OPEN_YEAR_GROUPS = 4;

interface YearGroup {
    year: string;
    exams: Exam[];
}

function groupExamsByYear(exams: Exam[]): YearGroup[] {
    const byYear = new Map<string, Exam[]>();
    for (const exam of exams) {
        const list = byYear.get(exam.academicYear) ?? [];
        list.push(exam);
        byYear.set(exam.academicYear, list);
    }

    return Array.from(byYear.entries())
        .sort(([yearA], [yearB]) => yearB.localeCompare(yearA))
        .map(([year, yearExams]) => ({
            year,
            exams: [...yearExams].sort(
                (a, b) => EXAM_PERIODS.indexOf(a.period) - EXAM_PERIODS.indexOf(b.period),
            ),
        }));
}

function YearCheckbox({
    checked,
    indeterminate,
    visible,
    ariaLabel,
    onChange,
}: {
    checked: boolean;
    indeterminate: boolean;
    visible: boolean;
    ariaLabel: string;
    onChange: () => void;
}) {
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (inputRef.current) {
            inputRef.current.indeterminate = indeterminate;
        }
    }, [indeterminate]);

    return (
        <input
            ref={inputRef}
            type="checkbox"
            checked={checked}
            onChange={onChange}
            aria-label={ariaLabel}
            className={cn(
                'size-3.5 shrink-0 cursor-pointer rounded accent-sky-600 transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                visible
                    ? 'opacity-100'
                    : 'opacity-0 group-hover/year:opacity-100 group-focus-within/year:opacity-100 [@media(hover:none)]:opacity-100',
            )}
        />
    );
}

export interface ExamYearGridProps {
    courseId: number;
    exams: Exam[];
    selectedIds: Set<number>;
    onToggleSelect: (examId: number) => void;
    onToggleYear: (examIds: number[], selectAll: boolean) => void;
}

/**
 * Compact by-year overview of a course's exam reconstructions: one row per academic year (newest
 * first) with period chips on the right, subtle hover/checked multi-selection, and older years
 * folded past the four most recent academic years.
 */
export default function ExamYearGrid({
    courseId,
    exams,
    selectedIds,
    onToggleSelect,
    onToggleYear,
}: ExamYearGridProps) {
    const { t } = useTranslation();
    const [showOlder, setShowOlder] = useState(false);

    const yearGroups = useMemo(() => groupExamsByYear(exams), [exams]);
    const hasSelection = selectedIds.size > 0;
    const visibleGroups = showOlder ? yearGroups : yearGroups.slice(0, OPEN_YEAR_GROUPS);
    const hiddenGroups = yearGroups.slice(OPEN_YEAR_GROUPS);
    const hiddenYearCount = hiddenGroups.length;
    const hiddenExamCount = hiddenGroups.reduce((total, group) => total + group.exams.length, 0);

    return (
        <div className="flex flex-col gap-2">
            <div className="vtk-list divide-y divide-border">
                {visibleGroups.map((group) => {
                    const groupIds = group.exams.map((exam) => exam.id);
                    const selectedInYear = groupIds.filter((id) => selectedIds.has(id)).length;
                    const allInYearSelected = groupIds.length > 0 && selectedInYear === groupIds.length;
                    const someInYearSelected = selectedInYear > 0 && !allInYearSelected;

                    return (
                        <div
                            key={group.year}
                            className="group/year flex flex-col gap-2 px-4 py-2.5 transition-colors hover:bg-surface-hover/40 sm:flex-row sm:items-center sm:gap-4"
                        >
                            <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 select-none sm:w-32">
                                <YearCheckbox
                                    checked={allInYearSelected}
                                    indeterminate={someInYearSelected}
                                    visible={hasSelection || selectedInYear > 0}
                                    ariaLabel={t('exam.grid.select-year', { year: group.year })}
                                    onChange={() => onToggleYear(groupIds, !allInYearSelected)}
                                />
                                <span className="text-small font-medium text-fg-muted tabular">
                                    {group.year}
                                </span>
                            </label>

                            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                                {group.exams.map((exam) => {
                                    const isSelected = selectedIds.has(exam.id);
                                    const examName = t(`exam.name.${exam.period}`, {
                                        year: exam.academicYear,
                                    });
                                    const questionsLabel = t('exam.section.questions', {
                                        count: exam.questionCount,
                                    });
                                    const showCheckbox = hasSelection || isSelected;

                                    return (
                                        <div
                                            key={exam.id}
                                            className={cn(
                                                'group/chip inline-flex items-center rounded-chip border transition-colors',
                                                isSelected
                                                    ? 'border-focus bg-surface-selected'
                                                    : 'border-border bg-surface hover:border-border-strong hover:bg-surface-hover',
                                            )}
                                        >
                                            <label className="relative flex cursor-pointer items-center py-1.5 pr-1 pl-2.5">
                                                <span className="relative flex size-4 items-center justify-center">
                                                    <NotebookPen
                                                        className={cn(
                                                            'size-3.5 text-icon transition-opacity',
                                                            showCheckbox
                                                                ? 'opacity-0'
                                                                : 'opacity-100 group-hover/chip:opacity-0 group-focus-within/chip:opacity-0 [@media(hover:none)]:opacity-0',
                                                        )}
                                                        aria-hidden="true"
                                                    />
                                                    <input
                                                        type="checkbox"
                                                        checked={isSelected}
                                                        onChange={() => onToggleSelect(exam.id)}
                                                        aria-label={t('exam.grid.select-exam', { exam: examName })}
                                                        className={cn(
                                                            'absolute inset-0 m-auto size-3.5 cursor-pointer rounded accent-sky-600 transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                                                            showCheckbox
                                                                ? 'opacity-100'
                                                                : 'opacity-0 group-hover/chip:opacity-100 group-focus-within/chip:opacity-100 [@media(hover:none)]:opacity-100',
                                                        )}
                                                    />
                                                </span>
                                            </label>

                                            <Link
                                                href={`/course/${courseId}/exams/${exam.id}`}
                                                title={`${examName} · ${questionsLabel}`}
                                                className="inline-flex items-center gap-1.5 rounded-r-chip py-1.5 pr-2.5 pl-0.5 text-small text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                                            >
                                                <span className="font-medium">
                                                    {t(`exam.period.${exam.period}`)}
                                                </span>
                                                <span className="text-fg-placeholder" aria-hidden="true">·</span>
                                                <span className="text-caption text-fg-muted tabular">
                                                    {exam.questionCount}
                                                    <span className="sr-only"> ({questionsLabel})</span>
                                                </span>
                                                {exam.editable && (
                                                    <span className="ml-0.5 inline-flex items-center gap-1 rounded-[5px] border border-success-border bg-success-bg px-1.5 py-0.5 text-micro font-medium text-success-text">
                                                        <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
                                                        {t('exam.section.open')}
                                                    </span>
                                                )}
                                            </Link>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    );
                })}
            </div>

            {hiddenYearCount > 0 && (
                <button
                    type="button"
                    onClick={() => setShowOlder((previous) => !previous)}
                    aria-expanded={showOlder}
                    className="vtk-button vtk-button-sm vtk-button-ghost self-start"
                >
                    <ChevronDown
                        className={cn('size-3.5 transition-transform duration-200', showOlder && 'rotate-180')}
                        aria-hidden="true"
                    />
                    {showOlder
                        ? t('exam.grid.hide-older')
                        : t('exam.grid.show-older', {
                            count: hiddenYearCount,
                            exams: t('exam.pdf.exams-count', { count: hiddenExamCount }),
                        })}
                </button>
            )}
        </div>
    );
}
