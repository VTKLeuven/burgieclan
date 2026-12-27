import Badge from '@/components/ui/Badge';
import AiBadge from '@/components/document/AiBadge';
import { OutdatedMarker } from '@/components/document/OutdatedFlag';
import { Checkbox } from '@/components/ui/Checkbox';
import DownloadButton from '@/components/ui/DownloadButton';
import FavoriteButton from '@/components/ui/FavoriteButton';
import KindTile from '@/components/ui/KindTile';
import ApiPrefetchLink from '@/components/ui/ApiPrefetchLink';
import VoteButton from '@/components/ui/buttons/VoteButton';
import { useToast } from '@/components/ui/Toast';
import { openDocumentInline } from '@/hooks/useDocumentFileUrl';
import type { Document, Tag } from '@/types/entities';
import { fileLook } from '@/utils/documentKinds';
import { formatFileSize } from '@/utils/fileSize';
import { convertsToPdf, previewKindFor } from '@/utils/previewableFile';
import { ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface DocumentListItemProps {
    document: Document;
    isSelected: boolean;
    onToggleSelect: (document: Document) => void;
    /**
     * The course the file sits on, for a list of files from several courses: the Dutch and English
     * version of an exam look alike until opened.
     */
    courseName?: string;
    courseParts?: string[];
    /** The year is on the line of facts, unless a heading above the row already gives it. */
    showYear?: boolean;
    /** The labels worth telling this row apart by, in the order every row of the list keeps. */
    tags?: Tag[];
}

const DocumentListItem: React.FC<DocumentListItemProps> = ({
    document,
    isSelected,
    onToggleSelect,
    courseName,
    courseParts,
    showYear = true,
    tags,
}) => {
    const { t, i18n } = useTranslation();
    const { showToast } = useToast();

    const uploader = document.anonymous
        ? t('course-page.documents.anonymous')
        : (document.creator?.fullName || document.creator?.username);

    // `author` is only ever filled in by the Seafile import, but the API does accept it on
    // create, so anonymity wins the tie rather than trusting that it stays that way.
    const showAuthor = Boolean(document.author) && !document.anonymous;

    // Collection responses carry no mimetype - resolving one means touching the file - but the
    // content URL ends in the stored filename, which is what decides previewability anyway.
    // Office files open their PDF copy once the backend has made it.
    const hasDirectPreview = Boolean(document.contentUrl && previewKindFor(document.contentUrl));
    const hasPdfCopy = Boolean(
        !hasDirectPreview
        && document.contentUrl
        && document.previewStatus === 'ready'
        && convertsToPdf(document.contentUrl)
    );
    const canOpenInline = hasDirectPreview || hasPdfCopy;

    const handleOpenInBrowser = async () => {
        const result = await openDocumentInline(document.id, hasPdfCopy);
        if (result && 'error' in result) {
            const errorMessage = result.error.detail ?? result.error.message ?? 'Download failed';
            showToast(t('download.download-error', { error: errorMessage }), 'error');
        }
    };
    const file = fileLook(document.filename ?? document.contentUrl);
    const added = document.createdAt
        ? new Date(document.createdAt).toLocaleDateString(i18n.language === 'nl' ? 'nl-BE' : 'en-GB', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
        })
        : null;
    const tagNames = (tags ?? document.tags ?? [])
        .filter((tag) => !tag.hidden && tag.name && !(document.aiGenerated && /^ai\b/i.test(tag.name)))
        .map((tag) => tag.name);
    // Migrated archive files without an original author belong to the archive service account;
    // omitting that bot name keeps rows calm instead of repeating it on every line.
    const isArchiveBotOnly = !document.author?.trim() && Boolean(document.seafileFileId);
    const uploaderLine = showAuthor ? document.author : (isArchiveBotOnly ? undefined : uploader);
    const documentParts = document.parts ?? [];
    const coversAllParts = Boolean(
        documentParts.length > 0
        && courseParts
        && courseParts.length > 0
        && courseParts.every((part) => documentParts.includes(part)),
    );

    const facts = [
        courseName,
        file.label,
        document.fileSize ? formatFileSize(document.fileSize) : null,
        showYear ? document.year : null,
        added && t('document.added-on', { date: added }),
        uploaderLine,
        ...tagNames,
    ].filter(Boolean).join('\u00a0· ');

    return (
        // Two lines, so the name gets the whole width: the name, and under it what the file is. The
        // star, "open" and a vote nobody gave yet only appear on hover, and on a phone only on the
        // document's own page; the box to select it and the download are always there.
        <div
            className={`group/row grid min-h-14 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-2 transition-colors ${isSelected ? 'bg-surface-selected' : 'hover:bg-surface-hover'}`}
        >
            <span className="flex shrink-0 items-center gap-3">
                <Checkbox
                    label=""
                    checked={isSelected}
                    onChange={() => onToggleSelect(document)}
                    aria-label={t('course-page.documents.select-named', { name: document.name })}
                    className="my-0"
                />
                <KindTile look={file} />
            </span>

            <div className="min-w-0">
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                    <ApiPrefetchLink
                        href={`/document/${document.id}`}
                        apiEndpoints={[
                            `/api/documents/${document.id}?lang=${i18n.language}`,
                            `/api/document_comments?document=/api/documents/${document.id}`,
                        ]}
                        className="line-clamp-2 min-w-0 text-body font-medium break-words text-fg hover:underline"
                        title={document.name}
                    >
                        {document.name}
                    </ApiPrefetchLink>
                    {document.aiGenerated && <AiBadge />}
                    {documentParts.length > 0 && (
                        coversAllParts ? (
                            <span className="vtk-badge vtk-badge-muted shrink-0">
                                {t('course-page.documents.full-course')}
                            </span>
                        ) : (
                            documentParts.map((part) => (
                                <span key={part} className="vtk-badge vtk-badge-muted shrink-0">
                                    {part}
                                </span>
                            ))
                        )
                    )}
                    {document.underReview && (
                        <Badge text={t('document.under_review')} color="yellow" />
                    )}
                    {document.outdated && <OutdatedMarker />}
                </div>
                {/* Migrated archive files carry the original author; the uploader, then the archive
                    account, is only in the tooltip. */}
                <p
                    className="m-0 text-caption text-fg-muted tabular"
                    title={showAuthor ? `${facts}\n${t('document.uploaded-by')}: ${uploader}` : facts}
                >
                    {facts}
                </p>
            </div>

            <div className="flex shrink-0 items-center gap-0.5">
                <span className="reveal-on-hover hidden items-center gap-0.5 @2xl:flex">
                    <FavoriteButton itemId={document.id} itemType="document" size={16} className="vtk-icon-button" />
                    {/* Checking whether a scan is the right one should not mean putting a file on
                        disk first, so the browser's own viewer sits next to the download. */}
                    {canOpenInline && (
                        <button
                            type="button"
                            onClick={handleOpenInBrowser}
                            className="vtk-icon-button"
                            title={t('document.open-in-browser')}
                            aria-label={t('document.open-in-browser')}
                        >
                            <ExternalLink size={16} />
                        </button>
                    )}
                </span>
                <VoteButton type="document" objectId={document.id} size="small" quiet className="max-@2xl:hidden" />
                <DownloadButton documents={[document]} size={16} />
            </div>
        </div>
    );
};

export default DocumentListItem;
