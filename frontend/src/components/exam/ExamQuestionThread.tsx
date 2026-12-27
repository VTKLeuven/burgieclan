'use client'

import { ApiClient } from '@/actions/api';
import { findPastedMath } from '@/components/editor/math/latexMath';
import { useExamEditor } from '@/components/exam/ExamContext';
import { useUser } from '@/components/UserContext';
import { isErrorResponse, useApi } from '@/hooks/useApi';
import type { ExamQuestionComment } from '@/types/entities';
import { convertToExamQuestionComment } from '@/utils/convertToEntity';
import katex from 'katex';
import { useCallback, useEffect, useMemo, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { dateLocale } from '@/utils/dateLocale';

/** ExamQuestionComment::MAX_LENGTH in the backend. */
const MAX_LENGTH = 2000;

interface ExamQuestionThreadProps {
    examId: number;
    uid: string;
    /** Grows when someone else changes this thread (QuestionActivity.byQuestion). */
    reloadKey: number;
    /** After your own comment changed something: the counts in the header follow. */
    onChange: () => void;
}

/**
 * The comments on one question, below it, with a box to add one. Comments are plain text and
 * shown as such. Your own you can edit and delete; anything else goes through a moderator.
 *
 * Rendered inside the question's node view, so it is kept out of the document: contentEditable
 * off, and TipTap leaves events from its textareas and buttons alone.
 */
export default function ExamQuestionThread({ examId, uid, reloadKey, onChange }: ExamQuestionThreadProps) {
    const { t, i18n } = useTranslation();
    const { user } = useUser();
    const { request } = useApi();
    const {
        anonymous: examAnonymous,
        editable,
        onToggleAnonymous,
        getCommentDraft,
        setCommentDraft,
    } = useExamEditor();
    const anonymous = examAnonymous ?? Boolean(user?.defaultAnonymous);
    const [comments, setComments] = useState<ExamQuestionComment[] | null>(null);
    const [loadError, setLoadError] = useState(false);
    const [version, setVersion] = useState(0);
    const [localDraft, setLocalDraft] = useState('');
    const [posting, setPosting] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);

    const draft = getCommentDraft ? getCommentDraft(uid) : localDraft;
    const setDraft = useCallback((value: string) => {
        if (setCommentDraft) {
            setCommentDraft(uid, value);
        } else {
            setLocalDraft(value);
        }
    }, [setCommentDraft, uid]);

    useEffect(() => {
        let cancelled = false;
        const query = new URLSearchParams({ 'question.exam': String(examId), 'question.uid': uid, pagination: 'false' });
        request('GET', `/api/exam_question_comments?${query}`).then((data) => {
            if (cancelled) {
                return;
            }
            if (!data || isErrorResponse(data)) {
                setLoadError(true);
                return;
            }
            const members = (data as { 'hydra:member'?: unknown[] })['hydra:member'] ?? [];
            setLoadError(false);
            setComments(members.map(convertToExamQuestionComment));
        });
        return () => { cancelled = true; };
    }, [examId, uid, request, version, reloadKey]);

    /** Runs a change, then reloads the thread and the counts. Returns an error message on failure. */
    const change = useCallback(async (method: string, endpoint: string, body?: unknown): Promise<string | null> => {
        const result = await ApiClient(method, endpoint, body);
        if (isErrorResponse(result)) {
            return t(result.error.status === 429 ? 'exam.discussion.rate-limited' : 'exam.discussion.error');
        }
        setVersion((current) => current + 1);
        onChange();
        return null;
    }, [onChange, t]);

    const submit = async (event?: FormEvent) => {
        event?.preventDefault();
        if (draft.trim() === '' || posting) {
            return;
        }
        setPosting(true);
        setProblem(null);
        const error = await change('POST', '/api/exam_question_comments', {
            exam: `/api/exams/${examId}`,
            questionUid: uid,
            content: draft,
            anonymous,
        });
        setPosting(false);
        if (error) {
            setProblem(error);
        } else {
            setDraft('');
        }
    };

    const submitOnModEnter = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            void submit();
        }
    };

    const currentYear = new Date().getFullYear();
    const formatDate = (date?: Date) => date?.toLocaleString(dateLocale(i18n.language), {
        day: 'numeric',
        month: 'short',
        ...(date.getFullYear() !== currentYear ? { year: 'numeric' } : {}),
        hour: '2-digit',
        minute: '2-digit',
    });

    return (
        <div
            className={`exam-question__thread${!comments || comments.length === 0 ? ' print:hidden!' : ''}`}
            contentEditable={false}
        >
            {comments === null && !loadError && (
                <p className="vtk-help m-0 print:hidden">{t('exam.discussion.loading')}</p>
            )}
            {loadError && (
                <div className="flex flex-wrap items-center gap-2 print:hidden" role="alert">
                    <p className="vtk-error-text m-0">{t('exam.discussion.error')}</p>
                    <button
                        type="button"
                        className="vtk-button vtk-button-sm m-0! px-2.5!"
                        onClick={() => {
                            setLoadError(false);
                            setVersion((current) => current + 1);
                        }}
                    >
                        {t('exam.discussion.retry')}
                    </button>
                </div>
            )}
            {comments?.length === 0 && <p className="vtk-help m-0 print:hidden">{t('exam.discussion.empty')}</p>}
            {comments && comments.length > 0 && (
                <ul className="m-0 grid list-none gap-3 p-0">
                    {comments.map((comment) => (
                        <ThreadComment
                            key={comment.id}
                            comment={comment}
                            date={formatDate(comment.createdAt)}
                            onSave={(content) => change('PATCH', `/api/exam_question_comments/${comment.id}`, { content })}
                            onDelete={() => change('DELETE', `/api/exam_question_comments/${comment.id}`)}
                        />
                    ))}
                </ul>
            )}

            <form onSubmit={submit} className="grid gap-2 print:hidden">
                <textarea
                    value={draft}
                    maxLength={MAX_LENGTH}
                    rows={2}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={submitOnModEnter}
                    placeholder={t('exam.discussion.placeholder')}
                    aria-label={t('exam.discussion.new')}
                    className="vtk-input min-h-16 text-sm"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="grid gap-0.5">
                        {!editable && user && onToggleAnonymous ? (
                            <label className="inline-flex cursor-pointer items-center gap-2 text-caption text-fg-secondary">
                                <input
                                    type="checkbox"
                                    className="size-3.5 accent-[var(--color-primary)]"
                                    checked={anonymous}
                                    onChange={(event) => onToggleAnonymous(event.target.checked)}
                                />
                                <span>{t('exam.discussion.comment-anonymously')}</span>
                            </label>
                        ) : (
                            <span className="vtk-help">
                                {anonymous ? t('exam.discussion.as-anonymous') : t('exam.discussion.as-named')}
                            </span>
                        )}
                        <span className="vtk-help">{t('exam.discussion.hint')}</span>
                    </div>
                    <button type="submit" className="vtk-button vtk-button-sm" disabled={posting || draft.trim() === ''}>
                        {t('exam.discussion.post')}
                    </button>
                </div>
                {problem && <p className="vtk-error-text m-0" role="alert">{problem}</p>}
            </form>
        </div>
    );
}

function ThreadComment({ comment, date, onSave, onDelete }: {
    comment: ExamQuestionComment;
    date?: string;
    onSave: (content: string) => Promise<string | null>;
    onDelete: () => Promise<string | null>;
}) {
    const { t } = useTranslation();
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(comment.content);
    const [confirmingDelete, setConfirmingDelete] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const renderedContent = useMemo(() => renderCommentMath(comment.content), [comment.content]);

    const cancelEdit = () => {
        setDraft(comment.content);
        setError(null);
        setEditing(false);
    };

    const save = async (event?: FormEvent) => {
        event?.preventDefault();
        if (draft.trim() === '' || busy) {
            return;
        }
        setBusy(true);
        setError(null);
        const failure = await onSave(draft);
        if (failure) {
            setError(failure);
        } else {
            setEditing(false);
        }
        setBusy(false);
    };

    const handleEditKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            void save();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            cancelEdit();
        }
    };

    return (
        <li className="grid gap-1">
            <p className="m-0 text-caption text-fg-muted">
                <span className="font-semibold text-fg">{comment.authorName}</span>
                {comment.mine && ` (${t('exam.you')})`}
                {date && ` · ${date}`}
            </p>

            {editing ? (
                <form onSubmit={save} className="grid gap-2">
                    <textarea
                        autoFocus
                        value={draft}
                        maxLength={MAX_LENGTH}
                        rows={2}
                        onChange={(event) => setDraft(event.target.value)}
                        onKeyDown={handleEditKeyDown}
                        aria-label={t('exam.discussion.edit')}
                        className="vtk-input min-h-16 text-sm"
                    />
                    <div className="flex gap-2">
                        <button type="submit" className="vtk-button vtk-button-sm" disabled={busy || draft.trim() === ''}>
                            {t('exam.discussion.save')}
                        </button>
                        <button type="button" className="vtk-button vtk-button-sm vtk-button-ghost" onClick={cancelEdit}>
                            {t('exam.cancel')}
                        </button>
                    </div>
                </form>
            ) : (
                <p className="m-0 whitespace-pre-wrap break-words text-body text-fg-secondary">{renderedContent}</p>
            )}

            {error && <p className="vtk-error-text m-0" role="alert">{error}</p>}

            {comment.mine && !editing && (
                <div className="flex flex-wrap items-center gap-3 text-caption print:hidden">
                    {confirmingDelete ? (
                        <>
                            <span className="text-fg-muted">{t('exam.discussion.delete-confirm')}</span>
                            <button type="button" className="exam-thread__link text-danger-text" disabled={busy} onClick={async () => {
                                setBusy(true);
                                setError(null);
                                const failure = await onDelete();
                                if (failure) {
                                    setError(failure);
                                }
                                setBusy(false);
                            }}>
                                {t('exam.discussion.delete')}
                            </button>
                            <button type="button" className="exam-thread__link" onClick={() => setConfirmingDelete(false)}>
                                {t('exam.cancel')}
                            </button>
                        </>
                    ) : (
                        <>
                            <button
                                type="button"
                                className="exam-thread__link"
                                onClick={() => {
                                    setDraft(comment.content);
                                    setError(null);
                                    setEditing(true);
                                }}
                            >
                                {t('exam.discussion.edit')}
                            </button>
                            <button type="button" className="exam-thread__link" onClick={() => setConfirmingDelete(true)}>
                                {t('exam.discussion.delete')}
                            </button>
                        </>
                    )}
                </div>
            )}
        </li>
    );
}

/**
 * Renders `$…$` and `$$…$$` formulas in a plain-text comment with KaTeX, while leaving the
 * surrounding text as plain React strings so arbitrary HTML is never interpreted.
 */
export function renderCommentMath(text: string): ReactNode {
    if (!text.includes('$')) {
        return text;
    }
    const matches = findPastedMath(text);
    if (matches.length === 0) {
        return text;
    }
    const parts: ReactNode[] = [];
    let last = 0;
    matches.forEach((match, index) => {
        if (match.index > last) {
            parts.push(text.slice(last, match.index));
        }
        const html = katex.renderToString(match.data.latex, {
            throwOnError: false,
            displayMode: match.data.display,
        });
        parts.push(
            <span
                key={index}
                className={match.data.display ? 'my-1 block overflow-x-auto' : undefined}
                dangerouslySetInnerHTML={{ __html: html }}
            />,
        );
        last = match.index + match.text.length;
    });
    if (last < text.length) {
        parts.push(text.slice(last));
    }
    return parts;
}
