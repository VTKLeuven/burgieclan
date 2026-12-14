'use client'

import { Dialog, DialogActions, DialogBody, DialogTitle } from '@/components/ui/Dialog';
import { Code, Text } from '@/components/ui/Text';
import { LatexMath } from '@/components/editor/math/latexMath';
import MathEditPopover from '@/components/editor/math/MathEditPopover';
import { EditorContent, useEditor, useEditorState, type Editor as TipTapEditor } from '@tiptap/react';
import { StarterKit } from "@tiptap/starter-kit";
import 'katex/dist/katex.min.css';
import {
    Bold,
    Code as CodeIcon,
    Heading1,
    Heading2,
    ImagePlus,
    Info,
    Italic,
    List,
    ListOrdered,
    Plus,
    Redo2,
    Sigma,
    SquareCode,
    Strikethrough,
    Undo2
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from 'react-i18next';

interface InfoDialogProps {
    isOpen: boolean;
    setIsOpen: (isOpen: boolean) => void;
    showImageHint?: boolean;
}

/**
 * Dialog explaining how mathematical functions can be inserted
 */
const InfoDialog = ({ isOpen, setIsOpen, showImageHint }: InfoDialogProps) => {
    const { t } = useTranslation();

    return (
        <Dialog
            isOpen={isOpen}
            onClose={() => setIsOpen(false)}
        >
            <DialogTitle>
                {t('editor.info_dialog.title')}
            </DialogTitle>
            <DialogBody>
                <Text>
                    {t('editor.info_dialog.description')}
                    <br />
                    {t('editor.info_dialog.inline')} <Code>$...$</Code> {t('editor.info_dialog.inline_end')}
                    {t('editor.info_dialog.block')} <Code>$$...$$</Code> {t('editor.info_dialog.block_end')}
                    <br /><br />
                    {t('editor.info_dialog.edit')}
                    <br /><br />
                    {t('editor.info_dialog.katex_overview')}
                    <a href="https://katex.org/docs/supported" target="_blank" rel="noopener noreferrer">{t('editor.info_dialog.katex_doc')}</a>,
                    {t('editor.info_dialog.katex_end')}
                    {showImageHint && (
                        <>
                            <br /><br />
                            {t('exam.images.hint')}
                            <br /><br />
                            {t('editor.info_dialog.shortcuts_exam')}
                        </>
                    )}
                </Text>
            </DialogBody>
            <DialogActions>
                <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    className="primary-button">
                    {t('dialog.close')}
                </button>
            </DialogActions>
        </Dialog>
    )
}

/**
 * Formatting buttons for a TipTap editor. Exported so the live editor (components/collab) shares
 * it; undo and redo work there too, because the Collaboration extension provides both commands.
 */
export const Toolbar = ({
    editor,
    onAddImage,
    onAddQuestion,
    disabled = false,
}: {
    editor: TipTapEditor | null;
    onAddImage?: () => void;
    onAddQuestion?: () => void;
    disabled?: boolean;
}) => {
    const { t } = useTranslation();
    const [isInfoOpen, setIsInfoOpen] = useState(false);

    useEditorState({
        editor,
        selector: ({ transactionNumber }) => transactionNumber,
    });

    if (!editor) {
        return null
    }

    const iconButtonClass = (active: boolean) =>
        `mx-0! shrink-0 cursor-pointer p-1.5! ${active ? 'isActive' : 'hover:bg-neutral-150'} disabled:pointer-events-none disabled:opacity-40`;
    const actionButtonClass =
        'mx-0! shrink-0 cursor-pointer p-1.5! clickable disabled:pointer-events-none disabled:opacity-40';

    return (
        <>
        <div
            role="toolbar"
            aria-label={t('editor.toolbar.label')}
            className="tiptap sticky top-[var(--page-header-height,var(--header-height))] z-[5] flex items-center justify-between gap-1.5 rounded-t-card border-b border-border bg-surface-muted p-2 print:hidden"
        >
            <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:overflow-visible">
                <button
                    type="button"
                    onClick={() => editor?.chain().focus().toggleBold().run()}
                    disabled={
                        disabled || !editor.can()
                            .chain()
                            .focus()
                            .toggleBold()
                            .run()
                    }
                    aria-pressed={editor.isActive('bold')}
                    title={`${t('editor.toolbar.bold')} (Ctrl/⌘+B)`}
                    aria-label={t('editor.toolbar.bold')}
                    className={iconButtonClass(editor.isActive('bold'))}
                >
                    <Bold className="icon" aria-hidden="true" />
                </button>
                <button
                    type="button"
                    onClick={() => editor?.chain().focus().toggleItalic().run()}
                    disabled={
                        disabled || !editor.can()
                            .chain()
                            .focus()
                            .toggleItalic()
                            .run()
                    }
                    aria-pressed={editor.isActive('italic')}
                    title={`${t('editor.toolbar.italic')} (Ctrl/⌘+I)`}
                    aria-label={t('editor.toolbar.italic')}
                    className={iconButtonClass(editor.isActive('italic'))}
                >
                    <Italic className="icon" aria-hidden="true" />
                </button>
                <button
                    type="button"
                    onClick={() => editor?.chain().focus().toggleStrike().run()}
                    disabled={
                        disabled || !editor.can()
                            .chain()
                            .focus()
                            .toggleStrike()
                            .run()
                    }
                    aria-pressed={editor.isActive('strike')}
                    title={`${t('editor.toolbar.strike')} (Ctrl/⌘+Shift+S)`}
                    aria-label={t('editor.toolbar.strike')}
                    className={iconButtonClass(editor.isActive('strike'))}
                >
                    <Strikethrough className="icon" aria-hidden="true" />
                </button>
                <button
                    type="button"
                    onClick={() => editor?.chain().focus().toggleCode().run()}
                    disabled={
                        disabled || !editor.can()
                            .chain()
                            .focus()
                            .toggleCode()
                            .run()
                    }
                    aria-pressed={editor.isActive('code')}
                    title={`${t('editor.toolbar.code')} (Ctrl/⌘+E)`}
                    aria-label={t('editor.toolbar.code')}
                    className={iconButtonClass(editor.isActive('code'))}
                >
                    <CodeIcon className="icon" aria-hidden="true" />
                </button>

                <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-border" />

                <button
                    type="button"
                    onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}
                    disabled={disabled}
                    aria-pressed={editor.isActive('heading', { level: 1 })}
                    title={t('editor.toolbar.heading1')}
                    aria-label={t('editor.toolbar.heading1')}
                    className={iconButtonClass(editor.isActive('heading', { level: 1 }))}
                >
                    <Heading1 className="icon" aria-hidden="true" />
                </button>
                <button
                    type="button"
                    onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
                    disabled={disabled}
                    aria-pressed={editor.isActive('heading', { level: 2 })}
                    title={t('editor.toolbar.heading2')}
                    aria-label={t('editor.toolbar.heading2')}
                    className={iconButtonClass(editor.isActive('heading', { level: 2 }))}
                >
                    <Heading2 className="icon" aria-hidden="true" />
                </button>
                <button
                    type="button"
                    onClick={() => editor?.chain().focus().toggleBulletList().run()}
                    disabled={disabled}
                    aria-pressed={editor.isActive('bulletList')}
                    title={t('editor.toolbar.bullet_list')}
                    aria-label={t('editor.toolbar.bullet_list')}
                    className={iconButtonClass(editor.isActive('bulletList'))}
                >
                    <List className="icon" aria-hidden="true" />
                </button>
                <button
                    type="button"
                    onClick={() => editor?.chain().focus().toggleOrderedList().run()}
                    disabled={disabled}
                    aria-pressed={editor.isActive('orderedList')}
                    title={t('editor.toolbar.ordered_list')}
                    aria-label={t('editor.toolbar.ordered_list')}
                    className={iconButtonClass(editor.isActive('orderedList'))}
                >
                    <ListOrdered className="icon" aria-hidden="true" />
                </button>
                <button
                    type="button"
                    onClick={() => editor?.chain().focus().toggleCodeBlock().run()}
                    disabled={
                        disabled || !editor.can()
                            .chain()
                            .focus()
                            .toggleCodeBlock()
                            .run()
                    }
                    aria-pressed={editor.isActive('codeBlock')}
                    title={t('editor.toolbar.code_block')}
                    aria-label={t('editor.toolbar.code_block')}
                    className={iconButtonClass(editor.isActive('codeBlock'))}
                >
                    <SquareCode className="icon" aria-hidden="true" />
                </button>

                <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-border" />

                <button
                    type="button"
                    onClick={() => editor?.chain().focus().undo().run()}
                    disabled={
                        !editor.can()
                            .chain()
                            .focus()
                            .undo()
                            .run()
                    }
                    title={`${t('editor.toolbar.undo')} (Ctrl/⌘+Z)`}
                    aria-label={t('editor.toolbar.undo')}
                    className={actionButtonClass}
                >
                    <Undo2 className="icon" aria-hidden="true" />
                </button>
                <button
                    type="button"
                    onClick={() => editor?.chain().focus().redo().run()}
                    disabled={
                        !editor.can()
                            .chain()
                            .focus()
                            .redo()
                            .run()
                    }
                    title={`${t('editor.toolbar.redo')} (Ctrl/⌘+Shift+Z)`}
                    aria-label={t('editor.toolbar.redo')}
                    className={actionButtonClass}
                >
                    <Redo2 className="icon" aria-hidden="true" />
                </button>

                <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-border" />

                <button
                    type="button"
                    // Opens the formula editor (MathEditPopover) for a new formula at the cursor.
                    onClick={() => editor.commands.openMathEditor()}
                    disabled={disabled}
                    className={actionButtonClass}
                    title={t('editor.math.insert')}
                    aria-label={t('editor.math.insert')}
                >
                    <Sigma className="icon" aria-hidden="true" />
                </button>
                {onAddImage && (
                    <button
                        type="button"
                        onClick={onAddImage}
                        disabled={disabled}
                        className={actionButtonClass}
                        title={t('exam.images.add')}
                        aria-label={t('exam.images.add')}
                    >
                        <ImagePlus className="icon" aria-hidden="true" />
                    </button>
                )}
                {onAddQuestion && (
                    <button
                        type="button"
                        onClick={onAddQuestion}
                        title={`${t('editor.toolbar.add_question')} (Ctrl/⌘+Shift+Enter)`}
                        aria-label={t('editor.toolbar.add_question')}
                        className="vtk-button vtk-button-sm ml-1! mr-0! h-8! shrink-0 rounded-[9px]! px-2.5! py-0!"
                    >
                        <Plus className="size-4" aria-hidden="true" />
                        <span>{t('editor.toolbar.add_question')}</span>
                    </button>
                )}
            </div>
            <div className="shrink-0">
                <button
                    type="button"
                    className={actionButtonClass}
                    onClick={() => setIsInfoOpen(true)}
                    title={t('editor.info_button')}
                    aria-label={t('editor.info_button')}
                >
                    <Info className="icon" aria-hidden="true" />
                </button>
                <InfoDialog isOpen={isInfoOpen} setIsOpen={setIsInfoOpen} showImageHint={Boolean(onAddImage)} />
            </div>
        </div>
        <MathEditPopover editor={editor} />
        </>
    )
}

export interface EditorProps {
    className?: string;
    onEditorReady?: (editor: TipTapEditor) => void;
}

/**
 * TipTap Editor which can be used to insert rich text and mathematics:
 * - https://tiptap.dev/docs/editor/getting-started/overview
 * - https://tiptap.dev/docs/editor/extensions/functionality/mathematics
 */
const Editor = ({ className = '', onEditorReady }: EditorProps) => {    // Create the editor instance
    const editor = useEditor({
        extensions: [
            StarterKit.configure({
                bulletList: {},
                orderedList: {},
                code: {},
            }),
            // TextStyle.configure({types: [ListItem.name]}), // TODO check if this does anything
            LatexMath,
        ],
        autofocus: true,
        immediatelyRender: false, // Prevents hydration errors in Next.js
        editorProps: {
            attributes: {
                class: 'tiptap overflow-auto mx-auto h-32 p-3 focus:outline-hidden',
            },
            // Strip styling from pasted content
            handlePaste(view, event) {
                event.preventDefault();
                const text = event.clipboardData?.getData('text/plain');
                // Insert plain text as a new paragraph in the editor. Marked as a paste, so the
                // paste rules still run and turn $…$ in the pasted text into formulas (LatexMath).
                view.dispatch(view.state.tr.insertText(text ?? '').setMeta('uiEvent', 'paste'));
                return true;
            }
        },
    })

    // Notify parent when editor is ready
    useEffect(() => {
        if (editor && onEditorReady) {
            onEditorReady(editor);
        }
    }, [editor, onEditorReady]);

    return (
        <div className={`editor-container rounded-card border border-border bg-surface h-fit ${className}`}>
            <Toolbar editor={editor} />
            <EditorContent editor={editor} />
        </div>
    )
}

export default Editor;
