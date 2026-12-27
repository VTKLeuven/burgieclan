'use client';

import LanguageSwitcher from '@/components/header/LanguageSwitcher';
import { OPEN_SETTINGS_EVENT } from '@/components/layout/navEvents';
import { BrightnessPicker, ColorThemePicker } from '@/components/theme/ThemeSwitcher';
import { Dialog } from '@/components/ui/Dialog';
import { DialogTitle } from '@headlessui/react';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

function Setting({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
    return (
        <section>
            <h3 className="m-0 text-body font-semibold text-fg">{title}</h3>
            {description && <p className="m-0 mt-0.5 text-small text-fg-muted">{description}</p>}
            <div className="mt-2.5">{children}</div>
        </section>
    );
}

/**
 * How the site looks and which language it speaks, in one window opened from the account menu.
 * Every choice applies at once, so there is nothing to save.
 */
export default function SettingsDialog() {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);

    useEffect(() => {
        const onOpen = () => setOpen(true);
        window.addEventListener(OPEN_SETTINGS_EVENT, onOpen);
        return () => window.removeEventListener(OPEN_SETTINGS_EVENT, onOpen);
    }, []);

    return (
        <Dialog isOpen={open} onClose={() => setOpen(false)} size="xl">
            <DialogTitle as="h2" className="m-0 text-title-lg font-semibold text-page-title">{t('settings.title')}</DialogTitle>
            <div className="mt-5 grid gap-6">
                <Setting title={t('settings.color_theme')} description={t('settings.color_theme_description')}>
                    <ColorThemePicker />
                </Setting>
                <Setting title={t('settings.brightness')}>
                    <BrightnessPicker />
                </Setting>
                <Setting title={t('language')}>
                    <Suspense fallback={null}>
                        <LanguageSwitcher full />
                    </Suspense>
                </Setting>
            </div>
        </Dialog>
    );
}
