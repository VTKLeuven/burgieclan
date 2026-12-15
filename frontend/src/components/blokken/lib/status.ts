'use client';

import { useEffect, useState } from 'react';
import { PALETTE as DRAWING_PALETTE, colorAt } from './avatar/drawing';
import { pngUri } from './avatar/png';
import { queueDrawing } from './avatar/render';
import { lazyJson } from './loading';
import { isStudyDrawing } from './vtkContract';

/**
 * How long someone studied today, round their avatar (December 2026, direction A "Fire" of the app). Six
 * tiers: a spark (2h), focus lines (4h), rising sparks (6h), navy with little flames along the side (8h),
 * flames above (10h) and the tile on fire (12h). Ported from `src/blokken/status.ts` in vtk-app.
 *
 * `scripts/blokken/status.py` there draws what is the same for every avatar (`status.json`, copied by
 * `npm run blokken:sync` and only fetched once someone has a tier): the borders, the fire and the sparks
 * round the tile, and the mask of the focus lines. Here the avatar itself comes in: what is background and
 * what is figure, you read from its pixels (the corner pixel is the background). Round a figure or a photo
 * there is no tile to colour; then only the outside goes over it.
 *
 * The picture is `w` by `h` pixels with the tile of 20 at (`x`, `y`): it sticks out left, right, below and
 * above all above the avatar. The fire stays within `y` pixels above it, which in the leaderboard falls
 * within the room between two rows.
 */

/** The pictures in `status.json`, named after the hour at which they came until 15 December 2026. */
export const STUDY_STATUS_TIERS = [2, 4, 6, 8, 10, 12] as const;
export type StudyTier = 0 | (typeof STUDY_STATUS_TIERS)[number];

/**
 * From how many hours today which picture. Until 15 December 2026 that was one every two hours up to
 * 12; that was too far to reach. Now every picture moved up two hours (the one of 4 at 2, ..., the tile
 * on fire at 10) and the spark of 2 hours is no longer shown. As `STUDY_STATUS_STEPS` in vtk-app.
 */
const STUDY_STATUS_STEPS: readonly (readonly [hours: number, tier: StudyTier])[] = [
    [2, 4],
    [4, 6],
    [6, 8],
    [8, 10],
    [10, 12],
];

/** The tier at this many seconds today: nothing up to 2 hours, then a tier every two hours. */
export function studyTier(seconds: number): StudyTier {
    let tier: StudyTier = 0;
    for (const [hours, step] of STUDY_STATUS_STEPS) if (seconds >= hours * 3600) tier = step;
    return tier;
}

/** The hour at which a tier starts, for what you say about it ("over 10 hours today"). */
export function studyTierHours(tier: StudyTier): number {
    return STUDY_STATUS_STEPS.find(([, step]) => step === tier)?.[0] ?? tier;
}

type StatusData = {
    w: number;
    h: number;
    x: number;
    y: number;
    tile: number;
    frames: number;
    palette: string[];
    outer: Record<string, string[]>;
    focus: string[];
    avatars: Record<string, { p: string[]; d: string }>;
};

const file = lazyJson<StatusData>('/images/blokken/status.json');
export const statusReady = (): boolean => file.get() !== null;
export const loadStatus = (): Promise<StatusData> => file.load();

/** The sizes of the picture; `null` until `status.json` is loaded. */
export function statusBox(): { w: number; h: number; x: number; y: number; frames: number } | null {
    const data = file.get();
    return data ? { w: data.w, h: data.h, x: data.x, y: data.y, frames: data.frames } : null;
}

/** Empty columns between two pictures, so half a pixel off does not show the next one. */
export const STATUS_GAP = 2;

/** How fast it moves: the sparks calmly, the fire faster. */
export const statusFrameMs = (tier: StudyTier) => (tier >= 8 ? 100 : 200);

/** The pixels of a tile: rgb, 20 by 20, row after row. */
type Tile = Uint8Array;

const hex = (color: string) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));

const tiles = new Map<string, Tile>();

/** The tile of an avatar from the shop or of a drawing; `null` for a figure or a photo. */
export function statusTile(avatar: string | null | undefined, drawing: string | null | undefined): { key: string; tile: Tile } | null {
    const data = file.get();
    if (!data) return null;
    const T = data.tile;
    const key = avatar && data.avatars[avatar] ? `a:${avatar}` : isStudyDrawing(drawing) ? `d:${drawing}` : null;
    if (!key) return null;
    let tile = tiles.get(key);
    if (!tile) {
        tile = new Uint8Array(T * T * 3);
        if (key.startsWith('a:')) {
            const { p, d } = data.avatars[avatar!];
            const colors = p.map(hex);
            for (let i = 0; i < T * T; i++) tile.set(colors[parseInt(d[i], 36)], i * 3);
        } else {
            const colors = DRAWING_PALETTE.map(hex);
            for (let i = 0; i < T * T; i++) tile.set(colors[colorAt(drawing!, i)], i * 3);
        }
        if (tiles.size > 120) tiles.clear();
        tiles.set(key, tile);
    }
    return { key, tile };
}

// The same colours as `status.py`.
const NAVY = [14, 26, 54];
const NAVY2 = [36, 53, 95];
const LIFT = [52, 70, 118];
const LIFT2 = [78, 98, 152];
const YELLOW = [255, 210, 63];
const HOT = [255, 244, 190];
const ORANGE = [240, 122, 34];

const mix = (a: number[], b: number[], t: number) => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t));

/** The corner of the tile, as the rounded avatar: a radius of 5 on 20. */
const R = 5;
const masks = new Map<number, boolean[]>();
function maskOf(T: number): boolean[] {
    let mask = masks.get(T);
    if (!mask) {
        mask = Array.from({ length: T * T }, (_, i) => {
            const x = i % T;
            const y = Math.floor(i / T);
            const corners: [number, number, boolean, boolean][] = [
                [R, R, x < R, y < R],
                [T - R, R, x >= T - R, y < R],
                [R, T - R, x < R, y >= T - R],
                [T - R, T - R, x >= T - R, y >= T - R],
            ];
            for (const [cx, cy, qx, qy] of corners) if (qx && qy) return (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= R * R + 0.5;
            return true;
        });
        masks.set(T, mask);
    }
    return mask;
}

/** The tile in this tier: the background coloured, the figure as it is. */
function tileFrame(data: StatusData, tile: Tile, tier: StudyTier, frame: number): (number[] | null)[] {
    const T = data.tile;
    const MASK = maskOf(T);
    const bg = [tile[0], tile[1], tile[2]];
    const isFig = (i: number) => tile[i * 3] !== bg[0] || tile[i * 3 + 1] !== bg[1] || tile[i * 3 + 2] !== bg[2];
    const fig = Array.from({ length: T * T }, (_, i) => isFig(i));
    const near = (i: number) => {
        const x = i % T;
        return (x > 0 && fig[i - 1]) || (x < T - 1 && fig[i + 1]) || (i >= T && fig[i - T]) || (i < T * (T - 1) && fig[i + T]);
    };
    // A figure that is navy itself disappears in navy: that one gets a lighter ground.
    let figCount = 0;
    let darkCount = 0;
    for (let i = 0; i < T * T; i++) {
        if (!fig[i]) continue;
        figCount++;
        const d = (tile[i * 3] - NAVY[0]) ** 2 + (tile[i * 3 + 1] - NAVY[1]) ** 2 + (tile[i * 3 + 2] - NAVY[2]) ** 2;
        if (d < 70 * 70) darkCount++;
    }
    const dark = darkCount > 0.3 * Math.max(1, figCount);
    const [base, line] = dark ? [LIFT, LIFT2] : [NAVY, NAVY2];
    const focusMasks = data.focus;
    const focus = focusMasks[frame % focusMasks.length];
    const out: (number[] | null)[] = new Array(T * T).fill(null);
    for (let i = 0; i < T * T; i++) {
        if (!MASK[i]) continue;
        let c = [tile[i * 3], tile[i * 3 + 1], tile[i * 3 + 2]];
        if (!fig[i]) {
            const on = focus[i] === '1';
            if (tier === 4 && on) c = mix(c, NAVY, 0.2);
            else if (tier === 6 && on) c = mix(c, ORANGE, 0.45);
            else if (tier >= 8) c = near(i) ? (tier === 8 ? YELLOW : HOT) : on ? line : base;
        }
        out[i] = c;
    }
    return out;
}

/**
 * The pictures side by side, with `STATUS_GAP` empty columns between them. Without a tile the middle stays
 * empty, so the figure or photo underneath shows through.
 */
function composeStrip(data: StatusData, tile: Tile | null, tier: StudyTier, frames: number) {
    const T = data.tile;
    const MASK = maskOf(T);
    const palette = data.palette.map(hex);
    const step = data.w + STATUS_GAP;
    const w = step * frames;
    const h = data.h;
    const d = new Uint8ClampedArray(w * h * 4);
    const layers = data.outer[String(tier)];
    for (let f = 0; f < frames; f++) {
        const layer = layers[f];
        const inner = tile ? tileFrame(data, tile, tier, f) : null;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < data.w; x++) {
                let c: number[] | null = null;
                const tx = x - data.x;
                const ty = y - data.y;
                if (inner && tx >= 0 && ty >= 0 && tx < T && ty < T && MASK[ty * T + tx]) c = inner[ty * T + tx];
                else {
                    const char = layer[y * data.w + x];
                    if (char !== '.') c = palette[parseInt(char, 36)];
                }
                if (!c) continue;
                const at = (y * w + f * step + x) * 4;
                d[at] = c[0];
                d[at + 1] = c[1];
                d[at + 2] = c[2];
                d[at + 3] = 255;
            }
        }
    }
    return { w, h, d };
}

const strips = new Map<string, string>();

/**
 * The status as a PNG (every picture side by side, or only the first for whoever stands still), once it
 * is drawn. One PNG pixel per pixel: the browser enlarges it sharply (`image-rendering: pixelated`).
 */
export function useStatusStrip(source: { key: string; tile: Tile } | null, tier: StudyTier, frames: number): string | null {
    const loaded = statusReady();
    const key = tier && loaded ? `${source?.key ?? '-'}:${tier}:${frames}` : '';
    const [, setTick] = useState(0);
    const ready = key ? (strips.get(key) ?? null) : null;
    useEffect(() => {
        const data = file.get();
        if (!key || !data || strips.has(key)) return;
        let alive = true;
        queueDrawing(
            `status:${key}`,
            () => {
                if (strips.has(key)) return;
                if (strips.size > 150) strips.delete(strips.keys().next().value as string);
                strips.set(key, pngUri(composeStrip(data, source?.tile ?? null, tier, frames)));
            },
            () => {
                if (alive) setTick((n) => n + 1);
            },
        );
        return () => {
            alive = false;
        };
        // `key` says everything about the tile, the tier and the frames.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
    return ready;
}
