'use client';

import { ApiClient } from '@/actions/api';
import { isErrorResponse } from '@/hooks/useApi';
import { apiEndpoints } from '@/utils/apiEndpoints';
import { captureException } from '@sentry/nextjs';
import { useCallback, useEffect, useRef, useState } from 'react';
import { blokLanguage, t } from './lib/lang';
import { noteServerTime } from './lib/nieuwjaar';
import type {
    AppStudyBuildChanged,
    AppStudyExamRecall,
    AppStudyExamRecallInput,
    AppStudyExamRecallResult,
    AppStudyExamsSoon,
    AppStudyExamWishResult,
    AppStudyForgottenBreak,
    AppStudyGroupExams,
    AppStudyBreakRequest,
    AppStudyCity,
    AppStudyCityPeriod,
    AppStudyCollection,
    AppStudyFestivityResponse,
    AppStudyGroupBoard,
    AppStudyGroupCity,
    AppStudyGroupCityPeriod,
    AppStudyLandmarkKey,
    AppStudyMemberIsland,
    AppStudyMemberStats,
    AppStudyMode,
    AppStudyNudgeKind,
    AppStudyNoteKind,
    AppStudyNudgeResult,
    AppStudyOverview,
    AppStudyGroupRuins,
    AppStudyKeepsakes,
    AppStudyRuinCart,
    AppStudyRuinCleared,
    AppStudyWall,
    AppStudyWallPixel,
    AppStudyShop,
    AppStudyShopInput,
    AppStudySittingChange,
    AppStudyStats,
    AppStudyStopResult,
    AppStudyTask,
    AppStudyVisitorFind,
    AppStudyVisitorKey,
    AppStudyWrapped,
} from './lib/vtkContract';

/**
 * Samen blokken on vtk.be, through Burgieclan's backend (`/api/vtk_blokken/*`, VtkBlokkenController), which
 * passes each call on to the VTK app's own route `/api/app/v1/studeren/*` for this member. The functions
 * below mirror `src/api/endpoints.ts` in vtk-app one to one, so the two read alike.
 */

/** A refusal of vtk.be or of the proxy, with its code (`NOT_ENOUGH_COINS`, `TOO_SOON`, `NOT_AVAILABLE`, ...). */
export class BlokError extends Error {
    constructor(
        readonly code: string | null,
        readonly status: number,
        message: string,
    ) {
        super(message);
        this.name = 'BlokError';
    }
}

type Query = Record<string, string | number | undefined>;

async function call<T>(method: string, path: string, body?: unknown, query: Query = {}): Promise<T> {
    const params = new URLSearchParams();
    // `vrienden`: this version knows the group with all your friends. Without it vtk.be leaves the group out,
    // because an older version would show "Suggest a break" there.
    for (const [key, value] of Object.entries({ ...query, locale: blokLanguage(), vrienden: 1 })) {
        if (value !== undefined) params.set(key, String(value));
    }
    const sentAt = Date.now();
    const result: unknown = await ApiClient(method, `/api/vtk_blokken${path}?${params.toString()}`, body);
    noteServerTime((result as { now?: unknown } | null)?.now, sentAt, Date.now());
    if (isErrorResponse(result)) {
        const error = result.error as { reason?: string; status?: number; message?: string };
        throw new BlokError(error.reason ?? null, error.status ?? 500, error.message ?? 'Unexpected error.');
    }
    if (result === null || result === undefined) throw new BlokError(null, 204, 'Empty answer.');
    return result as T;
}

/** What to tell someone when a call failed and nothing more specific applies. */
export function messageFor(error: unknown): string {
    if (error instanceof BlokError) {
        if (error.code === 'NOT_AVAILABLE') {
            return t('Blokken werkt enkel voor wie via VTK inlogt.', 'Blokken only works for accounts that signed in through VTK.');
        }
        if (error.code === 'UNREACHABLE' || error.status >= 500) {
            return t('De VTK-website antwoordt niet. Probeer het straks opnieuw.', 'The VTK website does not answer. Try again later.');
        }
        if (error.status === 429) return t('Even rustig aan. Probeer het over een minuut opnieuw.', 'Slow down a little. Try again in a minute.');
    }
    return t('Er ging iets mis. Probeer het straks opnieuw.', 'Something went wrong. Try again later.');
}

// ── Can this account use it at all ─────────────────────────────────────────

export async function fetchAvailable(): Promise<boolean> {
    const result: unknown = await ApiClient('GET', apiEndpoints.blokkenAvailable());
    return !isErrorResponse(result) && Boolean((result as { available?: boolean } | null)?.available);
}

// ── Samen blokken ──────────────────────────────────────────────────────────

/** Blok Wrapped: your exam period as a story, while `overview.wrapped` says there is one. */
export const fetchStudyWrapped = () => call<AppStudyWrapped>('GET', '/wrapped');

export const fetchStudyOverview = () => call<AppStudyOverview>('GET', '');

export const startStudySession = (input: {
    subject?: string;
    mode?: AppStudyMode;
    building?: string;
    /** The index in `STUDY_POMODOROS`. */
    pomodoro?: number;
    /** With a pomodoro: take the break yourself; until then the time keeps counting (intake #43). */
    manualBreaks?: boolean;
    tasks?: AppStudyTask[];
}) => call<AppStudyOverview>('POST', '/sessie', input);

/**
 * Pause, resume, skip a break, or only say the page is still open. The heartbeat is measurement, not
 * courtesy: without it vtk.be counts the session up to the last moment it knew it was running.
 */
export const updateStudySession = (input: {
    action: 'pause' | 'resume' | 'heartbeat' | 'skipBreak' | 'countAway';
    subject?: string;
    /** With `countAway`: the moment you chose to stop at ("Vergeten je timer af te zetten?"), and its building. */
    at?: string;
    build?: string;
}) => call<AppStudyOverview>('PATCH', '/sessie', input);

/** A break you forgot in the session that is running (intake #74 of vtk-app); the time in between no longer counts. */
export const addForgottenBreak = (from: string, to: string) =>
    call<AppStudyOverview>('PATCH', '/sessie', { action: 'forgotBreak', from, to } satisfies AppStudyForgottenBreak);

/** `at` and `build`: stop at that moment, after `countAway` with the same `at` (intake #44 of vtk-app). */
export const stopStudySession = (when: { at?: string; build?: string } = {}) =>
    call<AppStudyStopResult>('DELETE', '/sessie', undefined, when);

export const setStudyGoal = (input: { dailyGoalMinutes?: number; weeklyGoalMinutes?: number | null }) =>
    call<AppStudyOverview>('PATCH', '/doel', input);

export const setStudySubjects = (subjects: string[]) => call<AppStudyOverview>('PUT', '/vakken', { subjects });

export const setStudyTasks = (buildId: string, tasks: AppStudyTask[]) => call<AppStudyOverview>('PUT', '/taken', { buildId, tasks });

export const createStudyGroup = (name: string) => call<{ groupId: string; overview: AppStudyOverview }>('POST', '/groepen', { name });

export const joinStudyGroup = (code: string) => call<{ groupId: string; overview: AppStudyOverview }>('POST', '/groepen/deelnemen', { code });

export const updateStudyGroup = (groupId: string, changes: { name?: string; weeklyGoalMinutes?: number | null }) =>
    call<AppStudyOverview>('PATCH', `/groepen/${encodeURIComponent(groupId)}`, changes);

/** Leave yourself, or as the owner remove someone else. */
export const leaveStudyGroup = (groupId: string, memberId?: string) =>
    call<AppStudyOverview>('DELETE', `/groepen/${encodeURIComponent(groupId)}`, undefined, { lid: memberId });

/** Back in the group with all your friends, after leaving it. */
export const rejoinFriendsGroup = () => call<AppStudyOverview>('POST', '/groepen/vrienden', {});
export const rejoinPraesidiumGroup = () => call<AppStudyOverview>('POST', '/groepen/praesidium', {});

// ── The island, the shop and messages in the group ────────────────────────

export const fetchStudyCity = (period: AppStudyCityPeriod, back: number) =>
    call<AppStudyCity>('GET', '/stad', undefined, { periode: period, terug: back });

export const fetchStudyStats = (period: AppStudyCityPeriod, back: number) =>
    call<AppStudyStats>('GET', '/statistieken', undefined, { periode: period, terug: back });

export const fetchStudyGroupBoard = (groupId: string, period: AppStudyGroupBoard['period'], back: number) =>
    call<AppStudyGroupBoard>('GET', `/groepen/${encodeURIComponent(groupId)}/stand`, undefined, { periode: period, terug: back });

/**
 * What the group built in a day, week, month or the running period; `back` 1 is the previous one. With `alle`
 * every building (21 December 2026): the city grows, and above its largest plan another island is added.
 */
export const fetchStudyGroupCity = (groupId: string, period: AppStudyGroupCityPeriod, back: number) =>
    call<AppStudyGroupCity>('GET', `/groepen/${encodeURIComponent(groupId)}/eiland`, undefined, { periode: period, terug: back, alle: 1 });

export const fetchStudyMemberStats = (groupId: string, userId: string, period: AppStudyMemberStats['period'], back: number) =>
    call<AppStudyMemberStats>('GET', `/groepen/${encodeURIComponent(groupId)}/leden/${encodeURIComponent(userId)}`, undefined, {
        periode: period,
        terug: back,
    });

/** Give an earlier session another start and end; time added earns no bricks. */
export const editStudySitting = (id: string, startedAt: string, endedAt: string) =>
    call<AppStudySittingChange>('PATCH', `/sessies/${encodeURIComponent(id)}`, { startedAt, endedAt });

/** After a stopwatch, choose the building yourself, out of what takes no longer than you sat. */
export const chooseStopwatchBuilding = (id: string, building: string) =>
    call<AppStudySittingChange>('PATCH', `/sessies/${encodeURIComponent(id)}`, { building });

/** After a timer or pomodoro, make a second building of your extra time; `null` gives the time back. */
export const chooseOvertimeBuilding = (id: string, building: string | null) =>
    call<AppStudySittingChange>('PATCH', `/sessies/${encodeURIComponent(id)}`, { overtime: building });

/** Give an earlier session a course afterwards; an empty text removes it. */
export const setStudySittingSubject = (id: string, subject: string) =>
    call<AppStudySittingChange>('PATCH', `/sessies/${encodeURIComponent(id)}`, { subject });

export const deleteStudySitting = (id: string) => call<AppStudySittingChange>('DELETE', `/sessies/${encodeURIComponent(id)}`);

export const fetchStudyCollection = () => call<AppStudyCollection>('GET', '/verzameling');

export const fetchStudyShop = () => call<AppStudyShop>('GET', '/winkel');

/**
 * Buy something (`avatar:<key>`, or a list of pieces of your figure), wear an avatar (`null` = your photo,
 * `figuur` = your figure, `tekening` with its slot), choose a theme, save your figure or a drawing.
 */
export const updateStudyShop = (input: AppStudyShopInput) => call<AppStudyShop>('POST', '/winkel', input);

export const chooseStudyLandmark = (landmark: AppStudyLandmarkKey | null) => call<AppStudyOverview>('POST', '/bouwwerk', { landmark });

export const findStudyVisitor = (key: AppStudyVisitorKey) => call<AppStudyVisitorFind>('POST', '/bezoeker', { key });

/** Clear a ruin from your island yourself, for the price the page showed (`AppStudyRuin.self`). */
export const clearStudyRuin = (id: string, price: number) => call<AppStudyRuinCleared>('DELETE', `/ruines/${encodeURIComponent(id)}`, undefined, { prijs: price });

/** Take one cart of rubble from the ruin of a group member or friend (29 December 2026). */
export const takeRuinCart = (groupId: string, userId: string, buildId: string) =>
    call<AppStudyRuinCart>('POST', `/groepen/${encodeURIComponent(groupId)}/leden/${encodeURIComponent(userId)}/ruines/${encodeURIComponent(buildId)}`, {});

/** Who in the group has rubble you can help clear. */
export const fetchStudyGroupRuins = (groupId: string) => call<AppStudyGroupRuins>('GET', `/groepen/${encodeURIComponent(groupId)}/puin`);

/** The wall a group draws together, a pixel per quarter of an hour of studying (29 December 2026). */
export const fetchStudyWall = (groupId: string) => call<AppStudyWall>('GET', `/groepen/${encodeURIComponent(groupId)}/muur`);
export const paintStudyWall = (groupId: string, pixels: AppStudyWallPixel[]) =>
    call<AppStudyWall>('POST', `/groepen/${encodeURIComponent(groupId)}/muur`, { pixels });

/** Everything others ever left on your island: the scrapbook and the bouquet. */
export const KEEPSAKES_KEY = 'bewaard';
export const fetchStudyKeepsakes = () => call<AppStudyKeepsakes>('GET', '/bezoek');

/** Swap two buildings of place on your island (26 December 2026); free, like the next one. */
export const swapStudyBuilds = (id: string, swapWith: string) => call<AppStudyBuildChanged>('PATCH', `/gebouwen/${encodeURIComponent(id)}`, { swapWith });

/** Take a finished building off your island; your time, bricks and collection stay. */
export const demolishStudyBuild = (id: string) => call<AppStudyBuildChanged>('DELETE', `/gebouwen/${encodeURIComponent(id)}`);

/** Buy a day off (`yyyy-mm-dd`), so the streak holds. */
export const buyStudyFreeDay = (date: string) => call<AppStudyOverview>('POST', '/vrije-dag', { date });

export const sendStudyNudge = (groupId: string, input: { kind: 'pause' } | { kind: Exclude<AppStudyNudgeKind, 'pause'>; userId: string }) =>
    call<AppStudyNudgeResult>('POST', `/groepen/${encodeURIComponent(groupId)}/bericht`, input);

/** A request for a break and who is coming (December 2026). */
export const fetchStudyBreak = (id: string) => call<AppStudyBreakRequest>('GET', `/pauzes/${encodeURIComponent(id)}`);

/** "I'm coming!" (`true`), or not after all. Whoever asked for the break gets a notification. */
export const replyToStudyBreak = (id: string, coming: boolean) => call<AppStudyBreakRequest>(coming ? 'POST' : 'DELETE', `/pauzes/${encodeURIComponent(id)}/kom`);

/** The island of a group member, as you see it on a visit. */
export const fetchStudyMemberIsland = (groupId: string, userId: string) =>
    call<AppStudyMemberIsland>('GET', `/groepen/${encodeURIComponent(groupId)}/leden/${encodeURIComponent(userId)}/eiland`);

/** Leave a flower, a drawing or a note; one a day per person. */
export const leaveStudyNote = (groupId: string, userId: string, input: { kind: AppStudyNoteKind; text?: string; drawing?: string; flower?: number }) =>
    call<{ id: string }>('POST', `/groepen/${encodeURIComponent(groupId)}/leden/${encodeURIComponent(userId)}/bezoek`, input);

/** Take away something someone else left on your island. */
export const removeStudyNote = (id: string) => call<{ ok: true }>('DELETE', `/bezoek/${encodeURIComponent(id)}`);

/** What stands on the island today: the job fair, the 24 hour run or the gala. */
export const fetchFestivity = () => call<AppStudyFestivityResponse>('GET', '/feest');

// ── Fetching for a page ───────────────────────────────────────────────────

/** The last answer per key, with when it came, so moving between the pages of Blokken shows something at once. */
type Kept = { data: unknown; at: number };
const memory = new Map<string, Kept>();

export type Resource<T> = {
    data: T | null;
    /** `Date.now()` when `data` came in: a clock counts on from there. */
    at: number;
    error: unknown;
    loading: boolean;
    /** Fetch again; the data on screen stays until the answer is there. */
    reload: () => Promise<void>;
    /** Put an answer in place that came from elsewhere (an action returning the overview). */
    set: (next: T) => void;
};

type State<T> = { key: string; data: T | null; at: number; error: unknown; loading: boolean };

function fromMemory<T>(key: string, loading: boolean): State<T> {
    const kept = memory.get(key);
    return { key, data: (kept?.data as T | undefined) ?? null, at: kept?.at ?? 0, error: null, loading };
}

/**
 * Show what was fetched last under `key`, fetch, and keep the error apart: the pattern of
 * `useResource` in vtk-app. `enabled` false fetches nothing.
 */
export function useBlokResource<T>(key: string, fetcher: () => Promise<T>, enabled = true): Resource<T> {
    const [state, setState] = useState<State<T>>(() => fromMemory<T>(key, enabled));
    // The newest fetcher, set before the effect below asks with it (effects run in order).
    const fetcherRef = useRef(fetcher);
    useEffect(() => {
        fetcherRef.current = fetcher;
    });

    if (state.key !== key) setState(fromMemory<T>(key, enabled));

    const reload = useCallback(async () => {
        setState((current) => (current.key === key ? { ...current, loading: true } : current));
        try {
            const data = await fetcherRef.current();
            const at = Date.now();
            memory.set(key, { data, at });
            setState((current) => (current.key === key ? { key, data, at, error: null, loading: false } : current));
        } catch (error) {
            if (!(error instanceof BlokError)) captureException(error);
            setState((current) => (current.key === key ? { ...current, error, loading: false } : current));
        }
    }, [key]);

    useEffect(() => {
        if (enabled) void reload();
    }, [enabled, reload]);

    const set = useCallback(
        (next: T) => {
            const at = Date.now();
            memory.set(key, { data: next, at });
            setState({ key, data: next, at, error: null, loading: false });
        },
        [key],
    );

    const current = state.key === key ? state : fromMemory<T>(key, enabled);
    return { data: current.data, at: current.at, error: current.error, loading: current.loading, reload, set };
}

/** Forget a cached answer, so the next page that shows it asks again first. */
export function forget(key: string): void {
    memory.delete(key);
}

/** The overview is shared by every page; an action that returns it, puts it here. */
export const OVERVIEW_KEY = 'overview';
export function rememberOverview(overview: AppStudyOverview): void {
    memory.set(OVERVIEW_KEY, { data: overview, at: Date.now() });
}

// -----------------------------------------------------------------------------
// Exams in the group (December 2026)
// -----------------------------------------------------------------------------

/** Who in the group has an exam when, from two weeks ago (`AppStudyGroupExams`). */
export const fetchStudyGroupExams = (groupId: string) => call<AppStudyGroupExams>('GET', `/groepen/${encodeURIComponent(groupId)}/examens`);

/** Good luck, with the clover; with `message`, your own words instead. Once per exam per person. */
export const wishExamLuck = (examId: string, message: string | null) =>
    call<AppStudyExamWishResult>('POST', '/examens/succes', message ? { examId, message } : { examId });

/** Whether your groups see your exams (on by default). */
export const setShareExams = (share: boolean) => call<unknown>('PUT', '/examens', { share });

/**
 * Your own exams as the block planner of Burgieclan holds them, for vtk.be's copy: whoever fills
 * them in only here never lets their planning pass through vtk.be, and their group would not see them.
 */
export const copyExams = (exams: { id: string; subject: string; subjectLabel: string; date: string; time: string | null; duration: number | null }[]) =>
    call<{ count: number }>('PUT', '/examens/kopie', { exams });

/** The exams of today and tomorrow in your groups, and which of your own may still get their questions (`recall`). */
export const fetchStudyExamsSoon = () => call<AppStudyExamsSoon>('GET', '/examens');

/** "Wat vroegen ze?": one of your exams, and what is already there. `courseId` for a course you typed yourself. */
export const fetchExamRecall = (id: string, courseId: number | null) =>
    call<AppStudyExamRecall>('GET', `/examens/vragen/${encodeURIComponent(id)}`, undefined, { vak: courseId ?? undefined });

/** "I do not remember anything": nothing asks about this exam again, in the app neither. */
export const skipExamRecall = (id: string) => call<{ ok: true }>('DELETE', `/examens/vragen/${encodeURIComponent(id)}`);

/** The questions you still remember; vtk.be decides about the bricks, and keeps them when it cannot add them yet. */
export const sendExamRecall = (id: string, input: AppStudyExamRecallInput) =>
    call<AppStudyExamRecallResult>('POST', `/examens/vragen/${encodeURIComponent(id)}`, input);
