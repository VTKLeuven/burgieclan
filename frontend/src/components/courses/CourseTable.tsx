'use client';

import { curriculumHref } from '@/components/curriculum/curriculumLinks';
import TableFavoriteAllButton from '@/components/courses/TableFavoriteAllButton';
import ApiPrefetchLink from '@/components/ui/ApiPrefetchLink';
import CourseTile from '@/components/ui/CourseTile';
import DownloadButton from '@/components/ui/DownloadButton';
import FavoriteButton from '@/components/ui/FavoriteButton';
import SemesterLabel from '@/components/ui/SemesterLabel';
import { cn } from '@/lib/utils';
import type { IndexCourse } from '@/utils/courseIndex';
import { courseTitle } from '@/utils/courseName';
import { rememberBranch } from '@/utils/curriculumBranch';
import { formatFileSize } from '@/utils/fileSize';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

export interface CourseTableRow {
    course: IndexCourse;
    /**
     * The module this row is listed under. Half the courses are shared between programmes, so
     * without it the course page would have to guess which of them the reader came through.
     */
    moduleId?: number;
    /** Below the name: where it is taught, which other courses are the same. */
    detail?: ReactNode;
}

/**
 * Courses as a table, the same one wherever a list of courses is shown: the name first and wide,
 * then when it is taught, its credits and what there is to find. The course code is only the
 * tooltip of the name: it says nothing to most readers. Columns go by the room beside the sidebar and
 * the tree, not by the window, so the name always keeps the most of it.
 */
export default function CourseTable({ rows, favoriteAll = false }: {
    rows: CourseTableRow[];
    /** A star in the header for all of them at once. */
    favoriteAll?: boolean;
}) {
    const { t, i18n } = useTranslation();

    return (
        <div role="table" className="@container overflow-hidden rounded-card border border-border bg-surface">
            <div role="row" className="flex h-9 items-center gap-3 border-b border-border bg-surface-muted pr-2 pl-3 text-caption font-semibold text-fg-muted">
                <div role="columnheader" className="min-w-0 flex-1">{t('curriculum-navigator.course')}</div>
                <div role="columnheader" className="hidden w-20 shrink-0 @2xl:block">{t('courses-table.taught')}</div>
                <div role="columnheader" className="hidden w-10 shrink-0 text-right @xl:block" title={t('curriculum-navigator.credits')}>
                    {t('curriculum-navigator.credits-short')}
                </div>
                <div role="columnheader" className="w-20 shrink-0 text-right @lg:w-36">{t('documents')}</div>
                <div role="columnheader" className="flex w-8 shrink-0 justify-end @lg:w-[4.25rem]">
                    <span className="sr-only">{t('courses-table.actions')}</span>
                    {favoriteAll && <TableFavoriteAllButton courses={rows.map((row) => row.course)} className="mr-0.5" />}
                </div>
            </div>
            <div role="rowgroup" className="vtk-rows">
                {rows.map(({ course, moduleId, detail }) => (
                    <div
                        key={`${moduleId ?? ''}:${course.id}`}
                        role="row"
                        className="group/row flex min-h-12 items-center gap-3 py-1.5 pr-2 pl-3 transition-colors hover:bg-surface-hover"
                    >
                        <CourseTile course={course} />
                        <div role="cell" className="min-w-0 flex-1">
                            <ApiPrefetchLink
                                href={curriculumHref.course(course)}
                                apiEndpoints={[
                                    `/api/courses/${course.id}`,
                                    `/api/document_categories?lang=${i18n.language}`,
                                    `/api/comment_categories?lang=${i18n.language}`,
                                ]}
                                // The branch the reader walked, so the course page's breadcrumb names
                                // the programme they came from rather than the course's first one.
                                onClick={moduleId === undefined ? undefined : () => rememberBranch(course.id, moduleId)}
                                title={course.code}
                                className="text-body font-medium text-fg hover:underline"
                            >
                                {courseTitle(course)}
                            </ApiPrefetchLink>
                            {detail}
                        </div>
                        <div role="cell" className="hidden w-20 shrink-0 text-small text-fg-muted @2xl:block">
                            <SemesterLabel semesters={course.semesters} />
                        </div>
                        <div role="cell" className="hidden w-10 shrink-0 text-right text-small text-fg-muted tabular @xl:block">{course.credits}</div>
                        <div role="cell" className={cn('w-20 shrink-0 text-right text-small tabular @lg:w-36', course.documentCount > 0 ? 'text-fg' : 'text-fg-placeholder')}>
                            {course.documentCount > 0 ? (
                                <>
                                    {course.documentCount}
                                    <span className="hidden text-fg-muted @lg:inline"> · {formatFileSize(course.size, course.size < 10_000_000 ? 1 : 0)}</span>
                                </>
                            ) : t('courses-table.none')}
                        </div>
                        <div role="cell" className="flex shrink-0 items-center justify-end gap-0.5 @lg:w-[4.25rem]">
                            {course.documentCount > 0 && (
                                <span className="reveal-on-hover hidden @lg:inline"><DownloadButton courses={[course]} size={16} /></span>
                            )}
                            <FavoriteButton itemId={course.id} itemType="course" size={16} className="vtk-icon-button" />
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
