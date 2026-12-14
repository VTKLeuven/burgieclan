'use client'

import { usePreloadedApi } from '@/components/ApiSeed';
import StartExamDialog from '@/components/coursepage/exam/StartExamDialog';
import Loading from '@/components/loading/LoadingPage';
import { type HydraCollection, useApi } from '@/hooks/useApi';
import type { Exam } from '@/types/entities';
import { convertToExam } from '@/utils/convertToEntity';
import { compareExamsNewestFirst, examCalendarYear } from '@/utils/examPeriods';
import SectionHeader from '@/components/ui/SectionHeader';
import { ChevronRight, Lock, NotebookPen, Plus } from 'lucide-react';
import Link from '@/components/ui/Link';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiEndpoints } from '@/utils/apiEndpoints';

/**
 * "Examens" on a course page: the exam reconstructions of this course, newest first, and the
 * button to start one. There is one per academic year and exam period.
 */
export default function ExamSection({ courseId }: { courseId: number }) {
    const readPreloadedApi = usePreloadedApi();
    const { t } = useTranslation();
    const endpoint = apiEndpoints.courseExams(courseId);
    const [loaded, setLoaded] = useState<{ courseId: number; reloadKey: number; exams: Exam[] } | null>(() => {
        const preloaded = readPreloadedApi(endpoint) as HydraCollection<unknown> | undefined;
        if (!preloaded) return null;
        return {
            courseId,
            reloadKey: 0,
            exams: (preloaded['hydra:member'] ?? []).map(convertToExam).sort(compareExamsNewestFirst),
        };
    });
    const [reloadKey, setReloadKey] = useState(0);
    const [starting, setStarting] = useState(false);
    const { request, error } = useApi<HydraCollection<unknown>>();

    const handleReload = useCallback(() => {
        setReloadKey((current) => current + 1);
    }, []);

    useEffect(() => {
        if (loaded?.courseId === courseId && loaded.reloadKey === reloadKey) return;
        let cancelled = false;
        request('GET', endpoint).then((data) => {
            // On failure `error` is set and the list stays unknown rather than "empty".
            if (!cancelled && data) {
                setLoaded({
                    courseId,
                    reloadKey,
                    exams: (data['hydra:member'] ?? []).map(convertToExam).sort(compareExamsNewestFirst),
                });
            }
        });
        return () => { cancelled = true; };
    }, [courseId, endpoint, loaded?.courseId, loaded?.reloadKey, reloadKey, request]);

    const exams = loaded?.courseId === courseId ? loaded.exams : null;

    return (
        <section aria-labelledby="exams-heading">
            <SectionHeader
                id="exams-heading"
                icon={<NotebookPen />}
                title={t('exam.section.title')}
                count={exams?.length}
                description={t('exam.section.description')}
                action={
                    <button
                        type="button"
                        className="vtk-button vtk-button-sm"
                        onClick={() => setStarting(true)}
                        disabled={exams === null}
                    >
                        <Plus className="size-4" aria-hidden="true" />
                        {t('exam.section.start')}
                    </button>
                }
            />

            {exams === null && !error && <Loading compact />}
            {error && <p className="vtk-error-text">{t('exam.section.error')}</p>}
            {exams !== null && exams.length === 0 && (
                <div className="vtk-panel vtk-empty">{t('exam.section.empty')}</div>
            )}

            {exams !== null && exams.length > 0 && (
                <ul className="vtk-list m-0 list-none p-0">
                    {exams.map((exam) => (
                        <li key={exam.id}>
                            <Link href={`/course/${courseId}/exams/${exam.id}`} className="vtk-list-row group">
                                <NotebookPen className="size-4 shrink-0 text-icon" aria-hidden="true" />
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-body font-medium text-fg">
                                        {t(`exam.name.${exam.period}`, { year: examCalendarYear(exam.academicYear) })}
                                    </span>
                                    <span className="block truncate text-caption text-fg-muted tabular sm:hidden">
                                        {t('exam.section.questions', { count: exam.questionCount })}
                                    </span>
                                </span>
                                <span className="hidden shrink-0 text-small text-fg-muted tabular sm:inline">
                                    {t('exam.section.questions', { count: exam.questionCount })}
                                </span>
                                {exam.editable ? (
                                    <span className="vtk-badge vtk-badge-success shrink-0">{t('exam.section.open')}</span>
                                ) : (
                                    <span className="vtk-badge vtk-badge-muted shrink-0">
                                        <Lock className="size-3" aria-hidden="true" />
                                        {t('exam.section.locked')}
                                    </span>
                                )}
                                <ChevronRight className="size-4 shrink-0 text-fg-placeholder transition-colors group-hover:text-icon" aria-hidden="true" />
                            </Link>
                        </li>
                    ))}
                </ul>
            )}

            {exams !== null && (
                <StartExamDialog
                    isOpen={starting}
                    onClose={() => setStarting(false)}
                    courseId={courseId}
                    exams={exams}
                    onReload={handleReload}
                />
            )}
        </section>
    );
}
