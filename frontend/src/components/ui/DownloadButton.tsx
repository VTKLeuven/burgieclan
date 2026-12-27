import React from 'react';
import { Download, LoaderCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import useDownloadContent from '@/hooks/useDownloadContent';
import type { Program, Module, Course, Document, DocumentCategory } from '@/types/entities';
import { courseTitle } from '@/utils/courseName';
import { courseSize, documentsSize, moduleSize, programSize } from '@/utils/downloadSize';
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

/** One decimal at most, and none where it says little: "840 KB", "7.2 MB", "105 MB", "1.4 GB". */
const sizeDecimals = (bytes: number) => (bytes < 1_000_000 || (bytes >= 100_000_000 && bytes < 1_000_000_000) ? 0 : 1);

const ids = (entities: { id: number }[]) => entities.map((entity) => entity.id);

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
    const hasContent = containers.length > 0 || documents.length > 0;
    if (!hasContent) return null;

    const name = containers.length === 1 && documents.length === 0
        ? (courses.length === 1 ? courseTitle(courses[0]) : containers[0].name) || t('download.zip.documents')
        : t('download.zip.documents');
    const label = category?.name ? `${name} – ${category.name}` : name;

    const action = category?.name ? t('download.folder', { name: category.name }) : t('download.download');
    // How much it is stands beside the icon wherever what is downloaded came with its size.
    const bytes = [
        ...programs.map(programSize),
        ...modules.map(moduleSize),
        ...courses.map((course) => courseSize(course, category?.id)),
        documentsSize(documents),
    ].reduce((total, value) => total + value, 0);
    const fileSize = bytes > 0 ? formatFileSize(bytes, sizeDecimals(bytes)) : null;
    const title = fileSize ? t('download.size', { action, size: fileSize }) : action;
    const withSize = fileSize !== null && !showText;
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
            title={showText ? undefined : (loading ? busyLabel : title)}
            aria-label={showText ? undefined : (loading ? busyLabel : title)}
            className={`${showText ? 'vtk-button' : 'vtk-icon-button'} ${withSize ? 'inline-flex! w-auto! items-center gap-1.5 px-1.5!' : ''} ${className}`}
        >
            {loading ? (
                <LoaderCircle size={size} className="animate-spin" />
            ) : (
                <Download size={size} />
            )}
            {showText && (
                <span>{loading ? busyLabel : t('download.download')}</span>
            )}
            {fileSize && (!showText || !loading) && (
                <span className="text-small font-medium whitespace-nowrap text-fg-muted tabular">{fileSize}</span>
            )}
        </button>
    );
};

export default DownloadButton;
