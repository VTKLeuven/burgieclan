'use client';

import type { GeneratedExamPdf } from '@/components/exam/examPdf';
import { PdfPageSkeleton } from '@/components/loading/LoadingPage';
import { Dialog, DialogBody, DialogTitle } from '@/components/ui/Dialog';
import { Download, ExternalLink } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

// Lazy-load react-pdf so pdfjs-dist never runs during SSR (no DOMMatrix in Node).
const ExamPdfPreviewCanvas = dynamic(
    () => import('@/components/exam/ExamPdfPreviewCanvas'),
    { ssr: false, loading: () => <PdfPageSkeleton /> },
);

interface ExamPdfPreviewDialogProps {
    isOpen: boolean;
    onClose: () => void;
    loading: boolean;
    error: boolean;
    pdf: GeneratedExamPdf | null;
    sittingLabel?: string | null;
    onDownload: () => void;
}

export default function ExamPdfPreviewDialog({
    isOpen,
    onClose,
    loading,
    error,
    pdf,
    sittingLabel = null,
    onDownload,
}: ExamPdfPreviewDialogProps) {
    const { t } = useTranslation();
    const [blobUrl, setBlobUrl] = useState<string | null>(null);
    const [pageCount, setPageCount] = useState<number | null>(null);
    const saveLabel = sittingLabel ? t('exam.pdf.save-sitting', { label: sittingLabel }) : t('exam.pdf.save');

    useEffect(() => {
        if (!pdf) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setBlobUrl(null);
            setPageCount(null);
            return;
        }
        const url = URL.createObjectURL(pdf.blob);
        setBlobUrl(url);
        setPageCount(pdf.pageCount);
        return () => {
            URL.revokeObjectURL(url);
        };
    }, [pdf]);

    const openInBrowser = () => {
        if (!pdf) return;
        const tabUrl = URL.createObjectURL(pdf.blob);
        window.open(tabUrl, '_blank', 'noopener,noreferrer');
        window.setTimeout(() => URL.revokeObjectURL(tabUrl), 60_000);
    };

    return (
        <Dialog isOpen={isOpen} onClose={onClose} size="5xl" className="px-0! pb-5! pt-5! sm:px-0! sm:pb-6! sm:pt-5!">
            <div className="absolute top-4 right-[52px] flex items-center gap-1">
                {pdf && !loading && (
                    <button
                        type="button"
                        onClick={openInBrowser}
                        className="vtk-icon-button"
                        title={t('document.open-in-browser')}
                        aria-label={t('document.open-in-browser')}
                    >
                        <ExternalLink className="size-4" aria-hidden="true" />
                    </button>
                )}
                <button
                    type="button"
                    className="vtk-icon-button"
                    onClick={onDownload}
                    disabled={loading || !pdf}
                    title={saveLabel}
                    aria-label={saveLabel}
                >
                    <Download className="size-4" aria-hidden="true" />
                </button>
            </div>

            <DialogTitle className="flex flex-wrap items-center gap-x-3 gap-y-1 px-6! pr-32!">
                <span>{t('exam.pdf.preview-title')}</span>
                {sittingLabel && (
                    <span className="exam-chip exam-chip--day font-normal">{sittingLabel}</span>
                )}
                {pageCount !== null && !loading && (
                    <span className="text-small font-normal text-fg-muted tabular">
                        {t('exam.pdf.pages', { count: pageCount })}
                    </span>
                )}
            </DialogTitle>

            <DialogBody className="mt-4! px-6!">
                <div className="max-h-[78vh] overflow-y-auto rounded-card border border-border bg-vtk-paper-2 p-4 sm:p-6">
                    {loading && (
                        <div className="mx-auto max-w-[760px]">
                            <PdfPageSkeleton />
                        </div>
                    )}
                    {!loading && error && (
                        <p className="vtk-error-text m-0 py-8 text-center">{t('exam.pdf.error')}</p>
                    )}
                    {!loading && !error && blobUrl && (
                        <ExamPdfPreviewCanvas url={blobUrl} onPagesLoaded={setPageCount} />
                    )}
                </div>
            </DialogBody>
        </Dialog>
    );
}
