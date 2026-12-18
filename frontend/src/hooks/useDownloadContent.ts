import { ApiClient } from '@/actions/api';
import { captureException } from "@sentry/nextjs";
import { isErrorResponse } from '@/hooks/useApi';
import { fetchDocumentFileUrl } from '@/hooks/useDocumentFileUrl';
import { useToast } from '@/components/ui/Toast';
import type { Document } from '@/types/entities';
import { useEffect, useState } from 'react';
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

/**
 * A general hook for downloading different types of content (documents, programs, modules, courses)
 * either individually or as a ZIP archive
 */
const useDownloadContent = () => {
    const [loading, setLoading] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);
    const { showToast } = useToast();
    const { t } = useTranslation();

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

            // Route through ApiClient so an expired 1-hour JWT refreshes transparently via the
            // 30-day refresh token instead of failing with 401 and kicking the user to /login.
            let result: unknown;
            try {
                result = await ApiClient('POST', '/api/zip', payload);
            } catch {
                // Login redirect from ApiClient; Next.js carries it out.
                return;
            }

            if (isErrorResponse(result)) {
                throw new Error(result.error.detail ?? result.error.message ?? 'Download failed');
            }

            if (result === null) {
                throw new Error('Nothing to download');
            }

            const url = (result as { url?: unknown }).url;
            if (typeof url !== 'string') {
                throw new Error('Unexpected response from the server');
            }

            // Local storage answers with a path on the backend; S3 with an absolute bucket URL.
            startBrowserDownload(new URL(url, backendBaseUrl).toString());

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

    return {
        downloadSingleDocument,
        downloadContent,
        loading,
        error,
        clearError: () => setError(null)
    };
};

export default useDownloadContent;
