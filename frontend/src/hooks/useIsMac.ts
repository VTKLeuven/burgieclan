'use client';

import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};
// `platform` is deprecated but the only one of its kind every browser answers.
const isMac = () => /mac|iphone|ipad|ipod/i.test(navigator.platform);

/** Whether shortcuts go with ⌘ here rather than Ctrl. False while rendering on the server. */
export const useIsMac = (): boolean => useSyncExternalStore(subscribe, isMac, () => false);
