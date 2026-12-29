'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { Pixel } from './Art';
import { Feest } from './Feest';
import { EveningFireworks, FIREWORK_SKY } from './EveningFireworks';
import { Fireworks, Glow } from './Fireworks';
import { Kerstman, SleighShadow, BUBBLE_ROOM, type Sky } from './Kerstman';
import { useMiniWalker } from './lib/avatar/render';
import { AVATARS } from './lib/avatars';
import { buildingName } from './lib/buildings';
import { feestReady, guestSprites, loadFeest, placeVenue, runnerKinds, runnerSprites } from './lib/feest';
import { flightOf, isChristmas, skyFor, sleighPixel } from './lib/kerst';
import { blokLanguage, t } from './lib/lang';
import { islandLayout, placedAt, type Placed, type Plot } from './lib/layout';
import { useLoaded } from './lib/loading';
import { onWall, placeWall, type IslandWall } from './lib/muur';
import { useNewYear as useMidnight } from './lib/nieuwjaar';
import { useNewYear } from './lib/oudjaar';
import { PIXEL } from './lib/pixel';
import {
    carSprite,
    cityPlan as cityPlanOf,
    duskOf,
    figureSprite,
    flowerSprite,
    loadPlans,
    lookAt,
    plansReady,
    vanSprite,
    visitorSprite,
    walkerSprite,
    type CarHeading,
    type FigureKey,
    type Heading,
    type Lane,
    type Look,
    type StreetSprite,
} from './lib/sprites';
import type { AppStudyFestivity, AppStudyLandmark, AppStudyLook, AppStudyVisitorKey } from './lib/vtkContract';

/**
 * The island: a city like Leuven, with a ring, crooked streets and the Dijle. Ported from
 * `BlokEiland.tsx` in vtk-app; the city plans come from `scripts/blokken/kaart.py` there.
 *
 * Everything is in blocks: `x` runs to the bottom right, `y` to the bottom left, and one block is one
 * step sideways on the picture. A building lies on layer `2 * order`, and whoever passes by on the odd
 * layer above, so they disappear behind the next building.
 *
 * Also as in the app: on a VTK day the hall of that event stands on the front free plot with its people
 * in the street (`lib/feest.ts`, `Feest.tsx`), on Christmas Day Santa flies over (`Kerstman.tsx`), the
 * birds of a group stand on their roofs and what a group member left stands in front of a building
 * (`figures`), a finished landmark gets a parade for a day, a click on a building says which it is
 * (`onPlot`), the wall of a group stands on a free plot (`mural`), there are fireworks around New Year
 * (`EveningFireworks.tsx`, `Fireworks.tsx`), and your figure walks along, on a group's island also a few members (`people`, at most
 * five, December 2026).
 *
 * The traffic moves without React: one animation frame (`useClock`) moves every figure by setting its
 * style, so the page does not render sixty times a second. It stands still with reduced motion, and while
 * the tab is hidden the browser stops the frames itself.
 */
const CARS = 8;
const WALKERS = 7;
/** On the day of the 24 hour run this many runners run on every ring, instead of the cars. */
const RUNNERS = 4;
/** Figures that walk along (you, and a few group members or friends, `lib/stroll.ts`): more makes the island heavy. */
const PEOPLE = 5;
/** How high the road and the pavement lie (`LAND` in `kaart.py`). */
const ROAD = 3;
const PAVEMENT = 4;
/** A visitor is small; at least this many pixels to click. */
const TOUCH = 40;
const HEADINGS: Heading[] = ['x+', 'y+', 'x-', 'y-'];
const CAR_HEADINGS: CarHeading[] = ['x+', 'x+y+', 'y+', 'x-y+', 'x-', 'x-y-', 'y-', 'x+y-'];
/** This dark (from 0 to 1) it has to be for fireworks. */
const FIREWORKS_FROM = 0.7;
/** On New Year's Eve this much more sky, as a share of the width, for the show at midnight (`Fireworks.tsx`). */
const FIREWORKS_ROOM = 0.32;
/** A pixel of the fireworks is never larger than this on your screen, in CSS pixels. */
const FIREWORKS_PIXEL = 4;
/** Full screen the island is drawn larger and shown `fit` as big, in a window this high (`IslandViewer.tsx`). */
export const IslandViewerContext = createContext<{ fit: number; height: number } | null>(null);
/** Up to this many buildings the city lights up with a burst. */
const LIT_BUILDINGS = 60;
/** At most this many avatars walk along in the parade; more becomes a queue. */
const PARADE_AVATARS = 12;
/** This many blocks outside the plot the parade walks, on the pavement around it. */
const PARADE_MARGIN = 4;
/** Where on the pavement in front of a plot of 60 by 36: a share of the edge from the front corner to the left one. */
const FRONT_SLOTS = [0.22, 0.42, 0.62, 0.8];
/** Where the second, third and fourth bird stand on a roof, in blocks next to the first. */
const ROOF_SLOTS: [number, number][] = [
    [0, 0],
    [10, -2],
    [-10, -2],
    [0, -6],
];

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
    /** Two images per direction, in turns: first the one `HEADINGS`, then the other. For whoever runs. */
    steps?: boolean;
    /** An avatar as a little flag above the head, in the parade. */
    badge?: string;
    visitor?: AppStudyVisitorKey;
};

/**
 * Something that stands by a building: the rooster or the owl on the roof, or what a group member left in
 * front of the door. `plot` is the key of the plot; when that is not (or no longer) there, it falls away.
 * `slot` puts a few next to each other. `flower`: which of the sixteen flowers, only with `figure: 'bloem'`.
 */
export type IslandFigure = { key: string; plot: string; figure: FigureKey; spot: 'roof' | 'front'; slot?: number; flower?: number | null };

/** Someone who walks over the island with their figure (`FigureWalker`). */
export type IslandPerson = { key: string; look: AppStudyLook };

/** The wall a group draws together, as it stands on their island; a click opens it. */
export type IslandMural = { image: IslandWall; onClick?: () => void };

/** A city's clock: seconds since it started moving. Whoever draws something that moves, listens. */
export type IslandClock = { now: () => number; listen: (draw: (clock: number) => void) => () => void };

const MOTION = '(prefers-reduced-motion: reduce)';
const listenMotion = (change: () => void) => {
    const query = window.matchMedia(MOTION);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
};

/** Whether the visitor asked for less motion; on the server, as if not. */
export function useReducedMotion(): boolean {
    return useSyncExternalStore(
        listenMotion,
        () => window.matchMedia(MOTION).matches,
        () => false,
    );
}

/** One animation frame for the whole island; kept over a restart, so nobody jumps back to the start. */
export function useClock(running: boolean): IslandClock {
    const time = useRef(0);
    const listeners = useRef(new Set<(clock: number) => void>());
    const clock = useMemo<IslandClock>(
        () => ({
            now: () => time.current,
            listen: (draw) => {
                listeners.current.add(draw);
                draw(time.current);
                return () => {
                    listeners.current.delete(draw);
                };
            },
        }),
        [],
    );
    useEffect(() => {
        if (!running) return;
        let frame = 0;
        let last = performance.now();
        const tick = (now: number) => {
            time.current += Math.min(100, now - last) / 1000;
            last = now;
            for (const draw of listeners.current) draw(time.current);
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [running]);
    return clock;
}

/** The address of an event on vtk.be, in the language of the page. */
function eventHref(festivity: AppStudyFestivity): string {
    return `https://vtk.be/${blokLanguage() === 'en' ? 'en/' : ''}kalender/${encodeURIComponent(festivity.slug || festivity.eventId)}`;
}

type IslandProps = {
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
    figures?: IslandFigure[];
    festivity?: AppStudyFestivity | null;
    /** A click on a building, with the key of its plot (the id of the build, or the landmark). */
    onPlot?: (key: string) => void;
    /** A landmark that was just finished: your avatars and visitors walk around it for a day (`AppStudyCity.parade`). */
    parade?: { landmark: string; avatars: string[]; visitors: AppStudyVisitorKey[] } | null;
    /** Figures that walk along (`FigureWalker`), with two steps on the pavement. */
    /** Every index is a street of its own; `null` is an empty place, so nobody jumps when another goes in. */
    people?: (IslandPerson | null)[];
    mural?: IslandMural | null;
};

export function Island(props: IslandProps) {
    const plans = useLoaded(plansReady, loadPlans);
    // A VTK day only stands there once its drawings are in; until then the ordinary city.
    const feest = useLoaded(feestReady, loadFeest, Boolean(props.festivity));
    if (!plans) {
        return <div className="animate-pulse rounded-card bg-surface-muted" style={{ width: props.width, height: props.width * 0.6 }} role="img" aria-label={props.label} />;
    }
    return <LoadedIsland {...props} festivity={feest ? props.festivity : null} />;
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
    figures = [],
    festivity = null,
    onPlot,
    parade = null,
    people = [],
    mural = null,
}: IslandProps) {
    const still = useReducedMotion();

    // The hall of a VTK day and the wall of a group each get a plot; without a free one the city becomes bigger.
    let layout = islandLayout(plots, landmarks, look, size);
    const spare = Number(Boolean(festivity)) + Number(Boolean(mural));
    if (spare > 0 && layout.plan.plots < plots.length + spare) layout = islandLayout(plots, landmarks, look, plots.length + spare);
    const { plan, ground, buildings, headroom: room } = layout;
    const venue = festivity ? placeVenue(layout, plots.length, festivity.scene, look) : null;
    const wall = mural ? placeWall(layout, plots.length, venue ? 1 : 0, mural.image) : null;
    const scene = venue?.scene ?? null;
    // Fireworks on New Year's Eve and all of 1 January, above every city, once it is dark (`EveningFireworks.tsx`).
    const newYear = useNewYear();
    const evening = alive && duskOf(look) >= FIREWORKS_FROM ? newYear : null;
    const scale = width / ground.w;
    // On Christmas Day Santa flies over every city with traffic, and it gets a bit more sky.
    const christmas = alive && isChristmas();
    const flight = christmas ? flightOf(plan) : null;
    const grow = Math.min(1.5, Math.max(1, 1 / scale));
    const placed = placeFigures(figures, buildings, look, grow);
    const headroom = Math.max(
        room,
        ...placed.map((figure) => -figure.top),
        venue ? -venue.top : 0,
        wall ? -wall.top : 0,
        evening ? FIREWORK_SKY * ground.w : 0,
        flight ? skyFor(flight, plan, sleighPixel(scale, grow) / scale) + BUBBLE_ROOM / scale : 0,
    );
    const height = (headroom + ground.h) * scale;
    // From a minute before to half an hour after midnight the show (`Fireworks.tsx`) takes over in that same sky,
    // so nothing jumps when one goes over into the other. Also when this page was already open.
    const midnight = useMidnight();
    const fireworks = alive && midnight.phase !== 'off';
    // The sky and the pixels follow the height too: on a wide screen it fell out of view, in coarse blocks.
    // Full screen, `IslandViewer` fits the city and its sky together in the window.
    const viewer = useContext(IslandViewerContext);
    const extra = fireworks && !evening ? Math.min(width * FIREWORKS_ROOM, viewer ? Infinity : window.innerHeight * 0.3) : 0;
    const shown = viewer ? Math.min(viewer.fit, viewer.height / (extra + height)) : 1;
    const lit = fireworks && !still && plots.length <= LIT_BUILDINGS ? islandLayout(plots, landmarks, lookAt(look.theme, 0), plan.plots) : null;

    // The same list as long as nothing changes, so the traffic does not restart on every render.
    const plaza = alive && parade ? buildings.find((building) => building.key === parade.landmark) : undefined;
    const moves = movesFor({
        alive,
        planPlots: plan.plots,
        planBig: plan.big,
        theme: look.theme,
        night: look.night,
        dusk: look.dusk ?? -1,
        visitors: visitors.join(','),
        scene,
        plaza: plaza ? `${plaza.key}:${plaza.x}:${plaza.y}:${plaza.order}` : '',
        parade: plaza && parade ? `${parade.avatars.join(',')}|${parade.visitors.join(',')}` : '',
    });

    const walkers = alive && plan.walks.length > 0 ? people.slice(0, PEOPLE).flatMap((person, place) => (person ? [{ person, place }] : [])) : [];
    const clock = useClock(alive && !still && (moves.length > 0 || walkers.length > 0 || Boolean(flight) || Boolean(venue) || Boolean(evening) || fireworks));
    const layer = useRef<HTMLDivElement>(null);
    const stage = { scale, left: plan.left, top: plan.top + headroom };
    useTraffic(layer, moves, stage, clock);
    const sky: Sky | null = flight ? { scale, grow, left: plan.left, top: plan.top + headroom, width, height } : null;

    const description = [
        label,
        plaza ? t(`Er loopt een parade rond ${buildingName(plaza.key)}.`, `There is a parade around ${buildingName(plaza.key)}.`) : null,
        flight ? t('De kerstman vliegt erover.', 'Santa is flying over it.') : null,
        evening || (midnight.phase === 'show' && alive) ? t('Er is vuurwerk boven de stad.', 'There are fireworks over the city.') : null,
        festivity && venue ? t(`Vandaag staat ${festivity.title} in de stad.`, `${festivity.title} is in town today.`) : null,
    ]
        .filter(Boolean)
        // The label is no sentence; a screen reader only pauses at a full stop.
        .join('. ')
        .replaceAll('.. ', '. ');

    const onClick = onPlot
        ? (event: React.MouseEvent<HTMLDivElement>) => {
              // The viewer shows the island smaller than it is drawn, so measure against what is on screen.
              const box = event.currentTarget.getBoundingClientRect();
              const x = ((event.clientX - box.left) / box.width) * ground.w;
              const y = ((event.clientY - box.top) / box.width) * ground.w - headroom;
              const hit = placedAt(buildings, x, y);
              if (wall && mural?.onClick && onWall(wall, x, y) && (!hit || hit.order <= wall.order)) mural.onClick();
              else if (hit) onPlot(hit.key);
          }
        : undefined;

    const city = (
        <div className="relative" style={{ width, height }}>
            <div ref={layer} className={onPlot ? 'absolute inset-0 cursor-pointer' : 'absolute inset-0'} role="img" aria-label={description} onClick={onClick}>
                <Pixel src={ground.uri} className="absolute left-0" style={{ top: headroom * scale, width, height: ground.h * scale }} />
                {lit ? (
                    <Glow moment={midnight} clock={clock} strength={0.45} zIndex={0}>
                        <Pixel src={lit.ground.uri} className="absolute left-0" style={{ top: headroom * scale, width, height: ground.h * scale }} />
                    </Glow>
                ) : null}
                {flight && sky ? <SleighShadow flight={flight} sky={sky} clock={clock} /> : null}
                {buildings.map(({ key, sprite, order, left, top }) => (
                    <Pixel
                        key={key}
                        src={sprite.uri}
                        className="absolute"
                        style={{ left: left * scale, top: (top + headroom) * scale, width: sprite.w * scale, height: sprite.h * scale, zIndex: order * 2 }}
                    />
                ))}
                {lit ? (
                    <Glow moment={midnight} clock={clock} strength={0.5} zIndex={99999}>
                        {lit.buildings.map(({ key, sprite, order, left, top }) => (
                            <Pixel
                                key={key}
                                src={sprite.uri}
                                className="absolute"
                                style={{ left: left * scale, top: (top + headroom) * scale, width: sprite.w * scale, height: sprite.h * scale, zIndex: order }}
                            />
                        ))}
                    </Glow>
                ) : null}
                {venue ? (
                    <Pixel
                        src={venue.sprite.uri}
                        className="absolute"
                        style={{
                            left: venue.left * scale,
                            top: (venue.top + headroom) * scale,
                            width: venue.sprite.w * scale,
                            height: venue.sprite.h * scale,
                            zIndex: venue.order * 2,
                        }}
                    />
                ) : null}
                {wall ? (
                    <Pixel
                        src={wall.uri}
                        className="absolute"
                        style={{ left: wall.left * scale, top: (wall.top + headroom) * scale, width: wall.w * scale, height: wall.h * scale, zIndex: wall.order * 2 }}
                    />
                ) : null}
                {venue && alive ? <Feest venue={venue} scale={scale} headroom={headroom} width={width} height={height} night={look.night} still={still} clock={clock} /> : null}
                {placed.map((figure) => (
                    <Pixel
                        key={figure.key}
                        src={figure.sprite.uri}
                        className="absolute"
                        style={{
                            left: figure.left * scale,
                            top: (figure.top + headroom) * scale,
                            width: figure.sprite.w * scale * grow,
                            height: figure.sprite.h * scale * grow,
                            zIndex: figure.order * 2 + 1,
                        }}
                    />
                ))}
                {moves.map((move) => (
                    <MoverShape key={move.key} move={move} stage={stage} />
                ))}
                {walkers.map(({ person, place }) => (
                    <FigureWalker
                        key={person.key}
                        id={`figuur-${person.key}`}
                        look={person.look}
                        dusk={duskOf(look)}
                        lane={plan.walks[(WALKERS + place) % plan.walks.length]}
                        start={chance(place * 17 + 97)}
                        layer={layer}
                        stage={stage}
                        clock={clock}
                    />
                ))}
                {/* The single rockets of the evening go on until the countdown, also in the last minute. */}
                {evening && (!fireworks || evening.phase === 'avond') ? <EveningFireworks newYear={evening} clock={clock} still={still} width={width} height={height} /> : null}
                {flight && sky ? <Kerstman flight={flight} sky={sky} look={look} still={still} clock={clock} /> : null}
            </div>
            {/* On top of everything, or a building in front would catch the click. A click on the hall opens the event. */}
            {festivity && venue && alive ? (
                <a
                    href={eventHref(festivity)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t(`${festivity.title} openen op vtk.be`, `Open ${festivity.title} on vtk.be`)}
                    className="absolute rounded-card focus-visible:outline-2 focus-visible:outline-focus"
                    style={{
                        left: (venue.left + 6) * scale,
                        top: (venue.top + headroom + venue.sprite.h * 0.25) * scale,
                        width: (venue.sprite.w - 12) * scale,
                        height: venue.sprite.h * 0.7 * scale,
                        zIndex: 100000,
                    }}
                />
            ) : null}
            {onVisitor
                ? moves
                      .filter((move) => move.visitor && !move.key.startsWith('parade-'))
                      .map((move) => (
                          <button
                              key={move.key}
                              type="button"
                              data-move={move.key}
                              data-touch=""
                              aria-label={t('Iemand bijzonders op straat', 'Someone special in the street')}
                              onClick={() => onVisitor(move.visitor!)}
                              className="absolute cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-focus"
                              style={{ width: TOUCH, height: TOUCH, left: 0, top: 0, zIndex: 100001 }}
                          />
                      ))
                : null}
        </div>
    );
    return (
        <div className="relative transition-[padding] duration-1500 motion-reduce:transition-none" style={{ width, paddingTop: extra }}>
            {city}
            {fireworks ? (
                <Fireworks
                    moment={midnight}
                    clock={clock}
                    width={width}
                    sky={extra + headroom * scale + width * 0.1}
                    floor={extra + (headroom + ground.h * 0.45) * scale}
                    pixel={Math.min(width / 170, FIREWORKS_PIXEL / shown)}
                    still={still}
                />
            ) : null}
        </div>
    );
}

/** A round past a landmark. Behind the building the parade walks on a layer under it, in front on one above. */
function paradeLane(x: number, y: number, w: number, d: number, order: number): Lane {
    const m = PARADE_MARGIN;
    const back = order - 1;
    const front = order + 0.5;
    return {
        loop: true,
        points: [x - m, y - m, back, x + w + m, y - m, front, x + w + m, y + d + m, front, x - m, y + d + m, back],
    };
}

/**
 * Every figure with its top left corner in blocks, like the buildings. The middle of its feet (the middle
 * of its footprint, `x` by `y` blocks) comes on the roof or on the pavement, and it grows as much as
 * whoever walks in the street.
 */
function placeFigures(figures: IslandFigure[], buildings: Placed[], look: Look, grow: number) {
    return figures.flatMap((figure) => {
        const building = buildings.find((entry) => entry.key === figure.plot);
        if (!building) return [];
        let anchor: { x: number; y: number };
        if (figure.spot === 'roof') {
            if (!building.roof) return [];
            // Whoever has more than one bird, gets them next to each other on the same roof.
            const [dx, dy] = ROOF_SLOTS[(figure.slot ?? 0) % ROOF_SLOTS.length];
            anchor = { x: building.left + building.roof.x + dx, y: building.top + building.roof.y + dy };
        } else {
            // The front corner is 60 blocks right of the left side, at the bottom; the left corner 30 higher, all the way left.
            const along = FRONT_SLOTS[(figure.slot ?? 0) % FRONT_SLOTS.length];
            const bottom = building.top + building.sprite.h;
            anchor = { x: building.left + 60 * (1 - along), y: bottom - 30 * along - 3 };
        }
        const sprite = figure.figure === 'bloem' && figure.flower ? flowerSprite(figure.flower, look) : figureSprite(figure.figure, look);
        const foot = (sprite.x + sprite.y) / 2;
        return [{ key: figure.key, sprite, order: building.order, left: anchor.x - foot * grow, top: anchor.y - (sprite.h - foot / 2) * grow }];
    });
}

/** Every figure in the street, kept per island so the same island gets the very same list. */
const movesMemory = new Map<string, Move[]>();

function movesFor(input: {
    alive: boolean;
    planPlots: number;
    planBig: number;
    theme: string;
    night: boolean;
    /** `look.dusk`, or -1 without. */
    dusk: number;
    visitors: string;
    scene: string | null;
    plaza: string;
    parade: string;
}): Move[] {
    const signature = Object.values(input).join('|');
    const kept = movesMemory.get(signature);
    if (kept) return kept;
    const { alive, planPlots, planBig, theme, night, dusk } = input;
    const look = { theme, night, dusk: dusk < 0 ? undefined : dusk };
    // At sunset a new step comes every few minutes, each with its own list: keep it from growing.
    if (movesMemory.size > 48) movesMemory.clear();
    const scene = input.scene as Parameters<typeof guestSprites>[0] | null;
    const list: Move[] = [];
    if (!alive) {
        movesMemory.set(signature, list);
        return list;
    }
    const plan = cityPlanOf(planPlots, planBig);
    // The 24 hour run is on the ring: no cars there that day, but runners.
    const race = scene === 'urenloop' ? plan.drives.slice(0, 2).filter((lane) => lane.loop) : [];
    race.forEach((lane, ring) => {
        for (let index = 0; index < RUNNERS; index += 1) {
            const seed = ring * 31 + index * 13 + 101;
            const kinds = runnerKinds();
            list.push({
                key: `loper-${ring}-${index}`,
                lane,
                // The first on every ring is from VTK, in fluorescent yellow.
                sprites: runnerSprites(index === 0 ? 0 : (1 + Math.floor(chance(seed) * (kinds - 1))) / kinds, look),
                speed: 9 + chance(seed + 1) * 4,
                start: (index / RUNNERS + chance(seed + 2) * 0.1) % 1,
                ground: ROAD,
                walks: true,
                steps: true,
            });
        }
    });
    plan.drives.slice(0, CARS).forEach((lane, index) => {
        if (race.includes(lane)) return;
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
    const lead = list.find((move) => move.key.startsWith('wagen-'));
    if (lead) {
        list.push({ ...lead, key: 'angela', sprites: CAR_HEADINGS.map((heading) => vanSprite(heading, look)), start: (lead.start + 0.5) % 1 });
    }
    plan.walks.slice(0, WALKERS).forEach((lane, index) => {
        const pick = chance(index * 11 + 51);
        // On a VTK day half of whoever walks is there for the event: supporters, suits or gala.
        const festive = scene !== null && index % 2 === 0;
        list.push({
            key: `mens-${index}`,
            lane,
            sprites: festive && scene ? guestSprites(scene, pick, look) : HEADINGS.map((heading) => walkerSprite(pick, heading, look)),
            speed: 4 + chance(index * 11 + 52) * 2,
            start: chance(index * 11 + 53),
            ground: PAVEMENT,
            walks: true,
        });
    });
    const keys = input.visitors ? (input.visitors.split(',') as AppStudyVisitorKey[]) : [];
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
    // The parade: whoever walks along, at equal distances and equally fast, so nobody overtakes.
    if (input.plaza && input.parade) {
        const [, px, py, order] = input.plaza.split(':');
        const lane = paradeLane(Number(px), Number(py), 120, 72, Number(order));
        const [avatarText, visitorText] = input.parade.split('|');
        const names = AVATARS();
        const marchers = [
            ...(visitorText ? (visitorText.split(',') as AppStudyVisitorKey[]) : [])
                .filter((visitor) => !keys.includes(visitor))
                .map((visitor) => ({ visitor, avatar: null as string | null })),
            ...(avatarText ? avatarText.split(',') : [])
                .filter((avatar) => names[avatar])
                .slice(0, PARADE_AVATARS)
                .map((avatar) => ({ visitor: null as AppStudyVisitorKey | null, avatar })),
        ];
        marchers.forEach(({ visitor, avatar }, index) => {
            const pick = chance(index * 13 + 71);
            list.push({
                key: `parade-${visitor ?? avatar}`,
                lane,
                sprites: visitor ? [visitorSprite(visitor, look)] : HEADINGS.map((heading) => walkerSprite(pick, heading, look)),
                speed: 3.5,
                start: index / marchers.length,
                ground: PAVEMENT,
                walks: visitor !== 'frietkot' && visitor !== 'merckx',
                badge: avatar ? names[avatar].image : undefined,
                visitor: visitor ?? undefined,
            });
        });
    }
    movesMemory.set(signature, list);
    return list;
}

type Stage = { scale: number; left: number; top: number };

/**
 * A figure as a walker (`useMiniWalker`): on a pavement of its own after those of the walkers, with two
 * steps instead of a hop. Drawn in the queue of `render.ts`, so it only appears once it is ready, and it
 * moves on the island's clock like the rest of the traffic.
 */
function FigureWalker({
    id,
    look,
    dusk,
    lane,
    start,
    layer,
    stage,
    clock,
}: {
    id: string;
    look: AppStudyLook;
    dusk: number;
    lane: Lane;
    start: number;
    layer: RefObject<HTMLDivElement | null>;
    stage: Stage;
    clock: IslandClock;
}) {
    const sprites = useMiniWalker(look, dusk);
    const moves = useMemo<Move[]>(
        () => (sprites ? [{ key: id, lane, sprites, steps: true, speed: 4.5, start, ground: PAVEMENT, walks: false }] : []),
        [id, sprites, lane, start],
    );
    useTraffic(layer, moves, stage, clock);
    return moves.length > 0 ? <MoverShape move={moves[0]} stage={stage} /> : null;
}

const directionsOf = (move: Move) => (move.steps ? move.sprites.length / 2 : move.sprites.length);

/** A figure in the street: an element at the origin with one image per direction (and per step). */
function MoverShape({ move, stage }: { move: Move; stage: Stage }) {
    const directions = directionsOf(move);
    const grow = Math.min(directions > 4 ? 1.2 : 1.5, Math.max(1, 1 / stage.scale));
    const scale = stage.scale * grow;
    const first = move.sprites[0];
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
            {move.badge !== undefined ? <Badge image={move.badge} sprite={first} scale={scale} /> : null}
        </div>
    );
}

/** An avatar on a stick above whoever walks in the parade. */
function Badge({ image, sprite, scale }: { image: string; sprite: StreetSprite; scale: number }) {
    const size = 9 * scale;
    const head = ((sprite.x + sprite.y) / 4) * scale - sprite.h * scale;
    const stick = 3 * scale;
    return (
        <>
            <span data-badge="" className="absolute" style={{ left: -scale / 4, top: head - stick, width: Math.max(1, scale / 2), height: stick, background: PIXEL.wood }} />
            <Pixel
                src={image}
                className="absolute"
                style={{ left: -size / 2, top: head - stick - size, width: size, height: size, borderRadius: size * 0.22, border: `1px solid ${PIXEL.wood}` }}
            />
        </>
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

function useTraffic(layer: RefObject<HTMLDivElement | null>, moves: Move[], stage: Stage, clock: IslandClock) {
    const { scale, left, top } = stage;
    useEffect(() => {
        const root = layer.current?.parentElement;
        if (!root || moves.length === 0) return;

        const figures = moves.map((move) => {
            const directions = directionsOf(move);
            const measured = measure(move.lane, directions);
            const grow = Math.min(directions > 4 ? 1.2 : 1.5, Math.max(1, 1 / scale));
            const tall = Math.max(...move.sprites.map((sprite) => sprite.h)) * scale * grow;
            const shape = root.querySelector<HTMLElement>(`[data-move="${move.key}"]:not([data-touch])`);
            const touch = root.querySelector<HTMLElement>(`[data-move="${move.key}"][data-touch]`);
            const images = shape ? (Array.from(shape.children).slice(0, move.sprites.length) as HTMLElement[]) : [];
            return { move, directions, ...measured, tall, shape, touch, images, shown: 0 };
        });

        return clock.listen((time) => {
            for (const figure of figures) {
                const { move, directions, count, parts, length, facing, shape, touch, images } = figure;
                const { points, loop } = move.lane;
                const run = (move.start * length + move.speed * time) % length;
                const along = (run / length) * parts;
                const from = Math.floor(along) % parts;
                const next = (from + 1) % count;
                const rest = along - Math.floor(along);
                const x = points[from * 3] + (points[next * 3] - points[from * 3]) * rest;
                const y = points[from * 3 + 1] + (points[next * 3 + 1] - points[from * 3 + 1]) * rest;
                const hop = move.walks ? Math.abs(Math.sin(time * 6 + move.start * 6)) : 0;
                const px = left * scale + (x - y) * scale;
                const py = (top + 1 - move.ground) * scale + ((x + y) / 2 - hop) * scale;
                const opacity = loop ? 1 : Math.min(1, Math.min(run, length - run) / 5);
                if (shape) {
                    shape.style.transform = `translate(${px}px, ${py}px)`;
                    shape.style.opacity = String(opacity);
                    shape.style.zIndex = String(points[from * 3 + 2] * 2 + 1);
                    if (images.length > 1) {
                        // Which leg is in front, for whoever runs.
                        const step = move.steps ? Math.floor(time * 8 + move.start * 10) % 2 : 0;
                        const index = facing[from] + step * directions;
                        if (index !== figure.shown) {
                            images[figure.shown]?.style.setProperty('opacity', '0');
                            images[index]?.style.setProperty('opacity', '1');
                            figure.shown = index;
                        }
                    }
                }
                if (touch) touch.style.transform = `translate(${px - TOUCH / 2}px, ${py - figure.tall / 2 - TOUCH / 2}px)`;
            }
        });
    }, [layer, moves, scale, left, top, clock]);
}

/** The width an element gets from its column, for the island that draws in pixels. */
export function useWidth<T extends HTMLElement>(fallback: number): [(element: T | null) => void, number] {
    // A callback ref: the element often only appears once the data is in, after the first render.
    const [element, setElement] = useState<T | null>(null);
    const [width, setWidth] = useState(fallback);
    useEffect(() => {
        if (!element) return;
        const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
        observer.observe(element);
        return () => observer.disconnect();
    }, [element]);
    return [setElement, width];
}

/** Draw on a canvas over the whole island, sharp on every screen; `draw` gets the context in CSS pixels. */
export function useCanvas(
    width: number,
    height: number,
    clock: IslandClock,
    draw: (context: CanvasRenderingContext2D, time: number) => void,
    /** Images it draws: once one has loaded, it draws again, also when the clock stands still. */
    uris: string[] = [],
) {
    const ref = useRef<HTMLCanvasElement>(null);
    const latest = useRef(draw);
    useEffect(() => {
        latest.current = draw;
    });
    const paint = useCallback(
        (time: number) => {
            const canvas = ref.current;
            const context = canvas?.getContext('2d');
            if (!canvas || !context) return;
            const ratio = window.devicePixelRatio || 1;
            context.setTransform(ratio, 0, 0, ratio, 0, 0);
            context.clearRect(0, 0, width, height);
            context.imageSmoothingEnabled = false;
            latest.current(context, time);
        },
        [width, height],
    );
    useEffect(() => {
        const canvas = ref.current;
        if (!canvas) return;
        const ratio = window.devicePixelRatio || 1;
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
        return clock.listen(paint);
    }, [width, height, clock, paint]);
    const waiting = uris.join(' ');
    useEffect(() => {
        if (!waiting) return;
        const redraw = () => paint(clock.now());
        const pending = waiting
            .split(' ')
            .map((uri) => canvasImage(uri))
            .filter((image) => !image.complete);
        pending.forEach((image) => image.addEventListener('load', redraw));
        return () => pending.forEach((image) => image.removeEventListener('load', redraw));
    }, [waiting, paint, clock]);
    return ref;
}

/** An image from a data URI, ready to draw on a canvas; kept per URI. */
const images = new Map<string, HTMLImageElement>();
export function canvasImage(uri: string): HTMLImageElement {
    let image = images.get(uri);
    if (!image) {
        image = new Image();
        image.src = uri;
        images.set(uri, image);
    }
    return image;
}
