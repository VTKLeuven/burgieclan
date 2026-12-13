'use client'

import { MAX_SITTING_LABEL } from '@/components/exam/useSittings';
import type { ExamSitting } from '@/types/entities';
import clsx from 'clsx';
import { CalendarDays, Pencil, Plus, X } from 'lucide-react';
import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';

interface SittingsBarProps {
    sittings: ExamSitting[];
    editable: boolean;
    activeSittingId?: string | null;
    countsBySitting?: Record<string, number>;
    totalQuestions?: number;
    onSelect?: (id: string | null) => void;
    onAdd?: (label: string) => void;
    onRename?: (id: string, label: string) => void;
    onRemove?: (id: string) => void;
}

/**
 * The days an exam was given on ("ma 20 jan", "mondeling dag 2"). Students add them here, mark on
 * each question which days it came up, and can select a day to view only that sitting's questions
 * numbered from 1.
 */
export default function SittingsBar({
    sittings,
    editable,
    activeSittingId = null,
    countsBySitting,
    totalQuestions,
    onSelect,
    onAdd,
    onRename,
    onRemove,
}: SittingsBarProps) {
    const { t } = useTranslation();
    const [adding, setAdding] = useState(false);
    const [draft, setDraft] = useState('');
    const [editing, setEditing] = useState<string | null>(null);
    const [editDraft, setEditDraft] = useState('');

    if (!editable && sittings.length === 0) {
        return null;
    }

    const submitNew = (event: FormEvent) => {
        event.preventDefault();
        if (draft.trim() !== '') {
            onAdd?.(draft);
        }
        setDraft('');
        setAdding(false);
    };

    const submitRename = (event?: FormEvent) => {
        event?.preventDefault();
        if (editing && editDraft.trim() !== '') {
            onRename?.(editing, editDraft);
        }
        setEditing(null);
    };

    const cancelOnEscape = (cancel: () => void) => (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.currentTarget.dataset.cancelled = 'true';
            cancel();
        }
    };

    return (
        <div className="flex flex-wrap items-center gap-2 print:hidden" role="group" aria-label={t('exam.sittings.title')}>
            <span className="vtk-label mr-1 inline-flex items-center gap-1.5">
                <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                {t('exam.sittings.title')}
            </span>

            {sittings.length > 0 && (
                <button
                    type="button"
                    aria-pressed={activeSittingId === null}
                    onClick={() => onSelect?.(null)}
                    className={clsx(
                        'exam-chip h-auto! min-h-8 gap-1.5! px-2.5! sm:min-h-7',
                        activeSittingId === null ? 'exam-chip--active' : 'exam-chip--day',
                    )}
                >
                    <span>{t('exam.sittings.all')}</span>
                    {totalQuestions !== undefined && (
                        <span className="tabular-nums opacity-75">{totalQuestions}</span>
                    )}
                </button>
            )}

            {sittings.map((sitting) => {
                const active = activeSittingId === sitting.id;
                const count = countsBySitting !== undefined ? (countsBySitting[sitting.id] ?? 0) : undefined;
                return editing === sitting.id ? (
                    <form key={sitting.id} onSubmit={submitRename} className="inline-flex">
                        <input
                            autoFocus
                            value={editDraft}
                            maxLength={MAX_SITTING_LABEL}
                            onChange={(event) => setEditDraft(event.target.value)}
                            onBlur={(event) => {
                                if (!event.currentTarget.dataset.cancelled) {
                                    submitRename();
                                }
                            }}
                            onKeyDown={cancelOnEscape(() => setEditing(null))}
                            aria-label={t('exam.sittings.rename', { label: sitting.label })}
                            className="vtk-input h-8! w-40 text-small"
                        />
                    </form>
                ) : (
                    <span
                        key={sitting.id}
                        className={clsx(
                            'exam-chip h-auto! min-h-8 gap-1.5! px-2.5! sm:min-h-7',
                            active ? 'exam-chip--active' : 'exam-chip--day',
                        )}
                    >
                        <button
                            type="button"
                            aria-pressed={active}
                            onClick={() => onSelect?.(active ? null : sitting.id)}
                            className="inline-flex min-h-8 items-center gap-1.5 sm:min-h-7"
                        >
                            <span>{sitting.label}</span>
                            {count !== undefined && (
                                <span className="tabular-nums opacity-75">{count}</span>
                            )}
                        </button>
                        {editable && (
                            <>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setEditing(sitting.id);
                                        setEditDraft(sitting.label);
                                    }}
                                    aria-label={t('exam.sittings.rename', { label: sitting.label })}
                                    title={t('exam.sittings.rename', { label: sitting.label })}
                                    className="ml-0.5 inline-flex size-7 items-center justify-center rounded-full opacity-70 hover:opacity-100 sm:size-6"
                                >
                                    <Pencil className="h-3 w-3" aria-hidden="true" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => onRemove?.(sitting.id)}
                                    aria-label={t('exam.sittings.remove', { label: sitting.label })}
                                    title={t('exam.sittings.remove', { label: sitting.label })}
                                    className="-mr-1.5 ml-0.5 inline-flex size-7 items-center justify-center rounded-full opacity-70 hover:opacity-100 sm:size-6"
                                >
                                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                            </>
                        )}
                    </span>
                );
            })}

            {editable && (adding ? (
                <form onSubmit={submitNew} className="inline-flex max-w-full flex-wrap items-center gap-1.5">
                    <input
                        autoFocus
                        value={draft}
                        maxLength={MAX_SITTING_LABEL}
                        placeholder={t('exam.sittings.placeholder')}
                        onChange={(event) => setDraft(event.target.value)}
                        onKeyDown={cancelOnEscape(() => setAdding(false))}
                        aria-label={t('exam.sittings.new')}
                        className="vtk-input h-8! w-44 max-w-full text-small sm:w-48"
                    />
                    <button type="submit" className="vtk-button vtk-button-sm" disabled={draft.trim() === ''}>
                        {t('exam.sittings.add')}
                    </button>
                    <button type="button" className="vtk-button vtk-button-sm vtk-button-ghost" onClick={() => setAdding(false)}>
                        {t('exam.cancel')}
                    </button>
                </form>
            ) : (
                <button type="button" className="vtk-button vtk-button-sm vtk-button-ghost" onClick={() => setAdding(true)}>
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    {sittings.length === 0 ? t('exam.sittings.add-first') : t('exam.sittings.add')}
                </button>
            ))}
        </div>
    );
}
