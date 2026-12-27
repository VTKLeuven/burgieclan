import { ApiClient } from '@/actions/api';
import { isErrorResponse } from '@/hooks/useApi';
import { startBrowserDownload } from '@/utils/browserDownload';
import { captureException } from '@sentry/nextjs';
import { useSyncExternalStore } from 'react';

/**
 * Zip downloads, from the click until the browser has the file.
 *
 * The backend builds a zip in the background and is asked again until it is there. That waiting
 * lives here, outside any component: it used to belong to the button, so leaving the page (or a
 * list drawing its rows again) silently ended it and the promised download never came. The card
 * in the corner (ZipDownloads) shows every zip in this list, and a button finds its own by key.
 */

/** What to put in the zip: ids of the API resources POST /api/zip accepts. */
export interface ZipSelection {
    documentIds?: number[];
    programIds?: number[];
    moduleIds?: number[];
    courseIds?: number[];
    /** Only these folders of the programs, modules and courses. */
    categoryIds?: number[];
}

export type ZipStatus =
    /** Asked for; the backend has not started on it (yet). */
    | 'queued'
    /** Copying files: `done` of `total`. */
    | 'building'
    /** Every file is copied; the zip itself is being stored. */
    | 'finishing'
    /** Handed to the browser. */
    | 'ready'
    | 'failed';

export type ZipFailure = 'failed' | 'timeout' | 'empty' | 'error';

export interface ZipDownload {
    key: string;
    /** What it is a zip of, as the reader knows it: the course, the folder. */
    label: string;
    selection: ZipSelection;
    status: ZipStatus;
    done: number;
    total: number;
    failure?: ZipFailure;
}

/** How long to wait before asking again: often at first, since most courses take seconds. */
const pollDelay = (attempt: number): number => (attempt < 5 ? 1000 : 3000);

/** When to give up waiting for a zip; a whole program takes a few minutes. */
const MAX_WAIT_MS = 30 * 60_000;

/** A deploy or a dropped connection may cost a few answers; only then is it a failure. */
const MAX_FAILED_POLLS = 5;

/** How long the card of a finished zip stays. */
const READY_VISIBLE_MS = 12_000;

let downloads: readonly ZipDownload[] = [];
const NONE: readonly ZipDownload[] = [];
const listeners = new Set<() => void>();
/** The run that is waiting for each key, so one that was dismissed knows it is no longer wanted. */
const runs = new Map<string, symbol>();

const publish = (next: readonly ZipDownload[]): void => {
    downloads = next;
    listeners.forEach((listener) => listener());
};

const update = (key: string, change: Partial<ZipDownload>): void => {
    publish(downloads.map((download) => (download.key === key ? { ...download, ...change } : download)));
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The same selection always has the same key, in whatever order it was made. */
export const zipKey = (selection: ZipSelection): string => JSON.stringify(
    [selection.programIds, selection.moduleIds, selection.courseIds, selection.documentIds, selection.categoryIds]
        .map((ids) => [...(ids ?? [])].sort((a, b) => a - b)),
);

export const isZipRunning = (download: ZipDownload | undefined): boolean =>
    download !== undefined && download.status !== 'ready' && download.status !== 'failed';

/**
 * Whether a server action rejected because it redirects (ApiClient sends an expired session
 * to the login page). Next carries the redirect out by itself; anything else is a real failure,
 * such as a proxy answering 502.
 */
const isRedirect = (err: unknown): boolean =>
    typeof err === 'object'
    && err !== null
    && 'digest' in err
    && typeof err.digest === 'string'
    && err.digest.startsWith('NEXT_REDIRECT');

/** Takes a zip off the list. One that is still being built is no longer waited for. */
export function dismissZipDownload(key: string): void {
    runs.delete(key);
    publish(downloads.filter((download) => download.key !== key));
}

/** Starts a zip download, or does nothing when the same one is already on its way. */
export function startZipDownload(selection: ZipSelection, label: string): void {
    const key = zipKey(selection);
    if (runs.has(key)) return;

    const run = Symbol(key);
    runs.set(key, run);
    publish([
        ...downloads.filter((download) => download.key !== key),
        { key, label, selection, status: 'queued', done: 0, total: 0 },
    ]);
    void waitForZip(key, run, selection);
}

async function waitForZip(key: string, run: symbol, selection: ZipSelection): Promise<void> {
    const wanted = () => runs.get(key) === run;
    const fail = (failure: ZipFailure, cause?: unknown) => {
        if (failure !== 'empty') {
            captureException(
                cause instanceof Error ? cause : new Error(`Zip download: ${failure}`),
                { extra: { context: 'Zip download', cause } },
            );
        }
        runs.delete(key);
        update(key, { status: 'failed', failure });
    };

    const iris = (resource: string, ids: number[] = []) => ids.map((id) => `/api/${resource}/${id}`);
    const payload = {
        documents: iris('documents', selection.documentIds),
        programs: iris('programs', selection.programIds),
        modules: iris('modules', selection.moduleIds),
        courses: iris('courses', selection.courseIds),
        documentCategories: iris('document_categories', selection.categoryIds),
    };

    const startedAt = Date.now();
    let failedPolls = 0;
    for (let attempt = 0; wanted(); attempt++) {
        let result: unknown;
        let problem: unknown = null;
        try {
            // Through ApiClient, so an expired 1-hour JWT refreshes by itself with the 30-day
            // refresh token instead of ending a long wait with a 401.
            result = await ApiClient('POST', `/api/zip?lang=${document.documentElement.lang}`, payload);
        } catch (err) {
            if (isRedirect(err)) {
                dismissZipDownload(key);
                return;
            }
            problem = err;
        }
        if (!wanted()) return;

        if (isErrorResponse(result)) {
            if (result.error.reason === 'ZIP_FAILED') {
                fail('failed');
                return;
            }
            problem = new Error(result.error.detail ?? result.error.message ?? 'Download failed');
            // Refused outright: asking again gives the same answer.
            if (result.error.status !== undefined && result.error.status < 500) {
                fail('error', problem);
                return;
            }
        }

        if (problem !== null) {
            failedPolls++;
            if (failedPolls >= MAX_FAILED_POLLS) {
                fail('error', problem);
                return;
            }
        } else {
            failedPolls = 0;
            if (result === null) {
                fail('empty');
                return;
            }

            const answer = result as { url?: unknown; status?: unknown; done?: number; total?: number };
            if (typeof answer.url === 'string') {
                finish(key, answer.url);
                return;
            }
            const done = answer.done ?? 0;
            const total = answer.total ?? 0;
            update(key, {
                status: answer.status !== 'building' ? 'queued' : total > 0 && done >= total ? 'finishing' : 'building',
                done,
                total,
            });
        }

        if (Date.now() - startedAt > MAX_WAIT_MS) {
            fail('timeout');
            return;
        }
        await wait(pollDelay(attempt));
    }
}

function finish(key: string, url: string): void {
    // Local storage answers with a path on the backend; S3 with an absolute bucket URL.
    startBrowserDownload(new URL(url, process.env.NEXT_PUBLIC_BACKEND_URL).toString());
    runs.delete(key);
    update(key, { status: 'ready' });

    const shown = downloads.find((download) => download.key === key);
    setTimeout(() => {
        // Not when it was started again in the meantime.
        if (downloads.find((download) => download.key === key) === shown) dismissZipDownload(key);
    }, READY_VISIBLE_MS);
}

const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

/** Every zip on its way or just finished, oldest first. */
export function useZipDownloads(): readonly ZipDownload[] {
    return useSyncExternalStore(subscribe, () => downloads, () => NONE);
}

/** One zip; only draws again when that one changes, so a long list of buttons stays quiet. */
export function useZipDownload(key: string): ZipDownload | undefined {
    return useSyncExternalStore(
        subscribe,
        () => downloads.find((download) => download.key === key),
        () => undefined,
    );
}
