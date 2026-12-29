'use client';

import { Dialog as HeadlessDialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { useToast } from '@/components/ui/Toast';
import Link from '@/components/ui/Link';
import { cn } from '@/lib/utils';
import { ChevronDown, ChevronLeft, ChevronRight, Coffee, Copy, LockKeyhole, LogOut, Maximize2, Settings2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createStudyGroup, fetchStudyGroupBoard, fetchStudyGroupCity, fetchStudyGroupRuins, fetchStudyMemberStats, fetchStudyWall, joinStudyGroup, leaveStudyGroup, messageFor, rejoinFriendsGroup, rejoinPraesidiumGroup, updateStudyGroup, useBlokResource } from './api';
import { Card, CardTitle, Confirm, Fact, Hint, MemberAvatar, SectionHeading, Segments } from './Art';
import { BirdsCard, birdsOf } from './Birds';
import { useBlokken } from './BlokkenShell';
import { useFestivity } from './Feest';
import { GroupExams, MemberExams } from './Exams';
import { GroupPhotoCard } from './Figure';
import { BarCard, RowsCard } from './Charts';
import { groupErrorText, rememberGroup } from './groups';
import { Island, useWidth, type IslandFigure, type IslandPerson } from './Island';
import { IslandViewer } from './IslandViewer';
import { Columns, Halves } from './Layout';
import { askForBreak, GroupBoard, GroupPicker, isAutomaticGroup, type Scope } from './Members';
import { BreakCard } from './Pause';
import { useGo } from './nav';
import { PeriodStepper, rangeText } from './Period';
import { RuinRow } from './Rubble';
import { SittingPieces, Timeline } from './Sittings';
import { WallCard } from './Wall';
import { buildingName, minutesOf } from './lib/buildings';
import type { Plot } from './lib/layout';
import { useIslandWall } from './lib/muur';
import { useStrollers, type Stroller } from './lib/stroll';
import { islandSky, useDarkness } from './lib/daylight';
import { themeToday } from './lib/kerst';
import { cityMaxPlots, lookAt } from './lib/sprites';
import { brussels, clockText, count, formatSpan, formatTime, intlLocale, isEnglish, shortDay, t } from './lib/lang';
import type { AppStudyBirds, AppStudyGroup, AppStudyGroupBuild, AppStudyGroupCity, AppStudyMemberState, AppStudyMemberStats, AppStudyOverview } from './lib/vtkContract';

/** The study groups: one group, a new one, its settings, and one member. Ported from `studiegroep*` and `studiegenoot` in vtk-app. */

/** At most this many ruins of group members are listed under the island. */
const MAX_RUINS = 5;

const lockRequired = (overview: AppStudyOverview) => Boolean(overview.lockRequiredFrom && overview.lockRequiredFrom <= overview.now);

/** The code to pass on: the browser's share sheet where there is one, otherwise the clipboard. */
async function shareCode(group: AppStudyGroup, showToast: (message: string, type: 'success' | 'error') => void) {
    const text = t(
        `Kom blokken met ${group.name}. Open Blokken op Burgieclan of de tab Studies in de VTK-app, en gebruik code ${group.code}.`,
        `Come study with ${group.name}. Open Blokken on Burgieclan or the Studies tab in the VTK app, and use code ${group.code}.`,
    );
    try {
        if (typeof navigator.share === 'function') {
            await navigator.share({ text });
            return;
        }
        await navigator.clipboard.writeText(text);
        showToast(t('Gekopieerd', 'Copied'), 'success');
    } catch (error) {
        // Closing the share sheet is not an error.
        if (error instanceof Error && error.name === 'AbortError') return;
        showToast(t('Kopiëren lukte niet', 'Copying did not work'), 'error');
    }
}

function Missing({ loading }: { loading: boolean }) {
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

// ── The group ───────────────────────────────────────────────────────────────

/**
 * Your study group: the leaderboard with nudging next to every name, the island of what the group
 * built in the period open in the leaderboard, and the code and the goal. Another group you choose
 * with the title.
 */
export function GroupPage({ id }: { id: string }) {
    const { overview, apply, reload } = useBlokken();
    const { showToast } = useToast();
    const go = useGo();
    const [asking, setAsking] = useState(false);
    const [picking, setPicking] = useState(false);
    const [removing, setRemoving] = useState<AppStudyMemberState | null>(null);
    const [checked, setChecked] = useState(false);
    const [frame, width] = useWidth<HTMLDivElement>(320);
    const [photoFrame, photoWidth] = useWidth<HTMLDivElement>(480);
    const [zoomed, setZoomed] = useState(false);
    const [picked, setPicked] = useState<string | null>(null);
    // Which island, when there is more than one; `null` is the newest.
    const [islandPick, setIslandPick] = useState<number | null>(null);
    const festivity = useFestivity();
    const dusk = useDarkness();
    const group = overview.groups.find((item) => item.id === id) ?? null;
    // The island follows the day, week, month or exam period open in the leaderboard (December 2026).
    const [view, setView] = useState<{ scope: Scope; back: number }>({ scope: 'dag', back: 0 });
    const onPeriod = useCallback((scope: Scope, back: number) => {
        setView((prev) => (prev.scope === scope && prev.back === back ? prev : { scope, back }));
        setPicked(null);
        setIslandPick(null);
    }, []);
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
    const wall = hasWall ? wallResource.data : null;
    const { reload: reloadWall } = wallResource;
    const { reload: reloadRuins } = ruinsResource;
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
    // You walk over the island of the now, and a few group members with a figure at a time (26 December 2026).
    const myLook = overview.look ?? null;
    const members = group?.members;
    const others = useMemo(() => strollersOf(members), [members]);
    const out = useStrollers(others, OUT);
    const people = useMemo<(IslandPerson | null)[]>(
        () => (view.back === 0 ? [myLook ? { key: 'jij', look: myLook } : null, ...out] : []),
        [view.back, myLook, out],
    );

    // The overview can be older than a group made just now: only after a fetch do we know it is gone.
    useEffect(() => {
        void reload().then(() => setChecked(true));
    }, [reload]);
    useEffect(() => {
        if (group) rememberGroup(group.id);
    }, [group]);

    if (!group) return <Missing loading={!checked} />;

    const wallHref = `/blokken/groep/${encodeURIComponent(group.id)}/muur`;
    const ruins = ruinsResource.data?.ruins ?? [];
    const goal = (group.weeklyGoalMinutes ?? 0) * 60;
    const automatic = isAutomaticGroup(group);
    const now = view.back === 0;
    const span =
        view.scope === 'period'
            ? overview.period?.kind === 'blok'
                ? t('Deze blok', 'These exams')
                : t('Dit semester', 'This semester')
            : now
              ? { dag: t('Vandaag', 'Today'), week: t('Deze week', 'This week'), maand: t('Deze maand', 'This month') }[view.scope]
              : city
                ? rangeText({ period: view.scope, from: city.from, to: city.to })
                : '...';
    // The city grows up to its largest plan (400 buildings); above that another island is added (21 December 2026).
    const islands = splitIslands(city?.builds ?? []);
    const islandIndex = Math.min(islandPick ?? islands.length - 1, islands.length - 1);
    const islandBuilds = islands[islandIndex];
    // The newest island has the birds of that day, and only now also the walkers and the party.
    const last = islandIndex === islands.length - 1;
    const newest = now && last;
    const islandLine = `${span}: ${cityLine(city?.builds ?? [], city?.total ?? 0, islands.length)}`;
    const renderIsland = (islandWidth: number, onPlot?: (key: string) => void) => (
        <Island
            plots={islandBuilds.map(groupPlot)}
            look={islandLook}
            size={view.scope === 'dag' ? 4 : 6}
            width={islandWidth}
            alive
            festivity={newest ? festivity : null}
            figures={last && birds && !cityStale ? islandBirds(group, birds, islandBuilds) : []}
            people={newest ? people : []}
            mural={newest && wallImage ? { image: wallImage, onClick: () => go(wallHref) } : null}
            onPlot={onPlot}
            label={t(`Het eiland van ${group.name}. ${islandLine}`, `The island of ${group.name}. ${islandLine}`)}
        />
    );
    const pickedBuild = picked && city ? (city.builds.find((build) => build.id === picked) ?? null) : null;
    const pickedMember = pickedBuild ? (group.members.find((member) => member.userId === pickedBuild.userId) ?? null) : null;
    const openMember = (member: AppStudyMemberState) =>
        go(member.isYou ? '/blokken/statistieken' : `/blokken/groep/${encodeURIComponent(group.id)}/lid/${encodeURIComponent(member.userId)}`);

    const remove = async (member: AppStudyMemberState) => {
        try {
            await leaveStudyGroup(group.id, member.userId);
            await reload();
        } catch (error) {
            showToast(groupErrorText(error), 'error');
        }
    };

    return (
        <div className="grid gap-4">
            <div className="flex items-center gap-2">
                <button type="button" onClick={() => setPicking(true)} className="flex min-w-0 items-center gap-1.5 rounded-control px-1 text-left hover:bg-surface-hover">
                    <h1 className="vtk-page-title m-0 truncate">{group.name}</h1>
                    <ChevronDown className="size-5 shrink-0 text-fg-muted" aria-label={t('Andere groep', 'Other group')} />
                </button>
                <span className="flex-1" />
                <Link href={`/blokken/groep/${encodeURIComponent(group.id)}/instellingen`} className="vtk-icon-button" aria-label={t(`Instellingen van ${group.name}`, `Settings of ${group.name}`)}>
                    <Settings2 className="size-5" />
                </Link>
            </div>

            <BreakCard group={group} onChanged={() => void reload()} />

            <Columns
                side={
                    <>
                        <SectionHeading>{t('Wat jullie bouwden', 'What you built')}</SectionHeading>
                        <div
                            className={cn('relative flex justify-center rounded-panel p-3', cityStale && 'opacity-55')}
                            style={{ background: islandSky(dusk) }}
                        >
                            <div ref={frame} className="w-full max-w-[360px]">
                                {renderIsland(width)}
                            </div>
                            {/* Over the whole window, to zoom in and click who builds what. */}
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
                        {islands.length > 1 ? (
                            <div className="flex items-center justify-center gap-4">
                                <button
                                    type="button"
                                    aria-label={t('Vorig eiland', 'Previous island')}
                                    disabled={islandIndex === 0}
                                    onClick={() => setIslandPick(islandIndex - 1)}
                                    className="flex size-10 items-center justify-center rounded-full bg-surface shadow-sm hover:bg-surface-hover disabled:opacity-35"
                                >
                                    <ChevronLeft className="size-5 text-page-title" aria-hidden="true" />
                                </button>
                                <span className="text-body font-semibold tabular-nums text-page-title">
                                    {t(`Eiland ${islandIndex + 1} van ${islands.length}`, `Island ${islandIndex + 1} of ${islands.length}`)}
                                </span>
                                <button
                                    type="button"
                                    aria-label={t('Volgend eiland', 'Next island')}
                                    disabled={islandIndex === islands.length - 1}
                                    onClick={() => setIslandPick(islandIndex + 1)}
                                    className="flex size-10 items-center justify-center rounded-full bg-surface shadow-sm hover:bg-surface-hover disabled:opacity-35"
                                >
                                    <ChevronRight className="size-5 text-page-title" aria-hidden="true" />
                                </button>
                            </div>
                        ) : null}
                        <Hint>{islandLine}</Hint>
                        {ruins.length > 0 ? (
                            <div className="vtk-list">
                                {ruins.slice(0, MAX_RUINS).map((entry) => (
                                    <RuinRow
                                        key={entry.id}
                                        entry={entry}
                                        href={`/blokken/groep/${encodeURIComponent(group.id)}/lid/${encodeURIComponent(entry.userId)}/bezoek`}
                                    />
                                ))}
                            </div>
                        ) : null}

                        {wall ? (
                            <>
                                <SectionHeading>{t('Jullie muur', 'Your wall')}</SectionHeading>
                                <WallCard wall={wall} href={wallHref} />
                            </>
                        ) : null}

                        <SectionHeading>{t('Groepsfoto', 'Group photo')}</SectionHeading>
                        <div ref={photoFrame}>
                            <GroupPhotoCard
                                title={group.name}
                                members={group.members}
                                total={group.members.length}
                                width={Math.max(0, photoWidth - 32)}
                                onMake={group.members.some((member) => member.isYou && !member.look) ? () => go('/blokken/figuur') : undefined}
                            />
                        </div>

                        {automatic && !group.isOwner ? null : (
                            <div className="vtk-list">
                                {automatic ? null : (
                                    <button type="button" onClick={() => void shareCode(group, showToast)} className="vtk-list-row vtk-list-row-hover w-full text-left">
                                        <span className="flex-1 text-body font-semibold text-fg">{t('Code delen', 'Share code')}</span>
                                        <span className="font-mono text-body font-semibold tracking-wider text-fg-secondary">{group.code}</span>
                                        <Copy className="size-4 text-fg-muted" aria-hidden="true" />
                                    </button>
                                )}
                                {group.isOwner ? (
                                    <Link href={`/blokken/groep/${encodeURIComponent(group.id)}/instellingen`} className="vtk-list-row vtk-list-row-hover">
                                        <span className="flex-1 text-body font-semibold text-fg">{t('Groepsdoel', 'Group goal')}</span>
                                        <span className="text-body text-fg-secondary">{goal > 0 ? formatSpan(goal) : t('Geen', 'None')}</span>
                                        <ChevronRight className="size-4 text-fg-muted" aria-hidden="true" />
                                    </Link>
                                ) : null}
                            </div>
                        )}
                    </>
                }
            >
                <GroupBoard
                    key={group.id}
                    group={group}
                    period={overview.period ?? null}
                    onRemove={group.isOwner && !automatic ? setRemoving : undefined}
                    onOpen={openMember}
                    onPeriod={onPeriod}
                />
                {lockRequired(overview) ? (
                    <Hint>
                        {t(
                            'In de ranglijst telt enkel tijd met je andere apps op slot. Dat kan in de VTK-app en in Blokken voor Mac, Windows en Linux.',
                            'Only time with your other apps locked counts on the leaderboard. You can do that in the VTK app and in Blokken for Mac, Windows and Linux.',
                        )}
                    </Hint>
                ) : null}

                {/* Asking sixty people who did not sign up for a break is not possible in the praesidium group,
                    and the group with your friends is different for each of them. Elsewhere,
                    since 16 December 2026, also when you are not studying or on a pause yourself, as in vtk-app. */}
                {!automatic && group.memberCount > 1 ? (
                    <button
                        type="button"
                        className="vtk-button h-11! rounded-full!"
                        disabled={asking}
                        onClick={() => {
                            setAsking(true);
                            void askForBreak(group)
                                .then(({ ok, text }) => {
                                    showToast(text, ok ? 'success' : 'error');
                                    // The card with who is coming, on top of the group.
                                    return reload();
                                })
                                .finally(() => setAsking(false));
                        }}
                    >
                        <Coffee aria-hidden="true" />
                        {t('Vraag pauze', 'Suggest a break')}
                    </button>
                ) : null}

                {/* The odd birds under the break button (14 December 2026), so it stays near the leaderboard. */}
                <BirdsCard group={group} birds={birds} past={pastDay} />

                {/* Who has an exam when, and wishing luck (December 2026). */}
                <GroupExams group={group} />
            </Columns>

            <GroupPicker
                open={picking}
                groups={overview.groups}
                activeId={group.id}
                onPick={(next) => {
                    setPicking(false);
                    go(`/blokken/groep/${encodeURIComponent(next)}`);
                }}
                onNew={() => {
                    setPicking(false);
                    go('/blokken/groep/nieuw');
                }}
                onRejoin={
                    overview.praesidiumGroup === 'left'
                        ? () => {
                              setPicking(false);
                              rejoinPraesidiumGroup().then(apply, (error: unknown) => showToast(messageFor(error), 'error'));
                          }
                        : undefined
                }
                onRejoinFriends={
                    overview.friendsGroup === 'left'
                        ? () => {
                              setPicking(false);
                              rejoinFriendsGroup().then(apply, (error: unknown) => showToast(messageFor(error), 'error'));
                          }
                        : undefined
                }
                onClose={() => setPicking(false)}
            />
            {zoomed ? (
                <IslandViewer
                    title={group.name}
                    dusk={dusk}
                    island={(islandWidth) => renderIsland(islandWidth, setPicked)}
                    footer={
                        pickedBuild && pickedMember ? (
                            <div className="vtk-panel mx-auto flex w-full max-w-md items-center gap-3 p-3 shadow-dialog">
                                <MemberAvatar member={pickedMember} size={44} ring={false} />
                                <button type="button" className="grid min-w-0 flex-1 text-left" onClick={() => openMember(pickedMember)}>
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
            <Confirm
                open={removing !== null}
                title={t(`${removing?.name ?? ''} verwijderen`, `Remove ${removing?.name ?? ''}`)}
                body={
                    removing
                        ? t(
                              `${removing.name} verdwijnt uit ${group.name} en ziet jullie tijden niet meer. De gestudeerde tijd zelf blijft van ${removing.name}.`,
                              `${removing.name} is removed from ${group.name} and no longer sees your times. The studied time itself stays with ${removing.name}.`,
                          )
                        : undefined
                }
                cancel={t('Laten staan', 'Keep')}
                confirm={t('Verwijderen', 'Remove')}
                danger
                onClose={() => setRemoving(null)}
                onConfirm={() => {
                    const member = removing;
                    setRemoving(null);
                    if (member) void remove(member);
                }}
            />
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

function buildState(build: AppStudyGroupBuild): string {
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

/** "5 gebouwen, 2 in aanbouw": what stands on the island, or on the islands together. */
function cityLine(builds: AppStudyGroupBuild[], total: number, islands: number): string {
    if (total === 0) return t('nog niets gebouwd', 'nothing built yet');
    const live = builds.filter((build) => build.live).length;
    const done = total - live;
    const parts = [
        ...(done > 0 ? [done === 1 ? t('1 gebouw', '1 building') : t(`${done} gebouwen`, `${done} buildings`)] : []),
        ...(live > 0 ? [t(`${live} in aanbouw`, `${live} under construction`)] : []),
    ];
    const line = parts.join(', ') + (islands > 1 ? t(`, op ${islands} eilanden`, `, on ${islands} islands`) : '');
    return total > builds.length ? t(`${line}, de nieuwste ${builds.length} staan erop`, `${line}, the newest ${builds.length} are shown`) : line;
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

// ── A new group ─────────────────────────────────────────────────────────────

/** Make a group, or join one with a code. Two cards, no choice: you made that one before you came here. */
export function NewGroupPage() {
    const { overview, apply, reload } = useBlokken();
    const { showToast } = useToast();
    const go = useGo();
    const [name, setName] = useState('');
    const [code, setCode] = useState('');
    const [busy, setBusy] = useState(false);

    const run = async (action: () => Promise<{ groupId: string; overview: AppStudyOverview }>) => {
        setBusy(true);
        try {
            const result = await action();
            apply(result.overview);
            rememberGroup(result.groupId);
            go(`/blokken/groep/${encodeURIComponent(result.groupId)}`);
        } catch (error) {
            showToast(groupErrorText(error), 'error');
            setBusy(false);
        }
    };

    return (
        <div className="grid gap-4">
            <div className="grid gap-4 md:grid-cols-2">
                <Card className="grid gap-3">
                    <CardTitle>{t('Ik heb een code', 'I have a code')}</CardTitle>
                    <p className="m-0 text-body text-fg-secondary">{t('Zes tekens, van iemand die de groep al heeft.', 'Six characters, from someone who already has the group.')}</p>
                    <form
                        className="flex flex-wrap gap-2"
                        onSubmit={(event) => {
                            event.preventDefault();
                            if (code.trim().length >= 4) void run(() => joinStudyGroup(code.trim()));
                        }}
                    >
                        <input
                            className="vtk-input min-w-40 flex-1 font-mono tracking-widest uppercase"
                            value={code}
                            onChange={(event) => setCode(event.target.value.toUpperCase())}
                            placeholder="ABC123"
                            aria-label={t('Code', 'Code')}
                            autoCapitalize="characters"
                            autoComplete="off"
                            maxLength={8}
                        />
                        <button type="submit" className={cn('vtk-button', code.trim().length >= 4 && 'vtk-button-primary')} disabled={busy || code.trim().length < 4}>
                            {t('Deelnemen', 'Join')}
                        </button>
                    </form>
                </Card>

                <Card className="grid gap-3">
                    <CardTitle>{t('Nieuwe groep', 'New group')}</CardTitle>
                    <p className="m-0 text-body text-fg-secondary">
                        {t('Je krijgt meteen een code om door te sturen. Alleen wie in de groep zit, ziet jullie tijden.', 'You immediately get a code to share. Only group members see your times.')}
                    </p>
                    <form
                        className="flex flex-wrap gap-2"
                        onSubmit={(event) => {
                            event.preventDefault();
                            if (name.trim().length >= 2) void run(() => createStudyGroup(name.trim()));
                        }}
                    >
                        <input
                            className="vtk-input min-w-40 flex-1"
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            placeholder={t('Blokgroep Arenberg', 'Study group Arenberg')}
                            aria-label={t('Naam', 'Name')}
                            maxLength={40}
                        />
                        <button type="submit" className={cn('vtk-button', name.trim().length >= 2 && 'vtk-button-primary')} disabled={busy || name.trim().length < 2}>
                            {t('Groep maken', 'Create group')}
                        </button>
                    </form>
                </Card>
            </div>

            {overview.friendsGroup === 'left' ? (
                <button type="button" className="vtk-button justify-self-start" disabled={busy} onClick={() => rejoinFriendsGroup().then(apply, (error: unknown) => showToast(messageFor(error), 'error')).then(() => reload())}>
                    {t('Terug in de groep met je vrienden', 'Rejoin the group with your friends')}
                </button>
            ) : null}
            {overview.praesidiumGroup === 'left' ? (
                <button type="button" className="vtk-button justify-self-start" disabled={busy} onClick={() => rejoinPraesidiumGroup().then(apply, (error: unknown) => showToast(messageFor(error), 'error')).then(() => reload())}>
                    {t('Terug in de praesidiumgroep', 'Rejoin the praesidium group')}
                </button>
            ) : null}

            <Hint>
                {t(
                    'Je studietijd is enkel zichtbaar voor je vrienden in de VTK-app en voor wie in dezelfde groep zit. Stap je eruit, dan ben je meteen uit die lijst weg. Er is geen ranglijst over heel VTK.',
                    'Your study time is only visible to your friends in the VTK app and to people in the same group. If you leave, you are removed from that list right away. There is no ranking across all of VTK.',
                )}
            </Hint>
        </div>
    );
}

// ── Settings ────────────────────────────────────────────────────────────────

/** The goals to choose from. A free number gives nothing extra. */
const goals = () => [
    { label: t('Geen doel', 'No goal'), minutes: null },
    { label: t('20u', '20h'), minutes: 20 * 60 },
    { label: t('40u', '40h'), minutes: 40 * 60 },
    { label: t('60u', '60h'), minutes: 60 * 60 },
    { label: t('100u', '100h'), minutes: 100 * 60 },
];

/** The settings of a group: the code, the goal and leaving. Removing someone is on the leaderboard. */
export function GroupSettingsPage({ id }: { id: string }) {
    const { overview, reload } = useBlokken();
    const { showToast } = useToast();
    const go = useGo();
    const [busy, setBusy] = useState(false);
    const [leaving, setLeaving] = useState(false);
    const group = overview.groups.find((item) => item.id === id) ?? null;
    if (!group) return <Missing loading={false} />;

    const praesidium = group.kind === 'praesidium';
    const allFriends = group.kind === 'allFriends';
    const automatic = isAutomaticGroup(group);
    const last = group.memberCount === 1 && !automatic;

    const setGoal = async (minutes: number | null) => {
        setBusy(true);
        try {
            await updateStudyGroup(group.id, { weeklyGoalMinutes: minutes });
            await reload();
        } catch (error) {
            showToast(groupErrorText(error), 'error');
        } finally {
            setBusy(false);
        }
    };

    const leave = async () => {
        setBusy(true);
        try {
            await leaveStudyGroup(group.id);
            await reload();
            go('/blokken');
        } catch (error) {
            showToast(groupErrorText(error), 'error');
            setBusy(false);
        }
    };

    return (
        <div className="grid gap-4">
            <div>
                <h1 className="vtk-page-title m-0">{group.name}</h1>
                <Hint>{`${group.memberCount} ${group.memberCount === 1 ? t('lid', 'member') : t('leden', 'members')}`}</Hint>
            </div>

            <Halves
                left={
                    praesidium ? (
                        <>
                            <SectionHeading>{t('Het praesidium', 'The praesidium')}</SectionHeading>
                            <Card>
                                <Hint>
                                    {t(
                                        'Iedereen op een post van dit werkingsjaar zit hier vanzelf in, zonder code. In de groep zie je de competitie per persoon en per post, per week en per maand.',
                                        'Everyone on a post this year is in here automatically, without a code. In the group you see the competition per person and per post, by week and by month.',
                                    )}
                                </Hint>
                            </Card>
                        </>
                    ) : allFriends ? (
                        <>
                            <SectionHeading>{t('Al je vrienden', 'All your friends')}</SectionHeading>
                            <Card>
                                <Hint>
                                    {t(
                                        'Wie je in de VTK-app als vriend toevoegt, staat hier vanzelf in, zonder code. Je vrienden zien in hun groep hun eigen vrienden, dus deze groep is voor iedereen anders. Daarom kan je hier geen pauze vragen of een doel zetten; maak daarvoor een gewone groep.',
                                        'Everyone you add as a friend in the VTK app is in here automatically, without a code. Your friends see their own friends in their group, so this group is different for everyone. That is why you cannot suggest a break or set a goal here; create a regular group for that.',
                                    )}
                                </Hint>
                            </Card>
                        </>
                    ) : (
                        <>
                            <SectionHeading>{t('Code om te delen', 'Code to share')}</SectionHeading>
                            <Card className="grid gap-2">
                                <p className="m-0 font-mono text-title-lg font-bold tracking-[0.2em] text-page-title">{group.code}</p>
                                <Hint>{t('Wie deze code heeft, kan erbij. Deel ze dus alleen met wie je erbij wil.', 'Anyone with this code can join. So only share it with people you want in the group.')}</Hint>
                                <div>
                                    <button type="button" className="vtk-button" onClick={() => void shareCode(group, showToast)}>
                                        <Copy aria-hidden="true" />
                                        {t('Code doorsturen', 'Send code')}
                                    </button>
                                </div>
                            </Card>
                        </>
                    )
                }
                right={
                    <>
                        <SectionHeading>{t('Samen deze week', 'Together this week')}</SectionHeading>
                        <Card className="grid gap-3">
                            <p className="m-0 text-title font-semibold tabular-nums text-page-title">
                                {formatSpan(group.weekSeconds)}
                                {group.weeklyGoalMinutes ? t(` van de ${formatSpan(group.weeklyGoalMinutes * 60)}`, ` of ${formatSpan(group.weeklyGoalMinutes * 60)}`) : ''}
                            </p>
                            {group.isOwner ? (
                                <>
                                    <Hint>{t('Een doel voor de hele groep samen. Ook wie onderaan staat, telt mee.', 'A goal for the whole group together. Everyone counts, also at the bottom.')}</Hint>
                                    <div role="radiogroup" className="flex flex-wrap gap-2">
                                        {goals().map((goal) => {
                                            const active = (group.weeklyGoalMinutes ?? null) === goal.minutes;
                                            return (
                                                <button
                                                    key={goal.label}
                                                    type="button"
                                                    role="radio"
                                                    aria-checked={active}
                                                    disabled={busy}
                                                    onClick={() => void setGoal(goal.minutes)}
                                                    className={cn(
                                                        'h-9 rounded-full px-3.5 text-small font-semibold transition-colors disabled:opacity-50',
                                                        active ? 'bg-primary text-on-primary' : 'bg-surface-muted text-fg-secondary hover:bg-surface-hover',
                                                    )}
                                                >
                                                    {goal.label}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </>
                            ) : automatic ? null : (
                                <Hint>{t('Alleen wie de groep maakte, kan het doel wijzigen.', 'Only the person who created the group can change the goal.')}</Hint>
                            )}
                        </Card>
                    </>
                }
            />

            {group.isOwner && !automatic && group.memberCount > 1 ? (
                <Hint>
                    {t(
                        'Iemand uit de groep halen? Klik op de knop naast zijn naam in de ranglijst van de groep.',
                        'Want to remove someone? Click the button next to their name in the group leaderboard.',
                    )}
                </Hint>
            ) : null}

            <div>
                <button type="button" className="vtk-button vtk-button-danger" disabled={busy} onClick={() => setLeaving(true)}>
                    <LogOut aria-hidden="true" />
                    {last ? t('Groep verwijderen', 'Delete group') : t('Uit deze groep stappen', 'Leave this group')}
                </button>
            </div>

            <Confirm
                open={leaving}
                title={last ? t(`${group.name} verwijderen`, `Delete ${group.name}`) : t(`Uit ${group.name} stappen`, `Leave ${group.name}`)}
                body={
                    allFriends
                        ? t(
                              'Je ziet hier hun studietijd niet meer, en je vrienden zien de jouwe niet in hun groep. Jullie blijven vrienden, en je andere groepen veranderen niet. Onder Blokken kan je later terugkomen.',
                              'You no longer see their study time here, and your friends no longer see yours in their group. You stay friends, and your other groups do not change. You can come back later under Blokken.',
                          )
                        : praesidium
                        ? t(
                              'Je verdwijnt uit de lijst en uit het gemiddelde van je post, en je ziet hun tijden niet meer. Je eigen studietijd blijft staan, en onder Blokken kan je later terugkomen.',
                              'You disappear from the list and from the average of your post, and no longer see their times. Your own study time stays, and you can come back later under Blokken.',
                          )
                        : last
                          ? t(
                                'Je bent het laatste lid, dus de groep verdwijnt en de code werkt niet meer. Je eigen studietijd blijft gewoon staan.',
                                'You are the last member, so the group disappears and the code stops working. Your own study time stays.',
                            )
                          : t(
                                'Je verdwijnt uit de lijst en ziet hun tijden niet meer. Je eigen studietijd blijft gewoon staan, en met de code kan je later terugkomen.',
                                'You disappear from the list and no longer see their times. Your own study time stays, and you can come back later with the code.',
                            )
                }
                cancel={t('Blijven', 'Stay')}
                confirm={last ? t('Verwijderen', 'Delete') : t('Eruit stappen', 'Leave')}
                danger
                busy={busy}
                onClose={() => setLeaving(false)}
                onConfirm={() => {
                    setLeaving(false);
                    void leave();
                }}
            />
        </div>
    );
}

// ── A group member ──────────────────────────────────────────────────────────

type MemberPeriod = AppStudyMemberStats['period'];

/**
 * The avatar at the top; a click shows it large (15 December 2026, as in the app), be it a
 * photo, a figure, a drawing or an avatar from the shop. A click anywhere or Escape closes it.
 */
function AvatarZoom({ member }: { member: AppStudyMemberState }) {
    // The size is set on opening, so the avatar fits a narrow phone too.
    const [size, setSize] = useState<number | null>(null);
    const close = () => setSize(null);
    return (
        <>
            <button
                type="button"
                className="shrink-0 cursor-zoom-in rounded-[16px] hover:opacity-85"
                aria-label={t(`Avatar van ${member.name} in het groot`, `${member.name}'s avatar, enlarged`)}
                onClick={() => setSize(Math.min(320, window.innerWidth - 48))}
            >
                <MemberAvatar member={member} size={52} />
            </button>
            <HeadlessDialog open={size !== null} onClose={close} className="relative z-50">
                <DialogPanel className="fixed inset-0 flex cursor-zoom-out flex-col items-center justify-center gap-4 p-6" style={{ background: 'rgba(0,0,0,0.94)' }} onClick={close}>
                    <MemberAvatar member={member} size={size ?? 320} ring={false} />
                    <DialogTitle className="m-0 max-w-full truncate text-title font-semibold text-white">{member.name}</DialogTitle>
                </DialogPanel>
            </HeadlessDialog>
        </>
    );
}

/**
 * The numbers of a group member, as you see a friend's in YeolPumTa: when they started and stopped,
 * the longest stretch without a break, every sitting apart, and which apps stayed open with the lock on. vtk.be shows
 * only what also counts on the group's leaderboard, and a hidden course stays hidden.
 */
export function MemberPage({ groupId, userId }: { groupId: string; userId: string }) {
    const { overview } = useBlokken();
    const [period, setPeriod] = useState<MemberPeriod>('dag');
    const [back, setBack] = useState(0);
    const group = overview.groups.find((entry) => entry.id === groupId) ?? null;
    const member = group?.members.find((entry) => entry.userId === userId) ?? null;
    const resource = useBlokResource(`lid:${groupId}:${userId}:${period}:${back}`, () => fetchStudyMemberStats(groupId, userId, period, back));
    const stats = resource.data;

    return (
        <div className="grid gap-4">
            {member ? (
                <div className="flex items-center gap-3">
                    <AvatarZoom member={member} />
                    <div className="min-w-0 flex-1">
                        <h1 className="vtk-page-title m-0 truncate">{member.name}</h1>
                        <p className={cn('m-0 text-small', member.studying ? 'text-success-text' : 'text-fg-muted')}>
                            {member.paused
                                ? t('Neemt pauze', 'On a break')
                                : member.studying
                                  ? [t('Nu bezig', 'Studying now'), member.subject, member.liveSeconds ? formatSpan(member.liveSeconds) : null].filter(Boolean).join(', ')
                                  : (member.post ?? t('Nu niet bezig', 'Not studying now'))}
                        </p>
                    </div>
                    {member.isYou ? null : (
                        <Link href={`/blokken/groep/${encodeURIComponent(groupId)}/lid/${encodeURIComponent(userId)}/bezoek`} className="vtk-button shrink-0">
                            {t('Op bezoek', 'Visit')}
                        </Link>
                    )}
                </div>
            ) : null}

            {/* Their exams, as the group sees them in the calendar (December 15, 2026). */}
            {group ? <MemberExams group={group} userId={userId} /> : null}

            <Segments
                label={t('Periode', 'Period')}
                value={period}
                options={[
                    { value: 'dag', label: t('Dag', 'Day') },
                    { value: 'week', label: t('Week', 'Week') },
                    { value: 'maand', label: t('Maand', 'Month') },
                ]}
                onChange={(next) => {
                    setPeriod(next);
                    setBack(0);
                }}
            />
            {stats ? (
                <>
                    <PeriodStepper title={formatSpan(stats.seconds)} line={rangeText(stats)} hasOlder={stats.hasOlder} back={back} onBack={setBack} />
                    {stats.seconds === 0 ? (
                        <Hint className="text-center">{t('In deze periode nog niets gestudeerd.', 'Nothing studied in this period yet.')}</Hint>
                    ) : (
                        <MemberDetails key={`${period}:${back}`} stats={stats} />
                    )}
                    <AllowedApps stats={stats} />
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
                        <p className="m-0 py-4 text-center text-body text-fg-muted">{t('Cijfers ophalen...', 'Loading statistics...')}</p>
                    )}
                </Card>
            )}
        </div>
    );
}

const times = (value: number) => t(`${value} keer`, count(value, 'time', 'times'));

function MemberDetails({ stats }: { stats: AppStudyMemberStats }) {
    const oneDay = stats.period === 'dag';
    const studied = stats.days.filter((day) => day.seconds > 0);
    const weekday = new Intl.DateTimeFormat(intlLocale(), { timeZone: 'UTC', weekday: 'short' });
    return (
        <>
            <Card>
                <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3">
                    <Fact label={t('Begonnen om', 'Started at')} value={stats.firstStart ? formatTime(stats.firstStart) : '-'} />
                    <Fact label={t('Gestopt om', 'Stopped at')} value={stats.lastEnd ? stopText(stats.firstStart, stats.lastEnd) : stats.studying ? t('Nog bezig', 'Still going') : '-'} />
                    <Fact label={t('Langste stuk zonder pauze', 'Longest stretch without a break')} value={formatSpan(stats.longestSeconds)} />
                    <Fact label={t('Gaan zitten', 'Sat down')} value={times(stats.sessions)} />
                    <Fact label={t('Gemiddeld per keer', 'Average per session')} value={formatSpan(stats.seconds / Math.max(1, stats.sessions))} />
                    <Fact label={t('Met de apps op slot', 'With apps locked')} value={`${Math.round((stats.lockedSeconds / Math.max(1, stats.seconds)) * 100)}%`} />
                    {oneDay ? null : (
                        <>
                            <Fact label={t('Gestudeerd op', 'Studied on')} value={count(studied.length, t('dag', 'day'), t('dagen', 'days'))} />
                            <Fact label={t('Gemiddeld per studeerdag', 'Average per study day')} value={formatSpan(stats.seconds / Math.max(1, studied.length))} />
                        </>
                    )}
                </div>
            </Card>

            {oneDay || stats.period === 'week' ? <Timeline title={t('Wanneer', 'When')} days={stats.days.map((day) => day.date)} sittings={stats.sittings} /> : null}
            <Halves
                left={
                    <>
                        {oneDay ? null : (
                            <BarCard
                                title={t('Per dag', 'Per day')}
                                bars={stats.days.map((day) => {
                                    const number = Number(day.date.slice(8));
                                    return {
                                        key: day.date,
                                        title: shortDay(day.date),
                                        label:
                                            stats.period === 'week'
                                                ? weekday.format(new Date(`${day.date}T12:00:00Z`)).replace('.', '').slice(0, isEnglish() ? 3 : 2)
                                                : number === 1 || number % 7 === 1
                                                  ? String(number)
                                                  : undefined,
                                        seconds: day.seconds,
                                    };
                                })}
                            />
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
                    </>
                }
                right={
                    <>
                        <RowsCard title={t('Per vak', 'Per course')} rows={stats.subjects.map((subject) => ({ label: subject.name ?? t('Zonder of verborgen vak', 'No or hidden course'), seconds: subject.seconds }))} />
                        {oneDay ? (
                            <div className="vtk-list empty:hidden">
                                {[...stats.sittings].reverse().map((sitting) => (
                                    <div key={sitting.startedAt} className="vtk-list-row flex-wrap">
                                        <span className="min-w-0 flex-1">
                                            <span className="block text-body font-semibold text-fg">
                                                {sitting.endedAt
                                                    ? `${formatTime(sitting.startedAt)} - ${formatTime(sitting.endedAt)}`
                                                    : t(`Sinds ${formatTime(sitting.startedAt)}`, `Since ${formatTime(sitting.startedAt)}`)}
                                            </span>
                                            {sitting.subject ? <span className="block truncate text-small text-fg-muted">{sitting.subject}</span> : null}
                                        </span>
                                        {sitting.locked ? <LockKeyhole className="size-3.5 text-success-text" aria-label={t('Met slot', 'Locked')} /> : null}
                                        <span className="text-small font-semibold tabular-nums text-fg-secondary">{formatSpan(sitting.seconds)}</span>
                                        <SittingPieces sitting={sitting} />
                                    </div>
                                ))}
                            </div>
                        ) : null}
                    </>
                }
            />
        </>
    );
}

/** The end, with "+1" when it fell after midnight of the day it began. */
function stopText(start: string | null, end: string): string {
    if (!start) return formatTime(end);
    const from = brussels(start);
    const to = brussels(end);
    if (to.date === from.date) return formatTime(end);
    const days = Math.round((Date.parse(`${to.date}T12:00:00Z`) - Date.parse(`${from.date}T12:00:00Z`)) / 86_400_000);
    return clockText(to.minutes + days * 1440);
}

function AllowedApps({ stats }: { stats: AppStudyMemberStats }) {
    const apps = stats.allowedApps;
    return (
        <Card className="grid gap-1">
            <CardTitle>{t('Toegelaten apps', 'Allowed apps')}</CardTitle>
            <p className="m-0 text-body text-fg-secondary">
                {!apps
                    ? t('Nog nooit met de andere apps op slot gestudeerd.', 'Has never studied with the other apps locked.')
                    : apps.count === 0
                      ? t('Geen: alles staat op slot.', 'None: everything is locked.')
                      : apps.names.length > 0
                        ? apps.names.join(', ')
                        : t(`${apps.count} ${apps.count === 1 ? 'app' : 'apps'}. Een iPhone zegt niet welke.`, `${count(apps.count, 'app', 'apps')}. An iPhone does not say which.`)}
            </p>
            <Hint>{t('Zoals de laatste keer dat het slot aanging in de VTK-app.', 'As the last time the lock was turned on in the VTK app.')}</Hint>
        </Card>
    );
}
