'use client';

import { useToast } from '@/components/ui/Toast';
import Link from '@/components/ui/Link';
import { cn } from '@/lib/utils';
import { ArrowLeftRight, Maximize2, Trash2, X, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { BlokError, clearStudyRuin, demolishStudyBuild, fetchStudyCity, fetchStudyCollection, fetchStudyKeepsakes, findStudyVisitor, KEEPSAKES_KEY, messageFor, removeStudyNote, swapStudyBuilds, useBlokResource } from './api';
import { BuildingImage, Card, Coins, Confirm, Hint, LandmarkImage, ProgressBar, SectionHeading, Segments, Sheet, VisitorImage } from './Art';
import { MyBirdsCard, myBirds } from './Birds';
import { useBlokken } from './BlokkenShell';
import { useFestivity } from './Feest';
import { shopErrorText } from './groups';
import { Island, useWidth, type IslandFigure, type IslandPerson } from './Island';
import { IslandViewer } from './IslandViewer';
import { useGo } from './nav';
import { NoteRow, noteFigures, sharedGroupId } from './Visit';
import { PeriodStepper, periods, rangeText } from './Period';
import { OwnRuin } from './Rubble';
import { markVisitsSeen, useNewVisits } from './seenVisits';
import { buildingName, buildingSpan, landmarkLine, landmarkProgress } from './lib/buildings';
import { islandSky, useDarkness } from './lib/daylight';
import { themeToday } from './lib/kerst';
import { formatSpan, intlLocale, t } from './lib/lang';
import { buildProgress, plotsOf } from './lib/layout';
import { lookAt, type Look } from './lib/sprites';
import { useStrollers, type Stroller } from './lib/stroll';
import { VISITORS } from './lib/visitors';
import {
    STUDY_VISITORS,
    type AppStudyBuild,
    type AppStudyCity,
    type AppStudyCityPeriod,
    type AppStudyLandmark,
    type AppStudyNote,
    type AppStudyOverview,
    type AppStudyVisitorFind,
    type AppStudyVisitorKey,
} from './lib/vtkContract';

/** More plots get too small to see anything; then the newest are shown. */
const MAX_PLOTS = 120;
const FEW_BUILDS = 4;
/** At most this many friends walk over your island at a time. */
const FRIENDS_OUT = 3;
const NOBODY: Stroller[] = [];
const MAX_BUILDS = 20;
/** A small word on the island itself: there is rubble, or someone came by. */
const pill = 'absolute bottom-2 z-[100002] rounded-full bg-surface px-3 py-1 text-small font-semibold text-page-title hover:bg-surface-hover';
/** Larger and yellow as long as there is a visit you have not seen. */
const pillFresh = 'bg-vtk-yellow! px-4 py-2 text-body font-bold text-neutral-950! shadow-md hover:brightness-95';

/** What the page around it gets to put below the island. */
type Below = { city: AppStudyCity; period: AppStudyCityPeriod; back: number; look: Look; removeNote: (note: AppStudyNote) => void };

/**
 * Your island in a period, for My Leuven (`asTile`: a click opens the page of your island) and for that page
 * itself. After sunset the island is dark. What group members left and the birds you are stand on it, and over
 * the whole window a click on a building says when you built it. Ported from `MijnEiland.tsx` in vtk-app.
 */
export function MyIsland({
    start = { period: 'week', back: 0 },
    asTile = false,
    children,
}: {
    start?: { period: AppStudyCityPeriod; back: number };
    asTile?: boolean;
    children?: (below: Below) => ReactNode;
}) {
    const { overview, reload: reloadOverview } = useBlokken();
    const { showToast } = useToast();
    const [period, setPeriod] = useState<AppStudyCityPeriod>(start.period);
    const [back, setBack] = useState(start.back);
    const [find, setFind] = useState<AppStudyVisitorFind | null>(null);
    const [zoomed, setZoomed] = useState(false);
    const [picked, setPicked] = useState<string | null>(null);
    const [removing, setRemoving] = useState<AppStudyNote | null>(null);
    const festivity = useFestivity();
    const collection = useBlokResource('verzameling', fetchStudyCollection);
    const kept = useBlokResource(KEEPSAKES_KEY, fetchStudyKeepsakes);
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
    // The ruin you are about to clear yourself, and for how much; it costs bricks, so it asks first.
    const [clearing, setClearing] = useState<{ build: AppStudyBuild; price: number } | null>(null);
    const [demolishing, setDemolishing] = useState<AppStudyBuild | null>(null);
    const [busy, setBusy] = useState(false);
    const pickedLandmark = city?.landmarks?.find((landmark) => landmark.key === picked) ?? null;

    const notes = city?.notes?.length ?? 0;
    const fresh = useNewVisits(city?.notes);
    // The visits in a dialog, with which ones were new when you opened it: from then on you saw them.
    const [visits, setVisits] = useState<ReadonlySet<string> | null>(null);
    const openVisits = () => {
        setVisits(new Set(fresh.map((note) => note.id)));
        markVisitsSeen(city?.notes ?? []);
    };
    // The page of your island lists them below it, so there you saw them too.
    const listed = asTile ? undefined : city?.notes;
    useEffect(() => {
        if (listed) markVisitsSeen(listed);
    }, [listed]);
    const href = `/blokken/leuven/eiland?periode=${period}&terug=${back}`;

    return (
        <>
                <Segments
                    label={t('Periode', 'Period')}
                    value={period}
                    options={periods()}
                    onChange={(next) => {
                        setPeriod(next);
                        setBack(0);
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
                            <div ref={frame} className="w-full max-w-[760px]">
                                {renderIsland(width)}
                            </div>
                            {/* On My Leuven the island itself opens its page; its own page opens it over the whole window. */}
                            {asTile ? (
                                <Link
                                    href={href}
                                    aria-label={t('Wat er op je eiland staat', 'What is on your island')}
                                    className="absolute inset-0 z-[100001] rounded-panel"
                                />
                            ) : null}
                            {ruins > 0 ? (
                                <button type="button" onClick={() => setZoomed(true)} className={cn(pill, 'left-2')}>
                                    {ruins === 1 ? t('Puin', 'Rubble') : t(`${ruins} ruïnes`, `${ruins} ruins`)}
                                </button>
                            ) : null}
                            {asTile && notes > 0 ? (
                                <button type="button" onClick={openVisits} className={cn(pill, 'right-2', fresh.length > 0 && pillFresh)}>
                                    {fresh.length > 0
                                        ? fresh.length === 1
                                            ? t('1 nieuw bezoekje', '1 new visit')
                                            : t(`${fresh.length} nieuwe bezoekjes`, `${fresh.length} new visits`)
                                        : notes === 1
                                          ? t('1 bezoekje', '1 visit')
                                          : t(`${notes} bezoekjes`, `${notes} visits`)}
                                </button>
                            ) : null}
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
                        ) : !asTile && (city.visitors?.length ?? 0) > 0 && back === 0 ? (
                            <Hint>{t('Er wandelt vandaag iemand bijzonders rond. Klik erop.', 'Someone special is walking around today. Click them.')}</Hint>
                        ) : null}
                    </>
                )}
                {city && children ? children({ city, period, back, look, removeNote: setRemoving }) : null}

            {find ? <VisitorSheet find={find} onClose={() => setFind(null)} /> : null}
            <Sheet open={visits !== null && notes > 0} title={t('Op bezoek geweest', 'Visitors')} onClose={() => setVisits(null)}>
                {city ? <VisitList city={city} fresh={visits} onRemove={setRemoving} /> : null}
            </Sheet>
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
                        () => {
                            void resource.reload();
                            void kept.reload();
                        },
                        (error: unknown) => showToast(messageFor(error), 'error'),
                    );
                }}
            />
            <Confirm
                open={clearing !== null}
                title={clearing ? t(`${buildingName(clearing.build.building)} ruimen?`, `Clear ${buildingName(clearing.build.building)}?`) : ''}
                body={t(
                    `De ruïne verdwijnt van je eiland voor ${clearing?.price ?? 0} bakstenen. Je tijd blijft meetellen.`,
                    `The ruin disappears from your island for ${clearing?.price ?? 0} bricks. Your time still counts.`,
                )}
                confirm={t('Ruimen', 'Clear')}
                cancel={t('Laten staan', 'Keep it')}
                busy={busy}
                onClose={() => setClearing(null)}
                onConfirm={() => {
                    if (!clearing) return;
                    setBusy(true);
                    clearStudyRuin(clearing.build.id, clearing.price)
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
                                // Someone may have taken the last cart meanwhile.
                                void resource.reload();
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
                                onClear={(price) => pickedBuild && setClearing({ build: pickedBuild, price })}
                                onMove={
                                    city.builds.length > 1
                                        ? () => {
                                              setMoving(picked);
                                              setPicked(null);
                                          }
                                        : undefined
                                }
                                onDemolish={() => setDemolishing(pickedBuild)}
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
        </>
    );
}

/**
 * Your island (29 December 2026), behind the island on My Leuven: which bird you are, who came by, and what you
 * built. It opens on the period that was open there.
 */
/** Who came by and what they left, the newest first: in a dialog on My Leuven, and on the page of your island. */
function VisitList({ city, fresh = null, onRemove }: { city: AppStudyCity; fresh?: ReadonlySet<string> | null; onRemove: (note: AppStudyNote) => void }) {
    const { overview } = useBlokken();
    const go = useGo();
    return (
        <ul className="vtk-list">
            {[...(city.notes ?? [])].reverse().map((note) => {
                const groupId = sharedGroupId(overview, note.from.userId);
                const built = city.builds.find((build) => build.id === note.buildId);
                return (
                    <NoteRow
                        key={note.id}
                        note={note}
                        building={built ? buildingName(built.building) : null}
                        fresh={fresh?.has(note.id)}
                        onVisit={groupId ? () => go(`/blokken/groep/${encodeURIComponent(groupId)}/lid/${encodeURIComponent(note.from.userId)}/bezoek`) : undefined}
                        onRemove={note.removable ? () => onRemove(note) : undefined}
                    />
                );
            })}
        </ul>
    );
}

export function MyIslandPage({ period, back }: { period?: string; back?: string }) {
    const { overview } = useBlokken();
    const start = {
        period: periods().find((entry) => entry.value === period)?.value ?? ('week' as const),
        back: Math.max(0, Number.parseInt(back ?? '0', 10) || 0),
    };
    return (
        <div className="mx-auto grid w-full max-w-4xl gap-4">
            <h1 className="vtk-page-title m-0">{t('Je eiland', 'Your island')}</h1>
            <MyIsland start={start}>
                {(shown) => (
                    <>
                        {shown.back === 0 ? <MyBirdsCard overview={overview} /> : null}
                        {shown.city.notes && shown.city.notes.length > 0 ? (
                            <>
                                <SectionHeading>{t('Op bezoek geweest', 'Visitors')}</SectionHeading>
                                <VisitList city={shown.city} onRemove={shown.removeNote} />
                            </>
                        ) : null}
                        {shown.city.builds.length > 0 ? (
                            <>
                                <SectionHeading>{t('Wat je bouwde', 'What you built')}</SectionHeading>
                                <Builds key={`${shown.period}:${shown.back}`} city={shown.city} theme={shown.look.theme} />
                            </>
                        ) : null}
                    </>
                )}
            </MyIsland>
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
    onClose,
    onClear,
    onMove,
    onDemolish,
}: {
    build: AppStudyBuild | null;
    landmark: AppStudyLandmark | null;
    theme: string;
    onClose: () => void;
    /** A ruin: clear it yourself for this many bricks. */
    onClear: (price: number) => void;
    /** Swap places; missing when there is nothing to swap with. */
    onMove?: () => void;
    onDemolish: () => void;
}) {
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
                        {build.ruin ? <OwnRuin ruin={build.ruin} onClear={onClear} /> : null}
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
                    {onMove ? <PlotAction icon={ArrowLeftRight} label={t('Verplaatsen', 'Move')} onClick={onMove} /> : null}
                    {build.completed ? (
                        <PlotAction icon={Trash2} label={t('Afbreken', 'Demolish')} onClick={onDemolish} />
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}

/** A small button under a building you clicked: an icon with one word. */
function PlotAction({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className="flex items-center gap-1.5 rounded-full bg-surface-muted px-3 py-1.5 text-caption font-semibold text-page-title hover:bg-surface-hover"
        >
            <Icon className="size-3.5" aria-hidden="true" />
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

const WHEN = () =>
    new Intl.DateTimeFormat(intlLocale(), { timeZone: 'Europe/Brussels', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Your last buildings of this period, newest first: four, and on request the last twenty. */
function Builds({ city, theme }: { city: AppStudyCity; theme: string }) {
    const [all, setAll] = useState(false);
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
                <button type="button" onClick={() => setAll((current) => !current)} className="vtk-list-row w-full justify-center text-body font-semibold text-page-title">
                    {all ? t('Toon minder', 'Show less') : t(`Toon de laatste ${total}`, `Show the last ${total}`)}
                </button>
            ) : null}
        </div>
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
