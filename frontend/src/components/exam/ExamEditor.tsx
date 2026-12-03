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
    countQuestionsWithSitting,
    hasExamQuestion,
    reusableQuestionsForSitting,
    setExamQuestionSittingFilter,
    type ReusableExamQuestion,
} from '@/components/exam/ExamQuestion';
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
import { useApi } from '@/hooks/useApi';
import type { Exam } from '@/types/entities';
import { Collaboration } from '@tiptap/extension-collaboration';
import { CollaborationCaret } from '@tiptap/extension-collaboration-caret';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { yUndoPluginKey } from '@tiptap/y-tiptap';
import clsx from 'clsx';
import 'katex/dist/katex.min.css';
import { CopyPlus, Plus, Type } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

const SHOW_ALL_SITTINGS_EVENT = 'exam:show-all-sittings';

function LiveExam({ session, readOnly, hidden, discussion, onActiveSittingChange, onExportSourceChange }: {
    session: CollabSession;
    readOnly: boolean;
    hidden: boolean;
    discussion: QuestionDiscussion;
    onActiveSittingChange?: (label: string | null) => void;
    onExportSourceChange?: (getter: (() => ExamPdfSource) | null) => void;
}) {
    const { t } = useTranslation();
    const { user } = useUser();
    const editable = !readOnly;
    const [selectedSittingId, setSelectedSittingId] = useState<string | null>(null);
    const handleSittingMerge = useCallback((merges: ReadonlyMap<string, string>) => {
        setSelectedSittingId((current) => (current ? merges.get(current) ?? current : null));
    }, []);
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
    const [removal, setRemoval] = useState<SittingRemoval | null>(null);
    const [confirmingRemoval, setConfirmingRemoval] = useState(false);
    const [questionDeletion, setQuestionDeletion] = useState<QuestionDeletion | null>(null);
    const [confirmingQuestionDeletion, setConfirmingQuestionDeletion] = useState(false);
    const { showToast } = useToast();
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
        },
    }, [session]);

    useEffect(() => {
        editor?.setEditable(editable);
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
    } : null), [editable, discussion.examId, showToast, t]);

    useEffect(() => {
        if (editor) {
            setExamImageUploadOptions(editor, uploadOptions);
        }
    }, [editor, uploadOptions]);

    useEffect(() => {
        if (editor) {
            setExamQuestionSittingFilter(editor, activeSittingId);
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
    }, [hidden, editor, sittings, activeSitting, onExportSourceChange]);

    useEffect(() => {
        const showAll = () => setSelectedSittingId(null);
        window.addEventListener(SHOW_ALL_SITTINGS_EVENT, showAll);
        return () => window.removeEventListener(SHOW_ALL_SITTINGS_EVENT, showAll);
    }, []);

    // The days live next to the questions in the Y.Doc, not in them, so the undo history only
    // covers them once told to. Removing a day and unmarking it on the questions happen within
    // the same moment, so one undo brings back both.
    useEffect(() => {
        if (editor) {
            yUndoPluginKey.getState(editor.state)?.undoManager.addToScope(session.doc.getArray(SITTINGS_FIELD));
        }
    }, [editor, session]);

    const handleAddSitting = useCallback((label: string) => {
        const id = add(label);
        if (id) {
            setSelectedSittingId(id);
        }
    }, [add]);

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
    };

    const requestQuestionDelete = useCallback((deletion: QuestionDeletion) => {
        setQuestionDeletion(deletion);
        setConfirmingQuestionDeletion(true);
    }, []);

    const confirmQuestionDeletion = (deletion: QuestionDeletion) => {
        editor?.commands.deleteExamQuestion({ uid: deletion.uid, pos: deletion.pos });
        setConfirmingQuestionDeletion(false);
    };

    const addQuestion = () => {
        editor?.chain().focus().insertExamQuestion({ atEnd: true, sittingId: activeSittingId }).run();
    };

    const addTextBlock = () => {
        editor?.chain().focus().insertExamTextBlock().run();
    };

    const sittingState = useEditorState({
        editor,
        selector: ({ editor: current }): { hasQuestions: boolean; empty: boolean; reusable: ReusableExamQuestion[] } => {
            if (!current) {
                return { hasQuestions: false, empty: false, reusable: [] };
            }
            const { doc } = current.state;
            const hasQuestions = hasExamQuestion(doc);
            if (!activeSittingId) {
                return { hasQuestions, empty: false, reusable: [] };
            }
            return {
                hasQuestions,
                empty: countQuestionsWithSitting(doc, activeSittingId) === 0,
                reusable: reusableQuestionsForSitting(doc, activeSittingId),
            };
        },
    });

    const reuseQuestion = (question: ReusableExamQuestion) => {
        if (!editor || !activeSittingId) {
            return;
        }
        editor.commands.toggleExamQuestionSitting(question.pos, activeSittingId);
        if (sittingState && sittingState.reusable.length <= 1) {
            setReusing(false);
        }
    };

    /** The image button: where the cursor last was, as with pasting. */
    const addImages = (files: FileList | null) => {
        if (!editor || !uploadOptions || !files || files.length === 0) {
            return;
        }
        insertExamImages(editor.view, Array.from(files), editor.state.selection.from, uploadOptions);
    };

    const context = useMemo(
        () => ({ examId: discussion.examId, sittings, activeSittingId, editable, discussion, requestQuestionDelete }),
        [sittings, activeSittingId, editable, discussion, requestQuestionDelete],
    );

    const sittingLabels = useMemo(
        () => new Map(sittings.map((sitting) => [sitting.id, sitting.label])),
        [sittings],
    );

    return (
        <ExamEditorContext.Provider value={context}>
            <div className={clsx('grid gap-4', hidden && 'hidden')}>
                <SittingsBar
                    sittings={sittings}
                    editable={editable}
                    activeSittingId={activeSittingId}
                    onSelect={setSelectedSittingId}
                    onAdd={handleAddSitting}
                    onRename={rename}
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
                        onClose={() => setReusing(false)}
                        size="2xl"
                    >
                        <DialogTitle>{t('exam.sittings.reuse.title', { label: activeSitting.label })}</DialogTitle>
                        <DialogBody>
                            <p className="m-0 text-body text-fg-muted">
                                {t('exam.sittings.reuse.description', { label: activeSitting.label })}
                            </p>
                            <ul className="m-0 mt-4 flex max-h-96 list-none flex-col gap-2 overflow-y-auto p-0">
                                {(sittingState?.reusable ?? []).map((question) => {
                                    const labels = question.sittings
                                        .map((id) => sittingLabels.get(id))
                                        .filter((label): label is string => Boolean(label));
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
                                                    {question.text || t('exam.sittings.reuse.empty-question')}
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
                        </DialogBody>
                        <DialogActions>
                            <button
                                type="button"
                                className="vtk-button vtk-button-sm vtk-button-ghost"
                                onClick={() => setReusing(false)}
                            >
                                {t('dialog.close')}
                            </button>
                        </DialogActions>
                    </Dialog>
                )}

                <div
                    className={clsx(
                        'editor-container rounded-card border border-border-raised bg-surface-raised',
                        activeSitting && 'exam-editor--filtered',
                    )}
                >
                    {editable && (
                        <>
                            <Toolbar editor={editor} onAddImage={() => imageInput.current?.click()} />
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
                    <EditorContent
                        editor={editor}
                        className={clsx(activeSitting && sittingState?.empty && 'hidden')}
                    />
                    {activeSitting && sittingState?.empty && (
                        <p className="vtk-empty">{t('exam.sittings.empty', { label: activeSitting.label })}</p>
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
                question.scrollIntoView({ behavior: 'smooth', block: 'center' });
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

/**
 * An exam reconstruction, edited live by everyone who has it open.
 *
 * The stored copy is shown until the live document has loaded, so the page is readable at once,
 * and stays when the collab server cannot be reached. Whether you may edit is up to the server:
 * a locked exam comes back as a read-only connection.
 */
export default function ExamEditor({ exam, onAccessChange, onActiveSittingChange, onExportSourceChange }: {
    exam: Exam;
    /** Called with whether the connection is read-only, whenever the server (re)decides it. */
    onAccessChange?: (readOnly: boolean) => void;
    /** Called with the selected exam day's label (or null when showing all questions). */
    onActiveSittingChange?: (label: string | null) => void;
    /** Registers a getter returning the live document and sitting filter for PDF export. */
    onExportSourceChange?: (getter: (() => ExamPdfSource) | null) => void;
}) {
    const { t } = useTranslation();
    const { user, updateUserProperty } = useUser();
    const { showToast } = useToast();
    const { request: saveAnonymous, loading: savingAnonymous } = useApi();
    const { session, status, readOnly, synced, people, tooLarge, activity, reconnect } = useCollabSession(exam.documentName);
    const discussion = useQuestionDiscussion(exam.id, activity);

    const toggleAnonymous = async (next: boolean) => {
        if (!user || savingAnonymous) {
            return;
        }
        const result = await saveAnonymous('PATCH', `/api/users/${user.id}`, { defaultAnonymous: next });
        if (!result) {
            showToast(t('account.anonymous_setting.update_error'), 'error');
            return;
        }
        updateUserProperty('defaultAnonymous', next);
        reconnect();
    };

    const accessKnown = status === 'connected';
    useEffect(() => {
        if (accessKnown) {
            onAccessChange?.(readOnly);
        }
    }, [accessKnown, readOnly, onAccessChange]);

    const refused = status === 'denied' || status === 'unavailable';
    const live = session !== null && !refused && synced;
    // Wait for the live document, or for the stored copy when live editing is unavailable: the
    // copy shown while connecting is swapped out and would scroll to the wrong place.
    useScrollToLinkedQuestion(live || refused, exam.documentName);

    return (
        <div className="grid gap-4 print:block">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 print:hidden">
                <CollabStatus status={status} readOnly={readOnly} people={people} />
                {user && (
                    <label
                        className="flex cursor-pointer items-center gap-2 text-small text-fg-secondary"
                        title={t('exam.editor.anonymous-help')}
                    >
                        <input
                            type="checkbox"
                            className="size-4 accent-[var(--color-primary)]"
                            checked={Boolean(user.defaultAnonymous)}
                            disabled={savingAnonymous}
                            onChange={(event) => void toggleAnonymous(event.target.checked)}
                        />
                        {t('exam.editor.anonymous')}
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
                    session={session}
                    readOnly={readOnly}
                    hidden={!synced}
                    discussion={discussion}
                    onActiveSittingChange={onActiveSittingChange}
                    onExportSourceChange={onExportSourceChange}
                />
            )}
            {!live && (
                <ExamReadOnly
                    exam={exam}
                    discussion={discussion}
                    onActiveSittingChange={onActiveSittingChange}
                    onExportSourceChange={onExportSourceChange}
                />
            )}
        </div>
    );
}
