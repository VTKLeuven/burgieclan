#!/usr/bin/env node
/**
 * Draws the snow on the roofs of every drawing of Leuven (src/components/scenery/snowCaps.ts). Run it again after changing
 * the drawing in scenery/leuven.ts:  npm run snow:caps
 *
 * It renders the drawing in a browser, reads off where the skyline is, and lays snow on it: much where
 * it is flat, none on walls and spires. Needs Playwright's Chromium (npx playwright install chromium),
 * or another one in CHROMIUM.
 */
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { DRAWINGS, PAGE_SCENERY_FROM, pageStreet } from '../src/components/scenery/leuven.ts';

const TARGET = new URL('../src/components/scenery/snowCaps.ts', import.meta.url);

/** For every half unit from left to right: how far down the drawing starts, or null where there is none. */
async function skyline(page, drawing, { width, height }) {
    // The gilded pins are too thin to carry snow.
    const markup = drawing
        .replace(/<(path|circle|rect)[^>]*fill="var\(--scene-gold\)"[^>]*\/>/g, '')
        .replace(/var\(--[\w-]+\)/g, '#000');
    return page.evaluate(async ({ markup, width, height }) => {
        const image = new Image();
        image.src = 'data:image/svg+xml,' + encodeURIComponent(
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width / 2} ${height / 2}" width="${width}" height="${height}">${markup}</svg>`,
        );
        await image.decode();
        const context = new OffscreenCanvas(width, height).getContext('2d');
        context.drawImage(image, 0, 0);
        const { data } = context.getImageData(0, 0, width, height);
        return Array.from({ length: width }, (_, x) => {
            for (let y = 0; y < height; y++) if (data[(y * width + x) * 4 + 3] >= 128) return y / 2;
            return null;
        });
    }, { markup, width: width * 2, height: height * 2 });
}

const around = (line, pick, reach) => line.map((_, i) => pick(...line.slice(Math.max(0, i - reach), i + reach + 1)));

/** Leaves out the points that lie on the line between their neighbours anyway. */
function simplify(points, tolerance = 0.25) {
    if (points.length < 3) return points;
    const [ax, ay] = points[0];
    const [bx, by] = points.at(-1);
    const length = Math.hypot(bx - ax, by - ay) || 1;
    let far = 0;
    let index = 0;
    points.forEach(([x, y], i) => {
        const distance = Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / length;
        if (distance > far) [far, index] = [distance, i];
    });
    if (far <= tolerance) return [points[0], points.at(-1)];
    return [...simplify(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(points.slice(index), tolerance)];
}

/** As a path of steps, in tenths rounded from the start so that the rounding does not add up. */
function relative(points) {
    const tenths = points.map((point) => point.map((value) => Math.round(value * 10)));
    const steps = tenths.slice(1).map(([x, y], i) => `${(x - tenths[i][0]) / 10} ${(y - tenths[i][1]) / 10}`);
    return `M${tenths[0][0] / 10} ${tenths[0][1] / 10}l${steps.join(' ')}z`;
}

/** Snow on a skyline, `most` deep, only between two places in half units. */
function snow(line, most, ground, start = 0, stop = line.length) {
    // Snow bridges the notches between pinnacles. Where nothing stands, the "roof" is far below the street.
    const top = around(around(line.map((y) => y ?? 999), Math.min, 3), Math.max, 3);
    const depth = new Array(top.length).fill(0);
    let from = 0;
    for (let i = 1; i <= top.length; i++) {
        // A jump is a wall: the snow ends there and starts again on the next roof.
        if (i < top.length && Math.abs(top[i] - top[i - 1]) < 1.8) continue;
        const wide = i - from;
        if (wide > 5 && top[from] < ground - 3) {
            for (let k = from; k < i; k++) {
                const a = Math.max(from, k - 3);
                const b = Math.min(i - 1, k + 3);
                const slope = Math.abs(top[b] - top[a]) / ((b - a) / 2 || 1);
                const flat = Math.max(0, Math.min(1, 1 - (slope - 0.7) / 1.5));
                const edge = Math.min(1, (Math.min(k - from, i - 1 - k) + 0.6) / 5);
                depth[k] = Math.min(most, wide * 0.16) * flat * Math.sqrt(1 - (1 - edge) ** 2) * (0.86 + 0.14 * Math.sin(k * 0.11));
            }
        }
        from = i;
    }
    const smooth = depth.map((value, i) => {
        const near = depth.slice(Math.max(0, i - 2), i + 3);
        return value ? near.reduce((sum, v) => sum + v, 0) / near.length : 0;
    });

    smooth.fill(0, 0, start).fill(0, stop);

    // The skyline was read in half units: without its little steps the outline needs far fewer points.
    const roof = top.map((y, i) => {
        const near = top.slice(Math.max(0, i - 2), i + 3).filter((other) => Math.abs(other - y) < 1.8);
        return near.reduce((sum, v) => sum + v, 0) / near.length;
    });

    const outline = (drop) => {
        let d = '';
        for (let i = 0; i < smooth.length; i++) {
            if (smooth[i] < 0.15) continue;
            let end = i;
            while (end < smooth.length && smooth[end] >= 0.15 && (end === i || Math.abs(top[end] - top[end - 1]) < 1.8)) end++;
            const xs = Array.from({ length: end - i }, (_, k) => i + k);
            const upper = xs.map((k) => [k / 2, roof[k] - smooth[k]]);
            // The lower edge hangs over the roof a little, unevenly.
            const lower = xs.map((k) => [k / 2, roof[k] + drop + smooth[k] * (0.32 + 0.24 * Math.sin(k * 0.42) + 0.14 * Math.sin(k * 0.17))]).reverse();
            const points = [...simplify(upper), ...simplify(lower)];
            if (xs.length > 1) d += relative(points);
            i = end - 1;
        }
        return d;
    };
    // First its shadow, a little lower, then the snow.
    return `<path d="${outline(0.9)}" fill="var(--scene-snow-shade)"/><path d="${outline(0)}" fill="var(--scene-snow)"/>`;
}

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const page = await browser.newPage();
const home = DRAWINGS.leuven();
const roofs = {
    leuven: {
        behind: snow(await skyline(page, home.behind, home), 2.6, home.ground),
        front: snow(await skyline(page, home.front, home), 4.4, home.ground),
    },
};

// The other pages share the street on the left, so its snow is drawn once; each has its own from there on.
let streetSnow = '';
for (const [name, draw] of Object.entries(DRAWINGS)) {
    if (name === 'leuven') continue;
    const drawing = draw();
    const cut = PAGE_SCENERY_FROM * 2;
    streetSnow ||= snow(await skyline(page, pageStreet(), drawing), 2, drawing.ground, 0, cut);
    roofs[name] = {
        behind: snow(await skyline(page, drawing.behind, drawing), 2, drawing.ground, cut),
        front: snow(await skyline(page, drawing.front, drawing), 3.8, drawing.ground),
    };
}
await browser.close();

const entries = Object.entries(roofs).map(([name, { behind, front }]) => `    ${name}: {
        behind: '${behind}',
        front: '${front}',
    },
`);
const file = `/** The snow on the roofs of every drawing, made by scripts/snow-caps.mjs from leuven.ts. Do not edit it by hand. */

/** On the street at the back of every page but Home, left of its own scenery. */
export const PAGE_STREET_SNOW = '${streetSnow}';

/** Per drawing: on the houses at the back, and on the buildings and trees in front. */
export const ROOF_SNOW = {
${entries.join('')}};
`;
writeFileSync(TARGET, file);
console.log(`snowCaps.ts: ${file.length} characters`);
