'use client';

import { useToast } from '@/components/ui/Toast';
import { ChevronRight, LockKeyhole } from 'lucide-react';
import { useState } from 'react';
import { BlokError, deleteStudySitting, editStudySitting, messageFor, setStudySittingSubject } from './api';
import { useBlokken } from './BlokkenShell';
import { SubjectPicker, useTimetable } from './Subjects';
import { Card, CardTitle, Confirm, Hint, SectionHeading, Sheet } from './Art';
import { buildingName, buildingSpan } from './lib/buildings';
import { addDays, brussels, brusselsInstant, formatSpan, formatTime, intlLocale, shortDay, t } from './lib/lang';
import type { AppStudyPause, AppStudySitting } from './lib/vtkContract';

/**
 * Every time someone sat down: the timeline of a day or a week, as in YeolPumTa, and the list to give
 * an earlier one another start and end, or delete it. Ported from `BlokSessies.tsx`.
 */

export type TimelineSitting = {
    startedAt: string;
    endedAt: string | null;
    seconds: number;
    /** When you paused; missing or `null` when that was not kept. */
    pauses?: AppStudyPause[] | null;
};

const minutesBetween = (from: string, to: string) => (new Date(to).getTime() - new Date(from).getTime()) / 60_000;

/**
 * A block per sitting on a bar of 24 hours, a bar per day. A break you took is a thin line inside the
 * block (December 2026): so you see it was one sitting, with a gap.
 */
export function Timeline({ title, days, sittings }: { title: string; days: string[]; sittings: TimelineSitting[] }) {
    if (sittings.length === 0) return null;
    const now = new Date().toISOString();
    const weekday = new Intl.DateTimeFormat(intlLocale(), { timeZone: 'UTC', weekday: 'short' });
    // A sitting over midnight is on two days (December 15, 2026): until then it stopped at 24h on the
    // first day, and was nowhere on the next.
    const blocks = sittings.flatMap((sitting) => {
        const start = brussels(sitting.startedAt);
        const end = start.minutes + Math.max(minutesBetween(sitting.startedAt, sitting.endedAt ?? now), 4);
        const pauses = (sitting.pauses ?? []).map((pause) => ({
            from: start.minutes + minutesBetween(sitting.startedAt, pause.from),
            to: start.minutes + minutesBetween(sitting.startedAt, pause.to),
        }));
        const pieces = [];
        for (let day = 0; day * 1440 < end; day += 1) {
            const from = Math.max(start.minutes, day * 1440);
            const to = Math.min(end, (day + 1) * 1440);
            if (to <= from) continue;
            pieces.push({
                date: addDays(start.date, day),
                from: from - day * 1440,
                to: to - day * 1440,
                open: !sitting.endedAt && to === end,
                pauses: pauses
                    .map((pause) => ({ from: Math.max(from, pause.from) - day * 1440, to: Math.min(to, pause.to) - day * 1440 }))
                    .filter((pause) => pause.to > pause.from),
            });
        }
        return pieces;
    });
    const single = days.length === 1;
    const paused = blocks.some((block) => block.pauses.length > 0);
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
                                    <span key={index} className="pointer-events-none absolute inset-0">
                                        <span
                                            className={`absolute inset-y-0 rounded-[3px] ${block.open ? 'bg-vtk-yellow' : 'bg-primary'}`}
                                            style={{ left: `${(block.from / 1440) * 100}%`, width: `${((block.to - block.from) / 1440) * 100}%` }}
                                        />
                                        {block.pauses.map((pause, at) => (
                                            <span
                                                key={at}
                                                className="absolute inset-y-0 flex items-center bg-surface-muted"
                                                style={{ left: `${(pause.from / 1440) * 100}%`, width: `${((pause.to - pause.from) / 1440) * 100}%` }}
                                            >
                                                <span className={`h-0.5 w-full ${block.open ? 'bg-vtk-yellow' : 'bg-primary'}`} />
                                            </span>
                                        ))}
                                    </span>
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
            {paused ? (
                <div className={`mt-2 flex gap-4 ${single ? '' : 'pl-10'}`}>
                    <span className="flex items-center gap-1.5 text-caption text-fg-muted">
                        <span className="h-2.5 w-3.5 rounded-[2px] bg-primary" aria-hidden="true" />
                        {t('Gestudeerd', 'Studied')}
                    </span>
                    <span className="flex items-center gap-1.5 text-caption text-fg-muted">
                        <span className="h-0.5 w-3.5 bg-primary" aria-hidden="true" />
                        {t('Pauze', 'Break')}
                    </span>
                </div>
            ) : null}
        </Card>
    );
}

/** "14:05 - 16:30", or "since 14:05" while it runs. */
function rangeLine(sitting: { startedAt: string; endedAt: string | null }): string {
    if (!sitting.endedAt) return t(`Sinds ${formatTime(sitting.startedAt)}`, `Since ${formatTime(sitting.startedAt)}`);
    return `${formatTime(sitting.startedAt)} - ${formatTime(sitting.endedAt)}`;
}

/** Every sitting, per day. Click a finished one to change its start and end or delete it; a running one you stop first. */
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
                                const pause =
                                    sitting.pausedSeconds && sitting.pausedSeconds >= 60
                                        ? t(`${formatSpan(sitting.pausedSeconds)} pauze`, `${formatSpan(sitting.pausedSeconds)} break`)
                                        : null;
                                const what = [sitting.subject, sitting.building ? buildingName(sitting.building) : null, pause].filter(Boolean).join(', ');
                                return (
                                    <button
                                        key={sitting.id}
                                        type="button"
                                        disabled={!sitting.endedAt}
                                        title={sitting.endedAt ? t('Vak, begin en einde aanpassen of verwijderen', 'Change the course, start and end, or delete') : undefined}
                                        onClick={() => setOpen(sitting)}
                                        className="vtk-list-row vtk-list-row-hover w-full text-left disabled:cursor-default"
                                    >
                                        <span className="min-w-0 flex-1">
                                            <span className="block text-body font-semibold text-fg">{rangeLine(sitting)}</span>
                                            {what ? <span className="block truncate text-small text-fg-muted">{what}</span> : null}
                                        </span>
                                        {sitting.lockedSeconds > 0 ? <LockKeyhole className="size-3.5 text-success-text" aria-label={t('Met slot', 'Locked')} /> : null}
                                        <span className="text-small font-semibold tabular-nums text-fg-secondary">{sitting.building ? buildingSpan(sitting.building, sitting.seconds) : formatSpan(sitting.seconds)}</span>
                                        {sitting.endedAt ? <ChevronRight className="size-4 text-fg-muted" aria-hidden="true" /> : null}
                                    </button>
                                );
                            })}
                    </div>
                </div>
            ))}
            <Hint>
                {t(
                    'Een timer vergeten starten of stoppen, of geen vak gekozen? Klik op die keer om het vak, het begin en het einde aan te passen, of om ze weg te gooien.',
                    'Forgot to start or stop a timer, or to pick a course? Click that session to change its course, when it started and ended, or to delete it.',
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

const two = (value: number) => String(value).padStart(2, '0');
/** `HH:MM`, as an `<input type="time">` takes it. */
const hhmm = (minutes: number) => `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
/** This far the end may lie after now, as on vtk.be. */
const CLOCK_MARGIN_MS = 60_000;
const MAX_SECONDS = 8 * 60 * 60;

/** The length of `[from, to]` in milliseconds, without the breaks in it. */
function activeMs(from: number, to: number, pauses: { from: number; to: number }[]): number {
    const paused = pauses.reduce((total, pause) => total + Math.max(0, Math.min(to, pause.to) - Math.max(from, pause.from)), 0);
    return Math.max(0, to - from - paused);
}

/**
 * About how much is left with another start and end: what falls inside the old sitting in proportion to
 * its net time (so a pomodoro comes out right too), and the time added in full. vtk.be counts it exactly.
 */
function estimate(sitting: AppStudySitting, from: number, to: number): { seconds: number; added: number; removed: boolean } {
    const oldFrom = new Date(sitting.startedAt).getTime();
    const oldTo = new Date(sitting.endedAt as string).getTime();
    const known = sitting.pauses?.map((pause) => ({ from: new Date(pause.from).getTime(), to: new Date(pause.to).getTime() }));
    const overlapFrom = Math.max(from, oldFrom);
    const overlapTo = Math.min(to, oldTo);
    const wall = Math.max(1, oldTo - oldFrom);
    const active = (a: number, b: number) =>
        b <= a ? 0 : known ? activeMs(a, b, known) : Math.max(0, b - a - ((sitting.pausedSeconds ?? 0) * 1000 * (b - a)) / wall);
    const all = active(oldFrom, oldTo);
    const kept = all > 0 ? (sitting.seconds * active(overlapFrom, overlapTo)) / all : 0;
    const before = from < oldFrom ? Math.min(to, oldFrom) - from : 0;
    const after = to > oldTo ? to - Math.max(from, oldTo) : 0;
    const added = Math.round((before + after) / 1000);
    return { seconds: Math.round(kept) + added, added, removed: from > oldFrom || to < oldTo };
}

function sittingError(error: unknown): string {
    if (error instanceof BlokError && error.code === 'OVERLAP') {
        return t('Zo loopt deze keer over een andere. Pas eerst die andere aan.', 'This would overlap another session. Change that one first.');
    }
    if (error instanceof BlokError && error.code === 'TOO_LONG') return t('Eén keer telt hoogstens acht uur.', 'One session counts for at most eight hours.');
    if (error instanceof BlokError && error.code === 'BAD_RANGE') {
        return t('Het einde ligt voor het begin of in de toekomst.', 'The end is before the start or in the future.');
    }
    return messageFor(error);
}

/** The minutes after midnight of an `HH:MM` value, or `null` while it is not filled in. */
function minutesOf(value: string): number | null {
    const match = /^(\d{1,2}):(\d{2})/.exec(value);
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/**
 * Change an earlier sitting (13 December 2026): you choose when you started and stopped, also earlier or
 * later than the timer said. That is on trust; time added never earns bricks, and what you take away costs
 * the bricks it earned. An end before the start falls on the next day. The app has wheels here; the
 * browser has its own time field.
 */
function SittingSheet({ sitting, onClose, onChanged }: { sitting: AppStudySitting; onClose: () => void; onChanged: () => void }) {
    const { showToast } = useToast();
    const first = brussels(sitting.startedAt);
    const last = brussels(sitting.endedAt as string);
    const [start, setStart] = useState(first.minutes);
    const [end, setEnd] = useState(last.minutes);
    const [busy, setBusy] = useState(false);
    const [asking, setAsking] = useState(false);
    // The course, also afterwards (16 December 2026, as in vtk-app: who forgot to pick one could not set it anywhere).
    const { overview } = useBlokken();
    const timetable = useTimetable();
    const [subject, setSubject] = useState(sitting.subject ?? '');
    const [picking, setPicking] = useState(false);
    const subjectChanged = subject.trim() !== (sitting.subject ?? '').trim();
    // The moment the sheet opened is enough to refuse an end in the future.
    const [openedAt] = useState(() => Date.now());

    const nextDay = end <= start;
    // A side you did not move stays what it was, to the second.
    const from = start === first.minutes ? new Date(sitting.startedAt) : brusselsInstant(first.date, start);
    const to =
        end === last.minutes && nextDay === (last.date !== first.date)
            ? new Date(sitting.endedAt as string)
            : brusselsInstant(nextDay ? addDays(first.date, 1) : first.date, end);
    const changed = start !== first.minutes || end !== last.minutes;
    const result = estimate(sitting, from.getTime(), to.getTime());
    const future = to.getTime() > openedAt + CLOCK_MARGIN_MS;
    const tooLong = result.seconds > MAX_SECONDS && result.seconds > sitting.seconds;
    const empty = start === end;
    const valid = changed && !future && !tooLong && !empty;
    const canSave = subjectChanged ? !changed || valid : valid;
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
            showToast(sittingError(error), 'error');
        } finally {
            setBusy(false);
        }
    };

    const notes = [
        result.added > 0 && valid ? t('De tijd erbij telt mee, maar levert geen bakstenen op.', 'The added time counts, but earns no bricks.') : null,
        result.removed && valid && sitting.coins > 0 ? t('Wat je weghaalt, kost de bakstenen die het opleverde.', 'What you take away costs the bricks it earned.') : null,
    ].filter(Boolean);
    const error = future
        ? t('Het einde ligt in de toekomst.', 'The end is in the future.')
        : tooLong
          ? t('Eén keer telt hoogstens acht uur.', 'One session counts for at most eight hours.')
          : empty
            ? t('Het einde moet na het begin liggen.', 'The end must be after the start.')
            : null;

    const field = (label: string, minutes: number, set: (next: number) => void, after?: string) => (
        <label className="vtk-list-row justify-between gap-3">
            <span className="text-body text-fg">{label}</span>
            <span className="flex items-center gap-2">
                <input
                    type="time"
                    step={60}
                    required
                    value={hhmm(minutes)}
                    onChange={(event) => {
                        const next = minutesOf(event.target.value);
                        if (next !== null) set(next);
                    }}
                    className="vtk-input w-auto! tabular-nums"
                />
                {after ? <span className="text-small text-fg-muted">{after}</span> : null}
            </span>
        </label>
    );

    return (
        <>
            <Sheet open={!asking} title={shortDay(first.date)} onClose={onClose} size="sm">
                <div className="text-center" aria-live="polite">
                    <div className="text-display font-bold tabular-nums text-page-title">{formatSpan(valid ? result.seconds : sitting.seconds)}</div>
                    <div className="text-small text-fg-muted">
                        {valid
                            ? t(`ongeveer, in plaats van ${formatSpan(sitting.seconds)}`, `about, instead of ${formatSpan(sitting.seconds)}`)
                            : sitting.pausedSeconds && sitting.pausedSeconds >= 60
                              ? t(`gestudeerd, met ${formatSpan(sitting.pausedSeconds)} pauze`, `studied, with ${formatSpan(sitting.pausedSeconds)} of breaks`)
                              : t('gestudeerd', 'studied')}
                    </div>
                </div>
                <div className="vtk-list">
                    <button type="button" aria-expanded={picking} onClick={() => setPicking((current) => !current)} className="vtk-list-row vtk-list-row-hover w-full justify-between gap-3 text-left">
                        <span className="text-body text-fg">{t('Vak', 'Course')}</span>
                        <span className="truncate text-body font-semibold text-page-title">{subject.trim() || t('Kies een vak', 'Pick a course')}</span>
                    </button>
                    {picking ? (
                        <div className="px-4 pb-3">
                            <SubjectPicker value={subject} onChange={setSubject} subjects={overview.subjects} timetable={timetable} onDone={() => setPicking(false)} />
                        </div>
                    ) : null}
                    {field(t('Begonnen', 'Started'), start, setStart)}
                    {field(t('Gestopt', 'Stopped'), end, setEnd, nextDay && !empty ? t('+1 dag', '+1 day') : undefined)}
                </div>
                {error ? <p className="m-0 text-small text-danger-text">{error}</p> : null}
                {notes.length > 0 ? <Hint>{notes.join(' ')}</Hint> : null}
                <div className="flex flex-wrap justify-between gap-2">
                    <button type="button" className="vtk-button vtk-button-ghost text-danger-text!" disabled={busy} onClick={() => setAsking(true)}>
                        {t('Deze keer verwijderen', 'Delete this session')}
                    </button>
                    <button
                        type="button"
                        className="vtk-button vtk-button-primary"
                        disabled={busy || !canSave}
                        onClick={() =>
                            void run(async () => {
                                if (subjectChanged) await setStudySittingSubject(sitting.id, subject.trim());
                                return changed ? editStudySitting(sitting.id, from.toISOString(), to.toISOString()) : { coinsLost: 0 };
                            })
                        }
                    >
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
