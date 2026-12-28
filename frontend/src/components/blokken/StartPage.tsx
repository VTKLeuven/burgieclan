'use client';

import Link from '@/components/ui/Link';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import { ChevronDown, ChevronLeft, ChevronRight, LayoutGrid, Lock, Pause, Play, SkipForward, Square, UserPlus, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
    chooseOvertimeBuilding,
    chooseStopwatchBuilding,
    fetchStudyCity,
    fetchStudyCollection,
    fetchStudyOverview,
    messageFor,
    setStudySittingSubject,
    setStudySubjects,
    setStudyTasks,
    startStudySession,
    stopStudySession,
    updateStudySession,
    updateStudyShop,
    useBlokResource,
} from './api';
import { AvatarImage, BuildingImage, Card, CardTitle, Choices, Coins, Confirm, LandmarkImage, ProgressBar, Segments, Sheet } from './Art';
import { BuildingChoice } from './BuildingChoice';
import { Collapse } from './Collapse';
import { DesktopApp, DesktopAppLink } from './DesktopApp';
import { useBlokken } from './BlokkenShell';
import { currentGroup, getPref, liveLine, presentMembers, setPref, shopErrorText } from './groups';
import { Fireworks } from './Fireworks';
import { Island, useClock, useReducedMotion, useWidth } from './Island';
import { Columns } from './Layout';
import { canChooseLandmark, currentLandmark, finishedLandmark, LandmarkPicker, landmarkTitle } from './Landmark';
import { AvatarStack } from './Members';
import { NewYearGift } from './NewYearGift';
import { SubjectPicker, SubjectsEditor, TaskList, useTimetable } from './Subjects';
import { Door, ShowcaseTiles } from './Tiles';
import { Forgotten } from './Forgotten';
import { NextExamCard, useMyExams } from './Exams';
import { AVATARS, EARNED_HOW } from './lib/avatars';
import { ACHIEVEMENT_IN_TIME, ACHIEVEMENT_TEXT, TIER_NAMES, buildingFact, buildingName, buildingSpan, landmarkLine, landmarkProgress, minutesOf } from './lib/buildings';
import { countedSince, liveBuild, nextBuilding, type LiveBuild } from './lib/clock';
import { useNewYear, type NewYearMoment } from './lib/nieuwjaar';
import { PIXEL } from './lib/pixel';
import { darkness, skyCss, useDarkness } from './lib/daylight';
import { themeToday } from './lib/kerst';
import { count, formatSpan, shortClock, t } from './lib/lang';
import { plotsOf } from './lib/layout';
import { lookAt } from './lib/sprites';
import {
    STUDY_POMODOROS,
    STUDY_RUIN_CLEAR_PRICE,
    isSecretStudyBuilding,
    studyBuildingsFor,
    type AppStudyCollection,
    type AppStudyMode,
    type AppStudyOverview,
    type AppStudySession,
    type AppStudyStopResult,
    type AppStudyTask,
} from './lib/vtkContract';

/** Where you add a friend: the VTK app in the browser, with the search field ready. */
const ADD_FRIENDS = 'https://app.vtk.be/vrienden?zoek=1';

/** The site behind the building you are working on by day, as `bg-vtk-yellow/25`; at sunset it follows the sky (`skyCss`). */
const YELLOW_SITE = 'color-mix(in srgb, var(--color-vtk-yellow) 25%, transparent)';

/**
 * Blokken: you build a building of Leuven by studying. Choose what (`Start`), the site while you work
 * (`Busy`), and what it gave (`Done`). Ported from `BlokkenView`, `BlokStart`, `BlokBezig` and
 * `BlokKlaar` in vtk-app.
 *
 * Like the app, this page does one thing: begin. Your group and My Leuven are tiles underneath; the
 * rest has its own page under the tabs above.
 */
export default function StartPage() {
    const { overview, anchor, apply, reload } = useBlokken();
    const { showToast } = useToast();
    const [busy, setBusy] = useState(false);
    const [finished, setFinished] = useState<{ result: AppStudyStopResult; stopwatch: boolean } | null>(null);
    const [landmarkOpen, setLandmarkOpen] = useState(false);
    const session = overview.session;
    const city = useBlokResource('stad:week:0', () => fetchStudyCity('week', 0));
    const exams = useMyExams();
    const collection = useBlokResource('verzameling', fetchStudyCollection);
    const timetable = useTimetable();

    // The clock counts on locally from what vtk.be said; the shell sends the heartbeat.
    const [now, setNow] = useState(() => Date.now());
    // Waiting for "Vergeten je timer af te zetten?" (`awaySince`): nothing counts until the answer.
    const ticking = Boolean(session && !session.paused && !session.awaySince);
    useEffect(() => {
        if (!ticking) return;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setNow(Date.now());
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [ticking]);
    const elapsed = ticking ? Math.max(0, Math.floor((now - anchor) / 1000)) : 0;

    const call = async (action: () => Promise<AppStudyOverview>) => {
        setBusy(true);
        try {
            apply(await action());
        } catch (error) {
            showToast(messageFor(error), 'error');
        } finally {
            setBusy(false);
        }
    };

    /** `at`: "Yes, adjust it": first count up to there (`countAway`), then stop there. */
    const stop = (at?: number) =>
        call(async () => {
            const stopwatch = session?.build?.mode === 'stopwatch';
            const when = at === undefined ? undefined : { at: new Date(at).toISOString(), build: session?.build?.id };
            if (when) await updateStudySession({ action: 'countAway', ...when });
            const result = await stopStudySession(when);
            if (result.build) {
                setFinished({ result, stopwatch });
                void city.reload();
                void collection.reload();
            } else if (session?.build) {
                showToast(t('Onder de vijf minuten blijft er niets staan. Je tijd telt wel.', 'Under five minutes nothing stays standing. Your time still counts.'), 'success');
            }
            return result.overview;
        });

    /** Ticked off at once; if saving fails, vtk.be puts it back on the next fetch. */
    const saveTasks = (buildId: string, tasks: AppStudyTask[]) => {
        if (overview.session?.build?.id === buildId) {
            apply({ ...overview, session: { ...overview.session, build: { ...overview.session.build, tasks } } });
        }
        setStudyTasks(buildId, tasks).catch((error: unknown) => showToast(messageFor(error), 'error'));
    };

    const group = currentGroup(overview.groups);
    const present = group ? presentMembers(group) : [];
    const landmark = currentLandmark(overview);
    const look = { theme: themeToday(overview.theme), night: false };

    return (
        <>
            <DesktopApp studying={Boolean(session)} />
            <Columns
                side={
                    <>
                        <div className="flex gap-3">
                            <Door
                                href={group ? `/blokken/groep/${encodeURIComponent(group.id)}` : '/blokken/groep/nieuw'}
                                picture={group && present.length > 0 ? <AvatarStack members={present} /> : <Users className="size-7 text-page-title" aria-hidden="true" />}
                                title={group?.name ?? t('Blok samen', 'Study together')}
                                line={group ? liveLine(group) : t('Maak een groep', 'Create a group')}
                            />
                            <Door
                                href="/blokken/leuven"
                                picture={
                                    landmark ? (
                                        <LandmarkImage landmark={landmark} look={look} width={40} />
                                    ) : (
                                        <Island plots={plotsOf((city.data?.builds ?? []).slice(-12))} look={look} width={56} label="" />
                                    )
                                }
                                title={t('Mijn Leuven', 'My Leuven')}
                                line={
                                    landmark
                                        ? `${buildingName(landmark.key)}, ${landmarkLine(landmark)}`
                                        : canChooseLandmark(overview)
                                          ? t('Kies een groot bouwwerk', 'Choose a landmark')
                                          : t(`${formatSpan(overview.weekSeconds)} deze week`, `${formatSpan(overview.weekSeconds)} this week`)
                                }
                            />
                        </div>
                        <FriendsRow overview={overview} />
                        <ShowcaseTiles overview={overview} collection={collection.data} />
                        {/* Your next exam, or the question to fill them in (December 2026): under the tiles, above your landmark. */}
                        {!session && exams ? <NextExamCard exams={exams} /> : null}
                        {/* Whoever builds a landmark sees it here, under the tiles; without one the question is above, in `Start`. */}
                        {!session && landmark ? <LandmarkPill landmark={landmark} onClick={() => setLandmarkOpen(true)} /> : null}
                        {/* It got finished while the timer runs: choose the next one without stopping. */}
                        {session && finishedLandmark(overview) ? <LandmarkPill landmark={null} onClick={() => setLandmarkOpen(true)} /> : null}
                    </>
                }
            >
                {session ? (
                    <Busy
                        overview={overview}
                        session={session}
                        elapsed={elapsed}
                        busy={busy}
                        onPause={() => void call(() => updateStudySession({ action: session.paused ? 'resume' : 'pause' }))}
                        onSkipBreak={() => void call(() => updateStudySession({ action: 'skipBreak' }))}
                        onStop={() => void stop()}
                        onTasks={saveTasks}
                        timetable={timetable}
                        onSubject={(subject) => void call(() => updateStudySession({ action: 'heartbeat', subject }))}
                        away={
                            session.awaySince ? (
                                <Forgotten
                                    session={session}
                                    busy={busy}
                                    onKeep={() => void call(() => updateStudySession({ action: 'countAway' }))}
                                    onStopAt={(at) => void stop(at)}
                                />
                            ) : undefined
                        }
                    />
                ) : (
                    <Start
                        overview={overview}
                        timetable={timetable}
                        busy={busy}
                        onStart={(input) => void call(() => startStudySession(input))}
                        onSaveSubjects={(subjects) => call(() => setStudySubjects(subjects))}
                        onOverview={apply}
                        collection={collection.data}
                    />
                )}
            </Columns>
            <Sheet open={landmarkOpen} title={landmarkTitle()} onClose={() => setLandmarkOpen(false)} size="xl">
                <LandmarkPicker overview={overview} onChange={apply} onDone={() => setLandmarkOpen(false)} />
            </Sheet>

            <NewYearGift gift={overview.gift} quiet={!finished && !landmarkOpen} onChange={() => void reload()} />
            {finished ? (
                <Done
                    result={finished.result}
                    stopwatch={finished.stopwatch}
                    locked={(overview.lockedBuildings ?? []).map((entry) => entry.key)}
                    secret={overview.secretBuildings}
                    theme={themeToday(overview.theme)}
                    subjects={overview.subjects}
                    timetable={timetable}
                    onTasks={saveTasks}
                    onClose={() => setFinished(null)}
                />
            ) : null}
        </>
    );
}

/**
 * Your friends, under the two tiles (26 December 2026): how many you have, which opens the group with all
 * of them, and where to add one. Adding happens in the VTK app, which also runs in the browser.
 */
function FriendsRow({ overview }: { overview: AppStudyOverview }) {
    const group = overview.groups.find((entry) => entry.kind === 'allFriends');
    const friends = group ? group.members.filter((member) => !member.isYou).length : 0;
    const text = (
        <>
            <Users className="size-6 shrink-0 text-page-title" aria-hidden="true" />
            <span className="min-w-0 flex-1">
                <span className="block text-body font-semibold text-page-title">{t('Vrienden', 'Friends')}</span>
                <span className="block truncate text-small text-fg-muted">
                    {friends > 0 ? count(friends, t('vriend', 'friend'), t('vrienden', 'friends')) : t('Zie van elkaar wie er studeert', 'See who of you is studying')}
                </span>
            </span>
        </>
    );
    return (
        <div className="vtk-card flex items-center gap-3">
            {group ? (
                <Link href={`/blokken/groep/${encodeURIComponent(group.id)}`} className="flex min-w-0 flex-1 items-center gap-3">
                    {text}
                </Link>
            ) : (
                <div className="flex min-w-0 flex-1 items-center gap-3">{text}</div>
            )}
            <a href={ADD_FRIENDS} target="_blank" rel="noreferrer" className="vtk-button shrink-0" title={t('Opent de VTK-app in je browser', 'Opens the VTK app in your browser')}>
                <UserPlus aria-hidden="true" />
                {t('Toevoegen', 'Add')}
            </a>
        </div>
    );
}

/** What a browser cannot do, said once: vtk.be counts bricks (and from a date the leaderboard) only with the lock. */
function LockNote({ overview }: { overview: AppStudyOverview }) {
    const required = Boolean(overview.lockRequiredFrom && overview.lockRequiredFrom <= overview.now);
    return (
        <p className="m-0 text-center text-small text-fg-muted">
            {required
                ? t('In de ranglijst en voor bakstenen telt enkel tijd met je andere apps op slot. Dat kan in de VTK-app en in ', 'Only time with your other apps locked counts on the leaderboard and for bricks. You can do that in the VTK app and in ')
                : t('Bakstenen verdien je met je andere apps op slot. Dat kan in de VTK-app en in ', 'You earn bricks with your other apps locked. You can do that in the VTK app and in ')}
            <DesktopAppLink />
            {t(', niet in een browser. Hier bouw je wel aan je stad, je doelen en je reeks.', ', not in a browser. Here you still build your city, your goals and your streak.')}
        </p>
    );
}

// ── Choosing ────────────────────────────────────────────────────────────────

/** Intake #48: show today's total below the clock. */
const TOTAL_CLOCK_PREF = 'totaalklok';

export type StartInput = { subject?: string; mode: AppStudyMode; building?: string; pomodoro?: number; manualBreaks?: boolean; tasks: AppStudyTask[] };

function savedMode(): AppStudyMode {
    const mode = getPref('mode');
    return mode === 'stopwatch' || mode === 'pomodoro' ? mode : 'timer';
}

type Open = 'subject' | 'subjects' | 'buildings' | 'landmark';

/**
 * One building, your course and the button. The building sets the time: a timer of 45 minutes is the
 * CBA. With a stopwatch you choose nothing and get what your time is worth.
 */
function Start({
    overview,
    timetable,
    busy,
    onStart,
    onSaveSubjects,
    onOverview,
    collection,
}: {
    overview: AppStudyOverview;
    timetable: ReturnType<typeof useTimetable>;
    busy: boolean;
    onStart: (input: StartInput) => void;
    onSaveSubjects: (subjects: string[]) => Promise<void>;
    onOverview: (next: AppStudyOverview) => void;
    /** How often you built each building, to show small next to its name. */
    collection: AppStudyCollection | null;
}) {
    const had = collection ? new Map(collection.buildings.map((entry) => [entry.key as string, entry.count])) : null;
    const [mode, setMode] = useState<AppStudyMode>('timer');
    const [picked, setBuilding] = useState('cba');
    // With the hidden buildings you may build; what you picked and no longer may, becomes the CBA.
    const buildings = studyBuildingsFor(overview.secretBuildings);
    const building: string = buildings.find((entry) => entry.key === picked)?.key ?? 'cba';
    /** The building `by` places further, round the end. */
    const neighbour = (by: number): string => buildings[(buildings.findIndex((entry) => entry.key === building) + by + buildings.length) % buildings.length].key;
    const [pomodoro, setPomodoro] = useState(0);
    const [manualBreaks, setManualBreaks] = useState(false);
    const [totalClock, setTotalClock] = useState(false);
    // What this browser remembers, read after the first render so the server and the page agree.
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setMode(savedMode());
        setBuilding(getPref('building') ?? 'cba');
        setPomodoro(getPref('pomodoro') === '1' ? 1 : 0);
        setManualBreaks(getPref('pomodoro.manual') === '1');
        setTotalClock(getPref(TOTAL_CLOCK_PREF) === '1');
    }, []);
    const [subject, setSubject] = useState('');
    const [tasks, setTasks] = useState<string[]>([]);
    const [open, setOpen] = useState<Open | null>(null);
    const landmark = currentLandmark(overview);

    // New Year's Eve without a running timer: the same fireworks as above the site, behind the building you choose.
    const newYear = useNewYear();
    const look = newYear.phase === 'off' ? undefined : lookAt(themeToday(overview.theme), 1);

    const minutes = minutesOf(building);
    const cycle = STUDY_POMODOROS[pomodoro];
    // A building the board locked (Admin › Website › App › Gebouwen), with its price.
    const lockedBuildings = new Map((overview.lockedBuildings ?? []).map((entry) => [entry.key, entry.price]));
    const price = mode === 'stopwatch' ? undefined : lockedBuildings.get(building);
    const [unlocking, setUnlocking] = useState(false);
    const [unlockBusy, setUnlockBusy] = useState(false);
    const { showToast } = useToast();
    const taskCount = tasks.filter((text) => text.trim()).length;
    const pick = (key: string) => {
        setBuilding(key);
        setPref('building', key);
    };
    const step = (by: number) => pick(neighbour(by));

    const begin = () =>
        price !== undefined
            ? setUnlocking(true)
            : onStart({
            subject: subject.trim() || undefined,
            mode,
            ...(mode === 'stopwatch' ? {} : { building }),
            ...(mode === 'pomodoro' ? { pomodoro, ...(manualBreaks ? { manualBreaks } : {}) } : {}),
            tasks: tasks.map((text) => ({ text: text.trim(), done: false })).filter((task) => task.text),
        });

    const titles: Record<Open, string> = {
        subject: t('Waaraan werk je?', 'What are you working on?'),
        subjects: t('Vakken beheren', 'Manage courses'),
        buildings: t('Wat bouw je?', 'What will you build?'),
        landmark: landmarkTitle(),
    };

    return (
        <Card className="grid gap-5 px-4 py-6 sm:px-8">
            <Segments
                label={t('Manier', 'Mode')}
                value={mode}
                options={[
                    { value: 'timer', label: 'Timer' },
                    { value: 'stopwatch', label: 'Stopwatch' },
                    { value: 'pomodoro', label: 'Pomodoro' },
                ]}
                onChange={(next) => {
                    setMode(next);
                    setPref('mode', next);
                }}
                className="mx-auto w-full max-w-md"
            />
            {mode === 'pomodoro' ? (
                <div className="flex justify-center">
                    <Choices
                        value={pomodoro}
                        options={STUDY_POMODOROS.map((entry, index) => ({ value: index, label: `${entry.focus} / ${entry.rest} min` }))}
                        onChange={(next) => {
                            setPomodoro(next);
                            setPref('pomodoro', String(next));
                        }}
                    />
                </div>
            ) : null}
            {/* Intake #43 (20 December 2026): whoever works past the block chooses when the break starts. */}
            {mode === 'pomodoro' ? (
                <label className="mx-auto flex max-w-md items-center gap-3 px-1">
                    <input
                        type="checkbox"
                        checked={manualBreaks}
                        onChange={(event) => {
                            setManualBreaks(event.target.checked);
                            setPref('pomodoro.manual', event.target.checked ? '1' : '0');
                        }}
                        className="size-4 accent-vtk-navy"
                    />
                    <span className="text-small text-fg-secondary">
                        {t(
                            `Zelf pauze nemen: na ${cycle.focus} minuten telt de tijd door tot je op pauze klikt`,
                            `Take breaks yourself: after ${cycle.focus} minutes the time keeps counting until you click pause`,
                        )}
                    </span>
                </label>
            ) : null}
            {/* Intake #48 (21 December 2026), as in vtk-app. */}
            <label className="mx-auto flex max-w-md items-center gap-3 px-1">
                <input
                    type="checkbox"
                    checked={totalClock}
                    onChange={(event) => {
                        setTotalClock(event.target.checked);
                        setPref(TOTAL_CLOCK_PREF, event.target.checked ? '1' : '0');
                    }}
                    className="size-4 accent-vtk-navy"
                />
                <span className="text-small text-fg-secondary">
                    {t('Onder de klok tonen hoelang je vandaag al studeerde', 'Show below the clock how long you studied today')}
                </span>
            </label>

            {mode === 'stopwatch' ? (
                <div className="relative flex justify-center" style={{ height: 210 }}>
                    <PickerSky moment={newYear} />
                    <div className="relative self-end">
                        <BuildingImage building="bos" progress={0} look={look} width={190} />
                    </div>
                </div>
            ) : (
                <div className="relative flex items-end justify-center gap-2" style={{ height: 210 }}>
                    <PickerSky moment={newYear} />
                    <button type="button" className={cn('vtk-icon-button relative mb-16', look && 'bg-surface!')} aria-label={t('Vorig gebouw', 'Previous building')} onClick={() => step(-1)}>
                        <ChevronLeft className="size-5" />
                    </button>
                    <button
                        type="button"
                        className="relative hidden opacity-30 transition-opacity hover:opacity-60 sm:block"
                        aria-hidden="true"
                        tabIndex={-1}
                        onClick={() => step(-1)}
                    >
                        <BuildingImage building={neighbour(-1)} look={look} width={110} />
                    </button>
                    <button
                        type="button"
                        aria-label={t(`${buildingName(building)}. Toont alle gebouwen`, `${buildingName(building)}. Shows all buildings`)}
                        onClick={() => setOpen('buildings')}
                        className="relative"
                    >
                        <span className={cn('block', lockedBuildings.has(building) && 'opacity-40')}>
                            <BuildingImage building={building} look={look} width={190} />
                        </span>
                        {lockedBuildings.has(building) ? <LockBadge price={lockedBuildings.get(building) ?? 0} /> : null}
                    </button>
                    <button
                        type="button"
                        className="relative hidden opacity-30 transition-opacity hover:opacity-60 sm:block"
                        aria-hidden="true"
                        tabIndex={-1}
                        onClick={() => step(1)}
                    >
                        <BuildingImage building={neighbour(1)} look={look} width={110} />
                    </button>
                    <button type="button" className={cn('vtk-icon-button relative mb-16', look && 'bg-surface!')} aria-label={t('Volgend gebouw', 'Next building')} onClick={() => step(1)}>
                        <ChevronRight className="size-5" />
                    </button>
                </div>
            )}

            <div className="text-center">
                <div className="text-[52px] leading-[58px] font-bold tracking-[-0.04em] tabular-nums text-page-title">
                    {mode === 'stopwatch' ? '0:00' : mode === 'timer' ? buildingSpan(building) : `${Math.ceil(minutes / cycle.focus)} x ${cycle.focus} min`}
                </div>
                <div className="text-body text-fg-secondary">
                    {mode === 'stopwatch' ? t('Je gebouw groeit mee met je tijd', 'Your building grows with your time') : buildingName(building)}
                    {/* How often you already built it (26 December 2026): on purpose small and quiet. */}
                    {mode !== 'stopwatch' && had ? (
                        <span className="ml-2 text-caption text-fg-muted">
                            {had.get(building) ? t(`${had.get(building)}× gebouwd`, `built ${had.get(building)}×`) : t('nog niet gebouwd', 'not built yet')}
                        </span>
                    ) : null}
                </div>
            </div>

            <div className="flex flex-wrap justify-center gap-2">
                <button type="button" onClick={() => setOpen('subject')} className="flex h-10 max-w-full items-center gap-1.5 rounded-full bg-surface-muted pr-3 pl-4 hover:bg-surface-hover">
                    <span className="truncate text-body font-semibold text-page-title">{subject.trim() || t('Vak kiezen', 'Choose a course')}</span>
                    {taskCount > 0 ? <span className="text-small text-fg-muted">{`${taskCount} ${taskCount === 1 ? t('taak', 'task') : t('taken', 'tasks')}`}</span> : null}
                    <ChevronDown className="size-4 text-fg-muted" aria-hidden="true" />
                </button>
                {mode !== 'stopwatch' ? (
                    <button type="button" onClick={() => setOpen('buildings')} className="flex h-10 items-center gap-1.5 rounded-full bg-surface-muted px-4 hover:bg-surface-hover">
                        <LayoutGrid className="size-4 text-fg-muted" aria-hidden="true" />
                        <span className="text-body font-semibold text-page-title">{t('Alle gebouwen', 'All buildings')}</span>
                    </button>
                ) : null}
            </div>

            <button type="button" disabled={busy} onClick={begin} className="vtk-button vtk-button-primary mx-auto h-12! w-full max-w-sm rounded-full! text-title!">
                {price !== undefined ? <Lock aria-hidden="true" /> : null}
                {price !== undefined ? t('Ontgrendelen', 'Unlock') : t('Beginnen', 'Start')}
            </button>
            {/* No landmark yet: here, so you see it is possible. Whoever builds one sees it under the tiles. */}
            {!landmark && canChooseLandmark(overview) ? <LandmarkPill landmark={null} onClick={() => setOpen('landmark')} /> : null}
            <LockNote overview={overview} />
            {price !== undefined ? (
                <Confirm
                    open={unlocking}
                    title={t(`${buildingName(building)} is nog dicht`, `${buildingName(building)} is still locked`)}
                    body={
                        overview.coins !== undefined && overview.coins < price
                            ? t(
                                  `Ontgrendelen kost ${price} bakstenen, en je hebt er ${overview.coins}. Kies intussen een ander gebouw.`,
                                  `Unlocking costs ${price} bricks, and you have ${overview.coins}. Choose another building in the meantime.`,
                              )
                            : t(`Ontgrendelen kost ${price} bakstenen. Daarna bouw je het zo vaak je wil.`, `Unlocking costs ${price} bricks. After that, build it as often as you like.`)
                    }
                    confirm={overview.coins !== undefined && overview.coins < price ? t('Oké', 'OK') : t(`Ontgrendelen voor ${price}`, `Unlock for ${price}`)}
                    busy={unlockBusy}
                    onClose={() => setUnlocking(false)}
                    onConfirm={() => {
                        if (overview.coins !== undefined && overview.coins < price) {
                            setUnlocking(false);
                            return;
                        }
                        setUnlockBusy(true);
                        updateStudyShop({ buy: `building:${building}` })
                            .then(() => fetchStudyOverview())
                            .then(onOverview)
                            .then(
                                () => setUnlocking(false),
                                (error: unknown) => showToast(shopErrorText(error), 'error'),
                            )
                            .finally(() => setUnlockBusy(false));
                    }}
                />
            ) : null}

            <Sheet open={open !== null} title={open ? titles[open] : ''} onClose={() => setOpen(null)} size={open === 'buildings' || open === 'landmark' ? 'xl' : 'md'}>
                {open === 'subject' ? (
                    <SubjectPicker
                        value={subject}
                        onChange={setSubject}
                        subjects={overview.subjects}
                        timetable={timetable}
                        tasks={tasks}
                        onTasks={setTasks}
                        onManage={() => setOpen('subjects')}
                        onDone={() => setOpen(null)}
                    />
                ) : open === 'subjects' ? (
                    <SubjectsEditor
                        subjects={overview.subjects}
                        onSave={async (next) => {
                            await onSaveSubjects(next);
                            setOpen('subject');
                        }}
                    />
                ) : open === 'landmark' ? (
                    <LandmarkPicker overview={overview} onChange={onOverview} onDone={() => setOpen(null)} />
                ) : open === 'buildings' ? (
                    <>
                        {landmark || canChooseLandmark(overview) ? (
                            <button type="button" onClick={() => setOpen('landmark')} className="flex min-h-16 items-center gap-3 rounded-card bg-surface-muted px-3.5 py-2 text-left hover:bg-surface-hover">
                                {landmark ? <LandmarkImage landmark={landmark} width={56} /> : null}
                                <span className="min-w-0 flex-1">
                                    <span className="block text-body font-semibold text-fg">{landmark ? buildingName(landmark.key) : landmarkTitle()}</span>
                                    <span className="block text-small text-fg-muted">
                                        {landmark
                                            ? t(`${landmarkLine(landmark)}, groeit met elke sessie`, `${landmarkLine(landmark)}, grows with every session`)
                                            : t('Kies er een om naartoe te studeren', 'Choose one to study towards')}
                                    </span>
                                </span>
                                <ChevronRight className="size-4 text-fg-muted" aria-hidden="true" />
                            </button>
                        ) : null}
                        <div role="radiogroup" className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                            {buildings.map(({ key }) => {
                                const active = key === building;
                                return (
                                    <button
                                        key={key}
                                        type="button"
                                        role="radio"
                                        aria-checked={active}
                                        aria-label={`${buildingName(key)}, ${buildingSpan(key)}${
                                            lockedBuildings.has(key) ? t(`, dicht, ${lockedBuildings.get(key)} bakstenen`, `, locked, ${lockedBuildings.get(key)} bricks`) : ''
                                        }`}
                                        onClick={() => {
                                            pick(key);
                                            setOpen(null);
                                        }}
                                        className={cn(
                                            'relative flex h-40 flex-col items-center justify-end gap-0.5 rounded-card border-[3px] bg-surface-muted px-1.5 pb-2 transition-colors',
                                            active ? 'border-primary' : 'border-transparent hover:bg-surface-hover',
                                        )}
                                    >
                                        <span className={cn('block', lockedBuildings.has(key) && 'opacity-40')}>
                                            <BuildingImage building={key} width={96} />
                                        </span>
                                        {lockedBuildings.has(key) ? <LockBadge price={lockedBuildings.get(key) ?? 0} /> : null}
                                        <span className="mt-1 w-full truncate text-caption font-semibold text-fg">{buildingName(key)}</span>
                                        <span className="text-caption text-fg-muted">
                                            {buildingSpan(key)}
                                            {had?.get(key) ? `, ${had.get(key)}×` : ''}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </>
                ) : null}
            </Sheet>
        </Card>
    );
}

// ── Building ────────────────────────────────────────────────────────────────

/**
 * On New Year's Eve this much more sky above the site, for the fireworks (`Fireworks.tsx`). None on a small
 * phone: Pause and Stop stay where they were.
 */
const fireworksRoom = () => Math.min(116, Math.max(0, window.innerHeight - 728));

/** The night with the fireworks behind the row of buildings, in the room that was there; nothing shifts. */
function PickerSky({ moment }: { moment: NewYearMoment }) {
    const still = useReducedMotion();
    const on = moment.phase !== 'off';
    const clock = useClock(on && !still);
    const [ref, width] = useWidth<HTMLDivElement>(0);
    if (!on) return null;
    return (
        <div ref={ref} className="absolute inset-x-0 -top-2 -bottom-2 overflow-hidden rounded-card" style={{ background: PIXEL.navy }}>
            {moment.phase === 'show' ? <span className="sr-only">{t('Er is vuurwerk.', 'There are fireworks.')}</span> : null}
            {width > 0 ? <Fireworks moment={moment} clock={clock} width={width} sky={130} floor={226} textAt={36} pixel={Math.min(2.4, width / 170)} still={still} zIndex={0} /> : null}
        </div>
    );
}

/** The site: your building under construction, with the clock underneath. After sunset the plot goes dark. */
function Busy({
    overview,
    session,
    elapsed,
    busy,
    onPause,
    onSkipBreak,
    onStop,
    onTasks,
    timetable,
    onSubject,
    away,
}: {
    overview: AppStudyOverview;
    session: AppStudySession;
    elapsed: number;
    busy: boolean;
    onPause: () => void;
    onSkipBreak: () => void;
    onStop: () => void;
    onTasks: (buildId: string, tasks: AppStudyTask[]) => void;
    timetable: ReturnType<typeof useTimetable>;
    /** Switch course without stopping; the time so far stays with the previous course. */
    onSubject: (subject: string) => void;
    /** "Vergeten je timer af te zetten?" (`Forgotten`) when the session waits for it; in place of the clock and the buttons. */
    away?: React.ReactNode;
}) {
    const [asking, setAsking] = useState(false);
    const [subjectSheet, setSubjectSheet] = useState(false);
    // The picker reports every letter you type; the course only goes to the server when the sheet closes.
    const [draft, setDraft] = useState('');
    const draftRef = useRef('');
    const subject = session.subject?.trim() ?? '';
    const chooseDraft = (value: string) => {
        draftRef.current = value;
        setDraft(value);
    };
    const openSubjects = () => {
        chooseDraft(subject);
        setSubjectSheet(true);
    };
    const closeSubjects = () => {
        setSubjectSheet(false);
        const next = draftRef.current.trim();
        if (next !== subject) onSubject(next);
    };
    const [showTasks, setShowTasks] = useState(true);
    const tasks = session.build?.tasks ?? [];
    const dusk = useDarkness();
    // New Year's Eve: whoever studies at midnight looks here, so the fireworks are here too.
    const newYear = useNewYear();
    const fireworks = newYear.phase !== 'off';
    const room = fireworks ? fireworksRoom() : 0;
    const still = useReducedMotion();
    const showClock = useClock(fireworks && !still);
    const [siteRef, siteWidth] = useWidth<HTMLDivElement>(0);
    const live = liveBuild(session, elapsed);
    const resting = Boolean(live?.pomodoro?.resting) && !session.paused;
    // If nothing is heard for three hours during a pause, vtk.be closes the session and a
    // building with a target collapses. Say so, as in vtk-app.
    const fragile = session.paused && Boolean(session.build?.targetSeconds) && Boolean(live && !live.finished);
    const { big, line } = clockText(session, live, elapsed);
    // Intake #48: how long you studied today in total, if you turned that on.
    const today = getPref(TOTAL_CLOCK_PREF) === '1' ? overview.todaySeconds + countedSince(session, elapsed) : null;
    const group = currentGroup(overview.groups);

    // Intake #52: stopping always asks first, as in vtk-app. An unfinished site also says it collapses.
    const unfinished = Boolean(live && session.build?.targetSeconds && !live.finished && live.seconds >= 300);
    const stop = () => setAsking(true);

    return (
        <Card className="overflow-hidden p-0!">
            {live ? (
                <div
                    ref={siteRef}
                    className="relative flex justify-center overflow-hidden pb-6 transition-[padding] duration-1500 motion-reduce:transition-none"
                    style={{ background: skyCss(YELLOW_SITE, PIXEL.navy, dusk), paddingTop: 32 + room }}
                >
                    {fireworks && siteWidth > 0 ? (
                        <>
                            {newYear.phase === 'show' ? <span className="sr-only">{t('Er is vuurwerk.', 'There are fireworks.')}</span> : null}
                            <Fireworks
                                moment={newYear}
                                clock={showClock}
                                width={siteWidth}
                                sky={room + 80}
                                floor={room + 260}
                                textAt={Math.max(38, (room + 80) * 0.38)}
                                pixel={Math.min(2.4, siteWidth / 170)}
                                still={still}
                                zIndex={0}
                            />
                        </>
                    ) : null}
                    <div className="relative z-10">
                        <BuildingImage
                            building={live.building}
                            progress={live.progress}
                            look={lookAt(themeToday(overview.theme), dusk)}
                            width={230}
                            crane
                            label={live.progress < 1 ? t(`${buildingName(live.building)} in aanbouw`, `${buildingName(live.building)} under construction`) : buildingName(live.building)}
                        />
                    </div>
                </div>
            ) : null}
            <div className="grid gap-4 p-4 sm:px-8">
                {away ?? (
                    <>
                        <div className="text-center">
                            <div role="timer" className="text-[68px] leading-[76px] font-bold tracking-[-0.04em] tabular-nums text-page-title">
                                {big}
                            </div>
                            <div className="text-body text-fg-secondary">{line}</div>
                            {today !== null ? (
                                <div role="timer" className="text-body tabular-nums text-fg-secondary">
                                    {t(`Vandaag in totaal ${shortClock(today)}`, `Today in total ${shortClock(today)}`)}
                                </div>
                            ) : null}
                            <button
                                type="button"
                                disabled={busy}
                                onClick={openSubjects}
                                aria-label={subject ? t(`Vak: ${subject}. Klik om van vak te wisselen`, `Course: ${subject}. Click to switch course`) : t('Vak kiezen', 'Choose a course')}
                                className="mx-auto mt-2 flex h-10 max-w-full items-center gap-1.5 rounded-full bg-surface-muted pr-3 pl-4 hover:bg-surface-hover disabled:opacity-60"
                            >
                                <span className="truncate text-body font-semibold text-page-title">{subject || t('Vak kiezen', 'Choose a course')}</span>
                                <ChevronDown className="size-4 text-fg-muted" aria-hidden="true" />
                            </button>
                        </div>
                        <div className="mx-auto flex w-full max-w-md gap-3">
                            {resting ? (
                                <button type="button" className="vtk-button h-11! flex-1 rounded-full!" disabled={busy} onClick={onSkipBreak}>
                                    <SkipForward aria-hidden="true" />
                                    {t('Pauze overslaan', 'Skip break')}
                                </button>
                            ) : (
                                <button type="button" className="vtk-button h-11! flex-1 rounded-full!" disabled={busy} onClick={onPause}>
                                    {session.paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
                                    {session.paused ? t('Hervatten', 'Resume') : t('Pauze', 'Pause')}
                                </button>
                            )}
                            <button type="button" className="vtk-button vtk-button-primary h-11! flex-1 rounded-full!" disabled={busy} onClick={stop}>
                                <Square aria-hidden="true" />
                                {t('Stoppen', 'Stop')}
                            </button>
                        </div>
                        {fragile ? (
                            <p className="text-center text-small text-fg-secondary">
                                {t(
                                    'Pas op: als je meer dan 3 uur pauzeert stort je werf in!',
                                    'Careful: if you pause for more than 3 hours, your site collapses!',
                                )}
                            </p>
                        ) : null}
                    </>
                )}
                <LockNote overview={overview} />
                {tasks.length > 0 ? (
                    <div className="vtk-list">
                        <button type="button" aria-expanded={showTasks} onClick={() => setShowTasks((current) => !current)} className="vtk-list-row w-full text-left">
                            <span className="flex-1 text-body font-semibold text-fg">{t('Taken', 'Tasks')}</span>
                            <span className="text-small text-fg-muted">
                                {t(`${tasks.filter((task) => task.done).length} van ${tasks.length}`, `${tasks.filter((task) => task.done).length} of ${tasks.length}`)}
                            </span>
                            <ChevronDown className={cn('size-4 text-fg-muted transition-transform', showTasks && 'rotate-180')} aria-hidden="true" />
                        </button>
                        {showTasks ? (
                            <div className="px-4">
                                <TaskList tasks={tasks} onChange={(next) => onTasks(session.build!.id, next)} />
                            </div>
                        ) : null}
                    </div>
                ) : null}
                {group && group.memberCount > 1 ? (
                    <p className="m-0 text-center text-small text-fg-muted">{`${group.name}: ${liveLine(group)}`}</p>
                ) : null}
            </div>
            <Sheet open={subjectSheet} title={t('Waaraan werk je nu?', 'What are you working on now?')} onClose={closeSubjects} size="md">
                <p className="m-0 text-small text-fg-muted">
                    {t('Je gebouw bouwt gewoon verder. De tijd tot nu blijft bij het vorige vak.', 'Your building keeps growing. The time so far stays with the previous course.')}
                </p>
                {subjectSheet ? <SubjectPicker value={draft} onChange={chooseDraft} subjects={overview.subjects} timetable={timetable} onDone={closeSubjects} /> : null}
            </Sheet>
            <Confirm
                open={asking}
                title={t('Ben je zeker dat je wilt stoppen?', 'Are you sure you want to stop?')}
                body={
                    unfinished
                        ? t(
                              'Het gebouw is nog niet af, en afmaken kan daarna niet meer: de werf stort in. Je tijd telt gewoon.',
                              'The building is not finished, and you cannot finish it afterwards: the site collapses. Your time still counts.',
                          )
                        : undefined
                }
                cancel={unfinished ? t('Verder bouwen', 'Keep building') : t('Verder studeren', 'Keep studying')}
                confirm={t('Stoppen', 'Stop')}
                danger
                onClose={() => setAsking(false)}
                onConfirm={() => {
                    setAsking(false);
                    onStop();
                }}
            />
        </Card>
    );
}

/** The course is not in the line: it is the pill underneath, with which you switch. */
function clockText(session: AppStudySession, live: LiveBuild | null, elapsed: number): { big: string; line: string } {
    if (!live || !session.build) {
        return { big: shortClock(session.seconds + (session.paused ? 0 : elapsed)), line: t('Bezig', 'Busy') };
    }
    const target = session.build.targetSeconds;
    const building = session.build.building;
    // The Triflexkot counts in minutes, also on the clock (`buildingSpan`).
    const inMinutes = target !== null && isSecretStudyBuilding(building);
    const paused = session.paused ? t('Gepauzeerd. ', 'Paused. ') : '';

    if (target === null) {
        const next = nextBuilding(live.seconds);
        const left = next ? Math.ceil((next.minutes * 60 - live.seconds) / 60) : 0;
        return {
            big: shortClock(live.seconds),
            line:
                paused +
                (next
                    ? t(`Nog ${left} min tot je ${live.finished ? 'volgende' : 'eerste'} gebouw`, `${left} min to your ${live.finished ? 'next' : 'first'} building`)
                    : t(`Groter wordt het niet`, `It does not get bigger`)),
        };
    }
    if (live.finished) {
        return { big: shortClock(live.seconds, inMinutes), line: paused + t(`Het gebouw is af. Je tijd telt verder tot je stopt`, `The building is finished. Your time counts until you stop`) };
    }
    // Taking breaks yourself (intake #43): count down to the break, then up for how long you keep going.
    if (live.pomodoro?.manual && session.build.pomodoro) {
        // Intake #47: also how much the building still needs, as in vtk-app.
        // Intake #49: also how many work blocks that still is, as in vtk-app.
        const remaining = target - live.seconds;
        const blocks = Math.max(1, Math.ceil(remaining / session.build.pomodoro.focusSeconds));
        const rest = t(
            `Nog ${blocks} ${blocks === 1 ? 'blok' : 'blokken'} (${buildingSpan(building, remaining)}) voor je gebouw`,
            `${blocks} ${blocks === 1 ? 'block' : 'blocks'} (${buildingSpan(building, remaining)}) left for your building`,
        );
        if (session.paused) {
            const since = session.pausedAt ? (Date.now() - new Date(session.pausedAt).getTime()) / 1000 : 0;
            const left = session.build.pomodoro.restSeconds - since;
            return left > 0
                ? { big: shortClock(left), line: t('Pauze. Daarna hervat je zelf. ', 'Break. You resume yourself afterwards. ') + rest }
                : { big: shortClock(target - live.seconds, inMinutes), line: t('Je pauze is om. Hervat wanneer je klaar bent. ', 'Your break is over. Resume when you are ready. ') + rest };
        }
        const { secondsLeft, over } = live.pomodoro;
        return secondsLeft > 0
            ? { big: shortClock(secondsLeft), line: t('Tot je pauze. ', 'Until your break. ') + rest }
            : { big: `+${shortClock(over)}`, line: t('Tijd voor een pauze. Je tijd telt door tot je pauzeert. ', 'Time for a break. Your time counts until you pause. ') + rest };
    }
    if (live.pomodoro) {
        const { resting, secondsLeft, round, rounds } = live.pomodoro;
        return {
            big: shortClock(secondsLeft),
            line: paused + (resting ? t(`Pauze, daarna ronde ${round + 1} van ${rounds}`, `Break, then round ${round + 1} of ${rounds}`) : t(`Ronde ${round} van ${rounds}`, `Round ${round} of ${rounds}`)),
        };
    }
    return { big: shortClock(target - live.seconds, inMinutes), line: paused + t(`nog te gaan van ${buildingSpan(building, target)}`, `to go of ${buildingSpan(building, target)}`) };
}

// ── Finished ────────────────────────────────────────────────────────────────

/**
 * After stopping: what you built, the bricks line by line, and your tasks to tick off. Who stayed
 * longer than a timer or pomodoro chooses what that extra time becomes, as after a stopwatch.
 */
function Done({
    result,
    stopwatch,
    locked,
    secret,
    theme,
    subjects,
    timetable,
    onTasks,
    onClose,
}: {
    result: AppStudyStopResult;
    /** After a stopwatch you choose yourself which building your time became. */
    stopwatch: boolean;
    /** Buildings the board locked: you cannot choose those here either. */
    locked: string[];
    /** The hidden buildings you may build (`secretBuildings` of the overview). */
    secret?: string[];
    theme: string;
    /** Your courses and timetable, to still pick a course afterwards if you forgot. */
    subjects: string[];
    timetable: ReturnType<typeof useTimetable>;
    onTasks: (buildId: string, tasks: AppStudyTask[]) => void;
    onClose: () => void;
}) {
    const { showToast } = useToast();
    const [tasks, setTasks] = useState(result.tasks ?? []);
    const [chosen, setChosen] = useState<string | null>(null);
    const [extra, setExtra] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    // Forgot to pick a course: pick it here (16 December 2026, as in vtk-app). It stays, also after you chose one.
    const [askSubject] = useState(() => !result.build?.subject?.trim());
    const [subject, setSubject] = useState(result.build?.subject?.trim() ?? '');
    const [picking, setPicking] = useState(false);
    const subjectRef = useRef(subject);
    const savedSubject = useRef(subject);
    // How often you already had each building, so a choice shows what is new (a member got the same one twice).
    const [had, setHad] = useState<Map<string, number> | null>(null);
    const choosing = stopwatch || Boolean(result.build?.completed);
    const firstBuilding = result.build?.building ?? null;
    useEffect(() => {
        if (!choosing) return;
        let live = true;
        fetchStudyCollection()
            .then((collection) => {
                // The collection already counts this building, under what vtk.be chose first.
                if (live) setHad(new Map(collection.buildings.map((entry) => [entry.key, Math.max(0, entry.count - (entry.key === firstBuilding ? 1 : 0))])));
            })
            .catch(() => undefined);
        return () => {
            live = false;
        };
    }, [choosing, firstBuilding]);
    if (!result.build) return null;
    const build = chosen ? { ...result.build, building: chosen, completed: true } : result.build;
    // After a stopwatch: everything that takes no longer than you sat, the biggest first.
    const reachable = stopwatch
        ? studyBuildingsFor(secret).filter((entry) => entry.minutes * 60 <= build.seconds + 10 && !locked.includes(entry.key))
              .map((entry) => entry.key)
              .reverse()
        : [];
    // After a finished timer or pomodoro: what the time after the end can still become.
    const overtime = !stopwatch && build.completed ? build.seconds - minutesOf(build.building) * 60 : 0;
    const spare =
        overtime > 0
            ? studyBuildingsFor(secret).filter((entry) => entry.minutes * 60 <= overtime + 10 && !locked.includes(entry.key))
                  .map((entry) => entry.key)
                  .reverse()
            : [];
    const chooseExtra = (key: string) => {
        if (saving) return;
        const previous = extra;
        // Tapping the same one again gives the time back to the first building.
        const next = key === extra ? null : key;
        setExtra(next);
        setSaving(true);
        chooseOvertimeBuilding(build.id, next)
            .catch((error: unknown) => {
                setExtra(previous);
                showToast(messageFor(error), 'error');
            })
            .finally(() => setSaving(false));
    };
    const choose = (key: string) => {
        if (key === build.building || saving) return;
        const previous = chosen;
        setChosen(key);
        setSaving(true);
        chooseStopwatchBuilding(build.id, key)
            .catch((error: unknown) => {
                setChosen(previous);
                showToast(messageFor(error), 'error');
            })
            .finally(() => setSaving(false));
    };
    const pickSubject = (value: string) => {
        subjectRef.current = value;
        setSubject(value);
    };
    const doneSubject = () => {
        setPicking(false);
        const next = subjectRef.current.trim();
        if (next === savedSubject.current) return;
        const previous = savedSubject.current;
        savedSubject.current = next;
        setStudySittingSubject(build.id, next).catch((error: unknown) => {
            savedSubject.current = previous;
            pickSubject(previous);
            showToast(messageFor(error), 'error');
        });
    };
    const name = buildingName(build.building);
    const reward = result.reward;
    const landmark = result.landmark;
    const rows: [string, number][] = reward
        ? [
              [t(`${buildingSpan(build.building, build.seconds)} gebouwd met je apps op slot`, `${buildingSpan(build.building, build.seconds)} built with your apps locked`), reward.time],
              [t('Tot het einde gebleven', 'Stayed until the end'), reward.finished],
              [t('Dagdoel gehaald op je reeks', 'Daily goal reached on your streak'), reward.streak],
          ]
        : [];
    const fact = build.completed ? buildingFact(build.building) : null;
    const share = build.seconds / (minutesOf(build.building) * 60);
    const achievements = ACHIEVEMENT_TEXT();
    const avatars = AVATARS();

    return (
        <Sheet open title={build.completed ? t(`Klaar: ${name}`, `Finished: ${name}`) : t('De werf stort in', 'The site collapses')} onClose={onClose} size="lg">
            <p className="m-0 text-body text-fg-secondary">
                {build.completed
                    ? `${buildingSpan(build.building, build.seconds)}${subject ? t(` aan ${subject}`, ` on ${subject}`) : ''}`
                    : t(`${name}, ${buildingSpan(build.building, build.seconds)} van ${buildingSpan(build.building)}`, `${name}, ${buildingSpan(build.building, build.seconds)} of ${buildingSpan(build.building)}`)}
            </p>
            <div className="flex justify-center rounded-card bg-vtk-yellow/25 py-6">
                {build.completed ? (
                    <BuildingImage building={build.building} progress={1} look={lookAt(theme, darkness())} width={240} label={name} />
                ) : (
                    // Stopped too early: the site shakes, the top pieces fall off and what is left is the ruin
                    // that lands on your island.
                    <Collapse
                        width={240}
                        progress={share}
                        after={<BuildingImage building={build.building} progress={share} look={lookAt(theme, darkness())} width={240} ruin />}
                    >
                        <BuildingImage
                            building={build.building}
                            progress={share}
                            look={lookAt(theme, darkness())}
                            width={240}
                            crane
                            label={t(`De werf van ${name} stort in`, `The site of ${name} collapses`)}
                        />
                    </Collapse>
                )}
            </div>
            {build.completed ? null : (
                <p className="m-0 text-center text-small text-fg-muted">
                    {t(
                        `Je stopte voor het einde. Afmaken kan niet meer: wat er stond, ligt nu als ruïne op je eiland, en je tijd telt gewoon. Op Mijn Leuven ruim je ze voor ${STUDY_RUIN_CLEAR_PRICE} bakstenen. Werk een gebouw af voor het hele gebouw en de bakstenen voor het einde.`,
                        `You stopped before the end. It can no longer be finished: what was standing is now a ruin on your island, and your time still counts. Clear it on My Leuven for ${STUDY_RUIN_CLEAR_PRICE} bricks. Finish a building for the whole building and the bricks for finishing.`,
                    )}
                </p>
            )}
            {askSubject ? (
                <div className="grid gap-2">
                    <CardTitle className="text-center">{t('Waaraan werkte je?', 'What were you working on?')}</CardTitle>
                    {picking ? (
                        <SubjectPicker value={subject} onChange={pickSubject} subjects={subjects} timetable={timetable} onDone={doneSubject} />
                    ) : (
                        <button
                            type="button"
                            onClick={() => setPicking(true)}
                            aria-label={subject ? t(`Vak: ${subject}. Klik om te wijzigen`, `Course: ${subject}. Click to change`) : t('Vak kiezen', 'Choose a course')}
                            className="mx-auto flex h-10 max-w-full items-center gap-1.5 rounded-full bg-surface-muted pr-3 pl-4 hover:bg-surface-hover"
                        >
                            <span className="truncate text-body font-semibold text-page-title">{subject || t('Vak kiezen', 'Choose a course')}</span>
                            <ChevronDown className="size-4 text-fg-muted" aria-hidden="true" />
                        </button>
                    )}
                </div>
            ) : null}
            {reachable.length > 1 ? (
                <div className="grid gap-2">
                    <CardTitle className="text-center">{t('Kies je gebouw', 'Choose your building')}</CardTitle>
                    <p className="m-0 text-center text-small text-fg-muted">
                        {t(
                            `Met een stopwatch kies je zelf wat ${formatSpan(build.seconds)} wordt: alles wat niet langer duurt. Je bakstenen blijven gelijk.`,
                            `With a stopwatch you choose what ${formatSpan(build.seconds)} becomes: anything that takes no longer. Your bricks stay the same.`,
                        )}
                    </p>
                    <BuildingChoice options={reachable} value={build.building} had={had} saving={saving} theme={theme} onPick={choose} />
                </div>
            ) : null}
            {spare.length > 0 ? (
                <div className="grid gap-2">
                    <CardTitle className="text-center">{t(`Je zat ${formatSpan(overtime)} langer`, `You stayed ${formatSpan(overtime)} longer`)}</CardTitle>
                    <p className="m-0 text-center text-small text-fg-muted">
                        {extra
                            ? t(
                                  `Je overuren worden ${buildingName(extra)}, als tweede gebouw op je eiland. Klik nog eens om de tijd terug te geven aan ${name}.`,
                                  `Your extra time becomes ${buildingName(extra)}, a second building on your island. Click it again to give the time back to ${name}.`,
                              )
                            : t(
                                  'Maak er nog een gebouw van: alles wat niet langer duurt. Je bakstenen blijven gelijk.',
                                  'Make it another building: anything that takes no longer. Your bricks stay the same.',
                              )}
                    </p>
                    <BuildingChoice options={spare} value={extra} had={had} saving={saving} theme={theme} onPick={chooseExtra} />
                </div>
            ) : null}
            {fact ? <p className="m-0 text-center text-body font-semibold text-fg">{fact}</p> : null}
            {reward && reward.total > 0 ? (
                <div className="vtk-list">
                    {rows
                        .filter(([, amount]) => amount > 0)
                        .map(([label, amount]) => (
                            <div key={label} className="vtk-list-row">
                                <span className="flex-1 text-body text-fg-secondary">{label}</span>
                                <Coins amount={amount} prefix="+" />
                            </div>
                        ))}
                </div>
            ) : null}
            {reward?.capped ? (
                <p className="m-0 text-center text-small text-fg-muted">
                    {t(
                        'Na 8 uur op een dag en tussen 1 en 6 uur verdien je geen bakstenen. Ga slapen of eet iets. Je tijd telt wel.',
                        'After 8 hours in a day and between 1 and 6 am you earn no bricks. Get some sleep or food. Your time still counts.',
                    )}
                </p>
            ) : reward && reward.total === 0 ? (
                <p className="m-0 text-center text-small text-fg-muted">
                    {t('Bakstenen krijg je voor tijd met je andere apps op slot, in de VTK-app of in Blokken voor Mac, Windows en Linux.', 'You earn bricks for time with your other apps locked, in the VTK app or in Blokken for Mac, Windows and Linux.')}
                </p>
            ) : null}
            {landmark && landmark.added > 0 ? (
                <div className={cn('vtk-panel flex gap-3 p-3', landmark.completed ? 'flex-col items-center' : 'items-center')}>
                    <LandmarkImage landmark={landmark} look={{ theme, night: false }} width={landmark.completed ? 240 : 84} />
                    <div className={cn('grid gap-1', landmark.completed ? 'text-center' : 'flex-1')}>
                        <CardTitle>{landmark.completed ? t(`${buildingName(landmark.key)} is af`, `${buildingName(landmark.key)} is finished`) : buildingName(landmark.key)}</CardTitle>
                        {landmark.completed ? (
                            <p className="m-0 text-small text-fg-muted">{buildingFact(landmark.key)}</p>
                        ) : (
                            <>
                                <p className="m-0 text-small text-fg-muted">{`+${formatSpan(landmark.added)}, ${landmarkLine(landmark)}`}</p>
                                <ProgressBar share={landmarkProgress(landmark)} />
                            </>
                        )}
                    </div>
                </div>
            ) : null}
            {(result.achievements ?? []).map((key) => {
                const text = achievements[key];
                return text ? (
                    <div key={key} className="vtk-panel flex items-center gap-3 p-3">
                        <BuildingImage building={text.building} width={64} />
                        <div>
                            <p className="m-0 text-small text-fg-muted">{t('Prestatie gehaald, brons', 'Achievement unlocked, bronze')}</p>
                            <CardTitle>{text.name}</CardTitle>
                        </div>
                    </div>
                ) : null;
            })}
            {(result.tiers ?? []).map(({ key, tier, target }) => {
                const text = achievements[key];
                return text ? (
                    <div key={`${key}:${tier}`} className="vtk-panel flex items-center gap-3 p-3">
                        <BuildingImage building={text.building} width={64} />
                        <div>
                            <p className="m-0 text-small text-fg-muted">
                                {t(`Prestatie gehaald, ${TIER_NAMES()[tier].toLowerCase()}`, `Achievement unlocked, ${TIER_NAMES()[tier].toLowerCase()}`)}
                            </p>
                            <CardTitle>{text.named(ACHIEVEMENT_IN_TIME.has(key) ? Math.round(target / 3600) : target, tier)}</CardTitle>
                        </div>
                    </div>
                ) : null;
            })}
            {(result.earned ?? []).map((key) =>
                avatars[key] ? (
                    <div key={`avatar:${key}`} className="vtk-panel flex items-center gap-3 p-3">
                        <AvatarImage avatar={key} size={64} />
                        <div>
                            <p className="m-0 text-small text-fg-muted">{t('Nieuwe avatar verdiend', 'New avatar earned')}</p>
                            <CardTitle>{avatars[key].name}</CardTitle>
                            <p className="m-0 text-small text-fg-muted">{EARNED_HOW()[key] ?? ''}</p>
                        </div>
                    </div>
                ) : null,
            )}
            {tasks.length > 0 ? (
                <div className="vtk-panel p-3">
                    <CardTitle>{t('Wat is er af?', 'What did you finish?')}</CardTitle>
                    <TaskList
                        tasks={tasks}
                        onChange={(next) => {
                            setTasks(next);
                            onTasks(build.id, next);
                        }}
                    />
                </div>
            ) : null}
            <div className="flex justify-end gap-2">
                <button type="button" className="vtk-button" onClick={onClose}>
                    {t('Sluiten', 'Close')}
                </button>
                <Link href="/blokken/leuven" className="vtk-button vtk-button-primary" onClick={onClose}>
                    {t('Bekijk mijn Leuven', 'See my Leuven')}
                </Link>
            </div>
        </Sheet>
    );
}

/** On a building that is still locked: a little lock and what unlocking costs. */
function LockBadge({ price }: { price: number }) {
    return (
        <span className="pointer-events-none absolute top-1 right-1 flex items-center gap-1 rounded-full bg-surface px-2 py-0.5">
            <Lock className="size-3.5 text-page-title" aria-hidden="true" />
            <Coins amount={price} size={18} />
        </span>
    );
}

/** The landmark as a pill: what you build and how far, or the question to choose one. */
function LandmarkPill({ landmark, onClick }: { landmark: ReturnType<typeof currentLandmark>; onClick: () => void }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label={
                landmark
                    ? t(`Groot bouwwerk: ${buildingName(landmark.key)}, ${landmarkLine(landmark)}. Klik om te wijzigen`, `Landmark: ${buildingName(landmark.key)}, ${landmarkLine(landmark)}. Click to change`)
                    : t('Kies een groot bouwwerk', 'Choose a landmark')
            }
            className="mx-auto flex h-11 max-w-full items-center gap-2 rounded-full bg-surface-muted px-4 hover:bg-surface-hover"
        >
            {landmark ? <LandmarkImage landmark={landmark} width={30} /> : null}
            <span className="truncate text-small font-semibold text-fg">
                {landmark ? `${buildingName(landmark.key)}, ${landmarkLine(landmark)}` : t('Kies een groot bouwwerk om naartoe te studeren', 'Choose a landmark to study towards')}
            </span>
            <ChevronRight className="size-4 shrink-0 text-fg-muted" aria-hidden="true" />
        </button>
    );
}
