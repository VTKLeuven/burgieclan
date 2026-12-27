'use client'

import { useFeature } from '@/components/FeaturesContext';
import Collapse from '@/components/ui/Collapse';
import DocumentList from '@/components/documentcategorypage/DocumentList';
import KindTile from '@/components/ui/KindTile';
import ApiPrefetchLink from '@/components/ui/ApiPrefetchLink';
import DownloadButton from '@/components/ui/DownloadButton';
import { cn } from '@/lib/utils';
import type { Course, DocumentCategory as DocumentCategoryEntity } from '@/types/entities';
import { categoryPageCourseEndpoint } from '@/utils/courseEndpoints';
import { documentKind, kindLook } from '@/utils/documentKinds';
import { Maximize2, ChevronRight } from "lucide-react";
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
    const examsEnabled = useFeature('exam_reconstructions');
    const href = `/course/${course.id}/documents/category/${category.id}`;

    const ownLabel = count === 0
        ? t('course-page.document-count.zero')
        : count === 1
            ? t('course-page.document-count.one')
            : t('course-page.document-count.other', { count });
    const countLabel = relatedCount > 0
        ? `${ownLabel}, ${t('course-page.document-count.related', { count: relatedCount })}`
        : ownLabel;
    // Exam questions students wrote down themselves live in a section of their own, further down.
    const hasReconstructions = examsEnabled && documentKind(category) === 'exam' && (course.examCount ?? 0) > 0;
    const isEmpty = count === 0 && relatedCount === 0;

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
                    <KindTile look={kindLook(category)} className={isEmpty ? 'opacity-50' : undefined} />
                    <span className="min-w-0 flex-1 truncate text-body font-medium text-fg">{category.name}</span>
                    <span className={cn('shrink-0 text-small tabular', isEmpty ? 'text-fg-placeholder' : 'text-fg-muted')}>
                        <span className="sm:hidden" aria-hidden="true">{count}</span>
                        <span className="max-sm:sr-only">{countLabel}</span>
                    </span>
                </button>
                <span className="grid size-8 shrink-0 place-items-center">
                    {count > 0 && <DownloadButton courses={[course]} category={category} size={16} />}
                </span>
            </div>

            <Collapse open={open} id={regionId} role="region" aria-label={category.name} className="border-t border-border bg-surface-muted p-2 sm:p-3">
                <DocumentList
                    course={course}
                    category={category}
                    expectedCount={count}
                    relatedCount={relatedCount}
                    embedded
                    onlyThisCourse={onlyThisCourse}
                    toolbarEnd={
                        <ApiPrefetchLink
                            href={href}
                            apiEndpoints={[
                                categoryPageCourseEndpoint(course.id),
                                `/api/document_categories/${category.id}?lang=${i18n.language}`,
                            ]}
                            className="-mr-1.5 inline-flex h-7 items-center gap-1.5 rounded-[8px] px-1.5 text-small font-medium text-fg-muted transition-colors hover:bg-neutral-150 hover:text-fg"
                        >
                            <Maximize2 className="size-3.5" aria-hidden="true" />
                            {t('course-page.open-category')}
                        </ApiPrefetchLink>
                    }
                />
                {hasReconstructions && (
                    <p className="m-0 mt-2.5 px-1 text-small text-fg-muted">
                        {t('course-page.exam-questions-hint')}{' '}
                        <a href="#exams-heading" className="font-medium text-link hover:underline">
                            {t('course-page.exam-questions-link')}
                        </a>
                    </p>
                )}
            </Collapse>
        </div>
    );
}

export default memo(DocumentCategory);
