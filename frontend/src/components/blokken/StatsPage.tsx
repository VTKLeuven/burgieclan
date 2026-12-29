'use client';

import { useState } from 'react';
import { fetchStudyStats, messageFor, useBlokResource } from './api';
import { Card, CardTitle, Fact, Hint, Segments } from './Art';
import { useBlokken } from './BlokkenShell';
import { BarCard, RowsCard, YearCard, type Bar } from './Charts';
import { GoalsCard } from './Goals';
import { Halves } from './Layout';
import { PeriodStepper, periods, rangeText } from './Period';
import { SittingList, Timeline } from './Sittings';
import { clockText, count, formatSpan, intlLocale, isEnglish, shortDay, t, todayInLeuven } from './lib/lang';
import { STUDY_SITTING_BUCKETS, type AppStudyCityPeriod, type AppStudyMode, type AppStudyOverview, type AppStudyStats } from './lib/vtkContract';

/**
 * Statistics: your study time in detail, behind the tile on My Leuven too. Your goals, your rhythm, a timeline, how long you sit, and every sitting
 * apart, which you can shorten or delete. Nobody else sees this; a group member sees part of it.
 * Ported from `blok-statistieken.tsx` in vtk-app.
 */
export default function StatsPage() {
    const { overview, apply } = useBlokken();
    const [period, setPeriod] = useState<AppStudyCityPeriod>('week');
    const [back, setBack] = useState(0);
    const resource = useBlokResource(`statistieken:${period}:${back}`, () => fetchStudyStats(period, back));
    const stats = resource.data;

    return (
        <div className="grid gap-4">
            <GoalsCard overview={overview} onChange={apply} />
            <Segments
                label={t('Periode', 'Period')}
                value={period}
                options={periods()}
                onChange={(next) => {
                    setPeriod(next);
                    setBack(0);
                }}
            />
            {stats ? (
                <>
                    <PeriodStepper title={formatSpan(stats.seconds)} line={rangeText(stats)} hasOlder={stats.hasOlder} back={back} onBack={setBack} />
                    {stats.seconds === 0 ? (
                        <Hint className="text-center">{t('In deze periode studeerde je nog niet.', 'You have not studied in this period.')}</Hint>
                    ) : (
                        <Details key={`${period}:${back}`} stats={stats} overview={overview} onChanged={() => void resource.reload()} />
                    )}
                    <AllTime stats={stats} />
                </>
            ) : (
                <Card>
                    {resource.error ? (
                        <div className="grid justify-items-center gap-3 py-4">
                            <p className="m-0 text-body text-fg-muted">{messageFor(resource.error)}</p>
                            <button type="button" className="vtk-button" onClick={() => void resource.reload()}>
                                {t('Opnieuw proberen', 'Try again')}
                            </button>
                        </div>
                    ) : (
                        <p className="m-0 py-4 text-center text-body text-fg-muted">{t('Statistieken ophalen...', 'Loading statistics...')}</p>
                    )}
                </Card>
            )}
        </div>
    );
}

const weekdays = () =>
    isEnglish() ? ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] : ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'];

/** `month` is `yyyy-mm`. */
const monthName = (month: string, style: 'short' | 'long' = 'short') =>
    new Intl.DateTimeFormat(intlLocale(), { timeZone: 'UTC', month: style }).format(new Date(`${month}-15T12:00:00Z`)).replace('.', '');
const weekday = (date: string) => (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;

const previous = (period: AppStudyCityPeriod) =>
    ({
        dag: t('De dag ervoor', 'The day before'),
        week: t('De week ervoor', 'The week before'),
        maand: t('De maand ervoor', 'The month before'),
        jaar: t('Het jaar ervoor', 'The year before'),
    })[period];

const modeName = (mode: AppStudyMode) => ({ timer: 'Timer', stopwatch: 'Stopwatch', pomodoro: 'Pomodoro' })[mode];

/** Morning, afternoon, evening and night, in hours of the day. */
const dayparts = () => [
    { label: t('Ochtend (6 tot 12 uur)', 'Morning (6 to 12)'), from: 6, to: 12 },
    { label: t('Namiddag (12 tot 18 uur)', 'Afternoon (12 to 18)'), from: 12, to: 18 },
    { label: t('Avond (18 tot 24 uur)', 'Evening (18 to 24)'), from: 18, to: 24 },
    { label: t('Nacht (0 tot 6 uur)', 'Night (0 to 6)'), from: 0, to: 6 },
];

const lengthLabel = (index: number) => {
    const edges = [0, ...STUDY_SITTING_BUCKETS];
    const span = (minutes: number) => (minutes % 60 === 0 ? t(`${minutes / 60}u`, `${minutes / 60}h`) : `${minutes}m`);
    if (index === 0) return `< ${span(edges[1])}`;
    if (index >= STUDY_SITTING_BUCKETS.length) return `${span(edges[index])}+`;
    return `${span(edges[index])}-${span(edges[index + 1])}`;
};

const times = (value: number) => t(`${value} keer`, count(value, 'time', 'times'));

function Details({ stats, overview, onChanged }: { stats: AppStudyStats; overview: AppStudyOverview; onChanged: () => void }) {
    const studied = stats.days.filter((day) => day.seconds > 0);
    const best = studied.reduce((top, day) => (day.seconds > top.seconds ? day : top), studied[0]);
    const goals = stats.days.filter((day) => day.goalMet).length;
    const oneDay = stats.period === 'dag';
    const names = weekdays();

    return (
        <>
            <Card>
                <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3 lg:grid-cols-5">
                    <Fact label={previous(stats.period)} value={formatSpan(stats.previousSeconds)} />
                    {oneDay ? (
                        <Fact label={t('Dagdoel', 'Daily goal')} value={goals > 0 ? t('Gehaald', 'Reached') : t('Niet gehaald', 'Not reached')} />
                    ) : (
                        <>
                            <Fact label={t('Gestudeerd op', 'Studied on')} value={count(studied.length, t('dag', 'day'), t('dagen', 'days'))} />
                            <Fact label={t('Gemiddeld per studeerdag', 'Average per study day')} value={formatSpan(stats.seconds / Math.max(1, studied.length))} />
                            <Fact label={t('Dagdoel gehaald', 'Daily goal reached')} value={count(goals, t('dag', 'day'), t('dagen', 'days'))} />
                            {best ? <Fact label={t(`Beste dag, ${shortDay(best.date)}`, `Best day, ${shortDay(best.date)}`)} value={formatSpan(best.seconds)} /> : null}
                        </>
                    )}
                    <Fact label={t('Gaan zitten', 'Sat down')} value={times(stats.sessions)} />
                    <Fact label={t('Gemiddeld per keer', 'Average per session')} value={formatSpan(stats.seconds / Math.max(1, stats.sessions))} />
                    <Fact label={t('Langste stuk zonder pauze', 'Longest stretch without a break')} value={formatSpan(stats.longestSeconds)} />
                    <Fact label={t('Met je apps op slot', 'With your apps locked')} value={`${Math.round((stats.lockedSeconds / stats.seconds) * 100)}%`} />
                    {stats.pausedSeconds !== undefined ? (
                        <>
                            <Fact label={t('Pauze genomen', 'Breaks taken')} value={formatSpan(stats.pausedSeconds)} />
                            <Fact
                                label={t('Gefocust, van je zittijd', 'Focused, of your sitting time')}
                                value={`${Math.round((stats.seconds / Math.max(1, stats.seconds + stats.pausedSeconds)) * 100)}%`}
                            />
                        </>
                    ) : null}
                    {stats.builds ? (
                        <>
                            <Fact label={t('Gebouwen af', 'Buildings finished')} value={String(stats.builds.completed)} />
                            <Fact label={t('Werven blijven staan', 'Sites left unfinished')} value={String(stats.builds.unfinished)} />
                            <Fact label={t('Bakstenen verdiend', 'Bricks earned')} value={String(stats.builds.coins)} />
                        </>
                    ) : null}
                </div>
            </Card>

            {stats.sittings && (oneDay || stats.period === 'week') ? (
                <Timeline title={t('Wanneer je studeerde', 'When you studied')} days={stats.days.map((day) => day.date)} sittings={stats.sittings} />
            ) : null}

            <Halves
                left={
                    <>
                        {stats.sittings && stats.period !== 'maand' ? <SittingList sittings={stats.sittings} onChanged={onChanged} pieces={oneDay} /> : null}
                        {stats.rhythm ? (
                            <Card>
                                <CardTitle className="mb-3">{t('Je ritme', 'Your rhythm')}</CardTitle>
                                <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4">
                                    {oneDay ? (
                                        <>
                                            <Fact label={t('Begonnen om', 'Started at')} value={clockText(stats.rhythm.earliestStart)} />
                                            <Fact label={t('Gestopt om', 'Stopped at')} value={clockText(stats.rhythm.latestEnd)} />
                                        </>
                                    ) : (
                                        <>
                                            <Fact label={t('Gemiddeld begonnen om', 'Average start')} value={clockText(stats.rhythm.averageStart)} />
                                            <Fact label={t('Gemiddeld gestopt om', 'Average finish')} value={clockText(stats.rhythm.averageEnd)} />
                                            <Fact label={t('Vroegste begin', 'Earliest start')} value={clockText(stats.rhythm.earliestStart)} />
                                            <Fact label={t('Laatste einde', 'Latest finish')} value={clockText(stats.rhythm.latestEnd)} />
                                        </>
                                    )}
                                </div>
                            </Card>
                        ) : null}
                        <RowsCard title={t('Per vak', 'Per course')} rows={stats.subjects.map((subject) => ({ label: subject.name ?? t('Zonder vak', 'No course'), seconds: subject.seconds }))} />
                        {stats.modes && stats.modes.length > 1 ? (
                            <RowsCard title={t('Per manier', 'Per mode')} rows={stats.modes.map((entry) => ({ label: modeName(entry.mode), seconds: entry.seconds }))} />
                        ) : null}
                    </>
                }
                right={
                    <>
                        {stats.period === 'jaar' ? (
                            <BarCard title={t('Per maand', 'Per month')} bars={monthBars(stats)} />
                        ) : oneDay ? null : (
                            <BarCard title={t('Per dag', 'Per day')} bars={dayBars(stats, names, overview)} />
                        )}
                        <BarCard
                            title={t('Per uur', 'Per hour')}
                            bars={stats.hours.map((seconds, hour) => ({
                                key: String(hour),
                                title: t(`${hour} tot ${hour + 1} uur`, `${hour}:00 to ${hour + 1}:00`),
                                label: hour % 6 === 0 ? t(`${hour}u`, `${hour}h`) : undefined,
                                seconds,
                            }))}
                        />
                        {stats.period === 'maand' || stats.period === 'jaar' ? (
                            <BarCard
                                title={t('Per weekdag', 'Per weekday')}
                                bars={names.map((name, index) => ({
                                    key: name,
                                    title: name,
                                    label: name.slice(0, isEnglish() ? 3 : 2),
                                    seconds: stats.days.filter((day) => weekday(day.date) === index).reduce((sum, day) => sum + day.seconds, 0),
                                }))}
                            />
                        ) : null}
                        <RowsCard
                            title={t('Per dagdeel', 'Per part of the day')}
                            rows={dayparts()
                                .map((part) => ({ label: part.label, seconds: stats.hours.slice(part.from, part.to).reduce((sum, value) => sum + value, 0) }))
                                .filter((row) => row.seconds > 0)}
                        />
                        {stats.lengths ? (
                            <BarCard
                                title={t('Hoelang je zat', 'How long you sat')}
                                format={times}
                                bars={stats.lengths.map((value, index) => ({ key: String(index), title: lengthLabel(index), label: lengthLabel(index), seconds: value }))}
                            />
                        ) : null}
                        {stats.period === 'jaar' ? <YearCard days={stats.days} monthName={(month) => monthName(month)} today={todayInLeuven()} /> : null}
                    </>
                }
            />
        </>
    );
}

/** A week also says which day was off or an exam; every day whether its goal was reached. */
function dayBars(stats: AppStudyStats, names: string[], overview: AppStudyOverview): Bar[] {
    return stats.days.map((day) => {
        const number = Number(day.date.slice(8));
        // An exam day is also free (your streak does not break), but is called that.
        const off = overview.examDays?.includes(day.date) ? t('examen', 'exam') : overview.freeDays?.includes(day.date) ? t('vrij', 'off') : null;
        const note = day.goalMet ? t('doel gehaald', 'goal reached') : off;
        return {
            key: day.date,
            title: note ? `${shortDay(day.date)}, ${note}` : shortDay(day.date),
            label: stats.period === 'week' ? (off ?? names[weekday(day.date)].slice(0, isEnglish() ? 3 : 2)) : number === 1 || number % 7 === 1 ? String(number) : undefined,
            seconds: day.seconds,
        };
    });
}

function monthBars(stats: AppStudyStats): Bar[] {
    return [...new Set(stats.days.map((day) => day.date.slice(0, 7)))].map((month) => ({
        key: month,
        title: monthName(month, 'long'),
        label: monthName(month).slice(0, 3),
        seconds: stats.days.filter((day) => day.date.startsWith(month)).reduce((sum, day) => sum + day.seconds, 0),
    }));
}

function AllTime({ stats }: { stats: AppStudyStats }) {
    const { allTime } = stats;
    if (allTime.seconds === 0) return null;
    const days = (value: number) => count(value, t('dag', 'day'), t('dagen', 'days'));
    return (
        <Card>
            <CardTitle className="mb-3">{t('Sinds je begon', 'Since you started')}</CardTitle>
            <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3 lg:grid-cols-4">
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
            </div>
        </Card>
    );
}
