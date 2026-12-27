'use client'

import Loading, { RowsSkeleton } from '@/components/loading/LoadingPage';
import CurriculumSearchBar, { SearchFilters } from '@/components/courses/CurriculumSearchBar';
import CurriculumSearchResults, { CourseHit } from '@/components/curriculum/CurriculumSearchResults';
import { curriculumHref } from '@/components/curriculum/curriculumLinks';
import DownloadButton from '@/components/ui/DownloadButton';
import ApiPrefetchLink from '@/components/ui/ApiPrefetchLink';
import { FavoriteCurriculum } from '@/components/homepage/FavoriteCurriculum';
import PageHeader from '@/components/layout/PageHeader';
import FavoriteButton from '@/components/ui/FavoriteButton';
import PageHead from '@/components/ui/PageHead';
import { useUser } from "@/components/UserContext";
import { HydraCollection, useApi } from '@/hooks/useApi';
import { usePreloadedApi } from '@/components/ApiSeed';
import type { Course, Module, Program } from '@/types/entities';
import { convertToProgram } from "@/utils/convertToEntity";
import { searchCourses } from '@/utils/courseSearch';
import { filtersFromParams, isEmptySearch, paramsFromFilters } from '@/utils/courseSearchParams';
import { programQualifier, shortProgramName } from '@/utils/curriculumLabels';
import { ChevronRight, GraduationCap } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiEndpoints } from '@/utils/apiEndpoints';

/** The whole curriculum, which a search looks through. */
const TREE_ENDPOINT = '/api/programs/tree?pagination=false&order[name]=asc';

/** Every course in the curriculum, each with the branch it hangs under. */
function flatten(programs: Program[]): CourseHit[] {
  const hits: CourseHit[] = [];

  const walk = (program: Program, module: Module, trail: Module[]) => {
    const path = [...trail, module];
    module.courses?.forEach((course) => {
      hits.push({ course, program, modules: path });
    });
    module.modules?.forEach((child) => walk(program, child, path));
  };

  programs.forEach((program) => program.modules?.forEach((module) => walk(program, module, [])));

  return hits;
}

const passesFilters = (course: Course, filters: SearchFilters, favorites: Course[]): boolean => {
  const { semester, minCredits, maxCredits, showOnlyFavorites } = filters;
  if (minCredits && course.credits && course.credits < minCredits) return false;
  if (maxCredits && course.credits && course.credits > maxCredits) return false;
  if (semester && !course.semesters?.some((name) => name.toLowerCase() === `semester ${semester}`)) return false;
  return !showOnlyFavorites || favorites.some((favorite) => favorite.id === course.id);
};

/** The courses that match, the best first, each with every branch it is found in. */
function search(hits: CourseHit[], filters: SearchFilters, favorites: Course[]): CourseHit[] {
  const filtered = hits.filter((hit) => passesFilters(hit.course, filters, favorites));
  if (!filters.query) return filtered;

  const branches = new Map<number, CourseHit[]>();
  for (const hit of filtered) {
    const known = branches.get(hit.course.id);
    if (known) known.push(hit);
    else branches.set(hit.course.id, [hit]);
  }
  const courses = [...branches.values()].map(([first]) => first.course);
  return searchCourses(courses, filters.query).flatMap((course) => branches.get(course.id) ?? []);
}

/**
 * The top of the curriculum: the list of programmes, and a search that answers with courses.
 *
 * Programmes are links now rather than disclosures. Everything below this page has a page of
 * its own, so drilling in is ordinary navigation - back goes back, a level can be linked to,
 * and opening one programme no longer pushes the other nine off the screen.
 */
export default function CurriculumNavigator() {
  const readPreloadedApi = usePreloadedApi();
  const programsEndpoint = apiEndpoints.programs();
  const [programs, setPrograms] = useState<Program[]>(() => {
    const preloaded = readPreloadedApi(programsEndpoint) as HydraCollection<unknown> | undefined;
    return preloaded?.['hydra:member'].map(convertToProgram) ?? [];
  });
  const { user } = useUser();
  const searchParams = useSearchParams();
  const address = searchParams.toString();
  // Coming back from a course: the search in the address, answered on the first frame when the
  // curriculum is still in memory.
  const [initialFilters, setInitialFilters] = useState(() => filtersFromParams(searchParams));
  const [allHits, setAllHits] = useState<CourseHit[] | null>(() => {
    const preloaded = readPreloadedApi(TREE_ENDPOINT) as HydraCollection<unknown> | undefined;
    return preloaded && !isEmptySearch(initialFilters)
      ? flatten(preloaded['hydra:member'].map(convertToProgram))
      : null;
  });
  const [results, setResults] = useState<CourseHit[] | null>(() =>
    allHits ? search(allHits, initialFilters, user?.favoriteCourses ?? []) : null);
  const [activeQuery, setActiveQuery] = useState(initialFilters.query);
  const [searching, setSearching] = useState(!isEmptySearch(initialFilters) && !allHits);
  const searchVersion = useRef(0);
  // Remounts the search bar when the address changes from outside, see below.
  const [barKey, setBarKey] = useState(0);
  const written = useRef<string[]>([address]);

  const { request: requestPrograms, loading: initialLoading, error: programError } = useApi<HydraCollection<unknown>>();
  const { request: requestTree, error: treeError } = useApi<HydraCollection<unknown>>();
  const { t } = useTranslation();

  /** Replaces rather than pushes: back should leave the search, not undo it letter by letter. */
  const writeAddress = (filters: SearchFilters | null) => {
    const query = filters ? paramsFromFilters(filters) : '';
    if (query === new URLSearchParams(window.location.search).toString()) return;
    written.current.push(query);
    window.history.replaceState(null, '', query ? `${window.location.pathname}?${query}` : window.location.pathname);
  };

  // A search written above comes back here as the new address and needs nothing. Any other
  // change is a navigation to this same page, such as "Courses" in the sidebar: start from that.
  useEffect(() => {
    const index = written.current.indexOf(address);
    if (index !== -1) {
      written.current.splice(0, index);
      return;
    }
    written.current = [address];
    setInitialFilters(filtersFromParams(new URLSearchParams(address)));
    setBarKey((key) => key + 1);
  }, [address]);

  useEffect(() => {
    if (programs.length > 0) return;

    let cancelled = false;

    void (async () => {
      const result = await requestPrograms('GET', programsEndpoint);
      if (cancelled || !result) return;

      const fetched = result['hydra:member'].map(convertToProgram);
      setPrograms(fetched);
    })();

    return () => { cancelled = true; };
  }, [programs, programsEndpoint, requestPrograms]);

  // The whole curriculum is only pulled once someone actually searches; browsing stays one
  // request per level.
  const loadCurriculum = useCallback(async (): Promise<CourseHit[] | null> => {
    if (allHits) return allHits;

    const result = await requestTree('GET', TREE_ENDPOINT);
    if (!result) return null;

    const hits = flatten(result['hydra:member'].map(convertToProgram));
    setAllHits(hits);
    return hits;
  }, [allHits, requestTree]);

  const handleSearch = async (filters: SearchFilters) => {
    if (isEmptySearch(filters)) {
      clearSearch();
      return;
    }

    const version = ++searchVersion.current;
    writeAddress(filters);

    setSearching(true);
    const hits = await loadCurriculum();
    if (version !== searchVersion.current) return;
    setSearching(false);
    if (!hits) return;

    setActiveQuery(filters.query);
    setResults(search(hits, filters, user?.favoriteCourses ?? []));
  };

  const clearSearch = () => {
    searchVersion.current += 1;
    writeAddress(null);
    setSearching(false);
    setActiveQuery('');
    setResults(null);
  };

  const header = <PageHeader crumbs={[{ label: t('courses'), icon: <GraduationCap /> }]} />;

  if (initialLoading) {
    return <>{header}<Loading variant="list" /></>;
  }

  const groups = groupPrograms(programs);
  const favoriteCount = (user?.favoritePrograms?.length ?? 0) + (user?.favoriteModules?.length ?? 0);

  return (
    <>
      {header}
      <div className="vtk-shell">
        <PageHead
          title={t('courses')}
          subtitle={t('curriculum-navigator.subtitle', { count: programs.length })}
        />

        <div className="mt-6">
          <CurriculumSearchBar
            key={barKey}
            initialFilters={initialFilters}
            onSearch={handleSearch}
            clearSearch={clearSearch}
            // On its way while someone reaches for the field, so the first letter has an answer.
            onFocus={() => { void loadCurriculum(); }}
            loading={searching}
          />
        </div>

        <div className="sr-only" role="status" aria-live="polite">
          {results && t('curriculum-navigator.result-count', { count: results.length })}
        </div>

        {(programError || treeError) && (
          <div className="vtk-panel vtk-empty mt-5">{t('unexpected')}</div>
        )}

        {!programError && (results
          ? <CurriculumSearchResults key={activeQuery} hits={results} query={activeQuery} />
          // Opened on a search: its results are on their way, so not the programmes first.
          : searching && address !== '' ? <RowsSkeleton rows={6} className="mt-5" /> : (
            // grid-cols-1 is minmax(0, 1fr): an implicit column grows to the longest programme name,
            // which pushed the whole page sideways on a phone instead of truncating the names.
            <div className="mt-5 grid grid-cols-1 gap-8">
              {favoriteCount > 0 && <FavoriteCurriculum />}

              <section aria-label={t('curriculum-navigator.programs')}>
                <div className="vtk-list">
                  {groups.map((group) => (
                    <div key={group.key}>
                      <div className="flex h-9 items-center gap-2 border-b border-border bg-surface-muted px-4">
                        <span className="text-small font-medium text-fg">{t(`curriculum-navigator.group.${group.key}`)}</span>
                        <span className="text-small text-fg-muted tabular">{group.programs.length}</span>
                      </div>
                      <div className="vtk-rows">
                        {group.programs.map((program) => (
                          <div key={program.id} className="group/row vtk-list-row vtk-list-row-hover py-0 pr-2">
                            <ApiPrefetchLink
                              href={curriculumHref.program(program)}
                              apiEndpoints={apiEndpoints.programTree(program.id)}
                              className="flex min-h-12 min-w-0 flex-1 items-center gap-3"
                            >
                              <GraduationCap className="size-4 shrink-0 text-icon" aria-hidden="true" />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-body font-medium text-fg">{shortProgramName(program.name)}</span>
                                {programQualifier(program.name) && (
                                  <span className="block truncate text-caption text-fg-muted">{programQualifier(program.name)}</span>
                                )}
                              </span>
                            </ApiPrefetchLink>
                            <span className="reveal-on-hover flex items-center gap-0.5">
                              <DownloadButton programs={[program]} />
                            </span>
                            <FavoriteButton itemId={program.id} itemType="program" size={16} className="vtk-icon-button" />
                            <ChevronRight className="size-4 shrink-0 text-fg-placeholder" aria-hidden="true" />
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          ))}
      </div>
    </>
  );
}

type ProgramGroupKey = 'bachelor' | 'master' | 'other';

/** Bachelors, then masters, then everything else (bridging and preparatory programmes). */
function groupPrograms(programs: Program[]): { key: ProgramGroupKey; programs: Program[] }[] {
  const keyOf = (name = ''): ProgramGroupKey =>
    /^bachelor/i.test(name) ? 'bachelor' : /^master/i.test(name) ? 'master' : 'other';

  return (['bachelor', 'master', 'other'] as const)
    .map((key) => ({ key, programs: programs.filter((program) => keyOf(program.name) === key) }))
    .filter((group) => group.programs.length > 0);
}
