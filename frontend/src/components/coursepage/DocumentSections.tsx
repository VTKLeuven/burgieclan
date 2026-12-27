'use client'
import Loading, { RowsSkeleton } from '@/components/loading/LoadingPage';
import CodeTabs, { codeTabs, defaultTabId, RelatedTabError, RelatedTabNote, tabIdFor, useCourseById } from '@/components/coursepage/CodeTabs';
import DocumentCategoryRow from "@/components/coursepage/DocumentCategory";
import CreateDocumentButton from '@/components/ui/CreateDocumentButton';
import IconTile from '@/components/ui/IconTile';
import SectionHeader from '@/components/ui/SectionHeader';
import { HydraCollection, useApi } from "@/hooks/useApi";
import { usePreloadedApi } from '@/components/ApiSeed';
import type { Course, DocumentCategory } from "@/types/entities";
import { convertToDocumentCategory } from "@/utils/convertToEntity";
import { useCourseUiState } from '@/utils/courseUiState';
import { ChevronsDownUp, ChevronsUpDown, FolderOpen, Upload } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { apiEndpoints } from '@/utils/apiEndpoints';

interface DocumentSectionsProps {
    course: Course;
    documentCounts?: Record<number, number>;
}

export default function DocumentSections({ course, documentCounts }: DocumentSectionsProps) {
    const readPreloadedApi = usePreloadedApi();
    const { t, i18n } = useTranslation();
    const panelId = useId();
    const categoriesEndpoint = apiEndpoints.documentCategories(i18n.language);
    const [documentCategories, setDocumentCategories] = useState<DocumentCategory[]>(() => {
        const preloaded = readPreloadedApi(categoriesEndpoint) as HydraCollection<unknown> | undefined;
        return preloaded?.['hydra:member'].map(convertToDocumentCategory) ?? [];
    });
    // Persisted per course so returning from a document or exam keeps the open folders and tab.
    const { state: uiState, patch } = useCourseUiState(course.id);
    const showEmpty = uiState.showEmptyDocs;
    const selectedTabId = uiState.docTabId;
    const openKeys = useMemo(() => new Set(uiState.openDocFolders), [uiState.openDocFolders]);

    const { request, loading } = useApi<HydraCollection<unknown>>();

    useEffect(() => {
        if (documentCategories.length > 0) return;

        async function fetchDocumentCategories() {
            const result = await request('GET', categoriesEndpoint);
            if (!result) {
                return null;
            }
            setDocumentCategories(result['hydra:member'].map(convertToDocumentCategory));
        }

        fetchDocumentCategories();
    }, [categoriesEndpoint, documentCategories.length, request]);

    const ownTotal = documentCategories.reduce((sum, category) => sum + (documentCounts?.[category.id] ?? 0), 0);
    const tabs = codeTabs(course, 'documents', ownTotal);
    const tabbed = tabs.length > 1;
    const activeTab = tabs.find((tab) => tab.id === selectedTabId) ?? tabs.find((tab) => tab.id === defaultTabId(tabs))!;
    const onRelatedTab = activeTab.id !== course.id;
    const related = useCourseById(onRelatedTab ? activeTab.id : null);

    // The course whose folders are listed, and their counts. Null while a related course loads.
    const listedCourse = onRelatedTab ? related.course : course;
    const counts = onRelatedTab ? related.course?.documentCounts : documentCounts;

    const countFor = (category: DocumentCategory) => counts?.[category.id] ?? 0;
    // Without tabs, an opened folder also lists the files of identical and older courses under
    // this course's own, so a folder counts as empty only when both are zero: after a reform the
    // new course often has nothing yet while its predecessor holds years of exams in that folder.
    // With tabs those files have a tab of their own and are left out here.
    const relatedCountFor = (category: DocumentCategory) =>
        tabbed ? 0 : course.relatedDocumentCounts?.[category.id] ?? 0;
    const totalFor = (category: DocumentCategory) => countFor(category) + relatedCountFor(category);

    // The counts exclude documents still under review, so a category holding nothing but
    // pending uploads reads as empty here. That is why hiding is reversible rather than
    // absolute: whoever just uploaded can still reach the folder through the toggle.
    // convertToCourse leaves documentCounts undefined when the payload has no counts at
    // all. Every category would read as empty then, so fall back to showing the full grid
    // rather than blanking the section on a shape we did not expect.
    const hasCounts = counts !== undefined;
    const emptyCategories = hasCounts
        ? documentCategories.filter((category) => totalFor(category) === 0)
        : [];
    const visibleCategories = showEmpty || !hasCounts
        ? documentCategories
        : documentCategories.filter((category) => totalFor(category) > 0);

    // Expand all targets visible non-empty folders; when showEmpty is on and every visible
    // folder is empty, fall back to expanding all visible folders.
    const nonEmptyVisible = visibleCategories.filter((category) => !hasCounts || totalFor(category) > 0);
    const expandableCategories = nonEmptyVisible.length > 0 ? nonEmptyVisible : visibleCategories;
    const expandableKeys = listedCourse
        ? expandableCategories.map((category) => `${listedCourse.id}:${category.id}`)
        : [];
    const allExpanded = expandableKeys.length > 0 && expandableKeys.every((key) => openKeys.has(key));

    const toggleCategory = useCallback((key: string) => {
        patch((previous) => {
            const exists = previous.openDocFolders.includes(key);
            return {
                openDocFolders: exists
                    ? previous.openDocFolders.filter((item) => item !== key)
                    : [...previous.openDocFolders, key],
            };
        });
    }, [patch]);

    const handleSelectTab = useCallback((id: number) => {
        patch({ docTabId: id });
    }, [patch]);

    const handleToggleShowEmpty = useCallback(() => {
        patch((previous) => ({ showEmptyDocs: !previous.showEmptyDocs }));
    }, [patch]);

    const handleToggleExpandAll = () => {
        if (!listedCourse || expandableKeys.length === 0) return;
        const prefix = `${listedCourse.id}:`;
        patch((previous) => {
            const next = new Set(previous.openDocFolders);
            const currentlyAllExpanded = expandableKeys.every((key) => next.has(key));
            if (currentlyAllExpanded) {
                return {
                    openDocFolders: previous.openDocFolders.filter((key) => !key.startsWith(prefix)),
                };
            }
            for (const key of expandableKeys) {
                next.add(key);
            }
            return { openDocFolders: Array.from(next) };
        });
    };

    const listedCourseId = listedCourse?.id;
    const toggleHandlers = useMemo(() => {
        const map = new Map<string, () => void>();
        if (listedCourseId === undefined) return map;
        for (const category of documentCategories) {
            const key = `${listedCourseId}:${category.id}`;
            map.set(key, () => toggleCategory(key));
        }
        return map;
    }, [documentCategories, listedCourseId, toggleCategory]);

    let body;
    if (loading) {
        body = <Loading compact />;
    } else if (onRelatedTab && related.failed) {
        body = <RelatedTabError tab={activeTab} />;
    } else if (!listedCourse) {
        body = <RowsSkeleton rows={Math.min(Math.max(activeTab.count, 2), 5)} className="skeleton-in" />;
    } else if (visibleCategories.length === 0) {
        body = (
            <div className="flex flex-wrap items-center gap-3.5 rounded-card bg-surface-muted p-4">
                <IconTile tone="yellow" className="size-10 rounded-control [&_svg]:size-5"><Upload /></IconTile>
                <p className="m-0 min-w-[12rem] flex-1 text-body text-fg-muted">{t('course-page.no-documents-yet')}</p>
                {!onRelatedTab && <CreateDocumentButton initialData={{ course }} size={16} />}
            </div>
        );
    } else {
        body = (
            <div className="vtk-list">
                {visibleCategories.map((category) => {
                    const key = `${listedCourse.id}:${category.id}`;
                    return (
                        <DocumentCategoryRow
                            key={key}
                            category={category}
                            course={listedCourse}
                            count={countFor(category)}
                            relatedCount={relatedCountFor(category)}
                            onlyThisCourse={tabbed}
                            open={openKeys.has(key)}
                            onToggle={toggleHandlers.get(key) ?? (() => toggleCategory(key))}
                        />
                    );
                })}
            </div>
        );
    }

    const showExpandAll = !loading && Boolean(listedCourse && expandableKeys.length > 0);
    const showEmptyToggle = !loading && Boolean(listedCourse && emptyCategories.length > 0);
    const headerAction = showExpandAll || showEmptyToggle ? (
        <>
            {showExpandAll && (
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
                        ? t('course-page.collapse-all-categories')
                        : t('course-page.expand-all-categories')}
                </button>
            )}
            {showEmptyToggle && (
                <button
                    type="button"
                    onClick={handleToggleShowEmpty}
                    aria-expanded={showEmpty}
                    className="vtk-button vtk-button-sm vtk-button-ghost"
                >
                    {showEmpty
                        ? t('course-page.hide-empty-categories')
                        : t('course-page.show-empty-categories', { count: emptyCategories.length })}
                </button>
            )}
        </>
    ) : undefined;

    return (
        <section aria-labelledby="documents-heading">
            <SectionHeader
                id="documents-heading"
                icon={<FolderOpen />}
                tile
                title={t('course-page.files')}
                count={documentCounts !== undefined ? ownTotal : undefined}
                action={headerAction}
            />
            {tabbed ? (
                <>
                    <CodeTabs tabs={tabs} activeId={activeTab.id} onSelect={handleSelectTab} kind="documents" panelId={panelId} />
                    <div
                        key={activeTab.id}
                        id={panelId}
                        role="tabpanel"
                        aria-labelledby={tabIdFor(panelId, activeTab.id)}
                        className="page-in"
                    >
                        <RelatedTabNote tab={activeTab} />
                        {body}
                    </div>
                </>
            ) : body}
        </section>
    );
}
