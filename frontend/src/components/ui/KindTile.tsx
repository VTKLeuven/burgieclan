import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';
import type { CSSProperties } from 'react';

/** An icon on a tile in a colour of its own: a kind of document, a type of file (utils/documentKinds). */
export default function KindTile({ look, size = 'md', title, className }: {
    look: { icon: LucideIcon; style: CSSProperties };
    size?: 'sm' | 'md' | 'lg' | 'xl';
    /** What the icon stands for, as a tooltip; without one it is decoration. */
    title?: string;
    className?: string;
}) {
    const Icon = look.icon;
    return (
        <span
            style={look.style}
            title={title}
            aria-hidden={title ? undefined : true}
            aria-label={title}
            role={title ? 'img' : undefined}
            className={cn(
                'tint-tile grid shrink-0 place-items-center',
                size === 'sm' && 'size-6 rounded-[7px] [&_svg]:size-3.5',
                size === 'md' && 'size-8 rounded-[9px] [&_svg]:size-[18px]',
                size === 'lg' && 'size-10 rounded-control [&_svg]:size-5',
                size === 'xl' && 'size-12 rounded-card [&_svg]:size-6',
                className,
            )}
        >
            <Icon aria-hidden="true" />
        </span>
    );
}
