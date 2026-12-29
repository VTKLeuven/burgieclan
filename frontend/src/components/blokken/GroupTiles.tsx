'use client';

import Link from '@/components/ui/Link';
import { cn } from '@/lib/utils';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { fetchStudyGroupExams, useBlokResource } from './api';
import { Pixel } from './Art';
import { useBlokken } from './BlokkenShell';
import { examPeriodMonth, GroupExams } from './Exams';
import { GroupPhotoTile } from './Figure';
import { islandLabel, Missing, type GroupIsland, type IslandView } from './GroupIsland';
import { Island, useWidth } from './Island';
import { pngUri } from './lib/avatar/png';
import { islandSky } from './lib/daylight';
import { CALENDAR_WALL, calendarPicture, type CalendarMark } from './lib/kalender';
import { intlLocale, t } from './lib/lang';
import { PLASTER, useDrawn, useWallUri, type WallDrawing } from './lib/muur';
import { PIXEL } from './lib/pixel';
import type { AppStudyGroup } from './lib/vtkContract';

/** The same height in every tile, so the four line up. */
const PICTURE = 116;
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
                <Picture fill={CALENDAR_WALL}>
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

function WallPicture({ wall }: { wall: WallDrawing }) {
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

/** In capitals without accents, the only letters the pixel font of the calendar has. */
const monthTitle = (month: string) => new Intl.DateTimeFormat(intlLocale(), { timeZone: 'UTC', month: 'long' }).format(new Date(`${month}-15T12:00:00Z`)).toUpperCase();

/** The month of the exams as a pixel drawing, like the other three tiles: see `lib/kalender.ts`, the same as in vtk-app. */
function ExamsPicture({ group }: { group: AppStudyGroup }) {
    const { data } = useBlokResource(`groep-examens:${group.id}`, () => fetchStudyGroupExams(group.id));
    const members = group.members;
    const shown = useMemo(() => {
        if (!data) return null;
        const ids = new Set(members.map((member) => member.userId));
        const you = members.find((member) => member.isYou)?.userId;
        const exams = data.exams.filter((exam) => ids.has(exam.userId));
        const month = examPeriodMonth(exams, data.today).slice(0, 7);
        const counts = Array<number>(31).fill(0);
        const mine = new Set<number>();
        for (const exam of exams) {
            if (exam.date.slice(0, 7) !== month) continue;
            const day = Number(exam.date.slice(8, 10)) - 1;
            counts[day] += 1;
            if (exam.userId === you) mine.add(day);
        }
        // Busy is a third of the busiest day: so it still says something with eighty people.
        const busy = Math.max(2, Math.ceil(Math.max(...counts) / 3));
        return { month, marks: counts.map((count, day): CalendarMark => (mine.has(day) ? 3 : count === 0 ? 0 : count >= busy ? 2 : 1)) };
    }, [data, members]);
    const uri = useDrawn(shown ? `kalender:${intlLocale()}:${shown.month}:${shown.marks.join('')}` : null, () =>
        pngUri(calendarPicture(monthTitle(shown!.month), weeksOf(shown!.month), shown!.marks), 4),
    );
    return uri ? <Pixel src={uri} className="h-full w-auto" /> : null;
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
