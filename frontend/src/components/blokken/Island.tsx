'use client';

import { useEffect, useRef, useState } from 'react';
import { Pixel } from './Art';
import { t } from './lib/lang';
import { islandLayout, type Plot } from './lib/layout';
import {
    carSprite,
    cityPlan,
    loadPlans,
    plansReady,
    vanSprite,
    visitorSprite,
    walkerSprite,
    type CarHeading,
    type Heading,
    type Lane,
    type Look,
    type StreetSprite,
} from './lib/sprites';
import type { AppStudyLandmark, AppStudyVisitorKey } from './lib/vtkContract';

/**
 * The island: a city like Leuven, with a ring, crooked streets and the Dijle. Ported from
 * `BlokEiland.tsx` in vtk-app; the city plans come from `scripts/blokken/kaart.py` there.
 *
 * Everything is in blocks: `x` runs to the bottom right, `y` to the bottom left, and one block is one
 * step sideways on the picture. A building lies on layer `2 * order`, and whoever passes by on the odd
 * layer above, so they disappear behind the next building.
 *
 * The traffic moves without React: one animation frame moves every figure by setting its style, so
 * the page does not render sixty times a second. It stands still with reduced motion, and while the
 * tab is hidden the browser stops the frames itself.
 */
const CARS = 8;
const WALKERS = 7;
/** How high the road and the pavement lie (`LAND` in `kaart.py`). */
const ROAD = 3;
const PAVEMENT = 4;
/** A visitor is small; at least this many pixels to click. */
const TOUCH = 40;
const HEADINGS: Heading[] = ['x+', 'y+', 'x-', 'y-'];
const CAR_HEADINGS: CarHeading[] = ['x+', 'x+y+', 'y+', 'x-y+', 'x-', 'x-y-', 'y-', 'x+y-'];

/** The same number between 0 and 1 every time, so the traffic does not jump on a render. */
const chance = (seed: number) => {
    const value = Math.sin(seed * 12.9898) * 43758.5453;
    return value - Math.floor(value);
};

type Move = {
    key: string;
    lane: Lane;
    /** One image per direction (`HEADINGS` or `CAR_HEADINGS`), or one for every direction. */
    sprites: StreetSprite[];
    /** Blocks per second. */
    speed: number;
    /** Where it starts, from 0 to 1. */
    start: number;
    ground: number;
    walks: boolean;
    visitor?: AppStudyVisitorKey;
};

/** The city plans load the first time an island is drawn; until then a calm placeholder. */
function usePlans(): boolean {
    const [ready, setReady] = useState(plansReady);
    useEffect(() => {
        if (ready) return;
        let live = true;
        loadPlans().then(
            () => live && setReady(true),
            () => {},
        );
        return () => {
            live = false;
        };
    }, [ready]);
    return ready;
}

export function Island(props: {
    plots: Plot[];
    landmarks?: AppStudyLandmark[];
    look: Look;
    width: number;
    label: string;
    /** At least this many ordinary plots, also with fewer buildings. */
    size?: number;
    alive?: boolean;
    visitors?: AppStudyVisitorKey[];
    onVisitor?: (key: AppStudyVisitorKey) => void;
}) {
    const ready = usePlans();
    if (!ready) {
        return <div className="animate-pulse rounded-card bg-surface-muted" style={{ width: props.width, height: props.width * 0.6 }} role="img" aria-label={props.label} />;
    }
    return <LoadedIsland {...props} />;
}

function LoadedIsland({
    plots,
    landmarks = [],
    look,
    width,
    label,
    size = 0,
    alive = false,
    visitors = [],
    onVisitor,
}: {
    plots: Plot[];
    landmarks?: AppStudyLandmark[];
    look: Look;
    width: number;
    label: string;
    size?: number;
    alive?: boolean;
    visitors?: AppStudyVisitorKey[];
    onVisitor?: (key: AppStudyVisitorKey) => void;
}) {
    const { plan, ground, buildings, headroom } = islandLayout(plots, landmarks, look, size);
    const scale = width / ground.w;
    const height = (headroom + ground.h) * scale;

    // The same list as long as nothing changes, so the traffic does not restart on every render.
    const moves = movesFor(alive, plan.plots, plan.big, look.theme, look.night, visitors.join(','));

    const layer = useRef<HTMLDivElement>(null);
    const stage = { scale, left: plan.left, top: plan.top + headroom };
    useTraffic(layer, moves, stage);

    return (
        <div className="relative" style={{ width, height }}>
            <div ref={layer} className="absolute inset-0" role="img" aria-label={label}>
                <Pixel src={ground.uri} className="absolute left-0" style={{ top: headroom * scale, width, height: ground.h * scale }} />
                {buildings.map(({ key, sprite, order, left, top }) => (
                    <Pixel
                        key={key}
                        src={sprite.uri}
                        className="absolute"
                        style={{ left: left * scale, top: (top + headroom) * scale, width: sprite.w * scale, height: sprite.h * scale, zIndex: order * 2 }}
                    />
                ))}
                {moves.map((move) => (
                    <MoverShape key={move.key} move={move} stage={stage} />
                ))}
            </div>
            {/* On top of everything, or a building in front would catch the click. */}
            {onVisitor
                ? moves
                      .filter((move) => move.visitor)
                      .map((move) => (
                          <button
                              key={move.key}
                              type="button"
                              data-move={move.key}
                              data-touch=""
                              aria-label={t('Iemand bijzonders op straat', 'Someone special in the street')}
                              onClick={() => onVisitor(move.visitor!)}
                              className="absolute cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-focus"
                              style={{ width: TOUCH, height: TOUCH, left: 0, top: 0, zIndex: 100000 }}
                          />
                      ))
                : null}
        </div>
    );
}

/** Every figure in the street, kept per island so the same island gets the very same list. */
const movesMemory = new Map<string, Move[]>();

function movesFor(alive: boolean, planPlots: number, planBig: number, theme: string, night: boolean, visitorKey: string): Move[] {
    const signature = [alive, planPlots, planBig, theme, night, visitorKey].join('|');
    const kept = movesMemory.get(signature);
    if (kept) return kept;
    const look = { theme, night };
    const list: Move[] = [];
    if (!alive) {
        movesMemory.set(signature, list);
        return list;
    }
    const plan = cityPlan(planPlots, planBig);
    plan.drives.slice(0, CARS).forEach((lane, index) => {
        const pick = chance(index * 7 + 4);
        list.push({
            key: `wagen-${index}`,
            lane,
            sprites: CAR_HEADINGS.map((heading) => carSprite(pick, heading, look)),
            speed: 16 + chance(index * 7 + 5) * 8,
            start: chance(index * 7 + 6),
            ground: ROAD,
            walks: false,
        });
    });
    // Angela, the van of VTK, drives as fast as the first car and half a lane behind it: she never overtakes.
    const lead = list.find((move) => move.key === 'wagen-0');
    if (lead) {
        list.push({ ...lead, key: 'angela', sprites: CAR_HEADINGS.map((heading) => vanSprite(heading, look)), start: (lead.start + 0.5) % 1 });
    }
    plan.walks.slice(0, WALKERS).forEach((lane, index) => {
        const pick = chance(index * 11 + 51);
        list.push({
            key: `mens-${index}`,
            lane,
            sprites: HEADINGS.map((heading) => walkerSprite(pick, heading, look)),
            speed: 4 + chance(index * 11 + 52) * 2,
            start: chance(index * 11 + 53),
            ground: PAVEMENT,
            walks: true,
        });
    });
    const keys = visitorKey ? (visitorKey.split(',') as AppStudyVisitorKey[]) : [];
    keys.forEach((visitor, index) => {
        if (plan.guests.length === 0) return;
        list.push({
            key: `gast-${visitor}`,
            visitor,
            lane: plan.guests[index % plan.guests.length],
            sprites: [visitorSprite(visitor, look)],
            speed: 4,
            start: (0.35 + index / keys.length) % 1,
            ground: PAVEMENT,
            walks: visitor !== 'frietkot' && visitor !== 'merckx',
        });
    });
    movesMemory.set(signature, list);
    return list;
}

type Stage = { scale: number; left: number; top: number };

/** A figure in the street: an element at the origin with one image per direction. */
function MoverShape({ move, stage }: { move: Move; stage: Stage }) {
    const grow = Math.min(move.sprites.length > 4 ? 1.2 : 1.5, Math.max(1, 1 / stage.scale));
    const scale = stage.scale * grow;
    return (
        <div data-move={move.key} className="absolute" style={{ left: 0, top: 0, width: 0, height: 0 }}>
            {move.sprites.map((sprite, index) => {
                const width = sprite.w * scale;
                const height = sprite.h * scale;
                return (
                    <Pixel
                        key={index}
                        src={sprite.uri}
                        className="absolute"
                        style={{
                            left: -width / 2,
                            top: ((sprite.x + sprite.y) / 4) * scale - height,
                            width,
                            height,
                            opacity: move.sprites.length === 1 || index === 0 ? 1 : 0,
                        }}
                    />
                );
            })}
        </div>
    );
}

/** The length of a lane, and per part which of the `directions` directions you face then. */
function measure({ points, loop }: Lane, directions: number) {
    const count = points.length / 3;
    const parts = loop ? count : count - 1;
    let length = 0;
    const facing: number[] = [];
    const at = (index: number) => (loop ? (index + count) % count : Math.min(count - 1, Math.max(0, index))) * 3;
    for (let part = 0; part < parts; part += 1) {
        const a = at(part);
        const b = at(part + 1);
        length += Math.hypot(points[b] - points[a], points[b + 1] - points[a + 1]);
        const angle = Math.atan2(points[at(part + 2) + 1] - points[at(part - 1) + 1], points[at(part + 2)] - points[at(part - 1)]);
        const turn = (angle / (2 * Math.PI)) * directions;
        // Only turn when it is clear: otherwise it wobbles where the road lies between two directions.
        const before = facing[part - 1];
        const off = before === undefined ? 1 : Math.abs(((turn - before + directions * 1.5) % directions) - directions / 2);
        facing.push(off < 0.62 ? before : (Math.round(turn) + directions) % directions);
    }
    return { count, parts, length: Math.max(1, length), facing };
}

function useTraffic(layer: React.RefObject<HTMLDivElement | null>, moves: Move[], stage: Stage) {
    const { scale, left, top } = stage;
    // Kept over a restart (a new size, another theme), so nobody jumps back to the start.
    const clockRef = useRef(0);
    useEffect(() => {
        const root = layer.current?.parentElement;
        if (!root || moves.length === 0) return;
        const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        const figures = moves.map((move) => {
            const measured = measure(move.lane, move.sprites.length);
            const grow = Math.min(move.sprites.length > 4 ? 1.2 : 1.5, Math.max(1, 1 / scale));
            const tall = Math.max(...move.sprites.map((sprite) => sprite.h)) * scale * grow;
            const shape = root.querySelector<HTMLElement>(`[data-move="${move.key}"]:not([data-touch])`);
            const touch = root.querySelector<HTMLElement>(`[data-move="${move.key}"][data-touch]`);
            return { move, ...measured, tall, shape, touch, images: shape ? Array.from(shape.children) as HTMLElement[] : [], heading: 0 };
        });

        const place = (clock: number) => {
            for (const figure of figures) {
                const { move, count, parts, length, facing, shape, touch, images } = figure;
                const { points, loop } = move.lane;
                const run = (move.start * length + move.speed * clock) % length;
                const along = (run / length) * parts;
                const from = Math.floor(along) % parts;
                const next = (from + 1) % count;
                const rest = along - Math.floor(along);
                const x = points[from * 3] + (points[next * 3] - points[from * 3]) * rest;
                const y = points[from * 3 + 1] + (points[next * 3 + 1] - points[from * 3 + 1]) * rest;
                const hop = move.walks ? Math.abs(Math.sin(clock * 6 + move.start * 6)) : 0;
                const px = left * scale + (x - y) * scale;
                const py = (top + 1 - move.ground) * scale + ((x + y) / 2 - hop) * scale;
                const opacity = loop ? 1 : Math.min(1, Math.min(run, length - run) / 5);
                if (shape) {
                    shape.style.transform = `translate(${px}px, ${py}px)`;
                    shape.style.opacity = String(opacity);
                    shape.style.zIndex = String(points[from * 3 + 2] * 2 + 1);
                    const heading = facing[from];
                    if (images.length > 1 && heading !== figure.heading) {
                        images[figure.heading]?.style.setProperty('opacity', '0');
                        images[heading]?.style.setProperty('opacity', '1');
                        figure.heading = heading;
                    }
                }
                if (touch) touch.style.transform = `translate(${px - TOUCH / 2}px, ${py - figure.tall / 2 - TOUCH / 2}px)`;
            }
        };

        place(clockRef.current);
        if (still) return;
        let frame = 0;
        let last = performance.now();
        const tick = (now: number) => {
            clockRef.current += Math.min(100, now - last) / 1000;
            last = now;
            place(clockRef.current);
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [layer, moves, scale, left, top]);
}

/** The width an element gets from its column, for the island that draws in pixels. */
export function useWidth<T extends HTMLElement>(fallback: number): [React.RefObject<T | null>, number] {
    const ref = useRef<T>(null);
    const [width, setWidth] = useState(fallback);
    useEffect(() => {
        const element = ref.current;
        if (!element) return;
        const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    return [ref, width];
}
