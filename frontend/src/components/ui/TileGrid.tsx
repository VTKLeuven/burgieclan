import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';

/**
 * The number of columns that leaves the last row the fullest, so eight tiles stand as four and four
 * and not as five and three. The first of `options` wins a tie.
 */
export function balancedColumns(count: number, options: readonly number[]): number {
    const gap = (columns: number) => (columns - (count % columns)) % columns;
    return options.reduce((best, columns) => (gap(columns) < gap(best) ? columns : best));
}

// Written out: Tailwind only ships the classes it can read in the source.
const MEDIUM: Record<number, string> = { 2: '@[34rem]:grid-cols-2', 3: '@[34rem]:grid-cols-3' };
const LARGE: Record<number, string> = { 2: '@[46rem]:grid-cols-2', 3: '@[46rem]:grid-cols-3', 4: '@[46rem]:grid-cols-4' };
const WIDE: Record<number, string> = { 2: '@[60rem]:grid-cols-2', 3: '@[60rem]:grid-cols-3', 4: '@[60rem]:grid-cols-4', 5: '@[60rem]:grid-cols-5' };

/**
 * The grid of `ColorTile`s and `ProgramTile`s. `compact` for short names (courses): two next to each other on a phone,
 * up to five on a wide page. Otherwise wide tiles for programmes, with another column only once
 * "Master ingenieurswetenschappen" fits on one line in it.
 */
export default function TileGrid({ count, compact = false, children }: { count: number; compact?: boolean; children: ReactNode }) {
    const columns = compact
        ? cn('grid-cols-2', MEDIUM[balancedColumns(count, [3, 2])], LARGE[balancedColumns(count, [4, 3])], WIDE[balancedColumns(count, [4, 5, 3])])
        : cn('grid-cols-1 @[38rem]:grid-cols-2', count > 2 && count !== 4 && '@[57rem]:grid-cols-3');

    return (
        <div className="@container">
            <div className={cn('grid gap-3', columns)}>{children}</div>
        </div>
    );
}
