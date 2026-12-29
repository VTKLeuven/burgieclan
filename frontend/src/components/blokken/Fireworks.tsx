'use client';

import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { canvasImage, type IslandClock } from './Island';
import type { NewYearMoment } from './lib/nieuwjaar';
import { PIXEL } from './lib/pixel';
import {
    BURST_KINDS,
    BURST_SHEETS,
    DIGIT,
    DIGIT_FULL,
    RISE_SECONDS,
    SLOTS,
    STILL_SHOTS,
    countdownAt,
    burstFrame,
    digitFrame,
    flashAt,
    shotAt,
    yearAge,
} from './lib/vuurwerk';

/**
 * The fireworks of New Year's Eve, in the sky above every island (`Island.tsx`) and above the building
 * site (`StartPage.tsx`): the last ten seconds count down, at midnight three rockets burst together, and
 * then the new year stands there in sparks. The countdown and the year use the digits of the evening
 * (`EveningFireworks.tsx`), and its purple burst and heart join in. Half an hour long, in waves. Ported from `Middernacht.tsx` in
 * vtk-app, here on one canvas; what hangs where at which second is `lib/vuurwerk.ts`, the same file.
 *
 * The canvas counts in pixels of the drawing (`SHARP` of its own per pixel) and the browser enlarges it,
 * so an island over a whole wide screen costs no more than one in a card. With reduced motion it is one
 * still picture, without the countdown.
 */
const SHARP = 3;
// The last two are bursts of the evening.
const SHEETS = BURST_KINDS.map((kind) => `/images/blokken/${kind === 'paars' || kind === 'hart' ? 'vuurwerk' : 'middernacht'}-${kind}.png`);
const DIGITS = Array.from({ length: 10 }, (_, digit) => `/images/blokken/vuurwerk-${digit}.png`);
/** The rocket: a white head with a tail that fades, each part so many pixels long. */
const TAIL = [
    { color: PIXEL.white, opacity: 1, long: 2 },
    { color: PIXEL.yellow, opacity: 1, long: 3 },
    { color: PIXEL.gold, opacity: 0.8, long: 4 },
    { color: PIXEL.orange, opacity: 0.55, long: 5 },
    { color: PIXEL.brick2, opacity: 0.35, long: 6 },
];
/** How high the digits stand in the sky, as a share of it. */
const TEXT_AT = 0.38;

const secondsOf = ({ at, offset }: NewYearMoment) => (Date.now() + offset - at) / 1000;

export function Fireworks({
    moment,
    clock,
    width,
    sky,
    floor,
    pixel,
    still,
    textAt = sky * TEXT_AT,
    zIndex = 100000,
}: {
    moment: NewYearMoment;
    /** Only for its frames: the time itself is the clock on the wall. */
    clock: IslandClock;
    width: number;
    /** How high the sky is in which they burst; their sparks fall out of it. */
    sky: number;
    /** Where the rockets leave. */
    floor: number;
    /** CSS pixels per pixel of the drawing. */
    pixel: number;
    still: boolean;
    /** Where the middle of the digits stands, in CSS pixels from the top. */
    textAt?: number;
    zIndex?: number;
}) {
    const ref = useRef<HTMLCanvasElement>(null);
    // Everything below counts in pixels of the drawing.
    const w = Math.max(1, Math.round(width / pixel));
    const h = Math.max(1, Math.round(floor / pixel));
    const high = sky / pixel;
    const text = textAt / pixel;

    useEffect(() => {
        const canvas = ref.current;
        const context = canvas?.getContext('2d');
        if (!canvas || !context) return;
        canvas.width = w * SHARP;
        canvas.height = h * SHARP;
        const paint = () => {
            context.setTransform(SHARP, 0, 0, SHARP, 0, 0);
            context.clearRect(0, 0, w, h);
            context.imageSmoothingEnabled = false;
            if (still) drawStill(context, w, high, text, moment);
            else drawShow(context, w, high, h, text, moment.year, secondsOf(moment));
        };
        const stop = clock.listen(paint);
        // A still picture is drawn once, so again when a sheet has come in.
        const pending = [...SHEETS, ...DIGITS].map(canvasImage).filter((image) => !image.complete);
        pending.forEach((image) => image.addEventListener('load', paint));
        return () => {
            stop();
            pending.forEach((image) => image.removeEventListener('load', paint));
        };
    }, [clock, moment, still, w, h, high, text]);

    return (
        <canvas
            ref={ref}
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0"
            style={{ width, height: floor, zIndex, imageRendering: 'pixelated' }}
        />
    );
}

/** The middle of a burst: with room for half its width left, right and above. */
function centre(x: number, y: number, size: number, w: number, sky: number) {
    const reach = Math.min(BURST_SHEETS[0].middle * size, w * 0.3);
    const side = Math.min(reach * 0.8, w * 0.24);
    const top = Math.min(reach, sky * 0.6);
    return { cx: side + x * (w - 2 * side), cy: top + y * Math.max(0, sky - top) };
}

function drawBurst(context: CanvasRenderingContext2D, kind: number, frame: number, cx: number, cy: number, size: number) {
    const image = canvasImage(SHEETS[kind]);
    if (!image.complete || image.naturalWidth === 0) return;
    const sheet = BURST_SHEETS[kind];
    const fw = image.naturalWidth / sheet.columns;
    const fh = image.naturalHeight / (sheet.frames / sheet.columns);
    const dot = size * sheet.scale;
    context.drawImage(
        image,
        (frame % sheet.columns) * fw,
        Math.floor(frame / sheet.columns) * fh,
        fw,
        fh,
        cx - (sheet.w * dot) / 2,
        cy - sheet.middle * dot,
        sheet.w * dot,
        sheet.h * dot,
    );
}

/** How wide the image of a digit is: a share of the sky, and never so large that it sticks out at the top. */
const digitWidth = (share: number, w: number, text: number) => Math.min(w * share, 170 * share, text * 1.3);

/** A digit of sparks; `x` and `y` are where its middle stands. */
function drawDigit(context: CanvasRenderingContext2D, digit: number, frame: number, x: number, y: number, width: number) {
    const image = canvasImage(DIGITS[digit]);
    if (frame < 0 || !image.complete || image.naturalWidth === 0) return;
    const fw = image.naturalWidth / DIGIT.columns;
    const fh = image.naturalHeight / (DIGIT.frames / DIGIT.columns);
    const pixel = width / DIGIT.w;
    context.drawImage(
        image,
        (frame % DIGIT.columns) * fw,
        Math.floor(frame / DIGIT.columns) * fh,
        fw,
        fh,
        x - DIGIT.x * pixel,
        y - DIGIT.y * pixel,
        width,
        DIGIT.h * pixel,
    );
}

function drawYear(context: CanvasRenderingContext2D, w: number, text: number, year: number, frameOf: (at: number) => number) {
    const size = digitWidth(0.21, w, text);
    const digits = String(year).split('').map(Number);
    digits.forEach((digit, at) => {
        drawDigit(context, digit, frameOf(at), w / 2 + (at - (digits.length - 1) / 2) * size * 1.07, text, size);
    });
}

function drawShow(context: CanvasRenderingContext2D, w: number, sky: number, floor: number, text: number, year: number, t: number) {
    for (let slot = 0; slot < SLOTS.length; slot += 1) {
        const shot = shotAt(slot, t);
        if (!shot.on) continue;
        const { kind } = SLOTS[slot];
        const { cx, cy } = centre(shot.x, shot.y, shot.size * BURST_SHEETS[kind].scale, w, sky);
        if (shot.age >= 0) {
            drawBurst(context, kind, burstFrame(BURST_SHEETS[kind], shot.age), cx, cy, shot.size);
            continue;
        }
        // Fast away and slow at the top, with a little wobble.
        const left = -shot.age / RISE_SECONDS;
        const x = Math.round(cx + shot.from * w * left + Math.sin(shot.age * 19) * left);
        let y = Math.round(cy + (floor - cy) * left * left);
        const shown = Math.min(1, (1 - left) * 8);
        for (const { color, opacity, long } of TAIL) {
            context.globalAlpha = shown * opacity;
            context.fillStyle = color;
            context.fillRect(x, y, 1, long);
            y += long;
        }
        context.globalAlpha = 1;
    }
    // From left to right, each a fraction later.
    drawYear(context, w, text, year, (at) => digitFrame(yearAge(t - at * 0.14)));
    const count = countdownAt(t);
    if (count === 0) return;
    const size = digitWidth(0.3, w, text);
    if (count >= 10) {
        drawDigit(context, 1, DIGIT_FULL, w / 2 - size / 2, text, size);
        drawDigit(context, 0, DIGIT_FULL, w / 2 + size / 2, text, size);
    } else {
        drawDigit(context, count, DIGIT_FULL, w / 2, text, size);
    }
}

function drawStill(context: CanvasRenderingContext2D, w: number, sky: number, text: number, moment: NewYearMoment) {
    // Nothing hangs there yet in the last minute: a still picture does not count down.
    if (moment.phase !== 'show') return;
    for (const { kind, frame, x, y, size } of STILL_SHOTS) {
        const { cx, cy } = centre(x, y, size, w, sky);
        drawBurst(context, kind, frame, cx, cy, size);
    }
    drawYear(context, w, text, moment.year, () => DIGIT_FULL);
}

/** The light of a fresh burst on what stands below: `children` is the same picture by day. */
export function Glow({ moment, clock, strength, zIndex, children }: { moment: NewYearMoment; clock: IslandClock; strength: number; zIndex: number; children: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(
        () =>
            clock.listen(() => {
                if (ref.current) ref.current.style.opacity = String(flashAt(secondsOf(moment)) * strength);
            }),
        [clock, moment, strength],
    );
    return (
        <div ref={ref} aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ zIndex, opacity: 0 }}>
            {children}
        </div>
    );
}

/** A show of its own, that starts now: for whoever got the hat, also days later (`NewYearGift.tsx`). */
export function useOwnShow(year: number, start: number): NewYearMoment {
    return useMemo(() => ({ phase: 'show', at: start + 400, year, offset: 0, rehearsal: true }), [year, start]);
}
