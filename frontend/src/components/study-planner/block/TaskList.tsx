'use client';

import { cn } from '@/lib/utils';
import type { StudyPlannerTask, StudyPlannerTaskInput } from '@/types/entities';
import { CalendarArrowUp, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PlannerApi } from '../useStudyPlanner';
import CoursePicker from './CoursePicker';
import { TaskForm } from './Forms';
import { courseStyle, type BlokView } from './model';

type Editing = { id: string; field: 'title' | 'course' | 'all' };

/**
 * The tasks of a day, edited in place like cells of a sheet: click what to do and type, Enter or
 * clicking away saves, Escape undoes; click the course to pick another. The calendar button opens
 * the whole task, to move it to another day.
 */
export default function TaskList({ tasks, view, api }: { tasks: StudyPlannerTask[]; view: BlokView; api: PlannerApi }) {
    const { t } = useTranslation();
    const [editing, setEditing] = useState<Editing | null>(null);
    // What was just typed, shown until the planner comes back with it.
    const [pending, setPending] = useState<{ id: string; title: string } | null>(null);
    const { run, busy } = api;

    if (tasks.length === 0) return null;
    return (
        <ul className="m-0 flex list-none flex-col p-0">
            {tasks.map((task) => {
                const course = view.course(task.subject);
                const courseLabel = course?.label ?? task.subjectLabel;
                // Without a title of its own, the backend stores the course's name as the title.
                const ownTitle = courseLabel && task.title === courseLabel ? '' : task.title;
                const shownTitle = pending?.id === task.id ? pending.title : ownTitle;
                const missed = !task.done && task.date < view.today;
                const label = courseLabel && ownTitle ? `${courseLabel}: ${ownTitle}` : courseLabel || ownTitle;
                const field = editing?.id === task.id ? editing.field : null;
                const update = (patch: Partial<StudyPlannerTaskInput>) =>
                    run({ op: 'updateTask', id: task.id, task: { date: task.date, subject: task.subject, title: ownTitle, ...patch } });

                if (field === 'all') {
                    return (
                        <li key={task.id} className="border-t border-border py-3 first:border-t-0">
                            <TaskForm
                                view={view}
                                date={task.date}
                                task={task}
                                withDate
                                busy={busy}
                                onSubmit={async (input) => {
                                    const ok = await run({ op: 'updateTask', id: task.id, task: input });
                                    if (ok) setEditing(null);
                                    return ok;
                                }}
                                onCancel={() => setEditing(null)}
                            />
                        </li>
                    );
                }

                const saveTitle = async (value: string) => {
                    setEditing(null);
                    const title = value.trim();
                    // A task needs a course or a title; emptying the only one undoes the change.
                    if (title === ownTitle || (!title && !task.subject)) return;
                    setPending({ id: task.id, title });
                    await update({ title });
                    setPending(null);
                };

                return (
                    <li
                        key={task.id}
                        className="group flex items-start gap-3 border-t border-border py-1.5 first:border-t-0"
                        style={course ? courseStyle(course.colour) : undefined}
                    >
                        <input
                            type="checkbox"
                            checked={task.done}
                            disabled={busy}
                            onChange={(e) => void run({ op: 'taskDone', id: task.id, value: e.target.checked })}
                            aria-label={label}
                            className="mt-2.5 size-4.5 shrink-0 cursor-pointer accent-primary"
                        />
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1">
                            {field === 'course' ? (
                                <div className="w-full">
                                    <CoursePicker
                                        id={`task-${task.id}-course`}
                                        view={view}
                                        value={null}
                                        autoFocus
                                        onDismiss={() => setEditing(null)}
                                        onChange={(picked) => {
                                            setEditing(null);
                                            if (picked && picked.key !== task.subject) void update({ subject: picked.key });
                                        }}
                                        placeholder={courseLabel ?? t('study_planner.block.task.course_placeholder')}
                                    />
                                </div>
                            ) : (
                                courseLabel && (
                                    <button
                                        type="button"
                                        onClick={() => setEditing({ id: task.id, field: 'course' })}
                                        aria-label={t('study_planner.block.task.edit_course', { task: label })}
                                        className="-mx-1 inline-flex max-w-full items-center gap-1.5 rounded-control px-1 py-1 text-left text-body font-semibold text-fg hover:bg-surface-hover"
                                    >
                                        <span
                                            aria-hidden="true"
                                            className={cn('inline-block size-2.5 shrink-0 rounded-[3px]', course ? 'plan-course-fill' : 'bg-neutral-300')}
                                        />
                                        <span className="min-w-0 break-words">{courseLabel}</span>
                                    </button>
                                )
                            )}
                            {field === 'title' ? (
                                <input
                                    autoFocus
                                    defaultValue={shownTitle}
                                    maxLength={300}
                                    aria-label={t('study_planner.block.task.title')}
                                    placeholder={t('study_planner.block.task.title_placeholder')}
                                    onFocus={(e) => e.currentTarget.select()}
                                    onBlur={(e) => void saveTitle(e.currentTarget.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            e.preventDefault();
                                            e.currentTarget.blur();
                                        }
                                        if (e.key === 'Escape') {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            setEditing(null);
                                        }
                                    }}
                                    className="vtk-input h-8 min-w-32 flex-1 px-2 py-1"
                                />
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => setEditing({ id: task.id, field: 'title' })}
                                    aria-label={t('study_planner.block.task.edit', { task: label })}
                                    className={cn(
                                        '-mx-1 min-h-8 min-w-16 flex-1 cursor-text rounded-control px-1 py-1 text-left text-body break-words hover:bg-surface-hover',
                                        shownTitle
                                            ? task.done
                                                ? 'text-fg-muted line-through'
                                                : 'text-fg'
                                            : 'text-fg-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
                                    )}
                                >
                                    {shownTitle || t('study_planner.block.task.title_placeholder')}
                                </button>
                            )}
                            {missed && field !== 'title' && (
                                <span className="text-caption font-semibold text-plan-catchup-text">{t('study_planner.block.missed')}</span>
                            )}
                        </div>
                        <span className="mt-0.5 flex shrink-0 gap-0.5 opacity-100 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                            <button
                                type="button"
                                onClick={() => setEditing({ id: task.id, field: 'all' })}
                                aria-label={t('study_planner.block.task.move', { task: label })}
                                title={t('study_planner.block.task.move', { task: label })}
                                className="vtk-icon-button size-7"
                            >
                                <CalendarArrowUp className="size-3.5" aria-hidden="true" />
                            </button>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => void run({ op: 'deleteTask', id: task.id })}
                                aria-label={t('study_planner.block.task.delete', { task: label })}
                                title={t('study_planner.block.task.delete', { task: label })}
                                className="vtk-icon-button size-7"
                            >
                                <Trash2 className="size-3.5" aria-hidden="true" />
                            </button>
                        </span>
                    </li>
                );
            })}
        </ul>
    );
}
