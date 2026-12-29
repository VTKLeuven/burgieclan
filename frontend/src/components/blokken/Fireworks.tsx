'use client';

import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { canvasImage, type IslandClock } from './Island';
import type { NewYearMoment } from './lib/nieuwjaar';
import { PIXEL } from './lib/pixel';
import {
    BURST,
    BURST_KINDS,
    DIGIT,
    RISE_SECONDS,
    SLOTS,
    STILL_SHOTS,
    countdownAt,
    countdownFrame,
    flashAt,
    shotAt,
    yearFrame,
} from './lib/vuurwerk';

/**
 * The fireworks of New Year's Eve, in the sky above every island (`Island.tsx`) and above the building
 * site (`StartPage.tsx`): the last ten seconds count down, at midnight three rockets burst together, and
 * then the new year stands there in sparks. Half an hour long, in waves. Ported from `Middernacht.tsx` in
 * vtk-app, here on one canvas; what hangs where at which second is `lib/vuurwerk.ts`, the same file.
 *
 * The canvas counts in pixels of the drawing (`SHARP` of its own per pixel) and the browser enlarges it,
 * so an island over a whole wide screen costs no more than one in a card. With reduced motion it is one
 * still picture, without the countdown.
 */
const SHARP = 3;
const SHEETS = BURST_KINDS.map((kind) => `/images/blokken/middernacht-${kind}.png`);
const DIGITS = '/images/blokken/middernacht-cijfers.png';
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
        const pending = [...SHEETS, DIGITS].map(canvasImage).filter((image) => !image.complete);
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
    const reach = Math.min(BURST.middle * size, w * 0.3);
    const side = Math.min(reach * 0.8, w * 0.24);
    const top = Math.min(reach, sky * 0.6);
    return { cx: side + x * (w - 2 * side), cy: top + y * Math.max(0, sky - top) };
}

function drawBurst(context: CanvasRenderingContext2D, kind: number, frame: number, cx: number, cy: number, size: number) {
    const sheet = canvasImage(SHEETS[kind]);
    if (!sheet.complete || sheet.naturalWidth === 0) return;
    const fw = sheet.naturalWidth / BURST.columns;
    const fh = (fw * BURST.h) / BURST.w;
    context.drawImage(
        sheet,
        (frame % BURST.columns) * fw,
        Math.floor(frame / BURST.columns) * fh,
        fw,
        fh,
        cx - (BURST.w * size) / 2,
        cy - BURST.middle * size,
        BURST.w * size,
        BURST.h * size,
    );
}

function drawDigit(context: CanvasRenderingContext2D, digit: number, frame: number, x: number, y: number, size: number) {
    const sheet = canvasImage(DIGITS);
    if (!sheet.complete || sheet.naturalWidth === 0) return;
    const fw = sheet.naturalWidth / DIGIT.frames;
    const fh = sheet.naturalHeight / 10;
    context.drawImage(sheet, frame * fw, digit * fh, fw, fh, x, y, DIGIT.w * size, DIGIT.h * size);
}

function drawYear(context: CanvasRenderingContext2D, w: number, text: number, year: number, frameOf: (at: number) => number) {
    const size = 1.5;
    const digits = String(year).split('').map(Number);
    const left = Math.round((w - (DIGIT.step * (digits.length - 1) + DIGIT.w) * size) / 2);
    digits.forEach((digit, at) => {
        const frame = frameOf(at);
        if (frame >= 0) drawDigit(context, digit, frame, left + at * DIGIT.step * size, text - (DIGIT.h * size) / 2, size);
    });
}

function drawShow(context: CanvasRenderingContext2D, w: number, sky: number, floor: number, text: number, year: number, t: number) {
    for (let slot = 0; slot < SLOTS.length; slot += 1) {
        const shot = shotAt(slot, t);
        if (!shot.on) continue;
        const { cx, cy } = centre(shot.x, shot.y, shot.size, w, sky);
        if (shot.age >= 0) {
            drawBurst(context, SLOTS[slot].kind, Math.min(BURST.frames - 1, Math.floor(shot.age * BURST.fps)), cx, cy, shot.size);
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
    drawYear(context, w, text, year, (at) => yearFrame(t - at * 0.12));
    const count = countdownAt(t);
    if (count === 0) return;
    const size = 2;
    const digits = count >= 10 ? [1, count - 10] : [count];
    digits.forEach((digit, at) => {
        const shift = digits.length > 1 ? (at - 0.5) * DIGIT.step * size : 0;
        drawDigit(context, digit, countdownFrame(t), Math.round((w - DIGIT.w * size) / 2 + shift), text - (DIGIT.h * size) / 2, size);
    });
}

function drawStill(context: CanvasRenderingContext2D, w: number, sky: number, text: number, moment: NewYearMoment) {
    // Nothing hangs there yet in the last minute: a still picture does not count down.
    if (moment.phase !== 'show') return;
    for (const { kind, frame, x, y, size } of STILL_SHOTS) {
        const { cx, cy } = centre(x, y, size, w, sky);
        drawBurst(context, kind, frame, cx, cy, size);
    }
    drawYear(context, w, text, moment.year, () => DIGIT.hold);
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
