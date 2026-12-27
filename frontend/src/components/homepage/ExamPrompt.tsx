'use client';

import { useUser } from '@/components/UserContext';
import { type HydraCollection, useApi } from '@/hooks/useApi';
import type { Exam } from '@/types/entities';
import { convertToExam } from '@/utils/convertToEntity';
import { STORAGE_KEYS } from '@/utils/cookieNames';
import { courseTitle } from '@/utils/courseName';
import { currentExamPeriod, formatExamTitle } from '@/utils/examPeriods';
import { NotebookPen, X } from 'lucide-react';
import Link from '@/components/ui/Link';
import { useEffect, useMemo, useState } from 'react';
import SectionHeader from '@/components/ui/SectionHeader';
import { useTranslation } from 'react-i18next';

/** Exams whose prompt was closed in this browser, by id. */
function readDismissed(): number[] {
    try {
        const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.EXAM_PROMPTS_DISMISSED) ?? '[]');
        return Array.isArray(parsed) ? parsed.filter((id): id is number => typeof id === 'number') : [];
    } catch {
        return [];
    }
}

function writeDismissed(ids: number[]) {
    try {
        window.localStorage.setItem(STORAGE_KEYS.EXAM_PROMPTS_DISMISSED, JSON.stringify(ids));
    } catch {
        // Private browsing or full storage: it shows again next time, nothing worse.
    }
}

/**
 * "Had je net dit examen?" at the top of the homepage: during an exam period, the reconstructions
 * of that period for your favourite courses that already have at least one question, so you can
 * add the questions you got while you still remember them. Empty reconstructions stay hidden so
 * an accidental start does not nudge every follower; starting one stays on the course page.
 *
 * Shown from the period's start to its end date (currentExamPeriod), not in the weeks after, while
 * the reconstructions are still open. Closing one is remembered in this browser only.
 */
export const ExamPrompt = () => {
    const { t } = useTranslation();
    const { user } = useUser();
    const { request } = useApi<HydraCollection<unknown>>();
    // Kept with the query it answers, so a stale answer never shows for other favourites.
    const [result, setResult] = useState<{ query: string; exams: Exam[] } | null>(null);
    // Read after mount: localStorage does not exist while rendering on the server.
    const [dismissed, setDismissed] = useState<number[] | null>(null);

    const current = useMemo(() => currentExamPeriod(), []);
    const courses = useMemo(() => user?.favoriteCourses ?? [], [user?.favoriteCourses]);
    const query = useMemo(() => {
        if (!current || courses.length === 0) {
            return null;
        }
        const params = new URLSearchParams({ academicYear: current.academicYear, period: current.period, itemsPerPage: '50' });
        courses.forEach((course) => params.append('course[]', `/api/courses/${course.id}`));
        return params.toString();
    }, [current, courses]);

    useEffect(() => {
        // Reading a browser-only list after hydration intentionally replaces the initial value.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setDismissed(readDismissed());
    }, []);

    useEffect(() => {
        if (query === null) {
            return;
        }

        let cancelled = false;
        request('GET', `/api/exams?${query}`).then((data) => {
            // A failed request just shows no prompt: it is a nudge, not something to report.
            if (!cancelled && data) {
                setResult({ query, exams: (data['hydra:member'] ?? []).map(convertToExam) });
            }
        });
        return () => { cancelled = true; };
    }, [query, request]);

    const exams = result !== null && result.query === query ? result.exams : [];
    const shown = dismissed === null
        ? []
        : exams.filter((exam) => exam.editable && exam.questionCount > 0 && !dismissed.includes(exam.id));
    if (!current || shown.length === 0) {
        return null;
    }

    const dismiss = (examId: number) => {
        const next = Array.from(new Set([...readDismissed(), examId]));
        writeDismissed(next);
        setDismissed(next);
    };

    return (
        <section aria-labelledby="exam-prompt-heading">
            <SectionHeader
                id="exam-prompt-heading"
                icon={<NotebookPen />}
                title={t('home.exam_prompt.title')}
                count={shown.length}
                description={t('home.exam_prompt.description')}
            />

            <ul className="vtk-list m-0 list-none p-0">
                {shown.map((exam) => {
                    const course = courses.find((candidate) => candidate.id === exam.courseId);
                    const courseName = courseTitle(course) || t('home.exam_prompt.course_fallback');
                    const examName = formatExamTitle(exam, t, {
                        courseSemesters: course?.semesters,
                        variant: 'standalone',
                    });

                    return (
                        // The close button sits outside the link: a button inside an anchor is invalid markup.
                        <li key={exam.id} className="group relative">
                            <Link
                                href={`/course/${exam.courseId}/exams/${exam.id}`}
                                className="flex min-h-12 items-center gap-3 px-4 py-2 pr-12 transition-colors hover:bg-surface-hover"
                            >
                                <NotebookPen aria-hidden="true" className="size-4 shrink-0 text-icon" />
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-body font-medium text-fg">{courseName}</span>
                                    <span className="block truncate text-caption text-fg-muted sm:hidden">
                                        {examName} · {t('home.exam_prompt.questions', { count: exam.questionCount })}
                                    </span>
                                </span>
                                <span className="hidden shrink-0 text-small text-fg-muted sm:inline">
                                    {examName} · {t('home.exam_prompt.questions', { count: exam.questionCount })}
                                </span>
                            </Link>
                            <button
                                type="button"
                                className="vtk-icon-button absolute inset-y-0 right-2 my-auto"
                                aria-label={t('home.exam_prompt.dismiss', { course: courseName })}
                                title={t('home.exam_prompt.dismiss', { course: courseName })}
                                onClick={() => dismiss(exam.id)}
                            >
                                <X className="size-4" aria-hidden="true" />
                            </button>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
};
