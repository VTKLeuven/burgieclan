'use client';

import Link from '@/components/ui/Link';
import { useToast } from '@/components/ui/Toast';
import { isErrorResponse } from '@/hooks/useApi';
import { cn } from '@/lib/utils';
import { convertToStudyPlanner } from '@/utils/convertToEntity';
import { Check, ChevronDown, ChevronLeft, ChevronRight, MessageCircle, PencilLine, Plus, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { BlokError, copyExams, fetchStudyGroupExams, messageFor, setShareExams, useBlokResource, wishExamLuck } from './api';
import { Card, CardTitle, Hint, MemberAvatar, SectionHeading, Segments, Sheet } from './Art';
import { InfoButton } from './Birds';
import { fetchPlannerOnce } from './Subjects';
import { addDays, brusselsInstant, intlLocale, shortDay, t, todayInLeuven } from './lib/lang';
import { STUDY_EXAM_MESSAGE_MAX, type AppStudyExam, type AppStudyGroup, type AppStudyMemberState } from './lib/vtkContract';

/**
 * Exams in Samen blokken (December 2026), the port of `BlokExamens.tsx` and `src/exams.ts` in the
 * app: an exam calendar per group like the spreadsheet a study group kept them in (per day who, in
 * their colour), the next ones below with "Succes 🍀" in one click or a message of your own, and
 * your next exam on Blokken. The praesidium group (eighty people) has another form: My post by
 * default, and with Everyone how many per day, with that day's exams per post. What may (who,
 * until when, how often) is decided by vtk.be (`lib/app-api/studyExams.ts`).
 *
 * Two views each, chosen in the heading and kept in the browser (designs on
 * https://claude.ai/artifact/16mxCiS7JifxE1ztZW7o4v): a normal group has Month (only the exam weeks,
 * with who as avatars) or Week (one week, "Noor · 9:00 Algebra" per day in their colour); the
 * praesidium has Calendar (as before) or List (search, a pill per post, the next ones).
 *
 * The clover is the only emoji in Blokken, asked for explicitly.
 */

/** The block view of the study planner, where you fill in your exams. */
const PLANNER_BLOCK = '/planner?view=block';
/** The colours of the courses in the app's block calendar (`COURSE_COLORS`), one per person. */
const PERSON_COLORS = ['#2477c9', '#129278', '#6b5fd6', '#b98900', '#0e8fb3', '#3e9a45', '#33478f', '#9b4fb0'];
/** Four first, then "Show more": the group page is already long before the group photo. */
const LIST_STEP = 4;
const MAX_WEEKS = 10;
const BARS = 3;

type PlannerExam = { id: string; subject: string; subjectLabel: string; date: string; time: string | null };

// -----------------------------------------------------------------------------
// Small helpers, as in `src/exams.ts` of the app
// -----------------------------------------------------------------------------

function examStarted(exam: { date: string; time: string | null }, today: string, now = new Date()): boolean {
    if (exam.date !== today) return exam.date < today;
    if (!exam.time) return false;
    const [hour, minute] = exam.time.split(':').map(Number);
    return now.getTime() >= brusselsInstant(exam.date, hour * 60 + minute).getTime();
}

const shortTime = (time: string) => time.replace(/^0(\d)/, '$1');

function daysBetween(from: string, to: string): number {
    return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

function mondayOf(date: string): string {
    const weekday = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
    return addDays(date, -weekday);
}

function dayLabel(date: string, today: string): string {
    const days = daysBetween(today, date);
    if (days === 0) return t('Vandaag', 'Today');
    if (days === 1) return t('Morgen', 'Tomorrow');
    if (days === -1) return t('Gisteren', 'Yesterday');
    return shortDay(date);
}

const examLine = (exam: { subject: string; time: string | null }) => (exam.time ? `${exam.subject}, ${shortTime(exam.time)}` : exam.subject);

function examWhen(exam: { date: string; time: string | null }, today: string): string {
    const day = dayLabel(exam.date, today).toLowerCase();
    return exam.time ? t(`${day} om ${shortTime(exam.time)}`, `${day} at ${shortTime(exam.time)}`) : day;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const postsOf = (member: AppStudyMemberState | undefined) => (member?.post ? member.post.split(' · ') : []);
const nameOf = (member: AppStudyMemberState | undefined) => (!member ? t('Iemand', 'Someone') : member.isYou ? t('Jij', 'You') : firstName(member.name));

function wishProblem(error: unknown): string {
    const code = error instanceof BlokError ? error.code : null;
    if (code === 'EXAM_OVER') return t('Dat examen is al begonnen.', 'That exam has already started.');
    if (code === 'ALREADY_WISHED') return t('Je wenste al succes voor dit examen.', 'You already wished luck for this exam.');
    if (code === 'NOT_FOUND') return t('Dat examen staat niet meer in de groep.', 'That exam is no longer in the group.');
    return messageFor(error);
}

const SUGGESTIONS = () => [t('Succes! 🍀', 'Good luck! 🍀'), t('Je kan dit', 'You got this'), t('Smijt ze plat', 'Crush it'), t('Achteraf een pint?', 'A drink afterwards?')];

// -----------------------------------------------------------------------------
// Blokken: your next exam
// -----------------------------------------------------------------------------

/**
 * Your exams from the block planner, and passed on to vtk.be so your group sees them: in the app
 * the planning goes through vtk.be, here it does not. `null` while loading or without a planner.
 */
export function useMyExams(): PlannerExam[] | null {
    const [exams, setExams] = useState<PlannerExam[] | null>(null);
    useEffect(() => {
        let live = true;
        fetchPlannerOnce().then(
            (result: unknown) => {
                if (!live || !result || isErrorResponse(result)) return;
                const list = convertToStudyPlanner(result).block.exams.map(({ id, subject, subjectLabel, date, time }) => ({ id, subject, subjectLabel, date, time }));
                setExams(list);
                // Best effort: without it the group sees them at the next visit of the app.
                copyExams(list).catch(() => {});
            },
            () => {},
        );
        return () => {
            live = false;
        };
    }, []);
    return exams;
}

/** Under the tiles on Blokken, above your landmark: your next exam, or the question to fill them in. */
export function NextExamCard({ exams }: { exams: PlannerExam[] }) {
    const today = todayInLeuven();
    const next = exams
        .filter((exam) => !examStarted(exam, today))
        .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '99').localeCompare(b.time ?? '99'))[0];
    const days = next ? daysBetween(today, next.date) : 0;
    const title = next ? `${next.subjectLabel}, ${examWhen(next, today)}` : t('Vul je examens in', 'Add your exams');
    return (
        <Link href={PLANNER_BLOCK} className="vtk-panel flex items-center gap-3 p-4 no-underline hover:bg-surface-hover">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-vtk-yellow/30 text-page-title">
                {next ? <PencilLine className="size-5" aria-hidden="true" /> : <Plus className="size-5" aria-hidden="true" />}
            </span>
            <span className="min-w-0 flex-1">
                {next ? <span className="vtk-label block">{t('Volgend examen', 'Next exam')}</span> : null}
                <span className="block truncate text-body font-semibold text-fg">{title}</span>
                {next ? null : (
                    <span className="block text-small text-fg-muted">
                        {t(
                            'Dan ziet je groep wanneer je examen hebt, en telt die dag niet mee voor je dagdoel.',
                            'Your group then sees when you have an exam, and that day does not count towards your daily goal.',
                        )}
                    </span>
                )}
            </span>
            {next && days > 0 ? (
                <span className="shrink-0 rounded-full bg-vtk-yellow/30 px-2.5 py-1 text-small font-semibold text-page-title">
                    {days === 1 ? t('morgen', 'tomorrow') : t(`over ${days} dagen`, `in ${days} days`)}
                </span>
            ) : (
                <ChevronRight className="size-4 shrink-0 text-fg-muted" aria-hidden="true" />
            )}
        </Link>
    );
}

// -----------------------------------------------------------------------------
// The group
// -----------------------------------------------------------------------------

export function GroupExams({ group }: { group: AppStudyGroup }) {
    const resource = useBlokResource(`groep-examens:${group.id}`, () => fetchStudyGroupExams(group.id));
    const data = resource.data;
    const praesidium = group.kind === 'praesidium';
    const [scope, setScope] = useState<'post' | 'all'>('post');
    const [selected, setSelected] = useState<string | null>(null);
    const [wished, setWished] = useState<Set<string>>(new Set());
    const [shown, setShown] = useState(LIST_STEP);
    const [sharing, setSharing] = useState<boolean | null>(null);
    const viewKey = praesidium ? 'blokken:examens-weergave-praesidium' : 'blokken:examens-weergave';
    // Read on the first render: this card only mounts in the browser, after the group loaded.
    const [view, setViewState] = useState<ExamView>(() => {
        const saved = typeof window === 'undefined' ? null : window.localStorage.getItem(viewKey);
        if (praesidium) return saved === 'lijst' ? 'lijst' : 'kalender';
        return saved === 'week' ? 'week' : 'maand';
    });
    const setView = (next: ExamView) => {
        setViewState(next);
        window.localStorage.setItem(viewKey, next);
        setShown(LIST_STEP);
    };

    const memberOf = useMemo(() => new Map(group.members.map((member) => [member.userId, member])), [group.members]);
    const colorOf = useMemo(() => new Map(group.members.map((member, index) => [member.userId, PERSON_COLORS[index % PERSON_COLORS.length]])), [group.members]);
    const myPosts = useMemo(() => postsOf(group.members.find((member) => member.isYou)), [group.members]);
    const exams = useMemo(() => {
        const all = (data?.exams ?? []).filter((exam) => memberOf.has(exam.userId)).map((exam) => (wished.has(exam.id) ? { ...exam, wished: true } : exam));
        if (!praesidium || scope === 'all') return all;
        return all.filter((exam) => {
            const member = memberOf.get(exam.userId);
            return member?.isYou || postsOf(member).some((post) => myPosts.includes(post));
        });
    }, [data, memberOf, praesidium, scope, myPosts, wished]);

    const heading = (
        <div className="flex items-center justify-between gap-2">
            <SectionHeading>{t('Examens', 'Exams')}</SectionHeading>
            <span className="flex-1" />
            <ViewToggle
                value={view}
                options={
                    praesidium
                        ? [
                              { value: 'kalender', label: t('Kalender', 'Calendar') },
                              { value: 'lijst', label: t('Lijst', 'List') },
                          ]
                        : [
                              { value: 'maand', label: t('Maand', 'Month') },
                              { value: 'week', label: t('Week', 'Week') },
                          ]
                }
                onChange={setView}
            />
            <InfoButton
                title={t('Examens in de groep', 'Exams in the group')}
                text={t(
                    'Je examens vul je in in de planner, onder Blok. Je groepen zien er het vak, de dag en het uur van, je taken niet. Een examendag telt niet mee voor je dagdoel en breekt je reeks niet. Wie examen heeft, kan je één keer succes wensen, tot het examen begint: met één klik, of met een eigen berichtje.',
                    'You add your exams in the planner, under Exams. Your groups see the course, the day and the time, not your tasks. An exam day does not count towards your daily goal and does not break your streak. You can wish someone luck once per exam until it starts: with one click, or with a message of your own.',
                )}
            />
        </div>
    );
    if (!data) {
        return (
            <>
                {heading}
                <Hint>{resource.error ? t('De examens konden niet geladen worden.', 'The exams could not be loaded.') : t('Laden...', 'Loading...')}</Hint>
            </>
        );
    }
    const today = data.today;
    const day = selected ?? today;
    const share = sharing ?? data.shareExams;
    const markWished = (id: string) => setWished((previous) => new Set(previous).add(id));
    const select = (next: string) => {
        setSelected(next === today ? null : next);
        setShown(LIST_STEP);
    };

    return (
        <>
            {heading}
            {praesidium && view === 'kalender' ? (
                <Segments
                    value={scope}
                    options={[
                        { value: 'post', label: t('Mijn post', 'My post') },
                        { value: 'all', label: t(`Iedereen (${group.members.length})`, `Everyone (${group.members.length})`) },
                    ]}
                    onChange={(next) => {
                        setScope(next);
                        setShown(LIST_STEP);
                    }}
                />
            ) : null}
            {exams.length === 0 ? (
                <Card className="grid gap-2">
                    <CardTitle>{t('Nog geen examens', 'No exams yet')}</CardTitle>
                    <Hint>{t('Wie zijn examens invult in de planner, staat hier met zijn kleur in de kalender.', 'Anyone who adds their exams in the planner shows up here in their colour.')}</Hint>
                    <Link href={PLANNER_BLOCK} className="vtk-button w-fit">
                        {t('Naar je examens', 'Go to your exams')}
                    </Link>
                </Card>
            ) : praesidium && view === 'lijst' ? (
                <PraesidiumList
                    exams={(data.exams ?? []).filter((exam) => memberOf.has(exam.userId)).map((exam) => (wished.has(exam.id) ? { ...exam, wished: true } : exam))}
                    today={today}
                    members={group.members}
                    memberOf={memberOf}
                    myPosts={myPosts}
                    onWished={markWished}
                />
            ) : (
                <>
                    {praesidium ? (
                        <Calendar exams={exams} today={today} selected={day} heat={scope === 'all'} memberOf={memberOf} colorOf={colorOf} onSelect={select} />
                    ) : view === 'week' ? (
                        <WeekBars exams={exams} today={today} selected={day} memberOf={memberOf} colorOf={colorOf} onSelect={select} />
                    ) : (
                        <MonthAvatars exams={exams} today={today} selected={day} memberOf={memberOf} onSelect={select} />
                    )}
                    {praesidium && scope === 'all' ? (
                        <DayByPost exams={exams.filter((exam) => exam.date === day)} day={day} today={today} memberOf={memberOf} myPosts={myPosts} onWished={markWished} />
                    ) : (
                        <Card className="grid gap-1">
                            <div className="flex items-center justify-between gap-2">
                                <CardTitle>{day === today ? t('Eerstvolgende', 'Coming up') : t(`Vanaf ${dayLabel(day, today).toLowerCase()}`, `From ${dayLabel(day, today).toLowerCase()}`)}</CardTitle>
                                {day !== today ? (
                                    <button type="button" className="text-small font-semibold text-page-title hover:underline" onClick={() => setSelected(null)}>
                                        {t('Naar vandaag', 'Back to today')}
                                    </button>
                                ) : null}
                            </div>
                            <ExamList exams={exams.filter((exam) => exam.date >= day)} shown={shown} today={today} memberOf={memberOf} onWished={markWished} />
                            {exams.filter((exam) => exam.date >= day).length > shown ? (
                                <button type="button" className="py-2 text-left text-small font-semibold text-page-title hover:underline" onClick={() => setShown((count) => count + LIST_STEP)}>
                                    {t('Toon meer', 'Show more')}
                                </button>
                            ) : null}
                        </Card>
                    )}
                </>
            )}
            <label className="flex items-center gap-3 px-1">
                <input
                    type="checkbox"
                    checked={share}
                    onChange={(event) => {
                        const next = event.target.checked;
                        setSharing(next);
                        setShareExams(next)
                            .then(() => resource.reload())
                            .catch(() => setSharing(null));
                    }}
                    className="size-4 accent-vtk-navy"
                />
                <span className="text-small text-fg-secondary">{t('Mijn groepen zien mijn examens (vak, dag en uur)', 'My groups see my exams (course, day and time)')}</span>
            </label>
        </>
    );
}

type ExamView = 'maand' | 'week' | 'kalender' | 'lijst';

function ViewToggle({ value, options, onChange }: { value: ExamView; options: { value: ExamView; label: string }[]; onChange: (next: ExamView) => void }) {
    return (
        <span className="flex rounded-full bg-white p-0.5 shadow-sm">
            {options.map((option) => (
                <button
                    key={option.value}
                    type="button"
                    aria-pressed={option.value === value}
                    onClick={() => onChange(option.value)}
                    className={cn('h-7 rounded-full px-2.5 text-small font-semibold', option.value === value ? 'bg-vtk-navy text-white' : 'text-fg-secondary hover:text-fg')}
                >
                    {option.label}
                </button>
            ))}
        </span>
    );
}

function byDayOf(exams: AppStudyExam[]): Map<string, AppStudyExam[]> {
    const map = new Map<string, AppStudyExam[]>();
    for (const exam of exams) map.set(exam.date, [...(map.get(exam.date) ?? []), exam]);
    return map;
}

const weekdayShort = (date: string) => new Intl.DateTimeFormat(intlLocale(), { timeZone: 'UTC', weekday: 'short' }).format(new Date(`${date}T12:00:00Z`)).replace(/\./g, '');

/** Month: only the weeks from the first exam to the last, with who per day as avatars. */
function MonthAvatars({
    exams,
    today,
    selected,
    memberOf,
    onSelect,
}: {
    exams: AppStudyExam[];
    today: string;
    selected: string;
    memberOf: Map<string, AppStudyMemberState>;
    onSelect: (day: string) => void;
}) {
    const byDay = byDayOf(exams);
    const last = exams[exams.length - 1].date;
    const weeks: string[][] = [];
    for (let start = mondayOf(exams[0].date); start <= last && weeks.length < MAX_WEEKS; start = addDays(start, 7)) {
        weeks.push(Array.from({ length: 7 }, (_, index) => addDays(start, index)));
    }
    return (
        <Card className="grid gap-1 p-2!">
            <div className="grid grid-cols-7 gap-1">
                {weeks[0].map((date) => (
                    <div key={date} className="text-center text-caption font-semibold text-fg-muted">
                        {weekdayShort(date)}
                    </div>
                ))}
            </div>
            {weeks.map((week) => (
                <div key={week[0]} className="grid grid-cols-7 gap-1">
                    {week.map((date) => {
                        const list = byDay.get(date) ?? [];
                        const label = `${dayLabel(date, today)}, ${list.length === 0 ? t('geen examens', 'no exams') : list.map((exam) => `${nameOf(memberOf.get(exam.userId))}: ${examLine(exam)}`).join(', ')}`;
                        return (
                            <button
                                key={date}
                                type="button"
                                aria-label={label}
                                aria-pressed={date === selected}
                                title={label}
                                onClick={() => onSelect(date)}
                                className={cn('flex h-[52px] min-w-0 flex-col items-center gap-1 rounded-xl pt-1', date === selected && 'bg-surface-muted', date < today && 'opacity-45')}
                            >
                                <span className={cn('rounded-md px-1 text-caption font-semibold', date === today ? 'bg-vtk-navy text-vtk-yellow' : 'text-fg')}>{Number(date.slice(8, 10))}</span>
                                <span className="flex items-center">
                                    {list.slice(0, 3).map((exam, index) => {
                                        const member = memberOf.get(exam.userId);
                                        return member ? (
                                            <span key={exam.id} className={cn('rounded-md border-[1.5px] border-white', index > 0 && '-ml-1.5')}>
                                                <MemberAvatar member={member} size={16} ring={false} />
                                            </span>
                                        ) : null;
                                    })}
                                    {list.length > 3 ? <span className="pl-0.5 text-[10px] font-semibold text-fg-muted">+{list.length - 3}</span> : null}
                                </span>
                            </button>
                        );
                    })}
                </div>
            ))}
        </Card>
    );
}

/** Week: one week at a time, "Noor · 9:00 Algebra" per day in their colour, like a study group's spreadsheet. */
function WeekBars({
    exams,
    today,
    selected,
    memberOf,
    colorOf,
    onSelect,
}: {
    exams: AppStudyExam[];
    today: string;
    selected: string;
    memberOf: Map<string, AppStudyMemberState>;
    colorOf: Map<string, string>;
    onSelect: (day: string) => void;
}) {
    const byDay = byDayOf(exams);
    const first = mondayOf(exams[0].date);
    const last = mondayOf(exams[exams.length - 1].date);
    const clamp = (monday: string) => (monday < first ? first : monday > last ? last : monday);
    const [monday, setMonday] = useState(() => clamp(mondayOf(selected)));
    const week = Array.from({ length: 7 }, (_, index) => addDays(monday, index));
    return (
        <Card className="grid gap-0 px-3! pt-1!">
            <div className="flex items-center justify-between">
                <button type="button" aria-label={t('Vorige week', 'Previous week')} disabled={monday <= first} onClick={() => setMonday(addDays(monday, -7))} className="grid size-11 place-items-center disabled:opacity-30">
                    <ChevronLeft className="size-5" aria-hidden="true" />
                </button>
                <span className="text-body font-semibold text-fg">{t(`${shortDay(week[0])} tot ${shortDay(week[6])}`, `${shortDay(week[0])} to ${shortDay(week[6])}`)}</span>
                <button type="button" aria-label={t('Volgende week', 'Next week')} disabled={monday >= last} onClick={() => setMonday(addDays(monday, 7))} className="grid size-11 place-items-center disabled:opacity-30">
                    <ChevronRight className="size-5" aria-hidden="true" />
                </button>
            </div>
            {week.map((date) => {
                const list = byDay.get(date) ?? [];
                const strong = date === selected || date === today;
                return (
                    <button
                        key={date}
                        type="button"
                        aria-pressed={date === selected}
                        onClick={() => onSelect(date)}
                        className={cn('flex min-h-9 gap-2 border-t border-border py-1.5 text-left', date < today && 'opacity-45')}
                    >
                        <span className={cn('w-11 shrink-0 pt-1 text-small', strong ? 'font-bold text-page-title' : 'font-medium text-fg-secondary')}>
                            {weekdayShort(date)} {Number(date.slice(8, 10))}
                        </span>
                        <span className="grid min-w-0 flex-1 content-center gap-1">
                            {list.length === 0 ? (
                                <span className="text-small text-fg-muted">{t('geen examens', 'no exams')}</span>
                            ) : (
                                list.map((exam) => (
                                    <span key={exam.id} className="truncate rounded-md px-2 py-1 text-small text-white" style={{ background: colorOf.get(exam.userId) }}>
                                        <b className="font-semibold">{nameOf(memberOf.get(exam.userId))}</b>
                                        {exam.time ? ` · ${shortTime(exam.time)}` : ''} {exam.subject}
                                    </span>
                                ))
                            )}
                        </span>
                    </button>
                );
            })}
        </Card>
    );
}

/** The praesidium as a list: search by name, course or post, a pill per post (yours first), the next ones. */
function PraesidiumList({
    exams,
    today,
    members,
    memberOf,
    myPosts,
    onWished,
}: {
    exams: AppStudyExam[];
    today: string;
    members: AppStudyMemberState[];
    memberOf: Map<string, AppStudyMemberState>;
    myPosts: string[];
    onWished: (id: string) => void;
}) {
    const [query, setQuery] = useState('');
    const [post, setPost] = useState<string | null>(null);
    const [shown, setShown] = useState(LIST_STEP);
    const posts = useMemo(() => {
        const size = new Map<string, number>();
        for (const member of members) for (const name of postsOf(member)) size.set(name, (size.get(name) ?? 0) + 1);
        return [...size.keys()].sort((a, b) => Number(myPosts.includes(b)) - Number(myPosts.includes(a)) || (size.get(b) ?? 0) - (size.get(a) ?? 0) || a.localeCompare(b));
    }, [members, myPosts]);
    const needle = query.trim().toLowerCase();
    const filtered = exams.filter((exam) => {
        if (exam.date < today) return false;
        const member = memberOf.get(exam.userId);
        const memberPosts = postsOf(member);
        if (post && !memberPosts.includes(post)) return false;
        return !needle || [member?.name ?? '', exam.subject, ...memberPosts].some((text) => text.toLowerCase().includes(needle));
    });
    return (
        <>
            <label className="flex h-11 items-center gap-2 rounded-full bg-white px-4 shadow-sm">
                <Search className="size-4 text-fg-muted" aria-hidden="true" />
                <input
                    value={query}
                    onChange={(event) => {
                        setQuery(event.target.value);
                        setShown(LIST_STEP);
                    }}
                    placeholder={t('Zoek iemand, een vak of een post', 'Search a person, course or post')}
                    aria-label={t('Zoek in de examens', 'Search the exams')}
                    className="min-w-0 flex-1 bg-transparent text-body outline-none"
                />
            </label>
            <div className="flex gap-1.5 overflow-x-auto pb-1">
                {[null, ...posts].map((name) => (
                    <button
                        key={name ?? 'alle'}
                        type="button"
                        aria-pressed={name === post}
                        onClick={() => {
                            setPost(name);
                            setShown(LIST_STEP);
                        }}
                        className={cn('h-9 shrink-0 rounded-full border px-3 text-small font-semibold', name === post ? 'border-vtk-navy bg-vtk-navy text-white' : 'border-border bg-white text-fg-secondary')}
                    >
                        {name ?? t('Alle posten', 'All posts')}
                    </button>
                ))}
            </div>
            <Card className="grid gap-1">
                <CardTitle>{t('Eerstvolgende', 'Coming up')}</CardTitle>
                {filtered.length === 0 ? (
                    <Hint>{t('Niemand gevonden met een examen vanaf vandaag.', 'Nobody found with an exam from today.')}</Hint>
                ) : (
                    <ExamList exams={filtered} shown={shown} today={today} memberOf={memberOf} onWished={onWished} />
                )}
                {filtered.length > shown ? (
                    <button type="button" className="py-2 text-left text-small font-semibold text-page-title hover:underline" onClick={() => setShown((count) => count + LIST_STEP)}>
                        {t('Toon meer', 'Show more')}
                    </button>
                ) : null}
            </Card>
        </>
    );
}

function Calendar({
    exams,
    today,
    selected,
    heat,
    memberOf,
    colorOf,
    onSelect,
}: {
    exams: AppStudyExam[];
    today: string;
    selected: string;
    heat: boolean;
    memberOf: Map<string, AppStudyMemberState>;
    colorOf: Map<string, string>;
    onSelect: (day: string) => void;
}) {
    const byDay = new Map<string, AppStudyExam[]>();
    for (const exam of exams) byDay.set(exam.date, [...(byDay.get(exam.date) ?? []), exam]);
    const first = exams[0].date < today ? exams[0].date : today;
    const last = exams[exams.length - 1].date > today ? exams[exams.length - 1].date : today;
    const weeks: string[][] = [];
    for (let start = mondayOf(first); start <= last && weeks.length < MAX_WEEKS; start = addDays(start, 7)) {
        weeks.push(Array.from({ length: 7 }, (_, index) => addDays(start, index)));
    }
    const weekday = new Intl.DateTimeFormat(intlLocale(), { timeZone: 'UTC', weekday: 'short' });
    const people = [...new Set(exams.map((exam) => exam.userId))];

    return (
        <Card className="grid gap-1 p-2!">
            <div className="grid grid-cols-7 gap-1">
                {weeks[0].map((date) => (
                    <div key={date} className="text-center text-caption font-semibold text-fg-muted">
                        {weekday.format(new Date(`${date}T12:00:00Z`)).replace(/\./g, '')}
                    </div>
                ))}
            </div>
            {weeks.map((week) => (
                <div key={week[0]} className="grid grid-cols-7 gap-1">
                    {week.map((date) => {
                        const list = byDay.get(date) ?? [];
                        const count = list.length;
                        const label = `${dayLabel(date, today)}, ${count === 0 ? t('geen examens', 'no exams') : list.map((exam) => `${nameOf(memberOf.get(exam.userId))}: ${examLine(exam)}`).join(', ')}`;
                        return (
                            <button
                                key={date}
                                type="button"
                                aria-label={label}
                                aria-pressed={date === selected}
                                title={label}
                                onClick={() => onSelect(date)}
                                className={cn(
                                    'flex min-h-16 min-w-0 flex-col gap-0.5 rounded-lg border p-0.5 text-left',
                                    date === selected ? 'border-2 border-page-title' : 'border-border',
                                    date < today && 'opacity-45',
                                    heat && 'items-center',
                                    heat && count > 0 && (count >= 8 ? 'bg-vtk-yellow-dark' : count >= 4 ? 'bg-vtk-yellow' : 'bg-vtk-yellow/30'),
                                )}
                            >
                                <span className={cn('self-end rounded-md px-1 text-caption font-semibold', date === today ? 'bg-vtk-navy text-vtk-yellow' : 'text-fg')}>
                                    {Number(date.slice(8, 10))}
                                </span>
                                {heat ? (
                                    count > 0 ? (
                                        <span className="text-body font-semibold text-vtk-navy">{count}</span>
                                    ) : null
                                ) : (
                                    <>
                                        {list.slice(0, BARS).map((exam) => (
                                            <span key={exam.id} className="truncate rounded px-1 text-[10px] leading-[14px] font-semibold text-white" style={{ background: colorOf.get(exam.userId) }}>
                                                {nameOf(memberOf.get(exam.userId))}
                                            </span>
                                        ))}
                                        {count > BARS ? <span className="px-0.5 text-[10px] font-semibold text-fg-muted">+{count - BARS}</span> : null}
                                    </>
                                )}
                            </button>
                        );
                    })}
                </div>
            ))}
            {heat ? (
                <div className="flex items-center gap-2 px-1 pt-2 text-small text-fg-secondary">
                    {t('minder', 'fewer')}
                    <span className="h-3 w-5 rounded bg-vtk-yellow/30" />
                    <span className="h-3 w-5 rounded bg-vtk-yellow" />
                    <span className="h-3 w-5 rounded bg-vtk-yellow-dark" />
                    {t('meer', 'more')}
                </div>
            ) : (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 pt-2">
                    {people.map((userId) => (
                        <span key={userId} className="flex items-center gap-1.5 text-small text-fg-secondary">
                            <span className="size-2.5 rounded-sm" style={{ background: colorOf.get(userId) }} />
                            {nameOf(memberOf.get(userId))}
                        </span>
                    ))}
                </div>
            )}
        </Card>
    );
}

function ExamList({
    exams,
    shown,
    today,
    memberOf,
    onWished,
}: {
    exams: AppStudyExam[];
    shown: number;
    today: string;
    memberOf: Map<string, AppStudyMemberState>;
    onWished: (id: string) => void;
}) {
    const visible = exams.slice(0, shown);
    if (visible.length === 0) return <Hint>{t('Vanaf die dag staan er geen examens meer.', 'No more exams from that day on.')}</Hint>;
    const days = [...new Set(visible.map((exam) => exam.date))];
    return (
        <>
            {days.map((date) => (
                <div key={date}>
                    <div className="vtk-label pt-2">{dayLabel(date, today)}</div>
                    {visible
                        .filter((exam) => exam.date === date)
                        .map((exam) => (
                            <ExamRow key={exam.id} exam={exam} member={memberOf.get(exam.userId)} today={today} onWished={onWished} />
                        ))}
                </div>
            ))}
        </>
    );
}

function ExamRow({ exam, member, today, onWished }: { exam: AppStudyExam; member: AppStudyMemberState | undefined; today: string; onWished: (id: string) => void }) {
    return (
        <div className="flex items-center gap-3 py-1.5">
            {member ? <MemberAvatar member={member} size={36} ring={false} /> : <span className="size-9" />}
            <div className="min-w-0 flex-1">
                <div className="truncate text-body font-semibold text-fg">{nameOf(member)}</div>
                <div className="truncate text-small text-fg-muted">{examLine(exam)}</div>
            </div>
            {exam.wishes !== undefined ? (
                exam.wishes > 0 ? (
                    <span className="text-small font-semibold text-success-text">{exam.wishes === 1 ? t('1 wens', '1 wish') : t(`${exam.wishes} wensen`, `${exam.wishes} wishes`)}</span>
                ) : null
            ) : exam.wished ? (
                <span className="flex items-center gap-1 text-small font-semibold text-success-text">
                    <Check className="size-3.5" aria-hidden="true" />
                    {t('Gewenst', 'Wished')}
                </span>
            ) : examStarted(exam, today) ? null : (
                <WishButtons exam={exam} name={nameOf(member)} today={today} onWished={onWished} />
            )}
        </div>
    );
}

function DayByPost({
    exams,
    day,
    today,
    memberOf,
    myPosts,
    onWished,
}: {
    exams: AppStudyExam[];
    day: string;
    today: string;
    memberOf: Map<string, AppStudyMemberState>;
    myPosts: string[];
    onWished: (id: string) => void;
}) {
    const [open, setOpen] = useState<Set<string>>(new Set());
    const groups = new Map<string, AppStudyExam[]>();
    for (const exam of exams) {
        const post = postsOf(memberOf.get(exam.userId))[0] ?? t('Zonder post', 'No post');
        groups.set(post, [...(groups.get(post) ?? []), exam]);
    }
    const sorted = [...groups.entries()].sort(([a, x], [b, y]) => Number(myPosts.includes(b)) - Number(myPosts.includes(a)) || y.length - x.length);
    return (
        <Card className="grid gap-2">
            <div className="flex items-center justify-between">
                <CardTitle>{dayLabel(day, today)}</CardTitle>
                <span className="text-small text-fg-muted">{exams.length === 1 ? t('1 examen', '1 exam') : t(`${exams.length} examens`, `${exams.length} exams`)}</span>
            </div>
            {exams.length === 0 ? <Hint>{t('Niemand heeft die dag examen.', 'Nobody has an exam that day.')}</Hint> : null}
            {sorted.map(([post, list]) => {
                const mine = myPosts.includes(post);
                const expanded = mine || open.has(post);
                return (
                    <div key={post} className="border-t border-border pt-2">
                        <button
                            type="button"
                            aria-expanded={expanded}
                            disabled={mine}
                            onClick={() =>
                                setOpen((previous) => {
                                    const next = new Set(previous);
                                    if (next.has(post)) next.delete(post);
                                    else next.add(post);
                                    return next;
                                })
                            }
                            className="flex min-h-11 w-full items-center gap-3 text-left"
                        >
                            <span className="flex w-16 shrink-0">
                                {list.slice(0, 3).map((exam, index) => {
                                    const member = memberOf.get(exam.userId);
                                    return member ? (
                                        <span key={exam.id} className={cn('rounded-lg border-2 border-surface', index > 0 && '-ml-2.5')}>
                                            <MemberAvatar member={member} size={24} ring={false} />
                                        </span>
                                    ) : null;
                                })}
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-body font-semibold text-fg">{mine ? t(`${post}, jouw post`, `${post}, your post`) : post}</span>
                                {expanded ? null : <span className="block truncate text-small text-fg-muted">{list.map((exam) => nameOf(memberOf.get(exam.userId))).join(', ')}</span>}
                            </span>
                            {mine ? null : expanded ? <ChevronDown className="size-4 text-fg-muted" aria-hidden="true" /> : <ChevronRight className="size-4 text-fg-muted" aria-hidden="true" />}
                        </button>
                        {expanded ? list.map((exam) => <ExamRow key={exam.id} exam={exam} member={memberOf.get(exam.userId)} today={today} onWished={onWished} />) : null}
                    </div>
                );
            })}
        </Card>
    );
}

/** "Succes 🍀" in one click, and next to it a round button for a message of your own. */
function WishButtons({ exam, name, today, onWished }: { exam: AppStudyExam; name: string; today: string; onWished: (id: string) => void }) {
    const { showToast } = useToast();
    const [busy, setBusy] = useState(false);
    const [writing, setWriting] = useState(false);
    const [text, setText] = useState('');
    const send = (message: string | null) => {
        setBusy(true);
        wishExamLuck(exam.id, message)
            .then(() => {
                setWriting(false);
                onWished(exam.id);
            })
            .catch((error: unknown) => showToast(wishProblem(error), 'error'))
            .finally(() => setBusy(false));
    };
    return (
        <div className="flex shrink-0 items-center gap-1.5">
            <button
                type="button"
                disabled={busy}
                aria-label={t(`Wens ${name} succes`, `Wish ${name} good luck`)}
                onClick={() => send(null)}
                className="h-9 rounded-full bg-vtk-navy px-3.5 text-small font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
                {t('Succes 🍀', 'Good luck 🍀')}
            </button>
            <button
                type="button"
                disabled={busy}
                aria-label={t(`Eigen berichtje aan ${name}`, `Your own message to ${name}`)}
                title={t('Eigen berichtje', 'Your own message')}
                onClick={() => setWriting(true)}
                className="flex size-9 items-center justify-center rounded-full border border-border text-page-title hover:bg-surface-hover"
            >
                <MessageCircle className="size-4" aria-hidden="true" />
            </button>
            <Sheet open={writing} title={t(`Bericht aan ${name}`, `Message to ${name}`)} onClose={() => setWriting(false)} size="sm">
                <Hint>{`${exam.subject}, ${examWhen(exam, today)}`}</Hint>
                <div className="flex flex-wrap gap-2">
                    {SUGGESTIONS().map((suggestion) => (
                        <button key={suggestion} type="button" onClick={() => setText(suggestion)} className="rounded-full border border-border px-3 py-1.5 text-small text-fg-secondary hover:bg-surface-hover">
                            {suggestion}
                        </button>
                    ))}
                </div>
                <textarea
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                    maxLength={STUDY_EXAM_MESSAGE_MAX}
                    rows={3}
                    placeholder={t('Je berichtje', 'Your message')}
                    aria-label={t('Je berichtje', 'Your message')}
                    className="vtk-input"
                />
                <div className="flex justify-between gap-2 text-small text-fg-muted">
                    <span>{t(`${name} krijgt het als melding, met het klavertje.`, `${name} gets it as a notification, with the clover.`)}</span>
                    <span>
                        {text.length}/{STUDY_EXAM_MESSAGE_MAX}
                    </span>
                </div>
                <button type="button" className="vtk-button vtk-button-primary" disabled={busy || text.trim().length === 0} onClick={() => send(text.trim())}>
                    {t('Stuur 🍀', 'Send 🍀')}
                </button>
            </Sheet>
        </div>
    );
}
