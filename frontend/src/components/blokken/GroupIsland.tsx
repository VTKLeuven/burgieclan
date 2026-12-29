'use client';

import Link from '@/components/ui/Link';
import { cn } from '@/lib/utils';
import { ChevronLeft, ChevronRight, Maximize2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchStudyGroupBoard, fetchStudyGroupCity, fetchStudyGroupRuins, fetchStudyWall, messageFor, useBlokResource } from './api';
import { Card, Hint, MemberAvatar, Segments } from './Art';
import { birdsOf } from './Birds';
import { useBlokken } from './BlokkenShell';
import { useFestivity } from './Feest';
import { Island, useWidth, type IslandFigure, type IslandPerson } from './Island';
import { IslandViewer } from './IslandViewer';
import type { Scope } from './Members';
import { useGo } from './nav';
import { PeriodStepper, rangeText } from './Period';
import { RuinRow } from './Rubble';
import { buildingName, minutesOf } from './lib/buildings';
import { islandSky, useDarkness } from './lib/daylight';
import { themeToday } from './lib/kerst';
import { t } from './lib/lang';
import type { Plot } from './lib/layout';
import { useIslandWall, wallOrArt } from './lib/muur';
import { cityMaxPlots, lookAt } from './lib/sprites';
import { useStrollers, type Stroller } from './lib/stroll';
import type { AppStudyBirds, AppStudyGroup, AppStudyGroupBuild, AppStudyGroupCity, AppStudyOverview } from './lib/vtkContract';

/** At most this many ruins of group members are listed under the island. */
const MAX_RUINS = 5;
const SCOPES: Scope[] = ['dag', 'week', 'maand', 'period'];

/** Which period is open: the one of the leaderboard, or the one you chose on the island itself. */
export type IslandView = { scope: Scope; back: number };
export type GroupIsland = ReturnType<typeof useGroupIsland>;

/**
 * What a group built in a period: for the tile on the group's page (`GroupTiles.tsx`) and for its island
 * itself, below. Ported from `GroepEiland.tsx` in vtk-app.
 */
export function useGroupIsland({ id, group, overview, view, pick = null }: { id: string; group: AppStudyGroup | null; overview: AppStudyOverview; view: IslandView; pick?: number | null }) {
    const cityResource = useBlokResource(
        `eiland:${id}:${view.scope}:${view.back}`,
        () => fetchStudyGroupCity(id, view.scope === 'period' ? 'periode' : view.scope, view.back),
        group !== null,
    );
    // The previous island stays until the next one is there, so it does not flash empty.
    const [kept, setKept] = useState<{ id: string; city: AppStudyGroupCity } | null>(null);
    if (cityResource.data && kept?.city !== cityResource.data) setKept({ id, city: cityResource.data });
    const keptCity = cityResource.data ?? (kept?.id === id ? kept.city : null);
    // A vtk.be without this route (from before 14 December 2026): then the sites of now, as before.
    const city = keptCity ?? (cityResource.error && group && view.back === 0 ? liveCity(group) : null);
    const cityStale = !cityResource.data && keptCity !== null;
    // The wall of the group, and whose rubble you can help clear (29 December 2026). All your friends together
    // have no wall: that group is a different one for everybody.
    const hasWall = group !== null && group.kind !== 'allFriends';
    const wallResource = useBlokResource(`muur:${id}`, () => fetchStudyWall(id), hasWall);
    const ruinsResource = useBlokResource(`puin:${id}`, () => fetchStudyGroupRuins(id), group !== null);
    const groupWall = hasWall ? wallResource.data : null;
    // As long as nobody drew on it, a drawing instead of a bare wall.
    const wall = useMemo(() => (groupWall ? wallOrArt(groupWall, id) : null), [groupWall, id]);
    const { reload: reloadWall } = wallResource;
    const { reload: reloadRuins } = ruinsResource;
    const dusk = useDarkness();
    const islandLook = lookAt(themeToday(overview.theme), dusk);
    const wallImage = useIslandWall(wall, islandLook);
    // The running period refreshes with the overview: a site grows, or is finished.
    const { reload: reloadCity } = cityResource;
    const lastNow = useRef(overview.now);
    useEffect(() => {
        if (lastNow.current === overview.now) return;
        lastNow.current = overview.now;
        if (view.back === 0) void reloadCity();
        if (hasWall) void reloadWall();
        void reloadRuins();
    }, [overview.now, view.back, reloadCity, hasWall, reloadWall, reloadRuins]);
    // An earlier day has its own birds (22 December 2026); an earlier week or month has none. The same
    // key as the leaderboard, so it is one answer.
    const pastDay = view.scope === 'dag' && view.back > 0;
    const dayBoard = useBlokResource(`stand:${id}:dag:${view.back}`, () => fetchStudyGroupBoard(id, 'dag', view.back), pastDay && group !== null);
    const birds = (view.back === 0 ? group?.birds : dayBoard.data?.birds) ?? null;

    // The city grows up to its largest plan (400 buildings); above that another island is added (21 December 2026).
    const islands = splitIslands(city?.builds ?? []);
    const index = Math.min(pick ?? islands.length - 1, islands.length - 1);
    const builds = islands[index];
    // The newest island has the birds of that day, and only now also the wall, the walkers and the party.
    const newest = index === islands.length - 1;
    const live = view.back === 0 && newest;
    const span =
        view.scope === 'period'
            ? overview.period?.kind === 'blok'
                ? t('Deze blok', 'These exams')
                : t('Dit semester', 'This semester')
            : city?.from
              ? rangeText({ period: view.scope, from: city.from, to: city.to })
              : city
                ? t('Vandaag', 'Today')
                : '...';
    return {
        city,
        stale: cityStale,
        error: cityResource.error,
        plots: builds.map(groupPlot),
        index,
        count: islands.length,
        look: islandLook,
        dusk,
        size: view.scope === 'dag' ? 4 : 6,
        figures: group && birds && newest && !cityStale ? islandBirds(group, birds, builds) : [],
        wall,
        wallImage: live ? wallImage : null,
        live,
        ...cityText(span, city?.builds ?? [], city?.total ?? 0, islands.length),
        ruins: ruinsResource.data?.ruins ?? [],
        birds,
    };
}

export function Missing({ loading }: { loading: boolean }) {
    return (
        <Card>
            <div className="grid justify-items-center gap-3 py-4 text-center">
                <p className="m-0 text-body text-fg-muted">{loading ? t('Groep ophalen...', 'Loading group...') : t('Deze groep bestaat niet (meer).', 'This group does not exist (anymore).')}</p>
                {loading ? null : (
                    <Link href="/blokken" className="vtk-button">
                        {t('Terug naar Blokken', 'Back to Blokken')}
                    </Link>
                )}
            </div>
        </Card>
    );
}

export const islandLabel = (group: AppStudyGroup, island: GroupIsland) =>
    t(`Het eiland van ${group.name}. ${island.line}: ${island.title}`, `The island of ${group.name}. ${island.line}: ${island.title}`);

/** "5 gebouwen" as the title, with the period and what is still being built below it. */
function cityText(span: string, builds: AppStudyGroupBuild[], total: number, islands: number): { title: string; line: string } {
    if (total === 0) return { title: t('Nog niets gebouwd', 'Nothing built yet'), line: span };
    const live = builds.filter((build) => build.live).length;
    const done = total - live;
    const sites = t(`${live} in aanbouw`, `${live} under construction`);
    const line = [
        span,
        ...(done > 0 && live > 0 ? [sites] : []),
        ...(islands > 1 ? [t(`${islands} eilanden`, `${islands} islands`)] : []),
        ...(total > builds.length ? [t(`de nieuwste ${builds.length} staan erop`, `the newest ${builds.length} are shown`)] : []),
    ].join(', ');
    return { title: done === 0 ? sites : done === 1 ? t('1 gebouw', '1 building') : t(`${done} gebouwen`, `${done} buildings`), line };
}

/**
 * The island of a group (29 December 2026), behind its tile on the group's page: what you built per day, week,
 * month or exam period, and whose rubble you can help clear. It opens on the period of the leaderboard.
 */
export function GroupIslandPage({ id, period, back }: { id: string; period?: string; back?: string }) {
    const { overview, reload } = useBlokken();
    const [checked, setChecked] = useState(false);
    const group = overview.groups.find((item) => item.id === id) ?? null;
    useEffect(() => {
        void reload().then(() => setChecked(true));
    }, [reload]);
    if (!group) return <Missing loading={!checked} />;
    const start: IslandView = { scope: SCOPES.find((scope) => scope === period) ?? 'dag', back: Math.max(0, Number.parseInt(back ?? '0', 10) || 0) };
    return <GroupIslandView group={group} overview={overview} start={start} />;
}

function GroupIslandView({ group, overview, start }: { group: AppStudyGroup; overview: AppStudyOverview; start: IslandView }) {
    const go = useGo();
    const festivity = useFestivity();
    const [frame, width] = useWidth<HTMLDivElement>(320);
    const [view, setView] = useState(start);
    const [pick, setPick] = useState<number | null>(null);
    const [zoomed, setZoomed] = useState(false);
    const [picked, setPicked] = useState<string | null>(null);
    const island = useGroupIsland({ id: group.id, group, overview, view, pick });
    const { city, index, count, ruins, live, wallImage } = island;
    const groupHref = `/blokken/groep/${encodeURIComponent(group.id)}`;

    // You walk over the island of the now, and a few group members with a figure at a time (26 December 2026).
    const myLook = overview.look ?? null;
    const members = group.members;
    const others = useMemo(() => strollersOf(members), [members]);
    const out = useStrollers(others, OUT);
    const people = useMemo<(IslandPerson | null)[]>(() => (live ? [myLook ? { key: 'jij', look: myLook } : null, ...out] : []), [live, myLook, out]);

    const show = (next: IslandView) => {
        setView(next);
        setPick(null);
        setPicked(null);
    };
    const scopes: { value: Scope; label: string }[] = [
        { value: 'dag', label: t('Dag', 'Day') },
        { value: 'week', label: t('Week', 'Week') },
        { value: 'maand', label: t('Maand', 'Month') },
        ...(overview.period ? [{ value: 'period' as const, label: overview.period.kind === 'blok' ? t('Blok', 'Exams') : t('Semester', 'Semester') }] : []),
    ];
    const renderIsland = (islandWidth: number, onPlot?: (key: string) => void) => (
        <Island
            plots={island.plots}
            look={island.look}
            size={island.size}
            width={islandWidth}
            alive
            festivity={live ? festivity : null}
            figures={island.figures}
            people={people}
            mural={wallImage ? { image: wallImage, onClick: () => go(`${groupHref}/muur`) } : null}
            onPlot={onPlot}
            label={islandLabel(group, island)}
        />
    );
    const pickedBuild = picked ? (city?.builds.find((build) => build.id === picked) ?? null) : null;
    const pickedMember = pickedBuild ? (members.find((member) => member.userId === pickedBuild.userId) ?? null) : null;
    const arrow = 'flex size-10 items-center justify-center rounded-full bg-surface shadow-sm hover:bg-surface-hover disabled:opacity-35';

    return (
        <div className="mx-auto grid w-full max-w-3xl gap-4">
            <h1 className="vtk-page-title m-0">{t('Jullie eiland', 'Your island')}</h1>
            <Segments value={view.scope} options={scopes} onChange={(scope) => show({ scope, back: 0 })} label={t('Periode', 'Period')} />
            {!city ? (
                <Hint>{island.error ? messageFor(island.error) : t('Het eiland ophalen', 'Loading the island')}</Hint>
            ) : (
                <>
                    <PeriodStepper
                        title={island.stale ? '...' : island.title}
                        line={island.stale ? '...' : island.line}
                        hasOlder={view.scope !== 'period' && city.hasOlder}
                        back={view.back}
                        onBack={(next) => show({ scope: view.scope, back: next })}
                    />
                    <div className={cn('relative flex justify-center rounded-panel p-3', island.stale && 'opacity-55')} style={{ background: islandSky(island.dusk) }}>
                        <div ref={frame} className="w-full max-w-[640px]">
                            {renderIsland(width)}
                        </div>
                        {/* Over the whole window, to zoom in and click who built what. */}
                        <button
                            type="button"
                            aria-label={t('Het eiland over het hele scherm', 'The island full screen')}
                            title={t('Over het hele scherm', 'Full screen')}
                            onClick={() => setZoomed(true)}
                            className="absolute top-2 right-2 z-[100002] flex size-8 items-center justify-center rounded-full bg-surface hover:bg-surface-hover"
                        >
                            <Maximize2 className="size-4 text-page-title" aria-hidden="true" />
                        </button>
                    </div>
                    {count > 1 ? (
                        <div className="flex items-center justify-center gap-4">
                            <button type="button" aria-label={t('Vorig eiland', 'Previous island')} disabled={index === 0} onClick={() => setPick(index - 1)} className={arrow}>
                                <ChevronLeft className="size-5 text-page-title" aria-hidden="true" />
                            </button>
                            <span className="text-body font-semibold tabular-nums text-page-title">{t(`Eiland ${index + 1} van ${count}`, `Island ${index + 1} of ${count}`)}</span>
                            <button type="button" aria-label={t('Volgend eiland', 'Next island')} disabled={index === count - 1} onClick={() => setPick(index + 1)} className={arrow}>
                                <ChevronRight className="size-5 text-page-title" aria-hidden="true" />
                            </button>
                        </div>
                    ) : null}
                </>
            )}
            {ruins.length > 0 ? (
                <div className="vtk-list">
                    {ruins.slice(0, MAX_RUINS).map((entry) => (
                        <RuinRow key={entry.id} entry={entry} href={`${groupHref}/lid/${encodeURIComponent(entry.userId)}/bezoek`} />
                    ))}
                </div>
            ) : null}
            {zoomed ? (
                <IslandViewer
                    title={group.name}
                    dusk={island.dusk}
                    island={(islandWidth) => renderIsland(islandWidth, setPicked)}
                    footer={
                        pickedBuild && pickedMember ? (
                            <div className="vtk-panel mx-auto flex w-full max-w-md items-center gap-3 p-3 shadow-dialog">
                                <MemberAvatar member={pickedMember} size={44} ring={false} />
                                <button
                                    type="button"
                                    className="grid min-w-0 flex-1 text-left"
                                    onClick={() => go(pickedMember.isYou ? '/blokken/statistieken' : `${groupHref}/lid/${encodeURIComponent(pickedMember.userId)}`)}
                                >
                                    <span className="truncate text-body font-semibold text-fg">{pickedMember.isYou ? t('Jij', 'You') : pickedMember.name}</span>
                                    <span className="text-small text-fg-muted">{`${buildingName(pickedBuild.building)}, ${buildState(pickedBuild)}`}</span>
                                </button>
                                <button type="button" aria-label={t('Sluiten', 'Close')} onClick={() => setPicked(null)} className="flex size-8 items-center justify-center rounded-full text-fg-muted hover:bg-surface-hover">
                                    <X className="size-5" />
                                </button>
                            </div>
                        ) : null
                    }
                    onClose={() => {
                        setZoomed(false);
                        setPicked(null);
                    }}
                />
            ) : null}
        </div>
    );
}

/** Only who is building now, as a site halfway: what the island showed before vtk.be knew the period. */
function liveCity(group: AppStudyGroup): AppStudyGroupCity {
    const builds = group.members.flatMap((member) =>
        member.building
            ? [{ id: `nu-${member.userId}`, userId: member.userId, building: member.building, seconds: minutesOf(member.building) * 36, completed: false, live: true }]
            : [],
    );
    return { period: 'dag', back: 0, from: '', to: '', hasOlder: false, total: builds.length, builds };
}

/** A building of the group on its plot: finished, a site being built now, or a ruin. */
function groupPlot(build: AppStudyGroupBuild): Plot {
    if (build.completed) return { key: build.id, building: build.building, progress: 1 };
    const progress = Math.min(0.99, build.seconds / (minutesOf(build.building) * 60));
    return { key: build.id, building: build.building, progress, ruin: !build.live };
}

export function buildState(build: AppStudyGroupBuild): string {
    if (build.completed) return t('af', 'finished');
    return build.live ? t('in aanbouw', 'under construction') : t('ingestort', 'collapsed');
}

/** The buildings per island, oldest first: one island up to the largest city, above that one per that many. */
function splitIslands(builds: AppStudyGroupBuild[]): AppStudyGroupBuild[][] {
    const max = cityMaxPlots();
    if (builds.length <= max) return [builds];
    const islands: AppStudyGroupBuild[][] = [];
    for (let start = 0; start < builds.length; start += max) islands.push(builds.slice(start, start + max));
    return islands;
}

/** This many group members walk over the island at a time, next to you (`lib/stroll.ts` changes them). */
const OUT = 4;

/** Everyone else in the group with a figure, also who is not studying (26 December 2026; until then only who was). */
function strollersOf(members: AppStudyGroup['members'] | undefined): Stroller[] {
    return (members ?? []).flatMap((member) => (!member.isYou && member.look ? [{ key: member.userId, look: member.look }] : []));
}

/** The birds on the roof of whoever carries them, on their newest building of the period; whoever has more gets them side by side. */
function islandBirds(group: AppStudyGroup, birds: AppStudyBirds, builds: AppStudyGroupBuild[]): IslandFigure[] {
    // Oldest first, so the last one per member is the newest.
    const newest = new Map(builds.map((build) => [build.userId, build.id]));
    return group.members.flatMap((member) => {
        const plot = newest.get(member.userId);
        if (!plot) return [];
        return birdsOf(birds, member.userId).map((bird, slot) => ({ key: `${bird}-${member.userId}`, plot, figure: bird, spot: 'roof' as const, slot }));
    });
}
