import { ApiClient } from '@/actions/api';
import { captureException } from "@sentry/nextjs";
import { isErrorResponse } from '@/hooks/useApi';
import { fetchDocumentFileUrl } from '@/hooks/useDocumentFileUrl';
import { useToast } from '@/components/ui/Toast';
import type { Document } from '@/types/entities';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface DownloadOptions {
    documents?: Document[];
    programIds?: number[];
    moduleIds?: number[];
    courseIds?: number[];
}

/**
 * Hand a signed link to the browser's own download handling.
 *
 * The link answers with Content-Disposition: attachment, so following it saves the file
 * under the name the backend chose and leaves the current page where it is. The file
 * streams straight from storage to disk instead of through this page's memory.
 */
const startBrowserDownload = (url: string): void => {
    const link = window.document.createElement('a');
    link.href = url;
    link.rel = 'noopener';
    window.document.body.appendChild(link);
    link.click();
    window.document.body.removeChild(link);
};

/** How often to ask again while the backend builds a zip. */
const ZIP_POLL_INTERVAL_MS = 3000;

/** When to give up waiting for a zip; a whole program takes a few minutes. */
const ZIP_MAX_WAIT_MS = 30 * 60_000;

/** While the backend builds a zip: how many of its files are copied so far. */
export interface ZipProgress {
    done: number;
    total: number;
}

type ZipResponse =
    | { url: string }
    | { status: 'queued' | 'building'; done: number; total: number };

/**
 * Whether a server action rejected because it redirects (ApiClient sends an expired session
 * to the login page). Next carries the redirect out by itself; anything else is a real failure,
 * such as a proxy answering 502, and must reach the user.
 */
const isRedirect = (err: unknown): boolean =>
    typeof err === 'object'
    && err !== null
    && 'digest' in err
    && typeof err.digest === 'string'
    && err.digest.startsWith('NEXT_REDIRECT');

/** A failure with a message written for the user, shown as it is. */
class ZipError extends Error {}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * A general hook for downloading different types of content (documents, programs, modules, courses)
 * either individually or as a ZIP archive
 */
const useDownloadContent = () => {
    const [loading, setLoading] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);
    const [zipProgress, setZipProgress] = useState<ZipProgress | null>(null);
    const { showToast } = useToast();
    const { t } = useTranslation();
    // Stops waiting for a zip once the button is gone; the backend finishes it all the same,
    // so the next click gets it at once.
    const unmounted = useRef(false);
    useEffect(() => {
        unmounted.current = false;
        return () => {
            unmounted.current = true;
        };
    }, []);

    // Handle download error notifications
    useEffect(() => {
        if (error) {
            captureException(
                new Error(error),
                {
                    extra: { context: "Download error" },
                }
            );
            showToast(t('download.download-error', { error }), 'error');
        }
    }, [error, showToast, t]);

    /**
     * Download a single document.
     *
     * Asks the backend for a short-lived link first, which also answers "not found" or "no
     * access" as a normal error for the toast. The browser then downloads from that link by
     * itself, so the file streams straight from storage to disk instead of through memory.
     *
     * With `pdfCopy`, it downloads the PDF copy the backend made of an office file instead.
     */
    const downloadSingleDocument = async (document: Document, pdfCopy = false) => {
        try {
            setLoading(true);
            setError(null);

            const result = await fetchDocumentFileUrl(document.id, false, pdfCopy);
            if (result === null) {
                return; // The session expired; ApiClient is redirecting to the login page.
            }
            if ('error' in result) {
                throw new Error(result.error.detail ?? result.error.message ?? 'Download failed');
            }

            startBrowserDownload(result.url);

            showToast(t('download.download-success'), 'success');
        } catch (err) {
            if (err instanceof Error) {
                setError(err.message);
            } else {
                setError('Unknown download error');
            }
        } finally {
            setLoading(false);
        }
    };

    /**
     * Download content as a ZIP archive
     * @param options Object containing arrays of documents, programs, modules, and courses to download
     */
    const downloadContent = async (options: DownloadOptions) => {
        const backendBaseUrl = process.env.NEXT_PUBLIC_BACKEND_URL;
        if (!backendBaseUrl) {
            setError('Missing environment variable for backend base URL');
            return;
        }

        const totalItems =
            (options.documents?.length || 0) +
            (options.programIds?.length || 0) +
            (options.moduleIds?.length || 0) +
            (options.courseIds?.length || 0);

        if (totalItems === 0) {
            setError('No content selected for download');
            return;
        }

        // A single document goes straight to its file; only several need a ZIP.
        if (totalItems === 1 && options.documents?.length === 1) {
            const document = options.documents[0];

            await downloadSingleDocument(document);
            return;
        }

        try {
            setLoading(true);
            setError(null);

            // Prepare API payload with resource IDs
            const payload = {
                documents: options.documents?.map(doc => `/api/documents/${doc.id}`) || [],
                programs: options.programIds?.map(id => `/api/programs/${id}`) || [],
                modules: options.moduleIds?.map(id => `/api/modules/${id}`) || [],
                courses: options.courseIds?.map(id => `/api/courses/${id}`) || [],
            };

            // Asked again with the same selection until the zip is ready: building one takes
            // minutes for a whole program, so the backend builds it in the background and
            // answers 202 with its progress meanwhile.
            const startedAt = Date.now();
            let announced = false;
            let url: string | null = null;
            while (url === null) {
                // Route through ApiClient so an expired 1-hour JWT refreshes transparently via the
                // 30-day refresh token instead of failing with 401 and kicking the user to /login.
                let result: unknown;
                try {
                    result = await ApiClient('POST', '/api/zip', payload);
                } catch (err) {
                    if (isRedirect(err)) {
                        return;
                    }
                    throw err;
                }

                if (isErrorResponse(result)) {
                    if (result.error.reason === 'ZIP_FAILED') {
                        throw new ZipError(t('download.zip-failed'));
                    }
                    throw new Error(result.error.detail ?? result.error.message ?? 'Download failed');
                }

                if (result === null) {
                    throw new Error('Nothing to download');
                }

                const response = result as Partial<ZipResponse>;
                if ('url' in response && typeof response.url === 'string') {
                    url = response.url;
                    break;
                }
                if (!('status' in response) || (response.status !== 'queued' && response.status !== 'building')) {
                    throw new Error('Unexpected response from the server');
                }

                if (!announced) {
                    announced = true;
                    showToast(t('download.zip-preparing'), 'success', { durationMs: 8000 });
                }
                setZipProgress({ done: response.done ?? 0, total: response.total ?? 0 });

                if (Date.now() - startedAt > ZIP_MAX_WAIT_MS) {
                    throw new ZipError(t('download.zip-timeout'));
                }
                await wait(ZIP_POLL_INTERVAL_MS);
                if (unmounted.current) {
                    return;
                }
            }

            // Local storage answers with a path on the backend; S3 with an absolute bucket URL.
            startBrowserDownload(new URL(url, backendBaseUrl).toString());

            showToast(t('download.download-success'), 'success');

        } catch (err) {
            if (err instanceof ZipError) {
                captureException(err, { extra: { context: "Download error" } });
                showToast(err.message, 'error', { durationMs: 8000 });
            } else if (err instanceof Error) {
                setError(err.message);
            } else {
                setError('Unknown download error');
            }
        } finally {
            setLoading(false);
            setZipProgress(null);
        }
    };

    return {
        downloadSingleDocument,
        downloadContent,
        loading,
        zipProgress,
        error,
        clearError: () => setError(null)
    };
};

export default useDownloadContent;
