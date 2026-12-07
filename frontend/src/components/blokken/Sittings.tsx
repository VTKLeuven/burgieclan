'use client';

import { useToast } from '@/components/ui/Toast';
import { ChevronRight, LockKeyhole, Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { deleteStudySitting, messageFor, shortenStudySitting } from './api';
import { Card, CardTitle, Confirm, Hint, SectionHeading, Sheet } from './Art';
import { buildingName } from './lib/buildings';
import { brussels, formatSpan, formatTime, intlLocale, shortDay, t } from './lib/lang';
import type { AppStudySitting } from './lib/vtkContract';

/**
 * Every time someone sat down: the timeline of a day or a week, as in YeolPumTa, and the list to
 * shorten or delete an earlier one. Ported from `BlokSessies.tsx`.
 */

export type TimelineSitting = { startedAt: string; endedAt: string | null; seconds: number };

/** A block per sitting on a bar of 24 hours, a bar per day. */
export function Timeline({ title, days, sittings }: { title: string; days: string[]; sittings: TimelineSitting[] }) {
    if (sittings.length === 0) return null;
    const now = new Date().toISOString();
    const weekday = new Intl.DateTimeFormat(intlLocale(), { timeZone: 'UTC', weekday: 'short' });
    const blocks = sittings.map((sitting) => {
        const start = brussels(sitting.startedAt);
        const span = (new Date(sitting.endedAt ?? now).getTime() - new Date(sitting.startedAt).getTime()) / 60_000;
        return { date: start.date, from: start.minutes, to: Math.min(1440, start.minutes + Math.max(span, 4)), open: !sitting.endedAt };
    });
    const single = days.length === 1;
    return (
        <Card>
            <CardTitle className="mb-3">{title}</CardTitle>
            <div className="grid gap-1.5">
                {days.map((day) => (
                    <div key={day} className="flex items-center gap-2">
                        {single ? null : <span className="w-8 shrink-0 text-caption text-fg-muted">{weekday.format(new Date(`${day}T12:00:00Z`)).replace('.', '')}</span>}
                        <div className={`relative flex-1 overflow-hidden rounded-md bg-surface-muted ${single ? 'h-10' : 'h-5'}`}>
                            {[6, 12, 18].map((hour) => (
                                <span key={hour} className="absolute inset-y-0 w-px bg-border" style={{ left: `${(hour / 24) * 100}%` }} />
                            ))}
                            {blocks
                                .filter((block) => block.date === day)
                                .map((block, index) => (
                                    <span
                                        key={index}
                                        className={`absolute inset-y-0 rounded-[3px] ${block.open ? 'bg-vtk-yellow' : 'bg-primary'}`}
                                        style={{ left: `${(block.from / 1440) * 100}%`, width: `${((block.to - block.from) / 1440) * 100}%` }}
                                    />
                                ))}
                        </div>
                    </div>
                ))}
            </div>
            <div className={`mt-1 flex justify-between ${single ? '' : 'pl-10'}`} aria-hidden="true">
                {[0, 6, 12, 18, 24].map((hour) => (
                    <span key={hour} className="text-caption text-fg-muted">
                        {t(`${hour}u`, `${hour}h`)}
                    </span>
                ))}
            </div>
        </Card>
    );
}

/** "14:05 - 16:30", or "since 14:05" while it runs. */
function rangeLine(sitting: { startedAt: string; endedAt: string | null }): string {
    if (!sitting.endedAt) return t(`Sinds ${formatTime(sitting.startedAt)}`, `Since ${formatTime(sitting.startedAt)}`);
    return `${formatTime(sitting.startedAt)} - ${formatTime(sitting.endedAt)}`;
}

/** Every sitting, per day. Click a finished one to shorten or delete it; a running one you stop first. */
export function SittingList({ sittings, onChanged }: { sittings: AppStudySitting[]; onChanged: () => void }) {
    const [open, setOpen] = useState<AppStudySitting | null>(null);
    const shown = sittings.filter((sitting) => sitting.seconds > 0 || !sitting.endedAt);
    if (shown.length === 0) return null;
    const days = [...new Set(shown.map((sitting) => brussels(sitting.startedAt).date))].reverse();
    return (
        <div className="grid gap-2">
            <SectionHeading>{t('Elke keer', 'Every session')}</SectionHeading>
            {days.map((day) => (
                <div key={day} className="grid gap-1.5">
                    {days.length > 1 ? <span className="text-small font-semibold text-fg-secondary">{shortDay(day)}</span> : null}
                    <div className="vtk-list">
                        {shown
                            .filter((sitting) => brussels(sitting.startedAt).date === day)
                            .reverse()
                            .map((sitting) => {
                                const what = [sitting.subject, sitting.building ? buildingName(sitting.building) : null].filter(Boolean).join(', ');
                                return (
                                    <button
                                        key={sitting.id}
                                        type="button"
                                        disabled={!sitting.endedAt}
                                        title={sitting.endedAt ? t('Inkorten of verwijderen', 'Shorten or delete') : undefined}
                                        onClick={() => setOpen(sitting)}
                                        className="vtk-list-row vtk-list-row-hover w-full text-left disabled:cursor-default"
                                    >
                                        <span className="min-w-0 flex-1">
                                            <span className="block text-body font-semibold text-fg">{rangeLine(sitting)}</span>
                                            {what ? <span className="block truncate text-small text-fg-muted">{what}</span> : null}
                                        </span>
                                        {sitting.lockedSeconds > 0 ? <LockKeyhole className="size-3.5 text-success-text" aria-label={t('Met slot', 'Locked')} /> : null}
                                        <span className="text-small font-semibold tabular-nums text-fg-secondary">{formatSpan(sitting.seconds)}</span>
                                        {sitting.endedAt ? <ChevronRight className="size-4 text-fg-muted" aria-hidden="true" /> : null}
                                    </button>
                                );
                            })}
                    </div>
                </div>
            ))}
            <Hint>
                {t(
                    'Een timer vergeten stoppen? Klik op die keer om ze korter te maken of weg te gooien. Langer maken kan niet.',
                    'Forgot to stop a timer? Click that session to shorten or delete it. Making it longer is not possible.',
                )}
            </Hint>
            {open ? (
                <SittingSheet
                    sitting={open}
                    onClose={() => setOpen(null)}
                    onChanged={() => {
                        setOpen(null);
                        onChanged();
                    }}
                />
            ) : null}
        </div>
    );
}

const STEPS = [15, 5, 1];

function SittingSheet({ sitting, onClose, onChanged }: { sitting: AppStudySitting; onClose: () => void; onChanged: () => void }) {
    const { showToast } = useToast();
    const [seconds, setSeconds] = useState(sitting.seconds);
    const [busy, setBusy] = useState(false);
    const [asking, setAsking] = useState(false);
    const min = Math.min(60, sitting.seconds);
    const change = (minutes: number) => setSeconds((value) => Math.max(min, Math.min(sitting.seconds, value + minutes * 60)));
    const end = sitting.endedAt ? new Date(new Date(sitting.endedAt).getTime() - (sitting.seconds - seconds) * 1000).toISOString() : null;
    const coinsNote = sitting.coins > 0 ? t(' Wat die tijd aan bakstenen opleverde, gaat er ook af.', ' The bricks that time earned are taken off too.') : '';

    const run = async (action: () => Promise<{ coinsLost: number }>) => {
        setBusy(true);
        try {
            const { coinsLost } = await action();
            showToast(
                coinsLost > 0
                    ? t(`Aangepast. Er gingen ${coinsLost} bakstenen van je saldo af.`, `Changed. ${coinsLost} ${coinsLost === 1 ? 'brick was' : 'bricks were'} taken off your balance.`)
                    : t('Aangepast', 'Changed'),
                'success',
            );
            onChanged();
        } catch (error) {
            showToast(messageFor(error), 'error');
        } finally {
            setBusy(false);
        }
    };

    return (
        <>
            <Sheet open={!asking} title={rangeLine(sitting)} onClose={onClose} size="sm">
                <div className="text-center" aria-live="polite">
                    <div className="text-display font-bold tabular-nums text-page-title">{formatSpan(seconds)}</div>
                    {end ? (
                        <div className="text-small text-fg-muted">
                            {t(`tot ongeveer ${formatTime(end)}, in plaats van ${formatSpan(sitting.seconds)}`, `until about ${formatTime(end)}, instead of ${formatSpan(sitting.seconds)}`)}
                        </div>
                    ) : null}
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                    {STEPS.map((minutes) => (
                        <Step key={`min${minutes}`} minutes={-minutes} disabled={seconds <= min} onClick={() => change(-minutes)} />
                    ))}
                    {[...STEPS].reverse().map((minutes) => (
                        <Step key={`plus${minutes}`} minutes={minutes} disabled={seconds >= sitting.seconds} onClick={() => change(minutes)} />
                    ))}
                </div>
                <Hint className="text-center">
                    {t('Korter maken kan, langer niet.', 'You can make it shorter, not longer.')}
                    {coinsNote}
                </Hint>
                <div className="flex flex-wrap justify-between gap-2">
                    <button type="button" className="vtk-button vtk-button-ghost text-danger-text!" disabled={busy} onClick={() => setAsking(true)}>
                        {t('Deze keer verwijderen', 'Delete this session')}
                    </button>
                    <button type="button" className="vtk-button vtk-button-primary" disabled={busy || seconds >= sitting.seconds} onClick={() => void run(() => shortenStudySitting(sitting.id, seconds))}>
                        {t('Bewaren', 'Save')}
                    </button>
                </div>
            </Sheet>
            <Confirm
                open={asking}
                title={t('Deze keer verwijderen?', 'Delete this session?')}
                body={t(
                    `${formatSpan(sitting.seconds)} verdwijnt uit je cijfers en uit de ranglijsten.${coinsNote}`,
                    `${formatSpan(sitting.seconds)} disappears from your statistics and the leaderboards.${coinsNote}`,
                )}
                cancel={t('Laten staan', 'Keep')}
                confirm={t('Verwijderen', 'Delete')}
                danger
                busy={busy}
                onClose={() => setAsking(false)}
                onConfirm={() => {
                    setAsking(false);
                    void run(() => deleteStudySitting(sitting.id));
                }}
            />
        </>
    );
}

function Step({ minutes, disabled, onClick }: { minutes: number; disabled: boolean; onClick: () => void }) {
    const Icon = minutes < 0 ? Minus : Plus;
    const label = `${Math.abs(minutes)} min`;
    return (
        <button
            type="button"
            aria-label={minutes < 0 ? t(`${label} korter`, `${label} shorter`) : t(`${label} langer`, `${label} longer`)}
            disabled={disabled}
            onClick={onClick}
            className="flex h-9 items-center gap-1 rounded-full bg-surface-muted px-3 text-small font-semibold text-page-title hover:bg-surface-hover disabled:opacity-40"
        >
            <Icon className="size-3.5" aria-hidden="true" />
            {Math.abs(minutes)}
        </button>
    );
}
