'use client';

import CourseTable from '@/components/courses/CourseTable';
import CourseSearchResults from '@/components/courses/CourseSearchResults';
import { curriculumHref } from '@/components/curriculum/curriculumLinks';
import ApiPrefetchLink from '@/components/ui/ApiPrefetchLink';
import DownloadButton from '@/components/ui/DownloadButton';
import Input from '@/components/ui/Input';
import { cn } from '@/lib/utils';
import { searchCourses, totalsOf, type CourseIndex, type IndexModule } from '@/utils/courseIndex';
import { formatFileSize } from '@/utils/fileSize';
import { ChevronDown, Search } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

/** From this many courses on, a field to find one of them is worth its place. */
const FILTER_FROM = 12;
const NO_PROGRAMS: ReadonlySet<number> = new Set();

/** Numbers as numbers, so "Semester 10" follows "Semester 9", within the order the admin gave. */
const byName = new Intl.Collator('nl', { numeric: true, sensitivity: 'base' });

function Summary({ module }: { module: IndexModule }) {
    const { t } = useTranslation();
    const { courses, documents, size } = totalsOf([module]);
    return (
        <span className="shrink-0 whitespace-nowrap text-small font-normal text-fg-muted tabular">
            <span className="hidden @xl:inline">{t('curriculum-navigator.meta-courses-count', { count: courses })}{' · '}</span>
            {t('courses-table.documents', { count: documents })}
            {size > 0 && <span className="hidden @xl:inline"> · {formatFileSize(size, 0)}</span>}
        </span>
    );
}

/** One semester or other part, with its courses, and the parts inside it below. */
function Part({ module, open: initiallyOpen, nested = false }: { module: IndexModule; open: boolean; nested?: boolean }) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(initiallyOpen);
    const Heading = nested ? 'h3' : 'h2';
    const courses = useMemo(
        () => [...module.courses].sort((a, b) => byName.compare(a.name, b.name)),
        [module.courses],
    );

    return (
        <section aria-label={module.name} className={cn(nested && 'border-l-2 border-border pl-3 sm:pl-4')}>
            <div className="group/row @container flex min-h-9 items-center gap-2">
                <Heading className="m-0 min-w-0 flex-1">
                    <button
                        type="button"
                        onClick={() => setOpen(!open)}
                        aria-expanded={open}
                        className="flex min-h-9 w-full min-w-0 items-center gap-2 rounded-control text-left"
                    >
                        <ChevronDown className={cn('size-4 shrink-0 text-icon transition-transform', !open && '-rotate-90')} aria-hidden="true" />
                        <span className={cn('min-w-0 font-semibold text-page-title', nested ? 'text-body' : 'text-title')}>{module.name}</span>
                        {module.elective && <span className="vtk-badge vtk-badge-muted h-5! text-caption!">{t('curriculum-navigator.elective')}</span>}
                        <span className="ml-auto pl-2"><Summary module={module} /></span>
                    </button>
                </Heading>
                <span className="reveal-on-hover max-sm:hidden"><DownloadButton modules={[module]} /></span>
            </div>
            {open && (
                <div className="mt-1.5 grid gap-5">
                    {courses.length > 0 && (
                        <CourseTable favoriteAll rows={courses.map((course) => ({ course, moduleId: module.id }))} />
                    )}
                    {module.modules.map((child) => <Part key={child.id} module={child} open nested />)}
                    {courses.length === 0 && module.modules.length === 0 && (
                        <p className="m-0 text-small text-fg-muted">{t('curriculum-navigator.no-courses-in-module')}</p>
                    )}
                </div>
            )}
        </section>
    );
}

/**
 * Everything below a programme or module on one page: its parts with their courses, each part to
 * fold away. Getting to a course used to take a page per level (programme, basis, semester,
 * course); now it is one click from here, and the counts tell where the material is.
 */
export default function CurriculumOutline({ index, modules, own }: {
    index: CourseIndex;
    modules: IndexModule[];
    /** The page's own module, when it teaches courses itself. */
    own?: IndexModule;
}) {
    const { t } = useTranslation();
    const [query, setQuery] = useState('');
    const applied = useDeferredValue(query.trim());

    const inside = useMemo(() => {
        const ids = new Set<number>();
        const walk = (module: IndexModule) => {
            module.courses.forEach((course) => ids.add(course.id));
            module.modules.forEach(walk);
        };
        modules.forEach(walk);
        own?.courses.forEach((course) => ids.add(course.id));
        return ids;
    }, [modules, own]);
    const hits = useMemo(
        () => (applied ? searchCourses(index, applied, { matches: (course) => inside.has(course.id) }) : null),
        [applied, index, inside],
    );

    if (inside.size === 0 && modules.length === 0) {
        return <div className="vtk-panel vtk-empty mt-6">{t('curriculum-navigator.no-courses-in-module')}</div>;
    }

    return (
        <div className="mt-6">
            {inside.size >= FILTER_FROM && (
                <div className="mb-6 max-w-md">
                    <Input
                        type="text"
                        icon={Search}
                        autoComplete="off"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        onKeyDown={(event) => { if (event.key === 'Escape') setQuery(''); }}
                        placeholder={t('curriculum-navigator.filter-here', { count: inside.size })}
                        aria-label={t('curriculum-navigator.filter-here', { count: inside.size })}
                    />
                </div>
            )}
            {hits ? (
                hits.length > 0
                    ? <CourseSearchResults hits={hits} query={applied} ownPrograms={NO_PROGRAMS} />
                    : (
                        <div className="vtk-panel vtk-empty">
                            {t('curriculum-navigator.no-search-results')}{' '}
                            <ApiPrefetchLink href={`${curriculumHref.programs()}?q=${encodeURIComponent(applied)}`} className="vtk-link">
                                {t('curriculum-navigator.search-everywhere')}
                            </ApiPrefetchLink>
                        </div>
                    )
            ) : (
                <div className="grid gap-8">
                    {own && own.courses.length > 0 && (
                        <CourseTable favoriteAll rows={own.courses.map((course) => ({ course, moduleId: own.id }))} />
                    )}
                    {modules.map((module) => <Part key={module.id} module={module} open />)}
                </div>
            )}
        </div>
    );
}
