import {
    at,
    castle,
    HOME,
    homeBuildings,
    homeStreet,
    houses,
    library,
    pisaAndParis,
    SCENE,
    stars,
    sunAndMoon,
    townHall,
    tree,
} from '@/components/scenery/leuven';
import { snowman, streetSnow } from '@/components/scenery/snow';
import { BUILDINGS_SNOW, STREET_SNOW } from '@/components/scenery/snowCaps';
import Snowfall from '@/components/scenery/Snowfall';
import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';

interface Drawing {
    width: number;
    height: number;
    markup: string;
}

/** Wider than any page, so the street and the ground always run on to the left edge. */
const WIDTH = HOME.width;
const PAGE = { height: 140, ground: 133 };

const ground = ({ height, ground: y }: typeof PAGE) => `<rect y="${y - 1}" width="${WIDTH}" height="${height - y + 1}" fill="${SCENE.ground}"/>`;

/** The scenes of the other pages are drawn 440 wide against the right edge. */
const page = (sky: string, scenery: string): Drawing => ({
    width: WIDTH,
    height: PAGE.height,
    markup: at(sky, WIDTH - 440, 0)
        // The far end of the street, low enough to stay under the title.
        + at(houses(0, 1300, 0, SCENE.far, 11), 0, PAGE.ground, 0.62)
        + at(scenery, WIDTH - 440, 0)
        + ground(PAGE),
});
const G = PAGE.ground;

const DRAWINGS = {
    /** All three buildings, for Home. No stars on the left, where the greeting stands. */
    leuven: () => ({
        width: WIDTH,
        height: HOME.height,
        markup: stars([[590, 92], [606, 24], [690, 50], [742, 20], [926, 26], [1052, 30], [1104, 66], [1160, 28]])
            + sunAndMoon(752, 46, 27)
            + homeStreet()
            + homeBuildings()
            + ground(HOME),
    }),
    castle: () => page(
        stars([[30, 40], [84, 22], [236, 18], [280, 34], [420, 26]]) + sunAndMoon(122, 42, 22),
        houses(20, 440, G, SCENE.far, 5, true)
        + tree(70, G, 27, SCENE.tree) + tree(116, G, 18, SCENE.tree2) + at(castle(), 138, G, 1.06)
        + tree(382, G, 25, SCENE.tree) + tree(422, G, 18, SCENE.tree2),
    ),
    library: () => page(
        // Everything stands against the right edge, the sun too, so a long subtitle has the room left of it.
        stars([[60, 30], [110, 60], [214, 24], [356, 62], [424, 22]]) + sunAndMoon(396, 44, 22),
        houses(40, 440, G, SCENE.far, 17, true)
        + at(library(), 238, G, 0.66)
        + tree(394, G, 18, SCENE.tree) + tree(426, G, 13, SCENE.tree2),
    ),
    townHall: () => page(
        stars([[90, 34], [140, 58], [218, 20], [380, 28], [418, 60]]) + sunAndMoon(192, 48, 22),
        houses(60, 440, G, SCENE.far, 41, true) + houses(120, 440, G, SCENE.mid, 8, true) + at(townHall(), 240, G, 0.63),
    ),
    /** A plane from Leuven to Pisa and Paris. */
    journey: () => page(
        stars([[30, 30], [150, 60], [270, 48], [400, 24], [426, 70]]) + sunAndMoon(322, 44, 22),
        houses(20, 440, G, SCENE.far, 23, true) + at(library(), 30, G, 0.46)
        + '<path d="M63 40C128 -4 250 2 350 58" fill="none" stroke="var(--scene-fg)" stroke-width="2" stroke-dasharray="2 7" stroke-linecap="round"/>'
        + '<g transform="translate(206 6) rotate(52 14 14) scale(1.2)" fill="var(--scene-gold)" stroke="var(--scene-roof)" stroke-width="1.5" stroke-linejoin="round"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.300L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.300c.3.4.8.5 1.300.3l.5-.2c.4-.3.6-.7.5-1.200z"/></g>'
        + at(pisaAndParis(), 280, G, 0.92)
        + tree(234, G, 14, SCENE.tree) + tree(410, G, 16, SCENE.tree),
    ),
} satisfies Record<string, () => Drawing>;

export type Scene = keyof typeof DRAWINGS;

/** Home under snow. No stars: standing still between the flakes, they look like snow that hangs. */
const SNOWY = {
    behind: sunAndMoon(752, 46, 27) + homeStreet() + STREET_SNOW,
    front: homeBuildings() + BUILDINGS_SNOW + ground(HOME) + streetSnow() + snowman(534, 163),
};

/** The text runs on until just before the drawing, and not every drawing takes the same room. */
const TEXT_WIDTHS: Record<Exclude<Scene, 'leuven'>, string> = {
    castle: '@[44rem]:max-w-[calc(100%-25rem)]',
    library: '@[44rem]:max-w-[calc(100%-13.5rem)]',
    townHall: '@[44rem]:max-w-[calc(100%-17.5rem)]',
    journey: '@[44rem]:max-w-[calc(100%-26rem)]',
};

// Drawn once per scene; the markup never depends on anything but this file.
const drawn = new Map<Scene, Drawing>();
function drawing(scene: Scene): Drawing {
    let result = drawn.get(scene);
    if (!result) {
        result = DRAWINGS[scene]();
        drawn.set(scene, result);
    }
    return result;
}

interface PageBandProps {
    title: ReactNode;
    subtitle?: ReactNode;
    scene: Scene;
    /** Draws the city at dusk in light mode: Home, once it is evening. Dark mode is always night. */
    night?: boolean;
    /** Lets it snow over the city. Only Home's drawing has a winter version. */
    snow?: boolean;
    children?: ReactNode;
    className?: string;
}

/**
 * The top of a main page: its title on the house light blue, with a piece of Leuven drawn on the
 * right. The drawing is decoration, so screen readers skip it. In a narrow page it moves below the
 * text, smaller, instead of behind it.
 */
export default function PageBand({ title, subtitle, scene, night = false, snow = false, children, className }: PageBandProps) {
    const { width, height, markup } = drawing(scene);
    const home = scene === 'leuven';
    const snowy = home && snow;

    const picture = (content: string) => (
        <svg
            viewBox={`0 0 ${width} ${height}`}
            className={cn(
                'pointer-events-none absolute bottom-0 w-auto max-w-none print:hidden',
                // The buildings of Home stand off the right edge; a phone has no room for that.
                home ? '-right-12 h-[118px] @[54rem]:right-0 @[54rem]:h-[172px]' : 'right-0 h-[88px] @[44rem]:h-[140px]',
            )}
            aria-hidden="true"
            dangerouslySetInnerHTML={{ __html: content }}
        />
    );

    return (
        <div className={cn('@container', className)}>
            {/* On Home the server's clock and the browser's can straddle an hour or midnight. */}
            <div
                className={cn('scene relative overflow-hidden rounded-card', night && 'scene-night', snowy && 'scene-snow', home ? '@[54rem]:min-h-[172px]' : '@[44rem]:min-h-[140px]')}
                suppressHydrationWarning={home}
            >
                {snowy ? (
                    <>
                        {picture(SNOWY.behind)}
                        <Snowfall>{picture(SNOWY.front)}</Snowfall>
                    </>
                ) : picture(markup)}
                <div
                    className={cn(
                        'relative flex min-w-0 flex-col px-5 pt-5 @[44rem]:px-6 print:p-0',
                        home
                            ? 'pb-[126px] @[54rem]:max-w-[calc(100%-38rem)] @[54rem]:pt-6 @[54rem]:pb-6'
                            : 'pb-[96px] @[44rem]:min-h-[140px] @[44rem]:py-5',
                        !home && TEXT_WIDTHS[scene],
                    )}
                >
                    <h1 className="vtk-page-title text-inherit!" suppressHydrationWarning={home}>{title}</h1>
                    {subtitle && (
                        <p className="m-0 mt-1 max-w-[78ch] text-pretty text-body text-[var(--scene-muted)]" suppressHydrationWarning={home}>{subtitle}</p>
                    )}
                    {children}
                </div>
            </div>
        </div>
    );
}
