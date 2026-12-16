'use client';

import { Dialog } from '@/components/ui/Dialog';
import { cn } from '@/lib/utils';
import { DialogTitle } from '@headlessui/react';
import { ArrowRight, ExternalLink, FileJson } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { mondayOf, shortDay } from '../time';
import type { PlannerApi } from '../useStudyPlanner';
import BlockCalendar from './BlockCalendar';
import BlockDayDialog from './BlockDayDialog';
import BlockSheet from './BlockSheet';
import BlokFileDialog from './BlokFileDialog';
import DayDetails from './DayDetails';
import ExamTimeline from './ExamTimeline';
import { ExamForm } from './Forms';
import { buildBlok, KURT_URL, timerTotals } from './model';
import Timer from './Timer';
import { useVtkStudy } from './useVtkStudy';
import WeekBoard from './WeekBoard';

type Layout = 'month' | 'week' | 'list';
const LAYOUTS: Layout[] = ['month', 'week', 'list'];
/** The layout last chosen, kept in this browser. */
const LAYOUT_KEY = 'study-planner.block.layout';

/**
 * The "Blok" tab: a calendar the student fills in themselves. Exams go on their day; each day gets
 * what they want to do for which course, ticked off once done; days can be kept free. A month with
 * the chosen day beside it, a week as a board, or a list that reads and types like a sheet. The study timer is "Samen blokken" of the VTK
 * app for accounts that signed in through VTK. Nothing is planned for the student, and no
 * timetable is needed.
 */
export default function BlockPlanner({ api }: { api: PlannerApi }) {
    const { t, i18n } = useTranslation();
    const locale = i18n.language;
    const { state, run, busy, error } = api;
    const view = useMemo(() => buildBlok(state), [state]);
    const vtk = useVtkStudy();
    const [layout, setLayoutState] = useState<Layout>('month');
    useEffect(() => {
        const stored = localStorage.getItem(LAYOUT_KEY) as Layout | null;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only there after hydration
        if (stored && LAYOUTS.includes(stored)) setLayoutState(stored);
    }, []);
    const setLayout = (next: Layout) => {
        setLayoutState(next);
        localStorage.setItem(LAYOUT_KEY, next);
    };
    const [selected, setSelected] = useState(state.today);
    const [month, setMonth] = useState(() => state.today.slice(0, 7));
    const [week, setWeek] = useState(() => mondayOf(state.today));
    const [opened, setOpened] = useState<string | null>(null);
    const [addingExam, setAddingExam] = useState(false);
    const [fileOpen, setFileOpen] = useState(false);

    const linked = Boolean(vtk.study?.available);
    const studiedOn = (date: string) =>
        linked ? (vtk.study?.days[date] ?? 0) * 1000 : timerTotals(view.day(date).sessions.filter((s) => s.end), 0).studied;
    const nextLabel = view.next ? (view.course(view.next.exam.subject)?.label ?? view.next.exam.subjectLabel) : '';

    return (
        <>
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="m-0 text-title-lg font-semibold text-page-title">
                        {view.next
                            ? view.next.days === 0
                                ? t('study_planner.block.exam_today', { course: nextLabel })
                                : t('study_planner.block.countdown', { count: view.next.days })
                            : t('study_planner.block.title')}
                    </h2>
                    <p className="m-0 mt-0.5 text-body text-fg-secondary">
                        {view.next && view.next.days > 0
                            ? t('study_planner.block.next_exam', { course: nextLabel, date: shortDay(view.next.exam.date, locale) })
                            : t('study_planner.block.intro')}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => setFileOpen(true)} className="vtk-button vtk-button-sm">
                        <FileJson className="size-4" aria-hidden="true" />
                        {t('study_planner.block.file.button')}
                    </button>
                    <div className="vtk-tabs" role="group" aria-label={t('study_planner.block.view_label')}>
                        {LAYOUTS.map((key) => (
                            <button key={key} type="button" aria-pressed={layout === key} onClick={() => setLayout(key)} className={cn('vtk-tab', layout === key && 'is-active')}>
                                {t(`study_planner.block.views.${key}`)}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {view.missed.length > 0 && (
                <div role="status" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-card border border-plan-catchup-border bg-plan-catchup-bg px-4 py-3 text-body text-plan-catchup-text">
                    <p className="m-0">
                        <strong className="font-semibold">{t('study_planner.block.catch_up', { count: view.missed.length })}</strong> {t('study_planner.block.catch_up_hint')}
                    </p>
                    <button type="button" disabled={busy} onClick={() => void run({ op: 'catchUp', date: view.today })} className="vtk-button vtk-button-sm">
                        <ArrowRight className="size-4" aria-hidden="true" />
                        {t('study_planner.block.catch_up_button')}
                    </button>
                </div>
            )}

            {layout === 'month' ? (
                <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
                    <div className="min-w-0">
                        <BlockCalendar view={view} month={month} selected={selected} studiedOn={studiedOn} onMonth={setMonth} onSelect={setSelected} />
                        <div className="mt-6">
                            <ExamTimeline
                                view={view}
                                onSelect={(date) => {
                                    setSelected(date);
                                    setMonth(date.slice(0, 7));
                                }}
                                onAdd={() => setAddingExam(true)}
                            />
                        </div>
                    </div>
                    <aside className="vtk-panel min-w-0 p-5 lg:sticky lg:top-4">
                        <DayDetails
                            key={selected}
                            date={selected}
                            view={view}
                            api={api}
                            vtk={vtk}
                            onToday={() => {
                                setSelected(view.today);
                                setMonth(view.today.slice(0, 7));
                            }}
                        />
                        <KurtCard className="mt-5" />
                    </aside>
                </div>
            ) : (
                <div className="mt-3 flex flex-col gap-4">
                    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_280px]">
                        <Timer sessions={view.day(view.today).sessions} api={api} vtk={vtk} layout="bar" />
                        <KurtCard />
                    </div>
                    {layout === 'week' ? (
                        <WeekBoard view={view} api={api} week={week} studiedOn={studiedOn} onWeek={setWeek} onOpen={setOpened} />
                    ) : (
                        <BlockSheet view={view} api={api} onAddExam={() => setAddingExam(true)} />
                    )}
                </div>
            )}

            {error && !opened && !addingExam && !fileOpen && (
                <p role="alert" className="m-0 mt-4 text-body text-danger-text">
                    {error}
                </p>
            )}

            <BlokFileDialog isOpen={fileOpen} onClose={() => setFileOpen(false)} view={view} api={api} />
            <BlockDayDialog date={opened} view={view} api={api} vtk={vtk} onClose={() => setOpened(null)} />
            <Dialog isOpen={addingExam} onClose={() => setAddingExam(false)} size="lg">
                <div className="text-left">
                    <DialogTitle as="h2" className="m-0 mb-4 pr-10 text-title-lg font-semibold text-fg">
                        {t('study_planner.block.add_exam')}
                    </DialogTitle>
                    {addingExam && (
                        <ExamForm
                            view={view}
                            date=""
                            busy={busy}
                            onSubmit={async (input) => {
                                const ok = await run({ op: 'addExam', exam: input });
                                if (ok) {
                                    setAddingExam(false);
                                    setSelected(input.date);
                                    setMonth(input.date.slice(0, 7));
                                    setWeek(mondayOf(input.date));
                                }
                                return ok;
                            }}
                            onCancel={() => setAddingExam(false)}
                        />
                    )}
                    {error && (
                        <p role="alert" className="m-0 mt-3 text-body text-danger-text">
                            {error}
                        </p>
                    )}
                </div>
            </Dialog>
        </>
    );
}

/** Library seats are booked in KU Leuven's KURT. */
function KurtCard({ className }: { className?: string }) {
    const { t } = useTranslation();
    return (
        <a
            href={KURT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={cn('flex items-center justify-between gap-3 rounded-card border border-border px-4 py-3 text-small text-fg no-underline transition-colors hover:bg-surface-hover', className)}
        >
            <span>
                <span className="block font-semibold">{t('study_planner.block.kurt_title')}</span>
                <span className="block text-fg-muted">{t('study_planner.block.kurt_text')}</span>
            </span>
            <ExternalLink className="size-4 shrink-0 text-icon" aria-hidden="true" />
        </a>
    );
}
