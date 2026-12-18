import dynamic from "next/dynamic";

const PDFPages = dynamic(() => import("@/components/document/pdf/PDFPages"), { ssr: false });
import Editor from "@/components/editor/Editor";
import { Checkbox } from "@/components/ui/Checkbox";
import { Dialog, DialogActions, DialogTitle } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { useApi } from "@/hooks/useApi";
import type { DocumentComment } from "@/types/entities";
import { convertToDocumentComment } from "@/utils/convertToEntity";
import { previewKindFor } from "@/utils/previewableFile";
import { Editor as TiptapEditor } from '@tiptap/react';
import { Send } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

//TODO: Rethink if this modal is really necessary or if we can just use the editor directly

interface AddDocumentCommentModalProps {
    documentId: number;
    file?: string;
    pdfCopy?: boolean;
    isModalOpen: boolean;
    setIsModalOpen: (isOpen: boolean) => void;
    onCommentAdded?: (newComment: DocumentComment) => void;
}

export default function AddDocumentCommentModal({
    documentId,
    file,
    pdfCopy = false,
    isModalOpen,
    setIsModalOpen,
    onCommentAdded,
}: AddDocumentCommentModalProps) {
    const [containerWidth, setContainerWidth] = useState<number>(0);
    const [previewContainer, setPreviewContainer] = useState<HTMLDivElement | null>(null);
    const [editorInstance, setEditorInstance] = useState<TiptapEditor | null>(null);
    const [isAnonymous, setIsAnonymous] = useState<boolean>(false); // TODO get default from user, BUR-222
    const { t } = useTranslation();
    const { request, loading } = useApi();
    const { showToast } = useToast();

    // Only mount PDFPages for actual PDFs or office documents with a ready PDF copy.
    const canPreviewPdf = Boolean(file && (pdfCopy || previewKindFor(file) === 'pdf'));

    async function onSubmit(htmlContent: string, anonymous: boolean) {
        const res = await request('POST', '/api/document_comments', {
            content: htmlContent,
            anonymous: anonymous,
            document: `/api/documents/${documentId}`,
        });

        if (!res) {
            showToast(t('document.comments.error'), 'error');
            return;
        }

        showToast(t('document.comments.success'), 'success');
        setIsModalOpen(false);

        // Convert the response to a DocumentComment and notify parent
        if (onCommentAdded) {
            const newComment = convertToDocumentComment(res);
            onCommentAdded(newComment);
        }
    }

    // Measure the preview column whenever the modal's portal element mounts or resizes.
    useEffect(() => {
        if (!previewContainer) return;

        const updateWidth = () => {
            setContainerWidth(Math.floor(previewContainer.clientWidth));
        };

        updateWidth();
        if (typeof ResizeObserver === 'undefined') {
            window.addEventListener('resize', updateWidth);
            return () => window.removeEventListener('resize', updateWidth);
        }

        const observer = new ResizeObserver(updateWidth);
        observer.observe(previewContainer);
        return () => observer.disconnect();
    }, [previewContainer]);

    const handleEditorReady = (editor: TiptapEditor) => {
        setEditorInstance(editor);
    };

    return (
        <Dialog
            size="6xl"
            className="flex flex-col max-h-[80vh] w-full max-w-4xl"
            isOpen={isModalOpen}
            onClose={() => setIsModalOpen(false)}
        >
            <DialogTitle>
                {t('document.comments.add', { defaultValue: 'Reactie toevoegen' })}
            </DialogTitle>
            {isModalOpen && canPreviewPdf && (
                <div className="flex-1 overflow-auto p-4 mt-5">
                    <div ref={setPreviewContainer} className="w-full">
                        <PDFPages
                            documentId={documentId}
                            pdfCopy={pdfCopy}
                            width={containerWidth}
                        />
                    </div>
                </div>
            )}
            <div className="border-t border-vtk-line mt-2">
                <Editor
                    onEditorReady={handleEditorReady}
                />
            </div>

            <div className="col-span-full mt-4 gap-3 pb-2 px-10">
                <Checkbox
                    label={t('document.comments.anonymous')}
                    checked={isAnonymous}
                    disabled={loading}
                    onChange={(e) => setIsAnonymous(e.target.checked)}
                    className="justify-end"
                />
            </div>

            <DialogActions className="mt-0!">
                <button
                    onClick={() => {
                        if (editorInstance && onSubmit) {
                            const htmlContent = editorInstance.getHTML();
                            onSubmit(htmlContent, isAnonymous);
                        }
                    }}
                    disabled={loading}
                    className="primary-button inline-flex items-center"
                >
                    {loading ? (
                        <>
                            <span className="spinner mr-2" />
                            {t('document.comments.submitting')}
                        </>
                    ) : (
                        <>
                            <Send className="mr-2 w-5 h-5" />
                            {t('document.comments.submit')}
                        </>
                    )}
                </button>
            </DialogActions>
        </Dialog>
    );
}