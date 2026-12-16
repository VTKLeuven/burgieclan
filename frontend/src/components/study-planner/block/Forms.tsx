'use client';

import { cn } from '@/lib/utils';
import type { StudyPlannerExam, StudyPlannerExamInput, StudyPlannerTask, StudyPlannerTaskInput } from '@/types/entities';
import { Plus } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import CoursePicker, { type PickedCourse } from './CoursePicker';
import { EXAM_MINUTES, examMinutes, type BlokView } from './model';

/**
 * Adds a task to a day, or changes one: a course (optional) and what to do for it ("H1-H3").
 * With `withDate`, the date can be changed too, to move the task to another day.
 */
export function TaskForm({
    view,
    date,
    task,
    withDate = false,
    compact = false,
    autoFocus = false,
    cancelLabel,
    busy,
    onSubmit,
    onCancel,
}: {
    view: BlokView;
    date: string;
    task?: StudyPlannerTask;
    withDate?: boolean;
    /** One field under the other, for a narrow column. */
    compact?: boolean;
    /** Starts in the course field, and goes back to it after each task added: several in a row. */
    autoFocus?: boolean;
    cancelLabel?: string;
    busy: boolean;
    onSubmit: (input: StudyPlannerTaskInput) => Promise<boolean>;
    onCancel?: () => void;
}) {
    const { t } = useTranslation();
    const id = useId();
    const [course, setCourse] = useState<PickedCourse | null>(
        task?.subject ? { key: task.subject, label: view.course(task.subject)?.label ?? task.subjectLabel ?? task.subject } : null,
    );
    const [title, setTitle] = useState(task?.title ?? '');
    const [day, setDay] = useState(task?.date ?? date);
    const titleRef = useRef<HTMLInputElement>(null);
    const ready = Boolean(title.trim() || course) && Boolean(day);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!ready) return;
        // A course on its own is a plan too; the backend then uses its name as the title.
        const sameAsCourse = course && title.trim() === course.label;
        if (await onSubmit({ date: day, subject: course?.key ?? null, title: sameAsCourse ? '' : title.trim() })) {
            if (!task) {
                setTitle('');
                setCourse(null);
                requestAnimationFrame(() => document.getElementById(`${id}-course`)?.focus());
            }
        }
    };

    // Picking a course moves on to what to do for it, so a task is typed in one go: course, Enter, title, Enter.
    const pickCourse = (picked: PickedCourse | null) => {
        setCourse(picked);
        if (picked) requestAnimationFrame(() => titleRef.current?.focus());
    };

    // Sized by the column it sits in, not by the window: the panel beside the month is narrow on any screen.
    return (
        <div className="@container">
            <form
                onSubmit={submit}
                className={cn(
                    'grid gap-2',
                    compact || !withDate
                        ? 'grid-cols-[minmax(0,1fr)_auto]'
                        : 'grid-cols-[minmax(0,1fr)_9.5rem] @xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_9.5rem]',
                )}
            >
                <div className={cn('min-w-0', compact || !withDate ? 'col-span-2' : 'col-span-2 @xl:col-span-1')}>
                    <label htmlFor={`${id}-course`} className="sr-only">
                        {t('study_planner.block.task.course')}
                    </label>
                    <CoursePicker
                        id={`${id}-course`}
                        view={view}
                        value={course}
                        autoFocus={autoFocus}
                        onChange={pickCourse}
                        placeholder={t('study_planner.block.task.course_placeholder')}
                    />
                </div>
                <div className={cn('min-w-0', !compact && !withDate && 'col-span-2')}>
                    <label htmlFor={`${id}-title`} className="sr-only">
                        {t('study_planner.block.task.title')}
                    </label>
                    <input
                        ref={titleRef}
                        id={`${id}-title`}
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Escape' && onCancel) {
                                e.stopPropagation();
                                onCancel();
                            }
                        }}
                        maxLength={300}
                        placeholder={t('study_planner.block.task.title_placeholder')}
                        className="vtk-input w-full"
                    />
                </div>
                {withDate && (
                    <div className="min-w-0">
                        <label htmlFor={`${id}-date`} className="sr-only">
                            {t('study_planner.block.task.date')}
                        </label>
                        <input id={`${id}-date`} type="date" value={day} onChange={(e) => setDay(e.target.value)} required className="vtk-input w-full" />
                    </div>
                )}
                {compact ? (
                    <>
                        <button
                            type="submit"
                            disabled={busy || !ready}
                            aria-label={t('study_planner.block.task.add')}
                            title={t('study_planner.block.task.add')}
                            className="vtk-button vtk-button-primary h-full px-3"
                        >
                            <Plus className="size-4" aria-hidden="true" />
                        </button>
                        {onCancel && (
                            <div className="col-span-2 flex justify-end">
                                <button type="button" onClick={onCancel} className="vtk-button vtk-button-sm">
                                    {cancelLabel ?? t('study_planner.block.cancel')}
                                </button>
                            </div>
                        )}
                    </>
                ) : (
                    <div className="col-span-full flex flex-wrap justify-end gap-2">
                        {onCancel && (
                            <button type="button" onClick={onCancel} className="vtk-button vtk-button-sm">
                                {t('study_planner.block.cancel')}
                            </button>
                        )}
                        <button type="submit" disabled={busy || !ready} className="vtk-button vtk-button-sm vtk-button-primary">
                            {task ? t('study_planner.block.save') : t('study_planner.block.task.add')}
                        </button>
                    </div>
                )}
            </form>
        </div>
    );
}

/** Puts an exam in the calendar, or changes one: course, date and (optionally) time. */
export function ExamForm({
    view,
    date,
    exam,
    busy,
    onSubmit,
    onCancel,
}: {
    view: BlokView;
    date: string;
    exam?: StudyPlannerExam;
    busy: boolean;
    onSubmit: (input: StudyPlannerExamInput) => Promise<boolean>;
    onCancel?: () => void;
}) {
    const { t } = useTranslation();
    const id = useId();
    const [course, setCourse] = useState<PickedCourse | null>(exam ? { key: exam.subject, label: exam.subjectLabel } : null);
    const [day, setDay] = useState(exam?.date ?? date);
    const [time, setTime] = useState(exam?.time ?? '');
    // In hours, as people say it; three unless set otherwise.
    const [hours, setHours] = useState(String((exam ? examMinutes(exam) : EXAM_MINUTES) / 60));
    const minutes = Math.round(Number(hours.replace(',', '.')) * 60);
    const hoursValid = Number.isFinite(minutes) && minutes >= 15 && minutes <= 720;
    const [tried, setTried] = useState(false);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        setTried(true);
        if (!course || !day || !hoursValid) return;
        await onSubmit({ subject: course.key, date: day, time: time || null, duration: minutes === EXAM_MINUTES ? null : minutes });
    };

    return (
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-3">
            <div className="vtk-field min-w-0 sm:col-span-3">
                <label htmlFor={`${id}-course`} className="vtk-field-label">
                    {t('study_planner.block.exam_form.course')}
                </label>
                <CoursePicker
                    id={`${id}-course`}
                    view={view}
                    value={course}
                    onChange={setCourse}
                    placeholder={t('study_planner.block.exam_form.course_placeholder')}
                    invalid={tried && !course}
                />
            </div>
            <div className="vtk-field min-w-0">
                <label htmlFor={`${id}-date`} className="vtk-field-label">
                    {t('study_planner.block.exam_form.date')}
                </label>
                <input id={`${id}-date`} type="date" value={day} onChange={(e) => setDay(e.target.value)} required className="vtk-input w-full" />
            </div>
            <div className="vtk-field min-w-0">
                <label htmlFor={`${id}-time`} className="vtk-field-label">
                    {t('study_planner.block.exam_form.time')}
                </label>
                <input id={`${id}-time`} type="time" value={time} onChange={(e) => setTime(e.target.value)} className="vtk-input w-full" />
            </div>
            <div className="vtk-field min-w-0">
                <label htmlFor={`${id}-hours`} className="vtk-field-label">
                    {t('study_planner.block.exam_form.duration')}
                </label>
                <input
                    id={`${id}-hours`}
                    type="number"
                    inputMode="decimal"
                    min={0.25}
                    max={12}
                    step={0.25}
                    value={hours}
                    onChange={(e) => setHours(e.target.value)}
                    aria-invalid={!hoursValid || undefined}
                    className={cn('vtk-input w-full', !hoursValid && 'border-danger')}
                />
            </div>
            {tried && !course && <p className="vtk-error-text m-0 sm:col-span-3">{t('study_planner.block.exam_form.pick_course')}</p>}
            <div className="flex flex-wrap justify-end gap-2 sm:col-span-3">
                {onCancel && (
                    <button type="button" onClick={onCancel} className="vtk-button vtk-button-sm">
                        {t('study_planner.block.cancel')}
                    </button>
                )}
                <button type="submit" disabled={busy || !hoursValid} className="vtk-button vtk-button-sm vtk-button-primary">
                    {exam ? t('study_planner.block.save') : t('study_planner.block.exam_form.add')}
                </button>
            </div>
        </form>
    );
}
