'use client';

import { usePageFileDrop } from '@/hooks/usePageFileDrop';
import type { Course, DocumentCategory } from '@/types/entities';
import { FILE_SIZE_MB } from '@/utils/constants/upload';
import { FileUp, Plus } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import UploadDialog from '../upload/UploadDialog';

interface CreateDocumentButtonProps {
    initialData?: {
        course?: Course;
        category?: DocumentCategory;
    };
    size?: number;
    className?: string;
    showText?: boolean;
    /** Also take a file dropped anywhere on the page: for the one button in the page's header. */
    pageDrop?: boolean;
}

/** Adds a document: the button opens the upload form, and so does dropping a file on the page. */
export default function CreateDocumentButton({
    initialData,
    size = 20,
    className = '',
    showText = true,
    pageDrop = true,
}: CreateDocumentButtonProps) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const [file, setFile] = useState<File | null>(null);
    const dragging = usePageFileDrop((dropped) => {
        setFile(dropped);
        setOpen(true);
    }, pageDrop && !open);

    const label = t('upload.button.create_document');
    const paddingClass = showText ? 'max-sm:w-9 max-sm:px-0' : 'w-9 px-0';

    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                className={`vtk-button vtk-button-primary ${paddingClass} ${className}`}
                aria-label={label}
                title={showText ? undefined : label}
            >
                <Plus size={size} className="shrink-0" />
                {/* On a phone the page header only has room for the icon. */}
                {showText && <span className="max-sm:sr-only">{label}</span>}
            </button>
            {dragging && createPortal(
                <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-surface/80 p-6 backdrop-blur-[2px]">
                    <div className="flex flex-col items-center gap-2 rounded-card border-2 border-dashed border-focus bg-surface px-10 py-8 text-center shadow-popover">
                        <FileUp className="size-8 text-link" aria-hidden="true" />
                        <p className="m-0 text-title font-semibold text-fg">{t('upload.drop_anywhere')}</p>
                        <p className="m-0 text-small text-fg-muted">{t('upload.supported_formats', { size: FILE_SIZE_MB })}</p>
                    </div>
                </div>,
                document.body,
            )}
            <UploadDialog
                isOpen={open}
                onClose={() => {
                    setOpen(false);
                    setFile(null);
                }}
                initialFile={file}
                initialData={initialData}
            />
        </>
    );
}
