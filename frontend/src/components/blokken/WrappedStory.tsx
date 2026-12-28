'use client';

import { useToast } from '@/components/ui/Toast';
import { Dialog as HeadlessDialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { X } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { fetchStudyWrapped, messageFor, useBlokResource } from './api';
import { BuildingImage, Pixel } from './Art';
import { useReducedMotion } from './Island';
import { pngUri } from './lib/avatar/png';
import { useFigureImage } from './lib/avatar/render';
import { buildingName } from './lib/buildings';
import { formatSpan, t } from './lib/lang';
import { useLoaded } from './lib/loading';
import { PIXEL, WRAPPED } from './lib/pixel';
import { buildingSprite, loadPlans, lookAt, plansReady, type Sprite } from './lib/sprites';
import type { AppStudyWrapped, AppStudyWrappedReady } from './lib/vtkContract';
import { birdPicture } from './lib/wrapped/birds';
import { planCity } from './lib/wrapped/city';
import { forgetRasters } from './lib/wrapped/decode';
import { CITY, EAGER, filmSteps, HILL, posterSteps, QUIET, runSteps, STARS } from './lib/wrapped/film';
import { DAY_HOURS, dropFrom, easeInOut, easeOut, hop, land, LIGHT_FROM, ramp, SKY, skyAt, SWEEP, towerFrom } from './lib/wrapped/motion';
import { textWidth } from './lib/wrapped/raster';
import {
    brickLabel,
    builtLabel,
    cardsOf,
    cityMoment,
    dayLabel,
    daysLabel,
    DUSK_MS,
    hoursLabel,
    isOf,
    longestBuilding,
    oneAtATime,
    peakHour,
    periodLabel,
    rhythmText,
    WALL_COLUMNS,
    wallOf,
    type Words,
} from './lib/wrapped/story';

/**
 * Blok Wrapped (28 December 2026): after your last exam, your exam period as a story over the whole
 * window. Click right for the next card, left for the previous one, hold to pause, swipe down to close;
 * the arrow keys, space and Escape do the same. The web form of `BlokWrapped.tsx` in vtk-app: the numbers come from vtk.be, and
 * the story, its timing, the image and the video from `lib/wrapped/`, copied from the app.
 *
 * Everything moves on one clock, `now`: how long the card has been there (`motion.ts`).
 */

const WORDS: Words = { t, span: formatSpan, buildingName };
const SKIES = [WRAPPED.dawn, WRAPPED.day, WRAPPED.noon, WRAPPED.dusk, WRAPPED.night];
/** The paper everything is drawn on, at 360 wide; a taller stage gets more sky. */
const SHEET = { w: 360, h: 640 };
/** Wider than this, the story is a standing stage in the middle. */
const WIDE_FROM = 0.72;
/** Pressing longer than this is pausing and not a click. */
const HOLD_MS = 220;
/** The second click of a double click on the entry lands on the story: it does not count. */
const DEAF_MS = 450;
/** Dragged this far down is closing. */
const CLOSE_DISTANCE = 90;
const TEXT_TOP = 62;

/** The size of the stage: `u` is one unit of the paper. */
type Stage = { w: number; h: number; u: number };
const feet = ({ u }: Stage) => (SHEET.h - HILL.top - 12) * u;

function mix(colors: readonly string[], at: number): string {
    const from = Math.min(colors.length - 2, Math.max(0, Math.floor(at)));
    const share = Math.min(1, Math.max(0, at - from));
    const part = (color: string, index: number) => parseInt(color.slice(1 + index * 2, 3 + index * 2), 16);
    return `rgb(${[0, 1, 2].map((index) => Math.round(part(colors[from], index) + (part(colors[from + 1], index) - part(colors[from], index)) * share)).join(' ')})`;
}

export default function WrappedStory({ ready: wanted, onClose }: { ready: AppStudyWrappedReady; onClose: () => void }) {
    const resource = useBlokResource<AppStudyWrapped>(`wrapped:${wanted.from}:${wanted.to}`, fetchStudyWrapped);
    // What is on the screen stays: a fresh answer may not change the numbers while you watch.
    const [shown, setShown] = useState<AppStudyWrapped | null>(null);
    const answered = !resource.loading && !resource.error;
    if (!shown && resource.data && (answered || isOf(resource.data, wanted))) setShown(resource.data);
    const ready = useLoaded(plansReady, loadPlans);
    const [box, setBox] = useState<{ width: number; height: number } | null>(null);
    const panel = useCallback((element: HTMLDivElement | null) => {
        if (!element) return;
        const observer = new ResizeObserver(([entry]) => setBox({ width: entry.contentRect.width, height: entry.contentRect.height }));
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    const wide = box !== null && box.width / box.height > WIDE_FROM;
    const h = !box ? 0 : wide ? Math.min(box.height - 48, 900) : box.height;
    const w = !box ? 0 : wide ? (h * 9) / 16 : box.width;
    return (
        <HeadlessDialog open onClose={onClose} className="relative z-50">
            <DialogPanel ref={panel} className="fixed inset-0 flex items-center justify-center" style={{ background: WRAPPED.night }}>
                <DialogTitle className="sr-only">Blok Wrapped</DialogTitle>
                <div className="relative overflow-hidden" style={{ width: w, height: h, borderRadius: wide ? 28 : 0 }}>
                    {box && shown && ready ? (
                        <Story wrapped={shown} stage={{ w, h, u: Math.min(w / SHEET.w, h / SHEET.h) }} onClose={onClose} />
                    ) : (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center" style={{ color: WRAPPED.light }}>
                            {resource.error ? (
                                <>
                                    <p className="m-0 text-body">{messageFor(resource.error)}</p>
                                    <Pill onClick={() => void resource.reload()}>{t('Opnieuw proberen', 'Try again')}</Pill>
                                </>
                            ) : (
                                <p className="m-0 text-body">{t('Je blok ophalen...', 'Loading your exam period...')}</p>
                            )}
                            <div className="absolute top-2 right-2">
                                <CloseButton onClick={onClose} color={WRAPPED.light} />
                            </div>
                        </div>
                    )}
                </div>
            </DialogPanel>
        </HeadlessDialog>
    );
}

function Story({ wrapped, stage, onClose }: { wrapped: AppStudyWrapped; stage: Stage; onClose: () => void }) {
    const still = useReducedMotion();
    const cards = useMemo(() => cardsOf(wrapped), [wrapped]);
    const city = useMemo(() => planCity(wrapped), [wrapped]);
    // The card, how long it has been there, and the sky it came from.
    const [spot, setSpot] = useState<{ index: number; now: number; before: number }>({ index: 0, now: 0, before: SKY.dawn });
    const [held, setHeld] = useState(false);
    const [opened] = useState(() => performance.now());
    const index = Math.min(spot.index, cards.length - 1);
    const { kind, ms } = cards[index];
    const last = index === cards.length - 1;
    const made = useMade(wrapped, kind === 'slot');
    // Without the picture of your city at night it does not become evening.
    const dark = made.night !== null || made.failed;
    const until = kind === 'stad' && !dark ? city.timeline.ms : ms;
    const now = still ? until : Math.min(spot.now, until);
    const sky = kind === 'stad' && !dark ? SKY.day : skyAt(kind, wrapped.rhythm, now, city.timeline.ms, DUSK_MS, spot.before);

    const latest = useRef({ sky, until, ms, last });
    useEffect(() => {
        latest.current = { sky, until, ms, last };
    });
    const go = useCallback(
        (step: number) =>
            setSpot((current) => {
                const to = current.index + step;
                if (to >= cards.length) return current;
                // Back on the first card starts it again.
                return to < 0 ? { ...current, now: 0 } : { index: to, now: 0, before: latest.current.sky };
            }),
        [cards.length],
    );

    useEffect(() => {
        if (still || held) return;
        let frame = 0;
        let previous: number | null = null;
        const tick = (at: number) => {
            // A tab in the background gives no frames; it then goes on where it was.
            const passed = previous === null ? 0 : Math.min(100, at - previous);
            previous = at;
            const { until: end, ms: whole, last: final, sky: from } = latest.current;
            setSpot((current) => {
                if (current.now < end) return { ...current, now: Math.min(end, current.now + passed) };
                if (final || end < whole) return current;
                return { index: Math.min(cards.length - 1, current.index + 1), now: 0, before: from };
            });
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [still, held, cards.length]);

    useEffect(() => {
        const press = (event: KeyboardEvent) => {
            if (event.key === 'ArrowRight') go(1);
            else if (event.key === 'ArrowLeft') go(-1);
            else if (event.key === ' ' && !(document.activeElement instanceof HTMLButtonElement)) setHeld((value) => !value);
            else return;
            event.preventDefault();
        };
        window.addEventListener('keydown', press);
        return () => window.removeEventListener('keydown', press);
    }, [go]);

    const tap = (step: number) => {
        if (performance.now() - opened > DEAF_MS) go(step);
    };

    const light = ramp(sky, LIGHT_FROM - 0.2, 0.2);
    const ink = mix([WRAPPED.ink, WRAPPED.light], light);
    const { w, h, u } = stage;
    const card: CardProps = { wrapped, stage, now, ink };

    return (
        <div className="absolute inset-0 select-none" style={{ background: mix(SKIES, sky) }}>
            <div aria-hidden style={{ opacity: ramp(sky, 3.3, 0.7) }}>
                {STARS.map((star, at) => (
                    <div key={at} className="absolute" style={{ left: star.x * (w / SHEET.w), top: star.y * (h / SHEET.h), width: star.size * u, height: star.size * u, background: WRAPPED.star }} />
                ))}
            </div>
            {kind === 'slot' ? null : <Hill stage={stage} sky={sky} />}

            <div key={index} className="absolute inset-0">
                {kind === 'uren' ? <HoursCard {...card} /> : null}
                {kind === 'stuk' ? <StretchCard {...card} /> : null}
                {kind === 'ritme' ? <RhythmCard {...card} /> : null}
                {kind === 'vak' ? <SubjectCard {...card} /> : null}
                {kind === 'stad' ? <CityCard {...card} plan={city} night={made.night} still={still} /> : null}
            </div>

            {/* Left is back, right is on; holding pauses everything. */}
            <div className="absolute inset-0 flex">
                <Zone label={t('Vorige', 'Previous')} className="flex-3" onPress={() => tap(-1)} onHold={setHeld} onClose={onClose} />
                <Zone label={t('Volgende', 'Next')} className="flex-7" onPress={() => tap(1)} onHold={setHeld} onClose={onClose} disabled={last} />
            </div>
            {kind === 'slot' ? <ShareCard stage={stage} now={now} made={made} wrapped={wrapped} /> : null}

            <div className="pointer-events-none absolute top-2 right-2 left-4 flex items-center gap-2">
                <div className="flex flex-1 gap-1" role="img" aria-label={t(`Kaart ${index + 1} van ${cards.length}`, `Card ${index + 1} of ${cards.length}`)}>
                    {cards.map((entry, at) => (
                        <div key={entry.kind} className="relative h-1 flex-1 overflow-hidden rounded-full">
                            <div className="absolute inset-0 opacity-25" style={{ background: ink }} />
                            <div className="h-full rounded-full" style={{ background: ink, width: `${(at < index || last ? 1 : at > index ? 0 : ramp(now, 0, ms)) * 100}%` }} />
                        </div>
                    ))}
                </div>
                <CloseButton onClick={onClose} color={ink} />
            </div>
        </div>
    );
}

// ── Around the cards ────────────────────────────────────────────────────────

function Zone({ label, className, onPress, onHold, onClose, disabled }: { label: string; className: string; onPress: () => void; onHold: (held: boolean) => void; onClose: () => void; disabled?: boolean }) {
    const since = useRef<{ at: number; x: number; y: number } | null>(null);
    // A swipe is not a click, wherever it ends.
    const moved = useRef(false);
    const release = () => onHold(false);
    return (
        <button
            type="button"
            aria-label={label}
            aria-disabled={disabled}
            className={`${className} cursor-pointer touch-none border-0 bg-transparent outline-none focus-visible:outline-2 focus-visible:-outline-offset-4 aria-disabled:cursor-default`}
            onContextMenu={(event) => event.preventDefault()}
            onPointerDown={(event) => {
                since.current = { at: event.timeStamp, x: event.clientX, y: event.clientY };
                moved.current = false;
                event.currentTarget.setPointerCapture(event.pointerId);
                onHold(true);
            }}
            onPointerUp={(event) => {
                release();
                const start = since.current;
                if (!start) return;
                const [across, down] = [Math.abs(event.clientX - start.x), event.clientY - start.y];
                moved.current = Math.max(across, Math.abs(down)) > 16;
                if (down > CLOSE_DISTANCE && down > across) onClose();
            }}
            onPointerCancel={release}
            onClick={(event) => {
                const start = since.current;
                since.current = null;
                if (disabled) return;
                // From the keyboard there was no pointer.
                if (event.detail === 0 || start === null || (!moved.current && event.timeStamp - start.at < HOLD_MS)) onPress();
            }}
        />
    );
}

function CloseButton({ onClick, color }: { onClick: () => void; color: string }) {
    return (
        <button type="button" aria-label={t('Sluiten', 'Close')} onClick={onClick} className="pointer-events-auto flex size-11 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent hover:opacity-70" style={{ color }}>
            <X className="size-6" />
        </button>
    );
}

/** The same hill as on the image you share: a piece of a large circle. */
function Hill({ stage: { w, h, u }, sky }: { stage: Stage; sky: number }) {
    const half = w / 2 / u;
    const radius = ((half ** 2 + HILL.side ** 2) / (2 * HILL.side)) * u;
    return (
        <div
            aria-hidden
            className="absolute rounded-full"
            style={{ top: h - (SHEET.h - HILL.top) * u, left: w / 2 - radius, width: radius * 2, height: radius * 2, background: mix([WRAPPED.hillDay, WRAPPED.hillNight], (sky - 2) / 2) }}
        />
    );
}

// ── The cards ───────────────────────────────────────────────────────────────

type CardProps = { wrapped: AppStudyWrapped; stage: Stage; now: number; ink: string };

const rise = (now: number, from: number): CSSProperties => {
    const x = easeOut(ramp(now, from, 520));
    return { opacity: x, transform: `translateY(${(1 - x) * 18}px)` };
};
const fitSize = (text: string, room: number, size: number) => Math.min(size, (size * room) / (textWidth('bold', text, size) * 1.06));

/** On top of every card: a line, the one large thing, and a line under it. */
function Headline({ stage, now, ink, before, big, after, from = 150, lines = 1 }: { stage: Stage; now: number; ink: string; before: string; big: string; after?: string; from?: number; lines?: number }) {
    const { u, w } = stage;
    const size = lines === 1 ? fitSize(big, w - 48, 56 * u) : 34 * u;
    const small: CSSProperties = { margin: 0, fontSize: 18 * u, lineHeight: 1.35, fontWeight: 600, letterSpacing: '-0.01em' };
    return (
        <div className="absolute inset-x-6" style={{ top: TEXT_TOP, color: ink }}>
            <p style={{ ...small, ...rise(now, from) }}>{before}</p>
            <p
                className={lines === 1 ? 'whitespace-nowrap' : 'line-clamp-3'}
                style={{ margin: `${2 * u}px 0`, fontSize: size, lineHeight: 1.14, fontWeight: 700, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums', ...rise(now, from + 120) }}
            >
                {big}
            </p>
            {after ? <p style={{ ...small, ...rise(now, from + 260) }}>{after}</p> : null}
        </div>
    );
}

/** A small line on the hill. */
function Caption({ children, style }: { children: ReactNode; style: CSSProperties }) {
    return (
        <p className="absolute m-0 font-semibold" style={{ color: WRAPPED.ink, ...style }}>
            {children}
        </p>
    );
}

const FIGURE = 1.9;

/** Your figure on the hill; it hops once from `hopAt`, and with `dropAt` it first falls from the sky. */
function Figure({ wrapped, stage, now, right, hopAt, bottom, dropAt }: { wrapped: AppStudyWrapped; stage: Stage; now: number; right: number; hopAt: number; bottom?: number; dropAt?: number }) {
    const image = useFigureImage(wrapped.look, 'figuur', 4, 0, true);
    if (!image) return null;
    const { u } = stage;
    const fall = dropAt === undefined ? 1 : ramp(now, dropAt, 620);
    const jump = hop(ramp(now, hopAt, 420)) * 26 + hop(ramp(now, hopAt + 420, 300)) * 10;
    return (
        <Pixel
            src={image.uri}
            className="absolute max-w-none"
            style={{ right: right * u, bottom: bottom ?? feet(stage), width: image.w * FIGURE * u, height: image.h * FIGURE * u, opacity: ramp(fall, 0, 0.25), transform: `translateY(${-(jump + (1 - land(fall)) * 120) * u}px)` }}
        />
    );
}

const BRICK = { w: 32, h: 22, gap: 2 };
const WALL = { from: 500, ms: 3000, fall: 520 };

/** Your hours, as a wall laid brick by brick. */
function HoursCard({ wrapped, stage, now, ink }: CardProps) {
    const { u, w } = stage;
    const { bricks, minutes } = useMemo(() => wallOf(wrapped.seconds), [wrapped.seconds]);
    const share = easeOut(ramp(now, WALL.from, WALL.ms + WALL.fall));
    const seconds = wrapped.seconds * share;
    // While counting in the shape of the end, so the text does not jump.
    const counting = wrapped.seconds < 36000 ? formatSpan(seconds) : `${Math.floor(seconds / 3600)} ${t('uur', 'hours')}`;
    const left = wrapped.look ? 22 * u : w / 2 - 128 * u;
    return (
        <>
            {Array.from({ length: bricks }, (_, brick) => {
                const row = Math.floor(brick / WALL_COLUMNS);
                const x = ramp(now, WALL.from + (brick / bricks) * WALL.ms, WALL.fall);
                if (x <= 0) return null;
                return (
                    <div
                        key={brick}
                        className="absolute"
                        style={{
                            left: left + ((brick % WALL_COLUMNS) * (BRICK.w + BRICK.gap) + (row % 2 === 1 ? BRICK.w / 2 : 0)) * u,
                            bottom: feet(stage) + row * (BRICK.h + BRICK.gap) * u,
                            width: BRICK.w * u,
                            height: BRICK.h * u,
                            background: (brick * 7 + row) % 3 === 0 ? PIXEL.brick2 : PIXEL.brick,
                            borderTop: `${4 * u}px solid ${PIXEL.orange}`,
                            opacity: ramp(x, 0, 0.25),
                            transform: `translateY(${-(1 - land(x)) * dropFrom((row + 1) * (BRICK.h + BRICK.gap)) * u}px)`,
                        }}
                    />
                );
            })}
            <Figure wrapped={wrapped} stage={stage} now={now} right={12} hopAt={WALL.from + WALL.ms + WALL.fall + 150} />
            <Caption style={{ left: left + 2 * u, bottom: feet(stage) - 30 * u, fontSize: 13 * u, ...rise(now, 900) }}>{brickLabel(WORDS, minutes)}</Caption>
            <Headline stage={stage} now={now} ink={ink} before={t('Deze blok studeerde je', 'This exam period you studied')} big={share >= 1 ? hoursLabel(WORDS, wrapped.seconds) : counting} after={`${daysLabel(WORDS, wrapped.days)}.`} />
        </>
    );
}

const GROW = { from: 600, ms: 2600 };

/** Your longest stretch, with what you can build in that time. */
function StretchCard({ wrapped, stage, now, ink }: CardProps) {
    const { u, h, w } = stage;
    const { key, fits } = useMemo(() => longestBuilding(wrapped), [wrapped]);
    const look = lookAt(wrapped.theme, 0);
    const share = Math.min(1, Math.max(0.05, ramp(now, GROW.from, GROW.ms)));
    const done = GROW.from + GROW.ms;
    const pop = hop(ramp(now, done, 360));
    // A tower may not touch the text: then it is smaller.
    const width = Math.min(270 * u, ((h - feet(stage) - TEXT_TOP - 150 * u) / Math.max(buildingSprite(key, 1, look).h, 111)) * 98);
    return (
        <>
            <Headline stage={stage} now={now} ink={ink} before={t('Je langste stuk zonder pauze', 'Your longest stretch without a break')} big={formatSpan(wrapped.longestSeconds)} />
            <div className="absolute origin-bottom" style={{ left: (w - width) / 2, bottom: feet(stage) - 18 * u, transform: `scale(${1 + pop * 0.05}, ${1 - pop * 0.07})` }}>
                <BuildingImage building={key} progress={share} look={look} width={width} crane />
                <Dust now={now} from={done} width={width} />
            </div>
            {fits ? (
                <Caption style={{ left: 24, right: 24, textAlign: 'center', bottom: feet(stage) - 48 * u, fontSize: 15 * u, ...rise(now, done + 150) }}>{t(`Genoeg voor: ${buildingName(key)}`, `Enough for: ${buildingName(key)}`)}</Caption>
            ) : null}
        </>
    );
}

/** A few blocks of dust at the foot, when something is finished. */
function Dust({ now, from, width }: { now: number; from: number; width: number }) {
    const x = easeOut(ramp(now, from, 900));
    if (x <= 0 || x >= 1) return null;
    return Array.from({ length: 10 }, (_, index) => {
        const size = width * (0.028 + 0.006 * (index % 4));
        const reach = (index % 2 === 0 ? -1 : 1) * width * (0.3 + 0.045 * index) * x;
        return (
            <div
                key={index}
                className="absolute"
                style={{ left: width / 2 - size / 2, bottom: width * 0.1, width: size, height: size, background: WRAPPED.light, opacity: 0.9 * (1 - x), transform: `translate(${reach}px, ${-(index % 5) * width * 0.03 * x}px)` }}
            />
        );
    });
}

const TOWER = { w: 11, gap: 2, max: 176 };
const LATE = [22, 23, 0, 1, 2, 3];
const EARLY = [4, 5, 6, 7, 8];

/** A day from 4:00 to 4:00: every hour is a tower, as high as you sat there. Then your moment stays. */
function RhythmCard({ wrapped, stage, now, ink }: CardProps) {
    const { u, w, h } = stage;
    const { hours, rhythm } = wrapped;
    const text = useMemo(() => rhythmText(WORDS, wrapped), [wrapped]);
    const most = Math.max(...hours, 1);
    const bird = useMemo(() => {
        const picture = birdPicture(rhythm);
        return picture ? { uri: pngUri(picture, 8), w: picture.w, h: picture.h } : null;
    }, [rhythm]);
    // On the highest tower of its own part of the day.
    const mine = useMemo(() => {
        const own = rhythm === 'uil' ? LATE : EARLY;
        return rhythm === 'dag' ? peakHour(hours) : own.reduce((best, hour) => (hours[hour] > hours[best] ? hour : best), own[0]);
    }, [hours, rhythm]);
    const left = (w - (24 * (TOWER.w + TOWER.gap) - TOWER.gap) * u) / 2;
    const heightOf = (hour: number) => Math.max(4, (hours[hour] / most) * TOWER.max);
    const end = SWEEP.from + SWEEP.ms + SWEEP.back;
    const x = ramp(now, SWEEP.from, SWEEP.ms);
    const moon = x >= 0.68;
    const lamp = (moon ? 24 : 28) * u;
    const drop = ramp(now, end - 250, 620);
    const size = bird ? bird.w * 2.6 * u : 0;
    return (
        <>
            <p className="absolute inset-x-6 m-0 font-semibold" style={{ top: TEXT_TOP, color: ink, fontSize: 18 * u, lineHeight: 1.35, opacity: ramp(now, 150, 400) * (1 - ramp(now, end - 300, 300)) }}>
                {t('Zo zag je dag eruit', 'This is what your day looked like')}
            </p>
            {now >= end ? <Headline stage={stage} now={now} ink={ink} from={end} before={text.before} big={text.title} after={text.line} /> : null}
            {x > 0 && x < 1 ? (
                <div className="absolute" style={{ width: lamp, height: lamp, left: left + x * (w - left * 2) - lamp / 2, top: h - feet(stage) - 250 * u - Math.sin(x * Math.PI) * 60 * u, background: moon ? WRAPPED.light : PIXEL.yellow }} />
            ) : null}
            {DAY_HOURS.map((hour, at) => (
                <div key={hour} className="absolute overflow-hidden" style={{ left: left + at * (TOWER.w + TOWER.gap) * u, bottom: feet(stage), width: TOWER.w * u, height: heightOf(hour) * u }}>
                    <div style={{ transform: `translateY(${(1 - easeOut(ramp(now, towerFrom(at), 420))) * 100}%)` }}>
                        <Tower hour={hour} height={heightOf(hour)} mine={hour === mine} u={u} />
                    </div>
                </div>
            ))}
            {[4, 10, 16, 22].map((hour) => (
                <Caption key={hour} style={{ left: left + DAY_HOURS.indexOf(hour) * (TOWER.w + TOWER.gap) * u, bottom: feet(stage) - 26 * u, fontSize: 12 * u, color: ink }}>
                    {`${hour}${t('u', 'h')}`}
                </Caption>
            ))}
            {bird && drop > 0 ? (
                <Pixel
                    src={bird.uri}
                    className="absolute max-w-none"
                    style={{
                        width: size,
                        height: (size * bird.h) / bird.w,
                        left: Math.min(w - size - 6 * u, Math.max(6 * u, left + (DAY_HOURS.indexOf(mine) * (TOWER.w + TOWER.gap) + TOWER.w / 2) * u - size / 2)),
                        bottom: feet(stage) + heightOf(mine) * u - 2 * u,
                        transform: `translateY(${-(1 - land(drop)) * 260 * u}px)`,
                    }}
                />
            ) : null}
        </>
    );
}

const Tower = memo(function Tower({ hour, height, mine, u }: { hour: number; height: number; mine: boolean; u: number }) {
    // In the evening and at night the lights are on.
    const lit = hour >= 18 || hour < 7;
    return (
        <div className="flex flex-col items-center" style={{ height: height * u, background: mine ? PIXEL.brick : PIXEL.slate, paddingTop: 5 * u, gap: 6 * u }}>
            {Array.from({ length: Math.max(0, Math.floor((height - 6) / 12)) }, (_, row) => (
                <div key={row} className="shrink-0" style={{ width: 5 * u, height: 6 * u, background: lit && (row * 5 + hour) % 4 !== 0 ? PIXEL.yellow : PIXEL.win }} />
            ))}
        </div>
    );
});

const BOOKS = [
    { paint: PIXEL.blue, h: 58, left: 0 },
    { paint: PIXEL.green, h: 42, left: 8 },
    { paint: PIXEL.violet, h: 36, left: 20 },
];

/** The course you spent the most time on, as the lowest and thickest book of the pile. */
function SubjectCard({ wrapped, stage, now, ink }: CardProps) {
    const { u, w } = stage;
    const { subjects } = wrapped;
    const [first] = subjects;
    const landed = 500 + subjects.length * 420;
    const pile = BOOKS.slice(0, subjects.length).reduce((total, book) => total + book.h, 0);
    return (
        <>
            {subjects.map((subject, index) => {
                const book = BOOKS[index];
                const x = ramp(now, 500 + index * 420, 620);
                if (x <= 0) return null;
                const band: CSSProperties = { position: 'absolute', top: 0, bottom: 0, width: 5 * u, background: PIXEL.cream, opacity: 0.55 };
                return (
                    <div
                        key={subject.name}
                        className="absolute flex items-center font-bold"
                        style={{
                            left: w / 2 + (book.left - 150) * u,
                            bottom: feet(stage) + BOOKS.slice(0, index).reduce((total, below) => total + below.h, 0) * u,
                            width: (Math.max(0.62, subject.seconds / first.seconds) * 300 - index * 6) * u,
                            height: (book.h - 2) * u,
                            padding: `0 ${22 * u}px`,
                            background: book.paint,
                            color: WRAPPED.light,
                            fontSize: (index === 0 ? 15 : 13) * u,
                            lineHeight: 1.25,
                            opacity: ramp(x, 0, 0.25),
                            transform: `translateY(${-(1 - land(x)) * dropFrom(pile) * u}px)`,
                        }}
                    >
                        <span style={{ ...band, left: 8 * u }} />
                        <span style={{ ...band, right: 8 * u }} />
                        <span className={index === 0 ? 'line-clamp-2' : 'truncate'}>{subject.name}</span>
                    </div>
                );
            })}
            <Figure wrapped={wrapped} stage={stage} now={now} right={w / u / 2 - 20} hopAt={landed + 700} bottom={feet(stage) + (pile - 5) * u} dropAt={landed} />
            <Headline stage={stage} now={now} ink={ink} before={t('Je meeste tijd ging naar', 'Most of your time went to')} big={first.name} after={formatSpan(first.seconds)} lines={3} />
        </>
    );
}

/** Your city: building after building, in the order you built them, while the picture slowly zooms out. */
function CityCard({ wrapped, stage, now, ink, plan, night, still }: CardProps & { plan: ReturnType<typeof planCity>; night: Made['night']; still: boolean }) {
    const { u, w, h } = stage;
    const { timeline, places, layout } = plan;
    const look = useMemo(() => lookAt(wrapped.theme, 0), [wrapped.theme]);
    // The buildings change twenty times a second at most; the camera moves every frame.
    const at = now >= timeline.ms ? timeline.ms : Math.floor(now / 50) * 50;
    const moment = useMemo(() => cityMoment(wrapped, timeline, at), [wrapped, timeline, at]);
    // The same box as on the image you share, so the night falls exactly over it.
    const unit = w / SHEET.w;
    const box = { left: CITY.x * unit, w: CITY.w * unit, h: CITY.h * unit, top: Math.max((CITY.y / SHEET.h) * h, TEXT_TOP + 128 * u) };
    const scale = Math.min(box.w / plan.w, box.h / plan.h);
    const size = { w: plan.w * scale, h: plan.h * scale };
    const blocks = useMemo(
        () =>
            places.map((place, index) => {
                const sprite = plan.spriteAt(index, at, look);
                return sprite ? <Block key={place.key} sprite={sprite} left={place.left} bottom={place.bottom + layout.headroom} scale={scale} still={still || places.length > 120} /> : null;
            }),
        [places, plan, at, look, layout, scale, still],
    );

    // Starting close to your first building, and then backwards.
    const start = places.find((place) => place.turn === timeline.order[0]);
    const aside = start ? (0.5 - (start.left + 49) / plan.w) * size.w : 0;
    const x = easeInOut(ramp(now, 0, timeline.ms));
    const zoom = Math.min(1.9, Math.max(1.2, plan.w / 420));
    const z = zoom + (1 - zoom) * x;
    return (
        <>
            <div className="absolute origin-top" style={{ left: box.left + (box.w - size.w) / 2, top: box.top + (box.h - size.h) / 2, width: size.w, height: size.h, transform: `translateX(${aside * z * (1 - x)}px) scale(${z})`, willChange: 'transform' }}>
                <Pixel src={layout.ground.uri} className="absolute left-0 max-w-none" style={{ top: layout.headroom * scale, width: layout.ground.w * scale, height: layout.ground.h * scale }} />
                {blocks}
                {night ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={night.uri} alt="" className="absolute max-w-none" style={{ left: -(box.w - size.w) / 2, top: -(box.h - size.h) / 2, width: box.w, height: box.h, opacity: easeInOut(ramp(now, timeline.ms, DUSK_MS)) }} />
                ) : null}
            </div>
            <Headline
                stage={stage}
                now={now}
                ink={ink}
                before={at >= timeline.ms ? periodLabel(WORDS, wrapped) : dayLabel(WORDS, moment.date)}
                big={wrapped.built > 0 ? String(moment.built) : t('Je stad', 'Your city')}
                after={wrapped.built > 0 ? builtLabel(WORDS, moment.built) : undefined}
            />
        </>
    );
}

/** A building that arrives or grows: every new picture springs in for a moment. */
const Block = memo(function Block({ sprite, left, bottom, scale, still }: { sprite: Sprite; left: number; bottom: number; scale: number; still: boolean }) {
    const image = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (still) return;
        const pop = image.current?.animate([{ transform: 'scaleY(0.86)' }, { transform: 'scaleY(1)' }], { duration: 200, easing: 'ease-out' });
        return () => pop?.cancel();
    }, [sprite, still]);
    return (
        <div ref={image} className="absolute origin-bottom" style={{ left: left * scale, top: (bottom - sprite.h) * scale, width: sprite.w * scale, height: sprite.h * scale }}>
            <Pixel src={sprite.uri} className="block size-full max-w-none" />
        </div>
    );
});

// ── Sharing ─────────────────────────────────────────────────────────────────

type MadeFile = { uri: string; share: () => Promise<void> };
type Made = { poster: MadeFile | null; night: MadeFile | null; film: MadeFile | null; filmShare: number; failed: boolean; filmFailed: boolean };

/** Sharing with the browser's own window where it has one, and otherwise a download. */
function madeFile(bytes: Uint8Array, name: string, type: 'image/png' | 'video/mp4'): MadeFile {
    const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type });
    const uri = URL.createObjectURL(blob);
    return {
        uri,
        share: async () => {
            const file = new File([blob], name, { type });
            if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
                try {
                    return await navigator.share({ files: [file] });
                } catch (error) {
                    if (error instanceof Error && error.name === 'AbortError') return;
                }
            }
            const link = document.createElement('a');
            link.href = uri;
            link.download = name;
            link.click();
        },
    };
}

/**
 * The image and the video, both made while the story runs. First the image, because the night on the card
 * of your city comes from it. `waiting`: you are on the last card, so it may go faster.
 */
function useMade(wrapped: AppStudyWrapped, waiting: boolean): Made {
    const [made, setMade] = useState<Made>({ poster: null, night: null, film: null, filmShare: 0, failed: false, filmFailed: false });
    const name = `blok-wrapped-${wrapped.to}`;
    const kept = useRef<string[]>([]);
    const keep = useCallback((file: MadeFile) => {
        kept.current.push(file.uri);
        return file;
    }, []);

    const hurry = useRef(waiting);
    useEffect(() => {
        hurry.current = waiting;
    }, [waiting]);

    useEffect(() => {
        const control = new AbortController();
        const uris = kept.current;
        const start = setTimeout(async () => {
            try {
                const images = await runSteps(posterSteps(wrapped, WORDS, WRAPPED), () => {}, control.signal, () => (hurry.current ? EAGER : QUIET));
                if (!images || control.signal.aborted) return;
                const poster = keep(madeFile(images.poster, `${name}.png`, 'image/png'));
                const night = keep(madeFile(images.night, `${name}-stad.png`, 'image/png'));
                setMade((before) => ({ ...before, poster, night }));
            } catch {
                if (!control.signal.aborted) setMade((before) => ({ ...before, failed: true }));
            }
        }, 700);
        return () => {
            clearTimeout(start);
            control.abort();
            forgetRasters();
            uris.splice(0).forEach((uri) => URL.revokeObjectURL(uri));
        };
    }, [wrapped, name, keep]);

    const ready = made.poster !== null;
    const finished = made.film !== null;
    const buildable = useMemo(() => planCity(wrapped).timeline.ms > 0, [wrapped]);
    useEffect(() => {
        if (!ready || !buildable || finished) return;
        const control = new AbortController();
        let told = 0;
        const tell = (share: number) => {
            if (share - told < 0.04) return;
            told = share;
            setMade((before) => ({ ...before, filmShare: share }));
        };
        void (async () => {
            try {
                const bytes = await runSteps(filmSteps(wrapped, WORDS, WRAPPED), tell, control.signal, () => (hurry.current ? EAGER : QUIET));
                if (!bytes || control.signal.aborted) return;
                const film = keep(madeFile(bytes, `${name}.mp4`, 'video/mp4'));
                setMade((before) => ({ ...before, film, filmShare: 1 }));
            } catch {
                if (!control.signal.aborted) setMade((before) => ({ ...before, filmFailed: true }));
            }
        })();
        return () => control.abort();
    }, [ready, buildable, finished, wrapped, name, keep]);

    return buildable ? made : { ...made, filmFailed: true };
}

/** The last card: exactly the image you share, and two buttons. */
function ShareCard({ stage, now, made, wrapped }: { stage: Stage; now: number; made: Made; wrapped: AppStudyWrapped }) {
    const { showToast } = useToast();
    const { poster, film, filmShare, failed, filmFailed } = made;
    const x = easeOut(ramp(now, 80, 620));
    const [single] = useState(() => oneAtATime());
    const share = (file: MadeFile) => {
        single(file.share).catch((error: unknown) => showToast(messageFor(error), 'error'));
    };
    const buttons = filmFailed ? 50 : 108;
    const tall = Math.min(stage.h - 60 - 16 - 16 - buttons, ((stage.w - 48) * 16) / 9);
    const summary = `${hoursLabel(WORDS, wrapped.seconds)} ${daysLabel(WORDS, wrapped.days)}`;
    return (
        <div className="pointer-events-none absolute inset-x-6 bottom-4 flex flex-col gap-4" style={{ top: 60 }}>
            <div className="flex flex-1 items-center justify-center">
                {poster ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={poster.uri}
                        alt={t(`Je beeld om te delen: ${summary}`, `Your image to share: ${summary}`)}
                        className="rounded-[20px] border"
                        style={{ height: tall, width: (tall * 9) / 16, borderColor: WRAPPED.dusk, opacity: x, transform: `translateY(${(1 - x) * 60}px) scale(${0.92 + 0.08 * x})` }}
                    />
                ) : (
                    <p className="m-0 text-center text-body" style={{ color: WRAPPED.light }}>
                        {failed ? t('Je beeld maken lukte niet in deze browser.', 'Your image could not be made in this browser.') : t('Je beeld maken...', 'Making your image...')}
                    </p>
                )}
            </div>
            {failed ? null : (
                <div className="pointer-events-auto grid gap-2">
                    {filmFailed ? null : (
                        <Pill share={film ? undefined : filmShare} onClick={film ? () => share(film) : undefined}>
                            {film ? t('Deel filmpje', 'Share video') : t('Filmpje maken', 'Making video')}
                        </Pill>
                    )}
                    <Pill quiet={!filmFailed} onClick={poster ? () => share(poster) : undefined}>
                        {t('Deel beeld', 'Share image')}
                    </Pill>
                </div>
            )}
        </div>
    );
}

/** `share`: how far the work is; then the button fills up. */
function Pill({ children, onClick, quiet, share }: { children: ReactNode; onClick?: () => void; quiet?: boolean; share?: number }) {
    const loud = !quiet && share === undefined;
    return (
        <button
            type="button"
            disabled={!onClick}
            aria-busy={share !== undefined}
            onClick={onClick}
            className="relative min-h-[50px] cursor-pointer overflow-hidden rounded-full px-6 text-body font-semibold hover:opacity-85 disabled:cursor-default"
            style={{ background: loud ? WRAPPED.accent : quiet ? 'transparent' : PIXEL.slate2, border: quiet ? `1.5px solid ${WRAPPED.lightSoft}` : 0, color: loud ? WRAPPED.ink : WRAPPED.light }}
        >
            {share === undefined ? null : <span className="absolute inset-y-0 left-0" style={{ width: `${Math.round(share * 100)}%`, background: WRAPPED.dusk }} />}
            <span className="relative">{children}</span>
        </button>
    );
}
