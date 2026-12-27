'use client';

import CourseTable from '@/components/courses/CourseTable';
import { curriculumHref } from '@/components/curriculum/curriculumLinks';
import Link from '@/components/ui/Link';
import { programsOf, type CourseHit } from '@/utils/courseIndex';
import { courseTitle, matchedAlternateTitle } from '@/utils/courseName';
import { treeProgramName } from '@/utils/curriculumLabels';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/** More rows than this in one go is a list nobody reads; the rest is one click away. */
const PAGE = 40;
/** Programmes named under a course before "en nog 3". */
const MAX_PROGRAMS = 2;

/**
 * What a search found, each course on one row. The programmes it is taught in stand below the name
 * rather than each making a row of its own, and so do the courses that teach the same under another
 * code. The reader's own programme comes first.
 */
export default function CourseSearchResults({ hits, query, ownPrograms }: {
    hits: CourseHit[];
    query: string;
    ownPrograms: ReadonlySet<number>;
}) {
    const { t } = useTranslation();
    const [shown, setShown] = useState({ hits, count: PAGE });
    // Another search starts at the top again.
    if (shown.hits !== hits) setShown({ hits, count: PAGE });
    const count = shown.hits === hits ? shown.count : PAGE;

    return (
        <>
            <CourseTable
                rows={hits.slice(0, count).map(({ course, equivalents }) => {
                    const programs = programsOf(course, ownPrograms);
                    const more = programs.length - MAX_PROGRAMS;
                    const alternate = matchedAlternateTitle(course, query);
                    return {
                        course,
                        moduleId: programs[0]?.modules.at(-1)?.id,
                        detail: (
                            <div className="mt-0.5 grid gap-0.5 text-caption text-fg-muted">
                                {alternate && <span>{t('search.also_known_as', { title: alternate })}</span>}
                                {programs.length > 0 && (
                                    <span title={programs.map(({ program }) => program.name).join('\n')}>
                                        {programs.slice(0, MAX_PROGRAMS).map(({ program }, index) => (
                                            <span key={program.id} className={ownPrograms.has(program.id) ? 'font-medium text-fg-secondary' : undefined}>
                                                {index > 0 && ', '}
                                                {treeProgramName(program.name)}
                                            </span>
                                        ))}
                                        {more > 0 && ` ${t('courses-table.more-programs', { count: more })}`}
                                    </span>
                                )}
                                {equivalents.length > 0 && (
                                    <span>
                                        {t('courses-table.same-as')}{' '}
                                        {equivalents.map((other, index) => (
                                            <span key={other.id}>
                                                {index > 0 && ', '}
                                                <Link href={curriculumHref.course(other)} className="vtk-link">
                                                    {courseTitle(other)}
                                                </Link>
                                                {' '}({[other.code, t('courses-table.documents', { count: other.documentCount })].join(', ')})
                                            </span>
                                        ))}
                                    </span>
                                )}
                            </div>
                        ),
                    };
                })}
            />
            {hits.length > count && (
                <button
                    type="button"
                    onClick={() => setShown({ hits, count: count + PAGE * 2 })}
                    className="vtk-button mt-3 w-full"
                >
                    {t('courses-table.show-more', { count: hits.length - count })}
                </button>
            )}
        </>
    );
}
