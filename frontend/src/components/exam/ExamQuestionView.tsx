'use client'

import { useExamEditor } from '@/components/exam/ExamContext';
import { findNeighborInSitting, MAX_QUESTION_TITLE } from '@/components/exam/ExamQuestion';
import ExamQuestionThread from '@/components/exam/ExamQuestionThread';
import { NodeViewContent, NodeViewWrapper, useEditorState, type ReactNodeViewProps } from '@tiptap/react';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, Check, GripVertical, MessageSquare, Trash2 } from 'lucide-react';
import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * How a question looks in the editor: a header with its number, the days it came up on and,
 * while editing, handles to move or delete it; below it the question itself.
 *
 * The number is not stored anywhere: a CSS counter over the questions draws it (the label comes
 * from data-label), so it follows every reorder.
 *
 * Each question carries the anchor `q-{id}`, its permanent id, so a link such as a search result
 * can point at it: /course/{id}/exams/{examId}#q-{id}.
 *
 * The header also counts the comments, which open below the question, and lets you say you had
 * this question too. Both work on a locked exam and on the stored copy as well.
 */
export default function ExamQuestionView({ node, editor, getPos, deleteNode }: ReactNodeViewProps) {
    const { t } = useTranslation();
    const { sittings, activeSittingId, editable, discussion } = useExamEditor();
    const [threadOpen, setThreadOpen] = useState(false);
    const [editingTitle, setEditingTitle] = useState(false);
    const [titleDraft, setTitleDraft] = useState('');

    const title = typeof node.attrs.title === 'string' ? node.attrs.title.trim() : '';
    const marked: string[] = Array.isArray(node.attrs.sittings) ? node.attrs.sittings : [];
    const activeSittingIds = sittings.map((sitting) => sitting.id);
    const validMarked = marked.filter((id) => activeSittingIds.includes(id));
    const hiddenByFilter = activeSittingId !== null && !marked.includes(activeSittingId);

    const position = () => {
        const pos = getPos();
        return typeof pos === 'number' ? pos : null;
    };

    const submitTitle = (event?: FormEvent) => {
        event?.preventDefault();
        const pos = position();
        if (pos !== null) {
            editor.commands.setExamQuestionTitle(pos, titleDraft);
        }
        setEditingTitle(false);
    };

    const handleTitleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.currentTarget.dataset.cancelled = 'true';
            setEditingTitle(false);
        }
    };

    const removeQuestion = () => {
        const pos = position();
        if (activeSittingId !== null && validMarked.length > 1 && pos !== null) {
            editor.commands.toggleExamQuestionSitting(pos, activeSittingId);
            return;
        }
        deleteNode();
    };

    // Moving swaps with the visible block before or after, question or not, so only the first
    // and last visible block cannot move further. Read on every change: a question becomes the
    // last one when the one below it is deleted, without itself changing.
    const edges = useEditorState({
        editor,
        selector: ({ editor: current }) => {
            const pos = position();
            if (!editable || !current || pos === null) {
                return { first: true, last: true };
            }
            const { doc } = current.state;
            if (pos < 0 || pos >= doc.content.size) {
                return { first: true, last: true };
            }
            const index = doc.resolve(pos).index(0);
            return {
                first: findNeighborInSitting(doc, index, -1, activeSittingId) === null,
                last: findNeighborInSitting(doc, index, 1, activeSittingId) === null,
            };
        },
    });

    const move = (direction: -1 | 1) => {
        const pos = position();
        if (pos !== null) {
            editor.commands.moveExamQuestion(pos, direction, activeSittingId);
        }
    };

    const uid: unknown = node.attrs.id;
    const questionUid = typeof uid === 'string' ? uid : null;
    const stats = questionUid !== null ? discussion?.stats[questionUid] : undefined;
    const comments = stats?.comments ?? 0;
    const confirmations = stats?.confirmations ?? 0;
    const confirmed = stats?.confirmed ?? false;

    return (
        <NodeViewWrapper
            className={clsx('exam-question__inner', hiddenByFilter && 'exam-question__inner--hidden')}
            id={questionUid !== null ? `q-${questionUid}` : undefined}
        >
            <div className="exam-question__head" contentEditable={false}>
                {editable && (
                    <button
                        type="button"
                        className="exam-question__handle"
                        data-drag-handle=""
                        draggable
                        aria-label={t('exam.question.drag')}
                        title={t('exam.question.drag')}
                    >
                        <GripVertical className="h-4 w-4" aria-hidden="true" />
                    </button>
                )}

                <div className="flex flex-wrap items-center gap-1.5">
                    <span className="exam-question__number" data-label={t('exam.question.label')} />
                    {editable ? (
                        editingTitle ? (
                            <form onSubmit={submitTitle} className="inline-flex items-center gap-1.5">
                                <span className="text-sm font-semibold text-vtk-muted" aria-hidden="true">·</span>
                                <input
                                    autoFocus
                                    value={titleDraft}
                                    maxLength={MAX_QUESTION_TITLE}
                                    placeholder={t('exam.question.title-placeholder')}
                                    onChange={(event) => setTitleDraft(event.target.value)}
                                    onBlur={(event) => {
                                        if (!event.currentTarget.dataset.cancelled) {
                                            submitTitle();
                                        }
                                    }}
                                    onKeyDown={handleTitleKeyDown}
                                    aria-label={t('exam.question.title-label')}
                                    className="vtk-input min-h-7! w-48 rounded-md! px-2! py-0.5! text-sm font-medium"
                                />
                            </form>
                        ) : title !== '' ? (
                            <button
                                type="button"
                                onClick={() => {
                                    setTitleDraft(title);
                                    setEditingTitle(true);
                                }}
                                title={t('exam.question.edit-title')}
                                className="m-0! inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-sm font-semibold text-vtk-ink hover:bg-vtk-paper-2"
                            >
                                <span className="text-vtk-muted" aria-hidden="true">·</span>
                                <span>{title}</span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() => {
                                    setTitleDraft('');
                                    setEditingTitle(true);
                                }}
                                className="m-0! rounded-md px-1.5 py-0.5 text-xs font-medium text-vtk-muted hover:bg-vtk-paper-2 hover:text-vtk-ink"
                            >
                                + {t('exam.question.add-title')}
                            </button>
                        )
                    ) : title !== '' && (
                        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-vtk-ink">
                            <span className="text-vtk-muted" aria-hidden="true">·</span>
                            <span>{title}</span>
                        </span>
                    )}
                </div>

                <div className="exam-question__tools">
                    {discussion && questionUid !== null && (
                        <div className="flex items-center gap-1.5">
                            <button
                                type="button"
                                aria-expanded={threadOpen}
                                onClick={() => setThreadOpen((open) => !open)}
                                className={clsx('exam-chip', threadOpen && 'exam-chip--active')}
                                aria-label={t('exam.discussion.comments', { count: comments })}
                                title={t('exam.discussion.comments', { count: comments })}
                            >
                                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                                {comments}
                            </button>
                            <button
                                type="button"
                                aria-pressed={confirmed}
                                onClick={() => void discussion.setConfirmed(questionUid, !confirmed)}
                                className={clsx('exam-chip', confirmed && 'exam-chip--active')}
                                aria-label={`${t('exam.discussion.had-this-too')}: ${t('exam.discussion.had-this-too-help', { count: confirmations })}`}
                                title={t('exam.discussion.had-this-too-help', { count: confirmations })}
                            >
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                {t('exam.discussion.had-this-too')}
                                {confirmations > 0 && <span className="tabular-nums">{confirmations}</span>}
                            </button>
                        </div>
                    )}

                    {editable && (
                        <div className="exam-question__actions">
                            <button type="button" onClick={() => move(-1)} disabled={edges.first} aria-label={t('exam.question.up')} title={t('exam.question.up')}>
                                <ArrowUp className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button type="button" onClick={() => move(1)} disabled={edges.last} aria-label={t('exam.question.down')} title={t('exam.question.down')}>
                                <ArrowDown className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button type="button" onClick={removeQuestion} aria-label={t('exam.question.delete')} title={t('exam.question.delete')}>
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                        </div>
                    )}
                </div>
            </div>

            <NodeViewContent className="exam-question__body" />

            {threadOpen && discussion && questionUid !== null && (
                <ExamQuestionThread
                    examId={discussion.examId}
                    uid={questionUid}
                    reloadKey={discussion.activity?.byQuestion[questionUid] ?? 0}
                    onChange={discussion.refresh}
                />
            )}
        </NodeViewWrapper>
    );
}
