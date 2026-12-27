'use client';

import { useTheme } from '@/components/theme/ThemeProvider';
import { THEME_PREFERENCES, type ThemePreference } from '@/components/theme/themePreference';
import {
    DropdownMenuLabel,
    DropdownMenuPortal,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu';
import { useSwitchLanguage } from '@/hooks/useSwitchLanguage';
import { Settings } from 'lucide-react';
import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { i18nConfig } from '../../../i18nConfig';

const LANGUAGE_NAMES: Record<string, string> = { nl: 'Nederlands', en: 'English' };

/** Language and theme inside the account menu. Signed out there is no such menu: SettingsMenu. */
export default function SettingsSubmenu() {
    const { t } = useTranslation();
    const { preference, setPreference } = useTheme();

    return (
        <DropdownMenuSub>
            <DropdownMenuSubTrigger className="min-h-8 gap-2 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-icon">
                <Settings aria-hidden="true" />
                {t('shell.settings')}
            </DropdownMenuSubTrigger>
            <DropdownMenuPortal>
                {/* On a phone the menu nearly fills the screen: there this lies over it instead of off the edge.
                    Only ever drawn once the menu opens, so there is a window to measure. */}
                <DropdownMenuSubContent sideOffset={window.innerWidth < 640 ? -96 : 2} collisionPadding={8} className="min-w-44">
                    <DropdownMenuLabel>{t('language')}</DropdownMenuLabel>
                    <Suspense fallback={null}>
                        <Languages />
                    </Suspense>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>{t('shell.theme')}</DropdownMenuLabel>
                    <DropdownMenuRadioGroup value={preference} onValueChange={(value) => setPreference(value as ThemePreference)}>
                        {THEME_PREFERENCES.map((option) => (
                            // The menu stays open, to see what a theme looks like and pick another.
                            <DropdownMenuRadioItem key={option} value={option} onSelect={(event) => event.preventDefault()}>
                                {t(`shell.theme_${option}`)}
                            </DropdownMenuRadioItem>
                        ))}
                    </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
            </DropdownMenuPortal>
        </DropdownMenuSub>
    );
}

function Languages() {
    const { language, switchLanguage } = useSwitchLanguage();

    return (
        <DropdownMenuRadioGroup value={language} onValueChange={(locale) => void switchLanguage(locale)}>
            {i18nConfig.locales.map((locale) => (
                <DropdownMenuRadioItem key={locale} value={locale}>{LANGUAGE_NAMES[locale] ?? locale}</DropdownMenuRadioItem>
            ))}
        </DropdownMenuRadioGroup>
    );
}
