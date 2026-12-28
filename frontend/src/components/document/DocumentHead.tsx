'use client';

import DocumentSiblingNav from '@/components/document/DocumentSiblingNav';
import { OutdatedBadge, useOutdatedFlag } from '@/components/document/OutdatedFlag';
import SolutionLabel from '@/components/document/SolutionLabel';
import DownloadPdfCopyButton from '@/components/ui/buttons/DownloadPdfCopyButton';
import DownloadSingleDocumentButton from '@/components/ui/buttons/DownloadSingleDocumentButton';
import VoteButton from '@/components/ui/buttons/VoteButton';
import FavoriteButton from '@/components/ui/FavoriteButton';
import { useUser } from '@/components/UserContext';
import type { Document } from '@/types/entities';
import { formatAcademicYear, isSolution, titleWithoutSolution } from '@/utils/documentTitle';
import { formatFileSize } from '@/utils/fileSize';
import { Popover, PopoverButton, PopoverPanel } from '@headlessui/react';
import { ExternalLink, Flag, Info } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

const DETAIL_ACTION = 'flex h-9 w-full items-center gap-2 rounded-[8px] px-2 text-left text-small font-medium text-fg transition-colors hover:bg-neutral-150 focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-icon';

function Detail({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex justify-between gap-4 py-1.5">
            <dt className="shrink-0 text-fg-muted">{label}</dt>
            <dd className="m-0 min-w-0 text-right font-medium text-fg [overflow-wrap:anywhere]">{children}</dd>
        </div>
    );
}

interface DocumentHeadProps {
    document: Document;
    /** The button that opens the comments, while they are not beside the document. */
    comments?: ReactNode;
    /** The PDF copy of an office file is there to download. */
    hasPdfCopy: boolean;
    /** Opens the file in a tab of its own; left out when a browser cannot show it. */
    onOpenInBrowser?: () => void;
}

/**
 * The top of a document's page: its name over the full width, then one line with the year and what
 * you can do. Who added it and when, its size, and what is rarely needed sit behind "Details", so
 * the document itself starts right below. The course and folder are in the breadcrumb above.
 */
export default function DocumentHead({ document, comments, hasPdfCopy, onOpenInBrowser }: DocumentHeadProps) {
    const { t, i18n } = useTranslation();
    const { user } = useUser();
    // A document still under review has nothing to flag yet.
    const outdated = useOutdatedFlag(document.id, !document.underReview);
    const locale = i18n.language === 'nl' ? 'nl-BE' : 'en-GB';
    const solution = isSolution(document);
    const uploader = document.anonymous ? t('document.anonymous') : document.creator?.fullName;

    return (
        <div>
            <h1 className="vtk-page-title [overflow-wrap:anywhere]">
                {solution ? titleWithoutSolution(document.name ?? '') : document.name}
            </h1>

            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-3">
                <div className="flex flex-wrap items-center gap-2.5">
                    {document.year && (
                        <span className="text-body text-fg-muted tabular">{formatAcademicYear(document.year)}</span>
                    )}
                    {solution && <SolutionLabel />}
                    <VoteButton type="document" objectId={document.id} disabled={!user} size="small" />
                    {/* Only once enough people flagged it; flagging it yourself is under Details. */}
                    <OutdatedBadge flag={outdated} disabled={!user} />
                </div>

                <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
                    <DocumentSiblingNav document={document} />
                    {comments}
                    <FavoriteButton itemId={document.id} itemType="document" size={18} className="vtk-icon-button" />
                    <Popover className="relative">
                        <PopoverButton className="vtk-button vtk-button-sm" aria-label={t('document.details')}>
                            <Info className="size-4" aria-hidden="true" />
                            <span className="hidden sm:inline">{t('document.details')}</span>
                        </PopoverButton>
                        <PopoverPanel
                            anchor={{ to: 'bottom end', gap: 6, padding: 12 }}
                            transition
                            className="z-50 w-80 max-w-[calc(100vw-1.5rem)] rounded-card border border-border bg-surface text-small shadow-popover transition duration-100 ease-out data-closed:-translate-y-1 data-closed:opacity-0"
                        >
                            {({ close }) => (
                                <>
                                    <dl className="m-0 px-4 py-2.5">
                                        {uploader && <Detail label={t('document.uploaded-by')}>{uploader}</Detail>}
                                        {/* Only the Seafile import fills `author` in, so this shows up on migrated
                                            archive files, where the uploader is the archive account rather than
                                            the person who actually wrote the notes. */}
                                        {document.author && !document.anonymous && (
                                            <Detail label={t('document.author')}>{document.author}</Detail>
                                        )}
                                        {document.createdAt && (
                                            <Detail label={t('document.date')}>
                                                {document.createdAt.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' })}
                                            </Detail>
                                        )}
                                        {document.fileSize && (
                                            <Detail label={t('document.size')}>{formatFileSize(document.fileSize)}</Detail>
                                        )}
                                        {/* Download button and zips only: opening the preview here does not count. */}
                                        {document.downloadCount !== undefined && (
                                            <Detail label={t('document.downloads')}>
                                                <span className="tabular">{document.downloadCount.toLocaleString(locale)}</span>
                                            </Detail>
                                        )}
                                    </dl>
                                    {(onOpenInBrowser || !document.underReview) && (
                                        <div className="border-t border-border p-2">
                                            {onOpenInBrowser && (
                                                <button
                                                    type="button"
                                                    className={DETAIL_ACTION}
                                                    onClick={() => { close(); onOpenInBrowser(); }}
                                                >
                                                    <ExternalLink aria-hidden="true" />
                                                    {t('document.open-in-browser')}
                                                </button>
                                            )}
                                            {!document.underReview && (
                                                <button
                                                    type="button"
                                                    className={DETAIL_ACTION}
                                                    disabled={!user || !outdated.summary}
                                                    onClick={() => { close(); outdated.open(); }}
                                                >
                                                    <Flag
                                                        className={outdated.summary?.currentUserFlag ? 'fill-current' : undefined}
                                                        aria-hidden="true"
                                                    />
                                                    {t(outdated.summary?.currentUserFlag ? 'document.outdated.flagged' : 'document.outdated.flag')}
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </>
                            )}
                        </PopoverPanel>
                    </Popover>
                    {hasPdfCopy && <DownloadPdfCopyButton document={document} disabled={!user} />}
                    <DownloadSingleDocumentButton document={document} disabled={!user} />
                </div>
            </div>

            {outdated.dialog}
        </div>
    );
}
