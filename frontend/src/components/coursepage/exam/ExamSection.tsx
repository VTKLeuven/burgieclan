'use client';

import { usePreloadedApi } from '@/components/ApiSeed';
import CodeTabs, {
    codeTabs,
    defaultTabId,
    RelatedTabNote,
    tabIdFor,
} from '@/components/coursepage/CodeTabs';
import ExamWikiView, { generateSelectedExamsPdf } from '@/components/coursepage/exam/ExamWikiView';
import StartExamDialog from '@/components/coursepage/exam/StartExamDialog';
import type { GeneratedExamPdf } from '@/components/exam/examPdf';
import ExamPdfPreviewDialog from '@/components/exam/ExamPdfPreviewDialog';
import Loading, { RowsSkeleton } from '@/components/loading/LoadingPage';
import Collapse from '@/components/ui/Collapse';
import IconTile from '@/components/ui/IconTile';
import Link from '@/components/ui/Link';
import SectionHeader from '@/components/ui/SectionHeader';
import { useToast } from '@/components/ui/Toast';
import { apiGet, type HydraCollection, isErrorResponse, useApi } from '@/hooks/useApi';
import { cn } from '@/lib/utils';
import type { Course, Exam, ExamBundle } from '@/types/entities';
import { apiEndpoints } from '@/utils/apiEndpoints';
import { convertToCourse, convertToExam, convertToExamBundle } from '@/utils/convertToEntity';
import { courseTitle } from '@/utils/courseName';
import { type ExamSortOrder, type ExamViewMode, useCourseUiState } from '@/utils/courseUiState';
import { compareExamsNewestFirst, formatExamTitle } from '@/utils/examPeriods';
import {
    BookOpenText,
    CheckSquare,
    ChevronDown,
    ChevronRight,
    Download,
    Eye,
    List,
    Loader,
    Lock,
    NotebookPen,
    Plus,
    Square,
    X,
} from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

const EMPTY_SELECTION = new Set<number>();

interface LoadedCourseExams {
    reloadKey: number;
    exams: Exam[];
}

interface LoadedCourseBundle {
    reloadKey: number;
    bundle: ExamBundle;
}

function orderExams(exams: Exam[], sortOrder: ExamSortOrder): Exam[] {
    const copy = [...exams];
    copy.sort((a, b) =>
        sortOrder === 'newest'
            ? compareExamsNewestFirst(a, b)
            : compareExamsNewestFirst(b, a),
    );
    return copy;
}

export interface ExamSectionProps {
    course?: Course;
    courseId?: number;
}

/**
 * "Examens" on a course page: compact by-year grid, classic list, and zero-bloat expanded wiki
 * reader, with related course-code tabs, multi-select PDF export/preview, and session-persisted
 * view preferences.
 */
export default function ExamSection({ course, courseId: propCourseId }: ExamSectionProps) {
    const readPreloadedApi = usePreloadedApi();
    const { t } = useTranslation();
    const { showToast } = useToast();
    const panelId = useId();
    const sectionBodyId = useId();

    const baseCourseId = course?.id ?? propCourseId!;

    // Fall back to the preloaded course payload when mounted with only `courseId` so course title,
    // code, and related-course tabs already work seamlessly.
    const resolvedCourse = useMemo<Course | null>(() => {
        if (course) return course;
        const preloaded = readPreloadedApi(apiEndpoints.course(baseCourseId));
        return preloaded ? convertToCourse(preloaded) : null;
    }, [course, baseCourseId, readPreloadedApi]);

    const { state: uiState, patch: patchUiState } = useCourseUiState(baseCourseId);
    // Not remembered on purpose: coming back, the section is open again.
    const [isOpen, setIsOpen] = useState(true);
    const viewMode = uiState.examViewMode;

    const [reloadKey, setReloadKey] = useState(0);
    const [bundleRetryKey, setBundleRetryKey] = useState(0);
    const [starting, setStarting] = useState(false);

    const [examsByCourse, setExamsByCourse] = useState<Record<number, LoadedCourseExams>>({});
    const [examErrors, setExamErrors] = useState<Record<number, number>>({});

    const [bundlesByCourse, setBundlesByCourse] = useState<Record<number, LoadedCourseBundle>>({});
    const [bundleErrors, setBundleErrors] = useState<Record<number, string>>({});
    const bundlesRef = useRef(bundlesByCourse);
    useEffect(() => {
        bundlesRef.current = bundlesByCourse;
    }, [bundlesByCourse]);

    const [selection, setSelection] = useState<{ courseId: number; ids: Set<number> }>(() => ({
        courseId: baseCourseId,
        ids: new Set(),
    }));

    const [downloadingPdf, setDownloadingPdf] = useState(false);
    const [downloadingExamId, setDownloadingExamId] = useState<number | null>(null);
    const [previewOpen, setPreviewOpen] = useState(false);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [previewError, setPreviewError] = useState(false);
    const [previewPdf, setPreviewPdf] = useState<GeneratedExamPdf | null>(null);
    const previewRequestId = useRef(0);

    const examsApi = useApi<HydraCollection<unknown>>();
    const requestExams = examsApi.request;

    const preloadedOwnExamsRaw = readPreloadedApi(apiEndpoints.courseExams(baseCourseId)) as HydraCollection<unknown> | undefined;
    const preloadedOwnExams = useMemo(
        () => (preloadedOwnExamsRaw
            ? (preloadedOwnExamsRaw['hydra:member'] ?? []).map(convertToExam).sort(compareExamsNewestFirst)
            : null),
        [preloadedOwnExamsRaw],
    );

    const ownLoaded = examsByCourse[baseCourseId];
    const ownExams = ownLoaded ? ownLoaded.exams : preloadedOwnExams;

    const tabs = useMemo(
        () => (resolvedCourse ? codeTabs(resolvedCourse, 'exams', ownExams?.length ?? resolvedCourse.examCount ?? 0) : []),
        [resolvedCourse, ownExams?.length],
    );
    const tabbed = tabs.length > 1;
    const activeTab = useMemo(() => {
        if (!tabbed) return null;
        if (uiState.examTabId !== null) {
            const matched = tabs.find((tab) => tab.id === uiState.examTabId);
            if (matched) return matched;
        }
        // Avoid switching to a related code tab before this course's own exams have finished loading.
        if (ownExams === null) {
            return tabs[0];
        }
        const preferredId = defaultTabId(tabs);
        return tabs.find((tab) => tab.id === preferredId) ?? tabs[0];
    }, [tabbed, tabs, uiState.examTabId, ownExams]);

    const activeCourseId = activeTab ? activeTab.id : baseCourseId;
    const onRelatedTab = activeCourseId !== baseCourseId;
    const activeReloadKey = activeCourseId === baseCourseId ? reloadKey : 0;

    const activeCourseName = useMemo(() => {
        if (onRelatedTab && activeTab) {
            return courseTitle(activeTab.course) || activeTab.code;
        }
        return courseTitle(resolvedCourse) || resolvedCourse?.code || t('exam.section.title');
    }, [onRelatedTab, activeTab, resolvedCourse, t]);

    const activeCourseCode = useMemo(() => {
        if (onRelatedTab && activeTab) {
            return activeTab.course.code ?? activeTab.code;
        }
        return resolvedCourse?.code;
    }, [onRelatedTab, activeTab, resolvedCourse]);

    const activeCourseSemesters = useMemo(() => {
        if (onRelatedTab && activeTab) {
            return activeTab.course.semesters;
        }
        return resolvedCourse?.semesters;
    }, [onRelatedTab, activeTab, resolvedCourse]);

    const preloadedActiveExamsRaw = readPreloadedApi(apiEndpoints.courseExams(activeCourseId)) as HydraCollection<unknown> | undefined;
    const preloadedActiveExams = useMemo(
        () => (preloadedActiveExamsRaw
            ? (preloadedActiveExamsRaw['hydra:member'] ?? []).map(convertToExam).sort(compareExamsNewestFirst)
            : null),
        [preloadedActiveExamsRaw],
    );

    const activeExamsEntry = examsByCourse[activeCourseId];
    const activeExams = activeExamsEntry
        ? activeExamsEntry.exams
        : (activeReloadKey === 0 ? preloadedActiveExams : null);
    const activeExamsError = examErrors[activeCourseId] === activeReloadKey && activeExams === null;

    const preloadedActiveBundleRaw = readPreloadedApi(apiEndpoints.courseExamsBundle(activeCourseId));
    const preloadedActiveBundle = useMemo(
        () => (preloadedActiveBundleRaw ? convertToExamBundle(preloadedActiveBundleRaw) : null),
        [preloadedActiveBundleRaw],
    );

    const activeBundleEntry = bundlesByCourse[activeCourseId];
    const activeBundle = activeBundleEntry && activeBundleEntry.reloadKey === activeReloadKey
        ? activeBundleEntry.bundle
        : (activeReloadKey === 0 ? preloadedActiveBundle : null);
    const bundleErrorToken = `${activeReloadKey}:${bundleRetryKey}`;
    const activeBundleError = bundleErrors[activeCourseId] === bundleErrorToken && activeBundle === null;

    const selectedIds = useMemo(
        () => (selection.courseId === activeCourseId ? selection.ids : EMPTY_SELECTION),
        [selection, activeCourseId],
    );

    const handleReload = useCallback(() => {
        setReloadKey((current) => current + 1);
    }, []);

    // Fetch exam metadata list for the active course (and base course) when missing or reloaded.
    useEffect(() => {
        const current = examsByCourse[activeCourseId];
        if (current && current.reloadKey === activeReloadKey) return;
        if (activeReloadKey === 0 && preloadedActiveExams !== null) return;
        if (activeExamsError) return;

        let cancelled = false;
        const endpoint = apiEndpoints.courseExams(activeCourseId);
        requestExams('GET', endpoint).then((data) => {
            if (cancelled) return;
            if (data) {
                const list = (data['hydra:member'] ?? []).map(convertToExam).sort(compareExamsNewestFirst);
                setExamsByCourse((previous) => ({
                    ...previous,
                    [activeCourseId]: { reloadKey: activeReloadKey, exams: list },
                }));
            } else {
                setExamErrors((previous) => ({
                    ...previous,
                    [activeCourseId]: activeReloadKey,
                }));
            }
        });
        return () => { cancelled = true; };
    }, [activeCourseId, activeReloadKey, activeExamsError, examsByCourse, preloadedActiveExams, requestExams]);

    // Lazily fetch the full exam bundle ONLY when the Wiki view is open and active.
    useEffect(() => {
        if (!isOpen || viewMode !== 'wiki') return;
        if (activeExams === null || activeExams.length === 0) return;
        if (activeBundle !== null) return;
        if (activeBundleError) return;

        let cancelled = false;
        const endpoint = apiEndpoints.courseExamsBundle(activeCourseId);
        apiGet(endpoint).then((raw) => {
            if (cancelled) return;
            if (!raw || isErrorResponse(raw)) {
                setBundleErrors((previous) => ({
                    ...previous,
                    [activeCourseId]: bundleErrorToken,
                }));
                return;
            }
            const converted = convertToExamBundle(raw);
            setBundlesByCourse((previous) => ({
                ...previous,
                [activeCourseId]: { reloadKey: activeReloadKey, bundle: converted },
            }));
        }).catch(() => {
            if (!cancelled) {
                setBundleErrors((previous) => ({
                    ...previous,
                    [activeCourseId]: bundleErrorToken,
                }));
            }
        });
        return () => { cancelled = true; };
    }, [
        isOpen,
        viewMode,
        activeCourseId,
        activeExams,
        activeBundle,
        activeBundleError,
        activeReloadKey,
        bundleErrorToken,
    ]);

    const handleSelectTab = useCallback(
        (id: number) => {
            patchUiState({ examTabId: id });
            setSelection({ courseId: id, ids: new Set() });
        },
        [patchUiState],
    );

    const handleViewModeChange = useCallback(
        (mode: ExamViewMode) => {
            patchUiState({ examViewMode: mode });
        },
        [patchUiState],
    );

    const toggleSelect = useCallback(
        (examId: number) => {
            setSelection((previous) => {
                const base = previous.courseId === activeCourseId ? previous.ids : EMPTY_SELECTION;
                const next = new Set(base);
                if (next.has(examId)) next.delete(examId);
                else next.add(examId);
                return { courseId: activeCourseId, ids: next };
            });
        },
        [activeCourseId],
    );

    const allSelected = Boolean(
        activeExams && activeExams.length > 0 && activeExams.every((exam) => selectedIds.has(exam.id)),
    );

    const toggleSelectAll = useCallback(() => {
        if (!activeExams) return;
        setSelection({
            courseId: activeCourseId,
            ids: allSelected ? new Set() : new Set(activeExams.map((exam) => exam.id)),
        });
    }, [activeCourseId, activeExams, allSelected]);

    const clearSelection = useCallback(() => {
        setSelection({ courseId: activeCourseId, ids: new Set() });
    }, [activeCourseId]);

    /**
     * Resolves full exam content + preloaded image links for `targetIds`, reusing an already
     * cached course bundle when present, or fetching only the needed exams on demand.
     */
    const resolvePdfBundle = useCallback(
        async (targetIds: number[]): Promise<ExamBundle | null> => {
            const cachedEntry = bundlesRef.current[activeCourseId];
            const reusableBundle = cachedEntry && cachedEntry.reloadKey === activeReloadKey
                ? cachedEntry.bundle
                : (activeReloadKey === 0 ? preloadedActiveBundle : null);
            if (reusableBundle) {
                const byId = new Map(reusableBundle.exams.map((exam) => [exam.id, exam]));
                if (targetIds.every((id) => byId.has(id))) {
                    return reusableBundle;
                }
            }

            const isFullCourseRequest = activeExams !== null && targetIds.length >= activeExams.length;
            const endpoint = isFullCourseRequest
                ? apiEndpoints.courseExamsBundle(activeCourseId)
                : apiEndpoints.courseExamsBundle(activeCourseId, targetIds);

            const raw = await apiGet(endpoint);
            if (!raw || isErrorResponse(raw)) {
                return null;
            }
            const converted = convertToExamBundle(raw);
            if (isFullCourseRequest) {
                setBundlesByCourse((previous) => ({
                    ...previous,
                    [activeCourseId]: { reloadKey: activeReloadKey, bundle: converted },
                }));
            }
            return converted;
        },
        [activeCourseId, activeExams, activeReloadKey, preloadedActiveBundle],
    );

    const buildPdfForIds = useCallback(
        async (targetIds: number[]): Promise<GeneratedExamPdf | null> => {
            if (targetIds.length === 0) return null;
            const bundle = await resolvePdfBundle(targetIds);
            if (!bundle) return null;

            const wanted = new Set(targetIds);
            const sortOrder: ExamSortOrder = viewMode === 'wiki' ? uiState.examSort : 'newest';
            const orderedExams = orderExams(
                bundle.exams.filter((exam) => wanted.has(exam.id)),
                sortOrder,
            );
            return generateSelectedExamsPdf({
                exams: orderedExams,
                siblingExams: activeExams ?? bundle.exams,
                images: bundle.images,
                courseName: activeCourseName,
                courseCode: activeCourseCode,
                courseSemesters: activeCourseSemesters,
                t,
            });
        },
        [resolvePdfBundle, viewMode, uiState.examSort, activeExams, activeCourseName, activeCourseCode, activeCourseSemesters, t],
    );

    const targetIdsForExport = useCallback((): number[] => {
        if (!activeExams || activeExams.length === 0) return [];
        if (selectedIds.size > 0) {
            return activeExams.filter((exam) => selectedIds.has(exam.id)).map((exam) => exam.id);
        }
        return activeExams.map((exam) => exam.id);
    }, [activeExams, selectedIds]);

    const handlePreviewPdf = async () => {
        const ids = targetIdsForExport();
        if (ids.length === 0) return;

        const requestId = ++previewRequestId.current;
        setPreviewOpen(true);
        setPreviewLoading(true);
        setPreviewError(false);
        setPreviewPdf(null);
        try {
            const generated = await buildPdfForIds(ids);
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

    const handleDownloadPdf = async () => {
        const ids = targetIdsForExport();
        if (ids.length === 0 || downloadingPdf) return;
        setDownloadingPdf(true);
        try {
            const generated = await buildPdfForIds(ids);
            if (!generated) {
                showToast(t('exam.pdf.error'), 'error');
                return;
            }
            const { downloadPdfBlob } = await import('@/components/exam/examPdf');
            downloadPdfBlob(generated.blob, generated.filename);
        } catch (err) {
            console.error('Failed to generate exam PDF:', err);
            showToast(t('exam.pdf.error'), 'error');
        } finally {
            setDownloadingPdf(false);
        }
    };

    const handleDownloadSingleExam = async (exam: Exam) => {
        if (downloadingExamId !== null) return;
        setDownloadingExamId(exam.id);
        try {
            const generated = await buildPdfForIds([exam.id]);
            if (!generated) {
                showToast(t('exam.pdf.error'), 'error');
                return;
            }
            const { downloadPdfBlob } = await import('@/components/exam/examPdf');
            downloadPdfBlob(generated.blob, generated.filename);
        } catch (err) {
            console.error('Failed to generate single exam PDF:', err);
            showToast(t('exam.pdf.error'), 'error');
        } finally {
            setDownloadingExamId(null);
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

    const hasExams = activeExams !== null && activeExams.length > 0;
    const selectedCount = selectedIds.size;
    const mostQuestions = Math.max(1, ...(activeExams ?? []).map((exam) => exam.questionCount));
    const previewLabel = selectedCount > 0
        ? t('exam.pdf.preview-selected', { count: selectedCount })
        : t('exam.pdf.preview-all');
    const downloadLabel = selectedCount > 0
        ? t('exam.pdf.download-selected', { count: selectedCount })
        : t('exam.pdf.download-all');

    let body;
    if (activeExams === null && !activeExamsError) {
        body = onRelatedTab
            ? <RowsSkeleton rows={Math.min(Math.max(activeTab?.count ?? 2, 2), 5)} className="skeleton-in" />
            : <Loading compact />;
    } else if (activeExamsError) {
        body = <p className="vtk-error-text">{t('exam.section.error')}</p>;
    } else if (activeExams !== null && activeExams.length === 0) {
        body = <div className="vtk-panel vtk-empty">{t('exam.section.empty')}</div>;
    } else if (activeExams !== null) {
        body = (
            <>
                {/* Compact toolbar: view switcher + multi-select controls */}
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div
                        className="vtk-tabs max-w-full overflow-x-auto"
                        role="tablist"
                        aria-label={t('exam.view.label')}
                    >
                        <button
                            type="button"
                            role="tab"
                            aria-selected={viewMode === 'list'}
                            onClick={() => handleViewModeChange('list')}
                            className="vtk-tab shrink-0"
                        >
                            <List className="size-3.5" aria-hidden="true" />
                            {t('exam.view.list')}
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={viewMode === 'wiki'}
                            onClick={() => handleViewModeChange('wiki')}
                            className="vtk-tab shrink-0"
                        >
                            <BookOpenText className="size-3.5" aria-hidden="true" />
                            {t('exam.view.wiki')}
                        </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                        <button
                            type="button"
                            onClick={toggleSelectAll}
                            className="vtk-button vtk-button-sm vtk-button-ghost"
                        >
                            {allSelected
                                ? <CheckSquare className="size-3.5" aria-hidden="true" />
                                : <Square className="size-3.5" aria-hidden="true" />}
                            {allSelected ? t('exam.selection.deselect-all') : t('exam.selection.select-all')}
                        </button>

                        {selectedCount > 0 && (
                            <div className="inline-flex flex-wrap items-center gap-1.5 rounded-control border border-info-border bg-info-bg px-2.5 py-1 text-caption text-info-text">
                                <span className="font-medium tabular">
                                    {t('exam.selection.count', { count: selectedCount })}
                                </span>
                                <span className="text-info-border" aria-hidden="true">|</span>
                                <button
                                    type="button"
                                    onClick={() => void handlePreviewPdf()}
                                    className="inline-flex cursor-pointer items-center gap-1 font-medium text-info-text hover:underline"
                                >
                                    <Eye className="size-3.5" aria-hidden="true" />
                                    {t('exam.pdf.preview-short')}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => void handleDownloadPdf()}
                                    disabled={downloadingPdf}
                                    className="inline-flex cursor-pointer items-center gap-1 font-medium text-info-text hover:underline disabled:opacity-50"
                                >
                                    {downloadingPdf
                                        ? <Loader className="size-3.5 animate-spin" aria-hidden="true" />
                                        : <Download className="size-3.5" aria-hidden="true" />}
                                    {t('exam.pdf.save-short')}
                                </button>
                                <button
                                    type="button"
                                    onClick={clearSelection}
                                    aria-label={t('exam.selection.clear')}
                                    title={t('exam.selection.clear')}
                                    className="inline-grid size-5 cursor-pointer place-items-center rounded text-info-text hover:bg-info-border/40"
                                >
                                    <X className="size-3.5" aria-hidden="true" />
                                </button>
                            </div>
                        )}
                    </div>
                </div>

                {viewMode === 'list' && (
                    <ul className="vtk-list m-0 list-none p-0">
                        {activeExams.map((exam, index) => {
                            const isSelected = selectedIds.has(exam.id);
                            const examTitle = formatExamTitle(exam, t, {
                                courseSemesters: activeCourseSemesters,
                                siblingExams: activeExams,
                                variant: 'compact',
                            });
                            const isDownloadingThis = downloadingExamId === exam.id;

                            return (
                                <li
                                    key={exam.id}
                                    className={cn(
                                        'group/row flex min-h-12 items-center gap-3 px-4 py-2 transition-colors',
                                        isSelected ? 'bg-surface-selected' : 'hover:bg-surface-hover',
                                    )}
                                >
                                    <label className="relative flex size-7 shrink-0 cursor-pointer items-center justify-center">
                                        {/* The latest exam in yellow: the one that is asked about most. */}
                                        <IconTile
                                            tone={index === 0 ? 'yellow' : 'soft'}
                                            className={
                                                selectedCount > 0 || isSelected
                                                    ? 'opacity-0'
                                                    : 'hide-on-hover [@media(hover:none)]:opacity-0'
                                            }
                                        >
                                            <NotebookPen />
                                        </IconTile>
                                        <input
                                            type="checkbox"
                                            checked={isSelected}
                                            onChange={() => toggleSelect(exam.id)}
                                            aria-label={t('exam.selection.select-exam', { exam: examTitle })}
                                            className={cn(
                                                'absolute inset-0 m-auto size-4 cursor-pointer rounded accent-sky-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                                                selectedCount > 0 || isSelected ? 'opacity-100' : 'reveal-on-hover',
                                            )}
                                        />
                                    </label>

                                    <Link
                                        href={`/course/${activeCourseId}/exams/${exam.id}`}
                                        className="flex min-w-0 flex-1 items-center gap-3 py-0.5"
                                    >
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-body font-medium text-fg">
                                                {examTitle}
                                            </span>
                                            <span className="block truncate text-caption text-fg-muted tabular sm:hidden">
                                                {t('exam.section.questions', { count: exam.questionCount })}
                                            </span>
                                        </span>
                                        {/* How much is in it, next to the others; the number beside it says it in words. */}
                                        <span className="hidden h-2 w-32 shrink-0 overflow-hidden rounded-full bg-tile-soft md:block" aria-hidden="true">
                                            <span
                                                className={cn('block h-full rounded-full', index === 0 ? 'bg-tile-yellow' : 'bg-tile-soft-mark')}
                                                style={{ width: `${(exam.questionCount / mostQuestions) * 100}%` }}
                                            />
                                        </span>
                                        <span className="hidden w-20 shrink-0 text-right text-small text-fg-muted tabular sm:inline">
                                            {t('exam.section.questions', { count: exam.questionCount })}
                                        </span>
                                        {exam.editable ? (
                                            <span className="vtk-badge vtk-badge-success shrink-0">
                                                {t('exam.section.open')}
                                            </span>
                                        ) : (
                                            <Lock
                                                className="size-3.5 shrink-0 text-fg-placeholder"
                                                aria-label={t('exam.section.locked')}
                                            />
                                        )}
                                    </Link>

                                    <button
                                        type="button"
                                        onClick={() => void handleDownloadSingleExam(exam)}
                                        disabled={isDownloadingThis}
                                        title={t('exam.pdf.download-one', { exam: examTitle })}
                                        aria-label={t('exam.pdf.download-one', { exam: examTitle })}
                                        className={cn(
                                            'vtk-icon-button shrink-0',
                                            isDownloadingThis ? 'opacity-100' : 'reveal-on-hover',
                                        )}
                                    >
                                        {isDownloadingThis
                                            ? <Loader className="size-4 animate-spin" aria-hidden="true" />
                                            : <Download className="size-4" aria-hidden="true" />}
                                    </button>

                                    <Link
                                        href={`/course/${activeCourseId}/exams/${exam.id}`}
                                        aria-hidden="true"
                                        tabIndex={-1}
                                        className="shrink-0 text-fg-placeholder transition-colors group-hover/row:text-icon"
                                    >
                                        <ChevronRight className="size-4" />
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                )}

                {viewMode === 'wiki' && (
                    <ExamWikiView
                        key={activeCourseId}
                        courseId={activeCourseId}
                        courseName={activeCourseName}
                        courseCode={activeCourseCode}
                        courseSemesters={activeCourseSemesters}
                        examsMeta={activeExams}
                        bundle={activeBundle}
                        loading={activeBundle === null && !activeBundleError}
                        error={activeBundleError}
                        onRetry={() => setBundleRetryKey((current) => current + 1)}
                        sortOrder={uiState.examSort}
                        onSortOrderChange={(order) => patchUiState({ examSort: order })}
                        selectedIds={selectedIds}
                        onToggleSelect={toggleSelect}
                    />
                )}
            </>
        );
    }

    return (
        <section aria-labelledby="exams-heading">
            <SectionHeader
                id="exams-heading"
                icon={<NotebookPen />}
                tile
                title={
                    <button
                        type="button"
                        onClick={() => setIsOpen(!isOpen)}
                        aria-expanded={isOpen}
                        aria-controls={sectionBodyId}
                        className="inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-xs text-left hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    >
                        <ChevronDown
                            className={cn(
                                'size-4 shrink-0 text-fg-muted transition-transform duration-200',
                                !isOpen && '-rotate-90',
                            )}
                            aria-hidden="true"
                        />
                        <span className="truncate">{t('exam.section.title')}</span>
                    </button>
                }
                count={ownExams?.length}
                description={isOpen ? t('exam.section.description') : undefined}
                action={
                    <div className="flex items-center gap-1.5">
                        {hasExams && (
                            <>
                                <button
                                    type="button"
                                    onClick={() => void handlePreviewPdf()}
                                    className="vtk-icon-button"
                                    title={previewLabel}
                                    aria-label={previewLabel}
                                >
                                    <Eye className="size-4" aria-hidden="true" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => void handleDownloadPdf()}
                                    disabled={downloadingPdf}
                                    className="vtk-button vtk-button-sm"
                                    title={downloadLabel}
                                    aria-label={downloadLabel}
                                >
                                    {downloadingPdf
                                        ? <Loader className="size-4 animate-spin" aria-hidden="true" />
                                        : <Download className="size-4" aria-hidden="true" />}
                                    <span className="hidden sm:inline">
                                        {selectedCount > 0
                                            ? `${t('exam.pdf.save-short')} (${selectedCount})`
                                            : t('exam.pdf.save-short')}
                                    </span>
                                </button>
                            </>
                        )}
                        {!onRelatedTab && (
                            <button
                                type="button"
                                className="vtk-button vtk-button-sm"
                                onClick={() => setStarting(true)}
                                disabled={ownExams === null}
                                title={t('exam.section.start')}
                                aria-label={t('exam.section.start')}
                            >
                                <Plus className="size-4" aria-hidden="true" />
                                <span className={hasExams ? 'hidden sm:inline' : undefined}>{t('exam.section.start')}</span>
                            </button>
                        )}
                    </div>
                }
            />

            <Collapse open={isOpen} id={sectionBodyId}>
                {tabbed && activeTab ? (
                    <>
                        <CodeTabs
                            tabs={tabs}
                            activeId={activeTab.id}
                            onSelect={handleSelectTab}
                            kind="exams"
                            panelId={panelId}
                        />
                        <div
                            key={activeTab.id}
                            id={panelId}
                            role="tabpanel"
                            aria-labelledby={tabIdFor(panelId, activeTab.id)}
                            className="page-in"
                        >
                            <RelatedTabNote tab={activeTab} hash="#exams-heading" />
                            {body}
                        </div>
                    </>
                ) : body}
            </Collapse>

            {ownExams !== null && (
                <StartExamDialog
                    isOpen={starting}
                    onClose={() => setStarting(false)}
                    courseId={baseCourseId}
                    courseSemesters={resolvedCourse?.semesters}
                    exams={ownExams}
                    onReload={handleReload}
                />
            )}

            <ExamPdfPreviewDialog
                isOpen={previewOpen}
                onClose={handleClosePreview}
                loading={previewLoading}
                error={previewError}
                pdf={previewPdf}
                onDownload={() => void handleDownloadPreviewed()}
            />
        </section>
    );
}
