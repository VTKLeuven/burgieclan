'use client';

import { useEffect, useRef, useState } from 'react';
import { canvasImage, useCanvas, type IslandClock } from './Island';
import { secondsLeft, type NewYear } from './lib/oudjaar';
import { PIXEL } from './lib/pixel';

/**
 * The fireworks above an island on New Year's Eve and New Year's Day (`lib/oudjaar.ts`). Ported from
 * `Vuurwerk.tsx` in vtk-app; drawn on one canvas. Every burst is a sheet of frames made by
 * `scripts/blokken/vuurwerk.py` there, and the year stands in the sky digit by digit. With reduced motion
 * the fireworks hang still in the air.
 */

/** How the sheets are laid out, the same as in `vuurwerk.py`. */
const FRAMES = 24;
const COLS = 6;
const ROWS = FRAMES / COLS;
const EASE = 1.5;
const CELL = { w: 80, h: 100, x: 40, y: 40 };
const DIGIT = { w: 28, h: 44, x: 14, y: 19 };

const LIFE = { rood: 2.2, blauw: 2.2, groen: 2.2, paars: 2.2, goud: 3.2, hart: 2.4 } as const;
const DIGIT_LIFE = 4.6;
/** On this frame a digit is complete, and a burst at its best. */
const DIGIT_FULL = 9;
const BURST_FULL = 10;

/** How long a rocket climbs before it bursts, in seconds. */
const RISE = 0.9;
/** Above everything, like Santa. */
const SKY = 100000;
/** This much sky comes above the city, as a share of its width. */
export const FIREWORK_SKY = 0.72;
/** How wide an image is compared with the island. */
const BURST_WIDTH = 0.44;
const DIGIT_WIDTH = 0.21;

type Kind = keyof typeof LIFE;
/** When it bursts, where (as a share of the width and of the sky), which one, and how large. */
type Shot = [at: number, x: number, y: number, kind: Kind, size?: number];
type Show = { loop: number; year: number | null; shots: Shot[] };

/** Every show goes round: the last spark is out before it starts again. */
const SHOWS: Record<'avond' | 'middernacht' | 'nieuwjaar', Show> = {
    // A rocket now and then.
    avond: {
        loop: 17,
        year: null,
        shots: [
            [1.4, 0.3, 0.42, 'rood'],
            [6.8, 0.7, 0.34, 'goud'],
            [12.6, 0.48, 0.5, 'blauw'],
        ],
    },
    middernacht: {
        loop: 16,
        year: 1,
        shots: [
            [2.1, 0.22, 0.82, 'rood'],
            [2.7, 0.78, 0.8, 'groen'],
            [3.9, 0.5, 0.84, 'blauw'],
            [5.9, 0.26, 0.36, 'goud', 1.15],
            [6.6, 0.74, 0.42, 'paars'],
            [7.8, 0.48, 0.3, 'rood', 1.2],
            [8.9, 0.2, 0.66, 'groen'],
            [9.4, 0.8, 0.62, 'goud'],
            [10.6, 0.5, 0.48, 'hart', 1.1],
            [11.6, 0.24, 0.34, 'blauw'],
            [12.1, 0.76, 0.36, 'rood'],
            [12.7, 0.5, 0.62, 'paars', 1.2],
        ],
    },
    nieuwjaar: {
        loop: 18,
        year: 1,
        shots: [
            [2.6, 0.24, 0.82, 'rood'],
            [3.6, 0.76, 0.82, 'blauw'],
            [7.2, 0.3, 0.4, 'goud', 1.1],
            [9.4, 0.72, 0.46, 'groen'],
            [11.6, 0.44, 0.36, 'paars', 1.15],
            [13.8, 0.68, 0.6, 'rood'],
        ],
    },
};

const sheet = (name: string | number) => `/images/blokken/vuurwerk-${name}.png`;

export function EveningFireworks({ newYear, clock, still, width, height }: { newYear: NewYear; clock: IslandClock; still: boolean; width: number; height: number }) {
    const { phase, year } = newYear;
    if (phase === 'aftellen') return <Countdown width={width} />;
    // Another show starts at its beginning: at midnight the year is there at once.
    return <Sky key={phase} show={SHOWS[phase]} year={year} clock={clock} still={still} width={width} height={height} />;
}

type Burst = { uri: string; life: number; cell: typeof CELL; full: number; at: number; x: number; y: number; width: number };

function Sky({ show, year, clock, still, width, height }: { show: Show; year: number; clock: IslandClock; still: boolean; width: number; height: number }) {
    const sky = width * FIREWORK_SKY;
    const ground = height * 0.8;
    const digits = show.year === null ? [] : [...String(year)];
    const bursts: Burst[] = [
        ...show.shots.slice(0, still ? 3 : undefined).map(([at, x, y, kind, size = 1]) => ({
            uri: sheet(kind),
            life: LIFE[kind],
            cell: CELL,
            full: BURST_FULL,
            at,
            x: x * width,
            y: y * sky,
            width: BURST_WIDTH * size * width,
        })),
        ...digits.map((digit, index) => ({
            uri: sheet(digit),
            life: DIGIT_LIFE,
            cell: DIGIT,
            full: DIGIT_FULL,
            at: (show.year ?? 0) + index * 0.14,
            x: (0.5 + (index - (digits.length - 1) / 2) * 0.225) * width,
            y: 0.42 * sky,
            width: DIGIT_WIDTH * width,
        })),
    ];
    const begin = useRef<number | null>(null);
    const spark = Math.max(1.5, width / 180);

    const draw = (context: CanvasRenderingContext2D, time: number) => {
        begin.current ??= time;
        const now = (time - begin.current) % show.loop;
        for (const burst of bursts) {
            const age = now - burst.at;
            if (!still && age < 0 && age >= -RISE) {
                // The rocket with its little tail, before it bursts.
                const share = (age + RISE) / RISE;
                const up = 1 - (1 - share) * (1 - share);
                const start = burst.x + (width / 2 - burst.x) * 0.4;
                const x = start + (burst.x - start) * up;
                const y = ground + (burst.y - ground) * up;
                for (let index = 0; index < 5; index += 1) {
                    context.globalAlpha = 1 - index / 5;
                    context.fillStyle = index === 0 ? PIXEL.white : PIXEL.yellow;
                    context.fillRect(x - spark / 2, y + index * spark * 2, spark, spark);
                }
                context.globalAlpha = 1;
                continue;
            }
            if (!still && (age < 0 || age >= burst.life)) continue;
            const image = canvasImage(burst.uri);
            if (!image.complete || image.naturalWidth === 0) continue;
            const frame = still ? burst.full : Math.min(FRAMES - 1, Math.floor(FRAMES * Math.pow(age / burst.life, 1 / EASE)));
            const w = image.naturalWidth / COLS;
            const h = image.naturalHeight / ROWS;
            const pixel = burst.width / burst.cell.w;
            context.drawImage(
                image,
                (frame % COLS) * w,
                Math.floor(frame / COLS) * h,
                w,
                h,
                burst.x - burst.cell.x * pixel,
                burst.y - burst.cell.y * pixel,
                burst.width,
                burst.cell.h * pixel,
            );
        }
    };
    const canvas = useCanvas(width, height, clock, draw, [...new Set(bursts.map((burst) => burst.uri))]);
    return <canvas ref={canvas} aria-hidden="true" className="pointer-events-none absolute top-0 left-0" style={{ width, height, zIndex: SKY }} />;
}

/** The last ten seconds of the year, in large digits above the city. */
function Countdown({ width }: { width: number }) {
    const [left, setLeft] = useState(secondsLeft);
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout>;
        const tick = () => {
            setLeft(secondsLeft());
            timer = setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
        };
        timer = setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
        return () => clearTimeout(timer);
    }, []);
    const w = width * 0.3;
    const h = (w * DIGIT.h) / DIGIT.w;
    return (
        <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 flex justify-center"
            style={{ top: 0.42 * width * FIREWORK_SKY - (h * DIGIT.y) / DIGIT.h, height: h, zIndex: SKY }}
        >
            {[...String(left)].map((digit, index) => (
                <span
                    key={index}
                    style={{
                        width: w,
                        height: h,
                        backgroundImage: `url(${sheet(digit)})`,
                        backgroundSize: `${w * COLS}px ${h * ROWS}px`,
                        backgroundPosition: `${-(DIGIT_FULL % COLS) * w}px ${-Math.floor(DIGIT_FULL / COLS) * h}px`,
                        imageRendering: 'pixelated',
                    }}
                />
            ))}
        </div>
    );
}
