'use client';

import { Dialog as HeadlessDialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { useToast } from '@/components/ui/Toast';
import Link from '@/components/ui/Link';
import { cn } from '@/lib/utils';
import { ChevronDown, Coffee, Copy, LockKeyhole, LogOut, Settings2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { createStudyGroup, fetchStudyMemberStats, joinStudyGroup, leaveStudyGroup, messageFor, rejoinFriendsGroup, rejoinPraesidiumGroup, updateStudyGroup, useBlokResource } from './api';
import { Card, CardTitle, Confirm, Fact, Hint, MemberAvatar, SectionHeading, Segments } from './Art';
import { BirdsCard } from './Birds';
import { useBlokken } from './BlokkenShell';
import { MemberExams } from './Exams';
import { BarCard, RowsCard } from './Charts';
import { groupErrorText, rememberGroup } from './groups';
import { Missing, useGroupIsland, type IslandView } from './GroupIsland';
import { GroupTiles } from './GroupTiles';
import { Columns, Halves } from './Layout';
import { askForBreak, GroupBoard, GroupPicker, isAutomaticGroup, PresentLine, type Scope } from './Members';
import { BreakCard } from './Pause';
import { useGo } from './nav';
import { PeriodStepper, rangeText } from './Period';
import { SittingPieces, Timeline } from './Sittings';
import { brussels, clockText, count, formatSpan, formatTime, intlLocale, isEnglish, shortDay, t } from './lib/lang';
import type { AppStudyGroup, AppStudyMemberState, AppStudyMemberStats, AppStudyOverview } from './lib/vtkContract';

/** The study groups: one group, a new one, its settings, and one member. Ported from `studiegroep*` and `studiegenoot` in vtk-app. */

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
    const group = overview.groups.find((item) => item.id === id) ?? null;
    // The island on its tile follows the day, week, month or exam period open in the leaderboard.
    const [view, setView] = useState<IslandView>({ scope: 'dag', back: 0 });
    const onPeriod = useCallback((scope: Scope, back: number) => {
        setView((prev) => (prev.scope === scope && prev.back === back ? prev : { scope, back }));
    }, []);
    const island = useGroupIsland({ id, group, overview, view });
    const { birds } = island;
    const pastDay = view.scope === 'dag' && view.back > 0;

    // The overview can be older than a group made just now: only after a fetch do we know it is gone.
    useEffect(() => {
        void reload().then(() => setChecked(true));
    }, [reload]);
    useEffect(() => {
        if (group) rememberGroup(group.id);
    }, [group]);

    if (!group) return <Missing loading={!checked} />;

    const automatic = isAutomaticGroup(group);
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

            <PresentLine group={group} />

            <Columns
                side={
                    <>
                        {/* The rest of the group as four tiles (29 December 2026, option 2 on
                            https://claude.ai/artifact/7ybfYiD6H8MM9wxiiMAH9a), as in vtk-app: below each other it was an endless list. */}
                        <GroupTiles
                            group={group}
                            island={island}
                            view={view}
                            onMakeFigure={group.members.some((member) => member.isYou && !member.look) ? () => go('/blokken/figuur') : undefined}
                        />
                        {/* The code and the goal are in the settings; only whoever is still alone sees the code here too. */}
                        {!automatic && group.memberCount === 1 ? (
                            <div className="vtk-list">
                                <button type="button" onClick={() => void shareCode(group, showToast)} className="vtk-list-row vtk-list-row-hover w-full text-left">
                                    <span className="flex-1 text-body font-semibold text-fg">{t('Code delen', 'Share code')}</span>
                                    <span className="font-mono text-body font-semibold tracking-wider text-fg-secondary">{group.code}</span>
                                    <Copy className="size-4 text-fg-muted" aria-hidden="true" />
                                </button>
                            </div>
                        ) : null}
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
