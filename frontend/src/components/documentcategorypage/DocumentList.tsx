import DocumentFilter from '@/components/documentcategorypage/DocumentFilter';
import DocumentSection from '@/components/documentcategorypage/DocumentSection';
import DocumentSort from '@/components/documentcategorypage/DocumentSort';
import DownloadButton from '@/components/ui/DownloadButton';
import { DocumentFilters, DocumentSortOptions } from '@/hooks/useRetrieveDocuments';
import type { Course, Document, DocumentCategory, Tag } from '@/types/entities';
import { courseTitle } from '@/utils/courseName';
import { ArrowDown, X } from 'lucide-react';
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

const MAX_TAG_CHIPS = 12;
const AUTO_OPEN_OLDER_THRESHOLD = 5;
const NO_FILES: ReadonlySet<string> = new Set();
const TOOLS_THRESHOLD = 8;

function sameTagList(prev: Tag[] | undefined, next: Tag[]): boolean {
    if (!prev || prev.length !== next.length) {
        return false;
    }
    for (let i = 0; i < prev.length; i += 1) {
        if (prev[i].id !== next[i].id || prev[i].name !== next[i].name || prev[i].hidden !== next[i].hidden) {
            return false;
        }
    }
    return true;
}

function sameStringList(prev: string[] | undefined, next: string[]): boolean {
    if (!prev || prev.length !== next.length) {
        return false;
    }
    for (let i = 0; i < prev.length; i += 1) {
        if (prev[i] !== next[i]) {
            return false;
        }
    }
    return true;
}

interface DocumentListProps {
    course?: Course;
    category?: DocumentCategory;
    /** At the right end of the bar above the rows while nothing is selected, e.g. a link to the folder's own page. */
    toolbarEnd?: React.ReactNode;
    /** Shown inside an opened folder of the course page, whose own row already says how much it holds. */
    embedded?: boolean;
    /** Documents of identical and older courses the list also shows. */
    relatedCount?: number;
    /** How many documents the folder is known to hold, so the skeleton has the list's height. */
    expectedCount?: number;
    /**
     * List this course's own files only, without its identical and older courses. The course page
     * shows those under a tab of their own, so mixing them in here would count them twice.
     */
    onlyThisCourse?: boolean;
}

/**
 * A folder of one course, the way the old Burgieclan folder showed it: the course's own files
 * first, then the files of the courses it replaced.
 *
 * - The identical courses (the same subject under another code, e.g. the Dutch and English
 *   version) follow in one group of their own, each file with the name of its course: mixed in,
 *   an "Oefenzitting 1" of the other course reads as this one's. A Seafile file on both is only
 *   shown with the course itself.
 * - Every older course gets its own collapsible section, named by its code, so a 2015 exam of
 *   H01S4A stays recognisable as such instead of mixing in with the current course's.
 *
 * Filters, sorting and the download selection apply to every section at once. A course
 * without identical or older courses renders exactly one section, without headings.
 */
const DocumentList: React.FC<DocumentListProps> = ({
    course,
    category,
    toolbarEnd,
    expectedCount,
    relatedCount = 0,
    embedded = false,
    onlyThisCourse = false,
}) => {
    const { t } = useTranslation();
    const identicalId = useId();
    const [filters, setFilters] = useState<DocumentFilters>({});
    // Newest academic year first, so a course that has been collecting notes for a
    // decade opens on the material that is still relevant. `year` is stored as
    // "2024 - 2025", which sorts correctly as a string; files without a year come last.
    const [sort, setSort] = useState<DocumentSortOptions>({ field: 'year', direction: 'desc' });
    const [selectedDocuments, setSelectedDocuments] = useState<Document[]>([]);
    const [ownTotal, setOwnTotal] = useState<number | null>(null);
    const [olderTotals, setOlderTotals] = useState<Record<number, number>>({});
    const scopeKey = `${course?.id ?? ''}:${category?.id ?? ''}`;
    const [selectedPartState, setSelectedPartState] = useState<{ scopeKey: string; part: string | null }>({
        scopeKey,
        part: null,
    });
    const selectedPart = selectedPartState.scopeKey === scopeKey ? selectedPartState.part : null;
    const [tagsState, setTagsState] = useState<{ scopeKey: string; bySection: Record<string, Tag[]> }>({
        scopeKey,
        bySection: {},
    });
    const sectionTags = useMemo(
        () => (tagsState.scopeKey === scopeKey ? tagsState.bySection : {}),
        [tagsState, scopeKey],
    );
    const [partsState, setPartsState] = useState<{ scopeKey: string; bySection: Record<string, string[]> }>({
        scopeKey,
        bySection: {},
    });
    const sectionParts = useMemo(
        () => (partsState.scopeKey === scopeKey ? partsState.bySection : {}),
        [partsState, scopeKey],
    );

    const activeTagIds = filters.tagIds ?? [];
    const hasActiveTagFilter = activeTagIds.length > 0;
    const hasActiveTagFilterRef = useRef(hasActiveTagFilter);
    useEffect(() => {
        hasActiveTagFilterRef.current = hasActiveTagFilter;
    }, [hasActiveTagFilter]);

    const hasAnyFilter = Boolean(
        filters.name
        || filters.year
        || filters.creator
        || hasActiveTagFilter
        || selectedPart !== null,
    );
    const hasAnyFilterRef = useRef(hasAnyFilter);
    useEffect(() => {
        hasAnyFilterRef.current = hasAnyFilter;
    }, [hasAnyFilter]);

    const courseParts = useMemo(() => course?.parts ?? [], [course?.parts]);
    // Hide the part filter tabs until at least one document in this folder is tagged with a part;
    // UploadForm still offers the part picker whenever course.parts is configured.
    const hasTaggedParts = useMemo(
        () => courseParts.length > 0
            && Object.values(sectionParts).some((parts) => parts.some((part) => courseParts.includes(part))),
        [courseParts, sectionParts],
    );
    const activePart = hasTaggedParts && selectedPart && courseParts.includes(selectedPart) ? selectedPart : null;

    const handlePartChange = (part: string | null) => {
        setSelectedPartState({ scopeKey, part });
        setSelectedDocuments([]);
    };

    const ownCourses = useMemo(() => (course ? [course] : []), [course]);
    const identicalCourses = useMemo(
        () => (onlyThisCourse ? [] : (course?.identicalCourses ?? []).filter((c) => c.id !== course?.id)),
        [course, onlyThisCourse],
    );
    const [identicalTotal, setIdenticalTotal] = useState(0);
    const [ownFiles, setOwnFiles] = useState<ReadonlySet<string>>(NO_FILES);
    const olderCourses = useMemo(() => (onlyThisCourse ? [] : course?.oldCourses ?? []), [course, onlyThisCourse]);

    // Returns the same object when nothing changed, so a section reporting its total on every
    // render does not re-render the list in a loop.
    const reportOlderTotal = useCallback((courseId: number, total: number) => {
        setOlderTotals((prev) => (prev[courseId] === total ? prev : { ...prev, [courseId]: total }));
    }, []);

    // Keep the unfiltered tag frequencies across sections so clicking a chip does not make
    // the sibling chips disappear while the reader is switching between them.
    const reportSectionTags = useCallback((sectionKey: string, tags: Tag[]) => {
        if (hasActiveTagFilterRef.current) {
            return;
        }
        setTagsState((prev) => {
            const base = prev.scopeKey === scopeKey ? prev.bySection : {};
            if (sameTagList(base[sectionKey], tags)) {
                return prev.scopeKey === scopeKey ? prev : { scopeKey, bySection: base };
            }
            return { scopeKey, bySection: { ...base, [sectionKey]: tags } };
        });
    }, [scopeKey]);

    const reportOwnTags = useCallback(
        (tags: Tag[]) => reportSectionTags('own', tags),
        [reportSectionTags],
    );

    const reportOlderTags = useCallback(
        (courseId: number, tags: Tag[]) => reportSectionTags(String(courseId), tags),
        [reportSectionTags],
    );

    const reportSectionParts = useCallback((sectionKey: string, parts: string[]) => {
        if (hasAnyFilterRef.current) {
            return;
        }
        setPartsState((prev) => {
            const base = prev.scopeKey === scopeKey ? prev.bySection : {};
            const merged = Array.from(new Set([...(base[sectionKey] ?? []), ...parts]));
            if (sameStringList(base[sectionKey], merged)) {
                return prev.scopeKey === scopeKey ? prev : { scopeKey, bySection: base };
            }
            return { scopeKey, bySection: { ...base, [sectionKey]: merged } };
        });
    }, [scopeKey]);

    const reportOwnParts = useCallback(
        (parts: string[]) => reportSectionParts('own', parts),
        [reportSectionParts],
    );

    const reportOlderParts = useCallback(
        (courseId: number, parts: string[]) => reportSectionParts(String(courseId), parts),
        [reportSectionParts],
    );

    const reportIdenticalTags = useCallback((tags: Tag[]) => reportSectionTags('identical', tags), [reportSectionTags]);
    const reportIdenticalParts = useCallback((parts: string[]) => reportSectionParts('identical', parts), [reportSectionParts]);

    const topTags = useMemo(() => {
        const counts = new Map<number, { tag: Tag; count: number }>();
        for (const tags of Object.values(sectionTags)) {
            for (const tag of tags) {
                if (tag.hidden || !tag.name) {
                    continue;
                }
                const existing = counts.get(tag.id);
                if (existing) {
                    existing.count += 1;
                } else {
                    counts.set(tag.id, { tag, count: 1 });
                }
            }
        }
        return Array.from(counts.values())
            .sort((a, b) => b.count - a.count || (a.tag.name ?? '').localeCompare(b.tag.name ?? ''))
            .slice(0, MAX_TAG_CHIPS)
            .map((entry) => entry.tag);
    }, [sectionTags]);

    const isSelected = useCallback(
        (document: Document) => selectedDocuments.some((doc) => doc.id === document.id),
        [selectedDocuments],
    );

    const handleToggleSelect = useCallback((document: Document) => {
        setSelectedDocuments((prev) => (prev.some((doc) => doc.id === document.id)
            ? prev.filter((doc) => doc.id !== document.id)
            : [...prev, document]));
    }, []);

    const handleSelectMany = useCallback((documents: Document[], select: boolean) => {
        setSelectedDocuments((prev) => {
            const ids = new Set(documents.map((doc) => doc.id));
            const rest = prev.filter((doc) => !ids.has(doc.id));
            return select ? [...rest, ...documents] : rest;
        });
    }, []);

    const handleSortChange = (newSort: DocumentSortOptions) => {
        setSort(newSort);
        setSelectedDocuments([]);
    };

    const handleFilterChange = (newFilters: DocumentFilters) => {
        setFilters(newFilters);
        setSelectedDocuments([]);
    };

    const handleClearFilters = () => {
        setFilters({});
        setSelectedDocuments([]);
    };

    const handleToggleTagChip = (tagId: number) => {
        const nextTagIds = activeTagIds.includes(tagId)
            ? activeTagIds.filter((id) => id !== tagId)
            : [...activeTagIds, tagId];
        handleFilterChange({
            ...filters,
            tagIds: nextTagIds,
        });
    };

    const handleResetTagChips = () => {
        handleFilterChange({
            ...filters,
            tagIds: [],
        });
    };

    // Only older courses that hold something in this folder count: one with nothing renders
    // no section, and a heading over nothing would promise files that are not there.
    const hasOlder = olderCourses.some((older) => (olderTotals[older.id] ?? 0) > 0);
    const ownIsEmpty = ownTotal === 0;
    const autoOpenOlder = ownTotal !== null && ownTotal < AUTO_OPEN_OLDER_THRESHOLD;

    // At the right end of the bar above the rows, so a selection never pushes the list down.
    const barEnd = selectedDocuments.length > 0 ? (
        <span className="flex items-center gap-1.5">
            <span className="hidden sm:inline">
                {t('course-page.documents.selected', { amount: selectedDocuments.length })}
            </span>
            <DownloadButton documents={selectedDocuments} size={14} showText={true} className="vtk-button-sm h-7!" />
            <button
                type="button"
                onClick={() => setSelectedDocuments([])}
                className="vtk-icon-button size-7!"
                title={t('course-page.documents.clear-selection')}
                aria-label={t('course-page.documents.clear-selection')}
            >
                <X size={16} />
            </button>
        </span>
    ) : (
        <>
            {identicalTotal > 0 && (
                <a href={`#${identicalId}`} className="inline-flex items-center gap-1 font-medium text-link tabular hover:underline">
                    {t('course-page.documents.more-identical', { count: identicalTotal })}
                    <ArrowDown className="size-3.5" aria-hidden="true" />
                </a>
            )}
            {toolbarEnd}
        </>
    );

    // A handful of files is read at a glance: controls to search them only stand in the way.
    const showTools = !embedded || (expectedCount ?? 0) + relatedCount > TOOLS_THRESHOLD || hasAnyFilter;

    const tagChips = topTags.length > 0 && (
        <div
            className="flex items-center gap-1.5 max-sm:-mx-4 max-sm:w-screen max-sm:overflow-x-auto max-sm:px-4 max-sm:py-1 max-sm:scrollbar-none sm:flex-wrap"
            role="group"
            aria-label={t('course-page.documents.filter-by-tag')}
        >
            {hasActiveTagFilter && (
                <button
                    type="button"
                    onClick={handleResetTagChips}
                    className="inline-flex h-7 items-center rounded-[7px] border border-border-strong bg-surface-muted px-2.5 text-small font-medium text-fg-muted transition-colors hover:bg-surface-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
                >
                    {t('course-page.documents.all-tags')}
                </button>
            )}
            {topTags.map((tag) => {
                const active = activeTagIds.includes(tag.id);
                return (
                    <button
                        key={tag.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleToggleTagChip(tag.id)}
                        className={`inline-flex h-7 items-center rounded-[7px] border px-2.5 text-small font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus ${
                            active
                                ? 'border-info-border bg-info-bg text-info-text hover:bg-sky-100'
                                : 'border-border bg-surface text-fg-secondary hover:border-border-strong hover:bg-surface-hover hover:text-fg'
                        }`}
                    >
                        {tag.name}
                    </button>
                );
            })}
        </div>
    );

    return (
        <section aria-label={t('course-page.documents.header')}>
            {hasTaggedParts && (
                <div
                    className="vtk-tabs mb-2.5 max-w-full overflow-x-auto"
                    role="tablist"
                    aria-label={t('course-page.documents.filter-by-part')}
                >
                    {[null, ...courseParts].map((part) => (
                        <button
                            key={part ?? ''}
                            type="button"
                            role="tab"
                            aria-selected={activePart === part}
                            onClick={() => handlePartChange(part)}
                            className="vtk-tab shrink-0"
                        >
                            {part ?? t('course-page.documents.all-parts')}
                        </button>
                    ))}
                </div>
            )}

            {showTools && (
                <div className="mb-3 flex min-h-8 flex-wrap items-center gap-2">
                    <DocumentFilter
                        filters={filters}
                        onFilterChange={handleFilterChange}
                        onClearFilters={handleClearFilters}
                    />
                    <DocumentSort currentSort={sort} onSortChange={handleSortChange} />
                    {tagChips}
                </div>
            )}

            {/* An empty list has no bar of its own to hold them. */}
            {ownIsEmpty && barEnd && (
                <div className="mb-3 flex justify-end text-small text-fg-muted">{barEnd}</div>
            )}

            <div className="flex flex-col gap-3">
                {hasOlder && (
                    <h3 className="m-0 text-small font-medium text-fg-muted">
                        {t('course-page.documents.this-course')}
                    </h3>
                )}
                {ownCourses.length > 0 && (
                    <DocumentSection
                        courses={ownCourses}
                        category={category}
                        filters={filters}
                        sort={sort}
                        selectedPart={activePart}
                        emptyMessage={hasOlder && ownIsEmpty ? t('course-page.documents.none-see-older') : undefined}
                        isSelected={isSelected}
                        onToggleSelect={handleToggleSelect}
                        onSelectMany={handleSelectMany}
                        onTotal={setOwnTotal}
                        onTags={reportOwnTags}
                        onParts={reportOwnParts}
                        onFiles={setOwnFiles}
                        expectedCount={expectedCount}
                        hideCount={embedded && !hasOlder && !hasAnyFilter}
                        barEnd={barEnd}
                    />
                )}

                {identicalCourses.length > 0 && (
                    <div id={identicalId} className="scroll-mt-24">
                        <DocumentSection
                            courses={identicalCourses}
                            category={category}
                            filters={filters}
                            sort={sort}
                            selectedPart={activePart}
                            title={t('course-page.documents.identical-courses')}
                            openByDefault
                            nameCourses
                            hideFiles={ownFiles}
                            isSelected={isSelected}
                            onToggleSelect={handleToggleSelect}
                            onSelectMany={handleSelectMany}
                            onTotal={setIdenticalTotal}
                            onTags={reportIdenticalTags}
                            onParts={reportIdenticalParts}
                        />
                    </div>
                )}

                {hasOlder && (
                    <h3 className="m-0 mt-2 text-small font-medium text-fg-muted">
                        {t('course-page.documents.older-courses')}
                    </h3>
                )}
                {/* Rendered before their heading is known: each section has to load to learn
                    whether it holds anything, and hides itself when it does not. */}
                {olderCourses.map((older) => (
                    <OlderCourseSection
                        key={older.id}
                        older={older}
                        category={category}
                        filters={filters}
                        sort={sort}
                        selectedPart={activePart}
                        openByDefault={autoOpenOlder}
                        isSelected={isSelected}
                        onToggleSelect={handleToggleSelect}
                        onSelectMany={handleSelectMany}
                        onTotal={reportOlderTotal}
                        onTags={reportOlderTags}
                        onParts={reportOlderParts}
                    />
                ))}
            </div>
        </section>
    );
};

interface OlderCourseSectionProps {
    older: Course;
    category?: DocumentCategory;
    filters: DocumentFilters;
    sort: DocumentSortOptions;
    selectedPart?: string | null;
    openByDefault: boolean;
    isSelected: (document: Document) => boolean;
    onToggleSelect: (document: Document) => void;
    onSelectMany: (documents: Document[], select: boolean) => void;
    onTotal: (courseId: number, total: number) => void;
    onTags: (courseId: number, tags: Tag[]) => void;
    onParts: (courseId: number, parts: string[]) => void;
}

/** One older course: its own memoised course list and total callback, so the section's fetch stays put. */
function OlderCourseSection({ older, onTotal, onTags, onParts, ...rest }: OlderCourseSectionProps) {
    const { t } = useTranslation();
    const courses = useMemo(() => [older], [older]);
    const handleTotal = useCallback((total: number) => onTotal(older.id, total), [older.id, onTotal]);
    const handleTags = useCallback((tags: Tag[]) => onTags(older.id, tags), [older.id, onTags]);
    const handleParts = useCallback((parts: string[]) => onParts(older.id, parts), [older.id, onParts]);

    return (
        <DocumentSection
            {...rest}
            courses={courses}
            onTotal={handleTotal}
            onTags={handleTags}
            onParts={handleParts}
            // The older course's own page holds what this folder cannot show, such as its comments.
            titleHref={`/course/${older.id}`}
            titleLinkLabel={t('course-page.documents.open-course', { code: older.code })}
            title={(
                <>
                    {courseTitle(older)}
                    <span className="ml-2 font-normal text-fg-muted tabular">{older.code}</span>
                </>
            )}
        />
    );
}

export default DocumentList;
