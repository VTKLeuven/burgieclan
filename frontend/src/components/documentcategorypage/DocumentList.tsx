import DocumentFilter, { countActiveFilters } from '@/components/documentcategorypage/DocumentFilter';
import DocumentSection, { type SectionToolbarState } from '@/components/documentcategorypage/DocumentSection';
import DocumentSort from '@/components/documentcategorypage/DocumentSort';
import DownloadButton from '@/components/ui/DownloadButton';
import { DocumentFilters, DocumentSortOptions } from '@/hooks/useRetrieveDocuments';
import type { Course, Document, DocumentCategory, Tag } from '@/types/entities';
import { courseTitle } from '@/utils/courseName';
import { Filter, X } from 'lucide-react';
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

const MAX_TAG_CHIPS = 8;
const AUTO_OPEN_OLDER_THRESHOLD = 5;
/** With fewer documents than this, a tag they all have may still be what a reader looks for. */
const MIN_DOCUMENTS_FOR_QUIET_TAG = 3;

/** The tags of one section's documents (once per document that has it) and how many documents there are. */
interface SectionTags {
    tags: Tag[];
    documents: number;
}

/** The tags every one of these documents has. */
function tagsOnEvery(tags: Tag[], documents: number): number[] {
    if (documents < MIN_DOCUMENTS_FOR_QUIET_TAG) {
        return [];
    }
    const counts = new Map<number, number>();
    tags.forEach((tag) => counts.set(tag.id, (counts.get(tag.id) ?? 0) + 1));
    return Array.from(counts).filter(([, count]) => count >= documents).map(([id]) => id);
}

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

function sameList<T>(prev: T[] | undefined, next: T[]): boolean {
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
    /** Extra controls at the right end of the toolbar, e.g. a link to the folder's own page. */
    toolbarEnd?: React.ReactNode;
    /** How many documents the folder is known to hold, so the skeleton has the list's height. */
    expectedCount?: number;
    /**
     * List this course's own files only, without its identical and older courses. The course page
     * shows those under a tab of their own, so mixing them in here would count them twice.
     */
    onlyThisCourse?: boolean;
    /** In a frame of its own, for a page; inside a folder's row the list needs none. */
    framed?: boolean;
}

/**
 * A folder of one course, the way the old Burgieclan folder showed it: the course's own files
 * first, then the files of the courses it replaced.
 *
 * - "This course" also lists the identical courses (the same subject under another code, e.g.
 *   the Dutch and English version), because a student cannot tell them apart. A Seafile file
 *   on both is shown once.
 * - Every older course gets its own collapsible section, named by its code, so a 2015 exam of
 *   H01S4A stays recognisable as such instead of mixing in with the current course's.
 *
 * Filters, sorting and the download selection apply to every section at once. A course
 * without identical or older courses renders exactly one section, without headings.
 */
const DocumentList: React.FC<DocumentListProps> = ({ course, category, toolbarEnd, expectedCount, onlyThisCourse = false, framed = false }) => {
    const { t } = useTranslation();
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
    const [tagsState, setTagsState] = useState<{ scopeKey: string; bySection: Record<string, SectionTags> }>({
        scopeKey,
        bySection: {},
    });
    const sectionTags = useMemo(
        () => (tagsState.scopeKey === scopeKey ? tagsState.bySection : {}),
        [tagsState, scopeKey],
    );
    // Per section, from the unfiltered list, so a label does not come and go with the filters.
    const [quietState, setQuietState] = useState<{ scopeKey: string; bySection: Record<string, number[]> }>({
        scopeKey,
        bySection: {},
    });
    const quietTags = useMemo(
        () => (quietState.scopeKey === scopeKey ? quietState.bySection : {}),
        [quietState, scopeKey],
    );
    const [filterOpen, setFilterOpen] = useState(false);
    const chipsId = useId();
    const [partsState, setPartsState] = useState<{ scopeKey: string; bySection: Record<string, string[]> }>({
        scopeKey,
        bySection: {},
    });
    const sectionParts = useMemo(
        () => (partsState.scopeKey === scopeKey ? partsState.bySection : {}),
        [partsState, scopeKey],
    );

    const activeTagIds = filters.tagIds ?? [];
    const hasActiveTagFilter = activeTagIds.length > 0 || (filters.tagNames?.length ?? 0) > 0;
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

    const ownCourses = useMemo(
        () => {
            if (!course) return [];
            if (onlyThisCourse) return [course];
            return [course, ...(course.identicalCourses ?? []).filter((c) => c.id !== course.id)];
        },
        [course, onlyThisCourse],
    );
    const olderCourses = useMemo(() => (onlyThisCourse ? [] : course?.oldCourses ?? []), [course, onlyThisCourse]);

    // Returns the same object when nothing changed, so a section reporting its total on every
    // render does not re-render the list in a loop.
    const reportOlderTotal = useCallback((courseId: number, total: number) => {
        setOlderTotals((prev) => (prev[courseId] === total ? prev : { ...prev, [courseId]: total }));
    }, []);

    // Keep the unfiltered tag frequencies across sections so clicking a chip does not make
    // the sibling chips disappear while the reader is switching between them.
    const reportSectionTags = useCallback((sectionKey: string, tags: Tag[], onPage: number, total: number) => {
        if (!hasAnyFilterRef.current) {
            const quiet = tagsOnEvery(tags, onPage);
            setQuietState((prev) => {
                const base = prev.scopeKey === scopeKey ? prev.bySection : {};
                return sameList(base[sectionKey], quiet) ? prev : { scopeKey, bySection: { ...base, [sectionKey]: quiet } };
            });
        }
        if (hasActiveTagFilterRef.current) {
            return;
        }
        setTagsState((prev) => {
            const base = prev.scopeKey === scopeKey ? prev.bySection : {};
            if (base[sectionKey]?.documents === total && sameTagList(base[sectionKey].tags, tags)) {
                return prev.scopeKey === scopeKey ? prev : { scopeKey, bySection: base };
            }
            return { scopeKey, bySection: { ...base, [sectionKey]: { tags, documents: total } } };
        });
    }, [scopeKey]);

    const reportOwnTags = useCallback(
        (tags: Tag[], onPage: number, total: number) => reportSectionTags('own', tags, onPage, total),
        [reportSectionTags],
    );

    const reportOlderTags = useCallback(
        (courseId: number, tags: Tag[], onPage: number, total: number) => (
            reportSectionTags(String(courseId), tags, onPage, total)
        ),
        [reportSectionTags],
    );

    const reportSectionParts = useCallback((sectionKey: string, parts: string[]) => {
        if (hasAnyFilterRef.current) {
            return;
        }
        setPartsState((prev) => {
            const base = prev.scopeKey === scopeKey ? prev.bySection : {};
            const merged = Array.from(new Set([...(base[sectionKey] ?? []), ...parts]));
            if (sameList(base[sectionKey], merged)) {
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

    const topTags = useMemo(() => {
        const counts = new Map<number, { tag: Tag; count: number }>();
        let documents = 0;
        for (const section of Object.values(sectionTags)) {
            documents += section.documents;
            for (const tag of section.tags) {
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
            // A tag on every document filters nothing out. With only a few results left, what counts
            // is whether every document had it before the other filters.
            .filter(({ tag, count }) => (documents < MIN_DOCUMENTS_FOR_QUIET_TAG
                ? !Object.keys(sectionTags).every((key) => !sectionTags[key].documents || quietTags[key]?.includes(tag.id))
                : count < documents))
            .sort((a, b) => b.count - a.count || (a.tag.name ?? '').localeCompare(b.tag.name ?? ''))
            .slice(0, MAX_TAG_CHIPS)
            .map((entry) => entry.tag);
    }, [sectionTags, quietTags]);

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
            tagNames: [],
        });
    };

    // Only older courses that hold something in this folder count: one with nothing renders
    // no section, and a heading over nothing would promise files that are not there.
    const hasOlder = olderCourses.some((older) => (olderTotals[older.id] ?? 0) > 0);
    const ownIsEmpty = ownTotal === 0;
    const autoOpenOlder = ownTotal !== null && ownTotal < AUTO_OPEN_OLDER_THRESHOLD;

    const activeFilterCount = countActiveFilters(filters);
    const hasChips = topTags.length > 0;
    const selecting = selectedDocuments.length > 0;

    const filterProps = {
        filters,
        onFilterChange: handleFilterChange,
        onClearFilters: handleClearFilters,
        course,
        category,
    };

    const tagChips = hasChips && filterOpen && !selecting && (
        <div
            id={chipsId}
            className="flex flex-wrap items-center gap-1.5 px-4 pb-3"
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
            <DocumentFilter {...filterProps} more />
        </div>
    );

    // One quiet line; with something selected it is about the selection instead.
    const toolbar = ({ total, allSelected, selectingAll, onToggleSelectAll }: SectionToolbarState) => (
        <div className="border-b border-border">
            {selecting ? (
                <div className="flex min-h-12 flex-wrap items-center gap-1.5 bg-tile-soft py-1.5 pr-2 pl-4">
                    <span className="mr-auto text-small font-medium text-on-tile-soft" aria-live="polite">
                        {t('course-page.documents.selected', { amount: selectedDocuments.length })}
                    </span>
                    {total !== null && total > 0 && (
                        <button
                            type="button"
                            onClick={onToggleSelectAll}
                            disabled={selectingAll}
                            className="vtk-button vtk-button-sm vtk-button-ghost"
                        >
                            {t(allSelected ? 'course-page.documents.deselect-all' : 'course-page.documents.select-all')}
                        </button>
                    )}
                    <DownloadButton documents={selectedDocuments} size={16} showText={true} className="vtk-button-sm" />
                    <button
                        type="button"
                        onClick={() => setSelectedDocuments([])}
                        className="vtk-icon-button"
                        title={t('course-page.documents.clear-selection')}
                        aria-label={t('course-page.documents.clear-selection')}
                    >
                        <X size={16} />
                    </button>
                </div>
            ) : (
                <div className="flex min-h-12 items-center gap-0.5 px-1.5 py-1.5">
                    {hasChips ? (
                        <button
                            type="button"
                            onClick={() => setFilterOpen(!filterOpen)}
                            aria-expanded={filterOpen}
                            aria-controls={chipsId}
                            className={`vtk-button vtk-button-sm vtk-button-ghost ${activeFilterCount > 0 ? 'bg-info-bg! text-info-text!' : filterOpen ? 'bg-neutral-150!' : ''}`}
                        >
                            <Filter size={16} className={activeFilterCount > 0 ? 'text-info-text!' : ''} aria-hidden="true" />
                            {t('document.filter')}
                            {activeFilterCount > 0 && <span className="tabular">{activeFilterCount}</span>}
                        </button>
                    ) : (
                        <DocumentFilter {...filterProps} />
                    )}
                    <DocumentSort currentSort={sort} onSortChange={handleSortChange} />
                    <div className="ml-auto flex shrink-0 items-center gap-2 pr-1">
                        {/* The folder's row above already counts them; a page of its own has no such row. */}
                        {total !== null && (hasAnyFilter || !toolbarEnd) && (
                            <span className="pr-1.5 text-small text-fg-muted tabular" aria-live="polite">
                                {total === 1
                                    ? t('course-page.document-count.one')
                                    : t('course-page.document-count.other', { count: total })}
                            </span>
                        )}
                        {toolbarEnd}
                    </div>
                </div>
            )}
            {tagChips}
        </div>
    );

    return (
        <section aria-label={t('course-page.documents.header')} className={framed ? 'vtk-panel overflow-hidden' : undefined}>
            {hasTaggedParts && (
                <div className="px-3 pt-3">
                    <div
                        className="vtk-tabs max-w-full overflow-x-auto"
                        role="tablist"
                        aria-label={t('course-page.documents.filter-by-part')}
                    >
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activePart === null}
                            onClick={() => handlePartChange(null)}
                            className="vtk-tab shrink-0"
                        >
                            {t('course-page.documents.all-parts')}
                        </button>
                        {courseParts.map((part) => (
                            <button
                                key={part}
                                type="button"
                                role="tab"
                                aria-selected={activePart === part}
                                onClick={() => handlePartChange(part)}
                                className="vtk-tab shrink-0"
                            >
                                {part}
                            </button>
                        ))}
                    </div>
                </div>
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
                    selecting={selecting}
                    onToggleSelect={handleToggleSelect}
                    onSelectMany={handleSelectMany}
                    onTotal={setOwnTotal}
                    onTags={reportOwnTags}
                    quietTagIds={quietTags.own}
                    onParts={reportOwnParts}
                    expectedCount={expectedCount}
                    toolbar={toolbar}
                />
            )}

            {hasOlder && (
                <h3 className="m-0 border-t border-border bg-surface-muted px-4 py-2 text-small font-medium text-fg-muted">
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
                    selecting={selecting}
                    quietTagIds={quietTags[older.id]}
                    onToggleSelect={handleToggleSelect}
                    onSelectMany={handleSelectMany}
                    onTotal={reportOlderTotal}
                    onTags={reportOlderTags}
                    onParts={reportOlderParts}
                />
            ))}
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
    onTags: (courseId: number, tags: Tag[], onPage: number, total: number) => void;
    selecting: boolean;
    quietTagIds?: number[];
    onParts: (courseId: number, parts: string[]) => void;
}

/** One older course: its own memoised course list and total callback, so the section's fetch stays put. */
function OlderCourseSection({ older, onTotal, onTags, onParts, ...rest }: OlderCourseSectionProps) {
    const { t } = useTranslation();
    const courses = useMemo(() => [older], [older]);
    const handleTotal = useCallback((total: number) => onTotal(older.id, total), [older.id, onTotal]);
    const handleTags = useCallback(
        (tags: Tag[], onPage: number, total: number) => onTags(older.id, tags, onPage, total),
        [older.id, onTags],
    );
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
                    <span className="font-mono text-fg-muted">{older.code}</span>
                    {' '}
                    {courseTitle(older)}
                </>
            )}
        />
    );
}

export default DocumentList;
