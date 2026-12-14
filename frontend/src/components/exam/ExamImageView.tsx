'use client'

import { useExamEditor } from '@/components/exam/ExamContext';
import { useExamImageLink } from '@/components/exam/examImageLinks';
import { Dialog, DialogActions, DialogBody, DialogTitle } from '@/components/ui/Dialog';
import { useToast } from '@/components/ui/Toast';
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import clsx from 'clsx';
import { ExternalLink, Maximize2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * How an uploaded image looks: the image itself once its link is in, otherwise a box of the same
 * shape saying it is loading, was removed by a moderator, or cannot be shown.
 */
export default function ExamImageView({ node, editor, selected, deleteNode }: ReactNodeViewProps) {
    const { t } = useTranslation();
    const { showToast } = useToast();
    const { examId, editable } = useExamEditor();
    const [zoomed, setZoomed] = useState(false);
    const uuid = typeof node.attrs.uuid === 'string' ? node.attrs.uuid : null;
    const width = typeof node.attrs.width === 'number' ? node.attrs.width : undefined;
    const height = typeof node.attrs.height === 'number' ? node.attrs.height : undefined;
    const { link, retry } = useExamImageLink(examId, uuid);

    const handleDelete = () => {
        const wasReady = link.status === 'ready';
        deleteNode();
        window.requestAnimationFrame(() => {
            if (!editor.isDestroyed) {
                editor.commands.focus();
            }
        });
        if (wasReady) {
            showToast(t('exam.images.deleted'), 'success', {
                action: {
                    label: t('exam.editor.undo'),
                    onClick: () => {
                        if (!editor.isDestroyed) {
                            editor.chain().focus().undo().run();
                        }
                    },
                },
            });
        }
    };

    return (
        <NodeViewWrapper className={clsx('exam-image', selected && 'is-selected')} data-drag-handle="">
            {link.status === 'ready' ? (
                <>
                    <div className="group relative inline-block max-w-full">
                        {/* A private, short-lived link: never a candidate for the optimizer's cache. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            src={link.url}
                            width={width}
                            height={height}
                            alt=""
                            draggable={false}
                            onError={retry}
                            onClick={!editable ? () => setZoomed(true) : undefined}
                            className={clsx(!editable && 'cursor-zoom-in')}
                        />
                        <div
                            className="exam-image__actions print:hidden"
                            contentEditable={false}
                            onMouseDown={(event) => event.stopPropagation()}
                        >
                            <button
                                type="button"
                                onClick={() => setZoomed(true)}
                                aria-label={t('exam.images.zoom')}
                                title={t('exam.images.zoom')}
                            >
                                <Maximize2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                            {editable && (
                                <button
                                    type="button"
                                    onClick={handleDelete}
                                    aria-label={t('exam.images.delete')}
                                    title={t('exam.images.delete')}
                                >
                                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                                </button>
                            )}
                        </div>
                    </div>
                    <Dialog isOpen={zoomed} onClose={() => setZoomed(false)} size="4xl">
                        <DialogTitle className="sr-only">{t('exam.images.zoom')}</DialogTitle>
                        <DialogBody>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                                src={link.url}
                                width={width}
                                height={height}
                                alt=""
                                onError={retry}
                                className="mx-auto block max-h-[80vh] w-auto max-w-full rounded-lg object-contain"
                            />
                        </DialogBody>
                        <DialogActions>
                            <a
                                href={link.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="vtk-button vtk-button-sm vtk-button-ghost"
                            >
                                <ExternalLink className="size-4" aria-hidden="true" />
                                {t('exam.images.open-new-tab')}
                            </a>
                            <button type="button" className="vtk-button vtk-button-sm" onClick={() => setZoomed(false)}>
                                {t('dialog.close')}
                            </button>
                        </DialogActions>
                    </Dialog>
                </>
            ) : (
                <span
                    className={clsx('exam-image-placeholder gap-2', link.status === 'loading' && 'animate-pulse')}
                    // Keeps the image's place while it loads; a removed one needs no more than a line.
                    style={link.status === 'loading' && width && height ? { aspectRatio: `${width} / ${height}`, maxWidth: width } : undefined}
                >
                    {link.status !== 'loading' && t(`exam.images.${link.status}`)}
                    {editable && link.status !== 'loading' && (
                        <button
                            type="button"
                            onMouseDown={(event) => event.stopPropagation()}
                            onClick={handleDelete}
                            aria-label={t('exam.images.delete')}
                            title={t('exam.images.delete')}
                            className="m-0! rounded-sm p-1 text-fg-muted hover:bg-surface-hover hover:text-fg print:hidden"
                        >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                    )}
                </span>
            )}
        </NodeViewWrapper>
    );
}
