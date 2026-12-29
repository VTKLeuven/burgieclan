'use client';

import Link from '@/components/ui/Link';
import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';
import { AvatarImage, BuildingImage, Coins } from './Art';
import { t } from './lib/lang';
import { STUDY_AVATARS, STUDY_BUILDINGS, type AppStudyCollection, type AppStudyOverview } from './lib/vtkContract';

/** What the tile shows as long as you built nothing yet. */
const EXAMPLES = ['hal', 'cba', 'park'];
const SHOWN_AVATARS = ['raket', 'kever', 'integraal'];

const tile = 'vtk-card flex min-w-0 flex-1 transition-colors hover:bg-surface-hover';

/** A white tile: a picture, a name and one line. */
export function Door({ href, picture, title, line }: { href: string; picture: ReactNode; title: string; line: string }) {
    return (
        <Link href={href} className={cn(tile, 'flex-col gap-2')}>
            <div className="flex h-10 items-center">{picture}</div>
            <div className="min-w-0">
                <div className="truncate text-body font-semibold text-page-title">{title}</div>
                <div className="truncate text-small text-fg-muted">{line}</div>
            </div>
        </Link>
    );
}

/** The collection and the shop side by side on Blokken; on My Leuven they are tiles (`LeuvenTiles.tsx`). */
export function ShowcaseTiles({ overview, collection }: { overview: AppStudyOverview; collection: AppStudyCollection | null }) {
    if (overview.coins === undefined) return null;
    const total = STUDY_BUILDINGS.length;
    const known = new Set<string>(STUDY_BUILDINGS.map((entry) => entry.key));
    const built = (collection?.buildings ?? [])
        .filter((entry) => entry.count > 0 && known.has(entry.key))
        .sort((a, b) => (b.firstAt ?? '').localeCompare(a.firstAt ?? ''));
    const buildings = [...built.map((entry) => entry.key), ...EXAMPLES.filter((key) => !built.some((entry) => entry.key === key))];
    const count = collection ? t(`${built.length} van ${total}`, `${built.length} of ${total}`) : t('Gebouwen', 'Buildings');
    const mine = overview.avatar && STUDY_AVATARS.some((entry) => entry.key === overview.avatar) ? [overview.avatar] : [];
    const avatars = [...mine, ...SHOWN_AVATARS.filter((key) => !mine.includes(key))].slice(0, 3);

    return (
        <div className="flex gap-3">
            <Link href="/blokken/verzameling" className={cn(tile, 'items-center gap-3 xl:gap-2 xl:px-3')}>
                <BuildingImage building={buildings[0]} width={40} />
                <div className="grid min-w-0 flex-1 gap-1">
                    <div className="truncate text-body font-semibold text-page-title">{t('Verzameling', 'Collection')}</div>
                    <div className="truncate text-small text-fg-muted">{count}</div>
                </div>
            </Link>
            <Link href="/blokken/winkel" className={cn(tile, 'items-center gap-3 xl:gap-2 xl:px-3')}>
                <AvatarImage avatar={avatars[0]} size={36} />
                <div className="grid min-w-0 flex-1 gap-1">
                    <div className="truncate text-body font-semibold text-page-title">{t('Winkel', 'Shop')}</div>
                    <Coins amount={overview.coins} size={20} />
                </div>
            </Link>
        </div>
    );
}
