import { lazyJson } from './loading';
import { paintWith, type Raw, type Sprite } from './sprites';

/**
 * The podium and the fifteen emblems of the praesidium posts, drawn by `scripts/blokken/podium.py` in
 * vtk-app. Each block (`1`, `2`, `3`) has an anchor `(ax, ay)` on its top face, and each emblem an anchor
 * on its foot, so they fit exactly on each other. Ported from `src/blokken/podium.ts` there.
 */

export type AnchoredRaw = Raw & { ax: number; ay: number };
export type AnchoredSprite = Sprite & { ax: number; ay: number };

type PodiumData = {
    palette: string;
    places: Record<'1' | '2' | '3', AnchoredRaw>;
    emblems: Record<string, AnchoredRaw>;
};

const file = lazyJson<PodiumData>('/images/blokken/podium.json');
export const podiumReady = (): boolean => file.get() !== null;
export const loadPodium = (): Promise<PodiumData> => file.load();

function loaded(): PodiumData {
    const value = file.get();
    if (!value) throw new Error('Blokken: podium.json is not loaded yet (loadPodium).');
    return value;
}

function anchored(id: string, raw: AnchoredRaw): AnchoredSprite {
    return { ...paintWith(id, raw, loaded().palette, 'podium'), ax: raw.ax, ay: raw.ay };
}

/** One block of the podium (1, 2 or 3). */
export function podiumPlaceSprite(place: 1 | 2 | 3): AnchoredSprite {
    return anchored(`podium-place-${place}`, loaded().places[String(place) as '1' | '2' | '3']);
}

/** The pixel emblem of a post (by its slug). Falls back on Groep 5 for a new post. */
export function postEmblemSprite(slug: string): AnchoredSprite {
    const { emblems } = loaded();
    const key = emblems[slug] ? slug : 'groep-5';
    return anchored(`podium-emblem-${key}`, emblems[key]);
}
