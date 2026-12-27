import ApiPrefetchLink from '@/components/ui/ApiPrefetchLink';
import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export type ColorTileTone = 'soft' | 'yellow' | 'navy';

const TONES: Record<ColorTileTone, { tile: string; muted: string; mark: string }> = {
    soft: { tile: 'bg-tile-soft text-on-tile-soft', muted: 'text-tile-soft-muted', mark: 'text-tile-soft-mark' },
    yellow: { tile: 'bg-tile-yellow text-on-tile-yellow', muted: 'text-tile-yellow-muted', mark: 'text-tile-yellow-mark' },
    navy: { tile: 'bg-tile-navy text-on-tile-navy', muted: 'text-tile-navy-muted', mark: 'text-tile-navy-mark' },
};

/** Two rows of four that never put two strong colours side by side; it repeats for longer lists. */
const RHYTHM: ColorTileTone[] = ['navy', 'soft', 'yellow', 'soft', 'soft', 'yellow', 'soft', 'navy'];
export const tileTone = (index: number): ColorTileTone => RHYTHM[index % RHYTHM.length];

/**
 * A course or programme as a coloured tile. With buttons that are always there (programmes) the symbol
 * stands on the left and the buttons on the right, all on one line: above each other in one corner they
 * read as two loose icons. Otherwise (courses) the symbol is large and whole in the corner. A narrow tile
 * (two next to each other on a phone) is taller with a smaller symbol, so a long name stays clear of it.
 * The buttons sit beside the link rather than in it, as a button inside an anchor is invalid markup.
 */
export default function ColorTile({ href, apiEndpoints, title, kicker, icon: Icon, tone, actions, mouseOnly = false, className }: {
    href: string;
    apiEndpoints?: string | string[];
    title: string;
    /** A small line above the title. */
    kicker?: string | null;
    icon: LucideIcon;
    tone: ColorTileTone;
    actions?: ReactNode;
    /** The actions only exist under a mouse; on a touch screen the title gets their room. */
    mouseOnly?: boolean;
    className?: string;
}) {
    const colors = TONES[tone];
    const symbolFirst = Boolean(actions) && !mouseOnly;

    return (
        <div className={cn('group/row @container relative isolate overflow-hidden rounded-card', symbolFirst && 'flex', colors.tile, className)}>
            {!symbolFirst && (
                <Icon
                    className={cn(
                        'pointer-events-none absolute right-2 bottom-1 size-10 transition-transform duration-200 ease-out @[14rem]:bottom-[5px] @[14rem]:size-[60px]',
                        'group-hover/row:-translate-x-1 group-hover/row:-translate-y-1 motion-reduce:transform-none',
                        colors.mark,
                    )}
                    strokeWidth={1.5}
                    aria-hidden="true"
                />
            )}
            <ApiPrefetchLink
                href={href}
                apiEndpoints={apiEndpoints}
                title={title}
                className={cn(
                    'relative flex rounded-card pl-4 focus-visible:outline-2 focus-visible:-outline-offset-3 focus-visible:outline-focus',
                    symbolFirst
                        // Room for the star; a second button that shows under the mouse covers the end of a long line.
                        ? 'min-w-0 flex-1 items-center gap-3 py-3 pr-11 @[19rem]:gap-3.5 [@media(hover:none)]:pr-[68px]'
                        // Clear of the symbol beside it, or on a narrow tile only of the buttons above it.
                        : cn('h-full min-h-[120px] flex-col py-3.5 @[14rem]:min-h-0', actions ? 'pr-10 @[14rem]:pr-16 [@media(hover:none)]:pr-6' : 'pr-6 @[14rem]:pr-16'),
                )}
            >
                {symbolFirst && (
                    <Icon
                        className={cn('size-8 shrink-0 @[19rem]:size-[38px] transition-transform duration-200 ease-out group-hover/row:scale-105 motion-reduce:transform-none', colors.mark)}
                        strokeWidth={1.6}
                        aria-hidden="true"
                    />
                )}
                <span className="flex min-w-0 flex-col">
                    {kicker && <span className={cn('line-clamp-3 text-caption hyphens-auto [overflow-wrap:anywhere] [hyphenate-limit-chars:14_5_4]', colors.muted)}>{kicker}</span>}
                    <span className="line-clamp-4 text-body leading-[19px] font-semibold [overflow-wrap:anywhere] max-sm:hyphens-auto [hyphenate-limit-chars:14_5_4]">{title}</span>
                </span>
            </ApiPrefetchLink>
            {actions && (
                <div
                    className={cn(
                        'absolute right-2 flex items-center gap-0.5',
                        symbolFirst ? 'top-1/2 -translate-y-1/2 rounded-[8px] group-focus-within/row:bg-inherit group-hover/row:bg-inherit' : 'top-2',
                        mouseOnly && '[@media(hover:none)]:hidden',
                    )}
                >
                    {actions}
                </div>
            )}
        </div>
    );
}
