'use client';

import { useTheme } from '@/components/theme/ThemeProvider';
import { THEME_PREFERENCES, type ThemePreference } from '@/components/theme/themePreference';
import { useSwitchLanguage } from '@/hooks/useSwitchLanguage';
import { RadioGroup, RadioItem } from '@radix-ui/react-dropdown-menu';
import { Languages, Monitor, Moon, Palette, Sun } from 'lucide-react';
import { Suspense, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { i18nConfig } from '../../../i18nConfig';

const LANGUAGE_NAMES: Record<string, string> = { nl: 'Nederlands', en: 'English' };
const THEME_ICONS: Record<ThemePreference, typeof Sun> = { light: Sun, dark: Moon, system: Monitor };

/**
 * Language and theme as two rows of the account menu, each with its choices beside it. Menu items rather than
 * LanguageSwitcher and ThemeSwitcher, whose plain buttons the arrow keys of a menu skip. Signed out: SettingsMenu.
 */
export default function AccountPreferences() {
    return (
        <>
            <Suspense fallback={null}>
                <LanguageRow />
            </Suspense>
            <ThemeRow />
        </>
    );
}

function LanguageRow() {
    const { t } = useTranslation();
    const { language, switchLanguage } = useSwitchLanguage();

    return (
        <Row icon={<Languages aria-hidden="true" />} label={t('language')} value={language} onChange={(locale) => void switchLanguage(locale)}>
            {i18nConfig.locales.map((locale) => (
                <Choice key={locale} value={locale} label={LANGUAGE_NAMES[locale] ?? locale}>
                    <span className="text-caption font-medium uppercase">{locale}</span>
                </Choice>
            ))}
        </Row>
    );
}

function ThemeRow() {
    const { t } = useTranslation();
    const { preference, setPreference } = useTheme();

    return (
        <Row icon={<Palette aria-hidden="true" />} label={t('shell.theme')} value={preference} onChange={(value) => setPreference(value as ThemePreference)}>
            {THEME_PREFERENCES.map((option) => {
                const Icon = THEME_ICONS[option];
                return (
                    // The menu stays open, to see what a theme looks like and pick another.
                    <Choice key={option} value={option} label={t(`shell.theme_${option}`)} keepOpen>
                        <Icon className="size-3.5" aria-hidden="true" />
                    </Choice>
                );
            })}
        </Row>
    );
}

function Row({ icon, label, value, onChange, children }: {
    icon: ReactNode;
    label: string;
    value: string;
    onChange: (value: string) => void;
    children: ReactNode;
}) {
    return (
        <div className="flex min-h-8 items-center gap-2 px-2 text-body [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-icon">
            {icon}
            <span className="min-w-0 flex-1 truncate">{label}</span>
            <RadioGroup
                value={value}
                onValueChange={onChange}
                aria-label={label}
                className="inline-flex h-7 items-center gap-0.5 rounded-[9px] bg-neutral-150 p-0.5"
            >
                {children}
            </RadioGroup>
        </div>
    );
}

function Choice({ value, label, keepOpen, children }: { value: string; label: string; keepOpen?: boolean; children: ReactNode }) {
    return (
        <RadioItem
            value={value}
            aria-label={label}
            title={label}
            onSelect={keepOpen ? (event) => event.preventDefault() : undefined}
            className="inline-flex h-6 min-w-8 cursor-pointer items-center justify-center rounded-[7px] px-1.5 text-fg-muted outline-hidden transition-colors hover:text-fg not-hover:focus-visible:ring-2 not-hover:focus-visible:ring-primary data-[state=checked]:bg-surface data-[state=checked]:text-fg data-[state=checked]:shadow-xs dark:data-[state=checked]:bg-neutral-300"
        >
            {children}
        </RadioItem>
    );
}
