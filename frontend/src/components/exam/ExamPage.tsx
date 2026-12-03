'use client';

import { usePublishCurriculumLocation } from '@/components/curriculum/CurriculumLocationContext';
import ErrorPage from '@/components/error/ErrorPage';
import ExamEditor from '@/components/exam/ExamEditor';
import Loading from '@/components/loading/LoadingPage';
import CurriculumPageHeader from '@/components/ui/DynamicBreadcrumb';
import PageHead from '@/components/ui/PageHead';
import { useApi } from '@/hooks/useApi';
import { usePreloadedApi } from '@/components/ApiSeed';
import type { Course, Exam } from '@/types/entities';
import { apiEndpoints } from '@/utils/apiEndpoints';
import { convertToCourse, convertToExam } from '@/utils/convertToEntity';
import { courseTitle } from '@/utils/courseName';
import { examCalendarYear } from '@/utils/examPeriods';
import { Copy, Lock, NotebookPen, PencilLine } from 'lucide-react';
import Link from '@/components/ui/Link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * One exam reconstruction: course/{id}/exams/{examId}.
 */
export default function ExamPage() {
    const readPreloadedApi = usePreloadedApi();
    const params = useParams<{ id: string; examId: string }>();
    const courseId = Number(params.id);
    const examId = Number(params.examId);
    const courseEndpoint = apiEndpoints.course(courseId);
    const examEndpoint = apiEndpoints.exam(examId);
    const { t, i18n } = useTranslation();

    const [exam, setExam] = useState<Exam | null>(() => {
        const preloaded = readPreloadedApi(examEndpoint);
        return preloaded ? convertToExam(preloaded) : null;
    });
    const [course, setCourse] = useState<Course | null>(() => {
        const preloaded = readPreloadedApi(courseEndpoint);
        return preloaded ? convertToCourse(preloaded) : null;
    });
    const examApi = useApi();
    const courseApi = useApi();
    const requestExam = examApi.request;
    const requestCourse = courseApi.request;
    // Bumped when a moderator locks or reopens the exam while it is open here.
    const [examVersion, setExamVersion] = useState(0);
    const lastAccess = useRef<boolean | null>(null);

    useEffect(() => {
        lastAccess.current = null;
    }, [examId]);

    useEffect(() => {
        if (examVersion === 0 && exam?.id === examId) return;
        let cancelled = false;
        requestExam('GET', examEndpoint).then((data) => {
            if (!cancelled && data) {
                setExam(convertToExam(data));
            }
        });
        return () => { cancelled = true; };
    }, [exam?.id, examEndpoint, examId, examVersion, requestExam]);

    // The live connection learns about a lock or reopen first (the server reconnects everyone);
    // reload the exam then, so the lock line in the header follows.
    const handleAccessChange = useCallback((readOnly: boolean) => {
        if (lastAccess.current !== null && lastAccess.current !== readOnly) {
            setExamVersion((version) => version + 1);
        }
        lastAccess.current = readOnly;
    }, []);

    useEffect(() => {
        if (course?.id === courseId) return;
        let cancelled = false;
        requestCourse('GET', courseEndpoint).then((data) => {
            if (!cancelled && data) {
                setCourse(convertToCourse(data));
            }
        });
        return () => { cancelled = true; };
    }, [course?.id, courseEndpoint, courseId, requestCourse]);

    const activeExam = exam?.id === examId ? exam : null;
    const activeCourse = course?.id === courseId ? course : null;

    usePublishCurriculumLocation({ course: activeCourse ?? undefined });

    const courseName = courseTitle(activeCourse);
    const title = activeExam ? t(`exam.name.${activeExam.period}`, { year: examCalendarYear(activeExam.academicYear) }) : '';

    useEffect(() => {
        if (title && courseName) {
            document.title = `${title} · ${courseName} | Burgieclan`;
        }
    }, [title, courseName]);

    const error = examApi.error ?? courseApi.error;
    if (error) {
        return <ErrorPage status={error.status} detail={error.message} />;
    }
    // A reconstruction opened under another course's URL.
    if (activeExam && activeExam.courseId !== undefined && activeExam.courseId !== courseId) {
        return <ErrorPage status={404} />;
    }
    if (!activeExam || !activeCourse) {
        return (
            <>
                <CurriculumPageHeader />
                <Loading variant="exam" />
            </>
        );
    }

    const editableUntil = activeExam.editableUntil?.toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' });

    return (
        <>
        <CurriculumPageHeader />
        <div className="vtk-shell vtk-shell-narrow">
            <PageHead
                icon={NotebookPen}
                title={title}
                subtitle={
                    <Link href={`/course/${activeCourse.id}`} className="hover:text-fg hover:underline">{courseName}</Link>
                }
            >
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-small text-fg-secondary">
                    <span className="vtk-badge vtk-badge-muted tabular">{activeExam.academicYear}</span>
                    {activeExam.editable ? (
                        <span className="inline-flex items-center gap-2">
                            <PencilLine size={15} className="text-icon" aria-hidden="true" />
                            {t('exam.page.editable-until', { date: editableUntil })}
                        </span>
                    ) : (
                        <span className="inline-flex items-center gap-2">
                            <Lock size={15} className="text-icon" aria-hidden="true" />
                            {t('exam.page.locked')}
                        </span>
                    )}
                    {activeExam.copiedFromId !== undefined && (
                        <span className="inline-flex items-center gap-2">
                            <Copy size={15} className="text-icon" aria-hidden="true" />
                            <Link href={`/course/${activeCourse.id}/exams/${activeExam.copiedFromId}`} className="vtk-link">
                                {t('exam.page.copied-from')}
                            </Link>
                        </span>
                    )}
                </div>
            </PageHead>

            <p className="m-0 mt-6 max-w-[70ch] text-body text-fg-muted">
                {t('exam.page.intro')}
            </p>

            <div className="mt-5">
                <ExamEditor exam={activeExam} onAccessChange={handleAccessChange} />
            </div>

            <p className="vtk-help mt-6 max-w-[70ch]">{t('exam.page.privacy')}</p>
        </div>
        </>
    );
}
