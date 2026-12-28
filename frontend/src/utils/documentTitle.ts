import type { Document } from '@/types/entities';

const SOLUTION_TAG = /^(oplossing(en)?|solutions?)$/i;
const SOLUTION_SUFFIX = /\s*\((oplossing(en)?|solutions?)\)\s*$/i;

/** The document holds the solution: a tag says so, or its name ends in "(Oplossing)". */
export function isSolution(document: Document): boolean {
    return SOLUTION_SUFFIX.test(document.name ?? '')
        || (document.tags ?? []).some((tag) => isSolutionTag(tag.name));
}

export function isSolutionTag(name?: string): boolean {
    return SOLUTION_TAG.test(name?.trim() ?? '');
}

/** The name without its "(Oplossing)", for a place that shows the solution label beside it. */
export function titleWithoutSolution(name: string): string {
    return name.replace(SOLUTION_SUFFIX, '') || name;
}

/** "2019 - 2020" as it is stored, "2019–2020" as it is shown. */
export function formatAcademicYear(year: string): string {
    return year.trim().replace(/\s*-\s*/, '–');
}
