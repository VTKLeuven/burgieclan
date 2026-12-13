'use client';

import { useEffect, useState } from 'react';

/**
 * A JSON file of drawings under `public/images/blokken/`, fetched the first time it is needed and then
 * kept. A failed attempt may be tried again. `sprites.json` and `plans.json` load like this in
 * `sprites.ts`; `feest.json` and `podium.json` are small and only needed on some days and some pages.
 */
export function lazyJson<T>(path: string): { get: () => T | null; load: () => Promise<T> } {
    let value: T | null = null;
    let loading: Promise<T> | null = null;
    return {
        get: () => value,
        load: () => {
            // `no-cache`: always ask whether the file changed (see `fetchJson` in `sprites.ts`).
            loading ??= fetch(path, { cache: 'no-cache' })
                .then((response) => {
                    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
                    return response.json() as Promise<T>;
                })
                .then(
                    (data) => {
                        value = data;
                        return data;
                    },
                    (error: unknown) => {
                        loading = null;
                        throw error;
                    },
                );
            return loading;
        },
    };
}

/** True once `load` finished; starts it when it was not ready yet. Nothing on failure: the page stays without. */
export function useLoaded(ready: () => boolean, load: () => Promise<unknown>, enabled = true): boolean {
    const [done, setDone] = useState(ready);
    useEffect(() => {
        if (done || !enabled) return;
        let live = true;
        load().then(
            () => live && setDone(true),
            () => {},
        );
        return () => {
            live = false;
        };
    }, [done, enabled, load]);
    return done || ready();
}
