import React from 'react';
import { Download, LoaderCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import useDownloadContent from '@/hooks/useDownloadContent';
import type { Program, Module, Course, Document, DocumentCategory } from '@/types/entities';
import { useCourseIndex } from '@/hooks/useCourseIndex';
import { courseTitle } from '@/utils/courseName';
import { totalsOf } from '@/utils/courseIndex';
import { formatFileSize } from '@/utils/fileSize';
import { isZipRunning, startZipDownload, useZipDownload, zipKey, type ZipSelection } from '@/utils/zipDownloads';

interface DownloadButtonProps {
    programs?: Program[];
    modules?: Module[];
    courses?: Course[];
    documents?: Document[];
    /** Only this folder of the courses. */
    category?: DocumentCategory;
    size?: number;
    className?: string;
    showText?: boolean;
}

const ids = (entities: { id: number }[]) => entities.map((entity) => entity.id);

/** How large the download is, as far as known: the files together, before they are zipped. */
function useDownloadSize({ programs = [], modules = [], courses = [], documents = [], category }: DownloadButtonProps): number {
    const known = courses.length === 1 && programs.length + modules.length === 0 ? courses[0].documentSizes : undefined;
    const { index } = useCourseIndex(!known && programs.length + modules.length + courses.length > 0);
    const files = documents.reduce((sum, document) => sum + (document.fileSize ?? 0), 0);

    if (known) {
        return category ? known[category.id] ?? 0 : Object.values(known).reduce((sum, bytes) => sum + bytes, 0);
    }
    if (!index || category) return files;
    return files + totalsOf(
        [
            ...programs.flatMap(({ id }) => index.programById.get(id)?.modules ?? []),
            ...modules.flatMap(({ id }) => index.moduleById.get(id) ?? []),
        ],
        courses.flatMap(({ id }) => index.courseById.get(id) ?? []),
    ).size;
}

const DownloadButton: React.FC<DownloadButtonProps> = ({
    programs = [],
    modules = [],
    courses = [],
    documents = [],
    category,
    size = 16,
    className = '',
    showText = false
}) => {
    const { t } = useTranslation();
    const { downloadSingleDocument, loading: loadingDocument } = useDownloadContent();

    const selection: ZipSelection = {
        programIds: ids(programs),
        moduleIds: ids(modules),
        courseIds: ids(courses),
        documentIds: ids(documents),
        categoryIds: category ? [category.id] : [],
    };
    // The zip this button started, also when it was drawn anew since.
    const zip = useZipDownload(zipKey(selection));
    const loading = loadingDocument || isZipRunning(zip);

    const containers = [...programs, ...modules, ...courses];
    const bytes = useDownloadSize({ programs, modules, courses, documents, category });
    const sizeText = bytes > 0 ? formatFileSize(bytes, bytes < 10_000_000 ? 1 : 0) : null;
    const hasContent = containers.length > 0 || documents.length > 0;
    if (!hasContent) return null;

    const name = containers.length === 1 && documents.length === 0
        ? (courses.length === 1 ? courseTitle(courses[0]) : containers[0].name) || t('download.zip.documents')
        : t('download.zip.documents');
    const label = category?.name ? `${name} – ${category.name}` : name;

    const action = category?.name ? t('download.folder', { name: category.name }) : t('download.download');
    const title = sizeText ? `${action} (${sizeText})` : action;
    // While the backend builds the zip: how far it is, which a whole program needs minutes for.
    const busyLabel = zip === undefined || !isZipRunning(zip)
        ? t('download.downloading')
        : zip.total > 0 && zip.done > 0
            ? t('download.zip-progress', { percent: Math.min(99, Math.floor(zip.done / zip.total * 100)) })
            : t('download.zip-queued');

    const handleDownload = (e: React.MouseEvent) => {
        e.stopPropagation(); // Prevent triggering parent click events (like expanding nodes)
        if (loading) return;

        // A single document goes straight to its file; only several need a zip.
        if (containers.length === 0 && documents.length === 1) {
            void downloadSingleDocument(documents[0]);
            return;
        }
        startZipDownload(selection, label);
    };

    return (
        // Repeated row action, so the compact form is an icon button; the
        // labelled form stays a normal pill button.
        <button
            type="button"
            onClick={handleDownload}
            disabled={loading}
            title={showText && !category ? undefined : (loading ? busyLabel : title)}
            aria-label={showText ? undefined : (loading ? busyLabel : title)}
            className={`${showText ? 'vtk-button' : 'vtk-icon-button'} ${className}`}
        >
            {loading ? (
                <LoaderCircle size={size} className="animate-spin" />
            ) : (
                <Download size={size} />
            )}
            {showText && (
                <span>
                    {loading ? busyLabel : t('download.download')}
                    {!loading && sizeText && <span className="ml-1.5 font-normal opacity-75 tabular">{sizeText}</span>}
                </span>
            )}
        </button>
    );
};

export default DownloadButton;
