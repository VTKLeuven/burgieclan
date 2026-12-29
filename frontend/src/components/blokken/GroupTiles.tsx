'use client';

import Link from '@/components/ui/Link';
import { cn } from '@/lib/utils';
import { useEffect, useState, type ReactNode } from 'react';
import { fetchStudyGroupExams, useBlokResource } from './api';
import { Pixel } from './Art';
import { useBlokken } from './BlokkenShell';
import { examPeriodMonth, GroupExams, PERSON_COLORS } from './Exams';
import { GroupPhotoTile } from './Figure';
import { islandLabel, Missing, type GroupIsland, type IslandView } from './GroupIsland';
import { Island, useWidth } from './Island';
import { islandSky } from './lib/daylight';
import { intlLocale, t } from './lib/lang';
import { PLASTER, useWallUri } from './lib/muur';
import { PIXEL } from './lib/pixel';
import type { AppStudyGroup, AppStudyWall } from './lib/vtkContract';

/** The same height in every tile, so the four line up. */
const PICTURE = 116;
/** The page of the calendar is the same in light and dark; `vtk-navy` turns light in the dark. */
const NAVY = PIXEL.navy;
const YELLOW = PIXEL.yellow;
const tile = 'vtk-card flex w-full min-w-0 cursor-pointer flex-col gap-2.5 p-2.5! text-left transition-colors hover:bg-surface-hover';

/**
 * Next to the leaderboard of a group (29 December 2026): its exams, island, wall and photo as four tiles, each
 * with what it looks like now and only a name below. Ported from `GroepTegels.tsx` in vtk-app; no line of text
 * goes with them, on purpose.
 */
export function GroupTiles({ group, island, view, onMakeFigure }: { group: AppStudyGroup; island: GroupIsland; view: IslandView; onMakeFigure?: () => void }) {
    const href = `/blokken/groep/${encodeURIComponent(group.id)}`;
    const { wall } = island;
    // The group with all your friends has no wall: then the photo fills the row.
    const hasWall = group.kind !== 'allFriends';
    return (
        <div className="grid grid-cols-2 gap-3">
            <Link href={`${href}/examens`} className={tile}>
                <Picture>
                    <ExamsPicture group={group} />
                </Picture>
                <Name>{t('Examens', 'Exams')}</Name>
            </Link>
            <Link href={`${href}/eiland?periode=${view.scope}&terug=${view.back}`} aria-label={islandLabel(group, island)} className={tile}>
                <IslandPicture island={island} />
                <Name>{t('Eiland', 'Island')}</Name>
            </Link>
            {hasWall ? (
                <Link href={`${href}/muur`} className={tile}>
                    <Picture fill={PLASTER}>{wall ? <WallPicture wall={wall} /> : null}</Picture>
                    <Name>{t('Muur', 'Wall')}</Name>
                </Link>
            ) : null}
            <GroupPhotoTile title={group.name} members={group.members} total={group.members.length} onMake={onMakeFigure}>
                {(picture, open) => (
                    <button type="button" onClick={open} className={cn(tile, !hasWall && 'col-span-2')}>
                        <Picture fill={PIXEL.tiles.sky}>{picture}</Picture>
                        <Name>{t('Groepsfoto', 'Group photo')}</Name>
                    </button>
                )}
            </GroupPhotoTile>
        </div>
    );
}

const Name = ({ children }: { children: ReactNode }) => <span className="block truncate px-1 text-body font-semibold text-page-title">{children}</span>;

function Picture({ fill, className, children }: { fill?: string; className?: string; children: ReactNode }) {
    return (
        <span
            aria-hidden="true"
            className={cn('pointer-events-none relative flex w-full items-center justify-center overflow-hidden rounded-xl bg-surface-muted', className)}
            style={{ height: PICTURE, background: fill }}
        >
            {children}
        </span>
    );
}

/** The island of the period in the leaderboard, still: whatever moves is on its own page. */
function IslandPicture({ island }: { island: GroupIsland }) {
    const [frame, width] = useWidth<HTMLDivElement>(150);
    return (
        <div ref={frame} aria-hidden="true" inert className="pointer-events-none flex w-full items-center justify-center overflow-hidden rounded-xl" style={{ height: PICTURE, background: islandSky(island.dusk) }}>
            {/* On New Year's Eve there is sky for the fireworks above the city: that falls away, not the island. */}
            <div className={cn('flex flex-col justify-end overflow-hidden', island.stale && 'opacity-55')} style={{ maxHeight: PICTURE - 6 }}>
                <div className="shrink-0">
                    <Island
                        plots={island.plots}
                        look={island.look}
                        size={island.size}
                        width={Math.min(width - 8, PICTURE * 1.75)}
                        figures={island.figures}
                        mural={island.wallImage ? { image: island.wallImage } : null}
                        label=""
                    />
                </div>
            </div>
        </div>
    );
}

function WallPicture({ wall }: { wall: AppStudyWall }) {
    const uri = useWallUri(wall);
    return uri ? <Pixel src={uri} className="absolute inset-0 size-full object-cover" /> : null;
}

/** The days of a month as weeks from Monday to Sunday; `null` outside the month. */
function weeksOf(month: string): (number | null)[][] {
    const [year, number] = month.split('-').map(Number);
    const days = new Date(Date.UTC(year, number, 0)).getUTCDate();
    const lead = (new Date(Date.UTC(year, number - 1, 1)).getUTCDay() + 6) % 7;
    const cells = [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, day) => day + 1)];
    const weeks: (number | null)[][] = [];
    for (let start = 0; start < cells.length; start += 7) weeks.push(Array.from({ length: 7 }, (_, day) => cells[start + day] ?? null));
    return weeks;
}

/**
 * The month of the exams as a page of a calendar. A day with an exam is coloured as in the large calendar: in
 * the colour of whoever has it, and in the praesidium the busier, the darker.
 */
function ExamsPicture({ group }: { group: AppStudyGroup }) {
    const { data } = useBlokResource(`groep-examens:${group.id}`, () => fetchStudyGroupExams(group.id));
    const colorOf = new Map(group.members.map((member, index) => [member.userId, PERSON_COLORS[index % PERSON_COLORS.length]]));
    const exams = (data?.exams ?? []).filter((exam) => colorOf.has(exam.userId));
    const byDay = new Map<string, string[]>();
    for (const exam of exams) byDay.set(exam.date, [...(byDay.get(exam.date) ?? []), colorOf.get(exam.userId)!]);
    const month = data ? examPeriodMonth(exams, data.today).slice(0, 7) : null;
    const heat = group.kind === 'praesidium';
    if (!month) return null;
    return (
        <span className="absolute inset-0 flex flex-col">
            <span className="flex h-6 shrink-0 items-center justify-center text-[12px] font-bold" style={{ background: NAVY, color: YELLOW }}>
                <span className="first-letter:uppercase inline-block">{new Intl.DateTimeFormat(intlLocale(), { timeZone: 'UTC', month: 'long' }).format(new Date(`${month}-15T12:00:00Z`))}</span>
            </span>
            <span className="flex flex-1 flex-col px-1.5 py-1">
                {weeksOf(month).map((week, row) => (
                    <span key={row} className="flex max-h-[18px] flex-1">
                        {week.map((day, column) => {
                            const colors = day ? (byDay.get(`${month}-${String(day).padStart(2, '0')}`) ?? []) : [];
                            const busy = colors.length >= 4;
                            const parts = colors.slice(0, 3);
                            return (
                                <span key={column} className="flex flex-1 items-center justify-center">
                                    <span
                                        className={cn(
                                            'flex h-3.5 w-[17px] items-center justify-center rounded-[4px] text-[9px] leading-none font-medium tabular-nums text-fg-secondary',
                                            colors.length > 0 && 'font-bold',
                                            colors.length > 0 && !heat && 'text-white',
                                        )}
                                        style={
                                            parts.length > 0 && heat
                                                ? { background: busy ? NAVY : YELLOW, color: busy ? YELLOW : NAVY }
                                                : parts.length > 0
                                                ? { background: `linear-gradient(90deg, ${parts.map((color, at) => `${color} ${(at / parts.length) * 100}% ${((at + 1) / parts.length) * 100}%`).join(', ')})` }
                                                : undefined
                                        }
                                    >
                                        {day}
                                    </span>
                                </span>
                            );
                        })}
                    </span>
                ))}
            </span>
        </span>
    );
}

/** The exams of a group (29 December 2026): the calendar that until then was on the group's page itself. */
export function GroupExamsPage({ id }: { id: string }) {
    const { overview, reload } = useBlokken();
    const [checked, setChecked] = useState(false);
    const group = overview.groups.find((item) => item.id === id) ?? null;
    useEffect(() => {
        void reload().then(() => setChecked(true));
    }, [reload]);
    if (!group) return <Missing loading={!checked} />;
    return (
        <div className="mx-auto grid w-full max-w-3xl gap-4">
            <h1 className="vtk-page-title m-0">{t('Examens', 'Exams')}</h1>
            <GroupExams group={group} />
        </div>
    );
}
