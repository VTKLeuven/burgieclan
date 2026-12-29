'use client';

import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import { ChevronDown, ChevronRight, LockKeyhole } from 'lucide-react';
import { useState } from 'react';
import { addForgottenBreak, BlokError, deleteStudySitting, editStudySitting, messageFor, setStudySittingSubject } from './api';
import { useBlokken } from './BlokkenShell';
import { SubjectPicker, useTimetable } from './Subjects';
import { Card, CardTitle, Confirm, Hint, Sheet } from './Art';
import { buildingName, buildingSpan } from './lib/buildings';
import { addDays, brussels, brusselsInstant, clockText, count, formatSpan, formatTime, intlLocale, shortDay, t } from './lib/lang';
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
    /** The breaks a pomodoro took by itself; `null` when we do not know them. */
    breaks?: AppStudyPause[] | null;
};

/** All breaks of a sitting, those you took and those of your pomodoro, in order. */
function restsOf(sitting: TimelineSitting): AppStudyPause[] {
    return [...(sitting.pauses ?? []), ...(sitting.breaks ?? [])].sort((a, b) => Date.parse(a.from) - Date.parse(b.from));
}

/** A piece of a sitting: a block you worked in, or the break after it. In milliseconds. */
type SittingPiece = { rest: boolean; from: number; to: number; open: boolean };

/**
 * A sitting in pieces (26 December 2026, intake #68): every work block apart, with the break between them.
 * Without a break it is one piece. A splinter of under half a minute between two breaks is no block.
 */
function piecesOf(sitting: TimelineSitting, now: number): SittingPiece[] {
    const end = sitting.endedAt ? Date.parse(sitting.endedAt) : now;
    const pieces: SittingPiece[] = [];
    let at = Date.parse(sitting.startedAt);
    for (const rest of restsOf(sitting)) {
        const from = Math.max(at, Date.parse(rest.from));
        const to = Math.min(end, Date.parse(rest.to));
        if (to <= from) continue;
        if (from - at >= 30_000) pieces.push({ rest: false, from: at, to: from, open: false });
        pieces.push({ rest: true, from, to, open: false });
        at = to;
    }
    if (end - at >= 30_000 || pieces.length === 0) pieces.push({ rest: false, from: at, to: end, open: !sitting.endedAt });
    return pieces;
}

/** At least this many hours on the bar, or a quarter becomes a whole block. */
const MIN_HOURS = 4;

/** Which hours the bar shows: from the first to the last hour you studied in. */
function hoursShown(blocks: { from: number; to: number }[]): { from: number; to: number; step: number } {
    let from = Math.floor(Math.min(...blocks.map((block) => block.from)) / 60);
    let to = Math.ceil(Math.max(...blocks.map((block) => block.to)) / 60);
    if (to - from < MIN_HOURS) {
        from = Math.max(0, Math.min(from - Math.floor((MIN_HOURS - (to - from)) / 2), 24 - MIN_HOURS));
        to = from + MIN_HOURS;
    }
    const span = to - from;
    return { from: from * 60, to: to * 60, step: span <= 7 ? 1 : span <= 13 ? 2 : span <= 18 ? 3 : 4 };
}

type TimelinePiece = { key: string; date: string; from: number; to: number; rest: boolean; open: boolean };

/** Every piece on its own day, in minutes after midnight: a sitting over midnight is on two days. */
function timelinePieces(sittings: TimelineSitting[], now: number): TimelinePiece[] {
    return sittings.flatMap((sitting) => {
        const start = brussels(sitting.startedAt);
        const begin = Date.parse(sitting.startedAt);
        return piecesOf(sitting, now).flatMap((piece) => {
            const from = start.minutes + (piece.from - begin) / 60_000;
            const to = Math.max(start.minutes + (piece.to - begin) / 60_000, from + 1);
            const parts: TimelinePiece[] = [];
            for (let day = Math.floor(from / 1440); day * 1440 < to; day += 1) {
                const left = Math.max(from, day * 1440);
                const right = Math.min(to, (day + 1) * 1440);
                if (right <= left) continue;
                parts.push({
                    key: `${sitting.startedAt}:${piece.from}:${day}`,
                    date: addDays(start.date, day),
                    from: left - day * 1440,
                    to: right - day * 1440,
                    rest: piece.rest,
                    open: piece.open && right === to,
                });
            }
            return parts;
        });
    });
}

/**
 * A block per work block, a bar per day. A break, that you took or that your pomodoro did, is a thin line
 * between them (December 2026): so you see it was one sitting, with a gap.
 *
 * The bar only shows the hours you studied in, and hovering or clicking a piece says from when to when it
 * ran exactly (26 December 2026, intake #68); until then it always ran from 0 to 24.
 */
export function Timeline({ title, days, sittings }: { title: string; days: string[]; sittings: TimelineSitting[] }) {
    const [picked, setPicked] = useState<string | null>(null);
    const [now] = useState(() => Date.now());
    const pieces = timelinePieces(sittings, now).filter((piece) => days.includes(piece.date));
    if (pieces.length === 0) return null;
    const weekday = new Intl.DateTimeFormat(intlLocale(), { timeZone: 'UTC', weekday: 'short' });
    const dayName = (day: string) => weekday.format(new Date(`${day}T12:00:00Z`)).replace('.', '');
    const single = days.length === 1;
    const paused = pieces.some((piece) => piece.rest);
    const shown = hoursShown(pieces);
    const span = shown.to - shown.from;
    const at = (minutes: number) => `${((minutes - shown.from) / span) * 100}%`;
    const hours: number[] = [];
    for (let hour = shown.from / 60; hour <= shown.to / 60; hour += shown.step) hours.push(hour);
    const chosen = pieces.find((piece) => piece.key === picked) ?? null;
    const range = (piece: TimelinePiece) =>
        `${single ? '' : `${dayName(piece.date)} `}${clockText(Math.round(piece.from))} - ${piece.open ? t('nu', 'now') : clockText(Math.round(piece.to))}`;
    const kind = (piece: TimelinePiece) => `${piece.rest ? t('pauze', 'break') : t('gestudeerd', 'studied')}, ${formatSpan(Math.round(piece.to - piece.from) * 60)}`;
    return (
        <Card>
            <CardTitle className="mb-3">{title}</CardTitle>
            <div className="grid gap-1.5" onMouseLeave={() => setPicked(null)}>
                {days.map((day) => (
                    <div key={day} className="flex items-center gap-2">
                        {single ? null : <span className="w-8 shrink-0 text-caption text-fg-muted">{dayName(day)}</span>}
                        <div className={`relative flex-1 overflow-hidden rounded-md bg-surface-muted ${single ? 'h-10' : 'h-5'}`}>
                            {hours.map((hour) => (
                                <span key={hour} className="absolute inset-y-0 w-px bg-border" style={{ left: at(hour * 60) }} />
                            ))}
                            {pieces
                                .filter((piece) => piece.date === day)
                                .map((piece) => (
                                    <button
                                        key={piece.key}
                                        type="button"
                                        aria-label={`${range(piece)}, ${kind(piece)}`}
                                        onMouseEnter={() => setPicked(piece.key)}
                                        onFocus={() => setPicked(piece.key)}
                                        onClick={() => setPicked(piece.key)}
                                        className={cn(
                                            'absolute inset-y-0 flex cursor-default items-center',
                                            piece.rest ? null : piece.open ? 'rounded-[3px] bg-vtk-yellow' : 'rounded-[3px] bg-primary',
                                            piece.key === picked && 'outline-2 -outline-offset-2 outline-vtk-yellow',
                                            piece.key === picked && piece.open && 'outline-primary',
                                        )}
                                        style={{ left: at(piece.from), width: `${((piece.to - piece.from) / span) * 100}%` }}
                                    >
                                        {piece.rest ? <span className="h-0.5 w-full bg-primary" /> : null}
                                    </button>
                                ))}
                        </div>
                    </div>
                ))}
            </div>
            <div className={`relative mt-1 h-4 ${single ? '' : 'ml-10'}`} aria-hidden="true">
                {hours.map((hour) => (
                    <span
                        key={hour}
                        className={cn(
                            'absolute text-caption text-fg-muted',
                            hour * 60 === shown.from ? null : hour * 60 === shown.to ? '-translate-x-full' : '-translate-x-1/2',
                        )}
                        style={{ left: at(hour * 60) }}
                    >
                        {t(`${hour}u`, `${hour}h`)}
                    </span>
                ))}
            </div>
            {/* Always as high, so nothing jumps when you point at a piece. */}
            <div className={`mt-3 flex h-5 items-center gap-4 text-caption text-fg-muted ${single ? '' : 'pl-10'}`}>
                {chosen ? (
                    <span className="truncate text-small">
                        <span className="font-semibold tabular-nums text-fg">{range(chosen)}</span>
                        {`  ${kind(chosen)}`}
                    </span>
                ) : (
                    <>
                        {paused ? (
                            <>
                                <span className="flex items-center gap-1.5">
                                    <span className="h-2.5 w-3.5 rounded-[2px] bg-primary" aria-hidden="true" />
                                    {t('Gestudeerd', 'Studied')}
                                </span>
                                <span className="flex items-center gap-1.5">
                                    <span className="h-0.5 w-3.5 bg-primary" aria-hidden="true" />
                                    {t('Pauze', 'Break')}
                                </span>
                            </>
                        ) : null}
                        <span className={paused ? 'ml-auto truncate' : 'truncate'}>{t('Wijs een blok aan voor het exacte uur', 'Point at a block for the exact time')}</span>
                    </>
                )}
            </div>
        </Card>
    );
}

/** How high a block of so many minutes is in the list: longer is higher, as in a calendar. */
const blockHeight = (minutes: number) => Math.round(Math.max(30, Math.min(72, 18 + minutes * 0.6)));
const REST_HEIGHT = 24;

/**
 * The work blocks and breaks of one sitting under each other, as in a calendar: each with its start, end
 * and length. Only when there was a break in it; `open` unfolds them at once.
 */
export function SittingPieces({ sitting, open = false }: { sitting: TimelineSitting; open?: boolean }) {
    const [shown, setShown] = useState(open);
    const [now] = useState(() => Date.now());
    const pieces = piecesOf(sitting, now);
    const blocks = pieces.filter((piece) => !piece.rest).length;
    const rests = pieces.length - blocks;
    if (rests === 0) return null;
    const clock = (ms: number) => formatTime(new Date(ms).toISOString());
    return (
        <div className="w-full">
            <button type="button" aria-expanded={shown} onClick={() => setShown((current) => !current)} className="flex items-center gap-1 text-small text-fg-muted hover:text-fg">
                {`${count(blocks, t('blok', 'block'), t('blokken', 'blocks'))}, ${count(rests, t('pauze', 'break'), t('pauzes', 'breaks'))}`}
                <ChevronDown className={cn('size-4', shown && 'rotate-180')} aria-hidden="true" />
            </button>
            {shown ? (
                <ul className="m-0 mt-1 list-none p-0">
                    {pieces.map((piece) => (
                        <li
                            key={piece.from}
                            className={cn('flex items-center gap-2 text-small tabular-nums', piece.rest ? 'text-fg-muted' : 'font-semibold text-fg')}
                            style={{ height: piece.rest ? REST_HEIGHT : blockHeight((piece.to - piece.from) / 60_000) }}
                        >
                            <span className="flex h-full w-2 justify-center" aria-hidden="true">
                                <span className={cn('h-full', piece.rest ? 'w-0.5 bg-border' : cn('w-2 rounded-[3px]', piece.open ? 'bg-vtk-yellow' : 'bg-primary'))} />
                            </span>
                            <span className="flex-1">
                                {piece.open ? t(`Sinds ${clock(piece.from)}`, `Since ${clock(piece.from)}`) : `${clock(piece.from)} - ${clock(piece.to)}`}
                                {piece.rest ? t('  pauze', '  break') : null}
                            </span>
                            <span>{formatSpan(Math.round((piece.to - piece.from) / 1000))}</span>
                        </li>
                    ))}
                </ul>
            ) : null}
        </div>
    );
}

/** This many days show first; a week always shows whole. */
const DAYS_FIRST = 7;

/** "14:05 - 16:30", or "since 14:05" while it runs. */
function rangeLine(sitting: { startedAt: string; endedAt: string | null }): string {
    if (!sitting.endedAt) return t(`Sinds ${formatTime(sitting.startedAt)}`, `Since ${formatTime(sitting.startedAt)}`);
    return `${formatTime(sitting.startedAt)} - ${formatTime(sitting.endedAt)}`;
}

/**
 * Every sitting, per day. Click a finished one to change its start and end or delete it; in a running one you
 * add a break you forgot (`ForgottenBreakSheet`). Under it are its work blocks and breaks (`SittingPieces`), unfolded with `pieces`.
 * Of a month the last `DAYS_FIRST` days show first, and the rest with a button.
 */
export function SittingList({
    sittings,
    onChanged,
    colorOf,
    pieces = false,
}: {
    sittings: AppStudySitting[];
    onChanged: () => void;
    /** The colour of a course, as a small block in front of it. */
    colorOf: (subject: string | null) => string;
    pieces?: boolean;
}) {
    const [open, setOpen] = useState<AppStudySitting | null>(null);
    const [all, setAll] = useState(false);
    const shown = sittings.filter((sitting) => sitting.seconds > 0 || !sitting.endedAt);
    if (shown.length === 0) return null;
    const every = [...new Set(shown.map((sitting) => brussels(sitting.startedAt).date))].reverse();
    const days = all ? every : every.slice(0, DAYS_FIRST);
    const totalOf = (day: string) => shown.reduce((sum, sitting) => (brussels(sitting.startedAt).date === day ? sum + sitting.seconds : sum), 0);
    return (
        <div className="grid gap-3">
            {days.map((day) => (
                <div key={day} className="grid gap-1.5">
                    {every.length > 1 ? (
                        <span className="flex justify-between px-1 text-small font-semibold text-fg-secondary">
                            <span>{shortDay(day)}</span>
                            <span className="tabular-nums">{formatSpan(totalOf(day))}</span>
                        </span>
                    ) : null}
                    <div className="vtk-list">
                        {shown
                            .filter((sitting) => brussels(sitting.startedAt).date === day)
                            .reverse()
                            .map((sitting) => {
                                // When we know when the breaks were, they are listed under it.
                                const pause =
                                    restsOf(sitting).length === 0 && sitting.pausedSeconds && sitting.pausedSeconds >= 60
                                        ? t(`${formatSpan(sitting.pausedSeconds)} pauze`, `${formatSpan(sitting.pausedSeconds)} break`)
                                        : null;
                                const what = [sitting.subject, sitting.building ? buildingName(sitting.building) : null, pause].filter(Boolean).join(', ');
                                return (
                                    <div key={sitting.id} className="vtk-list-row vtk-list-row-hover flex-wrap">
                                    <button
                                        type="button"
                                        title={
                                            sitting.endedAt
                                                ? t('Vak, begin en einde aanpassen of verwijderen', 'Change the course, start and end, or delete')
                                                : t('Een vergeten pauze toevoegen', 'Add a break you forgot')
                                        }
                                        onClick={() => setOpen(sitting)}
                                        className="flex w-full items-center gap-3 text-left"
                                    >
                                        <span className="min-w-0 flex-1">
                                            <span className="block text-body font-semibold text-fg">{rangeLine(sitting)}</span>
                                            {what ? (
                                                <span className="flex items-center gap-1.5 text-small text-fg-muted">
                                                    {sitting.subject ? <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: colorOf(sitting.subject) }} aria-hidden="true" /> : null}
                                                    <span className="truncate">{what}</span>
                                                </span>
                                            ) : null}
                                        </span>
                                        {sitting.lockedSeconds > 0 ? <LockKeyhole className="size-3.5 text-success-text" aria-label={t('Met slot', 'Locked')} /> : null}
                                        <span className="text-small font-semibold tabular-nums text-fg-secondary">{sitting.building ? buildingSpan(sitting.building, sitting.seconds) : formatSpan(sitting.seconds)}</span>
                                        <ChevronRight className="size-4 text-fg-muted" aria-hidden="true" />
                                    </button>
                                    <SittingPieces sitting={sitting} open={pieces} />
                                    </div>
                                );
                            })}
                    </div>
                </div>
            ))}
            {days.length < every.length ? (
                <button type="button" className="vtk-button justify-self-center" onClick={() => setAll(true)}>
                    {t(`Nog ${every.length - days.length} dagen`, `${every.length - days.length} more days`)}
                </button>
            ) : null}
            <Hint>
                {t(
                    'Een timer vergeten starten of stoppen, of geen vak gekozen? Klik op die keer om het vak, het begin en het einde aan te passen, of om ze weg te gooien. In een keer die nog loopt, zet je zo een pauze die je vergat.',
                    'Forgot to start or stop a timer, or to pick a course? Click that session to change its course, when it started and ended, or to delete it. In one that is still running, you add a break you forgot.',
                )}
            </Hint>
            {open && !open.endedAt ? (
                <ForgottenBreakSheet
                    sitting={open}
                    onClose={() => setOpen(null)}
                    onChanged={() => {
                        setOpen(null);
                        onChanged();
                    }}
                />
            ) : null}
            {open?.endedAt ? (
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
    // Without `breaks` (a pomodoro from before) only the sum is known.
    const known = (sitting.pauses && sitting.breaks !== null ? restsOf(sitting) : undefined)?.map((pause) => ({ from: new Date(pause.from).getTime(), to: new Date(pause.to).getTime() }));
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

const MINUTE_MS = 60_000;

/** The last moment with this Brussels time between `since` and `until`, or `null` if there is none. */
function momentWithin(minutes: number, since: number, until: number): number | null {
    const days = new Set([until, since].map((at) => brussels(new Date(at)).date));
    for (const day of days) {
        const at = brusselsInstant(day, minutes).getTime();
        // A sitting rarely starts on the second: its own first minute may be chosen too.
        if (at > since - MINUTE_MS && at <= until) return Math.max(since, at);
    }
    return null;
}

/**
 * A break you forgot in a sitting that is still running (28 December 2026, intake #74 of vtk-app;
 * `ForgottenBreakSheet` there). It only takes time away; your building and your rounds keep going.
 */
function ForgottenBreakSheet({ sitting, onClose, onChanged }: { sitting: AppStudySitting; onClose: () => void; onChanged: () => void }) {
    const { showToast } = useToast();
    const { apply } = useBlokken();
    const [openedAt] = useState(() => Date.now());
    const since = Date.parse(sitting.startedAt);
    const [start, setStart] = useState(() => brussels(new Date(Math.max(since, openedAt - 15 * MINUTE_MS))).minutes);
    const [end, setEnd] = useState(() => brussels(new Date(openedAt)).minutes);
    const [busy, setBusy] = useState(false);

    const last = momentWithin(end, since, openedAt);
    // This very minute means "until now", otherwise a few seconds would be left over.
    const to = last !== null && openedAt - last < MINUTE_MS ? openedAt : last;
    const from = to === null ? null : momentWithin(start, since, to);
    const valid = from !== null && to !== null && to - from >= MINUTE_MS;
    const removed = valid
        ? piecesOf(sitting, openedAt)
              .filter((piece) => !piece.rest)
              .reduce((total, piece) => total + Math.max(0, Math.min(to, piece.to) - Math.max(from, piece.from)), 0) / 1000
        : 0;
    const nothing = valid && removed < 1;

    const save = async () => {
        if (!valid) return;
        setBusy(true);
        try {
            apply(await addForgottenBreak(new Date(from).toISOString(), new Date(to).toISOString()));
            showToast(t('Pauze toegevoegd', 'Break added'), 'success');
            onChanged();
        } catch (error) {
            const code = error instanceof BlokError ? error.code : null;
            showToast(
                code === 'AWAY'
                    ? t('Antwoord eerst op Blokken of je je timer vergat.', 'First answer on the study page whether you forgot your timer.')
                    : code === 'NOT_FOUND'
                      ? t('Deze keer loopt niet meer. Herlaad de pagina.', 'This session is no longer running. Reload the page.')
                      : sittingError(error),
                'error',
            );
        } finally {
            setBusy(false);
        }
    };

    const field = (label: string, minutes: number, set: (next: number) => void) => (
        <label className="vtk-list-row justify-between gap-3">
            <span className="text-body text-fg">{label}</span>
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
        </label>
    );

    return (
        <Sheet open title={t('Pauze vergeten?', 'Forgot a break?')} onClose={onClose} size="sm">
            <Hint>
                {t(
                    'Liep je teller door terwijl je pauze nam? Kies van wanneer tot wanneer. Je gebouw bouwt gewoon verder.',
                    'Did your timer keep running while you took a break? Pick from when until when. Your building keeps growing.',
                )}
            </Hint>
            <div className="text-center" aria-live="polite">
                <div className="text-display font-bold tabular-nums text-page-title">{formatSpan(Math.max(0, sitting.seconds - removed))}</div>
                <div className="text-small text-fg-muted">
                    {removed >= 1
                        ? t(`ongeveer, in plaats van ${formatSpan(sitting.seconds)}`, `about, instead of ${formatSpan(sitting.seconds)}`)
                        : t('gestudeerd', 'studied')}
                </div>
            </div>
            <div className="vtk-list">
                {field(t('Pauze van', 'Break from'), start, setStart)}
                {field(t('Tot', 'Until'), end, setEnd)}
            </div>
            {!valid ? (
                <p className="m-0 text-small text-danger-text">
                    {t(
                        `Kies een begin en een einde tussen ${formatTime(sitting.startedAt)} en nu.`,
                        `Pick a start and an end between ${formatTime(sitting.startedAt)} and now.`,
                    )}
                </p>
            ) : nothing ? (
                <Hint>{t('Toen stond je teller al stil.', 'Your timer was already paused then.')}</Hint>
            ) : null}
            <div className="flex justify-end">
                <button type="button" className="vtk-button vtk-button-primary" disabled={busy || !valid || nothing} onClick={() => void save()}>
                    {t('Pauze toevoegen', 'Add break')}
                </button>
            </div>
        </Sheet>
    );
}
