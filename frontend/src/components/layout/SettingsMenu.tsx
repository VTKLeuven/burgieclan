'use client';

import LanguageSwitcher from '@/components/header/LanguageSwitcher';
import ThemeSwitcher from '@/components/theme/ThemeSwitcher';
import { Popover, PopoverButton, PopoverPanel } from '@headlessui/react';
import { Languages, Palette, Settings } from 'lucide-react';
import { Suspense, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/** What you set once and then leave alone, language and theme, behind one row of the sidebar. */
export default function SettingsMenu() {
    const { t } = useTranslation();

    return (
        <Popover>
            <PopoverButton className="flex h-7 w-full items-center gap-2.5 rounded-control px-2.5 text-left text-small font-medium text-fg-nav transition-colors hover:bg-sidebar-hover data-open:bg-sidebar-hover [&_svg]:size-4 [&_svg]:text-icon-strong">
                <Settings aria-hidden="true" />
                <span className="truncate">{t('shell.settings')}</span>
            </PopoverButton>
            <PopoverPanel
                anchor={{ to: 'top start', gap: 6 }}
                className="z-[70] w-72 max-w-[calc(100vw-1.5rem)] rounded-card border border-border bg-surface p-1.5 shadow-popover focus:outline-hidden"
            >
                <Row icon={<Languages aria-hidden="true" />} label={t('language')}>
                    <Suspense fallback={null}>
                        <LanguageSwitcher />
                    </Suspense>
                </Row>
                <Row icon={<Palette aria-hidden="true" />} label={t('shell.theme')}>
                    <ThemeSwitcher />
                </Row>
            </PopoverPanel>
        </Popover>
    );
}

function Row({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
    return (
        <div className="flex h-10 items-center gap-2.5 px-2 text-body text-fg [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-icon">
            {icon}
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {children}
        </div>
    );
}
