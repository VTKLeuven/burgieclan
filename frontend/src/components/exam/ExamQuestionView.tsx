'use client'

import { useExamEditor } from '@/components/exam/ExamContext';
import {
    findNeighborInSitting,
    isQuestionEmpty,
    MAX_QUESTION_TITLE,
    questionNumberAt,
} from '@/components/exam/ExamQuestion';
import ExamQuestionThread from '@/components/exam/ExamQuestionThread';
import { useQuestionDrag } from '@/components/exam/useQuestionDrag';
import { useToast } from '@/components/ui/Toast';
import { NodeViewContent, NodeViewWrapper, useEditorState, type ReactNodeViewProps } from '@tiptap/react';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, CalendarMinus, CalendarPlus, Check, GripVertical, Link2, MessageSquare, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * How a question looks in the editor: a header with its number, the days it came up on and,
 * while editing, handles to move or delete it; below it the question itself.
 *
 * Filtered to one day, the header leaves that day out (every question shown has it) and lists
 * only the other days. There the bin only takes the question off that day; deleting it from the
 * whole exam is done in the view of all questions.
 *
 * The number is not stored anywhere: a CSS counter over the questions draws it (the label comes
 * from data-label), so it follows every reorder.
 *
 * Each question carries the anchor `q-{id}`, its permanent id, so a link such as a search result
 * can point at it: /course/{id}/exams/{examId}#q-{id}.
 *
 * The footer also counts the comments, which open below the question, lets you say you had
 * this question too, and lets you copy a direct link to the question. All work on a locked
 * exam and on the stored copy as well.
 */
export default function ExamQuestionView({ node, editor, getPos, deleteNode }: ReactNodeViewProps) {
    const { t } = useTranslation();
    const { showToast } = useToast();
    const {
        sittings,
        activeSittingId,
        editable,
        suppressAnchors,
        discussion,
        requestQuestionDelete,
        isThreadOpen,
        toggleThread,
    } = useExamEditor();
    const [localThreadOpen, setLocalThreadOpen] = useState(false);
    const [editingTitle, setEditingTitle] = useState(false);
    const [titleDraft, setTitleDraft] = useState('');
    const [sittingsMenuOpen, setSittingsMenuOpen] = useState(false);
    const [menuAlignRight, setMenuAlignRight] = useState(false);
    const [copied, setCopied] = useState(false);
    const titleTriggerRef = useRef<HTMLButtonElement>(null);
    const sittingsMenuRef = useRef<HTMLDivElement>(null);
    const sittingsTriggerRef = useRef<HTMLButtonElement>(null);
    const copyTimerRef = useRef<number | null>(null);

    const title = typeof node.attrs.title === 'string' ? node.attrs.title.trim() : '';
    const marked: string[] = Array.isArray(node.attrs.sittings) ? node.attrs.sittings : [];
    // In the order of the days bar. Days removed since stay in the attribute until someone edits
    // it, and the day filtered to goes without saying; both are left out.
    const shownDays = sittings.filter((sitting) => marked.includes(sitting.id) && sitting.id !== activeSittingId);
    const activeSitting = sittings.find((sitting) => sitting.id === activeSittingId) ?? null;
    const hiddenByFilter = activeSittingId !== null && !marked.includes(activeSittingId);
    const sittingsMenuVisible = sittingsMenuOpen && editable && sittings.length > 0 && !hiddenByFilter;

    useEffect(() => () => {
        if (copyTimerRef.current !== null) {
            window.clearTimeout(copyTimerRef.current);
        }
    }, []);

    useEffect(() => {
        if (!sittingsMenuVisible) {
            return;
        }
        const firstItem = sittingsMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitemcheckbox"]');
        firstItem?.focus();

        const onPointerDown = (event: MouseEvent) => {
            if (sittingsMenuRef.current && !sittingsMenuRef.current.contains(event.target as Node)) {
                setSittingsMenuOpen(false);
            }
        };
        const onKeyDown = (event: globalThis.KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                setSittingsMenuOpen(false);
                sittingsTriggerRef.current?.focus();
            }
        };
        document.addEventListener('mousedown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onPointerDown);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [sittingsMenuVisible]);

    const toggleSittingsMenu = () => {
        if (sittingsMenuVisible) {
            setSittingsMenuOpen(false);
            return;
        }
        if (sittingsTriggerRef.current) {
            const rect = sittingsTriggerRef.current.getBoundingClientRect();
            const container = sittingsTriggerRef.current.closest('.editor-container');
            const rightBound = Math.min(
                window.innerWidth - 16,
                container ? container.getBoundingClientRect().right - 8 : window.innerWidth - 16,
            );
            setMenuAlignRight(rect.left + 192 > rightBound);
        }
        setSittingsMenuOpen(true);
    };

    const handleSittingsMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const items = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemcheckbox"]'),
        );
        if (items.length === 0) {
            return;
        }
        const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            event.stopPropagation();
            const nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
            items[nextIndex]?.focus();
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            event.stopPropagation();
            const nextIndex = currentIndex <= 0 ? items.length - 1 : currentIndex - 1;
            items[nextIndex]?.focus();
        } else if (event.key === 'Home') {
            event.preventDefault();
            event.stopPropagation();
            items[0]?.focus();
        } else if (event.key === 'End') {
            event.preventDefault();
            event.stopPropagation();
            items[items.length - 1]?.focus();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            setSittingsMenuOpen(false);
            sittingsTriggerRef.current?.focus();
        }
    };

    const position = () => {
        const pos = getPos();
        return typeof pos === 'number' ? pos : null;
    };

    const restoreTitleFocus = () => {
        window.requestAnimationFrame(() => titleTriggerRef.current?.focus());
    };

    const submitTitle = (event?: FormEvent) => {
        event?.preventDefault();
        const pos = position();
        if (pos !== null) {
            editor.commands.setExamQuestionTitle(pos, titleDraft);
        }
        setEditingTitle(false);
        if (event) {
            restoreTitleFocus();
        }
    };

    const handleTitleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.currentTarget.dataset.cancelled = 'true';
            setEditingTitle(false);
            restoreTitleFocus();
        }
    };

    const toggleSitting = (sittingId: string) => {
        const pos = position();
        if (pos !== null) {
            editor.commands.toggleExamQuestionSitting(pos, sittingId);
            if (sittingId === activeSittingId && marked.includes(sittingId)) {
                setSittingsMenuOpen(false);
            }
        }
    };

    const removeFromDay = () => {
        const pos = position();
        if (activeSitting !== null && pos !== null) {
            const label = activeSitting.label;
            editor.commands.toggleExamQuestionSitting(pos, activeSitting.id);
            window.requestAnimationFrame(() => editor.commands.focus());
            showToast(t('exam.question.removed-from-day', { label }), 'success', {
                action: {
                    label: t('exam.editor.undo'),
                    onClick: () => editor.chain().focus().undo().run(),
                },
            });
        }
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

    const uid: unknown = node.attrs.id;
    const questionUid = typeof uid === 'string' ? uid : null;
    const threadOpen = questionUid !== null && isThreadOpen ? isThreadOpen(questionUid) : localThreadOpen;
    const handleToggleThread = () => {
        if (questionUid !== null && toggleThread) {
            toggleThread(questionUid);
        } else {
            setLocalThreadOpen((open) => !open);
        }
    };

    const move = (direction: -1 | 1) => {
        const pos = position();
        if (pos !== null && editor.commands.moveExamQuestion(pos, direction, activeSittingId) && questionUid !== null) {
            window.requestAnimationFrame(() => {
                const wrapper = document.getElementById(`q-${questionUid}`);
                if (!wrapper) {
                    return;
                }
                const same = wrapper.querySelector<HTMLButtonElement>(`[data-move="${direction}"]`);
                if (same && !same.disabled) {
                    same.focus();
                    return;
                }
                const opposite = wrapper.querySelector<HTMLButtonElement>(`[data-move="${-direction}"]`);
                if (opposite && !opposite.disabled) {
                    opposite.focus();
                }
            });
        }
    };

    const startDrag = useQuestionDrag({ editor, getPos, activeSittingId, editable });

    const stats = questionUid !== null ? discussion?.stats[questionUid] : undefined;
    const comments = stats?.comments ?? 0;
    const confirmations = stats?.confirmations ?? 0;
    const confirmed = stats?.confirmed ?? false;

    const copyQuestionLink = async () => {
        if (questionUid === null) {
            return;
        }
        const url = `${window.location.origin}${window.location.pathname}#q-${encodeURIComponent(questionUid)}`;
        let ok = false;
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(url);
                ok = true;
            }
        } catch {
            // Fall back to execCommand below when Clipboard API is unavailable or blocked.
        }
        if (!ok) {
            try {
                const textarea = document.createElement('textarea');
                textarea.value = url;
                textarea.setAttribute('readonly', '');
                textarea.style.position = 'fixed';
                textarea.style.opacity = '0';
                document.body.appendChild(textarea);
                textarea.select();
                ok = document.execCommand('copy');
                document.body.removeChild(textarea);
            } catch {
                ok = false;
            }
        }
        if (ok) {
            setCopied(true);
            if (copyTimerRef.current !== null) {
                window.clearTimeout(copyTimerRef.current);
            }
            copyTimerRef.current = window.setTimeout(() => {
                setCopied(false);
                copyTimerRef.current = null;
            }, 1500);
            showToast(t('exam.question.link-copied'), 'success');
        }
    };

    const handleDelete = () => {
        if (isQuestionEmpty(node) && comments === 0 && confirmations === 0) {
            deleteNode();
            return;
        }
        const pos = position();
        if (requestQuestionDelete && pos !== null) {
            requestQuestionDelete({
                uid: questionUid,
                pos,
                number: questionNumberAt(editor.state.doc, pos),
                title,
                comments,
                confirmations,
            });
            return;
        }
        deleteNode();
    };

    return (
        <NodeViewWrapper
            className={clsx('exam-question__inner', hiddenByFilter && 'exam-question__inner--hidden')}
            id={!suppressAnchors && questionUid !== null ? `q-${questionUid}` : undefined}
        >
            <div className="exam-question__head" contentEditable={false}>
                {editable && (
                    <button
                        type="button"
                        tabIndex={-1}
                        className="exam-question__handle inline-flex min-h-8 min-w-8 touch-none items-center justify-center disabled:pointer-events-none disabled:opacity-40 sm:min-h-7 sm:min-w-7 print:hidden"
                        disabled={edges.first && edges.last}
                        onPointerDown={startDrag}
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
                            <form onSubmit={submitTitle} className="inline-flex max-w-full items-center gap-1.5">
                                <span className="text-body font-semibold text-fg-muted" aria-hidden="true">·</span>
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
                                    className="vtk-input min-h-7! w-48 max-w-full rounded-md! px-2! py-0.5! text-body font-medium sm:w-72"
                                />
                            </form>
                        ) : title !== '' ? (
                            <button
                                ref={titleTriggerRef}
                                type="button"
                                onClick={() => {
                                    setTitleDraft(title);
                                    setEditingTitle(true);
                                }}
                                title={t('exam.question.edit-title')}
                                className="m-0! inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-body font-semibold text-fg hover:bg-surface-hover print:p-0!"
                            >
                                <span className="text-fg-muted" aria-hidden="true">·</span>
                                <span>{title}</span>
                            </button>
                        ) : (
                            <button
                                ref={titleTriggerRef}
                                type="button"
                                onClick={() => {
                                    setTitleDraft('');
                                    setEditingTitle(true);
                                }}
                                className="m-0! rounded-md px-1.5 py-0.5 text-caption font-medium text-fg-muted hover:bg-surface-hover hover:text-fg print:hidden"
                            >
                                + {t('exam.question.add-title')}
                            </button>
                        )
                    ) : title !== '' && (
                        <span className="inline-flex items-center gap-1.5 text-body font-semibold text-fg">
                            <span className="text-fg-muted" aria-hidden="true">·</span>
                            <span>{title}</span>
                        </span>
                    )}
                    {shownDays.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('exam.question.sittings')}>
                            {shownDays.map((sitting) => (
                                <span key={sitting.id} className="exam-chip exam-chip--day">{sitting.label}</span>
                            ))}
                        </div>
                    )}
                    {editable && sittings.length > 0 && (
                        <div ref={sittingsMenuRef} className="relative inline-flex print:hidden">
                            <button
                                ref={sittingsTriggerRef}
                                type="button"
                                aria-haspopup="menu"
                                aria-expanded={sittingsMenuVisible}
                                onClick={toggleSittingsMenu}
                                title={t('exam.question.edit-sittings')}
                                aria-label={t('exam.question.edit-sittings')}
                                className={clsx(
                                    'exam-chip',
                                    sittingsMenuVisible && 'exam-chip--active',
                                )}
                            >
                                <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{t('exam.question.tag-day')}</span>
                            </button>
                            {sittingsMenuVisible && (
                                <div
                                    role="menu"
                                    aria-label={t('exam.question.sittings')}
                                    onKeyDown={handleSittingsMenuKeyDown}
                                    className={clsx(
                                        'absolute top-full z-20 mt-1 min-w-44 max-w-[calc(100vw-2rem)] rounded-card border border-border-raised bg-surface-raised p-1.5 shadow-popover',
                                        menuAlignRight ? 'right-0' : 'left-0',
                                    )}
                                >
                                    {sittings.map((sitting) => {
                                        const checked = marked.includes(sitting.id);
                                        return (
                                            <button
                                                key={sitting.id}
                                                type="button"
                                                role="menuitemcheckbox"
                                                aria-checked={checked}
                                                onClick={() => toggleSitting(sitting.id)}
                                                className="m-0! flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-small text-fg hover:bg-surface-hover"
                                            >
                                                <span
                                                    className={clsx(
                                                        'flex size-4 shrink-0 items-center justify-center rounded border',
                                                        checked
                                                            ? 'border-primary bg-primary text-on-primary'
                                                            : 'border-border-raised bg-surface',
                                                    )}
                                                    aria-hidden="true"
                                                >
                                                    {checked && <Check className="h-3 w-3" />}
                                                </span>
                                                <span className="truncate">{sitting.label}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {editable && (
                    <div className="exam-question__tools print:hidden">
                        <div className="exam-question__actions">
                            <button
                                type="button"
                                data-move="-1"
                                onClick={() => move(-1)}
                                disabled={edges.first}
                                aria-label={t('exam.question.up')}
                                title={t('exam.question.up')}
                                className="inline-flex min-h-8 min-w-8 items-center justify-center sm:min-h-7 sm:min-w-7"
                            >
                                <ArrowUp className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                                type="button"
                                data-move="1"
                                onClick={() => move(1)}
                                disabled={edges.last}
                                aria-label={t('exam.question.down')}
                                title={t('exam.question.down')}
                                className="inline-flex min-h-8 min-w-8 items-center justify-center sm:min-h-7 sm:min-w-7"
                            >
                                <ArrowDown className="h-4 w-4" aria-hidden="true" />
                            </button>
                            {activeSitting !== null ? (
                                <button
                                    type="button"
                                    onClick={removeFromDay}
                                    aria-label={t('exam.question.remove-from-day', { label: activeSitting.label })}
                                    title={t('exam.question.remove-from-day', { label: activeSitting.label })}
                                    className="inline-flex min-h-8 min-w-8 items-center justify-center sm:min-h-7 sm:min-w-7"
                                >
                                    <CalendarMinus className="h-4 w-4" aria-hidden="true" />
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={handleDelete}
                                    aria-label={t('exam.question.delete')}
                                    title={t('exam.question.delete')}
                                    className="inline-flex min-h-8 min-w-8 items-center justify-center sm:min-h-7 sm:min-w-7"
                                >
                                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                                </button>
                            )}
                        </div>
                    </div>
                )}
            </div>

            <NodeViewContent className="exam-question__body" />

            {questionUid !== null && (
                <div className="exam-question__foot print:hidden" contentEditable={false}>
                    {discussion && (
                        <>
                            <button
                                type="button"
                                aria-pressed={confirmed}
                                onClick={() => void discussion.setConfirmed(questionUid, !confirmed)}
                                className={clsx('exam-chip', confirmed && 'exam-chip--active')}
                                aria-label={`${t('exam.discussion.had-this-too')}: ${t('exam.discussion.had-this-too-help', { count: confirmations })}`}
                                title={t('exam.discussion.had-this-too-help', { count: confirmations })}
                            >
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{t('exam.discussion.had-this-too')}</span>
                                {confirmations > 0 && <span className="tabular-nums">{confirmations}</span>}
                            </button>
                            <button
                                type="button"
                                aria-expanded={threadOpen}
                                onClick={handleToggleThread}
                                className={clsx(
                                    'exam-chip',
                                    threadOpen && 'exam-chip--active',
                                    !threadOpen && comments > 0 && 'border-border-field! font-semibold! text-fg!',
                                )}
                                aria-label={t('exam.discussion.comments', { count: comments })}
                                title={t('exam.discussion.comments', { count: comments })}
                            >
                                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                                <span className="tabular-nums">{t('exam.discussion.comments', { count: comments })}</span>
                            </button>
                        </>
                    )}
                    <button
                        type="button"
                        onClick={() => void copyQuestionLink()}
                        aria-label={t('exam.question.copy-link')}
                        title={t('exam.question.copy-link')}
                        className={clsx('exam-chip ml-auto!', copied && 'exam-chip--active')}
                    >
                        {copied ? (
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                    </button>
                </div>
            )}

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
