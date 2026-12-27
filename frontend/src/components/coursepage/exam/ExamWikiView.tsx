'use client';

import { usePreloadedApi } from '@/components/ApiSeed';
import { usePublishCurriculumLocation } from '@/components/curriculum/CurriculumLocationContext';
import ErrorPage from '@/components/error/ErrorPage';
import ExamJsonRenderer from '@/components/exam/ExamJsonRenderer';
import type { GeneratedExamPdf } from '@/components/exam/examPdf';
import ExamPdfPreviewDialog from '@/components/exam/ExamPdfPreviewDialog';
import type { ResolvedExamReference } from '@/components/exam/examReferences';
import Loading, { Bone } from '@/components/loading/LoadingPage';
import CurriculumPageHeader from '@/components/ui/DynamicBreadcrumb';
import Link, { localizedHref } from '@/components/ui/Link';
import PageHead from '@/components/ui/PageHead';
import { useToast } from '@/components/ui/Toast';
import { type HydraCollection, useApi } from '@/hooks/useApi';
import { cn } from '@/lib/utils';
import type { Course, Exam, ExamBundle, ExamBundleImage } from '@/types/entities';
import { apiEndpoints } from '@/utils/apiEndpoints';
import { convertToCourse, convertToExam, convertToExamBundle } from '@/utils/convertToEntity';
import { courseTitle } from '@/utils/courseName';
import { type ExamSortOrder, useCourseUiState } from '@/utils/courseUiState';
import { compareExamsNewestFirst, formatExamTitle } from '@/utils/examPeriods';
import type { JSONContent } from '@tiptap/react';
import type { TFunction } from 'i18next';
import {
    ArrowUpRight,
    CheckSquare,
    Download,
    Eye,
    Loader,
    NotebookPen,
    RotateCcw,
    Search,
    Square,
    X,
} from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

function normalizeForSearch(value: string): string {
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/**
 * Extracts all searchable text from a TipTap JSON node, including question titles and LaTeX
 * formulas, so students can filter by mathematical terms as well as prose.
 */
function extractSearchableText(node: JSONContent | null | undefined): string {
    if (!node) return '';
    if (node.type === 'text') {
        return typeof node.text === 'string' ? node.text : '';
    }
    if (node.type === 'inlineMath' || node.type === 'blockMath') {
        return typeof node.attrs?.latex === 'string' ? node.attrs.latex : '';
    }
    if (node.type === 'hardBreak') {
        return ' ';
    }

    const parts: string[] = [];
    if (node.type === 'examQuestion' && typeof node.attrs?.title === 'string') {
        const title = node.attrs.title.trim();
        if (title !== '') parts.push(title);
    }
    if (Array.isArray(node.content)) {
        for (const child of node.content) {
            const text = extractSearchableText(child);
            if (text !== '') parts.push(text);
        }
    }
    return parts.join(' ');
}

function sortExamsByOrder(exams: Exam[], sortOrder: ExamSortOrder): Exam[] {
    const copy = [...exams];
    copy.sort((a, b) =>
        sortOrder === 'newest'
            ? compareExamsNewestFirst(a, b)
            : compareExamsNewestFirst(b, a),
    );
    return copy;
}

function scrollAndHighlightElement(domId: string, block: ScrollLogicalPosition = 'start'): boolean {
    const element = document.getElementById(domId);
    if (!element) return false;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    element.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block });

    if (!reducedMotion && typeof element.animate === 'function') {
        element.animate(
            [
                { boxShadow: 'inset 0 0 0 2px var(--color-focus)' },
                { boxShadow: 'inset 0 0 0 2px var(--color-focus)', offset: 0.65 },
                { boxShadow: 'inset 0 0 0 2px transparent' },
            ],
            { duration: 2200, easing: 'ease-out' },
        );
    }
    return true;
}

/**
 * Generates a PDF for one or more exams: uses the single-exam layout when exactly one exam is
 * selected, and the multi-exam LaTeX bundle layout (reusing preloaded batch images) otherwise.
 */
export async function generateSelectedExamsPdf({
    exams,
    siblingExams,
    images,
    courseName,
    courseCode,
    courseSemesters,
    t,
}: {
    exams: Exam[];
    /** Full exam list of the course so a subset still knows whether Sem 1 / Sem 2 disambiguation applies. */
    siblingExams?: Exam[];
    images?: Record<string, ExamBundleImage>;
    courseName: string;
    courseCode?: string;
    courseSemesters?: string[];
    t: TFunction;
}): Promise<GeneratedExamPdf | null> {
    if (exams.length === 0) return null;

    const { generateExamPdf, generateExamBundlePdf } = await import('@/components/exam/examPdf');
    const baseLabels = {
        question: t('exam.question.label'),
        questionsCount: (count: number) => t('exam.section.questions', { count }),
        pageOf: (page: number, total: number) => t('exam.pdf.page-of', { page, total }),
        empty: t('exam.editor.empty'),
        imageRemoved: t('exam.images.removed'),
        imageUnavailable: t('exam.images.unavailable'),
    };

    const titleContext = {
        courseSemesters,
        siblingExams: siblingExams ?? exams,
    };

    if (exams.length === 1) {
        const exam = exams[0];
        const title = formatExamTitle(exam, t, { ...titleContext, variant: 'standalone' });
        return generateExamPdf({
            examId: exam.id,
            title,
            courseName,
            courseCode,
            academicYear: exam.academicYear,
            source: {
                content: exam.content,
                sittings: exam.sittings,
                activeSitting: null,
            },
            labels: baseLabels,
        });
    }

    return generateExamBundlePdf({
        courseName,
        courseCode,
        preloadedImages: images,
        items: exams.map((exam) => ({
            examId: exam.id,
            title: formatExamTitle(exam, t, { ...titleContext, variant: 'compact' }),
            academicYear: exam.academicYear,
            source: {
                content: exam.content,
                sittings: exam.sittings,
                activeSitting: null,
            },
        })),
        labels: {
            ...baseLabels,
            examsCount: (count: number) => t('exam.pdf.exams-count', { count }),
            contentsHeading: t('exam.pdf.contents'),
        },
    });
}

interface IndexedExam {
    exam: Exam;
    title: string;
    metaText: string;
    questions: Array<{ number: number; text: string }>;
    freeText: string;
}

interface FilteredExamEntry {
    exam: Exam;
    title: string;
    mode: 'full' | 'subset';
    matchedQuestions: number[];
    totalQuestions: number;
}

function WikiSheetSkeleton({ count }: { count: number }) {
    const sections = Math.min(Math.max(count, 2), 3);
    return (
        <div
            role="status"
            aria-busy="true"
            className="skeleton-in divide-y divide-border rounded-card border border-border-raised bg-surface-raised"
        >
            <span className="sr-only">Loading…</span>
            {Array.from({ length: sections }, (_, sectionIndex) => (
                <div key={sectionIndex}>
                    <div className="flex items-center justify-between gap-3 border-b border-border/70 bg-surface-muted/60 px-4 py-2.5">
                        <div className="flex items-center gap-2.5">
                            <Bone className="size-4 rounded-[4px]" />
                            <Bone className="h-4 w-44" />
                            <Bone className="h-3.5 w-24" />
                        </div>
                        <Bone className="h-3.5 w-16" />
                    </div>
                    <div className="divide-y divide-border">
                        {Array.from({ length: 2 }, (_, qIndex) => (
                            <div key={qIndex} className="space-y-2 px-4 py-3.5">
                                <Bone className="h-4 w-24" />
                                <Bone className="h-3.5 w-11/12" />
                                <Bone className="h-3.5 w-3/4" />
                            </div>
                        ))}
                    </div>
                </div>
            ))}
        </div>
    );
}

export interface ExamWikiViewProps {
    courseId: number;
    courseName?: string;
    courseCode?: string;
    courseSemesters?: string[];
    examsMeta: Exam[];
    bundle: ExamBundle | null;
    loading: boolean;
    error: boolean;
    onRetry: () => void;
    sortOrder: ExamSortOrder;
    onSortOrderChange: (order: ExamSortOrder) => void;
    selectedIds: Set<number>;
    onToggleSelect: (id: number) => void;
    fullPage?: boolean;
}

/**
 * Zero-bloat continuous wiki reader showing all exam reconstructions of a course in a single
 * document sheet with instant keyword filtering, newest/oldest chronological toggle, year
 * quick-jump pills, and smooth in-page cross-exam reference navigation.
 */
export default function ExamWikiView({
    courseId,
    courseName,
    courseCode,
    courseSemesters,
    examsMeta,
    bundle,
    loading,
    error,
    onRetry,
    sortOrder,
    onSortOrderChange,
    selectedIds,
    onToggleSelect,
    fullPage = false,
}: ExamWikiViewProps) {
    const { t, i18n } = useTranslation();
    const router = useRouter();
    const [filterQuery, setFilterQuery] = useState('');
    const [expandedFilteredIds, setExpandedFilteredIds] = useState<Set<number>>(() => new Set());
    const [pendingJump, setPendingJump] = useState<{ examId: number; questionNumber?: number } | null>(null);
    const handledHashCourseRef = useRef<number | null>(null);

    const rendererLabels = useMemo(
        () => ({
            question: t('exam.question.label'),
            empty: t('exam.editor.empty'),
            imageRemoved: t('exam.images.removed'),
            imageUnavailable: t('exam.images.unavailable'),
        }),
        [t],
    );

    const sortedExams = useMemo(
        () => (bundle ? sortExamsByOrder(bundle.exams, sortOrder) : []),
        [bundle, sortOrder],
    );

    const indexedExams = useMemo<IndexedExam[]>(() => {
        return sortedExams.map((exam) => {
            const title = formatExamTitle(exam, t, {
                courseSemesters,
                siblingExams: sortedExams,
                variant: 'compact',
            });
            const periodLabel = t(`exam.period.${exam.period}`);
            const sittingsText = exam.sittings.map((sitting) => sitting.label).join(' ');
            const metaText = normalizeForSearch(`${title} ${periodLabel} ${exam.academicYear} ${sittingsText}`);

            const questions: Array<{ number: number; text: string }> = [];
            const freeParts: string[] = [];
            let qNum = 0;

            for (const node of exam.content?.content ?? []) {
                if (node.type === 'examQuestion') {
                    qNum += 1;
                    questions.push({
                        number: qNum,
                        text: normalizeForSearch(extractSearchableText(node)),
                    });
                } else {
                    const text = extractSearchableText(node);
                    if (text !== '') freeParts.push(text);
                }
            }

            return {
                exam,
                title,
                metaText,
                questions,
                freeText: normalizeForSearch(freeParts.join(' ')),
            };
        });
    }, [sortedExams, courseSemesters, t]);

    const normalizedTerms = useMemo(
        () => normalizeForSearch(filterQuery.trim()).split(/\s+/).filter(Boolean),
        [filterQuery],
    );
    const isFiltering = normalizedTerms.length > 0;

    const filteredEntries = useMemo<FilteredExamEntry[]>(() => {
        if (!isFiltering) {
            return indexedExams.map((entry) => ({
                exam: entry.exam,
                title: entry.title,
                mode: 'full',
                matchedQuestions: [],
                totalQuestions: entry.questions.length,
            }));
        }

        const results: FilteredExamEntry[] = [];
        for (const entry of indexedExams) {
            const metaMatchesAll = normalizedTerms.every((term) => entry.metaText.includes(term));
            if (metaMatchesAll) {
                results.push({
                    exam: entry.exam,
                    title: entry.title,
                    mode: 'full',
                    matchedQuestions: entry.questions.map((q) => q.number),
                    totalQuestions: entry.questions.length,
                });
                continue;
            }

            const matchedQuestions = entry.questions
                .filter((q) => {
                    const haystack = `${entry.metaText} ${q.text}`;
                    return normalizedTerms.every((term) => haystack.includes(term));
                })
                .map((q) => q.number);

            if (matchedQuestions.length > 0) {
                const showFull = matchedQuestions.length === entry.questions.length;
                results.push({
                    exam: entry.exam,
                    title: entry.title,
                    mode: showFull ? 'full' : 'subset',
                    matchedQuestions,
                    totalQuestions: entry.questions.length,
                });
                continue;
            }

            const freeHaystack = `${entry.metaText} ${entry.freeText}`;
            if (entry.freeText !== '' && normalizedTerms.every((term) => freeHaystack.includes(term))) {
                results.push({
                    exam: entry.exam,
                    title: entry.title,
                    mode: 'full',
                    matchedQuestions: [],
                    totalQuestions: entry.questions.length,
                });
            }
        }
        return results;
    }, [indexedExams, isFiltering, normalizedTerms]);

    const matchedQuestionTotal = useMemo(
        () => filteredEntries.reduce(
            (sum, entry) => sum + (entry.mode === 'subset' ? entry.matchedQuestions.length : entry.totalQuestions),
            0,
        ),
        [filteredEntries],
    );

    const yearJumpTargets = useMemo(() => {
        const seen = new Set<string>();
        const targets: Array<{ year: string; firstExamId: number }> = [];
        const source = bundle ? filteredEntries.map((entry) => entry.exam) : sortExamsByOrder(examsMeta, sortOrder);
        for (const exam of source) {
            if (seen.has(exam.academicYear)) continue;
            seen.add(exam.academicYear);
            targets.push({ year: exam.academicYear, firstExamId: exam.id });
        }
        return targets;
    }, [bundle, filteredEntries, examsMeta, sortOrder]);

    // Fulfill any deferred reference jump after clearing a search filter.
    useEffect(() => {
        if (!pendingJump || filterQuery !== '') return;
        const { examId, questionNumber } = pendingJump;
        const frame = window.requestAnimationFrame(() => {
            const targetDomId = questionNumber ? `exam-${examId}-q-${questionNumber}` : `exam-${examId}`;
            if (!scrollAndHighlightElement(targetDomId, questionNumber ? 'center' : 'start') && questionNumber) {
                scrollAndHighlightElement(`exam-${examId}`, 'start');
            }
            setPendingJump(null);
        });
        return () => window.cancelAnimationFrame(frame);
    }, [pendingJump, filterQuery]);

    // Honor an initial #exam-{id} (or #exam-{id}-q-{n}) URL hash once the bundle paints.
    useEffect(() => {
        if (!bundle || bundle.exams.length === 0 || handledHashCourseRef.current === courseId) return;
        handledHashCourseRef.current = courseId;

        const rawHash = window.location.hash.replace(/^#/, '');
        if (!/^exam-\d+(?:-q-\d+)?$/.test(rawHash)) return;

        const isQuestion = rawHash.includes('-q-');
        const frame = window.requestAnimationFrame(() => {
            if (!scrollAndHighlightElement(rawHash, isQuestion ? 'center' : 'start') && isQuestion) {
                const examOnly = rawHash.replace(/-q-\d+$/, '');
                scrollAndHighlightElement(examOnly, 'start');
            }
        });
        return () => window.cancelAnimationFrame(frame);
    }, [bundle, courseId]);

    const handleReferenceClick = useCallback(
        (ref: ResolvedExamReference) => {
            if (!ref.targetExam) return;
            const targetId = ref.targetExam.id;
            const inBundle = bundle?.exams.some((exam) => exam.id === targetId) ?? false;

            if (!inBundle) {
                router.push(localizedHref(`/course/${courseId}/exams/${targetId}`, i18n.language));
                return;
            }

            const qDomId = ref.questionNumber ? `exam-${targetId}-q-${ref.questionNumber}` : null;
            const examDomId = `exam-${targetId}`;

            if (qDomId && scrollAndHighlightElement(qDomId, 'center')) {
                return;
            }
            if (!qDomId && scrollAndHighlightElement(examDomId, 'start')) {
                return;
            }

            // Target exists in the bundle but is currently hidden by the keyword filter.
            if (filterQuery.trim() !== '') {
                setFilterQuery('');
                setExpandedFilteredIds(new Set());
                setPendingJump({ examId: targetId, questionNumber: ref.questionNumber });
                return;
            }

            // Question number didn't match an anchor; fall back to the exam header itself.
            if (qDomId && scrollAndHighlightElement(examDomId, 'start')) {
                return;
            }

            router.push(localizedHref(`/course/${courseId}/exams/${targetId}`, i18n.language));
        },
        [bundle, courseId, filterQuery, i18n.language, router],
    );

    const handleFilterChange = (value: string) => {
        setFilterQuery(value);
        if (expandedFilteredIds.size > 0) {
            setExpandedFilteredIds(new Set());
        }
    };

    const showWholeExam = (examId: number) => {
        setExpandedFilteredIds((previous) => {
            const next = new Set(previous);
            next.add(examId);
            return next;
        });
    };

    const totalExamCount = bundle ? bundle.exams.length : examsMeta.length;

    return (
        <div
            className="flex flex-col gap-3"
            aria-label={courseName ? `${courseName}${courseCode ? ` (${courseCode})` : ''}` : undefined}
        >
            {/* Compact sticky utility bar: keyword filter, newest/oldest toggle, year quick-jumps. */}
            {totalExamCount > 0 && (
                <div className="sticky top-[var(--page-header-height,var(--header-height))] z-20 rounded-card border border-border bg-surface/95 px-3 py-2 backdrop-blur-sm supports-[backdrop-filter]:bg-surface/85 print:hidden">
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="relative min-w-[180px] flex-1">
                            <Search
                                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-placeholder"
                                aria-hidden="true"
                            />
                            <input
                                type="search"
                                value={filterQuery}
                                onChange={(event) => handleFilterChange(event.target.value)}
                                placeholder={t('exam.wiki.filter-placeholder')}
                                aria-label={t('exam.wiki.filter-placeholder')}
                                className="h-8 w-full rounded-control border border-border-field bg-surface pr-7 pl-8 text-small text-fg placeholder:text-fg-placeholder focus:border-focus focus:ring-2 focus:ring-focus/20"
                            />
                            {filterQuery !== '' && (
                                <button
                                    type="button"
                                    onClick={() => handleFilterChange('')}
                                    aria-label={t('exam.wiki.filter-clear')}
                                    title={t('exam.wiki.filter-clear')}
                                    className="absolute top-1/2 right-1.5 inline-grid size-5 -translate-y-1/2 place-items-center rounded text-fg-muted hover:bg-surface-hover hover:text-fg"
                                >
                                    <X className="size-3.5" aria-hidden="true" />
                                </button>
                            )}
                        </div>

                        {isFiltering && bundle && (
                            <span className="text-caption text-fg-muted tabular">
                                {t('exam.wiki.filter-matches', {
                                    questions: t('exam.section.questions', { count: matchedQuestionTotal }),
                                    exams: t('exam.pdf.exams-count', { count: filteredEntries.length }),
                                })}
                            </span>
                        )}

                        <div
                            className="vtk-tabs shrink-0"
                            role="tablist"
                            aria-label={t('exam.wiki.sort-label')}
                        >
                            <button
                                type="button"
                                role="tab"
                                aria-selected={sortOrder === 'newest'}
                                onClick={() => onSortOrderChange('newest')}
                                className="vtk-tab"
                            >
                                {t('exam.wiki.sort-newest')}
                            </button>
                            <button
                                type="button"
                                role="tab"
                                aria-selected={sortOrder === 'oldest'}
                                onClick={() => onSortOrderChange('oldest')}
                                className="vtk-tab"
                            >
                                {t('exam.wiki.sort-oldest')}
                            </button>
                        </div>

                        {!fullPage && (
                            <Link
                                href={`/course/${courseId}/exams`}
                                className="vtk-button vtk-button-sm vtk-button-ghost ml-auto shrink-0"
                            >
                                {t('exam.wiki.open-full-page')}
                                <ArrowUpRight className="size-3.5" aria-hidden="true" />
                            </Link>
                        )}
                    </div>

                    {yearJumpTargets.length > 1 && (
                        <nav
                            aria-label={t('exam.wiki.jump-to-year')}
                            className="mt-2 flex items-center gap-1 overflow-x-auto border-t border-border/60 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                        >
                            {yearJumpTargets.map((target) => (
                                <button
                                    key={target.year}
                                    type="button"
                                    onClick={() => scrollAndHighlightElement(`exam-${target.firstExamId}`, 'start')}
                                    className="shrink-0 cursor-pointer rounded-[7px] border border-border bg-surface px-2 py-0.5 text-caption font-medium text-fg-muted tabular transition-colors hover:border-border-strong hover:bg-surface-hover hover:text-fg"
                                >
                                    {target.year}
                                </button>
                            ))}
                        </nav>
                    )}
                </div>
            )}

            {/* Loading / error / empty / continuous document sheet */}
            {loading && !bundle && <WikiSheetSkeleton count={examsMeta.length} />}

            {error && !bundle && (
                <div className="vtk-panel flex flex-col items-center gap-3 px-4 py-6 text-center">
                    <p className="vtk-error-text m-0">{t('exam.wiki.load-error')}</p>
                    <button
                        type="button"
                        onClick={onRetry}
                        className="vtk-button vtk-button-sm"
                    >
                        <RotateCcw className="size-3.5" aria-hidden="true" />
                        {t('exam.wiki.retry')}
                    </button>
                </div>
            )}

            {bundle && bundle.exams.length === 0 && (
                <div className="vtk-panel vtk-empty">{t('exam.section.empty')}</div>
            )}

            {bundle && bundle.exams.length > 0 && filteredEntries.length === 0 && (
                <div className="vtk-panel flex flex-col items-center gap-3 px-4 py-8 text-center">
                    <p className="m-0 text-body text-fg-muted">
                        {t('exam.wiki.filter-empty', { query: filterQuery.trim() })}
                    </p>
                    <button
                        type="button"
                        onClick={() => handleFilterChange('')}
                        className="vtk-button vtk-button-sm"
                    >
                        {t('exam.wiki.filter-clear')}
                    </button>
                </div>
            )}

            {bundle && filteredEntries.length > 0 && (
                <div className="divide-y divide-border rounded-card border border-border-raised bg-surface-raised">
                    {filteredEntries.map((entry, index) => {
                        const { exam, title } = entry;
                        const isSelected = selectedIds.has(exam.id);
                        const isSubset = entry.mode === 'subset' && !expandedFilteredIds.has(exam.id);

                        return (
                            <section
                                key={exam.id}
                                id={`exam-${exam.id}`}
                                className="scroll-mt-24"
                                style={{
                                    scrollMarginTop: 'calc(var(--page-header-height, var(--header-height)) + 6.5rem)',
                                }}
                            >
                                <header
                                    className={cn(
                                        'flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b border-border/70 px-4 py-2.5 transition-colors',
                                        index === 0 && 'rounded-t-[11px]',
                                        isSelected ? 'bg-surface-selected/70' : 'bg-surface-muted/60',
                                    )}
                                >
                                    <input
                                        type="checkbox"
                                        checked={isSelected}
                                        onChange={() => onToggleSelect(exam.id)}
                                        aria-label={t('exam.selection.select-exam', { exam: title })}
                                        className="size-4 shrink-0 cursor-pointer rounded accent-sky-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus print:hidden"
                                    />
                                    <h3 className="m-0 text-nav font-semibold text-fg">
                                        {title}
                                    </h3>
                                    <span className="text-caption text-fg-muted tabular">
                                        {t('exam.section.questions', { count: exam.questionCount })}
                                    </span>
                                    {exam.editable && (
                                        <span className="vtk-badge vtk-badge-success h-5! px-1.5! text-caption!">
                                            {t('exam.section.open')}
                                        </span>
                                    )}
                                    <Link
                                        href={`/course/${courseId}/exams/${exam.id}`}
                                        className="ml-auto inline-flex shrink-0 items-center gap-1 text-small font-medium text-link hover:underline print:hidden"
                                    >
                                        {exam.editable ? t('exam.wiki.edit-exam') : t('exam.wiki.open-exam')}
                                        <ArrowUpRight className="size-3.5" aria-hidden="true" />
                                    </Link>
                                </header>

                                {isSubset ? (
                                    <div>
                                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-surface-muted/30 px-4 py-1.5 text-caption text-fg-muted print:hidden">
                                            <span className="tabular">
                                                {t('exam.wiki.showing-matched', {
                                                    shown: entry.matchedQuestions.length,
                                                    total: entry.totalQuestions,
                                                })}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => showWholeExam(exam.id)}
                                                className="cursor-pointer font-medium text-link hover:underline"
                                            >
                                                {t('exam.wiki.show-whole-exam')}
                                            </button>
                                        </div>
                                        <div className="divide-y divide-border">
                                            {entry.matchedQuestions.map((questionNumber) => (
                                                <ExamJsonRenderer
                                                    key={questionNumber}
                                                    content={exam.content}
                                                    sittings={exam.sittings}
                                                    examId={exam.id}
                                                    courseId={courseId}
                                                    siblingExams={bundle.exams}
                                                    currentExam={exam}
                                                    images={bundle.images}
                                                    onlyQuestionNumber={questionNumber}
                                                    anchorPrefix={`exam-${exam.id}-q`}
                                                    onReferenceClick={handleReferenceClick}
                                                    labels={rendererLabels}
                                                />
                                            ))}
                                        </div>
                                    </div>
                                ) : (
                                    <ExamJsonRenderer
                                        content={exam.content}
                                        foldLong
                                        sittings={exam.sittings}
                                        examId={exam.id}
                                        courseId={courseId}
                                        siblingExams={bundle.exams}
                                        currentExam={exam}
                                        images={bundle.images}
                                        anchorPrefix={`exam-${exam.id}-q`}
                                        onReferenceClick={handleReferenceClick}
                                        labels={rendererLabels}
                                    />
                                )}
                            </section>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

/**
 * Full-page all-exams wiki reader at `/course/[id]/exams`: SSR-seeded with the course, paths,
 * exam list, and full exam bundle, with multi-select PDF preview & download.
 */
export function CourseExamsWikiPage() {
    const readPreloadedApi = usePreloadedApi();
    const params = useParams<{ id: string }>();
    const courseId = Number(params.id);
    const { t } = useTranslation();
    const { showToast } = useToast();

    const courseEndpoint = apiEndpoints.course(courseId);
    const examsEndpoint = apiEndpoints.courseExams(courseId);
    const bundleEndpoint = apiEndpoints.courseExamsBundle(courseId);

    const [course, setCourse] = useState<Course | null>(() => {
        const preloaded = readPreloadedApi(courseEndpoint);
        return preloaded ? convertToCourse(preloaded) : null;
    });
    const [examsMeta, setExamsMeta] = useState<Exam[]>(() => {
        const preloaded = readPreloadedApi(examsEndpoint) as HydraCollection<unknown> | undefined;
        return preloaded ? (preloaded['hydra:member'] ?? []).map(convertToExam).sort(compareExamsNewestFirst) : [];
    });
    const [bundleState, setBundleState] = useState<{ courseId: number; version: number; data: ExamBundle } | null>(() => {
        const preloaded = readPreloadedApi(bundleEndpoint);
        return preloaded ? { courseId, version: 0, data: convertToExamBundle(preloaded) } : null;
    });
    const [bundleVersion, setBundleVersion] = useState(0);

    const courseApi = useApi();
    const bundleApi = useApi();
    const requestCourse = courseApi.request;
    const requestBundle = bundleApi.request;

    const { state: uiState, patch: patchUiState } = useCourseUiState(courseId);
    const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
    const [downloadingPdf, setDownloadingPdf] = useState(false);
    const [previewOpen, setPreviewOpen] = useState(false);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [previewError, setPreviewError] = useState(false);
    const [previewPdf, setPreviewPdf] = useState<GeneratedExamPdf | null>(null);
    const previewRequestId = useRef(0);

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

    useEffect(() => {
        if (bundleState?.courseId === courseId && bundleState.version === bundleVersion) return;
        let cancelled = false;
        requestBundle('GET', bundleEndpoint).then((data) => {
            if (!cancelled && data) {
                const converted = convertToExamBundle(data);
                setBundleState({ courseId, version: bundleVersion, data: converted });
                setExamsMeta(sortExamsByOrder(converted.exams, 'newest'));
            }
        });
        return () => { cancelled = true; };
    }, [bundleEndpoint, bundleState?.courseId, bundleState?.version, bundleVersion, courseId, requestBundle]);

    const activeCourse = course?.id === courseId ? course : null;
    const activeBundle = bundleState?.courseId === courseId ? bundleState.data : null;

    usePublishCurriculumLocation({ course: activeCourse ?? undefined });

    const courseName = courseTitle(activeCourse);
    const pageTitle = courseName ? `${t('exam.wiki.page-title')} · ${courseName} | Burgieclan` : '';

    useEffect(() => {
        if (pageTitle) {
            document.title = pageTitle;
        }
    }, [pageTitle]);

    const allExamIds = useMemo(
        () => (activeBundle ? activeBundle.exams.map((exam) => exam.id) : examsMeta.map((exam) => exam.id)),
        [activeBundle, examsMeta],
    );
    const allSelected = allExamIds.length > 0 && allExamIds.every((id) => selectedIds.has(id));

    const toggleSelect = useCallback((id: number) => {
        setSelectedIds((previous) => {
            const next = new Set(previous);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    const toggleSelectAll = useCallback(() => {
        setSelectedIds(allSelected ? new Set() : new Set(allExamIds));
    }, [allExamIds, allSelected]);

    const clearSelection = useCallback(() => {
        setSelectedIds(new Set());
    }, []);

    const buildPdf = useCallback(async (): Promise<GeneratedExamPdf | null> => {
        if (!activeBundle || !activeCourse) return null;
        const ordered = sortExamsByOrder(activeBundle.exams, uiState.examSort);
        const targets = selectedIds.size > 0
            ? ordered.filter((exam) => selectedIds.has(exam.id))
            : ordered;
        return generateSelectedExamsPdf({
            exams: targets,
            siblingExams: activeBundle.exams,
            images: activeBundle.images,
            courseName: courseName || activeCourse.code || `Course ${courseId}`,
            courseCode: activeCourse.code,
            courseSemesters: activeCourse.semesters,
            t,
        });
    }, [activeBundle, activeCourse, courseId, courseName, selectedIds, t, uiState.examSort]);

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
            console.error('Failed to generate exams PDF preview:', err);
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
        if (downloadingPdf) return;
        setDownloadingPdf(true);
        try {
            const generated = await buildPdf();
            if (!generated) return;
            const { downloadPdfBlob } = await import('@/components/exam/examPdf');
            downloadPdfBlob(generated.blob, generated.filename);
        } catch (err) {
            console.error('Failed to generate exams PDF:', err);
            showToast(t('exam.pdf.error'), 'error');
        } finally {
            setDownloadingPdf(false);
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

    if (courseApi.error) {
        return <ErrorPage status={courseApi.error.status} detail={courseApi.error.message} />;
    }

    if (!activeCourse) {
        return (
            <>
                <CurriculumPageHeader />
                <Loading variant="exam" />
            </>
        );
    }

    const totalExams = activeBundle ? activeBundle.exams.length : examsMeta.length;
    const totalQuestions = (activeBundle ? activeBundle.exams : examsMeta).reduce(
        (sum, exam) => sum + exam.questionCount,
        0,
    );
    const hasExams = totalExams > 0;
    const selectedCount = selectedIds.size;
    const previewLabel = selectedCount > 0
        ? t('exam.pdf.preview-selected', { count: selectedCount })
        : t('exam.pdf.preview-all');
    const downloadLabel = selectedCount > 0
        ? t('exam.pdf.download-selected', { count: selectedCount })
        : t('exam.pdf.download-all');

    return (
        <>
            <CurriculumPageHeader
                extraCrumbs={[{ label: t('exam.wiki.crumb') }]}
                actions={
                    hasExams ? (
                        <>
                            <button
                                type="button"
                                onClick={() => void handlePreviewPdf()}
                                disabled={!activeBundle}
                                className="vtk-button vtk-button-sm vtk-button-ghost"
                                title={previewLabel}
                                aria-label={previewLabel}
                            >
                                <Eye className="size-4" aria-hidden="true" />
                                <span className="hidden sm:inline">{t('exam.pdf.preview-short')}</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => void handleDownloadPdf()}
                                disabled={!activeBundle || downloadingPdf}
                                className="vtk-button vtk-button-sm vtk-button-ghost"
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
                    ) : undefined
                }
            />

            <div className="vtk-shell vtk-shell-narrow">
                <PageHead
                    icon={NotebookPen}
                    title={t('exam.wiki.page-title')}
                    subtitle={
                        <Link
                            href={`/course/${activeCourse.id}`}
                            className="hover:text-fg hover:underline"
                        >
                            {courseName}
                            {activeCourse.code && <span className="ml-1.5 text-fg-placeholder tabular">({activeCourse.code})</span>}
                        </Link>
                    }
                    meta={
                        hasExams ? (
                            <span>
                                {t('exam.pdf.exams-count', { count: totalExams })}
                                <span className="mx-1.5 text-fg-placeholder" aria-hidden="true">·</span>
                                {t('exam.section.questions', { count: totalQuestions })}
                            </span>
                        ) : undefined
                    }
                />

                {hasExams && (
                    <div className="mt-5 mb-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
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
                                    disabled={!activeBundle}
                                    className="inline-flex cursor-pointer items-center gap-1 font-medium text-info-text hover:underline disabled:opacity-50"
                                >
                                    <Eye className="size-3.5" aria-hidden="true" />
                                    {t('exam.pdf.preview-short')}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => void handleDownloadPdf()}
                                    disabled={!activeBundle || downloadingPdf}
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
                )}

                <div className={hasExams ? '' : 'mt-5'}>
                    <ExamWikiView
                        courseId={courseId}
                        courseName={courseName}
                        courseCode={activeCourse.code}
                        courseSemesters={activeCourse.semesters}
                        examsMeta={examsMeta}
                        bundle={activeBundle}
                        loading={activeBundle === null && !bundleApi.error}
                        error={Boolean(bundleApi.error) && activeBundle === null}
                        onRetry={() => setBundleVersion((version) => version + 1)}
                        sortOrder={uiState.examSort}
                        onSortOrderChange={(order) => patchUiState({ examSort: order })}
                        selectedIds={selectedIds}
                        onToggleSelect={toggleSelect}
                        fullPage
                    />
                </div>
            </div>

            <ExamPdfPreviewDialog
                isOpen={previewOpen}
                onClose={handleClosePreview}
                loading={previewLoading}
                error={previewError}
                pdf={previewPdf}
                onDownload={() => void handleDownloadPreviewed()}
            />
        </>
    );
}
