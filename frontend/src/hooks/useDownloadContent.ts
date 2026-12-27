import { captureException } from "@sentry/nextjs";
import { fetchDocumentFileUrl } from '@/hooks/useDocumentFileUrl';
import { useToast } from '@/components/ui/Toast';
import type { Document } from '@/types/entities';
import { startBrowserDownload } from '@/utils/browserDownload';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Downloads one document. Several at once, or a whole course, module or program, come as a zip:
 * see `startZipDownload`.
 */
const useDownloadContent = () => {
    const [loading, setLoading] = useState<boolean>(false);
    const { showToast } = useToast();
    const { t } = useTranslation();

    /**
     * Asks the backend for a short-lived link first, which also answers "not found" or "no
     * access" as a normal error for the toast. The browser then downloads from that link by
     * itself, so the file streams straight from storage to disk instead of through memory.
     *
     * With `pdfCopy`, it downloads the PDF copy the backend made of an office file instead.
     */
    const downloadSingleDocument = async (document: Document, pdfCopy = false) => {
        try {
            setLoading(true);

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
            const message = err instanceof Error ? err.message : 'Unknown download error';
            captureException(new Error(message), { extra: { context: "Download error" } });
            showToast(t('download.download-error', { error: message }), 'error');
        } finally {
            setLoading(false);
        }
    };

    return { downloadSingleDocument, loading };
};

export default useDownloadContent;
