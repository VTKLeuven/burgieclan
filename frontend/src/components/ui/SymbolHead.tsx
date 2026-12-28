import IconTile from '@/components/ui/IconTile';
import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * The top of a course, programme or module: its own symbol in a yellow square before the title,
 * straight on the page, with a line beneath. The sky over Leuven is left to the main pages (PageBand).
 */
export default function SymbolHead({ icon: Icon, children, className }: { icon: LucideIcon; children: ReactNode; className?: string }) {
    return (
        <div className={cn('flex items-start gap-4 border-b border-border pb-6', className)}>
            <IconTile tone="yellow" size="lg" className="hidden sm:grid print:hidden"><Icon /></IconTile>
            <div className="min-w-0 flex-1">{children}</div>
        </div>
    );
}
