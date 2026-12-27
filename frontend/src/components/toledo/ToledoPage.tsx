'use client';

import PageHeader from '@/components/layout/PageHeader';
import { RowsSkeleton } from '@/components/loading/LoadingPage';
import ToledoShareDialog from '@/components/toledo/ToledoShareDialog';
import FavoriteButton from '@/components/ui/FavoriteButton';
import Link from '@/components/ui/Link';
import PageBand from '@/components/scenery/PageBand';
import SectionHeader from '@/components/ui/SectionHeader';
import { useUser } from '@/components/UserContext';
import { useToledoOverview } from '@/hooks/useToledo';
import type { Course, ToledoCourseCount } from '@/types/entities';
import { courseTitle, sortCoursesByName } from '@/utils/courseName';
import { BookOpen, ChevronRight, FolderDown, Plus, Search, Star } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

type Row = Pick<Course, 'id' | 'code' | 'name' | 'nameNl' | 'nameEn' | 'language'> & Pick<ToledoCourseCount, 'files' | 'links'>;

function CourseList({ courses }: { courses: Row[] }) {
    const { t } = useTranslation();
    return (
        <ul className="vtk-list m-0 list-none p-0">
            {courses.map((course) => {
                const counts = [
                    course.files > 0 && t('toledo.files', { count: course.files }),
                    course.links > 0 && t('toledo.links', { count: course.links }),
                ].filter(Boolean).join(' · ');
                return (
                    <li key={course.id} className="vtk-list-row vtk-list-row-hover gap-2 py-0 pl-2">
                        <FavoriteButton itemId={course.id} itemType="course" size={16} className="vtk-icon-button shrink-0" />
                        <Link href={`/toledo/${course.id}`} className="flex min-h-12 min-w-0 flex-1 items-center gap-3 py-2">
                            <span className="flex min-w-0 flex-1 flex-col">
                                <span className="truncate text-body font-medium text-fg">{courseTitle(course) || course.code}</span>
                                <span className="text-caption text-fg-muted tabular">{course.code}</span>
                            </span>
                            <span className={`shrink-0 text-small tabular ${counts ? 'text-fg-secondary' : 'text-fg-placeholder'}`}>
                                {counts || t('toledo.nothing_yet')}
                            </span>
                            <ChevronRight className="size-4 shrink-0 text-fg-placeholder" aria-hidden="true" />
                        </Link>
                    </li>
                );
            })}
        </ul>
    );
}

/** /toledo: what students shared while Toledo is down, by course, the reader's own courses first. */
export default function ToledoPage() {
    const { t, i18n } = useTranslation();
    const { user } = useUser();
    const { courses, failed } = useToledoOverview();
    const [query, setQuery] = useState('');
    const [sharing, setSharing] = useState(false);

    const { own, others } = useMemo(() => {
        const needle = query.trim().toLowerCase().replace(/\s+/g, ' ');
        const terms = needle.split(' ').filter(Boolean);
        const matches = (course: Row) => {
            const text = [course.code, course.name, course.nameNl, course.nameEn].join(' ').toLowerCase();
            return terms.every((term) => text.includes(term));
        };
        // Sorted by name, and while searching what starts with the search goes first.
        const sorted = (rows: Row[]) => {
            const byName = sortCoursesByName(rows, i18n.language);
            const starts = (course: Row) => needle !== ''
                && [courseTitle(course), course.code].some((text) => text?.toLowerCase().startsWith(needle));
            return [...byName.filter(starts), ...byName.filter((course) => !starts(course))];
        };
        const counted = new Map((courses ?? []).map((course) => [course.id, course]));
        const favorites = user?.favoriteCourses ?? [];
        const favoriteIds = new Set(favorites.map((course) => course.id));
        return {
            own: sorted(favorites.map((course): Row => ({ ...course, files: counted.get(course.id)?.files ?? 0, links: counted.get(course.id)?.links ?? 0 })).filter(matches)),
            others: sorted((courses ?? []).filter((course) => !favoriteIds.has(course.id) && matches(course))),
        };
    }, [courses, user?.favoriteCourses, query, i18n.language]);

    return (
        <>
            <PageHeader
                crumbs={[{ label: t('toledo.title'), icon: <FolderDown /> }]}
                actions={
                    <button type="button" onClick={() => setSharing(true)} className="vtk-button vtk-button-primary vtk-button-sm">
                        <Plus className="size-4" aria-hidden="true" />
                        {t('toledo.share')}
                    </button>
                }
            />

            <div className="vtk-shell vtk-shell-narrow">
                <PageBand scene="library" title={t('toledo.title')} subtitle={t('toledo.intro')} />
                <p className="m-0 mt-3 text-small text-fg-muted">{t('toledo.anonymous')}</p>

                {failed ? (
                    <p role="alert" className="vtk-panel vtk-empty m-0 mt-6">{t('toledo.load_failed')}</p>
                ) : courses === null ? (
                    <RowsSkeleton rows={6} className="mt-6" />
                ) : (
                    <>
                        <label className="relative mt-6 flex">
                            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-icon" aria-hidden="true" />
                            <input
                                type="search"
                                className="vtk-input pl-8!"
                                placeholder={t('toledo.search')}
                                aria-label={t('toledo.search')}
                                value={query}
                                onChange={(event) => setQuery(event.target.value)}
                            />
                        </label>

                        <div className="mt-6 grid gap-8">
                            {!user?.favoriteCourses?.length && others.length > 0 && (
                                <p className="m-0 flex items-center gap-2 text-small text-fg-muted">
                                    <Star className="size-4 shrink-0 text-icon" aria-hidden="true" />
                                    {t('toledo.favorite_hint')}
                                </p>
                            )}
                            {own.length > 0 && (
                                <section>
                                    <SectionHeader icon={<Star />} title={t('toledo.my_courses')} />
                                    <CourseList courses={own} />
                                </section>
                            )}
                            {others.length > 0 && (
                                <section>
                                    <SectionHeader icon={<BookOpen />} title={t('toledo.all_courses')} count={others.length} />
                                    <CourseList courses={others} />
                                </section>
                            )}
                            {(courses.length === 0 || own.length + others.length === 0) && (
                                <div className="vtk-panel vtk-empty">
                                    <p className="m-0">{courses.length === 0 ? t('toledo.empty') : t('toledo.no_match', { query: query.trim() })}</p>
                                    <button type="button" onClick={() => setSharing(true)} className="vtk-button vtk-button-sm mt-3">
                                        {t('toledo.share')}
                                    </button>
                                </div>
                            )}
                        </div>
                    </>
                )}
            </div>

            <ToledoShareDialog open={sharing} onClose={() => setSharing(false)} />
        </>
    );
}
