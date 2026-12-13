'use client'

import { apiGet, isErrorResponse } from '@/hooks/useApi';
import { useCallback, useEffect, useSyncExternalStore } from 'react';

/**
 * What the page knows about one image: a link to show it from, that a moderator removed it, or
 * that it is not part of this exam (e.g. pasted from another reconstruction).
 */
export type ExamImageLink =
    | { status: 'loading' }
    | { status: 'ready'; url: string }
    | { status: 'removed' }
    | { status: 'unavailable' };

const LOADING: ExamImageLink = { status: 'loading' };
const REMOVED: ExamImageLink = { status: 'removed' };
const UNAVAILABLE: ExamImageLink = { status: 'unavailable' };

/** An image that failed to load asks for a fresh link at most this often. */
const RETRY_AFTER_MS = 60_000;

/** After a failed request for links, its images ask again this much later, doubling up to the maximum. */
const RETRY_FAILED_MS = 10_000;
const RETRY_FAILED_MAX_MS = 5 * 60_000;

/**
 * Delay before re-checking an image UUID that was missing on the first lookup. Covers the collab
 * server's 2s store debounce when an image is copy-pasted from another exam of the same course.
 */
const RETRY_MISSING_MS = 2_600;

type ApiImages = Record<string, { url?: unknown; removed?: unknown }>;

/**
 * The short-lived links to one exam's images (GET /api/exams/{id}/image-urls), shared by every
 * image on the page. Images are not public, so the document only holds their UUIDs.
 *
 * One request covers every image: server actions run one at a time, so a request per image
 * would load a long reconstruction image by image. A link expires after ten minutes, but an
 * image that has loaded stays on screen; only when it has to load again and fails does it ask
 * for a fresh link (`retry`). A link that still works is kept, so nothing downloads twice.
 *
 * A request that fails (a deploy, a lost connection) is not the final word: its images say they
 * cannot be shown, and ask again a while later and whenever they mount again.
 */
class ExamImageLinks {
    private readonly links = new Map<string, ExamImageLink>();
    private readonly wanted = new Set<string>();
    private readonly lastRetry = new Map<string, number>();
    private readonly listeners = new Set<() => void>();
    /** Images whose last request for a link failed. */
    private readonly failed = new Set<string>();
    /** Images missing on the first lookup that get one follow-up fetch after collab stores. */
    private readonly pendingMissing = new Set<string>();
    private readonly retriedMissing = new Set<string>();
    private failedDelay = RETRY_FAILED_MS;
    private failedTimer: ReturnType<typeof setTimeout> | null = null;
    private missingTimer: ReturnType<typeof setTimeout> | null = null;
    private scheduled = false;
    private loading = false;

    constructor(private readonly examId: number) {}

    subscribe = (listener: () => void) => {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    };

    get(uuid: string): ExamImageLink {
        return this.links.get(uuid) ?? LOADING;
    }

    /** Asks for a link to an image this page has none for yet, or whose request failed. */
    want(uuid: string) {
        if ((!this.links.has(uuid) && !this.pendingMissing.has(uuid)) || this.failed.has(uuid)) {
            this.wanted.add(uuid);
            this.schedule();
        }
    }

    /** A link that came with an upload: no need to ask. */
    prime(uuid: string, url: string) {
        this.pendingMissing.delete(uuid);
        this.retriedMissing.delete(uuid);
        this.failed.delete(uuid);
        this.links.set(uuid, { status: 'ready', url });
        this.notify();
    }

    /** The image failed to load from `url`, most likely because the link expired. */
    retry(uuid: string, url: string) {
        const current = this.links.get(uuid);
        if (current?.status !== 'ready' || current.url !== url) {
            return;
        }
        const now = Date.now();
        if (now - (this.lastRetry.get(uuid) ?? 0) < RETRY_AFTER_MS) {
            // A fresh link failed too: the file itself is the problem.
            this.links.set(uuid, UNAVAILABLE);
            this.notify();
            return;
        }
        this.lastRetry.set(uuid, now);
        this.links.delete(uuid);
        this.want(uuid);
        this.notify();
    }

    private schedule() {
        if (this.scheduled || this.loading) {
            return;
        }
        this.scheduled = true;
        // Every image of the page mounts at about the same moment; one request serves them all.
        setTimeout(() => {
            this.scheduled = false;
            void this.load();
        }, 0);
    }

    private async load() {
        this.loading = true;
        const asked = new Set(this.wanted);
        this.wanted.clear();

        let images: ApiImages | null = null;
        try {
            const result = await apiGet(`/api/exams/${this.examId}/image-urls`);
            if (!isErrorResponse(result)) {
                images = (result as { images?: ApiImages } | null)?.images ?? null;
            }
        } catch {
            // A redirect to the login page surfaces here; Next.js carries it out.
        }

        if (images === null) {
            for (const uuid of asked) {
                this.links.set(uuid, UNAVAILABLE);
                this.failed.add(uuid);
            }
            this.retryFailedLater();
        } else {
            this.failedDelay = RETRY_FAILED_MS;
            let scheduleMissingRetry = false;
            for (const uuid of asked) {
                const image = images[uuid];
                this.failed.delete(uuid);
                this.pendingMissing.delete(uuid);
                if (image?.removed === true) {
                    this.retriedMissing.delete(uuid);
                    this.links.set(uuid, REMOVED);
                } else if (typeof image?.url === 'string') {
                    this.retriedMissing.delete(uuid);
                    // Local storage answers with a path on the backend, S3 with an absolute link.
                    this.links.set(uuid, { status: 'ready', url: new URL(image.url, process.env.NEXT_PUBLIC_BACKEND_URL).toString() });
                } else if (!this.retriedMissing.has(uuid)) {
                    // May have just been copy-pasted from another exam of the same course before
                    // the collab server flushed the document; wait one debounce window before
                    // declaring it unavailable.
                    this.retriedMissing.add(uuid);
                    this.pendingMissing.add(uuid);
                    scheduleMissingRetry = true;
                } else {
                    // Not one of this exam's images, e.g. pasted from another course.
                    this.links.set(uuid, UNAVAILABLE);
                }
            }
            if (scheduleMissingRetry) {
                this.retryMissingLater();
            }
            if (this.failed.size === 0 && this.failedTimer !== null) {
                clearTimeout(this.failedTimer);
                this.failedTimer = null;
            }
        }

        this.loading = false;
        this.notify();
        if (this.wanted.size > 0) {
            this.schedule();
        }
    }

    private retryMissingLater() {
        if (this.missingTimer !== null) {
            return;
        }
        this.missingTimer = setTimeout(() => {
            this.missingTimer = null;
            if (this.listeners.size > 0 && this.pendingMissing.size > 0) {
                this.pendingMissing.forEach((uuid) => this.wanted.add(uuid));
                this.pendingMissing.clear();
                this.schedule();
            }
        }, RETRY_MISSING_MS);
    }

    private retryFailedLater() {
        if (this.failedTimer !== null) {
            return;
        }
        const delay = this.failedDelay;
        this.failedDelay = Math.min(delay * 2, RETRY_FAILED_MAX_MS);
        this.failedTimer = setTimeout(() => {
            this.failedTimer = null;
            // Only while images are on screen; one that mounts later asks by itself (want).
            if (this.listeners.size > 0) {
                this.failed.forEach((uuid) => this.wanted.add(uuid));
                this.schedule();
            }
        }, delay);
    }

    private notify() {
        this.listeners.forEach((listener) => listener());
    }
}

const perExam = new Map<number, ExamImageLinks>();

export function examImageLinks(examId: number): ExamImageLinks {
    let links = perExam.get(examId);
    if (!links) {
        links = new ExamImageLinks(examId);
        perExam.set(examId, links);
    }
    return links;
}

/** The link for one image while it is on the page, and what to call when it fails to load. */
export function useExamImageLink(examId: number | null, uuid: string | null) {
    const links = examId !== null ? examImageLinks(examId) : null;
    const subscribe = useCallback(
        (listener: () => void) => (links ? links.subscribe(listener) : () => {}),
        [links],
    );
    const link = useSyncExternalStore(
        subscribe,
        () => (links && uuid ? links.get(uuid) : UNAVAILABLE),
        () => LOADING,
    );

    useEffect(() => {
        if (links && uuid) {
            links.want(uuid);
        }
    }, [links, uuid]);

    const retry = useCallback(() => {
        if (links && uuid && link.status === 'ready') {
            links.retry(uuid, link.url);
        }
    }, [links, uuid, link]);

    return { link, retry };
}
