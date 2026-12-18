'use client';

import { usePublishCurriculumLocation } from "@/components/curriculum/CurriculumLocationContext";
import DeleteDocumentButton from "@/components/document/DeleteDocumentButton";
import DocumentCommentSection from "@/components/document/DocumentCommentSection";
import DocumentFolderList from "@/components/document/DocumentFolderList";
import DocumentSiblingNav from "@/components/document/DocumentSiblingNav";
import OutdatedFlag from "@/components/document/OutdatedFlag";
import UnderReviewBox from "@/components/document/UnderReviewBox";
import ErrorPage from "@/components/error/ErrorPage";
import LoadingPage, { PdfPageSkeleton } from "@/components/loading/LoadingPage";
import DownloadPdfCopyButton from "@/components/ui/buttons/DownloadPdfCopyButton";
import DownloadSingleDocumentButton from "@/components/ui/buttons/DownloadSingleDocumentButton";
import VoteButton from "@/components/ui/buttons/VoteButton";
import CurriculumPageHeader from "@/components/ui/DynamicBreadcrumb";
import FavoriteButton from "@/components/ui/FavoriteButton";
import { useUser } from "@/components/UserContext";
import { useToast } from "@/components/ui/Toast";
import { logDocumentView } from "@/hooks/logDocumentView";
import { openDocumentInline, useDocumentFileUrl } from "@/hooks/useDocumentFileUrl";
import { useSiblingDocuments } from "@/hooks/useSiblingDocuments";
import { useApi } from "@/hooks/useApi";
import { usePreloadedApi } from '@/components/ApiSeed';
import type { Document } from "@/types/entities";
import { convertToDocument } from "@/utils/convertToEntity";
import { formatFileSize } from "@/utils/fileSize";
import { convertsToPdf, previewKindFor } from "@/utils/previewableFile";
import { useDocumentAsidePanel } from "@/components/layout/ShellPanels";
import SlideColumn from "@/components/layout/SlideColumn";
import { cn } from "@/lib/utils";
import { CalendarDays, ChevronLeft, ChevronRight, Download, ExternalLink, HardDrive, PenLine, UserRound } from "lucide-react";
import dynamic from "next/dynamic";
import PDFZoomBar from "@/components/document/pdf/PDFZoomBar";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { courseTitle } from "@/utils/courseName";
import { apiEndpoints } from '@/utils/apiEndpoints';

/**
 * The viewer's frame while its code loads: the zoom bar and the grey column with a blank page, as
 * the viewer itself first draws them. Without it the space under the title stayed empty and the
 * viewer then appeared in steps.
 */
function PDFViewerPlaceholder() {
    const noop = () => { };
    return (
        <div aria-hidden="true" className="pointer-events-none">
            <PDFZoomBar fit="width" zoom={1} onFitChange={noop} onZoomChange={noop} onZoomStep={noop} canFitPage={false} />
            <div className="bg-vtk-paper-2 p-4">
                <PdfPageSkeleton />
            </div>
        </div>
    );
}

// Lazy-load PDFViewer so pdfjs-dist never runs on the server (no DOMMatrix in Node)
const PDFViewer = dynamic(() => import("@/components/document/pdf/PDFViewer"), {
    ssr: false,
    loading: () => <PDFViewerPlaceholder />,
});
/**
 * Below this page width there is no room for the column beside the preview (folder, comments):
 * the comments move into a drawer behind a button beside the title, and the folder is left to
 * the curriculum tree, the breadcrumb and the previous/next arrows.
 */
const ASIDE_MIN_WIDTH = 1080;

/**
 * Renders an image document through a short-lived signed URL (matching PDFViewer) so an expired
 * 1-hour JWT refreshes transparently instead of failing with a raw 401 on `/files/download`.
 */
function DocumentImagePreview({ documentId, alt }: { documentId: number; alt?: string }) {
    const { t } = useTranslation();
    const { url, failed } = useDocumentFileUrl(documentId, { inline: true });

    if (failed) {
        return (
            <div className="vtk-empty flex h-80 w-full items-center justify-center text-center">
                {t('document.preview-error')}
            </div>
        );
    }

    if (!url) {
        return <div className="h-80 w-full animate-pulse rounded-[6px] bg-surface" aria-busy="true" />;
    }

    // Not next/image: the signed link points at storage (or a pre-signed bucket URL) and is
    // one-off per user, never a candidate for the image optimizer's cache.
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={url}
            alt={alt ?? ''}
            className="max-h-[75vh] max-w-full rounded-[6px] object-contain"
        />
    );
}

/** One fact in the line under the title: an icon, then the label in grey and the value in ink. */
function Fact({ icon, label, children }: { icon: ReactNode; label?: string; children: ReactNode }) {
    return (
        <span className="inline-flex min-w-0 items-center gap-1.5 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-icon">
            {icon}
            <span className="min-w-0 [overflow-wrap:anywhere]">
                {label && <span className="text-fg-muted">{label} </span>}
                <span className="text-fg-secondary">{children}</span>
            </span>
        </span>
    );
}

export default function DocumentPreview({ id }: { id: string }) {
    const readPreloadedApi = usePreloadedApi();
    const { t, i18n } = useTranslation();
    const currentLocale = i18n.language;
    const endpoint = apiEndpoints.document(id, currentLocale);
    const [document, setDocument] = useState<Document | null>(() => {
        const preloaded = readPreloadedApi(endpoint);
        return preloaded ? convertToDocument(preloaded) : null;
    });

    const [roomForAside, setRoomForAside] = useState(false);
    const previewLayoutRef = useRef<HTMLDivElement>(null);
    // Open or folded away is one choice for every document, remembered across visits.
    const asidePanel = useDocumentAsidePanel();
    const showAside = roomForAside && asidePanel.open;

    const { user } = useUser();
    const { showToast } = useToast();
    const { documents: siblings, loading: siblingsLoading } = useSiblingDocuments(
        document?.course?.id,
        document?.category?.id,
    );
    const { request, loading, error } = useApi();
    const router = useRouter();

    useEffect(() => {
        if (document?.id === Number(id)) return;

        const fetchDocumentData = async () => {
            const documentData = await request('GET', endpoint);
            if (!documentData) {
                return null;
            }
            setDocument(convertToDocument(documentData));
        };

        fetchDocumentData();
    }, [document?.id, endpoint, id, request]);

    useEffect(() => {
        logDocumentView(id);
    }, [id]);

    // Feeds the folder tree and the breadcrumb in the layout, which cannot read this route.
    usePublishCurriculumLocation({
        course: document?.course,
        category: document?.category,
        document: document ?? undefined,
    });

    // Set window title based on document name
    useEffect(() => {
        if (document?.name) {
            window.document.title = `${document.name} | Burgieclan`;
        }
    }, [document?.name]);

    // Use the actual page area rather than a viewport breakpoint. A wide curriculum sidebar,
    // browser zoom or OS scaling can make a nominally large laptop just as cramped as a smaller
    // screen. The column beside the preview only shows when both have genuinely useful space.
    useEffect(() => {
        const el = previewLayoutRef.current;
        if (!el) return;

        const observer = new ResizeObserver(([entry]) => {
            setRoomForAside(entry.contentRect.width >= ASIDE_MIN_WIDTH);
        });
        observer.observe(el);
        return () => observer.disconnect();
    }, [document?.id]);

    const header = <CurriculumPageHeader />;

    if (error) {
        return <ErrorPage status={error.status} detail={error.message} />;
    }

    // Also before the first request has started: a blank panel for that frame read as a glitch.
    if (loading || !document) return <>{header}<LoadingPage variant="document" /></>;

    // Which types render in-browser lives in one place now, shared with the document rows
    // and kept in step with the backend list that decides what ?inline=1 actually serves.
    const previewKind = previewKindFor(document.filename ?? document.contentUrl, document.mimetype);
    // Office files are shown through the PDF copy the backend makes of them, once it is ready.
    const isOfficeFile = !previewKind && convertsToPdf(document.filename ?? document.contentUrl);
    const hasPdfCopy = isOfficeFile && document.previewStatus === 'ready';
    const isPdf = previewKind === 'pdf';
    const isImage = previewKind === 'image';
    const canOpenInline = Boolean(document.contentUrl && (previewKind || hasPdfCopy));
    const locale = currentLocale === 'nl' ? 'nl-BE' : 'en-GB';

    const handleOpenInBrowser = async () => {
        const result = await openDocumentInline(document.id, !previewKind && hasPdfCopy);
        if (result && 'error' in result) {
            const errorMessage = result.error.detail ?? result.error.message ?? 'Download failed';
            showToast(t('download.download-error', { error: errorMessage }), 'error');
        }
    };

    const comments = (
        <DocumentCommentSection
            key={document.id}
            documentId={document.id}
            file={document.contentUrl && (isPdf || hasPdfCopy) ? document.contentUrl : undefined}
            pdfCopy={hasPdfCopy}
            displayInline={showAside}
        />
    );

    const folder = document.course && document.category ? (
        <DocumentFolderList
            course={document.course}
            category={document.category}
            currentDocument={document}
            documents={siblings}
            loading={siblingsLoading}
        />
    ) : null;

    const asideLabel = t(asidePanel.open ? 'document.aside.hide' : 'document.aside.show');

    // Beside the title rather than in the header bar, so the breadcrumb there has the bar's
    // whole width for the trail to this document.
    const actions = (
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <DocumentSiblingNav document={document} />
            {!showAside && comments}
            <FavoriteButton itemId={Number(id)} itemType="document" size={18} className="vtk-icon-button" />
            {canOpenInline && (
                <button
                    type="button"
                    onClick={handleOpenInBrowser}
                    className="vtk-icon-button max-sm:hidden"
                    title={t('document.open-in-browser')}
                    aria-label={t('document.open-in-browser')}
                >
                    <ExternalLink className="size-[18px]" />
                </button>
            )}
            {hasPdfCopy && <DownloadPdfCopyButton document={document} disabled={!user} />}
            <DownloadSingleDocumentButton
                document={document}
                fileSize={document.fileSize ? formatFileSize(document.fileSize) : undefined}
                disabled={!user}
            />
        </div>
    );

    return (
        <>
            {header}

            <div ref={previewLayoutRef} className="page-in relative flex flex-1">
                {/* The fold sits on the aside's own edge, halfway down the screen, rather than in
                    the header where nothing tied it to the column it hides. A zero-width rail as
                    tall as the page carries it, so the tab stays in view while the page scrolls. */}
                {roomForAside && (
                    <div
                        className="pointer-events-none absolute inset-y-0 z-10 w-0 transition-[right] duration-[220ms] ease-[var(--ease-out)] motion-reduce:transition-none"
                        style={{ right: showAside ? asidePanel.width : 0 }}
                    >
                        <button
                            type="button"
                            onClick={() => asidePanel.setOpen(!asidePanel.open)}
                            className={cn(
                                'pointer-events-auto sticky top-[45vh] grid h-10 w-6 place-items-center rounded-full border border-border bg-surface text-icon shadow-xs transition-[translate,background-color,color] duration-[220ms] hover:bg-surface-hover hover:text-icon-strong focus:outline-hidden focus-visible:ring-2 focus-visible:ring-focus',
                                // Folded, it keeps clear of the panel's edge: right against it, a
                                // click meant for the tab landed on the page's scrollbar instead.
                                showAside ? '-translate-x-1/2' : '-translate-x-[calc(100%+12px)]',
                            )}
                            aria-expanded={asidePanel.open}
                            aria-controls="document-aside"
                            aria-label={asideLabel}
                            title={asideLabel}
                        >
                            {showAside
                                ? <ChevronRight className="size-4" aria-hidden="true" />
                                : <ChevronLeft className="size-4" aria-hidden="true" />}
                        </button>
                    </div>
                )}
                <div className={cn('min-w-0 flex-1 px-4 pt-7 pb-16 md:px-8', roomForAside && !showAside && 'md:pr-12')}>
                    {/* The actions sit right of the title; on a phone, under the facts. */}
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                        <div className="min-w-0 flex-1">
                            <h1 className="vtk-page-title [overflow-wrap:anywhere]">{document.name}</h1>
                            {/* Running text, so a long course name wraps like a sentence; the
                                no-break space keeps each "·" on the line of the item before it. */}
                            <p className="m-0 mt-1 text-body text-fg-muted">
                                {document.course && courseTitle(document.course)}
                                {document.category?.name && (
                                    <>{document.course && '\u00a0· '}{document.category.name}</>
                                )}
                                {document.year && (
                                    <>{'\u00a0· '}<span className="tabular">{document.year}</span></>
                                )}
                            </p>

                            {/* What used to fill a details panel beside the preview, in one line under the
                                title, so the column beside it is left for the folder and the comments. */}
                            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-small">
                                <VoteButton type="document" objectId={Number(id)} disabled={!user} size="small" />
                                {/* A document still under review has nothing to flag yet. */}
                                {!document.underReview && (
                                    <OutdatedFlag key={document.id} documentId={document.id} disabled={!user} />
                                )}
                                <Fact icon={<UserRound aria-hidden="true" />} label={t('document.uploaded-by')}>
                                    {document.anonymous ? t('document.anonymous') : (document.creator?.fullName || '')}
                                </Fact>
                                {/* Only the Seafile import fills `author` in, so this shows up on migrated
                                    archive files, where the uploader is the archive account rather than the
                                    person who actually wrote the notes. */}
                                {document.author && !document.anonymous && (
                                    <Fact icon={<PenLine aria-hidden="true" />} label={t('document.author')}>
                                        {document.author}
                                    </Fact>
                                )}
                                {document.createdAt && (
                                    <Fact icon={<CalendarDays aria-hidden="true" />} label={t('document.date')}>
                                        <span className="tabular">
                                            {document.createdAt.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' })}
                                        </span>
                                    </Fact>
                                )}
                                {document.fileSize && (
                                    <Fact icon={<HardDrive aria-hidden="true" />}>
                                        <span className="tabular" title={t('document.size')}>{formatFileSize(document.fileSize)}</span>
                                    </Fact>
                                )}
                                {/* Download button and zips only: opening the preview here does not count. */}
                                {document.downloadCount !== undefined && (
                                    <Fact icon={<Download aria-hidden="true" />}>
                                        <span className="tabular">
                                            {t('document.downloads', {
                                                count: document.downloadCount,
                                                formatted: document.downloadCount.toLocaleString(locale),
                                            })}
                                        </span>
                                    </Fact>
                                )}
                            </div>
                        </div>
                        {actions}
                    </div>

                    {document.underReview && (
                        <div className="mt-5">
                            <UnderReviewBox
                                action={document.canDelete ? (
                                    <DeleteDocumentButton
                                        documentId={document.id}
                                        documentName={document.name}
                                        // The document is gone, so there is nothing left to show here.
                                        // Its category folder is the nearest page that still exists.
                                        onDeleted={() => router.push(
                                            document.course && document.category
                                                ? `/course/${document.course.id}/documents/category/${document.category.id}`
                                                : '/account'
                                        )}
                                    />
                                ) : undefined}
                            />
                        </div>
                    )}

                    {/* The PDF viewer brings its own zoom bar and scroll area — it has to measure
                        and scroll the column itself — so it sits outside the padded box the other
                        preview kinds share. */}
                    <div className="mt-6 overflow-hidden rounded-card border border-border bg-surface-muted">
                        {document.contentUrl && (isPdf || hasPdfCopy) ? (
                            <PDFViewer documentId={document.id} pdfCopy={hasPdfCopy} />
                        ) : (
                            <div className="flex justify-center overflow-x-auto p-4">
                                {document.contentUrl && isImage ? (
                                    <DocumentImagePreview documentId={document.id} alt={document.name} />
                                ) : (
                                    <div className="vtk-empty flex h-80 w-full items-center justify-center text-center">
                                        {t(
                                            isOfficeFile && document.previewStatus === 'pending'
                                                ? 'document.preview-pending'
                                                : isOfficeFile && document.previewStatus === 'failed'
                                                    ? 'document.preview-failed'
                                                    : 'document.no-preview',
                                            { filename: document.filename },
                                        )}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                </div>

                <SlideColumn open={showAside} width={asidePanel.width} from="end">
                    <aside
                        id="document-aside"
                        style={{ width: asidePanel.width }}
                        className="shrink-0 border-l border-border"
                    >
                        {/* Pinned under the header while the preview scrolls past, scrolling on
                            its own when the folder and comments are longer than the screen. */}
                        <div className="sticky top-[var(--header-height)] grid max-h-[calc(100dvh-var(--header-height))] gap-8 overflow-y-auto overscroll-contain px-6 py-6 md:max-h-[calc(100dvh-var(--header-height)-2*var(--panel-inset)-2px)]">
                            {folder}
                            {comments}
                        </div>
                    </aside>
                </SlideColumn>
            </div>
        </>
    )
}
