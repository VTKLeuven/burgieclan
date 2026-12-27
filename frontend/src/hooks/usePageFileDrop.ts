import { useToast } from '@/components/ui/Toast';
import { FILE_SIZE_LIMIT, FILE_SIZE_MB, isAllowedFile } from '@/utils/constants/upload';
import { useEffect, useEffectEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';

const holdsFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;

/**
 * Lets a file be dropped anywhere on the page, and says whether one hangs above it now. What
 * handles a drop itself (a field in a dialog) stops the event there, so this never sees it.
 */
export function usePageFileDrop(onFile: (file: File) => void, enabled: boolean): boolean {
    const { t } = useTranslation();
    const { showToast } = useToast();
    const [dragging, setDragging] = useState(false);

    const accept = useEffectEvent((file: File) => {
        if (!isAllowedFile(file)) {
            showToast(t('upload.errors.unsupported_format'), 'error');
        } else if (file.size > FILE_SIZE_LIMIT) {
            showToast(t('upload.errors.file_too_large', { size: FILE_SIZE_MB }), 'error');
        } else {
            onFile(file);
        }
    });

    useEffect(() => {
        if (!enabled) return;
        // Enter and leave fire for every element the file passes over; only the balance counts.
        let depth = 0;
        const enter = (event: DragEvent) => {
            if (!holdsFiles(event)) return;
            depth += 1;
            setDragging(true);
        };
        const leave = (event: DragEvent) => {
            if (!holdsFiles(event)) return;
            depth = Math.max(0, depth - 1);
            if (depth === 0) setDragging(false);
        };
        const over = (event: DragEvent) => {
            if (holdsFiles(event)) event.preventDefault();
        };
        const drop = (event: DragEvent) => {
            depth = 0;
            setDragging(false);
            const file = event.dataTransfer?.files[0];
            if (event.defaultPrevented || !file) return;
            event.preventDefault();
            accept(file);
        };
        window.addEventListener('dragenter', enter);
        window.addEventListener('dragleave', leave);
        window.addEventListener('dragover', over);
        window.addEventListener('drop', drop);
        return () => {
            window.removeEventListener('dragenter', enter);
            window.removeEventListener('dragleave', leave);
            window.removeEventListener('dragover', over);
            window.removeEventListener('drop', drop);
            setDragging(false);
        };
    }, [enabled]);

    return dragging;
}
