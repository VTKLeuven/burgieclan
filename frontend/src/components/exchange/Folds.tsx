'use client';

import Collapse from '@/components/ui/Collapse';
import { cn } from '@/lib/utils';
import { ChevronDown } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';

// What the Erasmus and ATHENS tabs share, so the two pages stay each other's twin.

/** A heading of the side column with what is under it folded away until someone wants to read it. */
export function Fold({ id, title, children }: { id: string; title: string; children: ReactNode }) {
    const [open, setOpen] = useState(false);
    return (
        <section className="border-b border-border last:border-b-0">
            <h2 className="m-0">
                <button
                    type="button"
                    className="flex min-h-11 w-full items-center justify-between gap-2 text-left text-small font-semibold text-fg"
                    aria-expanded={open}
                    aria-controls={id}
                    onClick={() => setOpen((before) => !before)}
                >
                    {title}
                    <ChevronDown className={cn('size-4 text-icon transition-transform duration-200', open && 'rotate-180')} aria-hidden="true" />
                </button>
            </h2>
            <Collapse open={open} id={id}>
                <div className="pt-1 pb-4">{children}</div>
            </Collapse>
        </section>
    );
}

/** What someone opened per list, for as long as this tab lives: coming back from a detail page finds it open. */
const openedBefore = new Map<string, ReadonlySet<string>>();

export function useOpenedGroups(list: string): [ReadonlySet<string>, (key: string) => void] {
    const [opened, setOpened] = useState<ReadonlySet<string>>(() => openedBefore.get(list) ?? new Set());
    useEffect(() => { openedBefore.set(list, opened); }, [list, opened]);

    const toggle = (key: string) => setOpened((before) => {
        const next = new Set(before);
        if (!next.delete(key)) next.add(key);
        return next;
    });
    return [opened, toggle];
}

/** A university or country in a `vtk-list`, with its rows folded under it. Without `onToggle` it stays as it is. */
export function FoldGroup({ id, title, detail, count, open, onToggle, level = 3, children }: {
    id: string;
    title: string;
    /** The quiet text beside the title. */
    detail?: ReactNode;
    count: number;
    open: boolean;
    onToggle?: () => void;
    level?: 3 | 4;
    children: ReactNode;
}) {
    const Heading = level === 3 ? 'h3' : 'h4';
    return (
        <section aria-label={title}>
            <Heading className="m-0">
                <button
                    type="button"
                    className="flex min-h-12 w-full items-center gap-2 px-4 py-2 text-left transition-colors enabled:hover:bg-surface-hover"
                    aria-expanded={open}
                    aria-controls={id}
                    disabled={!onToggle}
                    onClick={onToggle}
                >
                    <span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-baseline sm:gap-x-2">
                        <span className="shrink-0 text-body font-semibold text-fg">{title}</span>
                        {detail && <span className="min-w-0 truncate text-small font-normal text-fg-muted">{detail}</span>}
                    </span>
                    <span className="text-small font-normal text-fg-muted tabular">{count}</span>
                    {onToggle && <ChevronDown className={cn('size-4 shrink-0 text-icon transition-transform duration-200', open && 'rotate-180')} aria-hidden="true" />}
                </button>
            </Heading>
            <Collapse open={open} id={id}>
                <div className="border-t border-border">{children}</div>
            </Collapse>
        </section>
    );
}

/** A filter that is on or off, drawn as a chip. */
export function ToggleChip({ active, onClick, title, children }: { active: boolean; onClick: () => void; title?: string; children: ReactNode }) {
    return (
        <button
            type="button"
            aria-pressed={active}
            title={title}
            onClick={onClick}
            className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-control border px-2.5 text-small font-medium transition-colors',
                active
                    ? 'border-nav-active bg-nav-active text-on-nav-active'
                    : 'border-border bg-surface text-fg-secondary hover:border-border-strong hover:bg-surface-hover',
            )}
        >
            {children}
        </button>
    );
}
