'use client';

import Loading, { RowsSkeleton } from '@/components/loading/LoadingPage';
import CodeTabs, { codeTabs, defaultTabId, RelatedTabError, RelatedTabNote, tabIdFor, useCourseById } from '@/components/coursepage/CodeTabs';
import CourseCommentList from '@/components/coursepage/comment/CourseCommentList';
import ExportEvaluationsButton from '@/components/coursepage/comment/ExportEvaluationsButton';
import { HydraCollection, useApi } from '@/hooks/useApi';
import { usePreloadedApi } from '@/components/ApiSeed';
import { CommentCategory, Course, CourseComment, CourseRatingSummary, SectionRating } from '@/types/entities';
import { convertToCommentCategory, convertToCourseRatingSummary } from '@/utils/convertToEntity';
import { useCourseUiState } from '@/utils/courseUiState';
import { useCallback, useMemo, useState, useEffect, useId } from 'react';
import SectionHeader from '@/components/ui/SectionHeader';
import { ChevronsDownUp, ChevronsUpDown, MessagesSquare } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiEndpoints } from '@/utils/apiEndpoints';

type CommentCategoriesProps = {
    comments: CourseComment[];
    courseId: number;
    /** The course itself, for the tabs of evaluations filed under a former or equivalent code. */
    course?: Course;
    onCommentsUpdate?: (newComments: CourseComment[]) => void;
};

/** One shared empty list, so a section without comments keeps the same props between renders. */
const NO_COMMENTS: CourseComment[] = [];

const CommentCategories = ({ comments, courseId, course, onCommentsUpdate }: CommentCategoriesProps) => {
    const readPreloadedApi = usePreloadedApi();
    const { t, i18n } = useTranslation();
    const panelId = useId();
    const lang = i18n.language;
    const categoriesEndpoint = apiEndpoints.commentCategories(lang);

    const [allCategories, setAllCategories] = useState<CommentCategory[]>(() => {
        const preloaded = readPreloadedApi(categoriesEndpoint) as HydraCollection<unknown> | undefined;
        return preloaded?.['hydra:member'] ? preloaded['hydra:member'].map(convertToCommentCategory) : [];
    });
    const { state: uiState, patch } = useCourseUiState(courseId);
    const selectedTabId = uiState.commentTabId;
    const openCategoryIds = useMemo(
        () => new Set(uiState.openCommentCategories),
        [uiState.openCommentCategories],
    );

    const { request, loading } = useApi<HydraCollection<unknown>>();

    // Fetch all categories from backend
    useEffect(() => {
        if (allCategories.length > 0) return;

        const fetchCategories = async () => {
            const data = await request('GET', categoriesEndpoint);

            if (!data) {
                return null;
            }
            setAllCategories(data['hydra:member'].map(convertToCommentCategory));
        };

        fetchCategories();
    }, [allCategories.length, categoriesEndpoint, request]);

    const tabs = course ? codeTabs(course, 'evaluations', comments.length) : [];
    const tabbed = tabs.length > 1;
    const activeTab = tabbed
        ? tabs.find((tab) => tab.id === selectedTabId) ?? tabs.find((tab) => tab.id === defaultTabId(tabs))!
        : null;
    const onRelatedTab = activeTab !== null && activeTab.id !== courseId;
    const related = useCourseById(onRelatedTab ? activeTab.id : null);

    const activeCourseId = onRelatedTab ? (related.course?.id ?? null) : courseId;
    const activeComments = onRelatedTab ? (related.course?.courseComments ?? null) : comments;
    const activeParts = useMemo(
        () => (onRelatedTab ? related.course?.parts : course?.parts) ?? [],
        [onRelatedTab, related.course?.parts, course?.parts],
    );

    const [selectedPartState, setSelectedPartState] = useState<{ courseId: number | null; part: string | null }>({
        courseId: activeCourseId,
        part: null,
    });
    const selectedPart = selectedPartState.courseId === activeCourseId ? selectedPartState.part : null;
    const setSelectedPart = useCallback((part: string | null) => {
        setSelectedPartState({ courseId: activeCourseId, part });
    }, [activeCourseId]);

    // Hide the part filter tabs until at least one comment is tagged with a valid part;
    // the add/edit comment forms still show the part picker whenever course.parts is set.
    const hasTaggedComments = useMemo(
        () => activeComments !== null
            && activeParts.length > 0
            && activeComments.some((comment) => comment.parts?.some((part) => activeParts.includes(part))),
        [activeComments, activeParts],
    );
    // Clear selectedPart if the last tagged comment disappears so it cannot snap back later
    // when a new comment is tagged to a different part.
    const [prevTaggedState, setPrevTaggedState] = useState({ courseId: activeCourseId, hasTagged: hasTaggedComments });
    if (prevTaggedState.courseId !== activeCourseId || prevTaggedState.hasTagged !== hasTaggedComments) {
        setPrevTaggedState({ courseId: activeCourseId, hasTagged: hasTaggedComments });
        if (prevTaggedState.courseId === activeCourseId && !hasTaggedComments && selectedPart !== null) {
            setSelectedPartState({ courseId: activeCourseId, part: null });
        }
    }
    const activePart = hasTaggedComments && selectedPart && activeParts.includes(selectedPart) ? selectedPart : null;

    const visibleComments = useMemo(() => {
        if (activeComments === null) return NO_COMMENTS;
        return activePart !== null
            ? activeComments.filter((comment) => comment.parts?.includes(activePart))
            : activeComments;
    }, [activeComments, activePart]);

    // Group comments by category - memoized to prevent unnecessary recalculations
    const commentsByCategory = useMemo(() => {
        const grouped: { [key: number]: CourseComment[] } = {};
        visibleComments.forEach((comment) => {
            if (comment.commentCategory) {
                const categoryId = comment.commentCategory.id;
                if (!grouped[categoryId]) {
                    grouped[categoryId] = [];
                }
                grouped[categoryId].push(comment);
            }
        });
        return grouped;
    }, [visibleComments]);

    // Expand all targets categories that have comments so empty "No comments yet" boxes stay
    // closed; when zero comments exist across all categories, fall back to expanding all of them.
    const targetCategoryIds = useMemo(() => {
        if (activeComments === null || allCategories.length === 0) {
            return [];
        }
        const withComments = allCategories
            .filter((category) => (commentsByCategory[category.id]?.length ?? 0) > 0)
            .map((category) => category.id);
        return withComments.length > 0 ? withComments : allCategories.map((category) => category.id);
    }, [activeComments, allCategories, commentsByCategory]);

    const allExpanded = targetCategoryIds.length > 0 && targetCategoryIds.every((id) => openCategoryIds.has(id));

    const handleSelectTab = useCallback((id: number) => {
        patch({ commentTabId: id });
    }, [patch]);

    const handleToggleExpandAll = useCallback(() => {
        if (targetCategoryIds.length === 0) return;
        patch((previous) => {
            const prevSet = new Set(previous.openCommentCategories);
            const currentlyAllExpanded = targetCategoryIds.every((id) => prevSet.has(id));
            if (currentlyAllExpanded) {
                return { openCommentCategories: [] };
            }
            for (const id of targetCategoryIds) {
                prevSet.add(id);
            }
            return { openCommentCategories: Array.from(prevSet) };
        });
    }, [patch, targetCategoryIds]);

    const handleCategoryExpandedChange = useCallback((categoryId: number, next: boolean) => {
        patch((previous) => {
            const exists = previous.openCommentCategories.includes(categoryId);
            if (next) {
                if (exists) return {};
                return { openCommentCategories: [...previous.openCommentCategories, categoryId] };
            }
            if (!exists) return {};
            return { openCommentCategories: previous.openCommentCategories.filter((id) => id !== categoryId) };
        });
    }, [patch]);

    const handleCommentAdded = useCallback((newComment: CourseComment) => {
        const updatedComments = [newComment, ...comments];
        if (onCommentsUpdate) {
            onCommentsUpdate(updatedComments);
        }
    }, [comments, onCommentsUpdate]);

    const handleCommentUpdated = useCallback((updated: CourseComment) => {
        onCommentsUpdate?.(comments.map((comment) => (comment.id === updated.id ? updated : comment)));
    }, [comments, onCommentsUpdate]);

    const handleCommentDeleted = useCallback((commentId: number) => {
        onCommentsUpdate?.(comments.filter((comment) => comment.id !== commentId));
    }, [comments, onCommentsUpdate]);

    if (loading && allCategories.length === 0) {
        return (
            <Loading compact />
        );
    }

    if (allCategories.length === 0) {
        return (
            <div className="vtk-panel vtk-empty">{t('course-page.comments.no-categories')}</div>
        );
    }

    let body;
    if (!onRelatedTab) {
        body = (
            <EvaluationList
                courseId={courseId}
                categories={allCategories}
                commentsByCategory={commentsByCategory}
                parts={activeParts}
                hasTaggedComments={hasTaggedComments}
                activePart={activePart}
                onSelectPart={setSelectedPart}
                openCategoryIds={openCategoryIds}
                onCategoryExpandedChange={handleCategoryExpandedChange}
                onCommentAdded={handleCommentAdded}
                onCommentUpdated={handleCommentUpdated}
                onCommentDeleted={handleCommentDeleted}
            />
        );
    } else if (related.failed) {
        body = <RelatedTabError tab={activeTab} />;
    } else if (!related.course) {
        body = <RowsSkeleton rows={Math.min(allCategories.length, 5)} className="skeleton-in" />;
    } else {
        body = (
            <EvaluationList
                courseId={related.course.id}
                categories={allCategories}
                commentsByCategory={commentsByCategory}
                parts={activeParts}
                hasTaggedComments={hasTaggedComments}
                activePart={activePart}
                onSelectPart={setSelectedPart}
                openCategoryIds={openCategoryIds}
                onCategoryExpandedChange={handleCategoryExpandedChange}
                readOnly
            />
        );
    }

    return (
        <section aria-labelledby="evaluation-heading">
            <SectionHeader
                id="evaluation-heading"
                icon={<MessagesSquare />}
                tile
                title={t('course-page.comments.title')}
                count={comments.length}
                description={t('course-page.comments.description')}
                action={
                    <>
                        {course && (comments.length > 0 || tabbed) && (
                            <ExportEvaluationsButton
                                course={course}
                                relatedIds={tabs.filter((tab) => tab.id !== courseId).map((tab) => tab.id)}
                                categories={allCategories}
                            />
                        )}
                        {targetCategoryIds.length > 0 && (
                            <button
                                type="button"
                                onClick={handleToggleExpandAll}
                                aria-expanded={allExpanded}
                                className="vtk-button vtk-button-sm vtk-button-ghost"
                            >
                                {allExpanded
                                    ? <ChevronsDownUp className="size-3.5" aria-hidden="true" />
                                    : <ChevronsUpDown className="size-3.5" aria-hidden="true" />}
                                {allExpanded
                                    ? t('course-page.comments.collapse-all')
                                    : t('course-page.comments.expand-all')}
                            </button>
                        )}
                    </>
                }
            />
            {activeTab ? (
                <>
                    <CodeTabs tabs={tabs} activeId={activeTab.id} onSelect={handleSelectTab} kind="evaluations" panelId={panelId} />
                    <div
                        key={activeTab.id}
                        id={panelId}
                        role="tabpanel"
                        aria-labelledby={tabIdFor(panelId, activeTab.id)}
                        className="page-in"
                    >
                        <RelatedTabNote tab={activeTab} hash="#evaluation-heading" />
                        {body}
                    </div>
                </>
            ) : body}
        </section>
    );
};

/**
 * The evaluation sections of one course, each with its comments and score. Without
 * `onCommentAdded` it only reads: that is how a related code's evaluations are shown.
 */
function EvaluationList({
    courseId,
    categories,
    commentsByCategory,
    parts,
    hasTaggedComments,
    activePart,
    onSelectPart,
    openCategoryIds,
    onCategoryExpandedChange,
    onCommentAdded,
    onCommentUpdated,
    onCommentDeleted,
    readOnly = false,
}: {
    courseId: number;
    categories: CommentCategory[];
    commentsByCategory: Record<number, CourseComment[]>;
    parts: string[];
    hasTaggedComments: boolean;
    activePart: string | null;
    onSelectPart: (part: string | null) => void;
    openCategoryIds: Set<number>;
    onCategoryExpandedChange: (categoryId: number, next: boolean) => void;
    onCommentAdded?: (comment: CourseComment) => void;
    onCommentUpdated?: (comment: CourseComment) => void;
    onCommentDeleted?: (commentId: number) => void;
    readOnly?: boolean;
}) {
    const readPreloadedApi = usePreloadedApi();
    const { t } = useTranslation();
    const ratingsEndpoint = apiEndpoints.courseRatings(courseId);
    const [ratings, setRatings] = useState<{ endpoint: string; summary: CourseRatingSummary } | null>(() => {
        const preloaded = readPreloadedApi(ratingsEndpoint);
        return preloaded ? { endpoint: ratingsEndpoint, summary: convertToCourseRatingSummary(preloaded) } : null;
    });
    const { request } = useApi();

    // One request for every rated section on the course. Fetching per section would be a round
    // trip each, and the endpoint is built to answer them together for exactly that reason.
    useEffect(() => {
        let cancelled = false;
        const fetchRatings = async () => {
            const data = await request('GET', ratingsEndpoint);
            if (cancelled || !data) {
                return;
            }
            setRatings({ endpoint: ratingsEndpoint, summary: convertToCourseRatingSummary(data) });
        };

        fetchRatings();
        return () => { cancelled = true; };
    }, [ratingsEndpoint, request]);

    // Never another course's scores under this one's sections while its own are on their way.
    const summary = ratings?.endpoint === ratingsEndpoint ? ratings.summary : null;

    const ratingFor = useCallback(
        (categoryId: number): SectionRating | undefined =>
            summary?.sections.find((section) => section.categoryId === categoryId),
        [summary]
    );

    const expandHandlers = useMemo(() => {
        const map = new Map<number, (next: boolean) => void>();
        for (const category of categories) {
            map.set(category.id, (next: boolean) => onCategoryExpandedChange(category.id, next));
        }
        return map;
    }, [categories, onCategoryExpandedChange]);

    return (
        <>
            {hasTaggedComments && (
                <div className="mb-3 flex min-h-8 flex-wrap items-center gap-2">
                    <div
                        className="vtk-tabs max-w-full overflow-x-auto"
                        role="tablist"
                        aria-label={t('course-page.comments.filter-by-part')}
                    >
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activePart === null}
                            onClick={() => onSelectPart(null)}
                            className="vtk-tab shrink-0"
                        >
                            {t('course-page.comments.all-parts')}
                        </button>
                        {parts.map((part) => (
                            <button
                                key={part}
                                type="button"
                                role="tab"
                                aria-selected={activePart === part}
                                onClick={() => onSelectPart(part)}
                                className="vtk-tab shrink-0"
                            >
                                {part}
                            </button>
                        ))}
                    </div>
                </div>
            )}
            {/* No overflow-hidden here, unlike .vtk-list: the comment rows show tooltips. */}
            <div className="divide-y divide-border rounded-card border border-border bg-surface">
                {categories.map((category) => (
                    <CourseCommentList
                        key={category.id}
                        category={category}
                        comments={commentsByCategory[category.id] ?? NO_COMMENTS}
                        courseId={courseId}
                        courseParts={parts}
                        activePart={activePart}
                        onSelectPart={onSelectPart}
                        onCommentAdded={onCommentAdded}
                        onCommentUpdated={onCommentUpdated}
                        onCommentDeleted={onCommentDeleted}
                        rating={ratingFor(category.id)}
                        recentYearCount={summary?.recentYears.length ?? 0}
                        readOnly={readOnly}
                        expanded={openCategoryIds.has(category.id)}
                        onExpandedChange={expandHandlers.get(category.id)}
                    />
                ))}
            </div>
        </>
    );
}

export default CommentCategories;
