'use client';

import { PdfPageSkeleton } from '@/components/loading/LoadingPage';
import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url,
).toString();

const MAX_PAGE_WIDTH = 760;

interface ExamPdfPreviewCanvasProps {
    url: string;
    onPagesLoaded?: (count: number) => void;
}

/**
 * Renders a generated exam PDF blob inside the preview dialog using the same react-pdf stack
 * as DocumentPreview, sized responsively to the dialog's width.
 */
export default function ExamPdfPreviewCanvas({ url, onPagesLoaded }: ExamPdfPreviewCanvasProps) {
    const { t } = useTranslation();
    const containerRef = useRef<HTMLDivElement>(null);
    const [pageWidth, setPageWidth] = useState<number | null>(null);
    const [numPages, setNumPages] = useState<number | null>(null);

    useLayoutEffect(() => {
        const el = containerRef.current;
        if (!el) return;

        const update = () => {
            const inner = Math.floor(el.clientWidth);
            if (inner > 0) {
                setPageWidth(Math.min(inner, MAX_PAGE_WIDTH));
            }
        };
        update();

        const observer = new ResizeObserver(update);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    return (
        <div ref={containerRef} className="flex w-full flex-col items-center">
            {pageWidth === null ? (
                <PdfPageSkeleton />
            ) : (
                <Document
                    file={url}
                    loading={<PdfPageSkeleton />}
                    error={<p className="vtk-error-text m-0 py-6">{t('exam.pdf.error')}</p>}
                    onLoadSuccess={({ numPages: count }) => {
                        setNumPages(count);
                        onPagesLoaded?.(count);
                    }}
                    className="flex flex-col items-center gap-4"
                >
                    {Array.from({ length: numPages ?? 0 }, (_, index) => (
                        <div
                            key={index + 1}
                            className="overflow-hidden rounded-[4px] bg-white shadow-card ring-1 ring-black/8"
                        >
                            <Page
                                pageNumber={index + 1}
                                width={pageWidth}
                                loading={<PdfPageSkeleton />}
                            />
                        </div>
                    ))}
                </Document>
            )}
        </div>
    );
}
