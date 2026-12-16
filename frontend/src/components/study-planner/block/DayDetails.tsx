'use client';

import { cn } from '@/lib/utils';
import { Check, Coffee, GraduationCap, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useState, type ElementType } from 'react';
import { useTranslation } from 'react-i18next';
import { longDay } from '../time';
import type { PlannerApi } from '../useStudyPlanner';
import { ExamForm, TaskForm } from './Forms';
import { clockTime, courseStyle, duration, timerTotals, type BlokView } from './model';
import TaskList from './TaskList';
import Timer, { useNow } from './Timer';
import type { VtkStudyHandle } from './useVtkStudy';

/**
 * Everything about one day of the "Blok" calendar: whether it is free, its exams, what to study
 * (tick off, change, add), and the time studied; today also has the timer. Shown in the panel
 * beside the month and in the dialog of the week view.
 */
export default function DayDetails({
    date,
    view,
    api,
    vtk,
    onToday,
    Title = 'h2',
}: {
    date: string;
    view: BlokView;
    api: PlannerApi;
    vtk: VtkStudyHandle;
    /** Shows a button back to today, on another day. */
    onToday?: () => void;
    /** The heading element: the dialog passes its DialogTitle. */
    Title?: ElementType;
}) {
    const { t, i18n } = useTranslation();
    const locale = i18n.language;
    const { run, busy, error } = api;
    const [examForm, setExamForm] = useState<{ date: string; id: string } | null>(null);
    // The form to add a task stays closed until asked for, as in the VTK app: two empty fields and a
    // grey button on every day was more in the way than a help. Once open it stays, for the next task.
    const [adding, setAdding] = useState(false);
    const day = view.day(date);
    const isToday = date === view.today;
    const linked = Boolean(vtk.study?.available);
    const now = useNow(!linked && day.sessions.some((s) => !s.end));
    const editing = examForm?.date === date ? examForm.id : null;
    const studied = linked ? (vtk.study?.days[date] ?? 0) * 1000 : timerTotals(day.sessions, now).studied;

    return (
        <div className="flex flex-col gap-5 text-left">
            <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                    {isToday && <p className="m-0 text-caption font-semibold tracking-wide text-info-text uppercase">{t('study_planner.block.today')}</p>}
                    <Title className={cn('m-0 text-title-lg font-semibold text-page-title first-letter:uppercase', !onToday && 'pr-10')}>{longDay(date, locale)}</Title>
                    {day.free && <p className="m-0 mt-0.5 text-body text-fg-muted">{t('study_planner.block.day.free_note')}</p>}
                </div>
                {onToday && !isToday && (
                    <button type="button" onClick={onToday} className="shrink-0 rounded-full bg-surface-muted px-3 py-1.5 text-small font-semibold text-fg hover:bg-surface-hover">
                        {t('study_planner.block.today')}
                    </button>
                )}
            </div>

            {isToday && <Timer sessions={day.sessions} api={api} vtk={vtk} />}

            {(day.exams.length > 0 || editing === 'new') && (
                <section>
                    <h3 className="m-0 mb-2 text-caption font-semibold tracking-wide text-fg-muted uppercase">{t('study_planner.block.day.exams')}</h3>
                    <ul className="m-0 flex list-none flex-col gap-2 p-0">
                        {day.exams.map((exam) =>
                            editing === exam.id ? (
                                <li key={exam.id}>
                                    <ExamForm
                                        view={view}
                                        date={date}
                                        exam={exam}
                                        busy={busy}
                                        onSubmit={async (input) => {
                                            const ok = await run({ op: 'updateExam', id: exam.id, exam: input });
                                            if (ok) setExamForm(null);
                                            return ok;
                                        }}
                                        onCancel={() => setExamForm(null)}
                                    />
                                </li>
                            ) : (
                                <li
                                    key={exam.id}
                                    style={courseStyle(view.course(exam.subject)?.colour ?? 0)}
                                    className="plan-course-solid flex items-center gap-3 rounded-control px-3 py-2.5"
                                >
                                    <GraduationCap className="size-4 shrink-0" aria-hidden="true" />
                                    <span className="min-w-0 flex-1 text-body font-semibold">
                                        {view.course(exam.subject)?.label ?? exam.subjectLabel}
                                        {exam.time && <span className="ml-2 font-normal opacity-80">{exam.time}</span>}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setExamForm({ date, id: exam.id })}
                                        aria-label={t('study_planner.block.day.edit_exam')}
                                        className="inline-flex size-7 items-center justify-center rounded-full hover:bg-white/15"
                                    >
                                        <Pencil className="size-3.5" aria-hidden="true" />
                                    </button>
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void run({ op: 'deleteExam', id: exam.id })}
                                        aria-label={t('study_planner.block.day.delete_exam')}
                                        className="inline-flex size-7 items-center justify-center rounded-full hover:bg-white/15"
                                    >
                                        <Trash2 className="size-3.5" aria-hidden="true" />
                                    </button>
                                </li>
                            ),
                        )}
                        {editing === 'new' && (
                            <li>
                                <ExamForm
                                    view={view}
                                    date={date}
                                    busy={busy}
                                    onSubmit={async (input) => {
                                        const ok = await run({ op: 'addExam', exam: input });
                                        if (ok) setExamForm(null);
                                        return ok;
                                    }}
                                    onCancel={() => setExamForm(null)}
                                />
                            </li>
                        )}
                    </ul>
                </section>
            )}

            <section>
                <h3 className="m-0 mb-1 text-caption font-semibold tracking-wide text-fg-muted uppercase">{t('study_planner.block.day.tasks')}</h3>
                {day.tasks.length === 0 && !adding && (
                    <p className="m-0 mb-2 text-body text-fg-muted">
                        {day.free ? (isToday ? t('study_planner.block.today_free') : t('study_planner.block.day.free_nothing')) : t('study_planner.block.day.no_tasks')}
                    </p>
                )}
                <TaskList tasks={day.tasks} view={view} api={api} />
                {adding ? (
                    <div className="mt-3 border-t border-border pt-3">
                        <TaskForm
                            view={view}
                            date={date}
                            busy={busy}
                            compact
                            autoFocus
                            cancelLabel={t('study_planner.block.day.done_adding')}
                            onCancel={() => setAdding(false)}
                            onSubmit={(input) => run({ op: 'addTask', task: input })}
                        />
                    </div>
                ) : (
                    <button
                        type="button"
                        onClick={() => setAdding(true)}
                        className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-card border-[1.5px] border-dashed border-border-strong text-body font-semibold text-fg hover:bg-surface-hover"
                    >
                        <Plus className="size-4" aria-hidden="true" />
                        {t('study_planner.block.day.add_task')}
                    </button>
                )}
            </section>

            {!isToday && studied > 0 && (
                <section>
                    <h3 className="m-0 mb-1 text-small font-semibold text-fg-muted">{t('study_planner.block.day.studied', { time: duration(studied, locale) })}</h3>
                    {!linked && (
                        <ul className="m-0 flex list-none flex-col p-0">
                            {day.sessions.map((s) => (
                                <li key={s.id} className="flex items-center gap-3 border-t border-border py-1.5 text-body tabular text-fg first:border-t-0">
                                    <span className="flex-1">
                                        {clockTime(new Date(s.start), locale)}–{s.end ? clockTime(new Date(s.end), locale) : t('study_planner.block.day.running')}
                                        <span className="ml-2 text-fg-muted">{duration(timerTotals([s], now).studied, locale)}</span>
                                    </span>
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void run({ op: 'deleteSession', id: s.id })}
                                        aria-label={t('study_planner.block.day.delete_session')}
                                        className="vtk-icon-button size-7"
                                    >
                                        <X className="size-3.5" aria-hidden="true" />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            )}

            <div className="flex flex-wrap gap-2">
                {editing === null && (
                    <button type="button" onClick={() => setExamForm({ date, id: 'new' })} className="vtk-button vtk-button-sm rounded-full">
                        <GraduationCap className="size-4" aria-hidden="true" />
                        {t('study_planner.block.day.add_exam')}
                    </button>
                )}
                <button
                    type="button"
                    aria-pressed={day.free}
                    disabled={busy}
                    onClick={() => void run({ op: 'freeDay', date, value: !day.free })}
                    className={cn('vtk-button vtk-button-sm rounded-full', day.free && 'vtk-button-primary')}
                >
                    {day.free ? <Check className="size-4" aria-hidden="true" /> : <Coffee className="size-4" aria-hidden="true" />}
                    {t('study_planner.block.day.free')}
                </button>
            </div>
            {error && (
                <p role="alert" className="m-0 text-body text-danger-text">
                    {error}
                </p>
            )}
        </div>
    );
}
