import SkyPanel from '@/components/scenery/SkyPanel';
import IconTile from '@/components/ui/IconTile';
import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * The top of a course, programme or module: the sky of the main pages (PageBand), with
 * its own symbol in a yellow square and once more, large, cut off by the corner.
 */
export default function SymbolBand({ icon: Icon, children, className }: { icon: LucideIcon; children: ReactNode; className?: string }) {
    return (
        <SkyPanel className={cn('relative rounded-card px-5 py-5 sm:px-6 sm:py-6 print:p-0', className)}>
            {/* Clipped here and not on the band, which would cut off the lecturers' tooltips. */}
            <span className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit] print:hidden" aria-hidden="true">
                <Icon className="absolute -right-5 -bottom-10 size-[200px] text-[var(--scene-mark)]" strokeWidth={1.25} />
            </span>
            <div className="relative flex items-start gap-4">
                <IconTile tone="yellow" size="lg" className="hidden sm:grid print:hidden"><Icon /></IconTile>
                <div className="min-w-0 flex-1">{children}</div>
            </div>
        </SkyPanel>
    );
}
