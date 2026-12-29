'use client';

import Link from '@/components/ui/Link';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import { Check, Coffee } from 'lucide-react';
import { useEffect, useState } from 'react';
import { BlokError, fetchStudyBreak, messageFor, replyToStudyBreak, useBlokResource } from './api';
import { Card, Hint, MemberAvatar, SectionHeading } from './Art';
import { useBlokken } from './BlokkenShell';
import { Halves } from './Layout';
import { WhoRow } from './WhoRow';
import { formatTime, t } from './lib/lang';
import type { AppStudyBreakErrorCode, AppStudyBreakRequest, AppStudyGroup, AppStudyMemberState } from './lib/vtkContract';

/**
 * "I'm coming!" on a request for a break (December 2026). Whoever asked for the break gets a notification
 * in the app per person who comes; the list is on its own page (`/blokken/groep/{id}/pauze/{pauseId}`),
 * and as long as there is still time to reply also as a card on top of the group. Whether it still can,
 * vtk.be decides (`openUntil`, `lib/app-api/studyNudges.ts`); here only the sentences. Ported from
 * `BlokPauze.tsx` and `pauze/[id].tsx` in vtk-app.
 */

/** How often the page fetches again while it is open: you want to see who is coming arrive. */
const REFRESH_MS = 15_000;

export const breakHref = (groupId: string, pauseId: string) => `/blokken/groep/${encodeURIComponent(groupId)}/pauze/${encodeURIComponent(pauseId)}`;

export function breakErrorText(error: unknown): string {
    const code = error instanceof BlokError ? (error.code as AppStudyBreakErrorCode | null) : null;
    switch (code) {
        case 'PAUSE_OVER':
            return t('Deze pauze is al voorbij.', 'This break is already over.');
        case 'OWN_PAUSE':
            return t('Je vroeg deze pauze zelf.', 'You asked for this break yourself.');
        case 'NOT_FOUND':
            return t('Deze pauze bestaat niet meer, of je zit niet meer in die groep.', 'This break no longer exists, or you are no longer in that group.');
        default:
            return messageFor(error);
    }
}

/** Counts along with the clock, so "12 min left" and the end come right by themselves. */
function useNow(everyMs = 30_000): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), everyMs);
        return () => clearInterval(timer);
    }, [everyMs]);
    return now;
}

const breakIsOpen = (request: AppStudyBreakRequest, now: number) => Date.parse(request.openUntil) > now;

/** Saying you come and taking it back, with what vtk.be returns as the new state. */
function useBreakReply(onChanged: (request: AppStudyBreakRequest) => void) {
    const { showToast } = useToast();
    const [busy, setBusy] = useState(false);
    const reply = async (id: string, coming: boolean) => {
        setBusy(true);
        try {
            onChanged(await replyToStudyBreak(id, coming));
        } catch (error) {
            showToast(breakErrorText(error), 'error');
        } finally {
            setBusy(false);
        }
    };
    return { busy, reply };
}

/** "Lotte asks for a break, 2 are coming", in one sentence. */
function breakSummary(request: AppStudyBreakRequest, viewerId: string | null): string {
    const mine = request.fromId === viewerId;
    const asked = mine ? t('Je vroeg pauze', 'You asked for a break') : t(`${request.fromName} vraagt pauze`, `${request.fromName} asks for a break`);
    const count = request.coming.length;
    const coming =
        count === 0
            ? t('nog niemand komt eraan', 'nobody is coming yet')
            : t(`${count} ${count === 1 ? 'komt' : 'komen'} eraan`, `${count} ${count === 1 ? 'is' : 'are'} coming`);
    return `${asked} ${t('om', 'at')} ${formatTime(request.at)}, ${coming}`;
}

/**
 * On top of the group while there is still time to reply to a request for a break: who asked and how
 * many are coming, with the button. A click on the card shows who.
 */
export function BreakCard({ group, onChanged }: { group: AppStudyGroup; onChanged: () => void }) {
    const now = useNow();
    const { busy, reply } = useBreakReply(() => onChanged());
    const request = group.breakRequest;
    if (!request || !breakIsOpen(request, now)) return null;
    const viewerId = group.members.find((member) => member.isYou)?.userId ?? null;
    const mine = request.fromId === viewerId;
    const coming = request.coming.some((entry) => entry.userId === viewerId);
    return (
        <div className="vtk-panel flex items-center gap-3 p-4">
            <Link href={breakHref(group.id, request.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-control hover:opacity-80" title={t('Toont wie eraan komt', 'Shows who is coming')}>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-muted">
                    <Coffee className="size-5 text-page-title" aria-hidden="true" />
                </span>
                <span className="grid min-w-0 flex-1">
                    <span className="text-body font-semibold text-fg">{t('Pauze', 'Break')}</span>
                    <span className="text-small text-fg-secondary">{breakSummary(request, viewerId)}</span>
                </span>
            </Link>
            {mine || coming ? null : (
                <button type="button" className="vtk-button vtk-button-primary shrink-0 rounded-full!" disabled={busy} onClick={() => void reply(request.id, true)}>
                    {t('Ik kom eraan!', "I'm coming!")}
                </button>
            )}
        </div>
    );
}

/**
 * A request for a break: who asked, the button "I'm coming!" and who is coming. The card on top of the
 * group opens it (in the app also the notifications). The avatars come from the group in the overview of
 * Blokken; whoever is not (or no longer) in it, gets a row with only the name.
 */
export function PausePage({ groupId, id }: { groupId: string; id: string }) {
    const { overview } = useBlokken();
    const now = useNow();
    const resource = useBlokResource(`pauze:${id}`, () => fetchStudyBreak(id));
    const { reload, set } = resource;
    const { busy, reply } = useBreakReply(set);

    useEffect(() => {
        const timer = setInterval(() => {
            if (document.visibilityState === 'visible') void reload();
        }, REFRESH_MS);
        return () => clearInterval(timer);
    }, [reload]);

    const request = resource.data;
    if (!request) {
        return (
            <Card>
                {resource.error ? (
                    <div className="grid justify-items-center gap-3 py-4 text-center">
                        <p className="m-0 text-body text-fg-muted">{breakErrorText(resource.error)}</p>
                        <div className="flex flex-wrap justify-center gap-2">
                            <button type="button" className="vtk-button" onClick={() => void reload()}>
                                {t('Opnieuw proberen', 'Try again')}
                            </button>
                            <Link href={`/blokken/groep/${encodeURIComponent(groupId)}`} className="vtk-button">
                                {t('Naar de groep', 'To the group')}
                            </Link>
                        </div>
                    </div>
                ) : (
                    <p className="m-0 py-4 text-center text-body text-fg-muted">{t('Pauze ophalen...', 'Loading break...')}</p>
                )}
            </Card>
        );
    }

    const group = overview.groups.find((entry) => entry.id === request.groupId) ?? null;
    const members = group?.members ?? [];
    const memberOf = new Map(members.map((member) => [member.userId, member]));
    const viewerId = members.find((member) => member.isYou)?.userId ?? null;
    const mine = request.fromId === viewerId;
    const coming = request.coming.some((entry) => entry.userId === viewerId);
    const open = breakIsOpen(request, now);
    const minutesLeft = Math.max(1, Math.ceil((Date.parse(request.openUntil) - now) / 60_000));
    const asker = memberOf.get(request.fromId);
    const comingIds = new Set(request.coming.map((entry) => entry.userId));
    // In the praesidium group the request only went to whoever was studying: the rest need not be here.
    const waiting = members.filter(
        (member) => member.userId !== request.fromId && !comingIds.has(member.userId) && (group?.kind !== 'praesidium' || member.studying || member.paused),
    );

    return (
        <div className="grid gap-4">
            <Card>
                <WhoRow people={mine ? [] : [{ name: request.fromName, fullName: request.fromFullName }]} className="gap-3" inset={asker ? 68 : 0}>
                    {asker ? <MemberAvatar member={asker} size={56} ring={false} /> : null}
                    <div className="min-w-0 flex-1">
                        <h1 className="m-0 text-title font-semibold text-fg">
                            {mine ? t('Je vroeg om pauze', 'You asked for a break') : t(`${request.fromName} vraagt om pauze`, `${request.fromName} asks for a break`)}
                        </h1>
                        <p className="m-0 text-body text-fg-secondary">
                            {t(`Om ${formatTime(request.at)} in ${request.groupName}`, `At ${formatTime(request.at)} in ${request.groupName}`)}
                        </p>
                        <Hint>{open ? t(`Nog ${minutesLeft} min om te antwoorden.`, `${minutesLeft} min left to reply.`) : t('Deze pauze is voorbij.', 'This break is over.')}</Hint>
                    </div>
                </WhoRow>
            </Card>

            {open && !mine ? (
                coming ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-body text-fg">
                            <Check className="size-5 text-success-text" aria-hidden="true" />
                            {t(`${request.fromName} weet dat je eraan komt.`, `${request.fromName} knows you are coming.`)}
                        </span>
                        <button type="button" className="vtk-button vtk-button-ghost" disabled={busy} onClick={() => void reply(request.id, false)}>
                            {t('Toch niet', 'Not after all')}
                        </button>
                    </div>
                ) : (
                    <button type="button" className="vtk-button vtk-button-primary h-11! rounded-full!" disabled={busy} onClick={() => void reply(request.id, true)}>
                        <Coffee aria-hidden="true" />
                        {t('Ik kom eraan!', "I'm coming!")}
                    </button>
                )
            ) : null}

            <Halves
                left={
                    <>
                        <SectionHeading>{t(`Komen eraan (${request.coming.length})`, `Coming (${request.coming.length})`)}</SectionHeading>
                        {request.coming.length === 0 ? (
                            <Hint>{t('Nog niemand.', 'Nobody yet.')}</Hint>
                        ) : (
                            <ul className="vtk-list">
                                {request.coming.map((entry) => (
                                    <PersonRow
                                        key={entry.userId}
                                        member={memberOf.get(entry.userId)}
                                        name={entry.userId === viewerId ? t('Jij', 'You') : entry.name}
                                        fullName={entry.userId === viewerId ? null : entry.fullName}
                                        detail={t(`om ${formatTime(entry.at)}`, `at ${formatTime(entry.at)}`)}
                                        done
                                    />
                                ))}
                            </ul>
                        )}
                    </>
                }
                right={
                    waiting.length > 0 ? (
                        <>
                            <SectionHeading>{t('Nog niet geantwoord', 'No reply yet')}</SectionHeading>
                            <ul className="vtk-list">
                                {waiting.map((member) => (
                                    <PersonRow
                                        key={member.userId}
                                        member={member}
                                        name={member.isYou ? t('Jij', 'You') : member.name}
                                        detail={member.studying ? t('nu bezig', 'studying now') : member.paused ? t('pauze', 'on a break') : null}
                                    />
                                ))}
                            </ul>
                        </>
                    ) : null
                }
            />
        </div>
    );
}

function PersonRow({
    member,
    name,
    fullName,
    detail,
    done = false,
}: {
    member: AppStudyMemberState | undefined;
    name: string;
    fullName?: string | null;
    detail: string | null;
    done?: boolean;
}) {
    return (
        <li className="vtk-list-row">
            <WhoRow people={[{ name, fullName }]} containerClassName="flex-1" className="gap-3" inset={52}>
                {member ? <MemberAvatar member={member} size={40} ring={false} /> : <span className="size-10 shrink-0 rounded-[14px] bg-surface-muted" aria-hidden="true" />}
                <span className="grid min-w-0 flex-1">
                    <span className={cn('truncate text-body font-semibold', member?.isYou ? 'text-page-title' : 'text-fg')}>
                        {name}
                    </span>
                    {detail ? <span className="text-small text-fg-muted">{detail}</span> : null}
                </span>
                {done ? <Check className="size-5 text-success-text" aria-label={t('Komt eraan', 'Coming')} /> : null}
            </WhoRow>
        </li>
    );
}
