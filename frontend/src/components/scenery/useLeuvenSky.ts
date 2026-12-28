'use client';

import { isSnowSeason } from '@/components/scenery/snow';
import { useState, useSyncExternalStore } from 'react';

const noSubscription = () => () => { };

/**
 * The moment the page opened, on the reader's clock. The server, and the browser while it takes over
 * the server's HTML, use Brussels: where nearly every reader is, so the greeting, the date and the sky
 * are right from the first paint rather than filled in a moment later. Elsewhere the browser corrects
 * them right after.
 */
export function useReaderClock() {
    const timeZone = useSyncExternalStore(
        noSubscription,
        () => Intl.DateTimeFormat().resolvedOptions().timeZone,
        () => 'Europe/Brussels',
    );
    const [now] = useState(() => new Date());
    const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(now));
    return { now, timeZone, hour };
}

export interface LeuvenSky {
    night: boolean;
    snow: boolean;
}

/** From six in the evening until six in the morning it is dark over Leuven, all year round; in winter it snows. */
export function useLeuvenSky(): LeuvenSky {
    const { now, timeZone, hour } = useReaderClock();
    return { night: hour >= 18 || hour < 6, snow: isSnowSeason(now, timeZone) };
}

/** The colours of that sky (globals.css). `night` is dusk in light mode; dark mode is always night. */
export const sceneClass = ({ night, snow }: LeuvenSky) => `scene${night ? ' scene-night' : ''}${snow ? ' scene-snow' : ''}`;
