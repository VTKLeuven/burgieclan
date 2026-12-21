import { SCHEMER } from './pixel';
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

export type Raw = { w: number; h: number; head: string; colors: number[]; tail: string };
/** A street image, with its size in blocks: `x` towards the bottom right, `y` towards the bottom left. */
export type StreetRaw = Raw & { x: number; y: number };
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
        /** Santa in his sleigh: four frames (the reindeer gallop, he waves), each in four directions. */
        slee: Record<Heading, StreetRaw>[];
        /** The presents he drops. */
        cadeaus: StreetRaw[];
        /** The birds (rooster, owl, woodpecker, swallow), and what a group member leaves (`scripts/blokken/bezoek.py`). */
        bezoek: Record<FigureKey, StreetRaw>;
        /** The sixteen flowers to leave on a visit (`BLOEMEN` in `bezoek.py`); the first is `bloem`. */
        bloemen: StreetRaw[];
    };
    /** Per building and per image (the four sites and then finished): where a bird stands on the roof. */
    roofs: Record<string, number[][]>;
    /** At what height of the site each ruin collapsed (`RUINE_STAGES` in `ruine.py`). */
    ruinStages: number[];
    /** A site that never got finished, as a ruin: per building one per height in `ruinStages`. */
    ruins: Record<string, Raw[]>;
    /** Where a bird stands on that ruin, like `roofs`. */
    ruinRoofs: Record<string, number[][]>;
};

/** What can stand on the island of a group or of a friend. */
export type FigureKey = 'haan' | 'uil' | 'specht' | 'zwaluw' | 'bloem' | 'briefje' | 'tekening';

/** An image in blocks: `w` by `h`; the front corner of the plot is always at the bottom. */
export type Sprite = { uri: string; w: number; h: number };
export type StreetSprite = Sprite & { x: number; y: number };
export type Look = {
    theme: string;
    /** Is the sun down? For what can only be on or off, like the lamps of a party. */
    night: boolean;
    /**
     * How dark it is, from 0 (day) to 1 (night), from `darkness` in `daylight.ts`; in between is sunset or
     * sunrise. Without it `night` counts: a shop or a tile stays day.
     */
    dusk?: number;
};

/** How dark `look` is, from 0 to 1. */
export const duskOf = (look: Look): number => look.dusk ?? (look.night ? 1 : 0);
/** The look of a theme at this time of the day. */
export const lookAt = (theme: string, dusk: number): Look => ({ theme, night: dusk >= 0.5, dusk });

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
    // `no-cache` and not `force-cache`: the browser keeps its copy but asks whether it changed (a 304
    // when not). With `force-cache` it kept a `sprites.json` from before the ruins for good, and Mijn
    // Leuven broke on `ruins[key]`.
    const response = await fetch(path, { cache: 'no-cache' });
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
    const { palettes } = loaded();
    const dusk = duskOf(look);
    if (dusk <= 0 || dusk >= 1) {
        const night = dusk >= 1 ? 'nacht' : 'dag';
        return paintWith(id, raw, palettes[`${look.theme}-${night}`] ?? palettes[`gewoon-${night}`], `${look.theme}:${night}`);
    }
    const theme = palettes[`${look.theme}-dag`] ? look.theme : 'gewoon';
    const palette = duskPalette(`stad:${theme}`, palettes[`${theme}-dag`], palettes[`${theme}-nacht`], dusk);
    return paintWith(id, raw, palette, `${theme}:${dusk}`, passingStore(dusk));
}

// ── Sunset and sunrise ──────────────────────────────────────────────────────

const hex = (palette: string, index: number, part: number) => parseInt(palette.substr(index * 6 + part * 2, 2), 16);
const TINT = [0, 1, 2].map((part) => hex(SCHEMER.tint.slice(1), 0, part) / 255);
/** Until here the city turns warm, after that it becomes night. */
const SUNSET = 0.4;
/** Between these two the windows light up (or go out in the morning). */
const LIGHTS_ON = [0.3, 0.7];
const mix = (a: number, b: number, share: number) => a + (b - a) * share;
const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** Only those of the last step; see `passingStore`. */
const blends = new Map<string, string>();
let blendDusk = -1;

/**
 * A palette between day and night. First everything turns warm (`SCHEMER.tint`), then it sinks into the
 * night; meanwhile the windows and lanterns (what burns at night, `LIT` in `maak.py`) light up. What burns
 * is read from the palette itself: every other colour is, at night, the formula below applied to its day
 * colour, the same as `color` in `maak.py`.
 */
export function duskPalette(key: string, day: string, night: string, dusk: number): string {
    if (dusk !== blendDusk) {
        blends.clear();
        blendDusk = dusk;
    }
    const id = `${key}:${dusk}`;
    const known = blends.get(id);
    if (known) return known;
    const warmth = Math.min(1, dusk / SUNSET);
    const fall = clamp((dusk - SUNSET) / (1 - SUNSET));
    const lights = clamp((dusk - LIGHTS_ON[0]) / (LIGHTS_ON[1] - LIGHTS_ON[0]));
    let out = '';
    for (let index = 0; index < day.length / 6; index += 1) {
        const d = [0, 1, 2].map((part) => hex(day, index, part));
        const n = [0, 1, 2].map((part) => hex(night, index, part));
        const dark = [d[0] * 0.36 + 8, d[1] * 0.4 + 14, d[2] * 0.55 + 34];
        const lit = n.some((value, part) => Math.abs(value - dark[part]) > 3);
        for (let part = 0; part < 3; part += 1) {
            const warm = mix(d[part], d[part] * TINT[part], warmth);
            const base = mix(warm, lit ? dark[part] : n[part], fall);
            const value = Math.round(lit ? mix(base, n[part], lights) : base);
            out += value.toString(16).padStart(2, '0');
        }
    }
    blends.set(id, out);
    return out;
}

/**
 * An image between day and night belongs to the island for only a few minutes: keep only those of the
 * last step, or the cache grows by a whole city at every sunset.
 */
let passingDusk = -1;
const passing = new Map<string, Sprite>();
export function passingStore(dusk: number): Map<string, Sprite> {
    if (dusk !== passingDusk) {
        passing.clear();
        passingDusk = dusk;
    }
    return passing;
}

/**
 * An image with a colour table of its own, like `feest.json` (`feest.ts`). `variant` is part of the key of
 * the cache: the same image in another palette is another image.
 */
export function paintWith(id: string, raw: Raw, palette: string, variant: string, store: Map<string, Sprite> = cache): Sprite {
    const key = `${id}:${variant}`;
    const known = store.get(key);
    if (known) return known;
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
    store.set(key, sprite);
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

/**
 * Where a bird stands on this building, in the blocks of its image (`dak` in `maak.py`): the middle of the
 * highest flat piece of roof, of the image `buildingSprite` picks.
 */
export function roofOf(key: string, progress: number): { x: number; y: number } {
    const { roofs, stages } = loaded();
    const known = roofs[key];
    const stage = known || progress < 1 ? stageAt(progress, stages) : 0;
    const [x, y] = (known ?? roofs.bos)[stage];
    return { x, y };
}

/** Which ruin belongs to a site at this progress: the one whose height lies closest. */
function ruinAt(progress: number): number {
    const { ruinStages } = loaded();
    let best = 0;
    ruinStages.forEach((stage, index) => {
        if (Math.abs(stage - progress) < Math.abs(ruinStages[best] - progress)) best = index;
    });
    return best;
}

/**
 * A site that never got finished and never will (December 2026): it collapsed (`scripts/blokken/ruine.py`
 * in vtk-app). The higher it stood, the more wall is left. A key this page does not know stays the site
 * `buildingSprite` makes of it.
 */
export function ruinSprite(key: string, progress: number, look: Look): Sprite {
    // An older sprites.json has no ruins: then the unfinished site, as before.
    const images = loaded().ruins?.[key];
    if (!images) return buildingSprite(key, Math.min(progress, 0.99), look);
    const stage = ruinAt(progress);
    return paint(`ruine:${key}:${stage}`, images[stage], look);
}

/** Where a bird stands on a ruin, like `roofOf`. */
export function ruinRoofOf(key: string, progress: number): { x: number; y: number } {
    const known = loaded().ruinRoofs?.[key];
    if (!known) return roofOf(key, Math.min(progress, 0.99));
    const [x, y] = known[ruinAt(progress)];
    return { x, y };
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

/** Santa in his sleigh, frame `frame` from 0 to 3. Only on Christmas Day (`kerst.ts`). */
export function sleighSprite(frame: number, heading: Heading, look: Look): StreetSprite {
    const { slee } = loaded().street;
    return onStreet(`slee:${frame}:${heading}`, slee[frame % slee.length][heading], look);
}

/** How big the sleigh is, equally wide in every direction; for the sky it needs. */
export function sleighSize(): { w: number; h: number; depth: number } {
    const { slee } = loaded().street;
    return {
        w: slee[0]['x+'].w,
        h: Math.max(...slee.flatMap((frame) => Object.values(frame).map((raw) => raw.h))),
        depth: slee[0]['x+'].x + slee[0]['x+'].y,
    };
}

/** A present that falls out of the sleigh. */
export function presentSprite(index: number, look: Look): StreetSprite {
    const { cadeaus } = loaded().street;
    const at = index % cadeaus.length;
    return onStreet(`cadeau:${at}`, cadeaus[at], look);
}

/** The rooster, the owl, a flower, a note or a drawing; faces `x+`. */
export function figureSprite(key: FigureKey, look: Look): StreetSprite {
    return onStreet(`figuur:${key}`, loaded().street.bezoek[key], look);
}

/** One of the sixteen flowers (`STUDY_NOTE_FLOWERS`); one this page does not know becomes the first. */
export function flowerSprite(index: number, look: Look): StreetSprite {
    const { bloemen } = loaded().street;
    const at = Number.isInteger(index) && index >= 0 && index < bloemen.length ? index : 0;
    return onStreet(`bloem:${at}`, bloemen[at], look);
}

/** A visitor; always facing `x+`. */
export function visitorSprite(key: AppStudyVisitorKey, look: Look): StreetSprite {
    return onStreet(`gast:${key}`, loaded().street.visitors[key], look);
}

/** The smallest city everything fits on, or the biggest. */
export function cityPlan(plots: number, big: number): Plan {
    if (!plans) throw new Error('Blokken: the city plans are not loaded yet (loadPlans).');
    // The plans of 200 and 400 (21 December 2026, for the island of a group) have no landmarks and come last.
    return (
        plans.find((plan) => plan.plots >= plots && plan.big >= big) ??
        plans.filter((plan) => plan.big >= big).reduce<Plan | undefined>((best, plan) => (!best || plan.plots > best.plots ? plan : best), undefined) ??
        plans[plans.length - 1]
    );
}

/** How many plots the largest city has; 120 until the plans are loaded. */
export function cityMaxPlots(): number {
    return plans ? Math.max(...plans.map((plan) => plan.plots)) : 120;
}

/** The ground of a city: streets, water, grass and trees. */
export function groundSprite(plan: Plan, look: Look): Sprite {
    return paint(`bodem:${plan.plots}:${plan.big}`, plan as Plan & Raw, look);
}
