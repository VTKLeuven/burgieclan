import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';

/** The same height in every tile, so they line up. */
export const PICTURE = 116;

/**
 * A tile with a drawing of what it looks like now and only a name below, on the page of a group and on My
 * Leuven (29 December 2026). No line of text goes with it, on purpose.
 */
export const tile = 'vtk-card flex w-full min-w-0 cursor-pointer flex-col gap-2.5 p-2.5! text-left transition-colors hover:bg-surface-hover';

export const Name = ({ children }: { children: ReactNode }) => <span className="block truncate px-1 text-body font-semibold text-page-title">{children}</span>;

export function Picture({ fill, className, children }: { fill?: string; className?: string; children: ReactNode }) {
    return (
        <span
            aria-hidden="true"
            className={cn('pointer-events-none relative flex w-full items-center justify-center overflow-hidden rounded-xl bg-surface-muted', className)}
            style={{ height: PICTURE, background: fill }}
        >
            {children}
        </span>
    );
}
