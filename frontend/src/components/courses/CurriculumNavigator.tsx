'use client';

import { usePreloadedApi } from '@/components/ApiSeed';
import CourseSearchResults from '@/components/courses/CourseSearchResults';
import CurriculumSearchBar, { type SearchFilters } from '@/components/courses/CurriculumSearchBar';
import ProgramRow from '@/components/curriculum/ProgramRow';
import PageHeader from '@/components/layout/PageHeader';
import { RowsSkeleton } from '@/components/loading/LoadingPage';
import CreateDocumentButton from '@/components/ui/CreateDocumentButton';
import PageHead from '@/components/ui/PageHead';
import SectionHeader from '@/components/ui/SectionHeader';
import { useUser } from '@/components/UserContext';
import { type HydraCollection, useApi } from '@/hooks/useApi';
import { useCourseIndex } from '@/hooks/useCourseIndex';
import { useOwnPrograms } from '@/hooks/useOwnPrograms';
import type { Program } from '@/types/entities';
import { apiEndpoints } from '@/utils/apiEndpoints';
import { convertToProgram } from '@/utils/convertToEntity';
import { searchCourses, type CourseSort, type IndexCourse } from '@/utils/courseIndex';
import { EMPTY_FILTERS, filtersFromParams, hasFilters, isEmptySearch, paramsFromFilters } from '@/utils/courseSearchParams';
import { GraduationCap } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

const SORTS: CourseSort[] = ['relevance', 'name', 'documents'];

/**
 * The top of the curriculum: the programmes, the reader's own first, and a search that answers with
 * courses on every letter. The search answers from the curriculum in the browser's memory
 * (useCourseIndex), and stands in the address, so going back from a course brings it back.
 */
export default function CurriculumNavigator() {
    const readPreloadedApi = usePreloadedApi();
    const { t } = useTranslation();
    const { user } = useUser();
    const { index, failed } = useCourseIndex();
    const ownPrograms = useOwnPrograms(index);

    // The programmes come with the page, so the list is there on the first frame.
    const programsEndpoint = apiEndpoints.programs();
    const [programs, setPrograms] = useState<Program[]>(() => {
        const preloaded = readPreloadedApi(programsEndpoint) as HydraCollection<unknown> | undefined;
        return preloaded?.['hydra:member'].map(convertToProgram) ?? [];
    });
    const { request, loading, error } = useApi<HydraCollection<unknown>>();
    useEffect(() => {
        if (programs.length > 0) return;
        let cancelled = false;
        void (async () => {
            const result = await request('GET', programsEndpoint);
            if (!cancelled && result) setPrograms(result['hydra:member'].map(convertToProgram));
        })();
        return () => { cancelled = true; };
    }, [programs.length, programsEndpoint, request]);

    const searchParams = useSearchParams();
    const address = searchParams.toString();
    const [filters, setFilters] = useState<SearchFilters>(() => filtersFromParams(searchParams));
    const written = useRef<string[]>([address]);

    // Replaces rather than pushes: back should leave the search, not undo it letter by letter.
    useEffect(() => {
        const timer = setTimeout(() => {
            const query = paramsFromFilters(filters);
            if (query === new URLSearchParams(window.location.search).toString()) return;
            written.current.push(query);
            window.history.replaceState(null, '', query ? `${window.location.pathname}?${query}` : window.location.pathname);
        }, 250);
        return () => clearTimeout(timer);
    }, [filters]);

    // A search written above comes back here as the new address and needs nothing. Any other
    // change is a navigation to this same page, such as "Courses" in the sidebar: start from that.
    useEffect(() => {
        const position = written.current.indexOf(address);
        if (position !== -1) {
            written.current.splice(0, position);
            return;
        }
        written.current = [address];
         
        setFilters(filtersFromParams(new URLSearchParams(address)));
    }, [address]);

    const [sort, setSort] = useState<CourseSort>('relevance');
    // The list may lag a letter behind a slow device; the field never does.
    const applied = useDeferredValue(filters);
    const searching = !isEmptySearch(applied);
    const favorites = user?.favoriteCourses;
    const hits = useMemo(() => {
        if (!index || !searching) return null;
        const starred = new Set(favorites?.map((course) => course.id));
        const matches = (course: IndexCourse) =>
            (!applied.semester || course.semesters.includes(`Semester ${applied.semester}`))
            && (!applied.minCredits || (course.credits ?? 0) >= applied.minCredits)
            && (!applied.maxCredits || (course.credits ?? 0) <= applied.maxCredits)
            && (!applied.showOnlyFavorites || starred.has(course.id));
        return searchCourses(index, applied.query, {
            ownPrograms,
            sort: applied.query ? sort : sort === 'relevance' ? 'name' : sort,
            matches: hasFilters(applied) ? matches : undefined,
        });
    }, [index, searching, applied, favorites, ownPrograms, sort]);

    const groups = groupPrograms(programs, ownPrograms);

    return (
        <>
            <PageHeader
                crumbs={[{ label: t('courses'), icon: <GraduationCap /> }]}
                actions={user && <CreateDocumentButton size={16} />}
            />
            <div className="vtk-shell">
                <PageHead title={t('curriculum-navigator.title')} />

                <div className="mt-5">
                    <CurriculumSearchBar filters={filters} onChange={setFilters} onClear={() => setFilters(EMPTY_FILTERS)} />
                </div>

                <div className="sr-only" role="status" aria-live="polite">
                    {hits && t('curriculum-navigator.result-count', { count: hits.length })}
                </div>

                {error && programs.length === 0 && <div className="vtk-panel vtk-empty mt-5">{t('unexpected')}</div>}

                {searching ? (
                    <div className="mt-5">
                        {hits ? (
                            <>
                                <div className="mb-2 flex min-h-8 flex-wrap items-center justify-between gap-2">
                                    <p className="m-0 text-small text-fg-muted tabular">
                                        {t('curriculum-navigator.result-count', { count: hits.length })}
                                    </p>
                                    {hits.length > 1 && (
                                        <label className="flex items-center gap-2 text-small text-fg-muted">
                                            {t('courses-table.sort')}
                                            <select
                                                value={sort}
                                                onChange={(event) => setSort(event.target.value as CourseSort)}
                                                className="vtk-select h-8! w-auto! text-small!"
                                            >
                                                {SORTS.map((option) => (
                                                    <option key={option} value={option}>{t(`courses-table.sort-${option}`)}</option>
                                                ))}
                                            </select>
                                        </label>
                                    )}
                                </div>
                                {hits.length > 0
                                    ? <CourseSearchResults hits={hits} query={applied.query} ownPrograms={ownPrograms} />
                                    : <div className="vtk-panel vtk-empty">{t('curriculum-navigator.no-search-results')}</div>}
                            </>
                        ) : failed
                            ? <div className="vtk-panel vtk-empty">{t('unexpected')}</div>
                            : <RowsSkeleton rows={6} />}
                    </div>
                ) : loading && programs.length === 0 ? <RowsSkeleton rows={8} className="mt-6" /> : (
                    <div className="mt-7 grid grid-cols-1 gap-8">
                        {groups.map((group) => (
                            <section key={group.key} aria-labelledby={`programs-${group.key}`}>
                                <SectionHeader id={`programs-${group.key}`} title={t(`curriculum-navigator.group.${group.key}`)} />
                                <div className="vtk-list">
                                    {group.programs.map((program) => (
                                        <ProgramRow key={program.id} program={program} index={index} own={group.key === 'own'} />
                                    ))}
                                </div>
                            </section>
                        ))}
                    </div>
                )}
            </div>
        </>
    );
}

type ProgramGroupKey = 'own' | 'bachelor' | 'master' | 'other';

/** The reader's own, then bachelors, masters and everything else (bridging and preparatory programmes). */
function groupPrograms(programs: Program[], ownPrograms: ReadonlySet<number>): { key: ProgramGroupKey; programs: Program[] }[] {
    const keyOf = ({ id, name = '' }: Program): ProgramGroupKey =>
        ownPrograms.has(id) ? 'own' : /^bachelor/i.test(name) ? 'bachelor' : /^master/i.test(name) ? 'master' : 'other';

    return (['own', 'bachelor', 'master', 'other'] as const)
        .map((key) => ({ key, programs: programs.filter((program) => keyOf(program) === key) }))
        .filter((group) => group.programs.length > 0);
}
