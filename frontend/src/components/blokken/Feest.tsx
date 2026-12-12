'use client';

import { useState } from 'react';
import { fetchFestivity, useBlokResource } from './api';
import { useCanvas, type IslandClock } from './Island';
import { venuePoint, type PlacedVenue } from './lib/feest';
import { blokLanguage, todayInLeuven } from './lib/lang';
import { FEEST } from './lib/pixel';
import { STUDY_ISLAND_SCENES, type AppStudyFestivity } from './lib/vtkContract';

/**
 * What stands on the island today, as vtk.be says it (`/studeren/feest`): only from midnight on its first
 * day until its end, and only a scene this page can draw.
 */
export function useFestivity(): AppStudyFestivity | null {
    // The moment the page opened; an island is rarely open for hours.
    const [now] = useState(Date.now);
    const { data } = useBlokResource(`feest:${todayInLeuven()}:${blokLanguage()}`, fetchFestivity);
    const festivity = data?.festivity;
    if (!festivity || !(STUDY_ISLAND_SCENES as readonly string[]).includes(festivity.scene)) return null;
    return now >= Date.parse(festivity.from) && now < Date.parse(festivity.until) ? festivity : null;
}

/**
 * What moves by the hall on a VTK day: lasers and gold confetti at the gala, the lamps of the stand at the
 * 24 hour run at night. It lies just above the hall, so a building in front hides it, like the buildings
 * themselves. With reduced motion only the light stays, without swinging lasers and without confetti.
 * Ported from `BlokFeest.tsx` in vtk-app; drawn on one canvas.
 *
 * The places are blocks of the model in `scripts/blokken/feest.py` there.
 */

/** The floor of the halls lies on 2 blocks, like `G` in `vox.py`. */
const G = 2;
/** The three truss rings above the dance floor: middle and radius. */
const RINGS: [number, number, number][] = [
    [13, 21, 6],
    [46, 21, 6],
    [30, 26, 6],
];
const CONFETTI = 28;
/** Every nine seconds confetti falls, for half of that. */
const BURST = 9;

const chance = (seed: number) => {
    const value = Math.sin(seed * 12.9898) * 43758.5453;
    return value - Math.floor(value);
};

type Spot = { x: number; y: number; r: number };

/** Soft patches of light, like a lamp at night. */
function glows(context: CanvasRenderingContext2D, spots: Spot[], color: string, strength: number) {
    for (const spot of spots) {
        const gradient = context.createRadialGradient(spot.x, spot.y, 0, spot.x, spot.y, spot.r);
        gradient.addColorStop(0, `rgba(${color},${strength})`);
        gradient.addColorStop(1, `rgba(${color},0)`);
        context.fillStyle = gradient;
        context.beginPath();
        context.arc(spot.x, spot.y, spot.r, 0, Math.PI * 2);
        context.fill();
    }
}

export function Feest({
    venue,
    scale,
    headroom,
    width,
    height,
    night,
    still,
    clock,
}: {
    venue: PlacedVenue;
    scale: number;
    headroom: number;
    width: number;
    height: number;
    night: boolean;
    still: boolean;
    clock: IslandClock;
}) {
    const at = (x: number, y: number, z: number) => {
        const point = venuePoint(venue, x, y, z);
        return { x: point.x * scale, y: (point.y + headroom) * scale };
    };

    const draw = (context: CanvasRenderingContext2D, time: number) => {
        if (venue.scene === 'urenloop') {
            if (!night) return;
            const lamps = Array.from({ length: 14 }, (_, index) => at(4 + index * 4, 18, 37));
            const string = Array.from({ length: 19 }, (_, index) => at(3 + index * 3, 31, G + 9));
            glows(
                context,
                lamps.map((spot) => ({ ...spot, r: 9 * scale, y: spot.y + 2 * scale })),
                FEEST.lamp,
                0.45,
            );
            // Little lamps that burn brighter in turns.
            [0, Math.PI].forEach((phase, half) => {
                context.globalAlpha = still ? 0.8 : 0.5 + 0.5 * Math.max(0, Math.sin(time * 3 + phase));
                glows(
                    context,
                    string.filter((_, index) => index % 2 === half).map((spot) => ({ ...spot, r: 3.5 * scale })),
                    FEEST.slinger,
                    0.7,
                );
            });
            context.globalAlpha = 1;
            return;
        }
        if (venue.scene !== 'galabal') return;
        if (night) {
            glows(context, [{ ...at(30, 6, G + 22), r: 26 * scale }], FEEST.spot, 0.28);
            const lamps = RINGS.flatMap(([cx, cy, r]) =>
                Array.from({ length: 8 }, (_, index) => {
                    const angle = (index * Math.PI) / 4;
                    return { ...at(Math.round(cx + r * Math.cos(angle)), Math.round(cy + r * 0.9 * Math.sin(angle)), G + 25), r: 5 * scale };
                }),
            );
            glows(context, lamps, FEEST.ring, 0.4);
            // A laser out of a truss ring, swinging to and fro through the air.
            const length = 210 * scale;
            RINGS.forEach(([cx, cy], ring) => {
                const origin = at(cx, cy, G + 26);
                [0, 1, 2].forEach((beam) => {
                    const color = FEEST.lasers[(ring + beam) % FEEST.lasers.length];
                    const angle = Math.sin((still ? 0 : time) * (0.6 + 0.15 * beam) + ring * 1.7 + beam * 2.1) * 0.85;
                    context.save();
                    context.translate(origin.x, origin.y);
                    context.rotate(angle);
                    context.fillStyle = `rgba(${color},0.16)`;
                    context.fillRect(-1.5 * scale, -length, 3 * scale, length);
                    context.fillStyle = `rgba(${color},0.75)`;
                    context.fillRect(-0.4 * scale, -length, 0.8 * scale, length);
                    context.restore();
                });
            });
        }
        if (still) return;
        // A shred of gold: it falls from above the hall to the dance floor, each time at the start of a round.
        const burst = time % BURST;
        if (burst >= BURST / 2) return;
        const size = Math.max(1.5, scale);
        for (let index = 0; index < CONFETTI; index += 1) {
            const top = at(4 + chance(index * 3.1) * 52, 12 + chance(index * 5.7) * 22, G + 30);
            const fall = (6 + chance(index) * 4) * scale;
            const drop = (burst * fall) % (30 * scale);
            context.save();
            context.translate(top.x, top.y + drop);
            context.rotate(burst * 4 + index);
            context.fillStyle = FEEST.confetti[index % 3 ? 0 : 1];
            context.fillRect(0, 0, size, size * 0.6);
            context.restore();
        }
    };

    const ref = useCanvas(width, height, clock, draw);
    return <canvas ref={ref} aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ width, height, zIndex: venue.order * 2 + 1 }} />;
}
