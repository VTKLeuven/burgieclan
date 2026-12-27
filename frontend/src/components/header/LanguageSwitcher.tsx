import { useTranslation } from "react-i18next";
import { i18nConfig } from "../../../i18nConfig";
import { useSwitchLanguage } from '@/hooks/useSwitchLanguage';

/** NL / EN as a small segmented control, used at the foot of the sidebar and next to "Inloggen". */
const LanguageSwitcher = () => {
    const { t } = useTranslation();
    const { language, switching, switchLanguage } = useSwitchLanguage();

    return (
        <div
            role="group"
            aria-label={t('language', { defaultValue: 'Language' })}
            className="inline-flex h-7 items-center gap-0.5 rounded-[9px] bg-neutral-150 p-0.5"
        >
            {i18nConfig.locales.map((locale) => (
                <button
                    key={locale}
                    type="button"
                    onClick={() => void switchLanguage(locale)}
                    aria-pressed={language === locale}
                    aria-label={locale === 'nl' ? 'Nederlands' : 'English'}
                    disabled={switching}
                    className={`inline-flex h-6 min-w-8 items-center justify-center rounded-[7px] px-1.5 text-caption font-medium uppercase transition-colors ${language === locale
                        ? 'bg-surface text-fg shadow-xs dark:bg-neutral-300'
                        : 'text-fg-muted hover:text-fg'
                        }`}
                >
                    {locale}
                </button>
            ))}
        </div>
    );
};

export default LanguageSwitcher;
