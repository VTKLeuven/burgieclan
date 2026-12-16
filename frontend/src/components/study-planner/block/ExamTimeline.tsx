'use client';

import { cn } from '@/lib/utils';
import { ChevronDown, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dayDistance, shortDay, weekdayName } from '../time';
import { courseStyle, type BlokView } from './model';

/**
 * "Your exams" as a timeline, as in the VTK app: per course the day of its exam, a dot in its
 * colour on a line, how far off it is, the time and how many of its tasks are done. Clicking one
 * opens that day in the calendar. It can be folded away.
 */
export default function ExamTimeline({ view, onSelect, onAdd }: { view: BlokView; onSelect: (date: string) => void; onAdd: () => void }) {
    const { t, i18n } = useTranslation();
    const locale = i18n.language;
    const [open, setOpen] = useState(true);
    const planned = view.courses.filter((c) => c.exam).length;
    const month = (date: string) =>
        new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'nl-BE', { month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`)).replace('.', '');

    return (
        <section className="rounded-card border border-border bg-surface px-5 pt-4 pb-2">
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
                className={cn('flex w-full items-center gap-3 text-left', !open && 'pb-2')}
            >
                <h3 className="m-0 flex-1 text-title font-semibold text-fg">{t('study_planner.block.timeline.title')}</h3>
                <span className="text-small text-fg-muted">{t('study_planner.block.timeline.count', { count: planned })}</span>
                <ChevronDown className={cn('size-5 text-icon transition-transform', open && 'rotate-180')} aria-hidden="true" />
            </button>
            {open && (
                <ol className="m-0 mt-4 list-none p-0">
                    {view.courses.map((c, index) => {
                        const exam = c.exam;
                        const last = index === view.courses.length - 1;
                        const past = Boolean(exam && exam.date < view.today);
                        const meta = [
                            exam ? (past ? shortDay(exam.date, locale) : dayDistance(exam.date, view.today, locale)) : t('study_planner.block.no_exam'),
                            exam?.time ?? null,
                            c.tasks > 0 ? t('study_planner.block.tasks_ratio', { done: c.done, total: c.tasks }) : null,
                        ]
                            .filter(Boolean)
                            .join(' · ');
                        return (
                            <li key={c.key} style={courseStyle(c.colour)}>
                                <button
                                    type="button"
                                    disabled={!exam}
                                    onClick={() => exam && onSelect(exam.date)}
                                    className="-mx-2 flex w-[calc(100%+1rem)] gap-4 rounded-control px-2 text-left hover:bg-surface-hover disabled:cursor-default disabled:hover:bg-transparent"
                                >
                                    <span className="w-10 shrink-0 pt-0.5 text-right">
                                        {exam && (
                                            <>
                                                <span className={cn('block text-title leading-5 font-semibold tabular', past ? 'text-fg-muted' : 'text-fg')}>
                                                    {Number(exam.date.slice(8))}
                                                </span>
                                                <span className="block text-caption leading-4 text-fg-muted">
                                                    {weekdayName(exam.date, locale, true).replace('.', '')} {month(exam.date)}
                                                </span>
                                            </>
                                        )}
                                    </span>
                                    <span aria-hidden="true" className="flex w-3 shrink-0 flex-col items-center">
                                        <span className={cn('mt-1 size-3 shrink-0 rounded-full plan-course-fill', past && 'opacity-50')} />
                                        {!last && <span className="mt-0.5 w-0.5 flex-1 bg-border-strong" />}
                                    </span>
                                    <span className="min-w-0 flex-1 pb-4">
                                        <span className={cn('block text-body leading-5 font-semibold', past ? 'text-fg-muted' : 'text-fg')}>{c.label}</span>
                                        <span className="block text-small text-fg-muted">{meta}</span>
                                        {c.missed > 0 && (
                                            <span className="block text-caption font-medium text-plan-catchup-text">
                                                {t('study_planner.block.n_missed', { count: c.missed })}
                                            </span>
                                        )}
                                    </span>
                                </button>
                            </li>
                        );
                    })}
                    <li>
                        <button
                            type="button"
                            onClick={onAdd}
                            className="flex min-h-11 items-center gap-2 pl-14 text-body font-semibold text-fg hover:underline"
                        >
                            <Plus className="size-4" aria-hidden="true" />
                            {t('study_planner.block.add_exam')}
                        </button>
                    </li>
                </ol>
            )}
        </section>
    );
}
