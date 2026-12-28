'use client';

import { sceneClass, useLeuvenSky } from '@/components/scenery/useLeuvenSky';
import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';

/** A band in the colours of the sky over Leuven at this hour, without a drawing. */
export default function SkyPanel({ className, children }: { className?: string; children: ReactNode }) {
    return (
        // The server's clock and the browser's can straddle an hour or midnight.
        <div className={cn(sceneClass(useLeuvenSky()), className)} suppressHydrationWarning>
            {children}
        </div>
    );
}
