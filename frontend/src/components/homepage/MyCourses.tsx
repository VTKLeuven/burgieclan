'use client';

import ColorTile, { tileTone } from '@/components/ui/ColorTile';
import FavoriteButton from '@/components/ui/FavoriteButton';
import SectionHeader from '@/components/ui/SectionHeader';
import TileGrid from '@/components/ui/TileGrid';
import { useUser } from '@/components/UserContext';
import { courseTitle, sortCoursesByName } from '@/utils/courseName';
import { courseSymbol } from '@/utils/courseSymbol';
import { ArrowRight, BookOpen } from 'lucide-react';
import Link from '@/components/ui/Link';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/** Enough for two semesters; whoever starred more finds the rest behind a button. */
const MAX_SHOWN = 12;

/**
 * The reader's starred courses on Home as coloured tiles, each one click from its page. With none starred yet it
 * explains how to get them here instead of showing an empty box.
 */
export default function MyCourses() {
    const { t, i18n } = useTranslation();
    const { user } = useUser();
    const courses = sortCoursesByName(user?.favoriteCourses ?? [], i18n.language);
    const [showAll, setShowAll] = useState(false);
    const shown = showAll ? courses : courses.slice(0, MAX_SHOWN);

    return (
        <section aria-labelledby="my-courses-heading">
            <SectionHeader
                id="my-courses-heading"
                icon={<BookOpen />}
                title={t('shell.my_courses')}
                count={courses.length}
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
                <>
                    <TileGrid count={shown.length} compact>
                        {shown.map((course, index) => (
                            <ColorTile
                                key={course.id}
                                href={`/course/${course.id}`}
                                apiEndpoints={[`/api/courses/${course.id}`, `/api/document_categories?lang=${i18n.language}`]}
                                title={courseTitle(course) || course.code || ''}
                                icon={courseSymbol(course)}
                                tone={tileTone(index)}
                                className="min-h-[92px]"
                                mouseOnly
                                actions={
                                    // All of these are starred, so the star only shows for whoever reaches for it.
                                    <span className="reveal-on-hover">
                                        <FavoriteButton itemId={course.id} itemType="course" size={16} colorScheme="tile" />
                                    </span>
                                }
                            />
                        ))}
                    </TileGrid>
                    {shown.length < courses.length && (
                        <button type="button" onClick={() => setShowAll(true)} className="vtk-button vtk-button-sm vtk-button-ghost mt-2">
                            {t('shell.show_all', { count: courses.length })}
                        </button>
                    )}
                </>
            )}
        </section>
    );
}
