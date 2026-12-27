import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { i18nConfig } from "../../../i18nConfig";
import { persistLocale } from '@/actions/locale';

const NAMES: Record<string, string> = { nl: 'Nederlands', en: 'English' };

/**
 * NL / EN as a small segmented control next to "Inloggen", or with `full` as two buttons with the
 * whole name of the language, in the settings.
 */
const LanguageSwitcher = ({ full = false }: { full?: boolean }) => {
    const { t, i18n } = useTranslation();
    const pathname = usePathname();
    const router = useRouter();
    const searchParams = useSearchParams();
    const currentLocale = i18n.language;
    const [isTransitioning, setIsTransitioning] = useState(false);

    const locales = i18nConfig.locales.join('|');
    const regex = new RegExp(`^/(${locales})(/|$)`);
    const pathnameNoLocale = pathname.replace(regex, '/');

    const switchLanguage = async (newLocale: string) => {
        if (newLocale === currentLocale) return;

        setIsTransitioning(true);

        const newPathname = newLocale === i18nConfig.defaultLocale
            ? pathnameNoLocale
            : `/${newLocale}${pathnameNoLocale}`;
        const newUrl = `${newPathname}${searchParams.toString() ? `?${searchParams.toString()}` : ''}`;

        await persistLocale(newLocale);
        await i18n.changeLanguage(newLocale);
        router.replace(newUrl);
        router.refresh();

        setTimeout(() => {
            setIsTransitioning(false);
        }, 300);
    };

    return (
        <div
            role="group"
            aria-label={t('language', { defaultValue: 'Language' })}
            className={full ? 'grid grid-cols-2 gap-2' : 'inline-flex h-7 items-center gap-0.5 rounded-[9px] bg-neutral-150 p-0.5'}
        >
            {i18nConfig.locales.map((locale) => (
                <button
                    key={locale}
                    type="button"
                    onClick={() => !isTransitioning && switchLanguage(locale)}
                    aria-pressed={currentLocale === locale}
                    aria-label={NAMES[locale] ?? locale}
                    disabled={isTransitioning}
                    className={full
                        ? `h-10 rounded-control border text-small font-medium transition-colors ${currentLocale === locale
                            ? 'border-primary bg-primary text-on-primary'
                            : 'border-border-field text-fg hover:bg-surface-hover'}`
                        : `inline-flex h-6 min-w-8 items-center justify-center rounded-[7px] px-1.5 text-caption font-medium uppercase transition-colors ${currentLocale === locale
                            ? 'bg-surface text-fg shadow-xs dark:bg-neutral-300'
                            : 'text-fg-muted hover:text-fg'}`}
                >
                    {full ? NAMES[locale] ?? locale : locale}
                </button>
            ))}
        </div>
    );
};

export default LanguageSwitcher;
