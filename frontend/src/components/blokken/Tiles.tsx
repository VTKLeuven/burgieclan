'use client';

import Link from '@/components/ui/Link';
import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';
import { AvatarImage, BuildingImage, Coins, ProgressBar } from './Art';
import { flowersText, PotView } from './Bouquet';
import { DrawingImage } from './Figure';
import { t } from './lib/lang';
import { PIXEL } from './lib/pixel';
import { STUDY_AVATARS, STUDY_BUILDINGS, type AppStudyCollection, type AppStudyKeepsake, type AppStudyOverview } from './lib/vtkContract';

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

/** The collection and the shop side by side: low on Blokken, large on My Leuven. */
export function ShowcaseTiles({ overview, collection, large = false }: { overview: AppStudyOverview; collection: AppStudyCollection | null; large?: boolean }) {
    if (overview.coins === undefined) return null;
    const total = STUDY_BUILDINGS.length;
    const known = new Set<string>(STUDY_BUILDINGS.map((entry) => entry.key));
    const built = (collection?.buildings ?? [])
        .filter((entry) => entry.count > 0 && known.has(entry.key))
        .sort((a, b) => (b.firstAt ?? '').localeCompare(a.firstAt ?? ''));
    const buildings = [...built.map((entry) => entry.key), ...EXAMPLES.filter((key) => !built.some((entry) => entry.key === key))];
    const count = collection ? t(`${built.length} van ${total}`, `${built.length} of ${total}`) : t('Gebouwen', 'Buildings');
    const medals = collection?.achievements ?? [];
    const medalsDone = medals.filter((entry) => entry.achievedAt).length;
    const mine = overview.avatar && STUDY_AVATARS.some((entry) => entry.key === overview.avatar) ? [overview.avatar] : [];
    const avatars = [...mine, ...SHOWN_AVATARS.filter((key) => !mine.includes(key))].slice(0, 3);

    return (
        <div className="flex gap-3">
            <Link href="/blokken/verzameling" className={cn(tile, large ? 'flex-col gap-2' : 'items-center gap-3 xl:gap-2 xl:px-3')}>
                {large ? (
                    <div className="flex h-28 items-center justify-center overflow-hidden">
                        <BuildingImage building={buildings[0]} width={104} />
                    </div>
                ) : (
                    <BuildingImage building={buildings[0]} width={40} />
                )}
                <div className="grid min-w-0 flex-1 gap-1">
                    <div className="truncate text-body font-semibold text-page-title">{t('Verzameling', 'Collection')}</div>
                    <div className="truncate text-small text-fg-muted">{large && collection ? t(`${count} gebouwen`, `${count} buildings`) : count}</div>
                    {large ? (
                        <>
                            <ProgressBar share={built.length / total} />
                            {medals.length > 0 ? (
                                <div className="truncate text-small text-fg-muted">{t(`${medalsDone} van ${medals.length} prestaties`, `${medalsDone} of ${medals.length} achievements`)}</div>
                            ) : null}
                        </>
                    ) : null}
                </div>
            </Link>
            <Link href="/blokken/winkel" className={cn(tile, large ? 'flex-col gap-2' : 'items-center gap-3 xl:gap-2 xl:px-3')}>
                {large ? (
                    <div className="flex h-28 flex-wrap items-center justify-center gap-2">
                        {avatars.map((key) => (
                            <AvatarImage key={key} avatar={key} size={44} />
                        ))}
                    </div>
                ) : (
                    <AvatarImage avatar={avatars[0]} size={36} />
                )}
                <div className="grid min-w-0 flex-1 gap-1">
                    <div className="truncate text-body font-semibold text-page-title">{t('Winkel', 'Shop')}</div>
                    {large ? <div className="truncate text-small text-fg-muted">{t("Avatars en thema's", 'Avatars and themes')}</div> : null}
                    <Coins amount={overview.coins} size={20} />
                </div>
            </Link>
        </div>
    );
}

/** What others left on your island: the scrapbook and the bouquet side by side on My Leuven. Without either, nothing. */
export function KeepsakeTiles({ notes }: { notes: AppStudyKeepsake[] }) {
    const flowers = notes.filter((note) => note.kind === 'bloem');
    const drawings = notes.filter((note) => note.kind === 'tekening' && note.drawing);
    const words = notes.filter((note) => note.kind === 'briefje');
    if (notes.length === 0) return null;
    const paperText = [
        drawings.length > 0 ? (drawings.length === 1 ? t('1 tekening', '1 drawing') : t(`${drawings.length} tekeningen`, `${drawings.length} drawings`)) : null,
        words.length > 0 ? (words.length === 1 ? t('1 briefje', '1 note') : t(`${words.length} briefjes`, `${words.length} notes`)) : null,
    ]
        .filter(Boolean)
        .join(', ');
    return (
        <div className="flex gap-3">
            {drawings.length + words.length > 0 ? (
                <Link href="/blokken/plakboek" className={cn(tile, 'flex-col gap-2')}>
                    <div className="flex h-28 items-center justify-center overflow-hidden">
                        {drawings.slice(0, 2).map((note, index) => (
                            <span key={note.id} className={index === 0 ? 'translate-x-1.5 -rotate-6' : '-translate-x-1.5 translate-y-2 rotate-6'}>
                                <DrawingImage drawing={note.drawing!} size={70} radius={8} />
                            </span>
                        ))}
                        {drawings.length < 2 && words.length > 0 ? (
                            <span
                                className={cn('flex min-h-16 w-18 items-center rounded-md p-2 text-[11px] leading-tight font-medium', drawings.length > 0 && '-translate-x-1.5 translate-y-2 rotate-6')}
                                style={{ background: PIXEL.tiles.yellow, color: PIXEL.navy }}
                            >
                                <span className="line-clamp-3">{words[0].text}</span>
                            </span>
                        ) : null}
                    </div>
                    <div className="min-w-0">
                        <div className="truncate text-body font-semibold text-page-title">{t('Plakboek', 'Scrapbook')}</div>
                        <div className="text-small text-fg-muted">{paperText}</div>
                    </div>
                </Link>
            ) : null}
            {flowers.length > 0 ? (
                <Link href="/blokken/boeket" className={cn(tile, 'flex-col gap-2')}>
                    <div className="flex h-28 items-center justify-center">
                        <PotView flowers={flowers} seed="boeket" width={90} />
                    </div>
                    <div className="min-w-0">
                        <div className="truncate text-body font-semibold text-page-title">{t('Boeket', 'Bouquet')}</div>
                        <div className="truncate text-small text-fg-muted">{flowersText(flowers.length)}</div>
                    </div>
                </Link>
            ) : null}
        </div>
    );
}
