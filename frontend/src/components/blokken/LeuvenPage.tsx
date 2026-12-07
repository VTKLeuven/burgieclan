'use client';

import { useToast } from '@/components/ui/Toast';
import Link from '@/components/ui/Link';
import { cn } from '@/lib/utils';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { BlokError, buyStudyFreeDay, fetchStudyCity, fetchStudyCollection, findStudyVisitor, messageFor, setStudyGoal, useBlokResource } from './api';
import { BuildingImage, Card, CardTitle, Choices, Coins, Fact, Hint, ProgressBar, SectionHeading, Segments, Sheet, VisitorImage } from './Art';
import { useBlokken } from './BlokkenShell';
import { shopErrorText } from './groups';
import { Island, useWidth } from './Island';
import { LandmarkCard } from './Landmark';
import { PeriodStepper, periods, rangeText } from './Period';
import { ShowcaseTiles } from './Tiles';
import { buildingName } from './lib/buildings';
import { isNight } from './lib/daylight';
import { isChristmas, themeToday } from './lib/kerst';
import { addDays, formatSpan, intlLocale, shortDay, t, todayInLeuven } from './lib/lang';
import { buildProgress, plotsOf } from './lib/layout';
import { VISITORS } from './lib/visitors';
import { STUDY_FREE_DAY_PRICE, STUDY_VISITORS, type AppStudyCity, type AppStudyCityPeriod, type AppStudyOverview, type AppStudyVisitorFind, type AppStudyVisitorKey } from './lib/vtkContract';

/** More plots get too small to see anything; then the newest are shown. */
const MAX_PLOTS = 120;
/** This many courses get a colour and a line of their own; the rest are together under "Other". */
const MAX_SUBJECTS = 5;
const FEW_BUILDS = 4;
const MAX_BUILDS = 20;

/**
 * My Leuven: everything about you. Your island per day, week, month or academic year, the collection and
 * the shop, your last seven days with your streak and your goals, your time per course, and what you
 * built. After sunset the island is dark. Ported from `leuven.tsx` in vtk-app.
 */
export default function LeuvenPage() {
    const { overview, apply, reload: reloadOverview } = useBlokken();
    const { showToast } = useToast();
    const [period, setPeriod] = useState<AppStudyCityPeriod>('week');
    const [back, setBack] = useState(0);
    const [allBuilds, setAllBuilds] = useState(false);
    const [find, setFind] = useState<AppStudyVisitorFind | null>(null);
    const collection = useBlokResource('verzameling', fetchStudyCollection);
    const resource = useBlokResource(`stad:${period}:${back}`, () => fetchStudyCity(period, back));
    const [frame, width] = useWidth<HTMLDivElement>(480);
    const night = isNight();
    const city = resource.data;
    const look = { theme: themeToday(overview.theme), night };

    const meet = (key: AppStudyVisitorKey) => {
        findStudyVisitor(key).then(
            (result) => {
                setFind(result);
                void collection.reload();
                void reloadOverview();
            },
            (error: unknown) => {
                // After midnight others walk around.
                const gone = error instanceof BlokError && error.status === 409;
                if (gone) void resource.reload();
                showToast(gone ? t('Net weg: die liep hier gisteren.', 'Just left: they were here yesterday.') : messageFor(error), 'error');
            },
        );
    };

    return (
        <div className="grid gap-4">
            <Segments
                label={t('Periode', 'Period')}
                value={period}
                options={periods()}
                onChange={(next) => {
                    setPeriod(next);
                    setBack(0);
                    setAllBuilds(false);
                }}
            />

            {!city ? (
                <Card>
                    {resource.error ? (
                        <div className="grid justify-items-center gap-3 py-4">
                            <p className="m-0 text-body text-fg-muted">{messageFor(resource.error)}</p>
                            <button type="button" className="vtk-button" onClick={() => void resource.reload()}>
                                {t('Opnieuw proberen', 'Try again')}
                            </button>
                        </div>
                    ) : (
                        <p className="m-0 py-4 text-center text-body text-fg-muted">{t('Je eiland ophalen...', 'Loading your island...')}</p>
                    )}
                </Card>
            ) : (
                <>
                    <PeriodStepper
                        title={formatSpan(city.seconds)}
                        line={`${rangeText(city)}, ${city.builds.length} ${city.builds.length === 1 ? t('gebouw', 'building') : t('gebouwen', 'buildings')}`}
                        hasOlder={city.hasOlder}
                        back={back}
                        onBack={setBack}
                    />
                    <div
                        className={cn('flex justify-center rounded-panel p-3', night ? 'bg-vtk-navy' : isChristmas() ? 'bg-sky-100' : 'bg-surface-muted')}
                    >
                        <div ref={frame} className="w-full max-w-[560px]">
                            <Island
                                plots={plotsOf(city.builds.slice(-MAX_PLOTS))}
                                landmarks={city.landmarks}
                                look={look}
                                size={period === 'dag' ? 4 : 6}
                                width={width}
                                alive
                                visitors={(city.visitors ?? []).map((visitor) => visitor.key).filter((key) => STUDY_VISITORS.includes(key))}
                                onVisitor={meet}
                                label={t(`Je eiland met ${city.builds.length} gebouwen`, `Your island with ${city.builds.length} buildings`)}
                            />
                        </div>
                    </div>
                    {city.builds.length === 0 && !city.landmarks?.length ? (
                        <Hint>{t('Hier staat nog niets. Werk in Blokken een gebouw af.', 'Nothing here yet. Finish a building under Blokken.')}</Hint>
                    ) : city.builds.length > MAX_PLOTS ? (
                        <Hint>{t(`Je laatste ${MAX_PLOTS} gebouwen staan erop.`, `Your last ${MAX_PLOTS} buildings are shown.`)}</Hint>
                    ) : (city.visitors?.length ?? 0) > 0 && back === 0 ? (
                        <Hint>{t('Er wandelt vandaag iemand bijzonders rond. Klik erop.', 'Someone special is walking around today. Click them.')}</Hint>
                    ) : null}
                </>
            )}

            <LandmarkCard
                overview={overview}
                look={look}
                onChange={(next) => {
                    apply(next);
                    // A running session now counts towards another landmark.
                    void resource.reload();
                }}
            />
            <ShowcaseTiles overview={overview} collection={collection.data} large />
            <YourWeek overview={overview} onChange={apply} />
            {city ? <Subjects city={city} /> : null}
            {city && city.builds.length > 0 ? (
                <>
                    <SectionHeading>{t('Wat je bouwde', 'What you built')}</SectionHeading>
                    <Builds city={city} theme={look.theme} all={allBuilds} onToggle={() => setAllBuilds((current) => !current)} />
                </>
            ) : null}

            {find ? <VisitorSheet find={find} onClose={() => setFind(null)} /> : null}
        </div>
    );
}

/** Your last seven days, with your streak and how far your goals are. */
function YourWeek({ overview, onChange }: { overview: AppStudyOverview; onChange: (next: AppStudyOverview) => void }) {
    const [goals, setGoals] = useState(false);
    const best = Math.max(1, ...overview.week.map((day) => day.seconds));
    const today = overview.week.length - 1;
    const dayName = new Intl.DateTimeFormat(intlLocale(), { weekday: 'short', timeZone: 'UTC' });
    return (
        <Card>
            <CardTitle>{t('Jouw week', 'Your week')}</CardTitle>
            <div className="mt-2 grid grid-cols-3 gap-2">
                <Fact label={t('Vandaag', 'Today')} value={formatSpan(overview.todaySeconds)} />
                <Fact label={t('Deze week', 'This week')} value={formatSpan(overview.weekSeconds)} />
                <Fact label={t('Op rij', 'Streak')} value={`${overview.streak} ${overview.streak === 1 ? t('dag', 'day') : t('dagen', 'days')}`} />
            </div>
            <div className="mt-4 flex h-28 gap-2">
                {overview.week.map((day, index) => {
                    const free = overview.freeDays?.includes(day.date) ?? false;
                    const label = dayName.format(new Date(`${day.date}T12:00:00Z`));
                    return (
                        <div
                            key={day.date}
                            className="flex flex-1 flex-col gap-1"
                            role="img"
                            aria-label={`${label}, ${formatSpan(day.seconds)}${day.goalMet ? t(', doel gehaald', ', goal reached') : free ? t(', vrij', ', day off') : ''}`}
                        >
                            <div className="flex flex-1 flex-col justify-end overflow-hidden rounded-lg bg-surface-muted">
                                <div className={cn('rounded-lg', day.goalMet ? 'bg-vtk-yellow' : 'bg-primary')} style={{ height: `${Math.round((day.seconds / best) * 100)}%` }} />
                            </div>
                            <span className={cn('text-center text-caption', index === today ? 'font-bold text-page-title' : 'text-fg-muted')}>{free ? t('vrij', 'off') : label}</span>
                        </div>
                    );
                })}
            </div>
            <div className="mt-4 grid gap-3">
                <Goal label={t('Doel vandaag', 'Goal today')} seconds={overview.todaySeconds} minutes={overview.dailyGoalMinutes} />
                {overview.weeklyGoalMinutes ? <Goal label={t('Doel deze week', 'Goal this week')} seconds={overview.weekSeconds} minutes={overview.weeklyGoalMinutes} /> : null}
            </div>
            <div className="mt-2 grid divide-y divide-border">
                <button type="button" onClick={() => setGoals(true)} className="flex min-h-12 items-center gap-2 text-left">
                    <span className="flex-1 text-body font-semibold text-fg">{t('Doelen en vrije dagen', 'Goals and days off')}</span>
                    <ChevronRight className="size-4 text-fg-muted" aria-hidden="true" />
                </button>
                <Link href="/blokken/statistieken" className="flex min-h-12 items-center gap-2">
                    <span className="flex-1 text-body font-semibold text-fg">{t('Alle statistieken', 'All statistics')}</span>
                    <ChevronRight className="size-4 text-fg-muted" aria-hidden="true" />
                </Link>
            </div>
            <Goals open={goals} overview={overview} onChange={onChange} onClose={() => setGoals(false)} />
        </Card>
    );
}

function Goal({ label, seconds, minutes }: { label: string; seconds: number; minutes: number }) {
    const goal = formatSpan(minutes * 60);
    return (
        <div className="grid gap-1.5">
            <div className="flex justify-between gap-3">
                <span className="text-small font-semibold text-fg">{label}</span>
                <span className="text-small text-fg-muted">{seconds >= minutes * 60 ? t('Gehaald', 'Reached') : t(`${formatSpan(seconds)} van ${goal}`, `${formatSpan(seconds)} of ${goal}`)}</span>
            </div>
            <ProgressBar share={seconds / (minutes * 60)} />
        </div>
    );
}

const DAILY = [30, 60, 120, 180, 240, 360, 480];
const WEEKLY = [null, 300, 600, 900, 1200, 1500, 1800, 2400];

/** Your daily goal, your weekly goal, and a day off so your streak stays. */
function Goals({ open, overview, onChange, onClose }: { open: boolean; overview: AppStudyOverview; onChange: (next: AppStudyOverview) => void; onClose: () => void }) {
    const { showToast } = useToast();
    const [busy, setBusy] = useState(false);
    const today = todayInLeuven();
    const free = overview.freeDays ?? [];
    const days = [-1, 0, 1, 2, 3, 4, 5, 6].map((offset) => addDays(today, offset)).filter((day) => !free.includes(day));
    const [day, setDay] = useState<string | null>(null);

    const run = async (action: () => Promise<AppStudyOverview>) => {
        setBusy(true);
        try {
            onChange(await action());
            return true;
        } catch (error) {
            showToast(shopErrorText(error), 'error');
            return false;
        } finally {
            setBusy(false);
        }
    };

    return (
        <Sheet open={open} title={t('Je doelen', 'Your goals')} onClose={onClose}>
            <p className="vtk-label m-0">{t('Per dag', 'Per day')}</p>
            <Choices
                value={overview.dailyGoalMinutes}
                options={DAILY.map((minutes) => ({ value: minutes, label: formatSpan(minutes * 60) }))}
                disabled={busy}
                onChange={(dailyGoalMinutes) => void run(() => setStudyGoal({ dailyGoalMinutes }))}
            />
            <Hint>{t('Elke dag dat je dit haalt, telt voor je reeks.', 'Every day you reach this counts towards your streak.')}</Hint>

            {overview.weeklyGoalMinutes === undefined ? null : (
                <>
                    <p className="vtk-label m-0 mt-2">{t('Per week', 'Per week')}</p>
                    <Choices
                        value={overview.weeklyGoalMinutes}
                        options={WEEKLY.map((minutes) => ({ value: minutes, label: minutes === null ? t('Geen', 'None') : formatSpan(minutes * 60) }))}
                        disabled={busy}
                        onChange={(weeklyGoalMinutes) => void run(() => setStudyGoal({ weeklyGoalMinutes }))}
                    />
                </>
            )}

            {overview.coins === undefined ? null : (
                <>
                    <div className="mt-2 flex items-center justify-between">
                        <p className="vtk-label m-0">{t('Vrije dag', 'Day off')}</p>
                        <Coins amount={overview.coins} />
                    </div>
                    <Hint>
                        {t(
                            `Een vrije dag breekt je reeks niet. Ze kost ${STUDY_FREE_DAY_PRICE} bakstenen, en je kan er één per week nemen.`,
                            `A day off does not break your streak. It costs ${STUDY_FREE_DAY_PRICE} bricks, and you can take one per week.`,
                        )}
                        {free.length > 0 ? t(` Al genomen: ${free.map(shortDay).join(', ')}.`, ` Already taken: ${free.map(shortDay).join(', ')}.`) : ''}
                    </Hint>
                    <Choices<string | null>
                        value={day}
                        options={days.map((item) => ({
                            value: item,
                            label: item === today ? t('Vandaag', 'Today') : item < today ? t('Gisteren', 'Yesterday') : shortDay(item),
                        }))}
                        disabled={busy}
                        onChange={setDay}
                    />
                    <div className="flex justify-end">
                        <button
                            type="button"
                            className="vtk-button vtk-button-primary"
                            disabled={busy || !day || overview.coins < STUDY_FREE_DAY_PRICE}
                            onClick={() => day && void run(() => buyStudyFreeDay(day)).then((ok) => ok && setDay(null))}
                        >
                            {overview.coins < STUDY_FREE_DAY_PRICE
                                ? t(`Nog ${STUDY_FREE_DAY_PRICE - overview.coins} bakstenen te gaan`, `${STUDY_FREE_DAY_PRICE - overview.coins} bricks to go`)
                                : t(`Nemen voor ${STUDY_FREE_DAY_PRICE} bakstenen`, `Take for ${STUDY_FREE_DAY_PRICE} bricks`)}
                        </button>
                    </div>
                </>
            )}
        </Sheet>
    );
}

const WHEN = () =>
    new Intl.DateTimeFormat(intlLocale(), { timeZone: 'Europe/Brussels', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Your last buildings of this period, newest first: four, and on request the last twenty. */
function Builds({ city, theme, all, onToggle }: { city: AppStudyCity; theme: string; all: boolean; onToggle: () => void }) {
    const total = Math.min(city.builds.length, MAX_BUILDS);
    const when = WHEN();
    return (
        <div className="vtk-list">
            {[...city.builds]
                .reverse()
                .slice(0, all ? MAX_BUILDS : FEW_BUILDS)
                .map((build) => (
                    <div key={build.id} className="vtk-list-row">
                        <BuildingImage building={build.building} progress={buildProgress(build)} look={{ theme, night: false }} width={56} />
                        <div className="min-w-0 flex-1">
                            <div className="truncate text-body font-semibold text-fg">
                                {buildingName(build.building)}
                                {build.completed ? '' : t(', werf', ', site')}
                            </div>
                            <div className="truncate text-small text-fg-muted">
                                {when.format(new Date(build.startedAt))}
                                {build.subject ? `, ${build.subject}` : ''}
                            </div>
                        </div>
                        <div className="grid justify-items-end gap-0.5">
                            <span className="text-small font-semibold tabular-nums text-fg-secondary">{formatSpan(build.seconds)}</span>
                            {build.coins > 0 ? <Coins amount={build.coins} prefix="+" size={18} /> : null}
                        </div>
                    </div>
                ))}
            {total > FEW_BUILDS ? (
                <button type="button" onClick={onToggle} className="vtk-list-row w-full justify-center text-body font-semibold text-page-title">
                    {all ? t('Toon minder', 'Show less') : t(`Toon de laatste ${total}`, `Show the last ${total}`)}
                </button>
            ) : null}
        </div>
    );
}

export const SUBJECT_COLORS = ['var(--color-primary)', 'var(--color-vtk-yellow)', 'var(--color-success)', 'var(--color-danger)', 'var(--color-fg-muted)', 'var(--color-border-strong)'];

/** One bar with the time per course, and underneath what each colour is. */
function Subjects({ city }: { city: AppStudyCity }) {
    if (city.seconds === 0 || city.subjects.length === 0) return null;
    const named = city.subjects.slice(0, MAX_SUBJECTS);
    const rest = city.subjects.slice(MAX_SUBJECTS).reduce((sum, item) => sum + item.seconds, 0);
    const rows = [
        ...named.map((item) => ({ label: item.name ?? t('Zonder vak', 'No course'), seconds: item.seconds })),
        ...(rest > 0 ? [{ label: t('Andere vakken', 'Other courses'), seconds: rest }] : []),
    ];
    return (
        <Card>
            <CardTitle className="mb-2">{t('Per vak', 'Per course')}</CardTitle>
            <div className="mb-2 flex h-3.5 gap-[3px]" aria-hidden="true">
                {rows.map((row, index) => (
                    <div key={row.label} className="rounded" style={{ flex: row.seconds, background: SUBJECT_COLORS[index] }} />
                ))}
            </div>
            {rows.map((row, index) => (
                <div key={row.label} className="flex min-h-8 items-center gap-2">
                    <span className="size-3 rounded-[3px]" style={{ background: SUBJECT_COLORS[index] }} />
                    <span className="min-w-0 flex-1 truncate text-body text-fg">{row.label}</span>
                    <span className="text-small font-semibold tabular-nums text-fg-secondary">{formatSpan(row.seconds)}</span>
                </div>
            ))}
        </Card>
    );
}

/** Whoever you just clicked, with a fact and what it gave. */
function VisitorSheet({ find, onClose }: { find: AppStudyVisitorFind; onClose: () => void }) {
    const info = VISITORS()[find.key];
    return (
        <Sheet open title={info.name} onClose={onClose} size="sm">
            <div className="grid justify-items-center gap-3 text-center">
                <VisitorImage visitor={find.key} size={120} />
                <p className="m-0 text-body text-fg">{info.fact}</p>
                {find.coins > 0 ? <Coins amount={find.coins} prefix="+" /> : <Hint>{t('Deze vond je vandaag al.', 'You already found this one today.')}</Hint>}
                {find.first ? <Hint>{t('Nieuw in je verzameling.', 'New in your collection.')}</Hint> : null}
            </div>
            <div className="flex justify-end">
                <button type="button" className="vtk-button" onClick={onClose}>
                    {t('Sluiten', 'Close')}
                </button>
            </div>
        </Sheet>
    );
}
