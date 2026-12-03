'use client'

import useDownloadContent from "@/hooks/useDownloadContent";
import type { Document } from "@/types/entities";
import { FileDown, Loader } from "lucide-react";
import { useTranslation } from 'react-i18next';

/**
 * "Download as PDF" for an office document whose PDF copy is ready (`previewStatus`), next to
 * the normal download of the original. The copy is the same one the preview shows.
 */
export default function DownloadPdfCopyButton({ document, disabled = false }: { document: Document; disabled?: boolean }) {
    const { downloadSingleDocument, loading } = useDownloadContent();
    const { t } = useTranslation();

    return (
        <button
            type="button"
            className="vtk-button vtk-button-sm"
            onClick={(e) => {
                e.stopPropagation();
                if (disabled || loading) return;
                void downloadSingleDocument(document, true);
            }}
            disabled={disabled || loading}
            title={t('download.as-pdf-title')}
            aria-label={t('download.as-pdf-title')}
        >
            {loading
                ? <Loader className="size-4 animate-spin" aria-hidden="true" />
                : <FileDown className="size-4" aria-hidden="true" />}
            {/* Icon only until there is room: beside the title, a third labelled button
                squeezed the title into a narrow column on mid-size screens. */}
            <span className="hidden xl:inline">{t('download.as-pdf')}</span>
        </button>
    );
}
