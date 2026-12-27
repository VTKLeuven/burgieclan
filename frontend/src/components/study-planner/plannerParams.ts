/** The tabs of the study planner. */
export type View = 'week' | 'courses' | 'grid' | 'block';
export const VIEWS: View[] = ['week', 'courses', 'grid', 'block'];

/** What the page opens on. `view` is null when nothing names one: the page then picks one from the planner. */
export interface PlannerParams {
    view: View | null;
    course: string | null;
    semester: string | null;
}

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * `view` is the one the address names, else the one last chosen (COOKIE_NAMES.PLANNER_VIEW). Read on
 * the server: known in the browser only, the page was drawn as the week first and then all over.
 */
export function plannerParams(params: SearchParams, lastView: string | undefined): PlannerParams {
    const one = (value: string | string[] | undefined) => (typeof value === 'string' ? value : null);
    const view = one(params.view) ?? lastView;
    return {
        view: VIEWS.find((known) => known === view) ?? null,
        course: one(params.course),
        semester: one(params.semester),
    };
}
