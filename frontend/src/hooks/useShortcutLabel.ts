'use client';

import { useSyncExternalStore } from 'react';

const never = () => () => { };

function isMac(): boolean {
    return /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);
}

/** The key a shortcut starts with here: ⌘ on a Mac, Ctrl on every other computer. */
export function useShortcutKey(): '⌘' | 'Ctrl' {
    return useSyncExternalStore(never, () => (isMac() ? '⌘' : 'Ctrl'), () => 'Ctrl');
}
