'use client';

import { ChevronDown, Info } from 'lucide-react';
import { useState } from 'react';
import { Pixel, Sheet } from './Art';
import { withShortNames } from './groups';
import { formatSpan, formatTime, perLanguage, t } from './lib/lang';
import { PIXEL } from './lib/pixel';
import { figureSprite, type FigureKey } from './lib/sprites';
import type { AppStudyBirds, AppStudyGroup, AppStudyOverview } from './lib/vtkContract';
import { fullNameOf, WhoRow, type Who } from './WhoRow';

/**
 * The birds of a study group: the rooster for whoever started first today (from 6:00), the owl for
 * whoever stopped last yesterday, the woodpecker for whoever sat longest in one go today and the
 * swallow for whoever first reached their own daily goal today. A study day runs from 4:00 to 4:00.
 * vtk.be decides (`AppStudyBirds`); here only who it is. Ported from `BlokVogels.tsx` in vtk-app.
 * Going back to an earlier day in the leaderboard shows the birds of that day (22 December 2026,
 * `AppStudyGroupBoard.birds`), with the owl of that day itself.
 */

const DAY = { theme: 'gewoon', night: false };

export type Bird = 'haan' | 'uil' | 'specht' | 'zwaluw';
/** In this order: whoever has more than one, carries the first on their roof. */
const BIRDS: Bird[] = ['haan', 'zwaluw', 'specht', 'uil'];

function holderOf(birds: AppStudyBirds | null | undefined, bird: Bird) {
    if (!birds) return null;
    if (bird === 'haan') return birds.early;
    if (bird === 'uil') return birds.late;
    if (bird === 'specht') return birds.long ?? null;
    return birds.goal ?? null;
}

/** Which bird someone carries; the rooster goes first when it is the same person. */
export function birdOf(birds: AppStudyBirds | null | undefined, userId: string): FigureKey | null {
    return BIRDS.find((bird) => holderOf(birds, bird)?.userId === userId) ?? null;
}

/** Every bird someone carries, in the order of `BIRDS`. */
export function birdsOf(birds: AppStudyBirds | null | undefined, userId: string): FigureKey[] {
    return BIRDS.filter((bird) => holderOf(birds, bird)?.userId === userId);
}

/** The name of the bird, for next to a name on the leaderboard. */
export function birdLabel(bird: FigureKey | null | undefined): string | null {
    if (bird === 'haan') return t('vroege vogel', 'early bird');
    if (bird === 'uil') return t('nachtuil', 'night owl');
    if (bird === 'specht') return t('specht', 'woodpecker');
    if (bird === 'zwaluw') return t('zwaluw', 'swallow');
    return null;
}

/** One tile behind every bird (14 December 2026): four colours read as four kinds of things, while they are four of the same. */
const TILE = PIXEL.tiles.sky;
const TILES: Record<Bird, string> = { haan: TILE, uil: TILE, specht: TILE, zwaluw: TILE };

/** The bird as a picture, at its true proportions in a square of `size`. */
export function BirdImage({ bird, size }: { bird: FigureKey; size: number }) {
    const sprite = figureSprite(bird, DAY);
    const fit = size / Math.max(sprite.w, sprite.h);
    return <Pixel src={sprite.uri} style={{ width: sprite.w * fit, height: sprite.h * fit }} />;
}

/** A small info icon: the explanation only shows after a click, in a sheet. */
export function InfoButton({ title, text }: { title: string; text: string }) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <button
                type="button"
                aria-label={t(`Uitleg: ${title}`, `Explanation: ${title}`)}
                onClick={() => setOpen(true)}
                className="flex size-8 shrink-0 items-center justify-center rounded-full text-fg-muted hover:bg-surface-hover"
            >
                <Info className="size-[18px]" />
            </button>
            <Sheet open={open} title={title} onClose={() => setOpen(false)} size="sm">
                <p className="m-0 text-body text-fg-secondary">{text}</p>
            </Sheet>
        </>
    );
}

/**
 * Who is which bird, as rows. Nothing when there is none yet. Closed by default (14 December 2026): one line
 * with the birds there are, and a click shows who. `past`: the birds of an earlier day, so without "today".
 */
export function BirdsCard({ group, birds, past = false }: { group: AppStudyGroup; birds: AppStudyBirds | null | undefined; past?: boolean }) {
    const [open, setOpen] = useState(false);
    if (!birds || !BIRDS.some((bird) => holderOf(birds, bird))) return null;
    const present = BIRDS.filter((bird) => holderOf(birds, bird));
    const hints = BIRD_HINTS();
    const members = withShortNames(group.members);
    const whoIs = (userId: string): Who => {
        const member = members.find((entry) => entry.userId === userId);
        return {
            name: member?.isYou ? t('Jij', 'You') : (member?.short ?? t('Iemand', 'Someone')),
            fullName: fullNameOf(member),
        };
    };
    return (
        <ul className="vtk-list">
            <li className="vtk-list-row">
                <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)} className="flex min-h-12 w-full items-center gap-3 text-left">
                    <span className="flex gap-1">
                        {present.map((bird) => (
                            <span key={bird} className="flex size-8 items-center justify-center rounded-[10px]" style={{ background: TILE }}>
                                <BirdImage bird={bird} size={22} />
                            </span>
                        ))}
                    </span>
                    <span className="flex-1 text-body font-semibold text-fg">{t('De rare vogels', 'The odd birds')}</span>
                    <ChevronDown className={open ? 'size-5 rotate-180 text-fg-muted' : 'size-5 text-fg-muted'} aria-hidden="true" />
                </button>
            </li>
            {!open ? null : birds.early ? (
                <Row
                    bird="haan"
                    info={hints.haan}
                    label={past ? t('Vroege vogel, die dag', 'Early bird, that day') : t('Vroege vogel, vandaag', 'Early bird, today')}
                    who={whoIs(birds.early.userId)}
                    value={t(`, om ${formatTime(birds.early.at)}`, `, at ${formatTime(birds.early.at)}`)}
                />
            ) : null}
            {open && birds.goal ? (
                <Row
                    bird="zwaluw"
                    info={hints.zwaluw}
                    label={past ? t('Eerst aan het dagdoel, die dag', 'First to the daily goal, that day') : t('Eerst aan het dagdoel, vandaag', 'First to the daily goal, today')}
                    who={whoIs(birds.goal.userId)}
                    value={t(`, om ${formatTime(birds.goal.at)}`, `, at ${formatTime(birds.goal.at)}`)}
                />
            ) : null}
            {open && birds.long ? (
                <Row
                    bird="specht"
                    info={hints.specht}
                    label={past ? t('Langst aan één stuk, die dag', 'Longest in one go, that day') : t('Langst aan één stuk, vandaag', 'Longest in one go, today')}
                    who={whoIs(birds.long.userId)}
                    value={`, ${formatSpan(birds.long.seconds)}`}
                />
            ) : null}
            {open && birds.late ? (
                <Row
                    bird="uil"
                    info={hints.uil}
                    label={past ? t('Nachtuil, die dag', 'Night owl, that day') : t('Nachtuil, gisteren', 'Night owl, yesterday')}
                    who={whoIs(birds.late.userId)}
                    value={t(`, tot ${formatTime(birds.late.at)}`, `, until ${formatTime(birds.late.at)}`)}
                />
            ) : null}
        </ul>
    );
}

/** `large`: the title big and the explanation under it, as on My Leuven; otherwise a small label above a name. */
function Row({
    bird,
    label,
    who,
    value,
    large = false,
    info,
}: {
    bird: Bird;
    label: string;
    /** Whoever is this bird, before `value`; a click on the row shows the full name. */
    who?: Who;
    value: string;
    large?: boolean;
    info?: { title: string; text: string };
}) {
    return (
        <li className="vtk-list-row items-start gap-2">
            <WhoRow people={who ? [who] : []} containerClassName="flex-1" className="gap-3" inset={60}>
                <span className="flex size-12 shrink-0 items-center justify-center rounded-[14px]" style={{ background: TILES[bird] }}>
                    <BirdImage bird={bird} size={30} />
                </span>
                <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className={large ? 'text-body font-semibold text-fg' : 'text-small font-semibold text-fg-muted'}>{label}</span>
                    <span className={large ? 'text-body text-fg-secondary' : 'text-body font-semibold text-fg'}>
                        {who?.name}
                        {value}
                    </span>
                </span>
            </WhoRow>
            {/* Level with the row, also when it is open. */}
            {info ? (
                <span className="mt-2">
                    <InfoButton title={info.title} text={info.text} />
                </span>
            ) : null}
        </li>
    );
}

/** In which groups you are a bird now, with the moment it was decided (and for the woodpecker how long). */
export function myBirds(overview: AppStudyOverview): { bird: Bird; at: string; seconds?: number; groups: string[] }[] {
    const out: { bird: Bird; at: string; seconds?: number; groups: string[] }[] = [];
    for (const bird of BIRDS) {
        const mine = overview.groups.flatMap((group) => {
            const me = group.members.find((member) => member.isYou)?.userId;
            const holder = holderOf(group.birds, bird);
            return me && holder?.userId === me ? [{ name: group.kind === 'allFriends' ? t('je vrienden', 'your friends') : group.name, at: holder.at, seconds: bird === 'specht' ? group.birds?.long?.seconds : undefined }] : [];
        });
        if (mine.length > 0) out.push({ bird, at: mine[0].at, seconds: mine[0].seconds, groups: mine.map((entry) => entry.name) });
    }
    return out;
}

function joined(names: string[]): string {
    if (names.length < 2) return names[0] ?? '';
    return `${names.slice(0, -1).join(', ')} ${t('en', 'and')} ${names[names.length - 1]}`;
}

function myLine(bird: Bird, at: string, seconds: number | undefined, groups: string[]): { label: string; value: string } {
    const time = formatTime(at);
    const where = joined(groups);
    if (bird === 'haan')
        return {
            label: t('De haan staat op je dak', 'The rooster is on your roof'),
            value: t(`Je begon vandaag om ${time}, als eerste van ${where}.`, `You started today at ${time}, first in ${where}.`),
        };
    if (bird === 'zwaluw')
        return {
            label: t('De zwaluw staat op je dak', 'The swallow is on your roof'),
            value: t(`Je haalde je dagdoel om ${time}, als eerste van ${where}.`, `You reached your daily goal at ${time}, first in ${where}.`),
        };
    if (bird === 'specht')
        return {
            label: t('De specht staat op je dak', 'The woodpecker is on your roof'),
            value: t(
                `Je zat vandaag ${formatSpan(seconds ?? 0)} aan één stuk, het langst van ${where}.`,
                `You studied ${formatSpan(seconds ?? 0)} in one go today, the longest in ${where}.`,
            ),
        };
    return {
        label: t('De uil staat op je dak', 'The owl is on your roof'),
        value: t(`Je stopte gisteren om ${time}, als laatste van ${where}.`, `You stopped yesterday at ${time}, last in ${where}.`),
    };
}

/** On My Leuven: which birds stand on your roof, and why. */
export function MyBirdsCard({ overview }: { overview: AppStudyOverview }) {
    const birds = myBirds(overview);
    if (birds.length === 0) return null;
    return (
        <ul className="vtk-list">
            {birds.map(({ bird, at, seconds, groups }) => (
                <Row key={bird} bird={bird} {...myLine(bird, at, seconds, groups)} large />
            ))}
        </ul>
    );
}

/** The explanation per bird, behind the info icon next to its row. */
export const BIRD_HINTS = perLanguage((): Record<Bird, { title: string; text: string }> => {
    const common = t(' Een studiedag loopt van 4:00 tot 4:00.', ' A study day runs from 4:00 to 4:00.');
    return {
        haan: {
            title: t('Vroege vogel', 'Early bird'),
            text:
                t(
                    'De haan gaat naar wie vandaag vanaf 6:00 als eerste begint te studeren, voor minstens een kwartier. Wie tussen 4:00 en 6:00 begint, telt niet mee: vroeg opstaan is iets anders dan doorgaan.',
                    'The rooster goes to whoever starts studying first today from 6:00, for at least a quarter of an hour. Starting between 4:00 and 6:00 does not count: getting up early is not the same as carrying on.',
                ) + common,
        },
        zwaluw: {
            title: t('Zwaluw', 'Swallow'),
            text:
                t(
                    'De zwaluw gaat naar wie vandaag als eerste zijn eigen dagdoel haalt. Iedereen heeft zijn eigen doel, en daarvoor telt elke minuut, ook een korte keer.',
                    'The swallow goes to whoever reaches their own daily goal first today. Everyone has their own goal, and every minute counts towards it, even a short sitting.',
                ) + common,
        },
        specht: {
            title: t('Specht', 'Woodpecker'),
            text: t('De specht gaat naar wie vandaag het langst aan één stuk studeert, zonder te stoppen.', 'The woodpecker goes to whoever studies longest today in one go, without stopping.') + common,
        },
        uil: {
            title: t('Nachtuil', 'Night owl'),
            text:
                t(
                    'De uil gaat naar wie gisteren als laatste stopte, na minstens een kwartier. Wie na middernacht nog begint maar voor 4:00, telt met zijn einde op de avond ervoor. Blader je terug, dan zie je de uil van die dag zelf.',
                    'The owl goes to whoever stopped last yesterday, after at least a quarter of an hour. Starting after midnight but before 4:00 counts, with the time you stop, for the evening before. Go back a day and you see the owl of that day itself.',
                ) + common,
        },
    };
});
