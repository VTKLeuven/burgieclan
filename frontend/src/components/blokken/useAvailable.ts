'use client';

import { useUser } from '@/components/UserContext';
import { useEffect, useState } from 'react';
import { fetchAvailable } from './api';

/** Asked once per account per page load: the sidebar renders on every page. */
const known = new Map<string, Promise<boolean>>();

/**
 * Whether this account can use Blokken: signed in through VTK (Fluxus), and the link with vtk.be
 * configured. Without it the tab stays away, so nobody opens a page that can only say no.
 */
export function useBlokkenAvailable(): boolean {
    const { user } = useUser();
    const id = user?.id === undefined ? null : String(user.id);
    const [available, setAvailable] = useState<{ id: string; value: boolean } | null>(null);

    useEffect(() => {
        if (id === null) return;
        let live = true;
        if (!known.has(id)) known.set(id, fetchAvailable().catch(() => false));
        void known.get(id)!.then((value) => live && setAvailable({ id, value }));
        return () => {
            live = false;
        };
    }, [id]);

    return id !== null && available?.id === id && available.value;
}
