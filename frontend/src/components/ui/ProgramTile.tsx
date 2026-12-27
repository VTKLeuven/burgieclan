import { drawingMarkup, type ProgramDrawingName } from '@/components/scenery/programmes';
import ApiPrefetchLink from '@/components/ui/ApiPrefetchLink';
import type { ColorTileTone } from '@/components/ui/ColorTile';
import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';

const TONES: Record<ColorTileTone, { tile: string; panel: string }> = {
    blue: { tile: 'bg-pastel-blue', panel: 'bg-pastel-blue-panel' },
    yellow: { tile: 'bg-pastel-yellow', panel: 'bg-pastel-yellow-panel' },
    navy: { tile: 'bg-pastel-navy', panel: 'bg-pastel-navy-panel' },
};

/**
 * A programme or module as a tile: its drawing on a panel on the left, its name beside it, the star on the
 * right. `download` stands under the star, so nothing moves when it shows under the mouse. The buttons sit
 * beside the link rather than in it, as a button inside an anchor is invalid markup.
 */
export default function ProgramTile({ href, apiEndpoints, title, kicker, drawing, tone, star, download }: {
    href: string;
    apiEndpoints?: string | string[];
    title: string;
    /** A small line above the title. */
    kicker?: string | null;
    drawing: ProgramDrawingName;
    tone: ColorTileTone;
    star: ReactNode;
    download?: ReactNode;
}) {
    const colors = TONES[tone];

    return (
        <div className={cn('group/row @container relative isolate grid overflow-hidden rounded-card text-on-tile-soft', colors.tile)}>
            <ApiPrefetchLink
                href={href}
                apiEndpoints={apiEndpoints}
                title={title}
                className="flex min-h-24 rounded-card focus-visible:outline-2 focus-visible:-outline-offset-3 focus-visible:outline-focus"
            >
                <span className={cn('relative w-[86px] shrink-0 overflow-hidden @[17.5rem]:w-[106px]', colors.panel)}>
                    {/* It bleeds off the bottom, on which most of the drawings stand. */}
                    <svg
                        viewBox="70 0 140 101"
                        className="absolute inset-x-px bottom-0 w-[calc(100%-2px)] origin-bottom transition-transform duration-200 ease-out group-hover/row:scale-105 motion-reduce:transform-none"
                        fill="none"
                        stroke="var(--color-drawing-line)"
                        strokeWidth={1.6}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        dangerouslySetInnerHTML={{ __html: drawingMarkup(drawing) }}
                    />
                </span>
                <span className="flex min-w-0 flex-1 flex-col justify-center py-2.5 pr-11 pl-3.5">
                    {kicker && <span className="line-clamp-3 text-caption text-tile-soft-muted hyphens-auto [overflow-wrap:anywhere] [hyphenate-limit-chars:14_5_4]">{kicker}</span>}
                    <span className="line-clamp-6 text-body leading-[19px] font-semibold [overflow-wrap:anywhere] max-sm:hyphens-auto [hyphenate-limit-chars:14_5_4]">{title}</span>
                </span>
            </ApiPrefetchLink>
            <div className="absolute top-1/2 right-2 -translate-y-1/2">
                {star}
                {/* On the tile's own colour, as the size beside the icon can reach over a long name. */}
                {download && <div className={cn('absolute top-full right-0 rounded-control', colors.tile)}>{download}</div>}
            </div>
        </div>
    );
}
