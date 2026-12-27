import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';

export type TileTone = 'soft' | 'yellow' | 'navy' | 'outline';

const TONES: Record<TileTone, string> = {
    soft: 'bg-tile-soft text-on-tile-soft',
    yellow: 'bg-tile-yellow text-on-tile-yellow',
    navy: 'bg-tile-navy text-tile-navy-mark',
    outline: 'border border-border-strong bg-surface text-on-tile-soft',
};

const SIZES = {
    sm: 'size-7 rounded-chip [&_svg]:size-[15px]',
    md: 'size-8 rounded-[9px] [&_svg]:size-[17px]',
    lg: 'size-12 rounded-card [&_svg]:size-[26px]',
};

/**
 * A small coloured square with an icon in it: in front of a row, a heading or a page title. Yellow
 * is what is yours, new or now, navy what is on top or done, the soft blue everything else.
 */
export default function IconTile({ tone = 'soft', size = 'sm', className, children }: {
    tone?: TileTone;
    size?: keyof typeof SIZES;
    className?: string;
    children: ReactNode;
}) {
    return (
        <span
            aria-hidden="true"
            className={cn('grid shrink-0 place-items-center transition-colors duration-300', SIZES[size], TONES[tone], className)}
        >
            {children}
        </span>
    );
}
