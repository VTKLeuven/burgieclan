'use client';

import { ApiClient } from '@/actions/api';
import { Dialog } from '@/components/ui/Dialog';
import { invalidateApiCache, isErrorResponse } from '@/hooks/useApi';
import { cn } from '@/lib/utils';
import { OUTDATED_REASONS, type OutdatedReason, type OutdatedSummary } from '@/types/entities';
import { convertToOutdatedSummary } from '@/utils/convertToEntity';
import { DialogTitle } from '@headlessui/react';
import { Flag } from 'lucide-react';
import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';

/** Kept in step with DocumentOutdatedFlag::NOTE_MAX_LENGTH in the backend. */
const NOTE_MAX_LENGTH = 200;

const endpoint = (documentId: number) => `/api/documents/${documentId}/outdated_flags`;

/**
 * The red flag beside a document's name in a list or in search: enough people flagged it as
 * outdated. Only a hint there; the reasons are on the document's own page.
 */
export function OutdatedMarker({ className }: { className?: string }) {
    const { t } = useTranslation();
    const label = t('document.outdated.marker');

    return (
        <span
            className={cn('inline-flex shrink-0 items-center text-danger-text', className)}
            title={label}
        >
            <Flag className="size-3.5 fill-current" aria-hidden="true" />
            <span className="sr-only">{label}</span>
        </span>
    );
}

/**
 * "Verouderd?" on a document's page: flag it as outdated with a reason, change that reason or take
 * the flag back. From the threshold on it becomes a red flag, and hovering or focusing it shows
 * why people flagged it, never who.
 */
export default function OutdatedFlag({ documentId, disabled = false }: { documentId: number; disabled?: boolean }) {
    const { t } = useTranslation();
    const [summary, setSummary] = useState<OutdatedSummary | null>(null);
    const [dialogOpen, setDialogOpen] = useState(false);
    const panelId = useId();

    useEffect(() => {
        let cancelled = false;
        // Straight to the API rather than through useApi's cache: someone else's flag from a
        // minute ago should count.
        void ApiClient('GET', endpoint(documentId)).then((result) => {
            if (!cancelled && result && !isErrorResponse(result)) {
                setSummary(convertToOutdatedSummary(result));
            }
        });
        return () => {
            cancelled = true;
        };
    }, [documentId]);

    const mine = summary?.currentUserFlag ?? null;
    const outdated = summary?.outdated ?? false;
    const label = outdated
        ? t('document.outdated.badge')
        : mine ? t('document.outdated.flagged') : t('document.outdated.flag');

    return (
        <span className="group/outdated relative inline-flex">
            <button
                type="button"
                onClick={() => setDialogOpen(true)}
                disabled={disabled || !summary}
                aria-describedby={outdated ? panelId : undefined}
                className={cn(
                    'inline-flex h-7 items-center gap-1.5 rounded-chip border px-2 text-small transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-50',
                    outdated
                        ? 'border-danger-border bg-danger-bg font-semibold text-danger-text'
                        : 'border-border bg-surface text-fg-secondary hover:bg-surface-hover hover:text-fg',
                )}
            >
                <Flag
                    className={cn('size-4', (outdated || mine) && 'fill-current', !outdated && !mine && 'text-icon')}
                    aria-hidden="true"
                />
                {label}
            </button>

            {/* Why it is flagged, on hover or focus of the red flag. Plain text throughout: the
                notes are people's own words and are never rendered as HTML. */}
            {outdated && summary && (
                <span
                    id={panelId}
                    role="tooltip"
                    className="pointer-events-none invisible absolute left-0 top-full z-30 mt-1.5 w-72 rounded-card border border-border bg-surface p-3 text-left text-small text-fg-secondary opacity-0 shadow-dialog transition-opacity group-focus-within/outdated:visible group-focus-within/outdated:opacity-100 group-hover/outdated:visible group-hover/outdated:opacity-100"
                >
                    <span className="block font-semibold text-fg">
                        {t('document.outdated.flagged-by', { count: summary.count })}
                    </span>
                    <span className="mt-1.5 block">
                        {summary.reasons.map(({ reason, count }) => (
                            <span key={reason} className="flex justify-between gap-3">
                                <span>{t(`document.outdated.reasons.${reason}`)}</span>
                                <span className="tabular text-fg-muted">×{count}</span>
                            </span>
                        ))}
                    </span>
                    {summary.notes.length > 0 && (
                        <span className="mt-2 block border-t border-border pt-2">
                            {summary.notes.slice(0, 5).map((note, index) => (
                                <span key={index} className="block [overflow-wrap:anywhere] italic">“{note}”</span>
                            ))}
                        </span>
                    )}
                </span>
            )}

            {summary && (
                <OutdatedDialog
                    open={dialogOpen}
                    documentId={documentId}
                    summary={summary}
                    onClose={() => setDialogOpen(false)}
                    onChange={setSummary}
                />
            )}
        </span>
    );
}

function OutdatedDialog({
    open,
    documentId,
    summary,
    onClose,
    onChange,
}: {
    open: boolean;
    documentId: number;
    summary: OutdatedSummary;
    onClose: () => void;
    onChange: (summary: OutdatedSummary) => void;
}) {
    // A fresh form each time it opens, starting from the flag you have, if any.
    const [opened, setOpened] = useState(0);
    const [wasOpen, setWasOpen] = useState(open);
    if (open !== wasOpen) {
        setWasOpen(open);
        if (open) setOpened((count) => count + 1);
    }

    return (
        <Dialog isOpen={open} onClose={onClose} size="md">
            {opened > 0 && (
                <OutdatedForm key={opened} documentId={documentId} summary={summary} onClose={onClose} onChange={onChange} />
            )}
        </Dialog>
    );
}

function OutdatedForm({
    documentId,
    summary,
    onClose,
    onChange,
}: {
    documentId: number;
    summary: OutdatedSummary;
    onClose: () => void;
    onChange: (summary: OutdatedSummary) => void;
}) {
    const { t } = useTranslation();
    const id = useId();
    const mine = summary.currentUserFlag;
    const [reason, setReason] = useState<OutdatedReason | null>(mine?.reason ?? null);
    const [note, setNote] = useState(mine?.note ?? '');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const send = useCallback(async (method: 'POST' | 'DELETE', body?: unknown) => {
        setBusy(true);
        setError(null);
        try {
            const result = await ApiClient(method, endpoint(documentId), body);
            if (!result || isErrorResponse(result)) {
                const status = result && isErrorResponse(result) ? result.error.status : undefined;
                setError(t(status === 429 ? 'document.outdated.errors.rate' : 'document.outdated.errors.failed'));
                return;
            }
            // Lists show the red flag too, so what they cached is out of date now.
            invalidateApiCache();
            onChange(convertToOutdatedSummary(result));
            onClose();
        } finally {
            setBusy(false);
        }
    }, [documentId, onChange, onClose, t]);

    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (!reason) {
            setError(t('document.outdated.errors.reason'));
            return;
        }
        void send('POST', { reason, note: note.trim() || null });
    };

    return (
        <form onSubmit={submit} noValidate>
            <DialogTitle as="h2" className="m-0 pr-10 text-title-lg font-semibold text-fg">
                {t('document.outdated.title')}
            </DialogTitle>
            <p className="m-0 mt-1 text-small text-fg-muted">
                {t('document.outdated.intro', { count: summary.threshold })}
            </p>

            <fieldset className="vtk-field m-0 mt-5 border-0 p-0">
                <legend className="vtk-field-label mb-2">{t('document.outdated.reason')}</legend>
                <div className="grid gap-2">
                    {OUTDATED_REASONS.map((candidate) => (
                        <label
                            key={candidate}
                            className={cn(
                                'flex cursor-pointer items-center gap-2 rounded-card border p-3 text-body text-fg',
                                reason === candidate ? 'border-fg bg-surface-selected' : 'border-border',
                            )}
                        >
                            <input
                                type="radio"
                                name={`${id}-reason`}
                                value={candidate}
                                checked={reason === candidate}
                                onChange={() => setReason(candidate)}
                            />
                            {t(`document.outdated.reasons.${candidate}`)}
                        </label>
                    ))}
                </div>
            </fieldset>

            <div className="vtk-field mt-4">
                <label htmlFor={`${id}-note`} className="vtk-field-label">{t('document.outdated.note')}</label>
                <textarea
                    id={`${id}-note`}
                    className="vtk-textarea"
                    rows={3}
                    maxLength={NOTE_MAX_LENGTH}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder={t('document.outdated.note-placeholder')}
                />
                <span className="text-caption text-fg-muted tabular">{note.length}/{NOTE_MAX_LENGTH}</span>
            </div>

            {error && <p role="alert" className="m-0 mt-3 text-small text-danger-text">{error}</p>}

            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:items-center">
                {mine && (
                    <button type="button" className="vtk-button sm:mr-auto" disabled={busy} onClick={() => void send('DELETE')}>
                        {t('document.outdated.take-back')}
                    </button>
                )}
                <button type="button" className={cn('vtk-button', !mine && 'sm:ml-auto')} onClick={onClose}>
                    {t('document.outdated.cancel')}
                </button>
                <button type="submit" className="vtk-button vtk-button-primary" disabled={busy}>
                    {t(mine ? 'document.outdated.save' : 'document.outdated.submit')}
                </button>
            </div>
        </form>
    );
}
