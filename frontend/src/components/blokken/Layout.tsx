import type { ReactNode } from 'react';

/**
 * The pages of Blokken over the full width of the page: what a page is about on the left, what goes with it
 * in a column on the right. The app has one column, and so does this on a phone and a narrow screen: first
 * `children`, then `side`, then `below` (which on a wide screen sits under `children` again).
 */
export function Columns({ children, side, below }: { children: ReactNode; side: ReactNode; below?: ReactNode }) {
    return (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px] xl:grid-rows-[auto_1fr] xl:items-start 2xl:grid-cols-[minmax(0,1fr)_380px]">
            <div className="grid grid-cols-1 gap-4">{children}</div>
            <div className="grid grid-cols-1 gap-4 xl:col-start-2 xl:row-span-2 xl:row-start-1">{side}</div>
            {below ? <div className="grid grid-cols-1 gap-4">{below}</div> : null}
        </div>
    );
}

/** Two equal columns of cards on a wide screen, each as long as it is; one column on a narrow one. */
export function Halves({ left, right }: { left: ReactNode; right: ReactNode }) {
    return (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:items-start">
            <div className="grid grid-cols-1 gap-4 empty:hidden">{left}</div>
            <div className="grid grid-cols-1 gap-4 empty:hidden">{right}</div>
        </div>
    );
}
