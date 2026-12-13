'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { Pixel } from './Art';
import { useReducedMotion } from './Island';
import { useLoaded } from './lib/loading';
import { STATUS_GAP, loadStatus, statusBox, statusFrameMs, statusReady, statusTile, useStatusStrip, type StudyTier } from './lib/status';

/**
 * How long someone studied today, round their avatar (`lib/status.ts`). The avatar itself (`children`)
 * stays; with an avatar from the shop or a drawing the coloured tile lies exactly over it, with a figure
 * or a photo only the outside.
 *
 * The picture sticks out of the box of the avatar, above all upwards: whoever uses this leaves room
 * there. While someone is studying it moves; whoever stopped keeps their tier until the day is over, but
 * still. Ported from `StudyStatus.tsx` in vtk-app.
 */
export function StudyStatus({
    tier,
    live,
    size,
    avatar,
    drawing,
    children,
}: {
    tier: StudyTier;
    live: boolean;
    size: number;
    /** The avatar from the shop or `tekening`, as in the member; otherwise there is no tile. */
    avatar?: string | null;
    drawing?: string | null;
    children: ReactNode;
}) {
    const still = useReducedMotion();
    const loaded = useLoaded(statusReady, loadStatus, tier > 0);
    const box = loaded ? statusBox() : null;
    const moving = live && !still && tier > 0 && box !== null;
    const frames = moving ? box.frames : 1;
    const source = loaded ? statusTile(avatar, drawing) : null;
    const uri = useStatusStrip(source, tier, frames);
    const strip = useRef<HTMLDivElement>(null);

    // The frames side by side, moved on one frame at a time: steps over the whole strip.
    const ms = statusFrameMs(tier);
    useEffect(() => {
        const element = strip.current;
        if (!element || !moving || !uri || typeof element.animate !== 'function') return;
        const animation = element.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-100%)' }], {
            duration: frames * ms,
            iterations: Infinity,
            easing: `steps(${frames})`,
        });
        return () => animation.cancel();
    }, [moving, uri, frames, ms]);

    const unit = size / 20;
    return (
        <span className="relative inline-block shrink-0 align-top" style={{ width: size, height: size }}>
            {children}
            {tier > 0 && uri && box ? (
                <span
                    aria-hidden="true"
                    className="pointer-events-none absolute overflow-hidden"
                    style={{ left: -box.x * unit, top: -box.y * unit, width: box.w * unit, height: box.h * unit }}
                >
                    <div ref={strip} className="relative" style={{ width: frames * (box.w + STATUS_GAP) * unit, height: box.h * unit }}>
                        <Pixel src={uri} className="absolute inset-0 size-full" />
                    </div>
                </span>
            ) : null}
        </span>
    );
}
