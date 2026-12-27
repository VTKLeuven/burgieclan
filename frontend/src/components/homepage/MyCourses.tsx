'use client';

import ApiPrefetchLink from '@/components/ui/ApiPrefetchLink';
import CourseTile from '@/components/ui/CourseTile';
import FavoriteButton from '@/components/ui/FavoriteButton';
import SectionHeader from '@/components/ui/SectionHeader';
import { useUser } from '@/components/UserContext';
import { useCourseIndex } from '@/hooks/useCourseIndex';
import { courseTitle, sortCoursesByName } from '@/utils/courseName';
import { ArrowRight, BookOpen } from 'lucide-react';
import Link from '@/components/ui/Link';
import { useTranslation } from 'react-i18next';

/**
 * The reader's starred courses on Home, each one click from its page. With none starred yet it
 * explains how to get them here instead of showing an empty box.
 */
export default function MyCourses() {
    const { t, i18n } = useTranslation();
    const { user } = useUser();
    const { index } = useCourseIndex(Boolean(user));
    const courses = sortCoursesByName(user?.favoriteCourses ?? [], i18n.language);

    return (
        <section aria-labelledby="my-courses-heading" className="@container">
            <SectionHeader
                id="my-courses-heading"
                icon={<BookOpen />}
                title={t('shell.my_courses')}
                action={
                    <Link href="/courses" className="flex items-center gap-1 text-small font-medium text-fg-muted hover:text-fg">
                        {t('home.all_courses')}
                        <ArrowRight className="size-3.5" aria-hidden="true" />
                    </Link>
                }
            />
            {courses.length === 0 ? (
                <div className="flex flex-col items-start gap-3 rounded-card border border-dashed border-border-strong px-4 py-5 sm:flex-row sm:items-center">
                    <p className="m-0 flex-1 text-body text-fg-muted">{t('home.no_courses_yet')}</p>
                    <Link href="/courses" className="vtk-button vtk-button-sm">
                        {t('home.find_courses')}
                    </Link>
                </div>
            ) : (
                <div className="grid gap-3 @[34rem]:grid-cols-2">
                    {courses.map((course) => {
                        const documents = index?.courseById.get(course.id)?.documentCount;
                        return (
                            <div
                                key={course.id}
                                className="group/row relative rounded-card border border-border-raised bg-surface-raised transition-colors hover:border-border-strong hover:bg-surface-hover"
                            >
                                <ApiPrefetchLink
                                    href={`/course/${course.id}`}
                                    apiEndpoints={[`/api/courses/${course.id}`, `/api/document_categories?lang=${i18n.language}`]}
                                    className="flex h-full min-h-20 items-center gap-3.5 rounded-card py-3 pr-11 pl-3.5"
                                >
                                    <CourseTile course={course} size="lg" />
                                    <span className="min-w-0">
                                        <span className="line-clamp-3 text-body font-semibold break-words text-fg">
                                            {courseTitle(course) || course.code}
                                        </span>
                                        <span className="block text-caption text-fg-muted">
                                            {documents === undefined ? '\u00a0' : t('courses-table.documents', { count: documents })}
                                        </span>
                                    </span>
                                </ApiPrefetchLink>
                                <FavoriteButton itemId={course.id} itemType="course" size={16} className="vtk-icon-button absolute! top-1.5 right-1.5 reveal-on-hover" />
                            </div>
                        );
                    })}
                </div>
            )}
        </section>
    );
}
