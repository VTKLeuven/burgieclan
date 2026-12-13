'use client';

import { usePublishCurriculumLocation } from '@/components/curriculum/CurriculumLocationContext';
import ErrorPage from '@/components/error/ErrorPage';
import ExamEditor from '@/components/exam/ExamEditor';
import type { ExamPdfSource, GeneratedExamPdf } from '@/components/exam/examPdf';
import ExamPdfPreviewDialog from '@/components/exam/ExamPdfPreviewDialog';
import Loading from '@/components/loading/LoadingPage';
import CurriculumPageHeader from '@/components/ui/DynamicBreadcrumb';
import PageHead from '@/components/ui/PageHead';
import { useToast } from '@/components/ui/Toast';
import { useApi } from '@/hooks/useApi';
import { usePreloadedApi } from '@/components/ApiSeed';
import type { Course, Exam } from '@/types/entities';
import { apiEndpoints } from '@/utils/apiEndpoints';
import { convertToCourse, convertToExam } from '@/utils/convertToEntity';
import { courseTitle } from '@/utils/courseName';
import { examCalendarYear } from '@/utils/examPeriods';
import { Copy, Download, Eye, Loader, Lock, NotebookPen, PencilLine } from 'lucide-react';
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
    const { showToast } = useToast();
    const requestExam = examApi.request;
    const requestCourse = courseApi.request;
    // Bumped when a moderator locks or reopens the exam while it is open here.
    const [examVersion, setExamVersion] = useState(0);
    const [activeSittingLabel, setActiveSittingLabel] = useState<string | null>(null);
    const [savingPdf, setSavingPdf] = useState(false);
    const [previewOpen, setPreviewOpen] = useState(false);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [previewError, setPreviewError] = useState(false);
    const [previewPdf, setPreviewPdf] = useState<GeneratedExamPdf | null>(null);
    const exportSourceRef = useRef<(() => ExamPdfSource) | null>(null);
    const previewRequestId = useRef(0);
    const lastAccess = useRef<boolean | null>(null);
    const examEditableRef = useRef<boolean | null>(null);

    const registerExportSource = useCallback((getter: (() => ExamPdfSource) | null) => {
        exportSourceRef.current = getter;
    }, []);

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
    // reload the exam when access changes, or if the first live access disagrees with the seeded exam.
    const handleAccessChange = useCallback((readOnly: boolean) => {
        const disagreesWithSeed = lastAccess.current === null
            && examEditableRef.current !== null
            && readOnly !== !examEditableRef.current;
        if (disagreesWithSeed || (lastAccess.current !== null && lastAccess.current !== readOnly)) {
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
    useEffect(() => {
        examEditableRef.current = activeExam ? activeExam.editable : null;
    }, [activeExam]);

    usePublishCurriculumLocation({ course: activeCourse ?? undefined });

    const courseName = courseTitle(activeCourse);
    const title = activeExam ? t(`exam.name.${activeExam.period}`, { year: examCalendarYear(activeExam.academicYear) }) : '';
    const pageTitle = title && courseName ? `${title} · ${courseName} | Burgieclan` : '';

    useEffect(() => {
        if (pageTitle) {
            document.title = pageTitle;
        }
    }, [pageTitle]);

    const buildPdf = useCallback(async (): Promise<GeneratedExamPdf | null> => {
        if (!activeExam || !activeCourse) return null;
        // Commit any open inline title edit before capturing the live document.
        if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
        }
        const source: ExamPdfSource = exportSourceRef.current?.() ?? {
            content: activeExam.content,
            sittings: activeExam.sittings,
            activeSitting: null,
        };
        const { generateExamPdf } = await import('@/components/exam/examPdf');
        return generateExamPdf({
            examId: activeExam.id,
            title,
            courseName,
            courseCode: activeCourse.code,
            academicYear: activeExam.academicYear,
            source,
            labels: {
                question: t('exam.question.label'),
                questionsCount: (count) => t('exam.section.questions', { count }),
                pageOf: (page, total) => t('exam.pdf.page-of', { page, total }),
                empty: source.activeSitting
                    ? t('exam.sittings.empty', { label: source.activeSitting.label })
                    : t('exam.editor.empty'),
                imageRemoved: t('exam.images.removed'),
                imageUnavailable: t('exam.images.unavailable'),
            },
        });
    }, [activeExam, activeCourse, title, courseName, t]);

    const handlePreviewPdf = async () => {
        const requestId = ++previewRequestId.current;
        setPreviewOpen(true);
        setPreviewLoading(true);
        setPreviewError(false);
        setPreviewPdf(null);
        try {
            const generated = await buildPdf();
            if (previewRequestId.current !== requestId) return;
            if (!generated) {
                setPreviewError(true);
            } else {
                setPreviewPdf(generated);
            }
        } catch (err) {
            console.error('Failed to generate exam PDF preview:', err);
            if (previewRequestId.current === requestId) {
                setPreviewError(true);
            }
        } finally {
            if (previewRequestId.current === requestId) {
                setPreviewLoading(false);
            }
        }
    };

    const handleSavePdf = async () => {
        if (savingPdf) return;
        setSavingPdf(true);
        try {
            const generated = await buildPdf();
            if (!generated) return;
            const { downloadPdfBlob } = await import('@/components/exam/examPdf');
            downloadPdfBlob(generated.blob, generated.filename);
        } catch (err) {
            console.error('Failed to generate exam PDF:', err);
            showToast(t('exam.pdf.error'), 'error');
        } finally {
            setSavingPdf(false);
        }
    };

    const handleDownloadPreviewed = async () => {
        if (!previewPdf) return;
        const { downloadPdfBlob } = await import('@/components/exam/examPdf');
        downloadPdfBlob(previewPdf.blob, previewPdf.filename);
    };

    const handleClosePreview = () => {
        previewRequestId.current += 1;
        setPreviewOpen(false);
        setPreviewLoading(false);
        setPreviewPdf(null);
    };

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

    const editableUntil = activeExam.editableUntil?.toLocaleDateString(i18n.language, {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'Europe/Brussels',
    });
    const previewLabel = activeSittingLabel
        ? t('exam.pdf.preview-sitting', { label: activeSittingLabel })
        : t('exam.pdf.preview');
    const saveLabel = activeSittingLabel
        ? t('exam.pdf.save-sitting', { label: activeSittingLabel })
        : t('exam.pdf.save');
    const copiedFromName = activeExam.copiedFrom
        ? t(`exam.name.${activeExam.copiedFrom.period}`, { year: examCalendarYear(activeExam.copiedFrom.academicYear) })
        : null;
    const copiedFromLabel = copiedFromName
        ? t('exam.page.copied-from-named', { exam: copiedFromName })
        : t('exam.page.copied-from');

    return (
        <>
        <CurriculumPageHeader
            extraCrumbs={title ? [{ label: title }] : undefined}
            actions={
                <>
                    <button
                        type="button"
                        onClick={() => void handlePreviewPdf()}
                        className="vtk-button vtk-button-sm vtk-button-ghost"
                        title={previewLabel}
                        aria-label={previewLabel}
                    >
                        <Eye className="size-4" aria-hidden="true" />
                        <span className="hidden sm:inline">{t('exam.pdf.preview-short')}</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => void handleSavePdf()}
                        disabled={savingPdf}
                        className="vtk-button vtk-button-sm vtk-button-ghost"
                        title={saveLabel}
                        aria-label={saveLabel}
                    >
                        {savingPdf
                            ? <Loader className="size-4 animate-spin" aria-hidden="true" />
                            : <Download className="size-4" aria-hidden="true" />}
                        <span className="hidden sm:inline">{t('exam.pdf.save-short')}</span>
                    </button>
                </>
            }
        />
        <div className="vtk-shell vtk-shell-narrow">
            <PageHead
                icon={NotebookPen}
                title={title}
                subtitle={
                    <Link
                        href={`/course/${activeCourse.id}`}
                        className="hover:text-fg hover:underline print:text-fg-secondary print:no-underline"
                    >
                        {courseName}
                        {activeCourse.code && <span className="hidden print:inline"> ({activeCourse.code})</span>}
                    </Link>
                }
            >
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-small text-fg-secondary print:mt-2">
                    <span className="vtk-badge vtk-badge-muted tabular">{activeExam.academicYear}</span>
                    {activeSittingLabel && (
                        <span className="exam-chip exam-chip--day hidden print:inline-flex">
                            {activeSittingLabel}
                        </span>
                    )}
                    {activeExam.editable ? (
                        <span className="inline-flex items-center gap-2 print:hidden">
                            <PencilLine size={15} className="text-icon" aria-hidden="true" />
                            {t('exam.page.editable-until', { date: editableUntil })}
                        </span>
                    ) : (
                        <span className="inline-flex items-center gap-2 print:hidden">
                            <Lock size={15} className="text-icon" aria-hidden="true" />
                            {t('exam.page.locked')}
                        </span>
                    )}
                    {activeExam.copiedFromId !== undefined && (
                        <span className="inline-flex items-center gap-2 print:hidden">
                            <Copy size={15} className="text-icon" aria-hidden="true" />
                            <Link href={`/course/${activeCourse.id}/exams/${activeExam.copiedFromId}`} className="vtk-link">
                                {copiedFromLabel}
                            </Link>
                        </span>
                    )}
                </div>
            </PageHead>

            <p className="m-0 mt-6 max-w-[70ch] text-body text-fg-muted print:hidden">
                {activeExam.editable ? t('exam.page.intro') : t('exam.page.intro-locked')}
            </p>

            <div className="mt-5 print:mt-4 print:border-t print:border-border">
                <ExamEditor
                    exam={activeExam}
                    onAccessChange={handleAccessChange}
                    onActiveSittingChange={setActiveSittingLabel}
                    onExportSourceChange={registerExportSource}
                />
            </div>

            <p className="vtk-help mt-6 max-w-[70ch] print:hidden">
                {activeExam.editable ? t('exam.page.privacy') : t('exam.page.privacy-locked')}
            </p>
        </div>

        <ExamPdfPreviewDialog
            isOpen={previewOpen}
            onClose={handleClosePreview}
            loading={previewLoading}
            error={previewError}
            pdf={previewPdf}
            sittingLabel={activeSittingLabel}
            onDownload={() => void handleDownloadPreviewed()}
        />
        </>
    );
}
