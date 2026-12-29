'use client';

import type { ReactNode } from 'react';
import { Card, Fact, Hint } from './Art';
import { useBlokken } from './BlokkenShell';
import { BarCard, RowsCard, YearCard } from './Charts';
import { GoalsCard } from './Goals';
import { Halves } from './Layout';
import { SittingList, Timeline } from './Sittings';
import { AnyStats, StatsPeriod, type StatsProps } from './StatsPeriod';
import { clockText, formatSpan, shortDay, t, todayInLeuven } from './lib/lang';
import type { AppStudyStats } from './lib/vtkContract';
import { courseColors, daypartRows, days, hourBars, lengthBars, modeName, monthName, percent, STATS_PARTS, times, weekdayBars, type StatsPart } from './stats';

/**
 * Behind a tile of Statistics (29 December 2026): your courses, your rhythm, every sitting apart, your focus, your
 * goals, and everything since you started. Ported from `statistiek/[deel].tsx` in vtk-app.
 */
export function StatsPartPage({ part: asked }: { part: string }) {
    const { overview, apply } = useBlokken();
    const part: StatsPart = STATS_PARTS.find((entry) => entry === asked) ?? 'vakken';
    if (part === 'begin') return <AnyStats>{(stats) => <AllTime stats={stats} />}</AnyStats>;
    const Part = { vakken: Courses, ritme: Rhythm, keren: Sittings, focus: Focus, doelen: Goals }[part];
    return (
        <div className="grid gap-4">
            {part === 'doelen' ? <GoalsCard overview={overview} onChange={apply} /> : null}
            <StatsPeriod>{(props) => <Part {...props} />}</StatsPeriod>
        </div>
    );
}

function Facts({ children }: { children: ReactNode }) {
    return (
        <Card>
            <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4">{children}</div>
        </Card>
    );
}

function Courses({ stats, overview }: StatsProps) {
    const colorOf = courseColors(overview, stats);
    return (
        <>
            <RowsCard rows={stats.subjects.map((subject) => ({ label: subject.name ?? t('Zonder vak', 'No course'), seconds: subject.seconds, color: colorOf(subject.name) }))} />
            {stats.modes && stats.modes.length > 1 ? (
                <RowsCard title={t('Per manier', 'Per mode')} rows={stats.modes.map((entry) => ({ label: modeName(entry.mode), seconds: entry.seconds }))} />
            ) : null}
        </>
    );
}

function Rhythm({ stats }: StatsProps) {
    const oneDay = stats.period === 'dag';
    const long = stats.period === 'maand' || stats.period === 'jaar';
    const { rhythm } = stats;
    const hours = oneDay ? null : <BarCard title={t('Per uur', 'Per hour')} bars={hourBars(stats)} />;
    const dayparts = <RowsCard title={t('Per dagdeel', 'Per part of the day')} rows={daypartRows(stats)} />;
    return (
        <>
            {stats.sittings && !long ? <Timeline title={t('Wanneer je studeerde', 'When you studied')} days={stats.days.map((day) => day.date)} sittings={stats.sittings} /> : null}
            {rhythm ? (
                <Facts>
                    {oneDay ? (
                        <>
                            <Fact label={t('Begonnen om', 'Started at')} value={clockText(rhythm.earliestStart)} />
                            <Fact label={t('Gestopt om', 'Stopped at')} value={clockText(rhythm.latestEnd)} />
                        </>
                    ) : (
                        <>
                            <Fact label={t('Je begint rond', 'You start around')} value={clockText(rhythm.averageStart)} />
                            <Fact label={t('Je stopt rond', 'You stop around')} value={clockText(rhythm.averageEnd)} />
                            <Fact label={t('Vroegste begin', 'Earliest start')} value={clockText(rhythm.earliestStart)} />
                            <Fact label={t('Laatste einde', 'Latest finish')} value={clockText(rhythm.latestEnd)} />
                        </>
                    )}
                </Facts>
            ) : null}
            {/* The hours of one day are on Statistics itself already. */}
            {long ? (
                <>
                    <Halves left={hours} right={<BarCard title={t('Per weekdag', 'Per weekday')} bars={weekdayBars(stats)} />} />
                    {dayparts}
                </>
            ) : oneDay ? (
                dayparts
            ) : (
                <Halves left={hours} right={dayparts} />
            )}
            {stats.period === 'jaar' ? <YearCard days={stats.days} monthName={(month) => monthName(month)} today={todayInLeuven()} /> : null}
        </>
    );
}

function Sittings({ stats, overview, reload }: StatsProps) {
    return (
        <>
            <Card>
                <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3 lg:grid-cols-5">
                    <Fact label={t('Gaan zitten', 'Sat down')} value={times(stats.sessions)} />
                    <Fact label={t('Gemiddeld per keer', 'Average per session')} value={formatSpan(stats.seconds / Math.max(1, stats.sessions))} />
                    {stats.builds ? (
                        <>
                            <Fact label={t('Gebouwen af', 'Buildings finished')} value={String(stats.builds.completed)} />
                            <Fact label={t('Werven blijven staan', 'Sites left unfinished')} value={String(stats.builds.unfinished)} />
                            <Fact label={t('Bakstenen verdiend', 'Bricks earned')} value={String(stats.builds.coins)} />
                        </>
                    ) : null}
                </div>
            </Card>
            {stats.sittings ? (
                <SittingList sittings={stats.sittings} onChanged={reload} colorOf={courseColors(overview, stats)} pieces={stats.period === 'dag'} />
            ) : (
                <Hint>{t('Kies een dag, een week of een maand om elke keer apart te zien.', 'Pick a day, a week or a month to see every session.')}</Hint>
            )}
        </>
    );
}

function Focus({ stats }: StatsProps) {
    return (
        <>
            <Facts>
                {stats.pausedSeconds !== undefined ? (
                    <>
                        <Fact label={t('Gefocust, van je zittijd', 'Focused, of your sitting time')} value={percent(stats.seconds, stats.seconds + stats.pausedSeconds)} />
                        <Fact label={t('Pauze genomen', 'Breaks taken')} value={formatSpan(stats.pausedSeconds)} />
                    </>
                ) : null}
                <Fact label={t('Langste stuk zonder pauze', 'Longest stretch without a break')} value={formatSpan(stats.longestSeconds)} />
                <Fact label={t('Met je apps op slot', 'With your apps locked')} value={percent(stats.lockedSeconds, stats.seconds)} />
            </Facts>
            {stats.lengths ? <BarCard title={t('Hoelang je zat', 'How long you sat')} format={times} bars={lengthBars(stats.lengths)} /> : null}
        </>
    );
}

function Goals({ stats }: StatsProps) {
    const studied = stats.days.filter((day) => day.seconds > 0);
    const best = studied.reduce((top, day) => (day.seconds > top.seconds ? day : top), studied[0]);
    const goals = stats.days.filter((day) => day.goalMet).length;
    if (stats.period === 'dag') {
        return (
            <Facts>
                <Fact label={t('Gestudeerd', 'Studied')} value={formatSpan(stats.seconds)} />
                <Fact label={t('Dagdoel', 'Daily goal')} value={goals > 0 ? t('Gehaald', 'Reached') : t('Niet gehaald', 'Not reached')} />
            </Facts>
        );
    }
    return (
        <Facts>
            <Fact label={t('Dagdoel gehaald', 'Daily goal reached')} value={days(goals)} />
            <Fact label={t('Gestudeerd op', 'Studied on')} value={days(studied.length)} />
            <Fact label={t('Gemiddeld per studeerdag', 'Average per study day')} value={formatSpan(stats.seconds / Math.max(1, studied.length))} />
            {best ? <Fact label={t(`Beste dag, ${shortDay(best.date)}`, `Best day, ${shortDay(best.date)}`)} value={formatSpan(best.seconds)} /> : null}
        </Facts>
    );
}

function AllTime({ stats }: { stats: AppStudyStats }) {
    const { allTime } = stats;
    return (
        <Facts>
            <Fact label={t('Samen', 'Total')} value={formatSpan(allTime.seconds)} />
            <Fact label={t('Gestudeerd op', 'Studied on')} value={days(allTime.days)} />
            <Fact label={t('Dagdoel op rij, nu', 'Goal streak, now')} value={days(allTime.streak)} />
            <Fact label={t('Langste reeks', 'Longest streak')} value={days(allTime.longestStreak)} />
            {allTime.sessions !== undefined ? <Fact label={t('Gaan zitten', 'Sat down')} value={times(allTime.sessions)} /> : null}
            {allTime.longestSeconds ? <Fact label={t('Langste stuk zonder pauze ooit', 'Longest stretch ever without a break')} value={formatSpan(allTime.longestSeconds)} /> : null}
            {allTime.bestDay ? (
                <Fact label={t(`Beste dag, ${shortDay(allTime.bestDay.date)}`, `Best day, ${shortDay(allTime.bestDay.date)}`)} value={formatSpan(allTime.bestDay.seconds)} />
            ) : null}
            {allTime.bestWeek ? (
                <Fact
                    label={t(`Beste week, vanaf ${shortDay(allTime.bestWeek.from)}`, `Best week, from ${shortDay(allTime.bestWeek.from)}`)}
                    value={formatSpan(allTime.bestWeek.seconds)}
                />
            ) : null}
        </Facts>
    );
}
