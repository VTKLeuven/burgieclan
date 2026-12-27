'use client';

import { ApiClient } from '@/actions/api';
import { usePreloadedApi } from '@/components/ApiSeed';
import { apiGet, isErrorResponse, useApi } from '@/hooks/useApi';
import type { ToledoCourseCount, ToledoCourseDetail } from '@/types/entities';
import { apiEndpoints } from '@/utils/apiEndpoints';
import { convertToToledoCourseDetail, convertToToledoOverview } from '@/utils/convertToEntity';
import { useEffect, useState } from 'react';

/** Sent after something was shared, so the page behind the dialog asks again. */
const TOLEDO_CHANGED_EVENT = 'burgieclan:toledo-changed';
export const notifyToledoChanged = () => window.dispatchEvent(new Event(TOLEDO_CHANGED_EVENT));

/** One Toledo read: the page's seed first, then a fresh fetch, and again after sharing. */
function useToledoRead<T>(endpoint: string | null, convert: (value: unknown) => T) {
    const readPreloadedApi = usePreloadedApi();
    const { request } = useApi();
    const [result, setResult] = useState<{ endpoint: string; value: T } | null>(() => {
        const preloaded = endpoint ? readPreloadedApi(endpoint) : undefined;
        return endpoint && preloaded ? { endpoint, value: convert(preloaded) } : null;
    });
    const [failed, setFailed] = useState(false);
    const [version, setVersion] = useState(0);

    useEffect(() => {
        const onChange = () => setVersion((current) => current + 1);
        window.addEventListener(TOLEDO_CHANGED_EVENT, onChange);
        return () => window.removeEventListener(TOLEDO_CHANGED_EVENT, onChange);
    }, []);

    useEffect(() => {
        if (!endpoint) return;
        let cancelled = false;
        request('GET', endpoint).then((data) => {
            if (cancelled) return;
            if (data) setResult({ endpoint, value: convert(data) });
            setFailed(!data);
        });
        return () => { cancelled = true; };
    }, [endpoint, request, version, convert]);

    const value = result && result.endpoint === endpoint ? result.value : null;
    return { value, failed: failed && value === null };
}

export function useToledoOverview(): { courses: ToledoCourseCount[] | null; failed: boolean } {
    const { value, failed } = useToledoRead(apiEndpoints.toledo(), convertToToledoOverview);
    return { courses: value, failed };
}

export function useToledoCourse(id: string | null): { detail: ToledoCourseDetail | null; failed: boolean } {
    const { value, failed } = useToledoRead(id ? apiEndpoints.toledoCourse(id) : null, convertToToledoCourseDetail);
    return { detail: value, failed: failed || id === null };
}

export type ToledoProblem = 'video' | 'link' | 'file' | 'size' | 'course' | 'url' | 'rate' | 'unavailable' | 'other';
export type ToledoShareResult = 'shared' | 'duplicate' | { problem: ToledoProblem };

const share = async (endpoint: string, body: unknown): Promise<ToledoShareResult> => {
    let result: unknown;
    try {
        result = await ApiClient('POST', endpoint, body);
    } catch {
        // The connection dropped, or the session is over and Next is already on its way to the login page.
        return { problem: 'other' };
    }
    if (isErrorResponse(result)) {
        const { status, reason } = result.error;
        if (status === 413) return { problem: 'size' };
        if (status === 429) return { problem: 'rate' };
        if (status === 404) return { problem: 'unavailable' };
        const known = (['video', 'link', 'file', 'course', 'url'] as const).find((name) => name === reason);
        return { problem: known ?? 'other' };
    }
    return (result as { duplicate?: unknown } | null)?.duplicate === true ? 'duplicate' : 'shared';
};

export const shareToledoFile = (courseId: number, file: File): Promise<ToledoShareResult> => {
    const body = new FormData();
    body.append('course', String(courseId));
    body.append('file', file, file.name);
    return share('/api/toledo/files', body);
};

export const shareToledoLink = (courseId: number, url: string, title: string): Promise<ToledoShareResult> => (
    share('/api/toledo/links', { course: courseId, url, title })
);

/** Counts that a shared link was opened, without holding up the tab it opens in. Files are counted by `toledoFileUrl`. */
export const recordToledoLinkOpened = (itemId: number): void => {
    void ApiClient('POST', `/api/toledo/items/${itemId}/opened`, {}).catch(() => { });
};

/** A short-lived link to a shared file, asked for right before it is opened; null when that fails. */
export async function toledoFileUrl(itemId: number): Promise<string | null> {
    try {
        const result = await apiGet(`/api/toledo/items/${itemId}/file-url`);
        const url = isErrorResponse(result) ? undefined : (result as { url?: unknown } | null)?.url;
        // Local storage answers with a path on the backend; S3 with an absolute bucket URL.
        return typeof url === 'string' ? new URL(url, process.env.NEXT_PUBLIC_BACKEND_URL).toString() : null;
    } catch {
        return null;
    }
}
