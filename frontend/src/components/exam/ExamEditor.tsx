'use client'

import CollabStatus from '@/components/collab/CollabStatus';
import { caretColor, EDITOR_FIELD, useCollabSession, type CollabSession } from '@/components/collab/useCollabSession';
import { Toolbar } from '@/components/editor/Editor';
import DeleteQuestionDialog, { type QuestionDeletion } from '@/components/exam/DeleteQuestionDialog';
import { ExamEditorContext } from '@/components/exam/ExamContext';
import {
    ExamImageUpload,
    insertExamImages,
    setExamImageUploadOptions,
    uploadExamImage,
    type ExamImageUploadOptions,
} from '@/components/exam/ExamImageUpload';
import {
    countQuestionsBySitting,
    countQuestionsWithSitting,
    hasExamQuestion,
    isNodeVisibleInSitting,
    reusableQuestionsForSitting,
    setExamQuestionLabel,
    setExamQuestionPlaceholders,
    setExamQuestionSittingFilter,
    type ReusableExamQuestion,
} from '@/components/exam/ExamQuestion';
import { renderCommentMath } from '@/components/exam/ExamQuestionThread';
import type { ExamPdfSource } from '@/components/exam/examPdf';
import ExamReadOnly from '@/components/exam/ExamReadOnly';
import { examExtensions } from '@/components/exam/extensions';
import RemoveSittingDialog, { type SittingRemoval } from '@/components/exam/RemoveSittingDialog';
import SittingsBar from '@/components/exam/SittingsBar';
import { useQuestionDiscussion, type QuestionDiscussion } from '@/components/exam/useQuestionDiscussion';
import { SITTINGS_FIELD, SITTINGS_ORIGIN, useSittings } from '@/components/exam/useSittings';
import { Dialog, DialogActions, DialogBody, DialogTitle } from '@/components/ui/Dialog';
import { useToast } from '@/components/ui/Toast';
import { useUser } from '@/components/UserContext';
import type { Exam } from '@/types/entities';
import { Collaboration } from '@tiptap/extension-collaboration';
import { CollaborationCaret } from '@tiptap/extension-collaboration-caret';
import { TextSelection } from '@tiptap/pm/state';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { yUndoPluginKey } from '@tiptap/y-tiptap';
import clsx from 'clsx';
import 'katex/dist/katex.min.css';
import { CopyPlus, Plus, Search, Type } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';

const SHOW_ALL_SITTINGS_EVENT = 'exam:show-all-sittings';
/** Keep single-paste updates well below collab's 64 KB MAX_MESSAGE_BYTES. */
const MAX_PASTE_BYTES = 48 * 1024;

const examAnonymousMemory = new Map<string, boolean>();
const examAnonymousListeners = new Set<() => void>();

function examAnonymousKey(userId: number, examId: number): string {
    return `exam-anonymous:${userId}:${examId}`;
}

function readExamAnonymousOverride(userId: number | undefined, examId: number): boolean | null {
    if (userId === undefined) {
        return null;
    }
    const key = examAnonymousKey(userId, examId);
    if (examAnonymousMemory.has(key)) {
        return examAnonymousMemory.get(key) ?? null;
    }
    try {
        const stored = window.localStorage.getItem(key);
        if (stored === '1') return true;
        if (stored === '0') return false;
    } catch {
        // Ignore storage errors (e.g. private browsing).
    }
    return null;
}

function writeExamAnonymousOverride(userId: number, examId: number, value: boolean) {
    const key = examAnonymousKey(userId, examId);
    examAnonymousMemory.set(key, value);
    try {
        window.localStorage.setItem(key, value ? '1' : '0');
    } catch {
        // Fall back to in-memory map for this tab.
    }
    examAnonymousListeners.forEach((listener) => listener());
}

function subscribeExamAnonymous(listener: () => void) {
    examAnonymousListeners.add(listener);
    const onStorage = (event: StorageEvent) => {
        if (event.key?.startsWith('exam-anonymous:')) {
            examAnonymousMemory.delete(event.key);
            listener();
        }
    };
    window.addEventListener('storage', onStorage);
    return () => {
        examAnonymousListeners.delete(listener);
        window.removeEventListener('storage', onStorage);
    };
}

interface ThreadUiState {
    isThreadOpen: (uid: string) => boolean;
    toggleThread: (uid: string) => void;
    getCommentDraft: (uid: string) => string;
    setCommentDraft: (uid: string, value: string) => void;
}

function LiveExam({
    exam,
    courseId,
    courseSemesters,
    siblingExams,
    session,
    readOnly,
    hidden,
    anonymous,
    onToggleAnonymous,
    discussion,
    selectedSittingId,
    onSelectSitting,
    threadUi,
    onActiveSittingChange,
    onExportSourceChange,
}: {
    exam: Exam;
    courseId?: number;
    courseSemesters?: string[];
    siblingExams?: Exam[];
    session: CollabSession;
    readOnly: boolean;
    hidden: boolean;
    anonymous: boolean;
    onToggleAnonymous?: (next: boolean) => void;
    discussion: QuestionDiscussion;
    selectedSittingId: string | null;
    onSelectSitting: (next: string | null | ((current: string | null) => string | null)) => void;
    threadUi: ThreadUiState;
    onActiveSittingChange?: (label: string | null) => void;
    onExportSourceChange?: (getter: (() => ExamPdfSource) | null) => void;
}) {
    const { t } = useTranslation();
    const { user } = useUser();
    const editable = !readOnly;
    const handleSittingMerge = useCallback((merges: ReadonlyMap<string, string>) => {
        onSelectSitting((current) => (current ? merges.get(current) ?? current : null));
    }, [onSelectSitting]);
    const { sittings, add, rename, remove } = useSittings(session.doc, {
        editable: editable && !hidden,
        onMerge: handleSittingMerge,
    });
    const activeSitting = useMemo(
        () => sittings.find((sitting) => sitting.id === selectedSittingId) ?? null,
        [sittings, selectedSittingId],
    );
    const activeSittingId = activeSitting ? activeSitting.id : null;
    const [reusing, setReusing] = useState(false);
    const [reuseQuery, setReuseQuery] = useState('');
    const [isDraggingFile, setIsDraggingFile] = useState(false);
    const dragDepthRef = useRef(0);
    const [removal, setRemoval] = useState<SittingRemoval | null>(null);
    const [confirmingRemoval, setConfirmingRemoval] = useState(false);
    const [questionDeletion, setQuestionDeletion] = useState<QuestionDeletion | null>(null);
    const [confirmingQuestionDeletion, setConfirmingQuestionDeletion] = useState(false);
    const { showToast } = useToast();
    const showToastRef = useRef(showToast);
    const tRef = useRef(t);
    useEffect(() => {
        showToastRef.current = showToast;
        tRef.current = t;
    }, [showToast, t]);
    const imageInput = useRef<HTMLInputElement>(null);

    const editor = useEditor({
        extensions: [
            ...examExtensions({ collaborative: true }),
            ExamImageUpload,
            Collaboration.configure({
                document: session.doc,
                field: EDITOR_FIELD,
                // Your own changes to the days are undone with Ctrl/Cmd+Z too, see below.
                yUndoOptions: { trackedOrigins: [SITTINGS_ORIGIN] },
            }),
            CollaborationCaret.configure({
                provider: session.provider,
                // Only for your own view: the collab server puts the name from your token on your
                // cursor (your name, or a pseudonym if your account is anonymous).
                user: { name: t('exam.you'), color: caretColor(user?.id) },
            }),
        ],
        immediatelyRender: false, // Prevents hydration errors in Next.js
        editorProps: {
            attributes: {
                class: 'tiptap exam-editor mx-auto min-h-48 focus:outline-hidden',
                'aria-label': t('exam.editor.label'),
            },
            handlePaste(_view, event) {
                const plain = event.clipboardData?.getData('text/plain') ?? '';
                if (plain !== '' && new TextEncoder().encode(plain).byteLength > MAX_PASTE_BYTES) {
                    event.preventDefault();
                    showToastRef.current(tRef.current('exam.editor.paste-too-large'), 'error');
                    return true;
                }
                return false;
            },
        },
    }, [session]);

    useEffect(() => {
        editor?.setEditable(editable);
        if (!editable) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setConfirmingRemoval(false);
            setConfirmingQuestionDeletion(false);
            setReusing(false);
        }
    }, [editor, editable]);

    // Read by the editor's upload plugin whenever an image comes in, so the editor does not have
    // to be rebuilt when these change. Null while you cannot edit.
    const uploadOptions = useMemo<ExamImageUploadOptions | null>(() => (editable ? {
        uploadingLabel: t('exam.images.uploading'),
        upload: async (file) => {
            const result = await uploadExamImage(discussion.examId, file);
            if ('problem' in result) {
                showToast(t(`exam.images.errors.${result.problem}`), 'error');
                return null;
            }
            return result.image;
        },
        onUnsupportedDrop: () => showToast(t('exam.images.errors.type'), 'error'),
    } : null), [editable, discussion.examId, showToast, t]);

    useEffect(() => {
        if (editor) {
            setExamImageUploadOptions(editor, uploadOptions);
        }
    }, [editor, uploadOptions]);

    useEffect(() => {
        if (editor) {
            setExamQuestionLabel(editor, t('exam.question.label'));
        }
    }, [editor, t]);

    useEffect(() => {
        if (!editor) {
            return;
        }
        setExamQuestionPlaceholders(
            editor,
            editable
                ? {
                    emptyDoc: t('exam.editor.placeholder-empty'),
                    emptyQuestion: t('exam.editor.placeholder-question'),
                    emptyTextBlock: t('exam.editor.placeholder-text-block'),
                }
                : null,
        );
    }, [editor, editable, t]);

    useEffect(() => {
        if (!editor) {
            return;
        }
        setExamQuestionSittingFilter(editor, activeSittingId);
        if (activeSittingId === null) {
            return;
        }

        // Move the selection into the first visible question (or blur when the day is empty) so
        // typing or toolbar actions never mutate a CSS-hidden question from another sitting.
        const { doc, selection } = editor.state;
        const currentIndex = selection.$from.depth >= 1 ? selection.$from.index(0) : -1;
        const currentBlock = currentIndex >= 0 && currentIndex < doc.childCount ? doc.child(currentIndex) : null;
        if (currentBlock && isNodeVisibleInSitting(currentBlock, activeSittingId)) {
            return;
        }

        let offset = 0;
        let firstVisiblePos: number | null = null;
        for (let i = 0; i < doc.childCount; i++) {
            const child = doc.child(i);
            if (isNodeVisibleInSitting(child, activeSittingId)) {
                firstVisiblePos = offset + 1;
                break;
            }
            offset += child.nodeSize;
        }

        if (firstVisiblePos !== null) {
            const tr = editor.state.tr.setSelection(TextSelection.near(doc.resolve(firstVisiblePos)));
            editor.view.dispatch(tr);
        } else {
            editor.commands.blur();
        }
    }, [editor, activeSittingId]);

    useEffect(() => {
        if (!hidden) {
            onActiveSittingChange?.(activeSitting?.label ?? null);
        }
    }, [hidden, activeSitting?.label, onActiveSittingChange]);

    useEffect(() => {
        if (hidden || !editor || !onExportSourceChange) return;
        onExportSourceChange(() => ({
            content: editor.getJSON(),
            sittings,
            activeSitting,
        }));
        return () => onExportSourceChange(null);
    }, [hidden, editor, sittings, activeSitting, onExportSourceChange]);

    // The days live next to the questions in the Y.Doc, not in them, so the undo history only
    // covers them once told to. Removing a day and unmarking it on the questions happen within
    // the same moment, so one undo brings back both.
    useEffect(() => {
        if (editor) {
            yUndoPluginKey.getState(editor.state)?.undoManager.addToScope(session.doc.getArray(SITTINGS_FIELD));
        }
    }, [editor, session]);

    const handleAddSitting = useCallback((label: string) => {
        const hasExistingQuestions = editor ? hasExamQuestion(editor.state.doc) : false;
        const id = add(label);
        if (!id) {
            return;
        }
        if (!hasExistingQuestions) {
            onSelectSitting(id);
        } else {
            showToast(t('exam.sittings.added', { label: label.trim() }), 'success');
        }
    }, [add, editor, onSelectSitting, showToast, t]);

    const handleRenameSitting = useCallback((id: string, label: string) => {
        if (!rename(id, label)) {
            showToast(t('exam.sittings.duplicate'), 'error');
        }
    }, [rename, showToast, t]);

    const removeSitting = useCallback((id: string) => {
        remove(id);
        editor?.commands.removeSittingFromQuestions(id);
    }, [editor, remove]);

    const requestSittingRemoval = useCallback((id: string) => {
        const sitting = sittings.find((candidate) => candidate.id === id);
        const questions = editor ? countQuestionsWithSitting(editor.state.doc, id) : 0;
        if (!sitting || questions === 0) {
            removeSitting(id);
            return;
        }

        setRemoval({ id, label: sitting.label, questions });
        setConfirmingRemoval(true);
    }, [editor, removeSitting, sittings]);

    const confirmSittingRemoval = (id: string) => {
        removeSitting(id);
        setConfirmingRemoval(false);
        window.requestAnimationFrame(() => editor?.commands.focus());
    };

    const requestQuestionDelete = useCallback((deletion: QuestionDeletion) => {
        setQuestionDeletion(deletion);
        setConfirmingQuestionDeletion(true);
    }, []);

    const confirmQuestionDeletion = (deletion: QuestionDeletion) => {
        editor?.commands.deleteExamQuestion({ uid: deletion.uid, pos: deletion.pos });
        setConfirmingQuestionDeletion(false);
        window.requestAnimationFrame(() => editor?.commands.focus());
    };

    const addQuestion = () => {
        if (!editor) {
            return;
        }
        const wasHidden = sittingEmpty;
        editor.chain().focus().insertExamQuestion({ atEnd: true, sittingId: activeSittingId }).run();
        if (wasHidden) {
            window.requestAnimationFrame(() => editor.commands.focus());
        }
    };

    const addQuestionFromToolbar = () => {
        if (!editor) {
            return;
        }
        const wasHidden = sittingEmpty;
        const atEnd = wasHidden || !editor.isFocused;
        editor.chain().focus().insertExamQuestion({ atEnd, sittingId: activeSittingId }).run();
        if (wasHidden) {
            window.requestAnimationFrame(() => editor.commands.focus());
        }
    };

    const addTextBlock = () => {
        editor?.chain().focus().insertExamTextBlock().run();
    };

    const sittingState = useEditorState({
        editor,
        selector: ({ editor: current }): {
            hasQuestions: boolean;
            totalQuestions: number;
            countsBySitting: Record<string, number>;
            empty: boolean;
            reusable: ReusableExamQuestion[];
        } => {
            if (!current) {
                return { hasQuestions: false, totalQuestions: 0, countsBySitting: {}, empty: false, reusable: [] };
            }
            const { doc } = current.state;
            const counts = countQuestionsBySitting(doc);
            const hasQuestions = counts.total > 0;
            if (!activeSittingId) {
                return {
                    hasQuestions,
                    totalQuestions: counts.total,
                    countsBySitting: counts.bySitting,
                    empty: false,
                    reusable: [],
                };
            }
            return {
                hasQuestions,
                totalQuestions: counts.total,
                countsBySitting: counts.bySitting,
                empty: (counts.bySitting[activeSittingId] ?? 0) === 0,
                reusable: reusableQuestionsForSitting(doc, activeSittingId),
            };
        },
    });

    const closeReuseDialog = () => {
        setReusing(false);
        setReuseQuery('');
    };

    const reuseQuestion = (question: ReusableExamQuestion) => {
        if (!editor || !activeSittingId || !activeSitting) {
            return;
        }
        const label = activeSitting.label;
        editor.commands.toggleExamQuestionSitting(question.pos, activeSittingId);
        showToast(t('exam.sittings.reuse.added', { label }), 'success', {
            action: {
                label: t('exam.editor.undo'),
                onClick: () => editor.chain().focus().undo().run(),
            },
        });
        if (sittingState && sittingState.reusable.length <= 1) {
            closeReuseDialog();
        }
    };

    const sittingEmpty = Boolean(activeSitting && sittingState?.empty);

    const hasDraggedFiles = (event: DragEvent) =>
        Array.from(event.dataTransfer?.types ?? []).includes('Files');

    const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
        if (!editable || sittingEmpty || !hasDraggedFiles(event)) {
            return;
        }
        dragDepthRef.current += 1;
        setIsDraggingFile(true);
    };

    const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
        if (!editable || sittingEmpty || !hasDraggedFiles(event)) {
            return;
        }
        event.preventDefault();
    };

    const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
        if (!hasDraggedFiles(event)) {
            return;
        }
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) {
            setIsDraggingFile(false);
        }
    };

    const handleDropCapture = () => {
        dragDepthRef.current = 0;
        setIsDraggingFile(false);
    };

    /** The image button: where the cursor last was, as with pasting. */
    const addImages = (files: FileList | null) => {
        if (!editor || !uploadOptions || sittingEmpty || !files || files.length === 0) {
            return;
        }
        insertExamImages(editor.view, Array.from(files), editor.state.selection.from, uploadOptions);
    };

    const context = useMemo(
        () => ({
            examId: discussion.examId,
            courseId,
            courseSemesters,
            currentExam: exam,
            siblingExams,
            sittings,
            activeSittingId,
            editable,
            anonymous,
            onToggleAnonymous,
            suppressAnchors: hidden,
            discussion,
            requestQuestionDelete,
            ...threadUi,
        }),
        [
            exam,
            courseId,
            courseSemesters,
            siblingExams,
            sittings,
            activeSittingId,
            editable,
            anonymous,
            onToggleAnonymous,
            hidden,
            discussion,
            requestQuestionDelete,
            threadUi,
        ],
    );

    const sittingLabels = useMemo(
        () => new Map(sittings.map((sitting) => [sitting.id, sitting.label])),
        [sittings],
    );

    const filteredReusable = useMemo(() => {
        const list = sittingState?.reusable ?? [];
        const needle = reuseQuery.trim().toLowerCase();
        if (needle === '') {
            return list;
        }
        return list.filter((question) => {
            const dayText = question.sittings
                .map((id) => sittingLabels.get(id) ?? '')
                .join(' ');
            const haystack = `${question.number} ${question.title} ${question.text} ${dayText}`.toLowerCase();
            return haystack.includes(needle);
        });
    }, [sittingState?.reusable, reuseQuery, sittingLabels]);

    return (
        <ExamEditorContext.Provider value={context}>
            <div className={clsx('grid gap-4', hidden && 'hidden')}>
                <SittingsBar
                    sittings={sittings}
                    editable={editable}
                    activeSittingId={activeSittingId}
                    countsBySitting={sittingState?.countsBySitting}
                    totalQuestions={sittingState?.totalQuestions}
                    onSelect={onSelectSitting}
                    onAdd={handleAddSitting}
                    onRename={handleRenameSitting}
                    onRemove={requestSittingRemoval}
                />
                <RemoveSittingDialog
                    removal={removal}
                    open={confirmingRemoval}
                    onCancel={() => setConfirmingRemoval(false)}
                    onConfirm={confirmSittingRemoval}
                />
                <DeleteQuestionDialog
                    deletion={questionDeletion}
                    open={confirmingQuestionDeletion}
                    onCancel={() => setConfirmingQuestionDeletion(false)}
                    onConfirm={confirmQuestionDeletion}
                />
                {activeSitting && (
                    <Dialog
                        isOpen={reusing && (sittingState?.reusable.length ?? 0) > 0}
                        onClose={closeReuseDialog}
                        size="2xl"
                    >
                        <DialogTitle>{t('exam.sittings.reuse.title', { label: activeSitting.label })}</DialogTitle>
                        <DialogBody>
                            <p className="m-0 text-body text-fg-muted">
                                {t('exam.sittings.reuse.description', { label: activeSitting.label })}
                            </p>
                            <div className="relative mt-4">
                                <Search
                                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-muted"
                                    aria-hidden="true"
                                />
                                <input
                                    type="search"
                                    value={reuseQuery}
                                    onChange={(event) => setReuseQuery(event.target.value)}
                                    placeholder={t('exam.sittings.reuse.search')}
                                    aria-label={t('exam.sittings.reuse.search')}
                                    className="vtk-input pl-9!"
                                />
                            </div>
                            {filteredReusable.length === 0 ? (
                                <p className="vtk-empty m-0! py-8!">{t('exam.sittings.reuse.no-matches')}</p>
                            ) : (
                                <ul className="m-0 mt-3 flex max-h-96 list-none flex-col gap-2 overflow-y-auto p-0">
                                    {filteredReusable.map((question) => {
                                        const labels = question.sittings
                                            .map((id) => sittingLabels.get(id))
                                            .filter((label): label is string => Boolean(label));
                                        const snippet = question.text
                                            ? renderCommentMath(question.text)
                                            : question.imageCount > 0
                                                ? t('exam.sittings.reuse.image-only', { count: question.imageCount })
                                                : t('exam.sittings.reuse.empty-question');
                                        return (
                                            <li
                                                key={question.uid ?? question.pos}
                                                className="flex items-start justify-between gap-3 rounded-card border border-border-raised bg-surface-raised p-3"
                                            >
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="text-caption font-semibold text-fg">
                                                            {t('exam.question.label')} {question.number}
                                                            {question.title && ` · ${question.title}`}
                                                        </span>
                                                        {labels.map((label) => (
                                                            <span key={label} className="exam-chip exam-chip--day">
                                                                {label}
                                                            </span>
                                                        ))}
                                                    </div>
                                                    <p className="m-0 mt-1 line-clamp-2 text-body text-fg-secondary">
                                                        {snippet}
                                                    </p>
                                                </div>
                                                <button
                                                    type="button"
                                                    className="vtk-button vtk-button-sm shrink-0"
                                                    onClick={() => reuseQuestion(question)}
                                                >
                                                    {t('exam.sittings.reuse.pick')}
                                                </button>
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                        </DialogBody>
                        <DialogActions>
                            <button
                                type="button"
                                className="vtk-button vtk-button-sm vtk-button-ghost"
                                onClick={closeReuseDialog}
                            >
                                {t('dialog.close')}
                            </button>
                        </DialogActions>
                    </Dialog>
                )}

                <div
                    onDragEnter={handleDragEnter}
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDropCapture={handleDropCapture}
                    className={clsx(
                        'editor-container relative rounded-card border border-border-raised bg-surface-raised transition-colors',
                        activeSitting && 'exam-editor--filtered',
                        isDraggingFile && 'editor-container--drag-over',
                    )}
                >
                    {isDraggingFile && (
                        <div
                            className="pointer-events-none absolute inset-x-4 top-14 z-20 flex justify-center print:hidden"
                            aria-live="polite"
                        >
                            <span className="rounded-chip border border-primary bg-surface px-3 py-1.5 text-small font-medium text-fg shadow-popover">
                                {t('exam.editor.drop-images')}
                            </span>
                        </div>
                    )}
                    {editable && (
                        <>
                            <Toolbar
                                editor={editor}
                                disabled={sittingEmpty}
                                onAddImage={() => imageInput.current?.click()}
                                onAddQuestion={addQuestionFromToolbar}
                            />
                            <input
                                ref={imageInput}
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                multiple
                                hidden
                                onChange={(event) => {
                                    addImages(event.target.files);
                                    event.target.value = '';
                                }}
                            />
                        </>
                    )}
                    {activeSitting && !sittingEmpty && (
                        <div
                            className={clsx(
                                'flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-muted px-4 py-2 text-small text-fg-secondary print:hidden',
                                !editable && 'rounded-t-card',
                            )}
                        >
                            <span>
                                {t('exam.sittings.filter-banner', {
                                    label: activeSitting.label,
                                    shown: sittingState?.countsBySitting[activeSitting.id] ?? 0,
                                    total: sittingState?.totalQuestions ?? 0,
                                })}
                            </span>
                            <button
                                type="button"
                                className="vtk-button vtk-button-sm vtk-button-ghost"
                                onClick={() => onSelectSitting(null)}
                            >
                                {t('exam.sittings.show-all')}
                            </button>
                        </div>
                    )}
                    <EditorContent
                        editor={editor}
                        className={clsx(sittingEmpty && 'hidden')}
                    />
                    {sittingEmpty && activeSitting && (
                        <div className="flex flex-col items-center gap-3 px-4 py-8 text-center">
                            <p className="vtk-empty m-0! p-0!">{t('exam.sittings.empty', { label: activeSitting.label })}</p>
                            {editable && (
                                <div className="flex flex-wrap items-center justify-center gap-2">
                                    <button
                                        type="button"
                                        className="vtk-button vtk-button-sm vtk-button-primary"
                                        onClick={addQuestion}
                                    >
                                        <Plus className="h-4 w-4" aria-hidden="true" />
                                        {t('exam.editor.add-question')}
                                    </button>
                                    {(sittingState?.reusable.length ?? 0) > 0 && (
                                        <button
                                            type="button"
                                            className="vtk-button vtk-button-sm"
                                            onClick={() => setReusing(true)}
                                        >
                                            <CopyPlus className="h-4 w-4" aria-hidden="true" />
                                            {t('exam.sittings.reuse.open')}
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                    {editable && (
                        <div className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-3 print:hidden">
                            <button type="button" className="vtk-button vtk-button-sm" onClick={addQuestion}>
                                <Plus className="h-4 w-4" aria-hidden="true" />
                                {t('exam.editor.add-question')}
                            </button>
                            {!activeSitting && sittingState?.hasQuestions && (
                                <button
                                    type="button"
                                    className="vtk-button vtk-button-sm vtk-button-ghost"
                                    onClick={addTextBlock}
                                    title={t('exam.editor.add-text-block-help')}
                                >
                                    <Type className="h-4 w-4" aria-hidden="true" />
                                    {t('exam.editor.add-text-block')}
                                </button>
                            )}
                            {activeSitting && (sittingState?.reusable.length ?? 0) > 0 && (
                                <button
                                    type="button"
                                    className="vtk-button vtk-button-sm vtk-button-ghost"
                                    onClick={() => setReusing(true)}
                                >
                                    <CopyPlus className="h-4 w-4" aria-hidden="true" />
                                    {t('exam.sittings.reuse.open')}
                                </button>
                            )}
                            <span className="vtk-help">{t('exam.editor.shortcut')}</span>
                        </div>
                    )}
                </div>
            </div>
        </ExamEditorContext.Provider>
    );
}

/** How long a linked question stays highlighted, in ms; matches the animation in globals.css. */
const LINKED_HIGHLIGHT_MS = 2500;

/**
 * A link like a search result opens the exam at one question: …/exams/{id}#q-{uid}. The questions
 * only exist once the document has rendered, so the browser cannot scroll there by itself. This
 * does, once `ready`, and highlights the question for a moment.
 */
function useScrollToLinkedQuestion(ready: boolean, documentName: string) {
    const lastScrolled = useRef<string | null>(null);

    useEffect(() => {
        lastScrolled.current = null;
    }, [documentName]);

    useEffect(() => {
        if (!ready) {
            return;
        }

        let retry: number | undefined;
        let removeHighlight: number | undefined;

        const scrollToHash = (force: boolean) => {
            window.clearTimeout(retry);
            let id = '';
            try {
                id = decodeURIComponent(window.location.hash.slice(1));
            } catch {
                return;
            }
            if (!id.startsWith('q-')) {
                return;
            }
            const targetKey = `${documentName}#${id}`;
            if (!force && lastScrolled.current === targetKey) {
                return;
            }
            lastScrolled.current = targetKey;

            // Node views mount a moment after the editor; look again for up to two seconds.
            let tries = 0;
            const find = () => {
                const question = document.getElementById(id);
                if (!question) {
                    if (++tries < 20) {
                        retry = window.setTimeout(find, 100);
                    }
                    return;
                }
                if (question.classList.contains('exam-question__inner--hidden')) {
                    // Filtered to another day. A hidden question cannot be scrolled to, so show
                    // every question first and look again once it is back on the page.
                    window.dispatchEvent(new Event(SHOW_ALL_SITTINGS_EVENT));
                    if (++tries < 20) {
                        retry = window.setTimeout(find, 100);
                    }
                    return;
                }
                const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                question.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
                question.classList.add('exam-question__inner--linked');
                window.clearTimeout(removeHighlight);
                removeHighlight = window.setTimeout(
                    () => question.classList.remove('exam-question__inner--linked'),
                    LINKED_HIGHLIGHT_MS,
                );
            };
            find();
        };

        scrollToHash(false);
        const onHashChange = () => scrollToHash(true);
        window.addEventListener('hashchange', onHashChange);

        return () => {
            window.removeEventListener('hashchange', onHashChange);
            window.clearTimeout(retry);
            window.clearTimeout(removeHighlight);
        };
    }, [ready, documentName]);
}

interface ExamEditorSharedProps {
    exam: Exam;
    courseId?: number;
    courseSemesters?: string[];
    siblingExams?: Exam[];
    anonymous: boolean;
    selectedSittingId: string | null;
    onSelectSitting: (next: string | null | ((current: string | null) => string | null)) => void;
    threadUi: ThreadUiState;
    onActiveSittingChange?: (label: string | null) => void;
    onExportSourceChange?: (getter: (() => ExamPdfSource) | null) => void;
}

/**
 * Locked reconstructions skip the WebSocket collab session completely: they render immediately
 * from the stored copy with zero flicker, no status bar noise, and full comments/confirmations.
 */
function LockedExamEditor({
    exam,
    courseId,
    courseSemesters,
    siblingExams,
    anonymous,
    selectedSittingId,
    onSelectSitting,
    threadUi,
    onActiveSittingChange,
    onExportSourceChange,
}: ExamEditorSharedProps) {
    const { user } = useUser();
    const discussion = useQuestionDiscussion(exam.id, null);

    const toggleAnonymous = useCallback((next: boolean) => {
        if (!user) {
            return;
        }
        writeExamAnonymousOverride(user.id, exam.id, next);
    }, [user, exam.id]);

    useScrollToLinkedQuestion(true, exam.documentName);

    return (
        <div className="grid gap-4 print:block">
            <ExamReadOnly
                exam={exam}
                courseId={courseId}
                courseSemesters={courseSemesters}
                siblingExams={siblingExams}
                anonymous={anonymous}
                onToggleAnonymous={user ? toggleAnonymous : undefined}
                discussion={discussion}
                selectedSittingId={selectedSittingId}
                onSelectSitting={onSelectSitting}
                threadUi={threadUi}
                onActiveSittingChange={onActiveSittingChange}
                onExportSourceChange={onExportSourceChange}
            />
        </div>
    );
}

function EditableExamEditor({
    exam,
    courseId,
    courseSemesters,
    siblingExams,
    anonymous,
    anonymousOverride,
    selectedSittingId,
    onSelectSitting,
    threadUi,
    onAccessChange,
    onActiveSittingChange,
    onExportSourceChange,
}: ExamEditorSharedProps & {
    anonymousOverride: boolean | null;
    onAccessChange?: (readOnly: boolean) => void;
}) {
    const { t } = useTranslation();
    const { user } = useUser();
    const { showToast } = useToast();
    const {
        session,
        status,
        readOnly,
        synced,
        people,
        tooLarge,
        messageTooLargeCount,
        hasUnsyncedChanges,
        discardedOnLockCount,
        activity,
        reconnect,
    } = useCollabSession(exam.documentName, anonymousOverride, t('exam.editor.unsynced-leave'));
    const discussion = useQuestionDiscussion(exam.id, activity);

    useEffect(() => {
        if (messageTooLargeCount > 0) {
            showToast(t('exam.editor.message-too-large'), 'error');
        }
    }, [messageTooLargeCount, showToast, t]);

    useEffect(() => {
        if (discardedOnLockCount > 0) {
            showToast(t('exam.editor.discarded-on-lock'), 'error');
        }
    }, [discardedOnLockCount, showToast, t]);

    const refused = status === 'denied' || status === 'unavailable';
    const appliedOverrideRef = useRef<boolean | null>(anonymousOverride);

    useEffect(() => {
        if (anonymousOverride === appliedOverrideRef.current) {
            return;
        }
        appliedOverrideRef.current = anonymousOverride;
        if (!refused) {
            reconnect(anonymousOverride);
        }
    }, [anonymousOverride, refused, reconnect]);

    const toggleAnonymous = useCallback((next: boolean) => {
        if (!user) {
            return;
        }
        appliedOverrideRef.current = next;
        writeExamAnonymousOverride(user.id, exam.id, next);
        if (!refused) {
            reconnect(next);
        }
    }, [user, exam.id, refused, reconnect]);

    const accessKnown = status === 'connected';
    useEffect(() => {
        if (accessKnown) {
            onAccessChange?.(readOnly || tooLarge);
        }
    }, [accessKnown, readOnly, tooLarge, onAccessChange]);

    const live = session !== null && !refused && synced;
    // Wait for the live document, or for the stored copy when live editing is unavailable: the
    // copy shown while connecting is swapped out and would scroll to the wrong place.
    useScrollToLinkedQuestion(live || refused, exam.documentName);

    return (
        <div className="grid gap-4 print:block">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 print:hidden">
                <CollabStatus
                    status={status}
                    readOnly={readOnly}
                    people={people}
                    hideReadOnlyBadge={!exam.editable}
                    synced={synced}
                    hasUnsyncedChanges={hasUnsyncedChanges}
                />
                {user && (
                    <label
                        className="flex cursor-pointer items-center gap-2 text-small text-fg-secondary"
                        title={readOnly || !exam.editable ? t('exam.editor.anonymous-help-locked') : t('exam.editor.anonymous-help')}
                    >
                        <input
                            type="checkbox"
                            className="size-4 accent-[var(--color-primary)]"
                            checked={anonymous}
                            onChange={(event) => toggleAnonymous(event.target.checked)}
                        />
                        <span>{t('exam.editor.anonymous')}</span>
                    </label>
                )}
            </div>

            {refused && (
                <p className="vtk-help m-0 print:hidden">{t('exam.editor.stored-copy')}</p>
            )}
            {tooLarge && (
                <p className="vtk-error-text m-0 print:hidden">{t('exam.editor.too-large')}</p>
            )}

            {session && !refused && (
                <LiveExam
                    exam={exam}
                    courseId={courseId}
                    courseSemesters={courseSemesters}
                    siblingExams={siblingExams}
                    session={session}
                    readOnly={readOnly}
                    hidden={!synced}
                    anonymous={anonymous}
                    onToggleAnonymous={user ? toggleAnonymous : undefined}
                    discussion={discussion}
                    selectedSittingId={selectedSittingId}
                    onSelectSitting={onSelectSitting}
                    threadUi={threadUi}
                    onActiveSittingChange={onActiveSittingChange}
                    onExportSourceChange={onExportSourceChange}
                />
            )}
            {!live && (
                <ExamReadOnly
                    exam={exam}
                    courseId={courseId}
                    courseSemesters={courseSemesters}
                    siblingExams={siblingExams}
                    anonymous={anonymous}
                    onToggleAnonymous={user ? toggleAnonymous : undefined}
                    discussion={discussion}
                    selectedSittingId={selectedSittingId}
                    onSelectSitting={onSelectSitting}
                    threadUi={threadUi}
                    onActiveSittingChange={onActiveSittingChange}
                    onExportSourceChange={onExportSourceChange}
                />
            )}
        </div>
    );
}

/**
 * An exam reconstruction, edited live by everyone who has it open.
 *
 * Open reconstructions show the stored copy until the live document has loaded, so the page is
 * readable at once, and keep it when the collab server cannot be reached. Locked reconstructions
 * render directly from the stored copy without opening a live socket.
 */
export default function ExamEditor({
    exam,
    courseId,
    courseSemesters,
    siblingExams,
    onAccessChange,
    onActiveSittingChange,
    onExportSourceChange,
}: {
    exam: Exam;
    /** Course owning this exam (used for cross-exam reference peeks and links). */
    courseId?: number;
    /** Course semesters (used for context-aware exam titles in reference chips/peeks). */
    courseSemesters?: string[];
    /** Sibling exams of the same course (newest first), for cross-exam reference resolution. */
    siblingExams?: Exam[];
    /** Called with whether the connection is read-only, whenever the server (re)decides it. */
    onAccessChange?: (readOnly: boolean) => void;
    /** Called with the selected exam day's label (or null when showing all questions). */
    onActiveSittingChange?: (label: string | null) => void;
    /** Registers a getter returning the live document and sitting filter for PDF export. */
    onExportSourceChange?: (getter: (() => ExamPdfSource) | null) => void;
}) {
    const { user } = useUser();
    const anonymousOverride = useSyncExternalStore(
        subscribeExamAnonymous,
        () => readExamAnonymousOverride(user?.id, exam.id),
        () => null,
    );
    const anonymous = anonymousOverride ?? Boolean(user?.defaultAnonymous);
    const [selectedSittingId, setSelectedSittingId] = useState<string | null>(null);
    const [openThreads, setOpenThreads] = useState<Set<string>>(() => new Set());
    const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});

    useEffect(() => {
        const showAll = () => setSelectedSittingId(null);
        window.addEventListener(SHOW_ALL_SITTINGS_EVENT, showAll);
        return () => window.removeEventListener(SHOW_ALL_SITTINGS_EVENT, showAll);
    }, []);

    const threadUi = useMemo<ThreadUiState>(() => ({
        isThreadOpen: (uid) => openThreads.has(uid),
        toggleThread: (uid) => setOpenThreads((previous) => {
            const next = new Set(previous);
            if (next.has(uid)) {
                next.delete(uid);
            } else {
                next.add(uid);
            }
            return next;
        }),
        getCommentDraft: (uid) => commentDrafts[uid] ?? '',
        setCommentDraft: (uid, value) => setCommentDrafts((previous) => {
            if (value === '' && !(uid in previous)) {
                return previous;
            }
            if (previous[uid] === value) {
                return previous;
            }
            return { ...previous, [uid]: value };
        }),
    }), [openThreads, commentDrafts]);

    if (!exam.editable) {
        return (
            <LockedExamEditor
                exam={exam}
                courseId={courseId}
                courseSemesters={courseSemesters}
                siblingExams={siblingExams}
                anonymous={anonymous}
                selectedSittingId={selectedSittingId}
                onSelectSitting={setSelectedSittingId}
                threadUi={threadUi}
                onActiveSittingChange={onActiveSittingChange}
                onExportSourceChange={onExportSourceChange}
            />
        );
    }

    return (
        <EditableExamEditor
            exam={exam}
            courseId={courseId}
            courseSemesters={courseSemesters}
            siblingExams={siblingExams}
            anonymous={anonymous}
            anonymousOverride={anonymousOverride}
            selectedSittingId={selectedSittingId}
            onSelectSitting={setSelectedSittingId}
            threadUi={threadUi}
            onAccessChange={onAccessChange}
            onActiveSittingChange={onActiveSittingChange}
            onExportSourceChange={onExportSourceChange}
        />
    );
}
