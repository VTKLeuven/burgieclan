'use client';

import { useToast } from '@/components/ui/Toast';
import Link from '@/components/ui/Link';
import { cn } from '@/lib/utils';
import { ArrowLeftRight, ChevronRight, Maximize2, RefreshCw, Trash2, X, type LucideIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { BlokError, buyStudyFreeDay, clearStudyRuin, demolishStudyBuild, fetchStudyCity, fetchStudyCollection, findStudyVisitor, messageFor, removeStudyNote, replaceStudyBuild, setStudyGoal, swapStudyBuilds, useBlokResource } from './api';
import { BuildingImage, Card, CardTitle, Choices, Coins, Confirm, Fact, Hint, LandmarkImage, ProgressBar, SectionHeading, Segments, Sheet, VisitorImage } from './Art';
import { MyBirdsCard, myBirds } from './Birds';
import { useBlokken } from './BlokkenShell';
import { useFestivity } from './Feest';
import { shopErrorText } from './groups';
import { Island, useWidth, type IslandFigure, type IslandPerson } from './Island';
import { IslandViewer } from './IslandViewer';
import { useGo } from './nav';
import { NoteRow, noteFigures, sharedGroupId } from './Visit';
import { BuildingChoice } from './BuildingChoice';
import { LandmarkCard } from './Landmark';
import { PeriodStepper, periods, rangeText } from './Period';
import { ShowcaseTiles } from './Tiles';
import { buildingName, buildingSpan, landmarkLine, landmarkProgress } from './lib/buildings';
import { islandSky, useDarkness } from './lib/daylight';
import { themeToday } from './lib/kerst';
import { addDays, formatSpan, intlLocale, shortDay, t, todayInLeuven } from './lib/lang';
import { buildProgress, plotsOf } from './lib/layout';
import { lookAt } from './lib/sprites';
import { useStrollers, type Stroller } from './lib/stroll';
import { VISITORS } from './lib/visitors';
import {
    STUDY_FREE_DAY_PRICE,
    STUDY_RUIN_CLEAR_PRICE,
    STUDY_VISITORS,
    studyBuildingsFor,
    type AppStudyBuild,
    type AppStudyCity,
    type AppStudyCityPeriod,
    type AppStudyCollection,
    type AppStudyLandmark,
    type AppStudyNote,
    type AppStudyOverview,
    type AppStudyVisitorFind,
    type AppStudyVisitorKey,
} from './lib/vtkContract';

/** More plots get too small to see anything; then the newest are shown. */
const MAX_PLOTS = 120;
/** This many courses get a colour and a line of their own; the rest are together under "Other". */
const MAX_SUBJECTS = 5;
const FEW_BUILDS = 4;
/** At most this many friends walk over your island at a time. */
const FRIENDS_OUT = 3;
const NOBODY: Stroller[] = [];
const MAX_BUILDS = 20;

/**
 * My Leuven: everything about you. Your island per day, week, month or academic year, the collection and
 * the shop, your last seven days with your streak and your goals, your time per course, and what you
 * built. After sunset the island is dark. What group members left and the birds you are stand on it, and
 * a click opens it over the whole window, where a click on a building says when you built it. Ported
 * from `leuven.tsx` in vtk-app.
 */
export default function LeuvenPage() {
    const { overview, apply, reload: reloadOverview } = useBlokken();
    const { showToast } = useToast();
    const [period, setPeriod] = useState<AppStudyCityPeriod>('week');
    const [back, setBack] = useState(0);
    const [allBuilds, setAllBuilds] = useState(false);
    const [find, setFind] = useState<AppStudyVisitorFind | null>(null);
    const [zoomed, setZoomed] = useState(false);
    const [picked, setPicked] = useState<string | null>(null);
    const [removing, setRemoving] = useState<AppStudyNote | null>(null);
    const festivity = useFestivity();
    const go = useGo();
    const collection = useBlokResource('verzameling', fetchStudyCollection);
    const resource = useBlokResource(`stad:${period}:${back}`, () => fetchStudyCity(period, back));
    const [frame, width] = useWidth<HTMLDivElement>(480);
    const dusk = useDarkness();
    const city = resource.data;
    const look = lookAt(themeToday(overview.theme), dusk);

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

    // Your figure walks along over your island, once you saved one. And now and then a few of your friends
    // come by (26 December 2026), others every time (`lib/stroll.ts`).
    const myLook = overview.look ?? null;
    const friends = useMemo<Stroller[]>(() => {
        const members = overview.groups.find((group) => group.kind === 'allFriends')?.members;
        if (!members) return NOBODY;
        return members.flatMap((member) => (!member.isYou && member.look ? [{ key: member.userId, look: member.look }] : []));
    }, [overview.groups]);
    const out = useStrollers(friends, FRIENDS_OUT, { sometimes: true });
    const people = useMemo<(IslandPerson | null)[]>(() => [myLook ? { key: 'jij', look: myLook } : null, ...out], [myLook, out]);

    // The building you are moving: the next click picks the one it swaps places with.
    const [moving, setMoving] = useState<string | null>(null);
    const [swapping, setSwapping] = useState(false);
    const movingBuild = city?.builds.find((build) => build.id === moving) ?? null;
    /** A building clicked on the large island: show it, or swap another one with it. */
    const pickPlot = (key: string) => {
        if (!moving) return setPicked(key);
        if (swapping || key === moving || !city?.builds.some((build) => build.id === key)) return;
        setSwapping(true);
        swapStudyBuilds(moving, key)
            .then(() => resource.reload())
            .then(
                () => setMoving(null),
                (error: unknown) => showToast(messageFor(error), 'error'),
            )
            .finally(() => setSwapping(false));
    };

    /** The island, on My Leuven and over the whole window; there you also click a building. */
    const renderIsland = (islandWidth: number, onPlot?: (key: string) => void) =>
        city ? (
            <Island
                plots={plotsOf(city.builds.slice(-MAX_PLOTS))}
                landmarks={city.landmarks}
                look={look}
                size={period === 'dag' ? 4 : 6}
                width={islandWidth}
                alive
                festivity={festivity}
                parade={city.parade}
                visitors={(city.visitors ?? []).map((visitor) => visitor.key).filter((key) => STUDY_VISITORS.includes(key))}
                onVisitor={meet}
                figures={islandFigures(city, back === 0 ? overview : null)}
                people={people}
                onPlot={onPlot}
                label={t(`Je eiland met ${city.builds.length} gebouwen`, `Your island with ${city.builds.length} buildings`)}
            />
        ) : null;
    const pickedBuild = city?.builds.find((build) => build.id === picked) ?? null;
    const ruins = city ? city.builds.slice(-MAX_PLOTS).filter((build) => !build.completed).length : 0;
    // The ruin you are about to clear; clearing costs bricks, so it asks first. Keeping it costs nothing.
    const [clearing, setClearing] = useState<AppStudyBuild | null>(null);
    const [demolishing, setDemolishing] = useState<AppStudyBuild | null>(null);
    const [busy, setBusy] = useState(false);
    const pickedLandmark = city?.landmarks?.find((landmark) => landmark.key === picked) ?? null;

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
                        className="relative flex justify-center rounded-panel p-3"
                        style={{ background: islandSky(dusk) }}
                    >
                        <div ref={frame} className="w-full max-w-[560px]">
                            {renderIsland(width)}
                        </div>
                        {/* Over the whole window, to zoom in and click the buildings. */}
                        <button
                            type="button"
                            aria-label={t('Je eiland over het hele scherm', 'Your island full screen')}
                            title={t('Over het hele scherm', 'Full screen')}
                            onClick={() => setZoomed(true)}
                            className="absolute top-2 right-2 z-[100002] flex size-8 items-center justify-center rounded-full bg-surface hover:bg-surface-hover"
                        >
                            <Maximize2 className="size-4 text-page-title" aria-hidden="true" />
                        </button>
                    </div>
                    {city.builds.length === 0 && !city.landmarks?.length ? (
                        <Hint>{t('Hier staat nog niets. Werk in Blokken een gebouw af.', 'Nothing here yet. Finish a building under Blokken.')}</Hint>
                    ) : city.builds.length > MAX_PLOTS ? (
                        <Hint>{t(`Je laatste ${MAX_PLOTS} gebouwen staan erop.`, `Your last ${MAX_PLOTS} buildings are shown.`)}</Hint>
                    ) : (city.visitors?.length ?? 0) > 0 && back === 0 ? (
                        <Hint>{t('Er wandelt vandaag iemand bijzonders rond. Klik erop.', 'Someone special is walking around today. Click them.')}</Hint>
                    ) : null}
                    {ruins > 0 ? (
                        <Hint>
                            {ruins === 1
                                ? t(
                                      'Een werf die niet af raakte, is ingestort. Klik op je eiland en dan op de ruïne om ze te ruimen.',
                                      'A site that was never finished has collapsed. Click your island, then the ruin, to clear it.',
                                  )
                                : t(
                                      `${ruins} werven die niet af raakten, zijn ingestort. Klik op je eiland en dan op een ruïne om ze te ruimen.`,
                                      `${ruins} sites that were never finished have collapsed. Click your island, then a ruin, to clear it.`,
                                  )}
                        </Hint>
                    ) : null}
                    {back === 0 ? <MyBirdsCard overview={overview} /> : null}
                    {city.notes && city.notes.length > 0 ? (
                        <>
                            <SectionHeading>{t('Op bezoek geweest', 'Visitors')}</SectionHeading>
                            <ul className="vtk-list">
                                {city.notes.map((note) => {
                                    const groupId = sharedGroupId(overview, note.from.userId);
                                    const built = city.builds.find((build) => build.id === note.buildId);
                                    return (
                                        <NoteRow
                                            key={note.id}
                                            note={note}
                                            building={built ? buildingName(built.building) : null}
                                            onVisit={
                                                groupId
                                                    ? () => go(`/blokken/groep/${encodeURIComponent(groupId)}/lid/${encodeURIComponent(note.from.userId)}/bezoek`)
                                                    : undefined
                                            }
                                            onRemove={note.removable ? () => setRemoving(note) : undefined}
                                        />
                                    );
                                })}
                            </ul>
                        </>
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
            <Confirm
                open={removing !== null}
                title={t('Weghalen', 'Remove')}
                body={removing ? t(`${removing.from.name} ziet niet dat je het weghaalde.`, `${removing.from.name} won't see that you removed it.`) : undefined}
                confirm={t('Weghalen', 'Remove')}
                cancel={t('Laten staan', 'Keep')}
                danger
                onClose={() => setRemoving(null)}
                onConfirm={() => {
                    const note = removing;
                    setRemoving(null);
                    if (!note) return;
                    removeStudyNote(note.id).then(
                        () => void resource.reload(),
                        (error: unknown) => showToast(messageFor(error), 'error'),
                    );
                }}
            />
            <Confirm
                open={clearing !== null}
                title={clearing ? t(`${buildingName(clearing.building)} ruimen?`, `Clear ${buildingName(clearing.building)}?`) : ''}
                body={t(
                    `De ruïne verdwijnt van je eiland voor ${STUDY_RUIN_CLEAR_PRICE} bakstenen. Je tijd blijft meetellen.`,
                    `The ruin disappears from your island for ${STUDY_RUIN_CLEAR_PRICE} bricks. Your time still counts.`,
                )}
                confirm={t('Ruimen', 'Clear')}
                cancel={t('Laten staan', 'Keep it')}
                busy={busy}
                onClose={() => setClearing(null)}
                onConfirm={() => {
                    const build = clearing;
                    if (!build) return;
                    setBusy(true);
                    clearStudyRuin(build.id)
                        .then(
                            () => {
                                setClearing(null);
                                setPicked(null);
                                void resource.reload();
                                void reloadOverview();
                            },
                            (error: unknown) => {
                                setClearing(null);
                                showToast(shopErrorText(error), 'error');
                            },
                        )
                        .finally(() => setBusy(false));
                }}
            />
            <Confirm
                open={demolishing !== null}
                title={demolishing ? t(`${buildingName(demolishing.building)} afbreken?`, `Demolish ${buildingName(demolishing.building)}?`) : ''}
                body={t(
                    'Het verdwijnt voorgoed van je eiland. Je tijd, je bakstenen en je verzameling blijven zoals ze zijn.',
                    'It disappears from your island for good. Your time, your bricks and your collection stay as they are.',
                )}
                confirm={t('Afbreken', 'Demolish')}
                cancel={t('Laten staan', 'Keep it')}
                danger
                busy={busy}
                onClose={() => setDemolishing(null)}
                onConfirm={() => {
                    const build = demolishing;
                    if (!build) return;
                    setBusy(true);
                    demolishStudyBuild(build.id)
                        .then(
                            () => {
                                setPicked(null);
                                void resource.reload();
                                void collection.reload();
                            },
                            (error: unknown) => showToast(messageFor(error), 'error'),
                        )
                        .finally(() => {
                            setDemolishing(null);
                            setBusy(false);
                        });
                }}
            />
            {zoomed && city ? (
                <IslandViewer
                    title={t('Mijn Leuven', 'My Leuven')}
                    dusk={dusk}
                    island={(islandWidth) => renderIsland(islandWidth, pickPlot)}
                    footer={
                        movingBuild ? (
                            <MoveCard build={movingBuild} theme={look.theme} busy={swapping} onCancel={() => setMoving(null)} />
                        ) : pickedBuild || pickedLandmark ? (
                            <PlotCard
                                key={picked}
                                build={pickedBuild}
                                landmark={pickedLandmark}
                                theme={look.theme}
                                onClose={() => setPicked(null)}
                                onClear={() => setClearing(pickedBuild)}
                                collection={collection.data}
                                locked={(overview.lockedBuildings ?? []).map((entry) => entry.key)}
                                secret={overview.secretBuildings}
                                onMove={
                                    city.builds.length > 1
                                        ? () => {
                                              setMoving(picked);
                                              setPicked(null);
                                          }
                                        : undefined
                                }
                                onDemolish={() => setDemolishing(pickedBuild)}
                                onReplaced={() => {
                                    void resource.reload();
                                    void collection.reload();
                                }}
                            />
                        ) : null
                    }
                    onClose={() => {
                        setZoomed(false);
                        setPicked(null);
                        setMoving(null);
                    }}
                />
            ) : null}
        </div>
    );
}

/**
 * What stands by your buildings: what group members left, and the birds on your newest buildings when you
 * are one in a group. Only in the current period.
 */
function islandFigures(city: AppStudyCity, overview: AppStudyOverview | null): IslandFigure[] {
    // From old to new: the plots themselves are in the order you gave them.
    const started = new Map(city.builds.map((build) => [build.id, build.startedAt]));
    const keys = plotsOf(city.builds.slice(-MAX_PLOTS))
        .map((plot) => plot.key)
        .sort((a, b) => (started.get(a) ?? '').localeCompare(started.get(b) ?? ''));
    // Every bird on a roof of its own, from your newest building backwards. More birds than roofs: the last falls away.
    const birds: IslandFigure[] = overview
        ? myBirds(overview).flatMap(({ bird }, index) => {
              const plot = keys[keys.length - 1 - index];
              return plot ? [{ key: bird, plot, figure: bird, spot: 'roof' as const }] : [];
          })
        : [];
    return [...noteFigures(city.notes ?? [], keys), ...birds];
}

/** What you clicked on your island: when you built it, for which course and how long that time took. */
function PlotCard({
    build,
    landmark,
    theme,
    collection,
    locked,
    secret,
    onClose,
    onClear,
    onMove,
    onDemolish,
    onReplaced,
}: {
    build: AppStudyBuild | null;
    landmark: AppStudyLandmark | null;
    theme: string;
    /** How often you had each building, for whoever replaces one. */
    collection: AppStudyCollection | null;
    /** Buildings that are still locked, and the hidden ones you may build. */
    locked: string[];
    secret?: string[];
    onClose: () => void;
    /** A ruin: clear it for `STUDY_RUIN_CLEAR_PRICE` bricks. */
    onClear: () => void;
    /** Swap places; missing when there is nothing to swap with. */
    onMove?: () => void;
    onDemolish: () => void;
    onReplaced: () => void;
}) {
    const { showToast } = useToast();
    const [replacing, setReplacing] = useState(false);
    const [busy, setBusy] = useState(false);
    // Everything that takes no longer than the time you spent on it, the biggest first, as after a stopwatch.
    const options =
        replacing && build
            ? studyBuildingsFor(secret)
                  .filter((entry) => entry.minutes * 60 <= build.seconds + 10 && !locked.includes(entry.key))
                  .map((entry) => entry.key)
                  .reverse()
            : [];
    const replace = (key: string) => {
        if (!build || busy || key === build.building) return;
        setBusy(true);
        replaceStudyBuild(build.id, key)
            .then(onReplaced, (error: unknown) => showToast(messageFor(error), 'error'))
            .finally(() => setBusy(false));
    };
    return (
        <div className="vtk-panel mx-auto grid w-full max-w-md gap-3 p-4 shadow-dialog">
            <div className="flex items-center gap-3">
            {build ? (
                <BuildingImage building={build.building} progress={buildProgress(build)} ruin={!build.completed} look={{ theme, night: false }} width={64} />
            ) : landmark ? (
                <LandmarkImage landmark={landmark} look={{ theme, night: false }} width={64} />
            ) : null}
            <div className="grid min-w-0 flex-1 gap-0.5">
                {build ? (
                    <>
                        <span className="text-body font-semibold text-fg">
                            {buildingName(build.building)}
                            {build.completed ? '' : t(', ingestort', ', collapsed')}
                        </span>
                        <span className="text-small text-fg-muted">{WHEN().format(new Date(build.startedAt))}</span>
                        <span className="text-body text-fg-secondary">
                            {build.subject ? t(`${buildingSpan(build.building, build.seconds)} aan ${build.subject}`, `${buildingSpan(build.building, build.seconds)} on ${build.subject}`) : buildingSpan(build.building, build.seconds)}
                        </span>
                        {build.coins > 0 ? <Coins amount={build.coins} prefix="+" size={20} /> : null}
                        {build.completed ? null : (
                            <button type="button" className="vtk-button vtk-button-primary mt-2 justify-self-start" onClick={onClear}>
                                {t(`Puin ruimen voor ${STUDY_RUIN_CLEAR_PRICE} bakstenen`, `Clear the rubble for ${STUDY_RUIN_CLEAR_PRICE} bricks`)}
                            </button>
                        )}
                    </>
                ) : landmark ? (
                    <>
                        <span className="text-body font-semibold text-fg">{buildingName(landmark.key)}</span>
                        <span className="text-small text-fg-muted">{landmark.completed ? t('Af', 'Finished') : landmarkLine(landmark)}</span>
                        {landmark.completed ? null : <ProgressBar share={landmarkProgress(landmark)} />}
                    </>
                ) : null}
            </div>
            <button type="button" aria-label={t('Sluiten', 'Close')} onClick={onClose} className="flex size-8 items-center justify-center rounded-full text-fg-muted hover:bg-surface-hover">
                <X className="size-5" />
            </button>
            </div>
            {build ? (
                <div className="flex gap-2">
                    {onMove ? <PlotAction icon={ArrowLeftRight} label={t('Verplaatsen', 'Move')} disabled={busy} onClick={onMove} /> : null}
                    {build.completed ? (
                        <>
                            <PlotAction
                                icon={RefreshCw}
                                label={t('Vervangen', 'Replace')}
                                open={replacing}
                                disabled={busy}
                                onClick={() => setReplacing((current) => !current)}
                            />
                            <PlotAction icon={Trash2} label={t('Afbreken', 'Demolish')} disabled={busy} onClick={onDemolish} />
                        </>
                    ) : null}
                </div>
            ) : null}
            {replacing && build ? (
                <>
                    <Hint>
                        {t('Alles wat niet langer duurt dan je eraan zat. Je bakstenen blijven gelijk.', 'Anything that takes no longer than you spent on it. Your bricks stay the same.')}
                    </Hint>
                    <BuildingChoice
                        options={options}
                        value={build.building}
                        had={collection ? new Map(collection.buildings.map((entry) => [entry.key, entry.count])) : null}
                        saving={busy}
                        theme={theme}
                        onPick={replace}
                    />
                </>
            ) : null}
        </div>
    );
}

/** A button under a building you clicked: an icon with one word. */
function PlotAction({ icon: Icon, label, open, disabled, onClick }: { icon: LucideIcon; label: string; open?: boolean; disabled: boolean; onClick: () => void }) {
    return (
        <button
            type="button"
            aria-expanded={open}
            disabled={disabled}
            onClick={onClick}
            className={cn(
                'flex min-w-0 flex-1 flex-col items-center gap-1 rounded-card px-2 py-2 text-small font-semibold text-page-title disabled:opacity-50',
                open ? 'bg-vtk-yellow/25' : 'bg-surface-muted hover:bg-surface-hover',
            )}
        >
            <Icon className="size-4" aria-hidden="true" />
            {label}
        </button>
    );
}

/** While you move a building: what swaps, and how to stop. */
function MoveCard({ build, theme, busy, onCancel }: { build: AppStudyBuild; theme: string; busy: boolean; onCancel: () => void }) {
    return (
        <div className="vtk-panel mx-auto flex w-full max-w-md items-center gap-3 p-4 shadow-dialog">
            <BuildingImage building={build.building} progress={buildProgress(build)} ruin={!build.completed} look={{ theme, night: false }} width={48} />
            <div className="grid min-w-0 flex-1 gap-0.5" aria-live="polite">
                <span className="text-body font-semibold text-fg">{t(`${buildingName(build.building)} verplaatsen`, `Move ${buildingName(build.building)}`)}</span>
                <span className="text-small text-fg-muted">
                    {busy ? t('Even wisselen...', 'Swapping...') : t('Klik op het gebouw waarmee het van plaats wisselt.', 'Click the building to swap places with.')}
                </span>
            </div>
            <button
                type="button"
                aria-label={t('Niet verplaatsen', 'Do not move')}
                disabled={busy}
                onClick={onCancel}
                className="flex size-8 items-center justify-center rounded-full text-fg-muted hover:bg-surface-hover"
            >
                <X className="size-5" />
            </button>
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
                    // An exam day is also free (your streak does not break), but is called that.
                    const exam = overview.examDays?.includes(day.date) ?? false;
                    const label = dayName.format(new Date(`${day.date}T12:00:00Z`));
                    return (
                        <div
                            key={day.date}
                            className="flex flex-1 flex-col gap-1"
                            role="img"
                            aria-label={`${label}, ${formatSpan(day.seconds)}${day.goalMet ? t(', doel gehaald', ', goal reached') : exam ? t(', examen', ', exam') : free ? t(', vrij', ', day off') : ''}`}
                        >
                            <div className="flex flex-1 flex-col justify-end overflow-hidden rounded-lg bg-surface-muted">
                                <div className={cn('rounded-lg', day.goalMet ? 'bg-vtk-yellow' : 'bg-primary')} style={{ height: `${Math.round((day.seconds / best) * 100)}%` }} />
                            </div>
                            <span className={cn('text-center text-caption', index === today ? 'font-bold text-page-title' : 'text-fg-muted')}>{exam ? t('examen', 'exam') : free ? t('vrij', 'off') : label}</span>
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
                .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
                .slice(0, all ? MAX_BUILDS : FEW_BUILDS)
                .map((build) => (
                    <div key={build.id} className="vtk-list-row">
                        <BuildingImage building={build.building} progress={buildProgress(build)} ruin={!build.completed} look={{ theme, night: false }} width={56} />
                        <div className="min-w-0 flex-1">
                            <div className="truncate text-body font-semibold text-fg">
                                {buildingName(build.building)}
                                {build.completed ? '' : t(', ingestort', ', collapsed')}
                            </div>
                            <div className="truncate text-small text-fg-muted">
                                {when.format(new Date(build.startedAt))}
                                {build.subject ? `, ${build.subject}` : ''}
                            </div>
                        </div>
                        <div className="grid justify-items-end gap-0.5">
                            <span className="text-small font-semibold tabular-nums text-fg-secondary">{buildingSpan(build.building, build.seconds)}</span>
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
