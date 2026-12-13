'use client';

import { useUser } from '@/components/UserContext';
import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from 'react';
import { fetchAvailable } from './api';

/** The endpoint, also read by the root layout on the server (`seedApi`). */
export const BLOKKEN_AVAILABLE_ENDPOINT = '/api/vtk_blokken/available';

/**
 * What the server already knew when it drew the page: `null` when it did not ask (signed out) or got no
 * answer in time. Without it the tab only appeared after a fetch, and the whole sidebar shifted down.
 */
const Seed = createContext<boolean | null>(null);

export function BlokkenAvailableProvider({ value, children }: { value: boolean | null; children: ReactNode }) {
    return createElement(Seed.Provider, { value }, children);
}

/** The server's answer, if it gave one; `BlokkenShell` starts from it instead of a loading screen. */
export const useBlokkenSeed = (): boolean | null => useContext(Seed);

/** Asked once per account per page load: the sidebar renders on every page. */
const known = new Map<string, Promise<boolean>>();

/**
 * Whether this account can use Blokken: signed in through VTK (Fluxus), and the link with vtk.be
 * configured. Without it the tab stays away, so nobody opens a page that can only say no.
 */
export function useBlokkenAvailable(): boolean {
    const { user } = useUser();
    const seed = useBlokkenSeed();
    const id = user?.id === undefined ? null : String(user.id);
    const [available, setAvailable] = useState<{ id: string; value: boolean } | null>(null);

    useEffect(() => {
        if (id === null || seed !== null) return;
        let live = true;
        if (!known.has(id)) known.set(id, fetchAvailable().catch(() => false));
        void known.get(id)!.then((value) => live && setAvailable({ id, value }));
        return () => {
            live = false;
        };
    }, [id, seed]);

    if (id === null) return false;
    if (seed !== null) return seed;
    return available?.id === id && available.value;
}
