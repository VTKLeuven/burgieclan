import type { Bar } from './Charts';
import { count, formatSpan, intlLocale, isEnglish, shortDay, t, todayInLeuven } from './lib/lang';
import { STUDY_SITTING_BUCKETS, type AppStudyCityPeriod, type AppStudyMode, type AppStudyOverview, type AppStudyStats } from './lib/vtkContract';

/** What Statistics and the pages behind its tiles both take from the numbers. Ported from `src/blokken/stats.ts` in vtk-app. */

export const STATS_PARTS = ['vakken', 'ritme', 'keren', 'focus', 'doelen', 'begin'] as const;
export type StatsPart = (typeof STATS_PARTS)[number];

export const partName = (part: StatsPart) =>
    ({
        vakken: t('Vakken', 'Courses'),
        ritme: t('Ritme', 'Rhythm'),
        keren: t('Elke keer', 'Every session'),
        focus: t('Focus', 'Focus'),
        doelen: t('Doelen', 'Goals'),
        begin: t('Sinds je begon', 'Since you started'),
    })[part];

const weekdays = () =>
    isEnglish() ? ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] : ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'];
const shortName = (name: string) => name.slice(0, isEnglish() ? 3 : 2);

/** `month` is `yyyy-mm`. */
export const monthName = (month: string, style: 'short' | 'long' = 'short') =>
    new Intl.DateTimeFormat(intlLocale(), { timeZone: 'UTC', month: style }).format(new Date(`${month}-15T12:00:00Z`)).replace('.', '');
const weekday = (date: string) => (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;

export const days = (value: number) => count(value, t('dag', 'day'), t('dagen', 'days'));
export const times = (value: number) => t(`${value} keer`, count(value, 'time', 'times'));
export const percent = (part: number, whole: number) => `${Math.round((part / Math.max(1, whole)) * 100)}%`;

const before = (period: AppStudyCityPeriod) =>
    ({
        dag: t('de dag ervoor', 'the day before'),
        week: t('de week ervoor', 'the week before'),
        maand: t('de maand ervoor', 'the month before'),
        jaar: t('het jaar ervoor', 'the year before'),
    })[period];

/**
 * Against the whole period before. While this one still runs, "less" says nothing on a Monday: then it is only what the
 * previous one was.
 */
export function comparison(stats: AppStudyStats): { text: string; more: boolean } {
    // Comparing with nothing says nothing.
    if (stats.previousSeconds === 0) return { text: t('Klik op een balk voor de precieze tijd', 'Click a bar for the exact time'), more: false };
    const diff = stats.seconds - stats.previousSeconds;
    const other = before(stats.period);
    if (diff >= 60) return { text: t(`${formatSpan(diff)} meer dan ${other}`, `${formatSpan(diff)} more than ${other}`), more: true };
    if (stats.back === 0 || diff > -60) return { text: `${other[0].toUpperCase()}${other.slice(1)}: ${formatSpan(stats.previousSeconds)}`, more: false };
    return { text: t(`${formatSpan(-diff)} minder dan ${other}`, `${formatSpan(-diff)} less than ${other}`), more: false };
}

/** The bars on top: per hour of a day, per day of a week or month, per month of a year. */
export function mainBars(stats: AppStudyStats, overview: AppStudyOverview): Bar[] {
    if (stats.period === 'dag') return hourBars(stats);
    if (stats.period === 'jaar') return monthBars(stats);
    return dayBars(stats, overview);
}

/** A week also says which day was off or an exam; every day whether its goal was reached. */
function dayBars(stats: AppStudyStats, overview: AppStudyOverview): Bar[] {
    const names = weekdays();
    const today = todayInLeuven();
    return stats.days.map((day) => {
        const number = Number(day.date.slice(8));
        // An exam day is also free (your streak does not break), but is called that.
        const off = overview.examDays?.includes(day.date) ? t('examen', 'exam') : overview.freeDays?.includes(day.date) ? t('vrij', 'off') : null;
        const note = day.goalMet ? t('doel gehaald', 'goal reached') : off;
        return {
            key: day.date,
            title: note ? `${shortDay(day.date)}, ${note}` : shortDay(day.date),
            label: stats.period === 'week' ? (off ?? shortName(names[weekday(day.date)])) : number === 1 || number % 7 === 1 ? String(number) : undefined,
            seconds: day.seconds,
            now: day.date === today,
        };
    });
}

function monthBars(stats: AppStudyStats): Bar[] {
    const now = todayInLeuven().slice(0, 7);
    return [...new Set(stats.days.map((day) => day.date.slice(0, 7)))].map((month) => ({
        key: month,
        title: monthName(month, 'long'),
        label: monthName(month).slice(0, 3),
        seconds: stats.days.filter((day) => day.date.startsWith(month)).reduce((sum, day) => sum + day.seconds, 0),
        now: month === now,
    }));
}

export function hourBars(stats: AppStudyStats): Bar[] {
    return stats.hours.map((seconds, hour) => ({
        key: String(hour),
        title: t(`${hour} tot ${hour + 1} uur`, `${hour}:00 to ${hour + 1}:00`),
        label: hour % 6 === 0 ? t(`${hour}u`, `${hour}h`) : undefined,
        seconds,
    }));
}

export function weekdayBars(stats: AppStudyStats): Bar[] {
    return weekdays().map((name, index) => ({
        key: name,
        title: name,
        label: shortName(name),
        seconds: stats.days.filter((day) => weekday(day.date) === index).reduce((sum, day) => sum + day.seconds, 0),
    }));
}

const lengthLabel = (index: number) => {
    const edges = [0, ...STUDY_SITTING_BUCKETS];
    const span = (minutes: number) => (minutes % 60 === 0 ? t(`${minutes / 60}u`, `${minutes / 60}h`) : `${minutes}m`);
    if (index === 0) return `< ${span(edges[1])}`;
    if (index >= STUDY_SITTING_BUCKETS.length) return `${span(edges[index])}+`;
    return `${span(edges[index])}-${span(edges[index + 1])}`;
};

/** How often you sat that long; `seconds` is a number of times here. */
export const lengthBars = (lengths: number[]): Bar[] =>
    lengths.map((value, index) => ({ key: String(index), title: lengthLabel(index), label: lengthLabel(index), seconds: value }));

export const modeName = (mode: AppStudyMode) => ({ timer: 'Timer', stopwatch: 'Stopwatch', pomodoro: 'Pomodoro' })[mode];

/** Morning, afternoon, evening and night, in hours of the day. */
export const daypartRows = (stats: AppStudyStats) =>
    [
        { label: t('Ochtend (6 tot 12 uur)', 'Morning (6 to 12)'), from: 6, to: 12 },
        { label: t('Namiddag (12 tot 18 uur)', 'Afternoon (12 to 18)'), from: 12, to: 18 },
        { label: t('Avond (18 tot 24 uur)', 'Evening (18 to 24)'), from: 18, to: 24 },
        { label: t('Nacht (0 tot 6 uur)', 'Night (0 to 6)'), from: 0, to: 6 },
    ]
        .map((part) => ({ label: part.label, seconds: stats.hours.slice(part.from, part.to).reduce((sum, value) => sum + value, 0) }))
        .filter((row) => row.seconds > 0);

/** As many as there are `--color-course-N` in globals.css. */
const COURSE_COLORS = 12;

/**
 * Every course its own colour, the same in every period: it follows its place in your list, by name. By time, a course
 * would change colour from week to week.
 */
export function courseColors(overview: AppStudyOverview, stats: AppStudyStats): (subject: string | null) => string {
    const byName = (a: string, b: string) => a.localeCompare(b);
    const own = [...overview.subjects].sort(byName);
    const others = stats.subjects.flatMap((subject) => (subject.name && !own.includes(subject.name) ? [subject.name] : [])).sort(byName);
    const names = [...own, ...others];
    return (subject) => {
        const index = subject ? names.indexOf(subject) : -1;
        return index < 0 ? 'var(--color-fg-muted)' : `var(--color-course-${(index % COURSE_COLORS) + 1}-mark)`;
    };
}
