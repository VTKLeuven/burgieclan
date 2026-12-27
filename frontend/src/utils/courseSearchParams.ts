import type { SearchFilters } from '@/components/courses/CurriculumSearchBar';

/**
 * The course search in the address (?q=analyse&semester=1), so going back to it from a course,
 * reloading it or sharing the link shows the same results.
 */
export function filtersFromParams(params: Pick<URLSearchParams, 'get'>): SearchFilters {
    const number = (name: string): number | null => {
        const value = Number.parseInt(params.get(name) ?? '', 10);
        return value > 0 ? value : null;
    };
    const semester = number('semester');

    return {
        query: params.get('q')?.trim() ?? '',
        semester: semester === 1 || semester === 2 ? semester : null,
        minCredits: number('min'),
        maxCredits: number('max'),
        showOnlyFavorites: params.get('favorites') === '1',
    };
}

export function paramsFromFilters(filters: SearchFilters): string {
    const params = new URLSearchParams();
    if (filters.query.trim()) params.set('q', filters.query.trim());
    if (filters.semester) params.set('semester', String(filters.semester));
    if (filters.minCredits) params.set('min', String(filters.minCredits));
    if (filters.maxCredits) params.set('max', String(filters.maxCredits));
    if (filters.showOnlyFavorites) params.set('favorites', '1');
    return params.toString();
}

export const isEmptySearch = (filters: SearchFilters): boolean => paramsFromFilters(filters) === '';

export const EMPTY_FILTERS: SearchFilters = { query: '', semester: null, minCredits: null, maxCredits: null, showOnlyFavorites: false };

/** Whether anything besides the words narrows the search. */
export const hasFilters = (filters: SearchFilters): boolean => !isEmptySearch({ ...filters, query: '' });
