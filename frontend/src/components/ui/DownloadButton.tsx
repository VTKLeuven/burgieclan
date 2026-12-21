import React from 'react';
import { Download, LoaderCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import useDownloadContent from '@/hooks/useDownloadContent';
import type { Program, Module, Course, Document } from '@/types/entities';

interface DownloadButtonProps {
    programs?: Program[];
    modules?: Module[];
    courses?: Course[];
    documents?: Document[];
    size?: number;
    className?: string;
    showText?: boolean;
}

const DownloadButton: React.FC<DownloadButtonProps> = ({
    programs = [],
    modules = [],
    courses = [],
    documents = [],
    size = 16,
    className = '',
    showText = false
}) => {
    const { t } = useTranslation();
    const { downloadContent, loading, zipProgress } = useDownloadContent();

    // While the backend builds the zip: how far it is, which a whole program needs minutes for.
    const busyLabel = zipProgress === null
        ? t('download.downloading')
        : zipProgress.total > 0 && zipProgress.done > 0
            ? t('download.zip-progress', { percent: Math.min(99, Math.floor(zipProgress.done / zipProgress.total * 100)) })
            : t('download.zip-queued');

    const hasContent = programs.length > 0 || modules.length > 0 || courses.length > 0 || documents.length > 0;

    const handleDownload = (e: React.MouseEvent) => {
        e.stopPropagation(); // Prevent triggering parent click events (like expanding nodes)

        if (!hasContent || loading) return;

        downloadContent({
            programIds: programs.map(p => p.id),
            moduleIds: modules.map(m => m.id),
            courseIds: courses.map(c => c.id),
            documents
        });
    };

    if (!hasContent) return null;

    return (
        // Repeated row action, so the compact form is an icon button; the
        // labelled form stays a normal pill button.
        <button
            type="button"
            onClick={handleDownload}
            disabled={loading}
            title={showText ? undefined : (loading ? busyLabel : t('download.download'))}
            aria-label={showText ? undefined : (loading ? busyLabel : t('download.download'))}
            className={`${showText ? 'vtk-button' : 'vtk-icon-button'} ${className}`}
        >
            {loading ? (
                <LoaderCircle size={size} className="animate-spin" />
            ) : (
                <Download size={size} />
            )}
            {showText && (
                <span>{loading ? busyLabel : t('download.download')}</span>
            )}
        </button>
    );
};

export default DownloadButton;