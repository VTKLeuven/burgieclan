import Badge from '@/components/ui/Badge';
import { OutdatedMarker } from '@/components/document/OutdatedFlag';
import SolutionLabel from '@/components/document/SolutionLabel';
import { Checkbox } from '@/components/ui/Checkbox';
import DownloadButton from '@/components/ui/DownloadButton';
import FavoriteButton from '@/components/ui/FavoriteButton';
import ApiPrefetchLink from '@/components/ui/ApiPrefetchLink';
import VoteButton from '@/components/ui/buttons/VoteButton';
import { useToast } from '@/components/ui/Toast';
import { openDocumentInline } from '@/hooks/useDocumentFileUrl';
import type { Document } from '@/types/entities';
import { formatAcademicYear, isSolution, isSolutionTag, titleWithoutSolution } from '@/utils/documentTitle';
import { convertsToPdf, fileExtensionFor, previewKindFor } from '@/utils/previewableFile';
import { ExternalLink, FileText } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface DocumentListItemProps {
    document: Document;
    isSelected: boolean;
    onToggleSelect: (document: Document) => void;
    /**
     * Code of the course the file actually sits on, for a list that mixes in identical courses:
     * the Dutch and English version of an exam look alike until opened.
     */
    courseBadge?: string;
    courseParts?: string[];
    /** Tags every document in the list has, which the row leaves out. */
    quietTagIds: number[];
    /** Something in the list is selected, so every row shows its box. */
    selecting: boolean;
    /** The list is not grouped by year, so the row says it. */
    showYear: boolean;
}

const DocumentListItem: React.FC<DocumentListItemProps> = ({
    document,
    isSelected,
    onToggleSelect,
    courseBadge,
    courseParts,
    quietTagIds,
    selecting,
    showYear,
}) => {
    const { t, i18n } = useTranslation();
    const { showToast } = useToast();

    const uploader = document.anonymous
        ? undefined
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
    const fileType = (
        fileExtensionFor(document.filename) ?? fileExtensionFor(document.contentUrl)
    )?.toUpperCase();

    const visibleTags = document.tags?.filter((tag) => !tag.hidden && tag.name && !quietTagIds.includes(tag.id)) ?? [];
    // In a folder of nothing but solutions the label says as little as any other tag they all have.
    const showSolution = isSolution(document)
        && !document.tags?.some((tag) => isSolutionTag(tag.name) && quietTagIds.includes(tag.id));
    const name = showSolution ? titleWithoutSolution(document.name ?? '') : document.name;
    const lowerName = name?.toLowerCase() ?? '';
    // Migrated archive files without an original author belong to the archive service account;
    // omitting that bot name keeps rows calm instead of repeating it on every line.
    const isArchiveBotOnly = !document.author?.trim() && Boolean(document.seafileFileId);
    const uploaderLine = showAuthor ? document.author : (isArchiveBotOnly ? undefined : uploader);
    // What the name already says is not said again beside it.
    const note = [
        showYear && document.year ? formatAcademicYear(document.year) : null,
        ...visibleTags
            .filter((tag) => !(showSolution && isSolutionTag(tag.name)) && !lowerName.includes(tag.name!.toLowerCase()))
            .map((tag) => tag.name),
        uploaderLine,
    ].filter(Boolean).join(' · ');
    const documentParts = document.parts ?? [];
    const coversAllParts = Boolean(
        documentParts.length > 0
        && courseParts
        && courseParts.length > 0
        && courseParts.every((part) => documentParts.includes(part)),
    );

    return (
        // One line: file type, name, and as quiet text on the right the tags and who it came from.
        // A row's own actions have no column of their own: on hover they take the place of that
        // text, as the select box takes the place of the file type. Touch screens never hover, so
        // there both stay in the flow. On a phone the text goes under the name and only the
        // download stays, as the document's own page has the other actions.
        <div
            className={`group/row flex min-h-11 items-center gap-3.5 px-4 py-1.5 transition-colors max-sm:gap-2.5 max-sm:py-2 ${showYear ? '' : 'sm:pl-3'} ${isSelected ? 'bg-surface-selected' : 'hover:bg-surface-hover'}`}
        >
            {/* The file type fades out under the box, and anything below opacity 1 is painted above
                what is positioned before it: it caught the click, so the box sits on top and the
                file type takes no clicks at all. */}
            <span className="relative flex min-w-10 shrink-0 items-center gap-2">
                <Checkbox
                    label=""
                    checked={isSelected}
                    onChange={() => onToggleSelect(document)}
                    aria-label={t('course-page.documents.select')}
                    className={`absolute left-0 z-[1] my-0 [@media(hover:none)]:static ${selecting ? '' : 'reveal-on-hover'}`}
                />
                <span className={`pointer-events-none text-caption font-semibold text-fg-muted ${selecting ? 'opacity-0 [@media(hover:none)]:opacity-100' : 'hide-on-hover'}`}>
                    {fileType ?? <FileText className="size-4" aria-hidden="true" />}
                </span>
            </span>

            <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-2 max-sm:flex-wrap max-sm:gap-y-1">
                    <ApiPrefetchLink
                        href={`/document/${document.id}`}
                        apiEndpoints={[
                            `/api/documents/${document.id}?lang=${i18n.language}`,
                            `/api/document_comments?document=/api/documents/${document.id}`,
                        ]}
                        className="min-w-0 text-body font-medium text-fg hover:underline max-sm:[overflow-wrap:anywhere] sm:truncate"
                        title={document.name}
                    >
                        {name}
                    </ApiPrefetchLink>
                    {showSolution && <SolutionLabel />}
                    {courseBadge && (
                        <span
                            className="vtk-badge vtk-badge-muted shrink-0 font-mono"
                            title={t('course-page.documents.from-course', { code: courseBadge })}
                        >
                            {courseBadge}
                        </span>
                    )}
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
                {note && <p className="m-0 text-caption text-fg-muted sm:hidden">{note}</p>}
            </div>

            <div className="relative flex shrink-0 items-center justify-end gap-3 sm:max-w-[42%] sm:min-w-[184px]">
                {/* Migrated archive files carry the original author; for those the uploader is the
                    archive account and says nothing useful, so it moves into the tooltip. */}
                {note && (
                    <span
                        className="hide-on-hover hidden min-w-0 truncate text-small text-fg-muted tabular sm:block"
                        title={showAuthor ? `${note} (${t('document.uploaded-by')}: ${uploader})` : note}
                    >
                        {note}
                    </span>
                )}
                <span className="reveal-on-hover flex w-max shrink-0 items-center gap-0.5 max-sm:opacity-100 sm:absolute sm:inset-y-0 sm:right-0 [@media(hover:none)]:static">
                    <VoteButton type="document" objectId={document.id} size="small" className="mr-1 shrink-0 max-sm:hidden" />
                    <FavoriteButton itemId={document.id} itemType="document" size={16} className="vtk-icon-button max-sm:hidden" />
                    {/* Checking whether a scan is the right one should not mean putting a file on
                        disk first, so the browser's own viewer sits next to the download. */}
                    {canOpenInline && (
                        <button
                            type="button"
                            onClick={handleOpenInBrowser}
                            className="vtk-icon-button max-sm:hidden"
                            title={t('document.open-in-browser')}
                            aria-label={t('document.open-in-browser')}
                        >
                            <ExternalLink size={16} />
                        </button>
                    )}
                    {/* Its size stays in the tooltip: a column of sizes is noise in a list like this. */}
                    <DownloadButton documents={[document]} size={16} className="[&>span]:hidden" />
                </span>
            </div>
        </div>
    );
};

export default DocumentListItem;
