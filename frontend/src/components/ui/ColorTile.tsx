import ApiPrefetchLink from '@/components/ui/ApiPrefetchLink';
import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export type ColorTileTone = 'blue' | 'yellow' | 'navy';

const TONES: Record<ColorTileTone, { tile: string; mark: string }> = {
    blue: { tile: 'bg-pastel-blue', mark: 'text-pastel-blue-mark' },
    yellow: { tile: 'bg-pastel-yellow', mark: 'text-pastel-yellow-mark' },
    navy: { tile: 'bg-pastel-navy', mark: 'text-pastel-navy-mark' },
};

/** Two rows of four that never put two strong colours side by side; it repeats for longer lists. */
const RHYTHM: ColorTileTone[] = ['navy', 'blue', 'yellow', 'blue', 'blue', 'yellow', 'blue', 'navy'];
export const tileTone = (index: number): ColorTileTone => RHYTHM[index % RHYTHM.length];

/**
 * A course as a coloured tile, its symbol large and whole in the corner; programmes have a drawing instead,
 * see `ProgramTile`. A narrow tile (two next to each other on a phone) is taller with a smaller symbol, so a
 * long name stays clear of it. The buttons only exist under a mouse, as on a touch screen the title gets their
 * room, and sit beside the link rather than in it, as a button inside an anchor is invalid markup.
 */
export default function ColorTile({ href, apiEndpoints, title, icon: Icon, tone, actions, className }: {
    href: string;
    apiEndpoints?: string | string[];
    title: string;
    icon: LucideIcon;
    tone: ColorTileTone;
    actions?: ReactNode;
    className?: string;
}) {
    const colors = TONES[tone];

    return (
        <div className={cn('group/row @container relative isolate overflow-hidden rounded-card text-on-tile-soft', colors.tile, className)}>
            <Icon
                className={cn(
                    'pointer-events-none absolute right-2 bottom-1 size-10 transition-transform duration-200 ease-out @[14rem]:bottom-[5px] @[14rem]:size-[60px]',
                    'group-hover/row:-translate-x-1 group-hover/row:-translate-y-1 motion-reduce:transform-none',
                    colors.mark,
                )}
                strokeWidth={1.5}
                aria-hidden="true"
            />
            <ApiPrefetchLink
                href={href}
                apiEndpoints={apiEndpoints}
                title={title}
                className={cn(
                    'relative flex h-full min-h-[120px] flex-col rounded-card py-3.5 pl-4 focus-visible:outline-2 focus-visible:-outline-offset-3 focus-visible:outline-focus @[14rem]:min-h-0',
                    // Clear of the symbol beside it, or on a narrow tile only of the buttons above it.
                    actions ? 'pr-10 @[14rem]:pr-16 [@media(hover:none)]:pr-6' : 'pr-6 @[14rem]:pr-16',
                )}
            >
                <span className="line-clamp-4 text-body leading-[19px] font-semibold [overflow-wrap:anywhere] max-sm:hyphens-auto [hyphenate-limit-chars:14_5_4]">{title}</span>
            </ApiPrefetchLink>
            {actions && <div className="absolute top-2 right-2 flex items-center gap-0.5 [@media(hover:none)]:hidden">{actions}</div>}
        </div>
    );
}
