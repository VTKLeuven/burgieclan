'use client';

import { cn } from '@/lib/utils';
import type { StudyPlannerExam, StudyPlannerTask, StudyPlannerTaskInput } from '@/types/entities';
import { ChevronDown, GraduationCap, History, Plus, Trash2 } from 'lucide-react';
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { addDays, weekdayName, weekdayOf } from '../time';
import type { PlannerApi } from '../useStudyPlanner';
import CoursePicker, { type PickedCourse } from './CoursePicker';
import { courseStyle, type BlokView } from './model';

/** The columns one moves between with the arrow keys; "Dag" goes with the date and is not a cell of its own. */
const COLS = ['date', 'course', 'what', 'kind', 'done'] as const;
type Col = (typeof COLS)[number];

type Row =
    | { kind: 'task'; key: string; date: string; task: StudyPlannerTask }
    | { kind: 'exam'; key: string; date: string; exam: StudyPlannerExam }
    /** A day with nothing on it yet, or a row added to a day: typing in it adds a task. */
    | { kind: 'blank'; key: string; date: string; draft: boolean };

/** Where the selection goes after a cell is saved; `none` when a click elsewhere ended the editing. */
type Move = 'up' | 'down' | 'left' | 'right' | 'stay' | 'none';

/** Days to show ahead when there is no exam that far yet, and the most days shown at once. */
const AHEAD = 13;
const MAX_DAYS = 240;

/**
 * The "Blok" calendar as a sheet: every day from today to the last exam, one row per exam and
 * per task, and an empty row for a day with nothing on it. Every cell is edited where it is, as
 * in a spreadsheet: click it, or select it with the arrow keys and start typing; Enter saves and
 * goes down, Tab saves and goes right, Escape undoes. Typing in an empty row adds a task.
 */
export default function BlockSheet({ view, api, onAddExam }: { view: BlokView; api: PlannerApi; onAddExam: () => void }) {
    const { t, i18n } = useTranslation();
    const locale = i18n.language;
    const { run } = api;
    const table = useRef<HTMLTableElement>(null);
    const [showPast, setShowPast] = useState(false);
    const [drafts, setDrafts] = useState<{ key: string; date: string; after: string }[]>([]);
    const [active, setActive] = useState({ r: 0, c: 1 });
    const [editing, setEditing] = useState<{ key: string; col: Col; seed: string | null } | null>(null);
    // A course picked in an empty row, waiting for what to do with it.
    const [blankCourse, setBlankCourse] = useState<Record<string, PickedCourse>>({});
    // What was just typed or picked, shown until the planner comes back with it.
    const [pending, setPending] = useState<Record<string, string>>({});

    const { today, span } = view;
    const hasPast = Boolean(span && span.first < today);
    const start = showPast && span && span.first < today ? span.first : today;
    let end = addDays(today, AHEAD);
    if (span && span.last > end) end = span.last;
    if (end > addDays(start, MAX_DAYS)) end = addDays(start, MAX_DAYS);

    const rows: Row[] = [];
    for (let date = start; date <= end; date = addDays(date, 1)) {
        const day = view.day(date);
        const own: Row[] = [
            ...day.exams.map((exam): Row => ({ kind: 'exam', key: `exam-${exam.id}`, date, exam })),
            ...day.tasks.map((task): Row => ({ kind: 'task', key: `task-${task.id}`, date, task })),
        ];
        if (own.length === 0) own.push({ kind: 'blank', key: `blank-${date}`, date, draft: false });
        for (const draft of drafts.filter((d) => d.date === date)) {
            const at = own.findIndex((r) => r.key === draft.after);
            own.splice(at < 0 ? own.length : at + 1, 0, { kind: 'blank', key: draft.key, date, draft: true });
        }
        rows.push(...own);
    }

    const ownTitle = (task: StudyPlannerTask) => {
        const label = view.course(task.subject)?.label ?? task.subjectLabel;
        return label && task.title === label ? '' : task.title;
    };
    const courseOf = (row: Row): { key: string; label: string } | null => {
        if (row.kind === 'exam') return { key: row.exam.subject, label: view.course(row.exam.subject)?.label ?? row.exam.subjectLabel };
        if (row.kind === 'task') return row.task.subject ? { key: row.task.subject, label: view.course(row.task.subject)?.label ?? row.task.subjectLabel ?? '' } : null;
        return blankCourse[row.key] ?? null;
    };
    const editable = (row: Row, col: Col) => {
        if (col === 'date') return row.kind !== 'blank';
        if (col === 'course' || col === 'what') return true;
        if (col === 'kind') return row.kind === 'blank' && !row.draft;
        return row.kind === 'task';
    };

    const focusCell = (r: number, c: number) => {
        const row = Math.max(0, Math.min(rows.length - 1, r));
        const col = Math.max(0, Math.min(COLS.length - 1, c));
        setActive({ r: row, c: col });
        requestAnimationFrame(() => table.current?.querySelector<HTMLElement>(`[data-cell="${row}:${col}"]`)?.focus());
    };
    const go = (r: number, c: number, move: Move) => {
        setEditing(null);
        if (move === 'up') focusCell(r - 1, c);
        else if (move === 'down') focusCell(r + 1, c);
        else if (move === 'left') focusCell(r, c - 1);
        else if (move === 'right') focusCell(r, c + 1);
        else if (move === 'stay') focusCell(r, c);
    };

    /** Runs an operation while showing `shown` in the cell, then forgets the row's local state. */
    const save = async (key: string, shown: Record<string, string>, op: Parameters<PlannerApi['run']>[0], after?: () => void) => {
        setPending((p) => ({ ...p, ...shown }));
        await run(op);
        setPending((p) => Object.fromEntries(Object.entries(p).filter(([k]) => !k.startsWith(`${key}:`))));
        after?.();
    };
    const forgetBlank = (row: Row) => {
        setBlankCourse((b) => Object.fromEntries(Object.entries(b).filter(([k]) => k !== row.key)));
        if (row.kind === 'blank' && row.draft) setDrafts((d) => d.filter((x) => x.key !== row.key));
    };
    const updateTask = (task: StudyPlannerTask, patch: Partial<StudyPlannerTaskInput>) => ({
        op: 'updateTask' as const,
        id: task.id,
        task: { date: task.date, subject: task.subject, title: ownTitle(task), ...patch },
    });

    const commitCourse = (row: Row, picked: PickedCourse) => {
        if (row.kind === 'task') {
            if (picked.key !== row.task.subject) void save(row.key, { [`${row.key}:course`]: picked.label }, updateTask(row.task, { subject: picked.key }));
        } else if (row.kind === 'exam') {
            if (picked.key !== row.exam.subject) {
                void save(row.key, { [`${row.key}:course`]: picked.label }, {
                    op: 'updateExam',
                    id: row.exam.id,
                    exam: { subject: picked.key, date: row.exam.date, time: row.exam.time },
                });
            }
        } else {
            // Kept here until what to do is typed next to it (or the row is left: a course alone is a task too).
            setBlankCourse((b) => ({ ...b, [row.key]: picked }));
        }
    };
    const commitWhat = (row: Row, value: string) => {
        const text = value.trim();
        if (row.kind === 'task') {
            if (text === ownTitle(row.task) || (!text && !row.task.subject)) return;
            void save(row.key, { [`${row.key}:what`]: text }, updateTask(row.task, { title: text }));
        } else if (row.kind === 'exam') {
            if ((value || null) !== row.exam.time) {
                void save(row.key, { [`${row.key}:what`]: value }, {
                    op: 'updateExam',
                    id: row.exam.id,
                    exam: { subject: row.exam.subject, date: row.exam.date, time: value || null },
                });
            }
        } else {
            const course = blankCourse[row.key];
            if (!text && !course) {
                forgetBlank(row);
                return;
            }
            void save(row.key, { [`${row.key}:what`]: text }, { op: 'addTask', task: { date: row.date, subject: course?.key ?? null, title: text } }, () =>
                forgetBlank(row),
            );
        }
    };
    const commitDate = (row: Row, value: string) => {
        if (!value || value === row.date) return;
        if (row.kind === 'task') void save(row.key, {}, updateTask(row.task, { date: value }));
        if (row.kind === 'exam') void save(row.key, {}, { op: 'updateExam', id: row.exam.id, exam: { subject: row.exam.subject, date: value, time: row.exam.time } });
    };

    const toggle = (row: Row, col: Col) => {
        if (col === 'done' && row.kind === 'task') void run({ op: 'taskDone', id: row.task.id, value: !row.task.done });
        if (col === 'kind' && row.kind === 'blank' && !row.draft) void run({ op: 'freeDay', date: row.date, value: !view.day(row.date).free });
    };
    const clear = (row: Row, col: Col) => {
        if (row.kind !== 'task') return;
        if (col === 'course' && row.task.subject && ownTitle(row.task)) void save(row.key, {}, updateTask(row.task, { subject: null }));
        if (col === 'what' && row.task.subject && ownTitle(row.task)) void save(row.key, { [`${row.key}:what`]: '' }, updateTask(row.task, { title: '' }));
    };
    const startEdit = (row: Row, col: Col, seed: string | null) => {
        if (!editable(row, col)) return;
        if (col === 'kind' || col === 'done') {
            toggle(row, col);
            return;
        }
        setEditing({ key: row.key, col, seed });
    };
    const addRow = (row: Row) => {
        const key = `draft-${Date.now()}`;
        setDrafts((d) => [...d, { key, date: row.date, after: row.key }]);
        setEditing({ key, col: 'course', seed: null });
    };

    const onCellKey = (event: KeyboardEvent<HTMLTableCellElement>, r: number, c: number, row: Row) => {
        if (event.target !== event.currentTarget) return;
        const col = COLS[c];
        const moves: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
        if (moves[event.key]) {
            event.preventDefault();
            focusCell(r + moves[event.key][0], c + moves[event.key][1]);
        } else if (event.key === 'Enter' || event.key === 'F2' || (event.key === ' ' && (col === 'kind' || col === 'done'))) {
            event.preventDefault();
            startEdit(row, col, null);
        } else if (event.key === 'Delete' || event.key === 'Backspace') {
            event.preventDefault();
            clear(row, col);
        } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && (col === 'course' || (col === 'what' && row.kind !== 'exam'))) {
            // Typing on a selected cell starts editing it with that letter, as in a spreadsheet.
            event.preventDefault();
            startEdit(row, col, event.key);
        }
    };

    const cell = (r: number, c: number, row: Row, content: ReactNode, className?: string | false) => {
        const col = COLS[c];
        const isEditing = editing?.key === row.key && editing.col === col;
        return (
            <td
                key={col}
                role="gridcell"
                data-cell={`${r}:${c}`}
                tabIndex={active.r === r && active.c === c ? 0 : -1}
                aria-readonly={!editable(row, col) || undefined}
                onFocus={(e) => e.target === e.currentTarget && setActive({ r, c })}
                onClick={(e) => {
                    if (isEditing || (e.target as HTMLElement).closest('input,button')) return;
                    setActive({ r, c });
                    if (col === 'done') return;
                    startEdit(row, col, null);
                }}
                onKeyDown={(e) => onCellKey(e, r, c, row)}
                className={cn(
                    'relative h-10 border-r border-b border-border px-2 align-middle outline-none last:border-r-0 focus:z-10 focus:ring-2 focus:ring-primary focus:ring-inset',
                    editable(row, col) && col !== 'done' && 'cursor-text',
                    isEditing && 'p-0 ring-2 ring-primary ring-inset',
                    className,
                )}
            >
                {content}
            </td>
        );
    };

    const editorClass = 'h-10 w-full bg-surface px-2 text-body text-fg outline-none';

    return (
        <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="m-0 text-small text-fg-muted">{t('study_planner.block.sheet.hint')}</p>
                <div className="flex flex-wrap gap-2">
                    {hasPast && (
                        <button type="button" aria-pressed={showPast} onClick={() => setShowPast((v) => !v)} className="vtk-button vtk-button-sm">
                            <History className="size-4" aria-hidden="true" />
                            {showPast ? t('study_planner.block.sheet.hide_past') : t('study_planner.block.sheet.show_past')}
                        </button>
                    )}
                    <button type="button" onClick={onAddExam} className="vtk-button vtk-button-sm">
                        <GraduationCap className="size-4" aria-hidden="true" />
                        {t('study_planner.block.add_exam')}
                    </button>
                </div>
            </div>

            {/* Only scrolls sideways on a phone: on a wider screen the course list may float out of the table. */}
            <div className="rounded-card border border-border max-md:overflow-x-auto">
                <table ref={table} role="grid" aria-label={t('study_planner.block.sheet.label')} className="w-full table-fixed border-separate border-spacing-0 text-body max-md:min-w-[640px] [&>tbody>tr:last-child>td]:border-b-0">
                    <colgroup>
                        <col className="w-[4.5rem]" />
                        <col className="w-12" />
                        <col className="w-[30%]" />
                        <col />
                        <col className="w-28" />
                        <col className="w-14" />
                        <col className="w-16" />
                    </colgroup>
                    <thead>
                        <tr>
                            {(['date', 'day', 'course', 'what', 'kind', 'done'] as const).map((h, i) => (
                                <th
                                    key={h}
                                    scope="col"
                                    className={cn(
                                        'sticky top-0 z-20 border-r border-b border-border bg-surface-muted px-2 py-2 text-left text-small font-semibold text-fg-secondary',
                                        i === 0 && 'rounded-tl-card',
                                    )}
                                >
                                    {t(`study_planner.block.sheet.${h}`)}
                                </th>
                            ))}
                            <th scope="col" className="sticky top-0 z-20 rounded-tr-card border-b border-border bg-surface-muted">
                                <span className="sr-only">{t('study_planner.block.sheet.actions')}</span>
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((row, r) => {
                            const day = view.day(row.date);
                            const course = courseOf(row);
                            const own = view.course(course?.key ?? null);
                            const courseLabel = pending[`${row.key}:course`] ?? course?.label;
                            const isToday = row.date === today;
                            const first = r === 0 || rows[r - 1].date !== row.date;
                            const weekend = weekdayOf(row.date) >= 5;
                            const missed = row.kind === 'task' && !row.task.done && row.date < today;
                            const done = row.kind === 'task' && row.task.done;
                            const editingCol = editing?.key === row.key ? editing.col : null;
                            const what =
                                pending[`${row.key}:what`] ?? (row.kind === 'task' ? ownTitle(row.task) : row.kind === 'exam' ? (row.exam.time ?? '') : '');

                            const month = row.date.slice(0, 7);
                            const newMonth = r === 0 || rows[r - 1].date.slice(0, 7) !== month;

                            return [
                                newMonth && (
                                    <tr key={`month-${month}`} aria-hidden="true">
                                        <td colSpan={7} className="border-b border-border bg-surface-muted/60 px-2 py-1 text-caption font-semibold tracking-wide text-fg-muted uppercase">
                                            {new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'nl-BE', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
                                                new Date(`${row.date}T12:00:00Z`),
                                            )}
                                        </td>
                                    </tr>
                                ),
                                <tr
                                    key={row.key}
                                    className={cn(
                                        'group',
                                        isToday && 'bg-info-bg/60',
                                        row.kind === 'exam' && 'bg-danger-bg/50 font-semibold',
                                        row.date < today && 'text-fg-secondary',
                                    )}
                                >
                                    {cell(
                                        r,
                                        0,
                                        row,
                                        editingCol === 'date' ? (
                                            <CellInput
                                                type="date"
                                                initial={row.date}
                                                seed={null}
                                                className={editorClass}
                                                onCancel={() => go(r, 0, 'stay')}
                                                onCommit={(value, move) => {
                                                    commitDate(row, value);
                                                    go(r, 0, move);
                                                }}
                                            />
                                        ) : (
                                            first && (
                                                <span className={cn('tabular', isToday && 'font-semibold text-info-text')}>
                                                    {Number(row.date.slice(8))}/{row.date.slice(5, 7)}
                                                </span>
                                            )
                                        ),
                                        'whitespace-nowrap',
                                    )}
                                    <td className={cn('border-r border-b border-border px-2 whitespace-nowrap', weekend ? 'text-fg-muted' : 'text-fg-secondary')}>
                                        {first && weekdayName(row.date, locale, true).replace('.', '')}
                                    </td>
                                    {cell(
                                        r,
                                        1,
                                        row,
                                        editingCol === 'course' ? (
                                            <CoursePicker
                                                id={`sheet-${row.key}-course`}
                                                view={view}
                                                value={null}
                                                autoFocus
                                                floating
                                                initialQuery={editing?.seed ?? ''}
                                                inputClassName={editorClass}
                                                placeholder={courseLabel || t('study_planner.block.task.course_placeholder')}
                                                onDismiss={(how) => go(r, 1, how === 'escape' ? 'stay' : 'none')}
                                                onChange={(picked) => {
                                                    if (!picked) return;
                                                    commitCourse(row, picked);
                                                    // In an empty row, picking the course goes on to what to do for it.
                                                    if (row.kind === 'blank') setEditing({ key: row.key, col: 'what', seed: null });
                                                    else go(r, 1, 'down');
                                                }}
                                            />
                                        ) : courseLabel ? (
                                            <span
                                                style={own ? courseStyle(own.colour) : undefined}
                                                className={cn(
                                                    'inline-flex max-w-full items-center gap-1 rounded-full border py-0.5 pr-1.5 pl-2.5 text-small font-medium',
                                                    own ? 'plan-course-solid border-transparent' : 'border-border bg-surface-muted text-fg',
                                                )}
                                            >
                                                <span className="truncate">{courseLabel}</span>
                                                <ChevronDown className="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
                                            </span>
                                        ) : (
                                            <span className="text-fg-placeholder opacity-0 group-hover:opacity-100">{t('study_planner.block.sheet.course_ghost')}</span>
                                        ),
                                    )}
                                    {cell(
                                        r,
                                        2,
                                        row,
                                        editingCol === 'what' ? (
                                            <CellInput
                                                type={row.kind === 'exam' ? 'time' : 'text'}
                                                initial={what}
                                                seed={editing?.seed ?? null}
                                                placeholder={row.kind === 'exam' ? undefined : t('study_planner.block.task.title_placeholder')}
                                                className={editorClass}
                                                onCancel={() => {
                                                    forgetBlank(row);
                                                    go(r, 2, 'stay');
                                                }}
                                                onCommit={(value, move) => {
                                                    commitWhat(row, value);
                                                    go(r, 2, move);
                                                }}
                                            />
                                        ) : row.kind === 'exam' ? (
                                            <span className="uppercase">
                                                {t('study_planner.block.exam')}
                                                {what && <span className="ml-2 font-normal tabular normal-case">{what}</span>}
                                            </span>
                                        ) : (
                                            <span className={cn('block truncate', done && 'text-fg-muted line-through', missed && 'text-plan-catchup-text')}>
                                                {what ||
                                                    (row.kind === 'blank' && day.free ? (
                                                        <span className="text-fg-muted">{t('study_planner.block.free')}</span>
                                                    ) : (
                                                        <span className="text-fg-placeholder opacity-0 group-hover:opacity-100">
                                                            {t('study_planner.block.task.title_placeholder')}
                                                        </span>
                                                    ))}
                                            </span>
                                        ),
                                    )}
                                    {cell(
                                        r,
                                        3,
                                        row,
                                        row.kind === 'exam' ? (
                                            <Badge className="border-danger-border bg-danger-bg text-danger-text">{t('study_planner.block.exam')}</Badge>
                                        ) : row.kind === 'task' || what || course ? (
                                            missed ? (
                                                <Badge className="border-plan-catchup-border bg-plan-catchup-bg text-plan-catchup-text">{t('study_planner.block.missed')}</Badge>
                                            ) : (
                                                <Badge className="border-info-border bg-info-bg text-info-text">{t('study_planner.block.sheet.study')}</Badge>
                                            )
                                        ) : day.free ? (
                                            <Badge className="border-border bg-surface-muted text-fg-muted">{t('study_planner.block.free')}</Badge>
                                        ) : (
                                            !row.draft && (
                                                <Badge className="border-dashed border-border-strong text-fg-muted opacity-0 group-hover:opacity-100">
                                                    {t('study_planner.block.free')}
                                                </Badge>
                                            )
                                        ),
                                        row.kind === 'blank' && !row.draft && 'cursor-pointer',
                                    )}
                                    {cell(
                                        r,
                                        4,
                                        row,
                                        row.kind === 'task' && (
                                            <input
                                                type="checkbox"
                                                checked={row.task.done}
                                                tabIndex={-1}
                                                onChange={() => toggle(row, 'done')}
                                                aria-label={t('study_planner.block.sheet.done_label', { task: what || courseLabel || '' })}
                                                className={cn('size-4.5 cursor-pointer accent-primary', missed && 'outline outline-1 outline-plan-catchup-border')}
                                            />
                                        ),
                                        'text-center',
                                    )}
                                    <td className="border-b border-border px-1 whitespace-nowrap">
                                        <span className="flex justify-end gap-0.5 opacity-100 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                                            {row.kind !== 'blank' || !row.draft ? (
                                                <button
                                                    type="button"
                                                    tabIndex={-1}
                                                    onClick={() => addRow(row)}
                                                    aria-label={t('study_planner.block.sheet.add_row')}
                                                    title={t('study_planner.block.sheet.add_row')}
                                                    className="vtk-icon-button size-7"
                                                >
                                                    <Plus className="size-3.5" aria-hidden="true" />
                                                </button>
                                            ) : null}
                                            {row.kind !== 'blank' && (
                                                <button
                                                    type="button"
                                                    tabIndex={-1}
                                                    onClick={() =>
                                                        void run(row.kind === 'task' ? { op: 'deleteTask', id: row.task.id } : { op: 'deleteExam', id: row.exam.id })
                                                    }
                                                    aria-label={t('study_planner.block.sheet.delete_row')}
                                                    title={t('study_planner.block.sheet.delete_row')}
                                                    className="vtk-icon-button size-7"
                                                >
                                                    <Trash2 className="size-3.5" aria-hidden="true" />
                                                </button>
                                            )}
                                        </span>
                                    </td>
                                </tr>,
                            ];
                        })}
                    </tbody>
                </table>
            </div>
            {end === addDays(start, MAX_DAYS) && <p className="m-0 text-small text-fg-muted">{t('study_planner.block.sheet.cut_off')}</p>}
        </div>
    );
}

function Badge({ className, children }: { className?: string; children: ReactNode }) {
    return <span className={cn('inline-flex rounded-full border px-2 py-0.5 text-caption font-semibold', className)}>{children}</span>;
}

/**
 * The input of a cell being edited. Enter saves and goes down, Tab right (Shift+Tab left), the
 * arrow keys up and down save and move as well; Escape undoes; clicking elsewhere saves.
 */
function CellInput({
    type,
    initial,
    seed,
    placeholder,
    className,
    onCommit,
    onCancel,
}: {
    type: 'text' | 'date' | 'time';
    initial: string;
    /** The letter typed on the selected cell, which replaces what was in it. */
    seed: string | null;
    placeholder?: string;
    className: string;
    onCommit: (value: string, move: Move) => void;
    onCancel: () => void;
}) {
    const finished = useRef(false);
    const finish = (value: string | null, move: Move) => {
        if (finished.current) return;
        finished.current = true;
        if (value === null) onCancel();
        else onCommit(value, move);
    };
    return (
        <input
            autoFocus
            type={type}
            defaultValue={seed ?? initial}
            maxLength={type === 'text' ? 300 : undefined}
            placeholder={placeholder}
            onFocus={(e) => {
                if (type !== 'text') return;
                if (seed === null) e.currentTarget.select();
                else e.currentTarget.setSelectionRange(seed.length, seed.length);
            }}
            onBlur={(e) => finish(e.currentTarget.value, 'none')}
            onKeyDown={(e) => {
                const value = e.currentTarget.value;
                if (e.key === 'Enter') {
                    e.preventDefault();
                    finish(value, 'down');
                } else if (e.key === 'Tab') {
                    e.preventDefault();
                    finish(value, e.shiftKey ? 'left' : 'right');
                } else if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    finish(null, 'stay');
                } else if (type === 'text' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                    e.preventDefault();
                    finish(value, e.key === 'ArrowUp' ? 'up' : 'down');
                }
            }}
            className={className}
        />
    );
}
