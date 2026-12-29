'use client';

import Link from '@/components/ui/Link';
import { useState, type ReactNode } from 'react';
import { Card, Pixel } from './Art';
import { TapName } from './TapName';
import { keepsakeDay } from './Bouquet';
import { formatSpan, t } from './lib/lang';
import { PLASTER, useWallUri } from './lib/muur';
import type { AppStudyWall } from './lib/vtkContract';

/** The wall a group draws together (29 December 2026). Ported from `BlokMuur.tsx` in vtk-app; the picture comes from `lib/muur.ts`. */

/** "3 min ago", "2 h ago", and from a day on the date. */
function ago(at: string, now: number): string {
    const minutes = Math.floor((now - Date.parse(at)) / 60_000);
    if (minutes < 1) return t('net', 'just now');
    if (minutes < 60) return t(`${minutes} min geleden`, `${minutes} min ago`);
    if (minutes < 24 * 60) return t(`${Math.floor(minutes / 60)} uur geleden`, `${Math.floor(minutes / 60)} h ago`);
    return keepsakeDay(at);
}

const pixelsText = (left: number) => (left === 1 ? t('Je mag nog 1 pixel zetten', 'You can still place 1 pixel') : t(`Je mag nog ${left} pixels zetten`, `You can still place ${left} pixels`));

/** How much studying the next pixel still takes. */
export const nextPixelText = (wall: AppStudyWall) =>
    t(`Studeer nog ${formatSpan(Math.max(60, wall.nextIn))} voor een nieuwe.`, `Study another ${formatSpan(Math.max(60, wall.nextIn))} for a new one.`);

/** The wall from the front, over the full width. */
export function WallImage({ wall, children }: { wall: AppStudyWall; children?: ReactNode }) {
    const uri = useWallUri(wall);
    return (
        <div className="relative w-full overflow-hidden rounded-xl" style={{ aspectRatio: `${wall.width} / ${wall.height}`, background: PLASTER }}>
            {uri ? <Pixel src={uri} className="absolute inset-0 size-full" /> : null}
            {children}
        </div>
    );
}

/** The wall on the group's page: what is on it, how many pixels you can still place, and who was there last. */
export function WallCard({ wall, href }: { wall: AppStudyWall; href: string }) {
    const [now] = useState(Date.now);
    return (
        <Card>
            <Link href={href} aria-label={t('Jullie muur openen', 'Open your wall')} className="block hover:opacity-90">
                <WallImage wall={wall} />
            </Link>
            <div className="mt-3 flex items-center gap-3">
                <div className="grid min-w-0 flex-1 gap-0.5">
                    <span className="text-body font-semibold text-fg">{wall.left > 0 ? pixelsText(wall.left) : nextPixelText(wall)}</span>
                    {wall.last ? (
                        <span className="text-small text-fg-muted">
                            <TapName name={wall.last.name} fullName={wall.last.fullName} />
                            {t(` tekende als laatste, ${ago(wall.last.at, now)}`, ` drew last, ${ago(wall.last.at, now)}`)}
                        </span>
                    ) : null}
                </div>
                {wall.left > 0 ? (
                    <Link href={href} className="vtk-button vtk-button-primary shrink-0">
                        {t('Teken', 'Draw')}
                    </Link>
                ) : null}
            </div>
        </Card>
    );
}
