'use client';

import { type ColorTheme, type ThemePreference } from '@/components/theme/themePreference';
import { COOKIE_NAMES } from '@/utils/cookieNames';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

const ONE_YEAR = 60 * 60 * 24 * 365;

interface ThemeContextValue {
    preference: ThemePreference;
    setPreference: (preference: ThemePreference) => void;
    colorTheme: ColorTheme;
    setColorTheme: (theme: ColorTheme) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/**
 * Changes <html> with every transition switched off for that one frame: the buttons, rows and
 * fields each fade their colours on their own timing, and a theme switch would otherwise ripple
 * across the page instead of happening at once.
 */
function applyAtOnce(change: (root: HTMLElement) => void) {
    const root = document.documentElement;
    const style = document.createElement('style');
    style.textContent = '*,*::before,*::after{transition:none!important}';
    document.head.appendChild(style);
    change(root);
    // Reading a computed style forces the new colours to apply before transitions return.
    void window.getComputedStyle(root).color;
    window.requestAnimationFrame(() => style.remove());
}

/** Puts `.dark` on <html> or takes it off. */
function applyTheme(dark: boolean) {
    if (document.documentElement.classList.contains('dark') === dark) return;
    applyAtOnce((root) => root.classList.toggle('dark', dark));
}

const remember = (cookie: string, value: string) => {
    document.cookie = `${cookie}=${value}; path=/; max-age=${ONE_YEAR}; samesite=lax`;
};

export function ThemeProvider({ initialPreference, initialColorTheme, children }: {
    initialPreference: ThemePreference;
    initialColorTheme: ColorTheme;
    children: ReactNode;
}) {
    const [preference, setPreferenceState] = useState<ThemePreference>(initialPreference);
    const [colorTheme, setColorThemeState] = useState<ColorTheme>(initialColorTheme);

    // While on "system", follow the operating system live, so a laptop that turns dark at sunset
    // takes the page with it.
    useEffect(() => {
        const media = window.matchMedia('(prefers-color-scheme: dark)');
        const sync = () => applyTheme(preference === 'dark' || (preference === 'system' && media.matches));
        sync();
        if (preference !== 'system') return;
        media.addEventListener('change', sync);
        return () => media.removeEventListener('change', sync);
    }, [preference]);

    const setPreference = useCallback((next: ThemePreference) => {
        setPreferenceState(next);
        remember(COOKIE_NAMES.THEME, next);
    }, []);

    const setColorTheme = useCallback((next: ColorTheme) => {
        setColorThemeState(next);
        applyAtOnce((root) => { root.dataset.theme = next; });
        remember(COOKIE_NAMES.COLOR_THEME, next);
    }, []);

    const value = useMemo(
        () => ({ preference, setPreference, colorTheme, setColorTheme }),
        [preference, setPreference, colorTheme, setColorTheme],
    );

    return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
    const context = useContext(ThemeContext);
    if (!context) throw new Error('useTheme must be used inside ThemeProvider');
    return context;
}
