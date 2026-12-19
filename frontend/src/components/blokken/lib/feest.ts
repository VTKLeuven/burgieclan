import { lazyJson } from './loading';
import type { IslandLayout } from './layout';
import { duskOf, duskPalette, paintWith, passingStore, type Heading, type Look, type Raw, type Sprite, type StreetRaw, type StreetSprite } from './sprites';
import type { AppStudyIslandScene } from './vtkContract';

/**
 * VTK days on the island: on the day of the job fair, the 24 hour run or the gala, that event stands in
 * every city on the front free plot, and whoever belongs to it walks the street. Which event and when,
 * vtk.be says (`/studeren/feest`, chosen in its admin); the drawings come from `scripts/blokken/feest.py`
 * in vtk-app. Ported from `src/blokken/feest.ts` there.
 *
 * A file of its own with a colour table of its own (`public/images/blokken/feest.json`), so it only loads
 * on the days there is something.
 */
type ByHeading = Record<Heading, StreetRaw>;
type Feest = {
    palettes: Record<string, string>;
    venues: Record<AppStudyIslandScene, Raw>;
    street: { lopers: ByHeading[][]; supporters: ByHeading[]; pakken: ByHeading[]; gala: ByHeading[] };
};

const file = lazyJson<Feest>('/images/blokken/feest.json');
export const feestReady = (): boolean => file.get() !== null;
export const loadFeest = (): Promise<Feest> => file.load();

function loaded(): Feest {
    const value = file.get();
    if (!value) throw new Error('Blokken: feest.json is not loaded yet (loadFeest).');
    return value;
}

/** As in `Island.tsx`: each a quarter further turned, starting at `x+`. */
const HEADINGS: Heading[] = ['x+', 'y+', 'x-', 'y-'];
const PLOT = { w: 60, d: 36 };

/**
 * The palette for `look`. Inside the hall of the gala the light stays on: `binnen` is the night, but with
 * the stage, the shuttle and the guests in the light of the spots.
 */
function palette(look: Look, inside = false): [string, string, Map<string, Sprite>?] {
    const feest = loaded();
    const dusk = duskOf(look);
    const dark = inside ? 'binnen' : 'nacht';
    if (dusk > 0 && dusk < 1) {
        // At sunset and sunrise between day and night, like the rest of the city (`duskPalette`).
        const theme = feest.palettes[`${look.theme}-dag`] ? look.theme : 'gewoon';
        const blend = duskPalette(`feest:${theme}:${dark}`, feest.palettes[`${theme}-dag`], feest.palettes[`${theme}-${dark}`], dusk);
        return [blend, `feest:${theme}:${dark}:${dusk}`, passingStore(dusk)];
    }
    const when = dusk >= 1 ? dark : 'dag';
    const own = feest.palettes[`${look.theme}-${when}`];
    return own ? [own, `feest:${look.theme}:${when}`] : [feest.palettes[`gewoon-${when}`], `feest:gewoon:${when}`];
}

const onStreet = (id: string, raw: StreetRaw, look: Look): StreetSprite => ({ ...paintWith(id, raw, ...palette(look)), x: raw.x, y: raw.y });
const turned = (id: string, raws: ByHeading, look: Look) => HEADINGS.map((heading) => onStreet(`${id}:${heading}`, raws[heading], look));

export function venueSprite(scene: AppStudyIslandScene, look: Look): Sprite {
    return paintWith(`feest:${scene}`, loaded().venues[scene], ...palette(look, scene === 'galabal'));
}

/** A runner in the colours of a student society: four directions and then the same four with the other leg forward. */
export function runnerSprites(pick: number, look: Look): StreetSprite[] {
    const { lopers } = loaded().street;
    const index = Math.floor(pick * lopers.length) % lopers.length;
    return lopers[index].flatMap((frame, step) => turned(`loper-${index}-${step}`, frame, look));
}

/** How many colours of runners there are; the first is VTK, in fluorescent yellow. */
export const runnerKinds = (): number => loaded().street.lopers.length;

/** Who walks the pavement that day: supporters, people in suits with a tote bag, or guests in gala dress. */
export function guestSprites(scene: AppStudyIslandScene, pick: number, look: Look): StreetSprite[] {
    const { street } = loaded();
    const list = scene === 'urenloop' ? street.supporters : scene === 'jobfair' ? street.pakken : street.gala;
    const index = Math.floor(pick * list.length) % list.length;
    return turned(`${scene}-${index}`, list[index], look);
}

/** The hall on its plot, with its top left corner in blocks, like a building in `islandLayout`. */
export type PlacedVenue = { scene: AppStudyIslandScene; sprite: Sprite; order: number; left: number; top: number };

/**
 * The front free plot. `used` is how many ordinary plots are taken. Without a free plot the hall is not
 * there; ask the island one plot bigger then.
 */
export function placeVenue(layout: IslandLayout, used: number, scene: AppStudyIslandScene, look: Look): PlacedVenue | null {
    const { plan } = layout;
    const free = plan.slots.slice(plan.big + Math.min(used, plan.plots), plan.big + plan.plots);
    if (free.length === 0) return null;
    const [x, y, order] = free.reduce((best, slot) => (slot[0] + slot[1] > best[0] + best[1] ? slot : best));
    const sprite = venueSprite(scene, look);
    return {
        scene,
        sprite,
        order,
        left: x - y - PLOT.d + plan.left,
        top: plan.top - 1 + (x + y + PLOT.w + PLOT.d) / 2 - sprite.h,
    };
}

/**
 * A block of the model of the hall (`x`, `y`, `z` as in `feest.py`) on the island, in blocks from the top
 * of the ground. Counted from the bottom of the image, which lies equally far under the ground for every
 * plot of 60 by 36.
 */
export function venuePoint(venue: PlacedVenue, x: number, y: number, z: number) {
    return { x: venue.left + x - y + PLOT.d + 0.5, y: venue.top + venue.sprite.h - 49 + (x + y) / 2 - z };
}
