'use client';

import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import { Check, LockKeyhole, MessageCircle, MoreHorizontal, ThumbsUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fetchStudyGroupBoard, messageFor, sendStudyNudge, useBlokResource } from './api';
import { Card, Confirm, Hint, MemberAvatar, ProgressBar, Segments, Sheet } from './Art';
import { BirdImage, birdLabel, birdOf } from './Birds';
import { GroupPhotoCard } from './Figure';
import { PostEmblem, PostPodium, type PostStanding } from './Podium';
import { loadPodium, podiumReady } from './lib/podium';
import { useLoaded } from './lib/loading';
import { PIXEL } from './lib/pixel';
import type { FigureKey } from './lib/sprites';
import { getPref, liveLine, nudgeErrorText, presentMembers, setPref, shortNames } from './groups';
import { PeriodStepper, rangeText } from './Period';
import { buildingName } from './lib/buildings';
import { formatSpan, t } from './lib/lang';
import { studyTier, studyTierHours } from './lib/status';
import type { AppStudyGroup, AppStudyMemberState, AppStudyPeriod } from './lib/vtkContract';

/** The building blocks of a study group: the tile on Blokken and the group page. Ported from `BlokGroep.tsx`. */

/** At most three avatars on top of each other. */
export function AvatarStack({ members, size = 32 }: { members: AppStudyMemberState[]; size?: number }) {
    return (
        <span className="flex" aria-hidden="true">
            {members.slice(0, 3).map((member, index) => (
                <span key={member.userId} className={cn('rounded-[34%] ring-2 ring-surface', index > 0 && '-ml-2.5')}>
                    <MemberAvatar member={member} size={size} ring={false} />
                </span>
            ))}
        </span>
    );
}

/** "builds CBA, on Analysis": what someone builds, and on what unless hidden. */
function statusLine(member: AppStudyMemberState): string | null {
    if (member.paused) return t('pauze', 'on a break');
    if (!member.studying) return null;
    if (!member.building) return member.subject ?? t('aan het studeren', 'studying');
    const name = buildingName(member.building);
    return member.subject ? t(`bouwt ${name}, aan ${member.subject}`, `builds ${name}, on ${member.subject}`) : t(`bouwt ${name}`, `builds ${name}`);
}

/** Whoever studies in green, with a lock when their other apps are locked. `timed`: also for how long. */
export function Status({ member, timed = false }: { member: AppStudyMemberState; timed?: boolean }) {
    const line = statusLine(member);
    if (!line) return null;
    const live = !member.paused;
    return (
        <span className={cn('flex min-w-0 items-center gap-1 text-small', live ? 'text-success-text' : 'text-fg-muted')}>
            {live && member.locked ? <LockKeyhole className="size-3 shrink-0" aria-label={t('Apps op slot', 'Apps locked')} /> : null}
            <span className="truncate">
                {line}
                {timed && member.liveSeconds ? `, ${formatSpan(member.liveSeconds)}` : ''}
            </span>
        </span>
    );
}

/**
 * A group you are in automatically: the praesidium, or all your friends from the VTK app (26 December
 * 2026). Without a code or an owner. The one with your friends is different for everyone, so asking for
 * a break is not possible there.
 */
export const isAutomaticGroup = (group: AppStudyGroup) => group.kind === 'praesidium' || group.kind === 'allFriends';

/** Your groups, and underneath making a new one or joining one with a code. */
export function GroupPicker({
    open,
    groups,
    activeId,
    onPick,
    onNew,
    onRejoin,
    onRejoinFriends,
    onClose,
}: {
    open: boolean;
    groups: AppStudyGroup[];
    activeId: string | null;
    onPick: (id: string) => void;
    onNew: () => void;
    onRejoin?: () => void;
    /** Only for whoever left the group with all their friends. */
    onRejoinFriends?: () => void;
    onClose: () => void;
}) {
    return (
        <Sheet open={open} title={t('Je groepen', 'Your groups')} onClose={onClose}>
            <div className="vtk-list" role="radiogroup">
                {groups.map((item) => (
                    <button key={item.id} type="button" role="radio" aria-checked={item.id === activeId} onClick={() => onPick(item.id)} className="vtk-list-row w-full text-left">
                        <span className="min-w-0 flex-1">
                            <span className="block truncate text-body font-semibold text-fg">{item.name}</span>
                            <span className="block text-small text-fg-muted">{liveLine(item)}</span>
                        </span>
                        {item.id === activeId ? <Check className="size-4" aria-hidden="true" /> : null}
                    </button>
                ))}
            </div>
            <div className="flex flex-wrap justify-end gap-2">
                {onRejoinFriends ? (
                    <button type="button" className="vtk-button" onClick={onRejoinFriends}>
                        {t('Terug in de groep met je vrienden', 'Rejoin the group with your friends')}
                    </button>
                ) : null}
                {onRejoin ? (
                    <button type="button" className="vtk-button" onClick={onRejoin}>
                        {t('Terug in de praesidiumgroep', 'Rejoin the praesidium group')}
                    </button>
                ) : null}
                <button type="button" className="vtk-button vtk-button-primary" onClick={onNew}>
                    {t('Groep maken of deelnemen', 'Create or join a group')}
                </button>
            </div>
        </Sheet>
    );
}

// ── Cheering on and nudging ───────────────────────────────────────────────

/** This many times a dialog first says what a nudge does, in this browser. */
const EXPLAIN_TIMES = 3;

const nobody = () =>
    t(
        'Niemand kreeg het bericht: de meldingen staan uit, of de app staat niet op hun telefoon.',
        'Nobody received the message: notifications are off, or the app is not on their phone.',
    );

/** Cheer on or nudge, per person; vtk.be sends it as a push message of the app. */
export function useNudges(group: AppStudyGroup) {
    const { showToast } = useToast();
    const [sent, setSent] = useState<string[]>([]);
    const [busy, setBusy] = useState(false);
    const [asking, setAsking] = useState<AppStudyMemberState | null>(null);

    const send = async (member: AppStudyMemberState) => {
        setBusy(true);
        try {
            const result = await sendStudyNudge(group.id, { kind: member.studying ? 'cheer' : 'nudge', userId: member.userId });
            setSent((current) => [...current, member.userId]);
            showToast(result.sent === 0 ? nobody() : t('Verstuurd', 'Sent'), result.sent === 0 ? 'error' : 'success');
        } catch (error) {
            showToast(nudgeErrorText(error), 'error');
        } finally {
            setBusy(false);
        }
    };

    const press = (member: AppStudyMemberState) => {
        const shown = Number(getPref('porren-uitgelegd') ?? 0);
        if (shown >= EXPLAIN_TIMES) return void send(member);
        setPref('porren-uitgelegd', String(shown + 1));
        setAsking(member);
    };

    const first = asking?.name.split(' ')[0] ?? '';
    const dialog = (
        <Confirm
            open={asking !== null}
            title={asking?.studying ? t(`${first} aanmoedigen?`, `Cheer on ${first}?`) : t(`${first} porren?`, `Nudge ${first}?`)}
            body={
                asking?.studying
                    ? t(
                          `${first} is nu aan het studeren en krijgt een melding dat je aanmoedigt. Een keer per dag per persoon.`,
                          `${first} is studying right now and gets a notification that you are cheering them on. Once a day per person.`,
                      )
                    : t(
                          `${first} krijgt een melding met de vraag of het geen tijd is om te studeren, en dat die van jou komt. Een keer per dag per persoon.`,
                          `${first} gets a notification asking whether it is time to study, and that it comes from you. Once a day per person.`,
                      )
            }
            confirm={asking?.studying ? t('Aanmoedigen', 'Cheer on') : t('Porren', 'Nudge')}
            onClose={() => setAsking(null)}
            onConfirm={() => {
                const member = asking;
                setAsking(null);
                if (member) void send(member);
            }}
        />
    );

    return { sent, busy, press, dialog };
}

/**
 * "Lotte suggests a break", to the group. Whoever got it can say "I'm coming!"; who, shows the card on top
 * of the group and the page of the break (`Pause.tsx`, December 2026).
 */
export async function askForBreak(group: AppStudyGroup): Promise<{ ok: boolean; text: string }> {
    try {
        const { sent } = await sendStudyNudge(group.id, { kind: 'pause' });
        return {
            ok: sent > 0,
            text:
                sent > 0
                    ? t(
                          `${sent} ${sent === 1 ? 'persoon kreeg' : 'mensen kregen'} het bericht. Wie eraan komt, zie je bovenaan de groep.`,
                          `${sent} ${sent === 1 ? 'person' : 'people'} received the message. Who is coming, you see at the top of the group.`,
                      )
                    : nobody(),
        };
    } catch (error) {
        return { ok: false, text: nudgeErrorText(error) };
    }
}

// ── The leaderboard ───────────────────────────────────────────────────────

/** Up to this many posts everybody is in the list; above, the top three and yours. */
const SMALL_GROUP = 8;
/** This many people the grid shows first (four rows), and yourself; the rest behind "Show all". */
const GRID_PREVIEW = 16;

type Row = { key: string; name: string; sub: string | null; mine: boolean; seconds: number; member?: AppStudyMemberState; memberCount?: number };
/** Per post: the top three on the podium, places 4 and 5 and yours under it. */
const POST_PREVIEW = 5;
/** A post in the sheet, with the times of the period you clicked in. */
type PickedPost = { standing: PostStanding; seconds: Map<string, number>; now: boolean };
export type Scope = 'dag' | 'week' | 'maand' | 'period';

/**
 * The leaderboard of a group: day, week, month or the semester (the exams), per person and in the
 * praesidium group also per post. Opens on today. A click on someone opens their numbers; the small
 * button next to a name cheers on whoever studies or nudges everyone else, and lets the owner remove
 * someone. The current week comes from the overview, which refreshes by itself; the rest is asked apart.
 */
/** Who of a bigger group is studying now. Above the board and what stands next to it, so those two start level. */
export function PresentLine({ group }: { group: AppStudyGroup }) {
    const present = presentMembers(group);
    if (group.memberCount <= SMALL_GROUP || present.length === 0) return null;
    return (
        <div className="flex items-center gap-3">
            <AvatarStack members={present} size={30} />
            <span className="text-body font-semibold text-fg">{liveLine(group)}</span>
        </div>
    );
}

export function GroupBoard({
    group,
    period,
    onRemove,
    onOpen,
    onPeriod,
}: {
    group: AppStudyGroup;
    period: AppStudyPeriod | null;
    onRemove?: (member: AppStudyMemberState) => void;
    onOpen: (member: AppStudyMemberState) => void;
    /** Which period is open, so the island of the group follows it. */
    onPeriod?: (scope: Scope, back: number) => void;
}) {
    const [scope, setScope] = useState<Scope>('dag');
    const [back, setBack] = useState(0);
    const [by, setBy] = useState<'person' | 'post'>('person');
    const [all, setAll] = useState(false);
    const [menu, setMenu] = useState<AppStudyMemberState | null>(null);
    const [picked, setPicked] = useState<PickedPost | null>(null);
    const nudges = useNudges(group);
    useEffect(() => {
        onPeriod?.(scope, scope === 'period' ? 0 : back);
    }, [scope, back, onPeriod]);
    const posts = group.posts ?? [];
    const podium = useLoaded(podiumReady, loadPodium, posts.length > 0);
    const asked = scope === 'period' ? 'week' : scope;
    const resource = useBlokResource(`stand:${group.id}:${asked}:${back}`, () => fetchStudyGroupBoard(group.id, asked, back), scope !== 'period');
    const board = resource.data;
    const today = scope === 'dag' && back === 0;
    const live = (scope === 'week' || today) && back === 0;

    // The running month follows the week, which the overview refreshes every minute.
    const { reload } = resource;
    const running = scope === 'maand' && back === 0;
    useEffect(() => {
        if (running) void reload();
    }, [running, group.weekSeconds, reload]);

    const ready = live || scope === 'period' || board !== null;
    const secondsOf = new Map(board?.members.map((member) => [member.userId, member.seconds]));
    const averageOf = new Map(board?.posts.map((post) => [post.slug, post.averageSeconds]));
    const perPost = by === 'post' && posts.length > 0;
    const myPosts = new Set(group.members.filter((member) => member.isYou).flatMap((member) => (member.post ?? '').split(' · ')));
    const todayOf = (post: (typeof posts)[number]) => {
        const theirs = group.members.filter((member) => (member.post ?? '').split(' · ').includes(post.name));
        return theirs.length === 0 ? 0 : Math.round(theirs.reduce((sum, member) => sum + member.todaySeconds, 0) / theirs.length);
    };
    const short = shortNames(group.members.filter((member) => !member.isYou));
    const memberSeconds = (member: AppStudyMemberState) =>
        today ? member.todaySeconds : live ? member.weekSeconds : scope === 'period' ? (member.periodSeconds ?? 0) : (secondsOf.get(member.userId) ?? 0);
    const rows: Row[] = perPost
        ? posts.map((post) => ({
              key: post.slug,
              name: post.name,
              sub: `${post.memberCount} ${post.memberCount === 1 ? t('lid', 'member') : t('leden', 'members')}`,
              mine: myPosts.has(post.name),
              memberCount: post.memberCount,
              seconds: today ? todayOf(post) : live ? post.weekAverageSeconds : scope === 'period' ? post.periodAverageSeconds : (averageOf.get(post.slug) ?? 0),
          }))
        : group.members.map((member) => ({
              key: member.userId,
              name: member.isYou ? t('Jij', 'You') : (short.get(member.userId) ?? member.name),
              sub: member.post ?? null,
              mine: member.isYou,
              seconds: memberSeconds(member),
              member,
          }));
    const ranked = rows.sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name, 'nl')).map((row, index) => ({ ...row, place: index + 1 }));
    const long = ranked.length > (perPost ? POST_PREVIEW : GRID_PREVIEW);
    const shown = long && !all ? ranked.filter((row) => (perPost ? row.place <= POST_PREVIEW : row.place <= GRID_PREVIEW) || row.mine) : ranked;
    const toStanding = (row: (typeof ranked)[number]): PostStanding => ({
        key: row.key,
        name: row.name,
        memberCount: row.memberCount ?? 0,
        mine: row.mine,
        seconds: row.seconds,
        place: row.place,
    });
    const pick = (standing: PostStanding): PickedPost => ({
        standing,
        seconds: new Map(group.members.map((member) => [member.userId, memberSeconds(member)])),
        now: back === 0,
    });
    const podiumTop = perPost && podium ? ranked.slice(0, 3).map(toStanding) : [];
    const listed = perPost && podium ? shown.filter((row) => row.place > 3) : shown;
    const inPost = (member: AppStudyMemberState, name: string) => (member.post ?? '').split(' · ').includes(name);
    const total = today
        ? group.members.reduce((sum, member) => sum + member.todaySeconds, 0)
        : live
          ? group.weekSeconds
          : scope === 'period'
            ? group.members.reduce((sum, member) => sum + (member.periodSeconds ?? 0), 0)
            : (board?.seconds ?? 0);
    const goal = scope === 'week' ? (group.weeklyGoalMinutes ?? 0) * 60 : 0;
    const scopes: { value: Scope; label: string }[] = [
        { value: 'dag', label: t('Dag', 'Day') },
        { value: 'week', label: t('Week', 'Week') },
        { value: 'maand', label: t('Maand', 'Month') },
        ...(period ? [{ value: 'period' as const, label: period.kind === 'blok' ? t('Blok', 'Exams') : t('Semester', 'Semester') }] : []),
    ];
    const span =
        scope === 'period'
            ? period?.kind === 'blok'
                ? t('Deze blok', 'These exams')
                : t('Dit semester', 'This semester')
            : board
              ? rangeText(board)
              : back === 0
                ? scope === 'dag'
                    ? t('Vandaag', 'Today')
                    : scope === 'week'
                      ? t('Deze week', 'This week')
                      : t('Deze maand', 'This month')
                : '...';
    const others = group.members.some((member) => !member.isYou && !member.paused);
    const canNudge = (member: AppStudyMemberState) => others && !member.isYou && !member.paused && !nudges.sent.includes(member.userId);
    const hasActions = (member: AppStudyMemberState) => canNudge(member) || Boolean(onRemove && !member.isYou);

    return (
        <>
            <Card className="grid gap-4">
                <Segments
                    label={t('Periode', 'Period')}
                    value={scope}
                    options={scopes}
                    onChange={(next) => {
                        setScope(next);
                        setBack(0);
                    }}
                />
                <PeriodStepper
                    title={ready ? formatSpan(total) : '...'}
                    line={t(`${span}, samen`, `${span}, together`)}
                    hasOlder={scope !== 'period' && Boolean(board?.hasOlder)}
                    back={scope === 'period' ? 0 : back}
                    onBack={setBack}
                />
                {goal > 0 ? (
                    <div className="grid gap-1.5">
                        <ProgressBar share={ready ? total / goal : 0} strong />
                        <Hint>{t(`Groepsdoel: ${formatSpan(goal)} per week`, `Group goal: ${formatSpan(goal)} a week`)}</Hint>
                    </div>
                ) : null}
            </Card>

            {posts.length > 0 ? (
                <Segments
                    label={t('Ranglijst', 'Leaderboard')}
                    value={by}
                    options={[
                        { value: 'person', label: t('Per persoon', 'Per person') },
                        { value: 'post', label: t('Per post', 'Per post') },
                    ]}
                    onChange={setBy}
                    className="max-w-sm"
                />
            ) : null}

            {!ready ? (
                <Card>
                    <p className="m-0 text-body text-fg-muted">{resource.error ? messageFor(resource.error) : t('Ranglijst ophalen...', 'Loading leaderboard...')}</p>
                </Card>
            ) : !perPost ? (
                <Card>
                    <div className="grid grid-cols-3 gap-x-2 gap-y-4 sm:grid-cols-4 md:grid-cols-5">
                        {shown.map((row) =>
                            row.member ? (
                                <MemberTile
                                    key={row.key}
                                    member={row.member}
                                    name={row.name}
                                    place={row.place}
                                    seconds={row.seconds}
                                    now={back === 0}
                                    bird={birdOf(back === 0 ? group.birds : board?.birds, row.member.userId)}
                                    onOpen={() => onOpen(row.member!)}
                                    onMenu={hasActions(row.member) ? () => setMenu(row.member!) : undefined}
                                    nudged={nudges.sent.includes(row.member.userId)}
                                />
                            ) : null,
                        )}
                    </div>
                    {long ? (
                        <button type="button" className="mt-3 h-10 w-full text-body font-semibold text-page-title" onClick={() => setAll((current) => !current)}>
                            {all ? t('Toon minder', 'Show less') : t(`Toon alle ${ranked.length}`, `Show all ${ranked.length}`)}
                        </button>
                    ) : null}
                </Card>
            ) : (
                <div className="vtk-list">
                    {podiumTop.length > 0 ? (
                        <div className="p-2">
                            <PostPodium top={podiumTop} onOpen={(standing) => setPicked(pick(standing))} />
                        </div>
                    ) : null}
                    {listed.map((row) => (
                        <button key={row.key} type="button" onClick={() => setPicked(pick(toStanding(row)))} className="vtk-list-row vtk-list-row-hover w-full text-left">
                            <span className="w-6 text-center text-body font-bold tabular-nums text-fg-muted">{row.place}</span>
                            {podium ? <PostEmblem slug={row.key} size={34} /> : null}
                            <span className="min-w-0 flex-1">
                                <span className={cn('block truncate text-body font-semibold', row.mine ? 'text-page-title underline decoration-vtk-yellow decoration-2 underline-offset-4' : 'text-fg')}>
                                    {row.name}
                                </span>
                                {row.sub ? <span className="block truncate text-small text-fg-muted">{row.mine ? `${row.sub}, ${t('jouw post', 'your post')}` : row.sub}</span> : null}
                            </span>
                            <span className="text-body font-semibold tabular-nums text-fg-secondary">{formatSpan(row.seconds)}</span>
                        </button>
                    ))}
                    {long ? (
                        <button type="button" className="vtk-list-row w-full justify-center text-body font-semibold text-page-title" onClick={() => setAll((current) => !current)}>
                            {all ? t('Toon minder', 'Show less') : t(`Toon alle ${ranked.length}`, `Show all ${ranked.length}`)}
                        </button>
                    ) : null}
                </div>
            )}

            {ready && others && !perPost ? (
                <Hint>
                    {t(
                        'Gele rand: nu bezig. Vanaf 2 uur vandaag krijg je een gele pixelrand met lijnen, en om de 2 uur meer: vonken, navy, vlammen en op 10 uur vuur. Het beweegt zolang je bezig bent. Wie niet bezig is, staat grijs. Slotje: andere apps op slot. Klik op iemand voor de cijfers; met de knop ernaast moedig je aan wie bezig is, of por je wie dat niet is. Een keer per dag per persoon.',
                        'Yellow ring: studying now. From 2 hours today you get a yellow pixel border with lines, and more every 2 hours: sparks, navy, flames and fire at 10 hours. It moves while you are studying. Whoever is not studying is greyed out. Lock: other apps locked. Click someone for their statistics; the button next to them cheers on whoever is studying, or nudges everyone else. Once a day per person.',
                    )}
                </Hint>
            ) : null}
            {perPost ? <Hint>{t('Gemiddeld per lid, zodat elke post evenveel kans heeft.', 'Average per member, so every post has the same chance.')}</Hint> : null}

            <Sheet open={menu !== null} title={menu?.name ?? ''} onClose={() => setMenu(null)} size="sm">
                {menu && canNudge(menu) ? (
                    <button
                        type="button"
                        className="vtk-button justify-start"
                        disabled={nudges.busy}
                        onClick={() => {
                            const member = menu;
                            setMenu(null);
                            nudges.press(member);
                        }}
                    >
                        {menu.studying ? <ThumbsUp aria-hidden="true" /> : <MessageCircle aria-hidden="true" />}
                        {menu.studying ? t('Aanmoedigen', 'Cheer on') : t('Porren', 'Nudge')}
                    </button>
                ) : null}
                {menu && onRemove && !menu.isYou ? (
                    <button
                        type="button"
                        className="vtk-button vtk-button-danger justify-start"
                        onClick={() => {
                            const member = menu;
                            setMenu(null);
                            onRemove(member);
                        }}
                    >
                        {t('Uit de groep verwijderen', 'Remove from the group')}
                    </button>
                ) : null}
            </Sheet>
            <Sheet open={picked !== null} title={picked?.standing.name ?? ''} onClose={() => setPicked(null)} size="lg">
                {picked ? (
                    <>
                        <div className="flex items-center gap-3">
                            {podium ? <PostEmblem slug={picked.standing.key} size={42} /> : null}
                            <div className="min-w-0 flex-1">
                                <div className="text-body font-semibold text-fg">
                                    {t(
                                        `Plaats ${picked.standing.place}, gemiddeld ${formatSpan(picked.standing.seconds)}`,
                                        `Place ${picked.standing.place}, average ${formatSpan(picked.standing.seconds)}`,
                                    )}
                                </div>
                                <div className="text-small text-fg-muted">{`${picked.standing.memberCount} ${picked.standing.memberCount === 1 ? t('lid', 'member') : t('leden', 'members')}`}</div>
                            </div>
                        </div>
                        <GroupPhotoCard
                            title={picked.standing.name}
                            members={group.members.filter((member) => inPost(member, picked.standing.name))}
                            total={picked.standing.memberCount}
                            width={440}
                        />
                        <ul className="vtk-list">
                            {group.members
                                .filter((member) => inPost(member, picked.standing.name))
                                .sort((a, b) => (picked.seconds.get(b.userId) ?? 0) - (picked.seconds.get(a.userId) ?? 0) || a.name.localeCompare(b.name, 'nl'))
                                .map((member) => (
                                    <li key={member.userId}>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setPicked(null);
                                                onOpen(member);
                                            }}
                                            className="vtk-list-row vtk-list-row-hover w-full text-left"
                                        >
                                            <MemberAvatar member={member} size={40} ring={false} />
                                            <span className="grid min-w-0 flex-1">
                                                <span className={cn('truncate text-body font-semibold', member.isYou ? 'text-page-title' : 'text-fg')}>{member.isYou ? t('Jij', 'You') : member.name}</span>
                                                {picked.now ? <Status member={member} timed /> : null}
                                            </span>
                                            <span className="text-body font-semibold tabular-nums text-fg-secondary">{formatSpan(picked.seconds.get(member.userId) ?? 0)}</span>
                                        </button>
                                    </li>
                                ))}
                        </ul>
                    </>
                ) : null}
            </Sheet>
            {nudges.dialog}
        </>
    );
}

/**
 * One person in the grid: the avatar with a yellow ring on whoever studies now, a lock on whoever has
 * their other apps locked, the place for the top three, and the time. From 2 hours today the status of
 * `StudyStatus` goes round the avatar instead of the ring.
 */
function MemberTile({
    member,
    name,
    place,
    seconds,
    now,
    bird,
    onOpen,
    onMenu,
    nudged,
}: {
    member: AppStudyMemberState;
    name: string;
    place: number;
    seconds: number;
    now: boolean;
    /** The bird this person carries today, as a badge. */
    bird: FigureKey | null;
    onOpen: () => void;
    onMenu?: () => void;
    nudged: boolean;
}) {
    const live = now && member.studying;
    const paused = now && member.paused;
    // Whoever is not studying in the running period (a break or not at all) is dimmed (15 December 2026).
    const idle = now && !live;
    const state = live ? t('nu bezig', 'studying now') : paused ? t('pauze', 'on a break') : null;
    // How long today, round the avatar: only in the running period, as it is about today. Whoever has a
    // tier wears it instead of the ring.
    const tier = now ? studyTier(member.todaySeconds) : 0;
    const birdName = birdLabel(bird);
    return (
        <div className="group relative flex flex-col items-center">
            <button
                type="button"
                onClick={onOpen}
                aria-label={[
                    `${place}. ${member.isYou ? t('Jij', 'You') : member.name}`,
                    formatSpan(seconds),
                    state,
                    live && member.locked ? t('apps op slot', 'apps locked') : null,
                    tier > 0 ? t(`vandaag al meer dan ${studyTierHours(tier)} uur`, `over ${studyTierHours(tier)} hours today`) : null,
                    birdName,
                ]
                    .filter(Boolean)
                    .join(', ')}
                className="flex w-full flex-col items-center gap-1 rounded-card p-1.5 transition-colors hover:bg-surface-hover"
            >
                <span
                    className={cn(
                        'relative rounded-[30%] p-0.5',
                        tier > 0 ? null : live ? 'ring-[3px] ring-vtk-yellow' : paused ? 'ring-[3px] ring-border-strong' : '',
                        idle && 'opacity-60',
                    )}
                >
                    <MemberAvatar member={member} size={52} ring={false} status={{ tier, live }} />
                    {place <= 3 ? (
                        <span className="absolute -top-1.5 -left-1.5 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-surface bg-primary px-1 text-micro font-bold text-on-primary">
                            {place}
                        </span>
                    ) : null}
                    {bird ? (
                        <span className="absolute -top-2 -right-2 flex size-[26px] items-center justify-center rounded-full" style={{ background: PIXEL.tiles.yellow }} title={birdName ?? undefined}>
                            <BirdImage bird={bird} size={16} />
                        </span>
                    ) : null}
                    {live && member.locked ? (
                        <span className="absolute -right-1.5 -bottom-1.5 flex size-5 items-center justify-center rounded-full border-2 border-surface bg-success">
                            <LockKeyhole className="size-2.5 text-white" aria-hidden="true" />
                        </span>
                    ) : null}
                </span>
                <span className={cn('w-full truncate text-center text-small font-semibold', member.isYou ? 'text-page-title' : 'text-fg')}>{name}</span>
                <span className={cn('text-small tabular-nums', live ? 'font-semibold text-success-text' : 'text-fg-muted')}>{formatSpan(seconds)}</span>
            </button>
            {onMenu || nudged ? (
                <button
                    type="button"
                    onClick={onMenu}
                    disabled={!onMenu}
                    aria-label={nudged ? t(`Verstuurd naar ${member.name}`, `Sent to ${member.name}`) : t(`Meer voor ${member.name}`, `More for ${member.name}`)}
                    className="absolute top-0 right-1 flex size-7 items-center justify-center rounded-full bg-surface text-fg-muted shadow-xs ring-1 ring-border transition-opacity hover:text-fg sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100"
                >
                    {nudged ? <Check className="size-3.5" /> : <MoreHorizontal className="size-3.5" />}
                </button>
            ) : null}
        </div>
    );
}
