'use client';

import type { ReactNode } from 'react';
import { Pixel } from './Art';
import { formatSpan, t } from './lib/lang';
import { PLASTER, useWallUri } from './lib/muur';
import type { AppStudyWall } from './lib/vtkContract';

/** The wall a group draws together (29 December 2026). Ported from `BlokMuur.tsx` in vtk-app; the picture comes from `lib/muur.ts`. */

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
