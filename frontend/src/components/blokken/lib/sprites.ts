import type { AppStudyVisitorKey } from './vtkContract';

/**
 * The drawings of the buildings, as a PNG in a data URI. Ported from `src/blokken/sprites.ts` in vtk-app.
 *
 * `sprites.json` comes from `scripts/blokken/maak.py` there and keeps every image once. A PNG with a
 * palette carries its colours in a block of its own (`PLTE`), so a theme or the night is the same image
 * with another block in between. `head` and `PLTE` are both a multiple of three bytes, so their base64
 * can simply be joined.
 *
 * Here `sprites.json` and `plans.json` live in `public/images/blokken/` (a few MB together) and are only
 * fetched when Blokken opens. Under `images`, because `proxy.ts` leaves that folder alone: it would send
 * `/blokken/sprites.json` to the Blokken page and answer 404. The loaders: `loadSprites()` for everything, `loadPlans()` only for an island. Copy them again
 * from vtk-app after every `maak.py` (`scripts/sync-blokken.sh`).
 */

type Raw = { w: number; h: number; head: string; colors: number[]; tail: string };
/** A street image, with its size in blocks: `x` towards the bottom right, `y` towards the bottom left. */
type StreetRaw = Raw & { x: number; y: number };
/** Where something faces. Whatever drives can also face diagonally. */
export type Heading = 'x+' | 'x-' | 'y+' | 'y-';
export type CarHeading = Heading | 'x+y+' | 'x-y+' | 'x-y-' | 'x+y-';
type Data = {
    stages: number[];
    bigStages: number[];
    palettes: Record<string, string>;
    crane: Raw;
    bigCrane: Raw;
    buildings: Record<string, Raw[]>;
    landmarks: Record<string, Raw[]>;
    street: {
        walkers: Record<Heading, StreetRaw>[];
        cars: Record<CarHeading, StreetRaw>[];
        visitors: Record<AppStudyVisitorKey, StreetRaw>;
        /** Angela, the van of VTK. */
        van: Record<CarHeading, StreetRaw>;
    };
};

/** An image in blocks: `w` by `h`; the front corner of the plot is always at the bottom. */
export type Sprite = { uri: string; w: number; h: number };
export type StreetSprite = Sprite & { x: number; y: number };
export type Look = { theme: string; night: boolean };

/** A lane: `x`, `y` and the number of the last building behind it, repeated, at about equal distances. */
export type Lane = { loop: boolean; points: number[] };

/** A city from `scripts/blokken/kaart.py`. Everything in blocks. */
export type Plan = {
    /** This many ordinary plots, and this many big ones. */
    plots: number;
    big: number;
    /** Where block (0, 0) lies in the image of the ground. */
    left: number;
    top: number;
    /** `x`, `y` and the order from back to front; first the big plots, then the ordinary ones from the middle. */
    slots: number[][];
    drives: Lane[];
    walks: Lane[];
    /** Stretches of pavement without a building in front, for the visitors. */
    guests: Lane[];
};

let data: Data | null = null;
let plans: (Plan & Raw)[] | null = null;
let spritesLoading: Promise<void> | null = null;
let plansLoading: Promise<void> | null = null;

async function fetchJson<T>(path: string): Promise<T> {
    const response = await fetch(path, { cache: 'force-cache' });
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    return (await response.json()) as T;
}

export const spritesReady = (): boolean => data !== null;
export const plansReady = (): boolean => plans !== null;

/** The drawings. Once loaded they stay; a failed attempt may be retried. */
export function loadSprites(): Promise<void> {
    spritesLoading ??= fetchJson<Data>('/images/blokken/sprites.json').then(
        (value) => {
            data = value;
        },
        (error: unknown) => {
            spritesLoading = null;
            throw error;
        },
    );
    return spritesLoading;
}

/** The city plans, only needed for an island. */
export function loadPlans(): Promise<void> {
    plansLoading ??= fetchJson<(Plan & Raw)[]>('/images/blokken/plans.json').then(
        (value) => {
            plans = value;
        },
        (error: unknown) => {
            plansLoading = null;
            throw error;
        },
    );
    return plansLoading;
}

function loaded(): Data {
    if (!data) throw new Error('Blokken: the drawings are not loaded yet (loadSprites).');
    return data;
}

const CRC = Array.from({ length: 256 }, (_, start) => {
    let value = start;
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    return value >>> 0;
});

function crc32(bytes: number[]): number {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = CRC[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
}

const uint32 = (value: number) => [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];

const cache = new Map<string, Sprite>();

function paint(id: string, raw: Raw, look: Look): Sprite {
    const night = look.night ? 'nacht' : 'dag';
    const key = `${id}:${look.theme}:${night}`;
    const known = cache.get(key);
    if (known) return known;

    const { palettes } = loaded();
    const palette = palettes[`${look.theme}-${night}`] ?? palettes[`gewoon-${night}`];
    // Colour 0 is transparent; then the colours of this image, in their own order.
    const body = [0x50, 0x4c, 0x54, 0x45, 0, 0, 0];
    for (const color of raw.colors) {
        for (let part = 0; part < 3; part += 1) body.push(parseInt(palette.substr(color * 6 + part * 2, 2), 16));
    }
    const bytes = [...uint32(body.length - 4), ...body, ...uint32(crc32(body))];
    const sprite = {
        uri: `data:image/png;base64,${raw.head}${btoa(String.fromCharCode(...bytes))}${raw.tail}`,
        w: raw.w,
        h: raw.h,
    };
    cache.set(key, sprite);
    return sprite;
}

/** Which image belongs to this progress: the site it is closest to, or the last one when finished. */
function stageAt(progress: number, from: number[]): number {
    if (progress >= 1) return from.length;
    let stage = 0;
    from.forEach((start, index) => {
        if (index > 0 && progress >= (from[index - 1] + start) / 2) stage = index;
    });
    return stage;
}

/**
 * A building, or its construction site. `progress` runs from 0 to 1; only at 1 is it finished. A key this
 * page does not know (a newer building) is a site of the park.
 */
export function buildingSprite(key: string, progress: number, look: Look): Sprite {
    const { buildings, stages } = loaded();
    const known = buildings[key];
    const images = known ?? buildings.bos;
    const stage = known || progress < 1 ? stageAt(progress, stages) : 0;
    return paint(`${key}:${stage}`, images[stage], look);
}

/** A landmark, on two by two plots. `null` for a key this page does not know. */
export function landmarkSprite(key: string, progress: number, look: Look): Sprite | null {
    const { landmarks, bigStages } = loaded();
    const images = landmarks[key];
    if (!images) return null;
    const stage = stageAt(progress, bigStages);
    return paint(`groot:${key}:${stage}`, images[stage], look);
}

/** The crane stands at the back of the plot, so it is drawn under the building. */
export function craneSprite(look: Look, big = false): Sprite {
    const { crane, bigCrane } = loaded();
    return big ? paint('kraan-groot', bigCrane, look) : paint('kraan', crane, look);
}

// ── Who is out in the street ────────────────────────────────────────────────

const onStreet = (id: string, raw: StreetRaw, look: Look): StreetSprite => ({ ...paint(id, raw, look), x: raw.x, y: raw.y });

/** `pick` runs from 0 to 1. */
export function walkerSprite(pick: number, heading: Heading, look: Look): StreetSprite {
    const { walkers } = loaded().street;
    const index = Math.floor(pick * walkers.length);
    return onStreet(`mens:${index}:${heading}`, walkers[index][heading], look);
}

/** A car, the bus or a cyclist. `pick` runs from 0 to 1. */
export function carSprite(pick: number, heading: CarHeading, look: Look): StreetSprite {
    const { cars } = loaded().street;
    const index = Math.floor(pick * cars.length);
    return onStreet(`wagen:${index}:${heading}`, cars[index][heading], look);
}

/** Angela, the van of VTK. Apart from the cars, so they stay on their lane as they were. */
export function vanSprite(heading: CarHeading, look: Look): StreetSprite {
    return onStreet(`angela:${heading}`, loaded().street.van[heading], look);
}

/** A visitor; always facing `x+`. */
export function visitorSprite(key: AppStudyVisitorKey, look: Look): StreetSprite {
    return onStreet(`gast:${key}`, loaded().street.visitors[key], look);
}

/** The smallest city everything fits on, or the biggest. */
export function cityPlan(plots: number, big: number): Plan {
    if (!plans) throw new Error('Blokken: the city plans are not loaded yet (loadPlans).');
    return plans.find((plan) => plan.plots >= plots && plan.big >= big) ?? plans[plans.length - 1];
}

/** The ground of a city: streets, water, grass and trees. */
export function groundSprite(plan: Plan, look: Look): Sprite {
    return paint(`bodem:${plan.plots}:${plan.big}`, plan as Plan & Raw, look);
}
