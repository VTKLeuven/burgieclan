import { BlokError, messageFor } from './api';
import { t } from './lib/lang';
import type { AppStudyGroup, AppStudyMemberState } from './lib/vtkContract';

/** What lives in this browser only: the group last looked at, starred courses, choices at the start. */
export function getPref(key: string): string | null {
    try {
        return window.localStorage.getItem(`blokken.${key}`);
    } catch {
        return null;
    }
}

export function setPref(key: string, value: string): void {
    try {
        window.localStorage.setItem(`blokken.${key}`, value);
    } catch {
        // A browser that keeps nothing simply forgets.
    }
}

/** The group last looked at, otherwise the first. */
export function currentGroupId(groups: AppStudyGroup[]): string | null {
    const saved = typeof window === 'undefined' ? null : getPref('group');
    return (groups.find((group) => group.id === saved) ?? groups[0])?.id ?? null;
}

export function currentGroup(groups: AppStudyGroup[]): AppStudyGroup | null {
    const id = currentGroupId(groups);
    return groups.find((group) => group.id === id) ?? null;
}

export function rememberGroup(id: string): void {
    setPref('group', id);
}

export const presentMembers = (group: AppStudyGroup): AppStudyMemberState[] => group.members.filter((member) => member.studying || member.paused);

export function liveLine(group: AppStudyGroup): string {
    if (group.liveCount > 0) return t(`${group.liveCount} van de ${group.memberCount} bezig`, `${group.liveCount} of ${group.memberCount} studying`);
    return t('Niemand bezig', 'Nobody studying');
}

/**
 * Short names in a group, for the leaderboard, the odd birds and the exams: the first name, and whoever shares it with someone else in the group gets
 * the first letter of their last name ("Jarne P", "Jarne N"); more letters when that is not enough. Leave
 * yourself out: you are "You" there, so whoever only shares a first name with you keeps just that.
 */
export function shortNames(members: { userId: string; name: string }[]): Map<string, string> {
    const parts = members.map((member) => {
        const words = member.name.trim().split(/\s+/);
        return { id: member.userId, first: words[0] ?? member.name, last: words.slice(1).join(' ') };
    });
    const result = new Map<string, string>();
    for (const person of parts) {
        const same = parts.filter((other) => other.first.toLowerCase() === person.first.toLowerCase());
        if (same.length === 1 || !person.last) {
            result.set(person.id, person.first);
            continue;
        }
        let length = 1;
        const prefix = (last: string) => last.slice(0, length).toLowerCase();
        while (length < person.last.length && same.some((other) => other.id !== person.id && prefix(other.last) === prefix(person.last))) length += 1;
        result.set(person.id, `${person.first} ${person.last.slice(0, length)}`);
    }
    return result;
}

/** A member with their short name; for yourself just your first name, because there it says "You". */
export type NamedMember = AppStudyMemberState & { short: string };

export function withShortNames(members: AppStudyMemberState[]): NamedMember[] {
    const short = shortNames(members.filter((member) => !member.isYou));
    return members.map((member) => ({ ...member, short: short.get(member.userId) ?? (member.name.trim().split(/\s+/)[0] || member.name) }));
}

const codeOf = (error: unknown): string | null => (error instanceof BlokError ? error.code : null);

/** The error codes of `lib/app-api/studyGroups.ts` on vtk.be, in words. */
export function groupErrorText(error: unknown): string {
    switch (codeOf(error)) {
        case 'NOT_FOUND':
            return t('Die code bestaat niet. Kijk hem nog eens na.', 'That code does not exist. Check it again.');
        case 'GROUP_FULL':
            return t('Die groep zit vol.', 'That group is full.');
        case 'TOO_MANY_GROUPS':
            return t('Je zit al in het maximum aantal groepen.', 'You are already in the maximum number of groups.');
        case 'INVALID_NAME':
            return t('Kies een naam van 2 tot 40 tekens.', 'Choose a name of 2 to 40 characters.');
        case 'NOT_OWNER':
            return t('Alleen wie de groep maakte, kan dat.', 'Only the person who created the group can do that.');
        default:
            return messageFor(error);
    }
}

/** What went wrong in the shop or with a day off. */
export function shopErrorText(error: unknown): string {
    switch (codeOf(error)) {
        case 'NOT_A_RUIN':
            return t('Die ruïne is er niet meer.', 'That ruin is no longer there.');
        case 'NEEDS_HELP':
            return t('Zelf ruimen kan nog niet: je groepsgenoten en vrienden zijn eerst aan de beurt.', 'You cannot clear it yourself yet: your group members and friends go first.');
        case 'PRICE_CHANGED':
            return t('De prijs is intussen veranderd. Kijk nog eens.', 'The price has changed in the meantime. Take another look.');
        case 'NOT_ALLOWED':
            return t('Hier kan je geen kar meer nemen.', 'You cannot take a cart here anymore.');
        case 'NOT_ENOUGH_COINS':
            return t('Je hebt niet genoeg bakstenen.', 'You do not have enough bricks.');
        case 'ONE_PER_WEEK':
            return t('Je hebt die week al een vrije dag.', 'You already have a day off that week.');
        case 'DAY_NOT_ALLOWED':
            return t('Die dag kan niet meer, of is nog te ver weg.', 'That day is no longer possible, or still too far away.');
        case 'LOCKED':
            return t('Dat gebouw moet je eerst ontgrendelen in de winkel.', 'You have to unlock that building in the shop first.');
        case 'NOT_OWNED':
        case 'UNKNOWN_ITEM':
            return t('Dat kan je hier niet kiezen.', 'You cannot choose that here.');
        case 'BAD_LOOK':
            return t('Iets aan je figuur kent vtk.be niet. Herlaad de pagina.', 'vtk.be does not know part of your figure. Reload the page.');
        case 'NO_LOOK':
            return t('Bewaar eerst je figuur.', 'Save your figure first.');
        case 'BAD_DRAWING':
            return t('Die tekening kent vtk.be niet. Herlaad de pagina.', 'vtk.be does not accept that drawing. Reload the page.');
        case 'NO_DRAWING':
            return t('Bewaar eerst je tekening.', 'Save your drawing first.');
        default:
            return messageFor(error);
    }
}

/** The limits are on vtk.be (`lib/app-api/studyNudges.ts`); here only the sentences. */
export function nudgeErrorText(error: unknown): string {
    switch (codeOf(error)) {
        case 'TOO_SOON':
            return t('Dat bericht is al verstuurd. Probeer het later opnieuw.', 'That message was already sent. Try again later.');
        case 'NOT_STUDYING':
            return t('Dat kan enkel bij iemand die bezig is.', 'That only works for someone who is studying.');
        case 'IS_STUDYING':
            return t('Intussen is die persoon al bezig.', 'That person is already studying.');
        case 'QUIET_HOURS':
            return t('Dit bericht kan enkel tussen 9 en 21 uur.', 'This message can only be sent between 9 am and 9 pm.');
        case 'NOT_FOUND':
            return t('Die persoon zit niet meer in deze groep.', 'That person is no longer in this group.');
        default:
            return messageFor(error);
    }
}
