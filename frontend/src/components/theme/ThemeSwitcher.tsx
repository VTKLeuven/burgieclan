'use client';

import { useTheme } from '@/components/theme/ThemeProvider';
import { COLOR_THEMES, THEME_PREFERENCES, type ColorTheme, type ThemePreference } from '@/components/theme/themePreference';
import { cn } from '@/lib/utils';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const ICONS: Record<ThemePreference, typeof Sun> = { light: Sun, dark: Moon, system: Monitor };

const CHOICE = 'transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

/** Light, dark or whatever the computer says. */
export function BrightnessPicker() {
    const { t } = useTranslation();
    const { preference, setPreference } = useTheme();

    return (
        <div role="group" aria-label={t('settings.brightness')} className="grid grid-cols-3 gap-2">
            {THEME_PREFERENCES.map((option) => {
                const Icon = ICONS[option];
                const chosen = preference === option;
                return (
                    <button
                        key={option}
                        type="button"
                        onClick={() => setPreference(option)}
                        aria-pressed={chosen}
                        className={cn(
                            CHOICE,
                            'flex h-10 items-center justify-center gap-2 rounded-control border text-small font-medium',
                            chosen ? 'border-primary bg-primary text-on-primary' : 'border-border-field text-fg hover:bg-surface-hover',
                        )}
                    >
                        <Icon className="size-4" aria-hidden="true" />
                        {t(`shell.theme_${option}`)}
                    </button>
                );
            })}
        </div>
    );
}

/**
 * What each theme looks like, as a small drawing of the page: the ground, the active row, the
 * accent. Its own colours rather than the tokens, which only hold those of the theme in use.
 */
const PREVIEW: Record<ColorTheme, { canvas: string; primary: string; brand: string; line: string }> = {
    vtk: { canvas: '#e2e6f0', primary: '#0f1a36', brand: '#f7b512', line: '#c3cadb' },
    arenberg: { canvas: '#deeae0', primary: '#124324', brand: '#e0a526', line: '#b9cfbd' },
    baksteen: { canvas: '#f3e2db', primary: '#7a2a12', brand: '#e8a13a', line: '#dfc3b6' },
    elixir: { canvas: '#e8e4f2', primary: '#44206f', brand: '#f2769b', line: '#cbc2df' },
};

export function ColorThemePicker() {
    const { t } = useTranslation();
    const { colorTheme, setColorTheme } = useTheme();

    return (
        <div role="group" aria-label={t('settings.color_theme')} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {COLOR_THEMES.map((theme) => {
                const chosen = colorTheme === theme;
                const { canvas, primary, brand, line } = PREVIEW[theme];
                return (
                    <button
                        key={theme}
                        type="button"
                        onClick={() => setColorTheme(theme)}
                        aria-pressed={chosen}
                        className={cn(
                            CHOICE,
                            'overflow-hidden rounded-card border text-left',
                            chosen ? 'border-primary ring-1 ring-primary' : 'border-border-strong hover:border-border-field',
                        )}
                    >
                        <span className="flex h-16 gap-1.5 p-1.5" style={{ background: canvas }} aria-hidden="true">
                            <span className="flex w-7 flex-col gap-1 pt-0.5">
                                <span className="h-2 rounded-[3px]" style={{ background: primary }}>
                                    <span className="mt-[2px] ml-[3px] block size-1 rounded-full" style={{ background: brand }} />
                                </span>
                                <span className="h-1 w-5 rounded-full" style={{ background: line }} />
                                <span className="h-1 w-6 rounded-full" style={{ background: line }} />
                            </span>
                            <span className="flex flex-1 flex-col gap-1 rounded-[5px] bg-white p-1.5">
                                <span className="h-1.5 w-8 rounded-full" style={{ background: primary }} />
                                <span className="h-1 w-full rounded-full" style={{ background: line }} />
                                <span className="mt-auto h-2.5 w-5 self-end rounded-[3px]" style={{ background: primary }} />
                            </span>
                        </span>
                        <span className="flex h-9 items-center justify-between gap-1 px-2.5 text-small font-medium text-fg">
                            {t(`settings.color_${theme}`)}
                            {chosen && <Check className="size-4 text-primary-text" aria-hidden="true" />}
                        </span>
                    </button>
                );
            })}
        </div>
    );
}
