'use client';

import { DRAWINGS, SCENE, type Scene, type SceneDrawing } from '@/components/scenery/leuven';
import { snowman, streetSnow } from '@/components/scenery/snow';
import { PAGE_STREET_SNOW, ROOF_SNOW } from '@/components/scenery/snowCaps';
import Snowfall from '@/components/scenery/Snowfall';
import { sceneClass, useLeuvenSky } from '@/components/scenery/useLeuvenSky';
import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';

const street = ({ width, height, ground }: SceneDrawing) =>
    `<rect y="${ground - 1}" width="${width}" height="${height - ground + 1}" fill="${SCENE.ground}"/>`;

/** The drawing without snow is one picture; with snow it is two, and flakes fall in between. */
function draw(scene: Scene) {
    const drawing = DRAWINGS[scene]();
    const { ground, stars, sky, behind, front } = drawing;
    const home = scene === 'leuven';
    const snow = ROOF_SNOW[scene];
    return {
        ...drawing,
        dry: stars + sky + behind + front + street(drawing),
        // No stars: standing still between the flakes, they look like snow that hangs.
        snowyBehind: sky + behind + (home ? '' : PAGE_STREET_SNOW) + snow.behind,
        snowyFront: front + snow.front + street(drawing) + streetSnow(ground) + snowman(drawing.snowman, ground + 1, home ? 1 : 0.85),
    };
}

/** The text runs on until just before the drawing, and not every drawing takes the same room. */
const TEXT_WIDTHS: Record<Exclude<Scene, 'leuven'>, string> = {
    castle: '@[44rem]:max-w-[calc(100%-25rem)]',
    library: '@[44rem]:max-w-[calc(100%-13.5rem)]',
    townHall: '@[44rem]:max-w-[calc(100%-17.5rem)]',
    journey: '@[44rem]:max-w-[calc(100%-26rem)]',
};

// Drawn once per scene; the markup never depends on anything but the constants of this folder.
const drawn = new Map<Scene, ReturnType<typeof draw>>();
function drawingOf(scene: Scene) {
    let result = drawn.get(scene);
    if (!result) {
        result = draw(scene);
        drawn.set(scene, result);
    }
    return result;
}

interface PageBandProps {
    title: ReactNode;
    subtitle?: ReactNode;
    scene: Scene;
    children?: ReactNode;
    className?: string;
}

/**
 * The top of a main page: its title in the sky over a piece of Leuven, drawn on the right. By day, at
 * dusk or at night, and under snow in winter (useLeuvenSky). The drawing is decoration, so screen readers skip it. In a narrow page it moves below the
 * text, smaller, instead of behind it.
 */
export default function PageBand({ title, subtitle, scene, children, className }: PageBandProps) {
    const { width, height, clearFrom, dry, snowyBehind, snowyFront } = drawingOf(scene);
    const sky = useLeuvenSky();
    const home = scene === 'leuven';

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
            {/* The server's clock and the browser's can straddle an hour or midnight. */}
            <div
                className={cn(sceneClass(sky), 'relative overflow-hidden rounded-card', home ? '@[54rem]:min-h-[172px]' : '@[44rem]:min-h-[140px]')}
                suppressHydrationWarning
            >
                {sky.snow ? (
                    <>
                        {picture(snowyBehind)}
                        <Snowfall height={height} clearFrom={clearFrom}>{picture(snowyFront)}</Snowfall>
                    </>
                ) : picture(dry)}
                <div
                    className={cn(
                        'relative flex min-w-0 flex-col px-5 pt-5 @[44rem]:px-6 print:p-0',
                        home
                            ? 'pb-[126px] @[54rem]:max-w-[calc(100%-33rem)] @[54rem]:pt-6 @[54rem]:pb-6'
                            // The street at the back is 44 high: a long subtitle makes the band higher rather than run over it.
                            : 'pb-[96px] @[44rem]:min-h-[140px] @[44rem]:pb-11',
                        !home && TEXT_WIDTHS[scene],
                    )}
                >
                    <h1 className="vtk-page-title text-[26px] leading-[1.18] text-inherit! @[44rem]:text-[28px]" suppressHydrationWarning={home}>{title}</h1>
                    {subtitle && (
                        <p className="m-0 mt-1 max-w-[78ch] text-pretty text-[15px] leading-[1.42] text-[var(--scene-muted)] @[44rem]:text-[16px]" suppressHydrationWarning={home}>{subtitle}</p>
                    )}
                    {children}
                </div>
            </div>
        </div>
    );
}
