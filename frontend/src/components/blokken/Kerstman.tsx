'use client';

import { useEffect, useRef } from 'react';
import { canvasImage, useCanvas, type IslandClock } from './Island';
import { BOB, SLEIGH_HEADINGS, chance, flyAt, sleighPixel, type Flight } from './lib/kerst';
import { t } from './lib/lang';
import { PIXEL } from './lib/pixel';
import { presentSprite, sleighSize, sleighSprite, type Look, type StreetSprite } from './lib/sprites';

/**
 * Santa flying over the city on Christmas Day: the sleigh with galloping reindeer bobbing up and down, a
 * trail of little stars, presents he drops that vanish into the city with a glint, snow over everything,
 * and now and then "Ho ho ho!". He is bigger than the traffic (`sleighPixel`), and always lit: at night a
 * light glows around the sleigh, so he and his presents are drawn in daylight.
 *
 * Everything follows the clock of the island. With reduced motion he hangs still in the sky, without
 * stars and without presents. Ported from `Kerstman.tsx` in vtk-app; here all on one canvas above the
 * city, and the shadow as an element under the buildings.
 */

/** Where the parts are on the island, in CSS pixels. */
export type Sky = {
    scale: number;
    /** As with the traffic: on a big island a bit bigger, or he is a speck. */
    grow: number;
    left: number;
    /** The top of the ground, with the sky above it already counted. */
    top: number;
    width: number;
    height: number;
};

const FRAMES = 4;
/** Above everything: he flies higher than any building. */
const SKY = 100000;
const TRAIL = 14;
const TRAIL_LIFE = 0.9;
/** How far behind the middle of the figure the sleigh itself is, in pixels of its drawing. */
const BACK = 12;
const PRESENTS = 3;
const PRESENT_EVERY = 1.7;
const GRAVITY = 90;
/** At this height a present vanishes into the city, with a glint. */
const LAND = 14;
const POOF = 0.45;
const SNOW = 36;
const BUBBLE_EVERY = 9;
const BUBBLE_FOR = 2.4;
const BUBBLE = { width: 74, height: 22 };
const TAIL = 8;
/** This many pixels above the sleigh the balloon needs. */
export const BUBBLE_ROOM = BUBBLE.height + 10;
/** Three rings over each other: a glow in steps, as in pixel art, without a gradient. */
const RINGS = [1, 0.72, 0.46];

function sleighAt(flight: Flight, clock: number) {
    const at = flyAt(flight, flight.speed * clock);
    return { x: at.x, y: at.y, z: at.z + BOB * Math.sin(clock * 2.6), heading: flight.facing[at.part], frame: Math.floor(clock * 7) % FRAMES };
}

/** An image of a street sprite, ready on the canvas; nothing yet while it loads. */
function drawSprite(context: CanvasRenderingContext2D, sprite: StreetSprite, x: number, y: number, width: number, height: number) {
    const image = canvasImage(sprite.uri);
    if (image.complete && image.naturalWidth > 0) context.drawImage(image, x, y, width, height);
}

/** A little star in pixels: a plus sign. */
function star(context: CanvasRenderingContext2D, x: number, y: number, size: number, color: string) {
    const bar = Math.max(1, Math.round(size / 3));
    context.fillStyle = color;
    context.fillRect(x, y + (size - bar) / 2, size, bar);
    context.fillRect(x + (size - bar) / 2, y, bar, size);
}

/** His shadow on the ground, under the buildings: put it straight after the ground. */
export function SleighShadow({ flight, sky, clock }: { flight: Flight; sky: Sky; clock: IslandClock }) {
    const { scale, grow, left, top } = sky;
    const ref = useRef<HTMLSpanElement>(null);
    const width = sleighSize().w * 0.6 * sleighPixel(scale, grow);
    const height = width * 0.3;
    useEffect(
        () =>
            clock.listen((time) => {
                const element = ref.current;
                if (!element) return;
                const { x, y, z } = sleighAt(flight, time);
                element.style.opacity = String(Math.max(0.06, 0.22 - z * 0.0018));
                element.style.transform = `translate(${(left + x - y) * scale - width / 2}px, ${(top + 1 + (x + y) / 2) * scale - height / 2}px)`;
            }),
        [clock, flight, left, top, scale, width, height],
    );
    return <span ref={ref} aria-hidden="true" className="pointer-events-none absolute top-0 left-0" style={{ width, height, borderRadius: height / 2, background: PIXEL.navy, zIndex: 1 }} />;
}

export function Kerstman({ flight, sky, look, still, clock }: { flight: Flight; sky: Sky; look: Look; still: boolean; clock: IslandClock }) {
    const { scale, grow, left, top, width, height } = sky;
    const pixel = sleighPixel(scale, grow);
    const size = sleighSize();
    const lit: Look = { theme: look.theme, night: false };
    const bubble = t('Ho ho ho!', 'Ho ho ho!');

    const draw = (context: CanvasRenderingContext2D, time: number) => {
        const project = (x: number, y: number, z: number) => ({ x: (left + x - y) * scale, y: (top + 1 + (x + y) / 2 - z) * scale });

        if (!still) {
            // A little star behind the sleigh: it stays where he passed, sinks and fades.
            const back = (BACK * pixel) / scale;
            for (let index = 0; index < TRAIL; index += 1) {
                const starSize = (index % 3 === 0 ? 8 : 6) * Math.max(1, pixel * 0.8);
                const phase = (index / TRAIL) * TRAIL_LIFE;
                const born = Math.floor((time - phase) / TRAIL_LIFE) * TRAIL_LIFE + phase;
                const age = (time - born) / TRAIL_LIFE;
                const at = flyAt(flight, flight.speed * born);
                const heading = flight.facing[at.part];
                const x = at.x - (heading === 0 ? back : heading === 2 ? -back : 0);
                const y = at.y - (heading === 1 ? back : heading === 3 ? -back : 0);
                const z = at.z + BOB * Math.sin(born * 2.6) + 7 - age * 8;
                const twinkle = (0.55 + 0.45 * Math.abs(Math.sin(time * 9 + index * 1.7))) * (1 - age * 0.4);
                const point = project(x, y, z);
                const shown = starSize * twinkle;
                context.globalAlpha = Math.max(0, (1 - age) * 0.95);
                star(
                    context,
                    point.x + (chance(index * 5 + 1) - 0.5) * 16 * age - shown / 2,
                    point.y + (chance(index * 5 + 2) - 0.5) * 8 * age - shown / 2,
                    shown,
                    [PIXEL.yellow, PIXEL.white, PIXEL.gold][index % 3],
                );
            }
            context.globalAlpha = 1;

            // A present: it falls out of the sleigh, drifts along a bit, and vanishes into the city with a glint.
            const near = pixel / (scale * grow);
            for (let index = 0; index < PRESENTS; index += 1) {
                const sprite = presentSprite(index, lit);
                const w = sprite.w * scale * grow;
                const h = sprite.h * scale * grow;
                const cycle = PRESENTS * PRESENT_EVERY;
                const phase = index * PRESENT_EVERY;
                const born = Math.floor((time - phase) / cycle) * cycle + phase;
                const age = time - born;
                const from = flyAt(flight, flight.speed * born);
                const start = from.z + BOB * Math.sin(born * 2.6) + 4;
                const falls = Math.sqrt((2 * Math.max(1, start - LAND)) / GRAVITY);
                const down = Math.min(age, falls);
                const drift = flyAt(flight, flight.speed * (born + down * 0.4));
                const z = start - 0.5 * GRAVITY * down * down;
                const drop = down / falls;
                const poof = Math.max(0, (age - falls) / POOF);
                if (age >= falls + POOF) continue;
                const point = project(drift.x, drift.y, z);
                const grown = (near - (near - 1) * drop) * (1 + poof * 0.5);
                context.globalAlpha = 1 - poof;
                drawSprite(context, sprite, point.x - (w * grown) / 2, point.y - h / 2 - (h * grown) / 2, w * grown, h * grown);
                if (poof > 0) {
                    const glint = Math.max(4, 5 * scale * grow);
                    for (let corner = 0; corner < 4; corner += 1) {
                        const angle = Math.PI / 4 + (corner * Math.PI) / 2;
                        const away = 4 + poof * 22;
                        star(context, point.x + Math.cos(angle) * away - glint / 2, point.y - h / 2 + Math.sin(angle) * away - glint / 2, glint, corner % 2 ? PIXEL.white : PIXEL.yellow);
                    }
                }
            }
            context.globalAlpha = 1;
        }

        // The sleigh, and at night a light around it that beats softly.
        const sleigh = sleighAt(flight, time);
        const at = project(sleigh.x, sleigh.y, sleigh.z);
        if (look.night) {
            const glow = size.w * pixel * 1.3 * (1 + 0.06 * Math.sin(time * 3));
            const middle = at.y + (size.depth / 4 - size.h / 2) * pixel;
            context.globalAlpha = 0.09 * (0.85 + 0.15 * Math.sin(time * 3));
            context.fillStyle = PIXEL.tiles.yellow;
            for (const part of RINGS) {
                context.beginPath();
                context.arc(at.x, middle, (glow * part) / 2, 0, Math.PI * 2);
                context.fill();
            }
            context.globalAlpha = 1;
        }
        const sprite = sleighSprite(sleigh.frame, SLEIGH_HEADINGS[sleigh.heading], lit);
        const sw = sprite.w * pixel;
        const sh = sprite.h * pixel;
        drawSprite(context, sprite, at.x - sw / 2, at.y + ((sprite.x + sprite.y) / 4) * pixel - sh, sw, sh);

        // Snow, over the whole island.
        context.fillStyle = PIXEL.white;
        context.globalAlpha = 0.92;
        for (let index = 0; index < SNOW; index += 1) {
            const flake = chance(index * 13 + 4) < 0.25 ? 4 : chance(index * 13 + 7) < 0.5 ? 3 : 2;
            const startX = chance(index * 13 + 1) * width;
            const startY = chance(index * 13 + 2) * height;
            const speed = 12 + chance(index * 13 + 3) * 16;
            const sway = 3 + chance(index * 13 + 5) * 6;
            const phase = chance(index * 13 + 6) * Math.PI * 2;
            context.fillRect(startX + Math.sin(time * 0.9 + phase) * sway, ((startY + speed * time) % (height + 6)) - 3, flake, flake);
        }
        context.globalAlpha = 1;

        // "Ho ho ho!", every so many seconds above the sleigh; at the edge it slides aside and the tip still points at him.
        if (still) return;
        const moment = (time + 3) % BUBBLE_EVERY;
        const open = moment < BUBBLE_FOR ? Math.min(1, moment / 0.2, (BUBBLE_FOR - moment) / 0.25) : 0;
        if (open <= 0) return;
        const lift = (size.h - size.depth / 4) * pixel;
        const from = Math.min(Math.max(at.x - BUBBLE.width / 2, 0), width - BUBBLE.width);
        const tail = Math.min(Math.max(at.x - from, 10), BUBBLE.width - 10);
        const bubbleTop = at.y - lift - BUBBLE.height - 6;
        const grown = 0.5 + 0.5 * open;
        context.save();
        context.globalAlpha = open;
        context.translate(from + BUBBLE.width / 2, bubbleTop + BUBBLE.height / 2);
        context.scale(grown, grown);
        context.translate(-BUBBLE.width / 2, -BUBBLE.height / 2);
        context.fillStyle = PIXEL.white;
        context.strokeStyle = PIXEL.navy;
        context.lineWidth = 1.5;
        context.beginPath();
        context.roundRect(0, 0, BUBBLE.width, BUBBLE.height, 8);
        context.fill();
        context.stroke();
        context.beginPath();
        context.moveTo(tail - TAIL / 2, BUBBLE.height - 0.75);
        context.lineTo(tail, BUBBLE.height + TAIL / 2 + 0.5);
        context.lineTo(tail + TAIL / 2, BUBBLE.height - 0.75);
        context.fill();
        context.stroke();
        context.fillRect(tail - TAIL / 2 + 1, BUBBLE.height - 2.5, TAIL - 2, 2);
        context.fillStyle = PIXEL.navy;
        context.font = '700 11px system-ui, sans-serif';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillText(bubble, BUBBLE.width / 2, BUBBLE.height / 2 + 0.5);
        context.restore();
    };

    const uris = [
        ...Array.from({ length: FRAMES }, (_, frame) => SLEIGH_HEADINGS.map((heading) => sleighSprite(frame, heading, lit).uri)).flat(),
        ...Array.from({ length: PRESENTS }, (_, index) => presentSprite(index, lit).uri),
    ];
    const ref = useCanvas(width, height, clock, draw, uris);
    return <canvas ref={ref} aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ width, height, zIndex: SKY + 2 }} />;
}
