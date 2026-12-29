'use client';

import Link from '@/components/ui/Link';
import { cn } from '@/lib/utils';
import { Children, isValidElement, type ReactNode } from 'react';
import { fetchStudyCollection, fetchStudyKeepsakes, KEEPSAKES_KEY, useBlokResource } from './api';
import { AvatarImage, BuildingImage, LandmarkImage } from './Art';
import { useBlokken } from './BlokkenShell';
import { PotView } from './Bouquet';
import { DrawingImage } from './Figure';
import { canChooseLandmark, currentLandmark } from './Landmark';
import { Name, Picture, PICTURE, tile } from './Tile';
import { themeToday } from './lib/kerst';
import { t } from './lib/lang';
import { PIXEL } from './lib/pixel';
import { STUDY_AVATARS, STUDY_BUILDINGS, type AppStudyKeepsake, type AppStudyOverview } from './lib/vtkContract';

/** What a tile shows as long as you have nothing yourself. */
const EXAMPLE_BUILDING = 'hal';
const SHOWN_AVATARS = ['raket', 'kever', 'integraal'];

/**
 * Next to your island on My Leuven (29 December 2026): your statistics, your landmark, your collection, the shop, and
 * what others left, as tiles like on the page of a group. Ported from `LeuvenTegels.tsx` in vtk-app.
 */
export function LeuvenTiles() {
    const { overview } = useBlokken();
    const { data: collection } = useBlokResource('verzameling', fetchStudyCollection);
    const { data: kept } = useBlokResource(KEEPSAKES_KEY, fetchStudyKeepsakes);
    const notes = kept?.notes ?? [];
    const flowers = notes.filter((note) => note.kind === 'bloem');
    const papers = notes.filter((note) => note.kind !== 'bloem');
    const landmark = currentLandmark(overview);
    // None chosen yet: then one you can build, the way it will be.
    const candidate = overview.landmarks?.find((entry) => !entry.completed);
    const shownLandmark = landmark ?? (candidate ? { ...candidate, completed: true } : null);
    const hasShop = overview.coins !== undefined;
    const known = new Set<string>(STUDY_BUILDINGS.map((entry) => entry.key));
    const newest = (collection?.buildings ?? [])
        .filter((entry) => entry.count > 0 && known.has(entry.key))
        .sort((a, b) => (b.firstAt ?? '').localeCompare(a.firstAt ?? ''))[0];
    const mine = overview.avatar && STUDY_AVATARS.some((entry) => entry.key === overview.avatar) ? [overview.avatar] : [];
    const avatars = [...mine, ...SHOWN_AVATARS.filter((key) => !mine.includes(key))].slice(0, 3);

    return (
        <Grid>
            <Tile href="/blokken/statistieken" title={t('Statistieken', 'Statistics')}>
                <WeekPicture week={overview.week} />
            </Tile>
            {shownLandmark && (landmark || canChooseLandmark(overview)) ? (
                <Tile href="/blokken/leuven/bouwwerk" title={t('Bouwwerk', 'Landmark')}>
                    <span className={landmark ? undefined : 'opacity-55'}>
                        <LandmarkImage landmark={shownLandmark} look={{ theme: themeToday(overview.theme), night: false }} width={132} />
                    </span>
                </Tile>
            ) : null}
            {hasShop ? (
                <Tile href="/blokken/verzameling" title={t('Verzameling', 'Collection')}>
                    <BuildingImage building={newest?.key ?? EXAMPLE_BUILDING} width={112} />
                </Tile>
            ) : null}
            {hasShop ? (
                <Tile href="/blokken/winkel" title={t('Winkel', 'Shop')}>
                    <span className="flex gap-1.5">
                        {avatars.map((key) => (
                            <AvatarImage key={key} avatar={key} size={40} />
                        ))}
                    </span>
                </Tile>
            ) : null}
            {papers.length > 0 ? (
                <Tile href="/blokken/plakboek" title={t('Plakboek', 'Scrapbook')}>
                    <PapersPicture papers={papers} />
                </Tile>
            ) : null}
            {flowers.length > 0 ? (
                <Tile href="/blokken/boeket" title={t('Boeket', 'Bouquet')}>
                    <PotView flowers={flowers} seed="boeket" width={88} />
                </Tile>
            ) : null}
        </Grid>
    );
}

/** Two tiles side by side; a last one on its own fills the row. */
function Grid({ children }: { children: ReactNode }) {
    const count = Children.toArray(children).filter(isValidElement).length;
    return <div className={cn('grid grid-cols-2 gap-3', count % 2 === 1 && '[&>*:last-child]:col-span-2')}>{children}</div>;
}

function Tile({ href, title, children }: { href: string; title: string; children: ReactNode }) {
    return (
        <Link href={href} className={tile}>
            <Picture>{children}</Picture>
            <Name>{title}</Name>
        </Link>
    );
}

/** Your last seven days as bars: yellow where you reached your goal. */
function WeekPicture({ week }: { week: AppStudyOverview['week'] }) {
    const best = Math.max(1, ...week.map((day) => day.seconds));
    return (
        <span className="flex gap-[7px]" style={{ height: PICTURE - 44 }}>
            {week.map((day) => (
                <span key={day.date} className="flex h-full w-[11px] flex-col justify-end overflow-hidden rounded-[5px] bg-surface">
                    <span className={cn('block rounded-[5px]', day.goalMet ? 'bg-vtk-yellow' : 'bg-primary')} style={{ height: `${Math.round((day.seconds / best) * 100)}%` }} />
                </span>
            ))}
        </span>
    );
}

/** Your last two drawings, or a note when there are not two. */
function PapersPicture({ papers }: { papers: AppStudyKeepsake[] }) {
    const drawings = papers.filter((note) => note.kind === 'tekening' && note.drawing).slice(0, 2);
    const note = papers.find((entry) => entry.text);
    return (
        <span className="flex items-center justify-center">
            {drawings.map((entry, index) => (
                <span key={entry.id} className={index === 0 ? 'translate-x-1.5 -rotate-6' : '-translate-x-1.5 translate-y-2 rotate-6'}>
                    <DrawingImage drawing={entry.drawing!} size={68} radius={8} />
                </span>
            ))}
            {drawings.length < 2 && note ? (
                <span
                    className={cn('flex min-h-16 w-18 items-center rounded-md p-2 text-[11px] leading-tight font-medium', drawings.length > 0 && '-translate-x-1.5 translate-y-2 rotate-6')}
                    style={{ background: PIXEL.tiles.yellow, color: PIXEL.navy }}
                >
                    <span className="line-clamp-3">{note.text}</span>
                </span>
            ) : null}
        </span>
    );
}
