'use client';

import { createContext, createElement, useContext, useSyncExternalStore, type ReactNode } from 'react';

const subscribe = () => () => {};
// `platform` is deprecated but the only one of its kind every browser answers.
const isMac = () => /mac|iphone|ipad|ipod/i.test(navigator.platform);

/** What the request's User-Agent said, so the server already draws the right key. */
const ServerIsMac = createContext(false);

export function IsMacProvider({ value, children }: { value: boolean; children: ReactNode }) {
    return createElement(ServerIsMac.Provider, { value }, children);
}

/** Whether shortcuts go with ⌘ here rather than Ctrl: the server goes by the User-Agent, the browser knows. */
export function useIsMac(): boolean {
    const fromServer = useContext(ServerIsMac);
    return useSyncExternalStore(subscribe, isMac, () => fromServer);
}
