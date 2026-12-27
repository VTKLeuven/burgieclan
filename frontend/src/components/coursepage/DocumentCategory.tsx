'use client'

import Collapse from '@/components/ui/Collapse';
import DocumentList from '@/components/documentcategorypage/DocumentList';
import ApiPrefetchLink from '@/components/ui/ApiPrefetchLink';
import DownloadButton from '@/components/ui/DownloadButton';
import { cn } from '@/lib/utils';
import type { Course, DocumentCategory as DocumentCategoryEntity } from '@/types/entities';
import { categoryPageCourseEndpoint } from '@/utils/courseEndpoints';
import { ArrowUpRight, ChevronRight, Folder, FolderOpen } from "lucide-react";
import { memo, useId } from 'react';
import { useTranslation } from "react-i18next";

interface DocumentCategoryProps {
    category: DocumentCategoryEntity;
    course: Course;
    count?: number;
    /** Documents of identical and older courses, which the folder also lists below the course's own. */
    relatedCount?: number;
    /** List only this course's own files when opened; see DocumentList. */
    onlyThisCourse?: boolean;
    open: boolean;
    onToggle: () => void;
}

/**
 * One folder of a course as a disclosure row: opening it lists the folder's documents right here,
 * with the same filter, sort and selection as the folder's own page, which stays one click away
 * for a link to share or a view with more room.
 */
function DocumentCategory({ category, course, count = 0, relatedCount = 0, onlyThisCourse = false, open, onToggle }: DocumentCategoryProps) {
    const { t, i18n } = useTranslation();
    const regionId = useId();
    const href = `/course/${course.id}/documents/category/${category.id}`;

    const ownLabel = count === 0
        ? t('course-page.document-count.zero')
        : count === 1
            ? t('course-page.document-count.one')
            : t('course-page.document-count.other', { count });
    const countLabel = relatedCount > 0
        ? `${ownLabel}, ${t('course-page.document-count.related', { count: relatedCount })}`
        : ownLabel;
    const isEmpty = count === 0 && relatedCount === 0;

    const FolderIcon = open ? FolderOpen : Folder;

    return (
        <div>
            {/* The download is a button of its own beside the one that opens the folder. */}
            <div className="vtk-list-row-hover flex items-center pr-2 transition-colors">
                <button
                    type="button"
                    onClick={onToggle}
                    aria-expanded={open}
                    aria-controls={regionId}
                    className="vtk-list-row group min-w-0 flex-1 cursor-pointer border-0 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                >
                    <ChevronRight
                        className={cn(
                            'size-4 shrink-0 text-fg-placeholder transition-transform duration-150 group-hover:text-icon',
                            open && 'rotate-90 text-icon',
                        )}
                        aria-hidden="true"
                    />
                    <FolderIcon
                        className={cn('size-4 shrink-0 transition-colors duration-150', open ? 'text-icon-strong' : 'text-icon')}
                        aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 truncate text-body font-medium text-fg">{category.name}</span>
                    <span className={cn('shrink-0 text-small tabular', isEmpty ? 'text-fg-placeholder' : 'text-fg-muted')}>
                        {countLabel}
                    </span>
                </button>
                <span className="flex min-w-8 shrink-0 justify-end sm:w-24">
                    {count > 0 && <DownloadButton courses={[course]} category={category} size={16} showSize />}
                </span>
            </div>

            <Collapse open={open} id={regionId} role="region" aria-label={category.name} className="border-t border-border bg-surface-muted p-3 sm:p-4">
                <DocumentList
                    course={course}
                    category={category}
                    expectedCount={count}
                    onlyThisCourse={onlyThisCourse}
                    toolbarEnd={
                        <ApiPrefetchLink
                            href={href}
                            apiEndpoints={[
                                categoryPageCourseEndpoint(course.id),
                                `/api/document_categories/${category.id}?lang=${i18n.language}`,
                            ]}
                            className="inline-flex h-8 items-center gap-1 rounded-control px-2 text-small font-medium text-fg-muted transition-colors hover:bg-neutral-150 hover:text-fg"
                        >
                            {t('course-page.open-category')}
                            <ArrowUpRight className="size-3.5" aria-hidden="true" />
                        </ApiPrefetchLink>
                    }
                />
            </Collapse>
        </div>
    );
}

export default memo(DocumentCategory);
