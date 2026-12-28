/**
 * Three buildings of Leuven as flat SVG shapes, seen from the front, their proportions measured on
 * photos: the town hall, the university library and Arenberg castle. Each stands with its foot on
 * y = 0 and grows upwards (negative y), so `at()` puts it anywhere on a drawing's ground line.
 *
 * They are strings rather than JSX: hundreds of windows and dormers that never change, which React
 * then neither builds nor compares. Everything is drawn from constants in this file, never from
 * data. The colours are the `--scene-*` variables of globals.css, so one drawing serves day, dusk
 * and night.
 */

const paint = (name: string) => `var(--scene-${name})`;

export const SCENE = {
    far: paint('far'),
    mid: paint('mid'),
    tree: paint('tree'),
    tree2: paint('tree-2'),
    ground: paint('ground'),
    stone: paint('stone'),
    stoneShade: paint('stone-shade'),
    line: paint('line'),
    brick: paint('brick'),
    brickShade: paint('brick-shade'),
    wall: paint('wall'),
    wallShade: paint('wall-shade'),
    roof: paint('roof'),
    roofLight: paint('roof-light'),
    window: paint('window'),
    window2: paint('window-2'),
    arcade: paint('arcade'),
    clock: paint('clock'),
    clockHand: paint('clock-hand'),
    gold: paint('gold'),
    trim: paint('trim'),
    moon: paint('moon'),
    star: paint('star'),
} as const;

const range = (length: number) => Array.from({ length }, (_, index) => index);
/** One decimal is plenty at this size, and keeps the markup small. */
const r = (value: number) => +value.toFixed(1);

const path = (d: string, fill: string) => `<path d="${d}" fill="${fill}"/>`;
const paths = (shapes: string[], fill: string) => (shapes.length > 0 ? path(shapes.join(''), fill) : '');
const rect = (x: number, y: number, w: number, h: number, fill: string, radius = 0) =>
    `<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}"${radius ? ` rx="${radius}"` : ''} fill="${fill}"/>`;
const circle = (x: number, y: number, radius: number, fill: string) =>
    `<circle cx="${r(x)}" cy="${r(y)}" r="${r(radius)}" fill="${fill}"/>`;

// Outlines for `path`, so that all windows of one colour are a single element.
const box = (x: number, y: number, w: number, h: number) => `M${r(x)} ${r(y)}h${r(w)}v${r(h)}h${r(-w)}z`;
const arch = (x: number, y: number, w: number, h: number) =>
    `M${r(x)} ${r(y + h)}v${r(-h + w / 2)}a${r(w / 2)} ${r(w / 2)} 0 0 1 ${r(w)} 0v${r(h - w / 2)}z`;
const gothic = (x: number, y: number, w: number, h: number) =>
    `M${r(x)} ${r(y + h)}v${r(-h + w * 0.8)}q0 ${r(-w * 0.5)} ${r(w / 2)} ${r(-w * 0.8)}`
    + `q${r(w / 2)} ${r(w * 0.3)} ${r(w / 2)} ${r(w * 0.8)}v${r(h - w * 0.8)}z`;

/** The gilded pin on top of a spire. */
const vane = (x: number, y: number, fill: string, k = 1) =>
    path(`M${r(x - 0.5)} ${r(y)}v${r(-5 * k)}h1v${r(5 * k)}z`, fill) + circle(x, y - 5.6 * k, 1.1 * k, fill);

/** A drawing, once made, is kept: every page of a visit draws the same one. */
function once(draw: () => string): () => string {
    let drawn: string | undefined;
    return () => (drawn ??= draw());
}

/** The town hall: a long front of nine bays, a steep roof full of dormers and six stone turrets. 150 wide, 203 high. */
export const townHall = once(() => {
    const c = SCENE;
    const width = 150;
    const eave = -84;
    const ridge = -122;

    // An octagonal turret in two storeys, each with a balcony, under an openwork spire.
    const turret = (x: number, w: number, foot: number, top: number) => {
        const lower = foot - 18;
        const upper = lower - 15;
        const balcony = (y: number, bw: number) => rect(x - bw / 2, y - 3.4, bw, 3.4, c.stone) + path(box(x - bw / 2, y - 1, bw, 1), c.line);
        const rings = range(4).map((i) => {
            const y = top + ((upper - 3 - top) * (i + 1)) / 5;
            const half = (w * 0.34 * (i + 1)) / 5 + 1.1;
            return box(x - half, y, half * 2, 1.1);
        });
        return rect(x - w / 2, foot, w, -foot, c.stone)
            + rect(x + w * 0.18, foot, w * 0.32, -foot, c.stoneShade)
            + rect(x - w * 0.4, lower, w * 0.8, 18, c.stone)
            + rect(x + w * 0.14, lower, w * 0.26, 18, c.stoneShade)
            + paths([gothic(x - w * 0.24, lower + 4, w * 0.2, 11), gothic(x + w * 0.06, lower + 4, w * 0.2, 11)], c.window2)
            + balcony(foot, w + 5)
            + rect(x - w * 0.3, upper, w * 0.6, 15, c.stone)
            + rect(x + w * 0.1, upper, w * 0.2, 15, c.stoneShade)
            + path(gothic(x - w * 0.11, upper + 3.5, w * 0.22, 9), c.window2)
            + balcony(lower, w + 2)
            + balcony(upper, w - 1)
            + path(`M${r(x - w * 0.34)} ${r(upper - 3)}L${r(x)} ${r(top)}L${r(x + w * 0.34)} ${r(upper - 3)}z`, c.stone)
            + path(`M${r(x)} ${r(top)}L${r(x + w * 0.34)} ${r(upper - 3)}H${r(x + w * 0.08)}z`, c.stoneShade)
            + paths(rings, c.stone)
            + vane(x, top + 1, c.gold);
    };

    const bay = (width - 24) / 9;
    const floors: [number, number][] = [[-78, 20], [-52, 20], [-26, 16]];
    const dormers = [0, 1, 2].flatMap((row) => {
        const inset = 16 + row * 4;
        const count = 8 - row;
        const y = eave - 8 - row * 10;
        return range(count).map((i) => ({ x: inset + ((width - 2 * inset) * i) / (count - 1), y }));
    });

    return turret(22, 11, ridge + 10, -196)
        + turret(width - 22, 11, ridge + 10, -196)
        + path(`M6 ${eave}L20 ${ridge}H${width - 20}L${width - 6} ${eave}z`, c.roof)
        + paths(dormers.map(({ x, y }) => `M${r(x - 2.6)} ${r(y + 5)}v-4.5l2.6 -4l2.6 4v4.5z`), c.stone)
        + paths(dormers.map(({ x, y }) => box(x - 0.9, y + 0.8, 1.8, 3.6)), c.window2)
        + paths(range(28).map((i) => `M${21 + i * 4} ${ridge}l1.6 -4l1.6 4z`), c.stone)
        + rect(0, eave, width, -eave, c.stone)
        + paths(range(40).map((i) => box(8 + i * 3.4, eave - 4, 1.7, 4)), c.stone)
        + rect(6, eave - 4.6, width - 12, 1.2, c.stone)
        + paths(range(10).map((i) => box(12 + bay * i - 1.1, -82, 2.2, 76)), c.stoneShade)
        // The statues between the windows.
        + paths(range(10).flatMap((i) => [-60, -34].map((y) => `M${r(12 + bay * i - 1.9)} ${y}h3.8l-.9 5h-2z`)), c.line)
        + paths(range(9).flatMap((i) => floors.map(([y, h]) => gothic(12 + bay * i + bay * 0.25, y, bay * 0.5, h))), c.window)
        + paths(range(9).flatMap((i) => floors.map(([y, h]) => box(12 + bay * (i + 0.5) - 0.35, y + 3, 0.7, h - 3))), c.stoneShade)
        + paths([box(0, -57, width, 1), box(0, -31, width, 1), box(0, -83, width, 1.2)], c.line)
        // The stairs up to the door.
        + path(`M${width / 2 - 26} 0l14 -9h24l14 9z`, c.stoneShade)
        + path(box(width / 2 - 12, -10, 24, 1.2), c.line)
        + path(gothic(width / 2 - 3.5, -22, 7, 13), c.window)
        + turret(3, 13, eave - 4, -168)
        + turret(width - 3, 13, eave - 4, -168);
});

/** The university library: an arcade, a long row of tall windows, stepped gables and the clock tower. 200 wide, 193 high. */
export const library = once(() => {
    const c = SCENE;
    const width = 200;
    const eave = -45;
    const ridge = -67;
    const tower = 71;

    const storey = (w: number, y: number, h: number, openings: number) => {
        const step = w / openings;
        return rect(tower - w / 2, y, w, h, c.wall)
            + rect(tower + w * 0.18, y, w * 0.32, h, c.wallShade)
            + paths(range(openings).map((i) => arch(tower - w / 2 + step * (i + 0.22), y + 2.4, step * 0.56, h - 3.4)), c.window2)
            + rect(tower - w / 2 - 1.6, y - 2, w + 3.2, 2.2, c.trim);
    };
    const dormers = [{ y: -49.5, count: 15, inset: 16 }, { y: -58, count: 12, inset: 24 }].flatMap(({ y, count, inset }) =>
        range(count)
            .map((i) => ({ x: inset + ((width - 2 * inset) * i) / (count - 1), y }))
            // The middle gable stands in front of these.
            .filter(({ x }) => Math.abs(x - 100) >= 16));
    const steppedGable = (x: number, side: 1 | -1) =>
        path(`M${x} ${eave - 1}${`v-5h${r(side * 2.4)}`.repeat(5)}V${eave - 1}z`, c.trim) + vane(x + side * 10.5, -71, c.trim, 0.8);

    return rect(tower - 12, -122, 24, 60, c.wall)
        + rect(tower + 4, -122, 8, 60, c.wallShade)
        + paths([-78, -88, -98].flatMap((y) => [box(tower - 3.4, y, 2, 5), box(tower + 1.4, y, 2, 5)]), c.window2)
        + rect(tower - 14, -124, 28, 3, c.trim)
        + circle(tower, -110, 6.4, c.trim)
        + circle(tower, -110, 5, c.clock)
        + `<path d="M${tower} -113.6v3.8l2.6 1.6" stroke="${c.clockHand}" stroke-width="1.1" fill="none"/>`
        + paths([tower - 12.5, tower + 12.5].map((x) => `M${x - 1.4} -124v-7l1.4 -6l1.4 6v7z`), c.trim)
        + storey(18, -143, 19, 3)
        + storey(13, -159, 14, 3)
        + storey(8.6, -171, 10.4, 2)
        + path(`M${tower - 4.4} -173q0 -5 4.4 -8.5q4.4 3.5 4.4 8.5zM${tower - 1.5} -180h3l-1.5 -7z`, c.roof)
        + vane(tower, -186, c.gold, 1.1)
        // Chimneys, roof and dormers.
        + [38, 157].map((x) => rect(x, -82, 5, 18, c.wallShade) + rect(x - 1, -83, 7, 2, c.trim)).join('')
        + path(`M5 ${eave}L11 ${ridge}H${width - 11}L${width - 5} ${eave}z`, c.roof)
        + path(box(11, ridge, width - 22, 1.4), c.roofLight)
        + paths(dormers.map(({ x, y }) => `M${r(x - 1.8)} ${r(y + 3.4)}v-3l1.8 -2.4l1.8 2.4v3z`), c.trim)
        + paths(dormers.map(({ x, y }) => box(x - 0.7, y + 0.6, 1.4, 2.4)), c.window2)
        // The front.
        + rect(0, eave, width, -eave, c.wall)
        + rect(0, eave - 2, width, 2.4, c.trim)
        + paths(range(49).map((i) => box(3 + i * 4, eave - 4.4, 1.8, 2.6)), c.trim)
        + paths(range(17).map((i) => box(6.8 + i * 11.06, -39, 8.6, 17)), c.window)
        + paths(range(17).flatMap((i) => [box(10.8 + i * 11.06, -39, 0.8, 17), box(6.8 + i * 11.06, -33, 8.6, 0.9)]), c.trim)
        + rect(0, -20, width, 1.6, c.trim)
        + paths(range(13).map((i) => arch(5 + i * 14.75, -16, 10.6, 16)), c.arcade)
        + steppedGable(0, 1)
        + steppedGable(width, -1)
        // The middle gable, with Our Lady in her niche.
        + rect(87, -66, 26, 24, c.trim)
        + path('M89 -66v-7h5v-7h12v7h5v7zM94 -80q6 -9 12 0z', c.trim)
        + vane(100, -83, c.gold, 0.9)
        + paths([arch(97, -77, 6, 9), arch(96, -62, 8, 14), arch(89.5, -60, 4, 11), arch(106.5, -60, 4, 11)], c.wallShade)
        + rect(98.6, -57, 2.8, 9, c.gold, 1.2);
});

/** Arenberg castle: a brick wing between two corner towers with pear-shaped spires. 200 wide, 109 high. */
export const castle = once(() => {
    const c = SCENE;
    const width = 200;

    const steppedGable = (x: number, w: number, steps: number) => {
        const step = (w / 2 / steps) * 0.98;
        return `M${r(x - w / 2)} -35${`v-3.2h${r(step)}`.repeat(steps)}h${r(w - 2 * steps * step)}v3.2${`h${r(step)}v3.2`.repeat(steps - 1)}z`;
    };
    // Every window is a light frame, the glass and a cross bar.
    const windows: [x: number, y: number, w: number, h: number][] = [
        ...[34, 43, 52].map((x): [number, number, number, number] => [x, -27, 5.4, 17]),
        ...[93, 102, 111, 120, 129, 138, 147, 156].map((x): [number, number, number, number] => [x, -28, 5, 10]),
        ...[93, 102, 129, 138, 147, 156].map((x): [number, number, number, number] => [x, -12.5, 5, 7]),
        ...[0, width - 30].flatMap((x) => [6.2, 17.2].flatMap((dx): [number, number, number, number][] => [
            [x + dx, -54, 6.4, 9.6], [x + dx, -38.5, 6.4, 9.6], [x + dx, -23, 6.4, 9.6], [x + dx, -9.4, 6.4, 6],
        ])),
    ];
    const tower = (x: number) => {
        const m = x + 15;
        const quoins = range(10).flatMap((i) => {
            const y = -58 + i * 6;
            return [box(x, y, 3.4, 2.6), box(x + 26.6, y, 3.4, 2.6), box(x, y + 3, 2, 2.6), box(x + 28, y + 3, 2, 2.6)];
        });
        return rect(x, -60, 30, 60, c.brick)
            + rect(x + 21, -60, 9, 60, c.brickShade)
            + paths(quoins, c.trim)
            + rect(x - 1.4, -62, 32.8, 2.6, c.trim)
            + path(`M${x - 2} -62Q${m - 5} -66 ${m - 3} -83H${m + 3}Q${m + 5} -66 ${x + 32} -62z`, c.roof)
            + path(`M${m} -83H${m + 3}Q${m + 5} -66 ${x + 32} -62H${m + 6}Q${m + 2} -70 ${m} -83z`, c.roofLight)
            + path(`M${r(m - 2.6)} -83q-4.8 -4 -4.2 -8q1 -5 6.8 -9.5q5.8 4.5 6.8 9.5q.6 4 -4.2 8zM${r(m - 0.9)} -99h1.8l-.9 -5z`, c.roof)
            + vane(m, -102, c.gold, 1.1)
            + path(`M${r(m - 3.4)} -70v-3.6l2.4 -2.6h2l2.4 2.6v3.6z`, c.trim)
            + path(box(m - 1.1, -73.4, 2.2, 3.4), c.window2);
    };
    const gables = [40, 51, 111, 122, 133, 144, 155];

    return path('M28 -33L34 -55H166L172 -33z', c.roof)
        + rect(34, -55, 132, 1.3, c.roofLight)
        // The ridge turret.
        + rect(78, -64, 7, 11, c.brick)
        + path('M76.6 -64h9.8l-3 -5q1.6 -3 -1.9 -6q-3.5 3 -1.9 6z', c.roof)
        + vane(81.5, -74, c.gold, 0.8)
        + rect(28, -34, 144, 34, c.brick)
        + rect(28, -35, 144, 1.8, c.trim)
        + paths(gables.map((x) => steppedGable(x, 8.4, 3)), c.trim)
        + paths(gables.map((x) => box(x - 1.5, -41, 3, 5)), c.window2)
        + tower(0)
        + tower(width - 30)
        + paths(windows.map(([x, y, w, h]) => box(x - 1, y - 1, w + 2, h + 2)), c.trim)
        + paths(windows.map((window) => box(...window)), c.window)
        + paths(windows.flatMap(([x, y, w, h]) => [box(x + w / 2 - 0.45, y, 0.9, h), box(x, y + h * 0.36, w, 0.9)]), c.trim)
        // The stepped gable with the bay window over the entrance.
        + rect(62, -40, 24, 40, c.brickShade)
        + path(steppedGable(74, 24, 5), c.trim)
        + path(arch(70.5, -49, 7, 8), c.window2)
        + rect(66, -32, 16, 14, c.trim)
        + paths([67.6, 72.2, 76.8].map((x) => gothic(x, -30.6, 3.6, 11)), c.window)
        + path('M66 -18h16l-4 5h-8z', c.trim)
        + path(arch(70, -11, 8, 11), c.arcade)
        + path(arch(110, -12, 9, 12), c.window2);
});

/** Leaning, white and full of arches, next to the Eiffel tower: where an exchange can take you. */
export const pisaAndParis = once(() => {
    const c = SCENE;
    const arches = [-21, -33, -45, -57].flatMap((y) => [-9, -3.5, 2, 7].map((x) => `M${x} ${y + 7}v-4a1.5 1.5 0 0 1 3 0v4z`));
    return `<g transform="rotate(5)">${path('M-12 0v-62h24v62zM-9 -62v-9h18v9z', c.stone)}`
        + paths([-12, -24, -36, -48, -60].map((y) => box(-13, y, 26, 2)), c.line)
        + `${paths([...arches, 'M-3 0v-6a3 3 0 0 1 6 0v6z'], c.window2)}</g>`
        + `<g transform="translate(84 0)">${path('M-16 0q9 -22 13 -62l1.5 -20h3l1.5 20q4 40 13 62h-9q-1 -13 -7 -13t-7 13zM-11 -27h22v3h-22zM-6.5 -49h13v2.6h-13z', c.roof)}</g>`;
});

export const at = (drawing: string, x: number, y: number, scale = 1) => `<g transform="translate(${x} ${y}) scale(${scale})">${drawing}</g>`;

export const tree = (x: number, y: number, radius: number, fill: string) =>
    circle(x, y - radius * 1.25, radius, fill)
    + circle(x - radius * 0.62, y - radius * 0.75, radius * 0.72, fill)
    + circle(x + radius * 0.62, y - radius * 0.75, radius * 0.72, fill)
    + rect(x - radius * 0.1, y - radius * 0.5, radius * 0.2, radius * 0.5, fill);

/**
 * A row of gabled houses from `from` to `to`; the same `seed` always builds the same street. With
 * `rising` it starts low and grows, so it comes up out of the street behind it instead of standing
 * there as a wall.
 */
export function houses(from: number, to: number, ground: number, fill: string, seed: number, rising = false): string {
    let state = seed;
    const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
    random();
    let d = '';
    for (let x = from; x < to;) {
        const width = 14 + random() * 14;
        const size = rising ? Math.min(1, 0.3 + (x - from) / 130) : 1;
        const height = (18 + random() * 30) * size;
        const roof = (8 + random() * 8) * size;
        d += `M${r(x)} ${ground}v${r(-height)}l${r(width / 2)} ${r(-roof)}l${r(width / 2)} ${r(roof)}v${r(height)}z`;
        x += width - 0.3;
    }
    return path(d, fill);
}

/** The sun, and the moon that takes its place at night (.scene-sun, .scene-moon). */
export const sunAndMoon = (x: number, y: number, radius: number) =>
    `<g class="scene-sun">${circle(x, y, radius, SCENE.gold)}</g>`
    + `<g class="scene-moon"><path d="M${r(x + radius * 0.1)} ${r(y - radius * 0.7)}a${r(radius * 0.7)} ${r(radius * 0.7)} 0 1 0 ${r(radius * 0.62)} ${r(radius * 0.98)}`
    + `a${r(radius * 0.6)} ${r(radius * 0.6)} 0 0 1 ${r(-radius * 0.62)} ${r(-radius * 0.98)}z" fill="${SCENE.moon}"/></g>`;

export const stars = (points: [x: number, y: number][]) =>
    `<g class="scene-moon">${points.map(([x, y], i) => circle(x, y, i % 3 ? 1.1 : 1.6, i % 4 ? SCENE.star : SCENE.gold)).join('')}</g>`;

/**
 * A drawing for the top of a page, in layers from back to front: snow falls between them, and lies on
 * `behind` and `front` (scripts/snow-caps.mjs reads their skylines).
 */
export interface SceneDrawing {
    width: number;
    height: number;
    /** Where the street starts. */
    ground: number;
    /** From here to the right there is no text over the drawing. */
    clearFrom: number;
    /** Where the snowman stands in winter. */
    snowman: number;
    stars: string;
    /** The sun or the moon, and what flies. */
    sky: string;
    behind: string;
    front: string;
}

/** Wider than any page, so the street and the ground always run on to the left edge. */
const WIDTH = 1200;
const HOME = { width: WIDTH, height: 172, ground: 162 };
const PAGE = { width: WIDTH, height: 140, ground: 133 };
const G = PAGE.ground;

/** The scenes of the other pages are drawn 440 wide against the right edge. */
export const PAGE_SCENERY_FROM = WIDTH - 440;

/** The far end of the street on those pages, low enough to stay under the title. */
export const pageStreet = once(() => at(houses(0, 1300, 0, SCENE.far, 11), 0, G, 0.62));

const page = ({ clearFrom, snowman, stars, sky, behind, front }: Omit<SceneDrawing, keyof typeof PAGE>): SceneDrawing => {
    const right = (drawing: string) => at(drawing, PAGE_SCENERY_FROM, 0);
    return { ...PAGE, clearFrom, snowman, stars: right(stars), sky: right(sky), behind: pageStreet() + right(behind), front: right(front) };
};

export const DRAWINGS = {
    /** All three buildings, for Home. No stars on the left, where the greeting stands. */
    leuven: () => ({
        ...HOME,
        clearFrom: 590,
        snowman: 534,
        stars: stars([[590, 92], [606, 24], [690, 50], [742, 20], [926, 26], [1052, 30], [1104, 66], [1160, 28]]),
        sky: sunAndMoon(752, 46, 27),
        behind: houses(0, WIDTH, HOME.ground, SCENE.far, 11) + houses(560, WIDTH, HOME.ground, SCENE.mid, 29, true),
        front: tree(576, 163, 17, SCENE.tree) + tree(602, 163, 12, SCENE.tree2) + tree(796, 163, 14, SCENE.tree) + tree(935, 163, 11, SCENE.tree2)
            + at(castle(), 620, 163, 0.78) + at(townHall(), 808, 163, 0.76) + at(library(), 942, 163, 0.76)
            + tree(1116, 163, 18, SCENE.tree) + tree(1146, 163, 12, SCENE.tree2),
    }),
    castle: () => page({
        clearFrom: 800,
        snowman: 783,
        stars: stars([[30, 40], [84, 22], [236, 18], [280, 34], [420, 26]]),
        sky: sunAndMoon(122, 42, 22),
        behind: houses(20, 440, G, SCENE.far, 5, true),
        front: tree(70, G, 27, SCENE.tree) + tree(116, G, 18, SCENE.tree2) + at(castle(), 138, G, 1.06)
            + tree(382, G, 25, SCENE.tree) + tree(422, G, 18, SCENE.tree2),
    }),
    library: () => page({
        clearFrom: 984,
        snowman: 982,
        // Everything stands against the right edge, the sun too, so a long subtitle has the room left of it.
        stars: stars([[60, 30], [110, 60], [214, 24], [356, 62], [424, 22]]),
        sky: sunAndMoon(396, 44, 22),
        behind: houses(40, 440, G, SCENE.far, 17, true),
        front: at(library(), 238, G, 0.66) + tree(394, G, 18, SCENE.tree) + tree(426, G, 13, SCENE.tree2),
    }),
    townHall: () => page({
        clearFrom: 920,
        snowman: 978,
        stars: stars([[90, 34], [140, 58], [218, 20], [380, 28], [418, 60]]),
        sky: sunAndMoon(192, 48, 22),
        behind: houses(36, 440, G, SCENE.far, 41, true) + houses(120, 440, G, SCENE.mid, 8, true),
        front: at(townHall(), 240, G, 0.63),
    }),
    /** A plane from Leuven to Pisa and Paris. */
    journey: () => page({
        clearFrom: 784,
        snowman: 926,
        stars: stars([[30, 30], [150, 60], [270, 48], [400, 24], [426, 70]]),
        sky: sunAndMoon(322, 44, 22)
            + '<path d="M63 40C128 -4 250 2 350 58" fill="none" stroke="var(--scene-fg)" stroke-width="2" stroke-dasharray="2 7" stroke-linecap="round"/>'
            + '<g transform="translate(206 6) rotate(52 14 14) scale(1.2)" fill="var(--scene-gold)" stroke="var(--scene-roof)" stroke-width="1.5" stroke-linejoin="round"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.300L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.300c.3.4.8.5 1.300.3l.5-.2c.4-.3.6-.7.5-1.200z"/></g>',
        behind: houses(20, 440, G, SCENE.far, 23, true),
        front: at(library(), 30, G, 0.46) + at(pisaAndParis(), 280, G, 0.92) + tree(234, G, 14, SCENE.tree) + tree(410, G, 16, SCENE.tree),
    }),
} satisfies Record<string, () => SceneDrawing>;

export type Scene = keyof typeof DRAWINGS;
