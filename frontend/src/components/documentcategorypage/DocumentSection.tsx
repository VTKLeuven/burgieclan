import DocumentListItem from '@/components/documentcategorypage/DocumentListItem';
import Pagination from '@/components/ui/Pagination';
import { apiGet, HydraCollection, isErrorResponse } from '@/hooks/useApi';
import useRetrieveDocuments, { buildDocumentsQueryUrl, DocumentFilters, DocumentSortOptions } from '@/hooks/useRetrieveDocuments';
import type { Course, Document, DocumentCategory, Tag } from '@/types/entities';
import { convertToDocument } from '@/utils/convertToEntity';
import { formatAcademicYear } from '@/utils/documentTitle';
import ApiPrefetchLink from '@/components/ui/ApiPrefetchLink';
import { Bone } from '@/components/loading/LoadingPage';
import { ArrowUpRight, ChevronRight } from 'lucide-react';
import React, { useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

const ITEMS_PER_PAGE = 50;

/** What the toolbar above a section needs to know about it. */
export interface SectionToolbarState {
    /** How many documents there are, over all pages; null while they load. */
    total: number | null;
    allSelected: boolean;
    selectingAll: boolean;
    onToggleSelectAll: () => void;
}

interface DocumentSectionProps {
    /** The courses whose documents this section lists, the first being the one it is about. */
    courses: Course[];
    category?: DocumentCategory;
    filters: DocumentFilters;
    sort: DocumentSortOptions;
    selectedPart?: string | null;
    /** Heading of a collapsible section; a section without one is always open. */
    title?: React.ReactNode;
    /** Opens a collapsed section, e.g. when the course itself has nothing in this category. */
    openByDefault?: boolean;
    /** A page the section's heading belongs to, e.g. the older course's own page with its comments. */
    titleHref?: string;
    titleLinkLabel?: string;
    emptyMessage?: string;
    isSelected: (document: Document) => boolean;
    onToggleSelect: (document: Document) => void;
    onSelectMany: (documents: Document[], select: boolean) => void;
    onTotal?: (total: number) => void;
    /** The tags of the documents on this page, how many documents those are, and how many there are in all. */
    onTags?: (tags: Tag[], onPage: number, total: number) => void;
    /** Tags every document here has: they tell nothing about one of them, so the rows leave them out. */
    quietTagIds?: number[];
    /** Something is selected: every row shows its box, and the section can be selected whole. */
    selecting: boolean;
    /** The bar above the documents of a section without a heading. */
    toolbar?: (state: SectionToolbarState) => React.ReactNode;
    onParts?: (parts: string[]) => void;
    /** How many documents the section is known to hold, so its skeleton has the list's height. */
    expectedCount?: number;
}

/** Widths that vary from row to row, so the skeleton reads as a list of names. */
const ROW_WIDTHS = ['52%', '38%', '61%', '44%', '57%', '35%', '48%', '41%'];

const NO_TAGS: number[] = [];

/** The year in the margin, its documents beside it; on a phone the year stands above them. */
const YEAR_GROUP = 'sm:grid sm:grid-cols-[112px_minmax(0,1fr)]';

/**
 * The list while it loads, row for row as it will be drawn, so opening a folder slides open to
 * its real height once and the documents take the rows' place instead of pushing the page down
 * after a spinner.
 */
function SectionSkeleton({ rows, yearColumn }: { rows: number; yearColumn: boolean }) {
    return (
        <div role="status" aria-busy="true" className="divide-y divide-border">
            <span className="sr-only">Loading…</span>
            {Array.from({ length: rows }, (_, index) => (
                <div key={index} className="flex h-11 items-center gap-3.5 px-4">
                    {yearColumn && <Bone className="hidden h-3.5 w-[84px] shrink-0 sm:block" />}
                    <Bone className="h-3 w-8 shrink-0" />
                    <Bone className="h-3.5" style={{ width: ROW_WIDTHS[index % ROW_WIDTHS.length] }} />
                </div>
            ))}
        </div>
    );
}

/**
 * One file shown once. A migrated Seafile file can sit on two identical courses at the same
 * time; keep the copy on the course the section is about, otherwise the first one listed.
 */
function dedupeBySeafileFile(documents: Document[], preferredCourseId: number): Document[] {
    const kept = new Map<string, Document>();
    const result: Document[] = [];
    for (const document of documents) {
        const key = document.seafileFileId;
        if (!key) {
            result.push(document);
            continue;
        }
        const existing = kept.get(key);
        if (!existing) {
            kept.set(key, document);
            result.push(document);
        } else if (document.course?.id === preferredCourseId && existing.course?.id !== preferredCourseId) {
            result[result.indexOf(existing)] = document;
            kept.set(key, document);
        }
    }
    return result;
}

/** Consecutive runs of the same academic year, in the order the server sorted them. */
function groupByYear(documents: Document[]): { year: string | null; documents: Document[] }[] {
    const groups: { year: string | null; documents: Document[] }[] = [];
    for (const document of documents) {
        const year = document.year?.trim() || null;
        const last = groups[groups.length - 1];
        if (last && last.year === year) {
            last.documents.push(document);
        } else {
            groups.push({ year, documents: [document] });
        }
    }
    return groups;
}

const DocumentSection: React.FC<DocumentSectionProps> = ({
    courses,
    category,
    filters,
    sort,
    selectedPart = null,
    title,
    openByDefault = false,
    titleHref,
    titleLinkLabel,
    emptyMessage,
    isSelected,
    onToggleSelect,
    onSelectMany,
    onTotal,
    onTags,
    onParts,
    expectedCount,
    quietTagIds = NO_TAGS,
    selecting,
    toolbar,
}) => {
    const { t } = useTranslation();
    const contentId = useId();
    const collapsible = title !== undefined;
    // null until the reader clicks the header: until then the section follows openByDefault,
    // which the list only learns once the course's own documents have loaded.
    const [userOpen, setUserOpen] = useState<boolean | null>(null);
    const open = !collapsible || (userOpen ?? openByDefault);

    // The page belongs to one filter, part, and order: changing any of them makes page 3 of the
    // old result meaningless, so a page chosen for a different query reads as page 1.
    const effectiveFilters = useMemo(
        () => (selectedPart ? { ...filters, part: selectedPart } : filters),
        [filters, selectedPart],
    );
    const hasNonPartFilter = Boolean(
        filters.name
        || filters.year
        || filters.creator
        || (filters.tagIds?.length ?? 0) > 0
        || (filters.tagNames?.length ?? 0) > 0,
    );
    const queryKey = JSON.stringify([effectiveFilters, sort]);
    const scopeQueryKey = JSON.stringify([courses.map((c) => c.id), category?.id ?? null, effectiveFilters, sort]);
    const [pageState, setPageState] = useState({ queryKey, page: 1 });
    const page = pageState.queryKey === queryKey ? pageState.page : 1;
    const setPage = (next: number) => setPageState({ queryKey, page: next });
    const [allSectionCache, setAllSectionCache] = useState<{ scopeQueryKey: string; documents: Document[] } | null>(null);
    const [selectingAll, setSelectingAll] = useState(false);

    const { documents, loading, totalItems } = useRetrieveDocuments(
        page,
        ITEMS_PER_PAGE,
        courses,
        category,
        false,
        effectiveFilters,
        sort,
        false,
    );

    useEffect(() => {
        if (!loading) {
            onTotal?.(totalItems);
        }
    }, [loading, totalItems, onTotal]);

    const deduped = useMemo(
        () => (courses.length > 1 ? dedupeBySeafileFile(documents, courses[0].id) : documents),
        [documents, courses],
    );
    const shown = deduped;

    useEffect(() => {
        if (!loading && onTags) {
            const tags: Tag[] = [];
            for (const doc of shown) {
                for (const tag of doc.tags ?? []) {
                    if (!tag.hidden && tag.name) {
                        tags.push(tag);
                    }
                }
            }
            onTags(tags, shown.length, Math.max(shown.length, totalItems > ITEMS_PER_PAGE ? totalItems : 0));
        }
    }, [loading, shown, totalItems, onTags]);

    useEffect(() => {
        // Report tagged parts only from unfiltered queries so active search/tag/part filters
        // never wipe out the part tab bar.
        if (!loading && onParts && selectedPart === null && !hasNonPartFilter) {
            const parts: string[] = [];
            for (const doc of deduped) {
                for (const part of doc.parts ?? []) {
                    if (part && !parts.includes(part)) {
                        parts.push(part);
                    }
                }
            }
            onParts(parts);
        }
    }, [loading, deduped, onParts, selectedPart, hasNonPartFilter]);
    const hasMultiplePages = totalItems > ITEMS_PER_PAGE;
    const cachedAllSectionDocs = allSectionCache?.scopeQueryKey === scopeQueryKey ? allSectionCache.documents : null;
    // The server counts every row; the copies hidden above are not files the reader will see.
    // Once all pages are fetched for a multi-page selection, the deduped count is exact too.
    const shownTotal = cachedAllSectionDocs
        ? cachedAllSectionDocs.length
        : totalItems - (documents.length - deduped.length);
    const courseParts = courses[0]?.parts;
    const groups = useMemo(
        () => (sort.field === 'year' ? groupByYear(shown) : []),
        [shown, sort.field],
    );
    const yearColumn = sort.field === 'year';
    const selectionPool = hasMultiplePages ? cachedAllSectionDocs : shown;
    const allSelected = selectionPool !== null && selectionPool.length > 0 && selectionPool.every(isSelected);

    const handleToggleSelectAll = async () => {
        if (selectingAll) return;

        if (!hasMultiplePages) {
            onSelectMany(shown, !allSelected);
            return;
        }

        if (cachedAllSectionDocs) {
            onSelectMany(cachedAllSectionDocs, !allSelected);
            return;
        }

        setSelectingAll(true);
        try {
            const url = buildDocumentsQueryUrl({
                pagination: false,
                course: courses,
                category,
                onlyUserDocuments: false,
                filters: effectiveFilters,
                sort,
                includeFileMetadata: false,
            });
            const response = await apiGet(url);
            if (!response || isErrorResponse(response)) {
                return;
            }
            const rawMembers = Array.isArray(response)
                ? response
                : (response as HydraCollection<unknown>)['hydra:member'];
            if (!Array.isArray(rawMembers)) {
                return;
            }
            const fetched = rawMembers.map(convertToDocument);
            const allDocs = courses.length > 1 ? dedupeBySeafileFile(fetched, courses[0].id) : fetched;
            setAllSectionCache({ scopeQueryKey, documents: allDocs });
            const alreadyAllSelected = allDocs.length > 0 && allDocs.every(isSelected);
            onSelectMany(allDocs, !alreadyAllSelected);
        } finally {
            setSelectingAll(false);
        }
    };

    // A collapsed section with nothing in it is noise; a section without a title is the
    // course's own list and stays, so its empty message can point at the ones below.
    if (collapsible && !loading && totalItems === 0) {
        return null;
    }

    const row = (document: Document) => (
        <DocumentListItem
            key={document.id}
            document={document}
            isSelected={isSelected(document)}
            onToggleSelect={onToggleSelect}
            selecting={selecting}
            quietTagIds={quietTagIds}
            showYear={!yearColumn}
            courseBadge={courses.length > 1 && document.course?.id !== courses[0].id
                ? document.course?.code
                : undefined}
            courseParts={document.course?.parts ?? courseParts}
        />
    );

    const body = loading ? (
        <SectionSkeleton rows={Math.max(1, Math.min(expectedCount ?? 3, 8))} yearColumn={yearColumn} />
    ) : shown.length === 0 ? (
        <p className="m-0 px-4 py-6 text-small text-fg-muted">{emptyMessage ?? t('course-page.documents.no-documents')}</p>
    ) : (
        <>
            <div className="divide-y divide-border">
                {yearColumn
                    ? groups.map((group, index) => (
                        <div key={`${group.year ?? 'none'}-${index}`} className={YEAR_GROUP}>
                            <h4 className={`m-0 pl-4 pt-3 sm:pb-3 ${group.year ? 'text-body leading-5 font-semibold text-fg tabular' : 'text-small leading-5 font-medium text-fg-muted'}`}>
                                {group.year ? formatAcademicYear(group.year) : t('course-page.documents.no-year')}
                            </h4>
                            <div className="min-w-0 divide-y divide-border">{group.documents.map(row)}</div>
                        </div>
                    ))
                    : shown.map(row)}
            </div>

            {totalItems > ITEMS_PER_PAGE && (
                <div className="border-t border-border px-4 py-3">
                    <Pagination totalAmount={totalItems} currentPage={page} itemsPerPage={ITEMS_PER_PAGE} onPageChange={setPage} />
                </div>
            )}
        </>
    );

    if (!collapsible) {
        return (
            <>
                {toolbar?.({
                    total: loading ? null : shownTotal,
                    allSelected,
                    selectingAll,
                    onToggleSelectAll: () => { void handleToggleSelectAll(); },
                })}
                {body}
            </>
        );
    }

    return (
        <section className="border-t border-border">
            {/* The toggle and the link sit side by side: a link inside a button is not valid HTML. */}
            <div className="flex items-center">
            <button
                type="button"
                aria-expanded={open}
                aria-controls={contentId}
                onClick={() => setUserOpen(!open)}
                className="group flex h-11 min-w-0 flex-1 items-center gap-2.5 px-4 text-left hover:bg-surface-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
            >
                <ChevronRight
                    className={`size-4 shrink-0 text-fg-placeholder transition-transform duration-150 group-hover:text-icon ${open ? 'rotate-90' : ''}`}
                    aria-hidden="true"
                />
                <span className="min-w-0 flex-1 truncate text-body font-medium text-fg">{title}</span>
                {!loading && (
                    <span className="shrink-0 text-small text-fg-muted tabular">
                        {totalItems === 1
                            ? t('course-page.document-count.one')
                            : t('course-page.document-count.other', { count: totalItems })}
                    </span>
                )}
            </button>
            {open && selecting && !loading && (
                <button
                    type="button"
                    onClick={() => { void handleToggleSelectAll(); }}
                    disabled={selectingAll}
                    className="vtk-button vtk-button-sm vtk-button-ghost shrink-0"
                >
                    {t(allSelected ? 'course-page.documents.deselect-all' : 'course-page.documents.select-all')}
                </button>
            )}
            {titleHref && (
                <ApiPrefetchLink
                    href={titleHref}
                    className="inline-flex h-11 shrink-0 items-center gap-1 px-3 text-small font-medium text-fg-muted transition-colors hover:bg-surface-muted hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                    aria-label={titleLinkLabel}
                    title={titleLinkLabel}
                >
                    <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </ApiPrefetchLink>
            )}
            </div>
            {open && (
                <div id={contentId} className="border-t border-border">
                    {body}
                </div>
            )}
        </section>
    );
};

export default DocumentSection;
