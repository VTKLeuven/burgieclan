import { persistLocale } from '@/actions/locale';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { i18nConfig } from '../../i18nConfig';

/** Changes the language of the site and stays on the same page. Needs a Suspense around it (useSearchParams). */
export function useSwitchLanguage() {
    const { i18n } = useTranslation();
    const pathname = usePathname();
    const router = useRouter();
    const searchParams = useSearchParams();
    const [switching, setSwitching] = useState(false);

    const switchLanguage = async (locale: string) => {
        if (switching || locale === i18n.language) return;
        setSwitching(true);

        const path = pathname.replace(new RegExp(`^/(${i18nConfig.locales.join('|')})(/|$)`), '/');
        const localized = locale === i18nConfig.defaultLocale ? path : `/${locale}${path}`;
        const query = searchParams.toString();

        await persistLocale(locale);
        await i18n.changeLanguage(locale);
        router.replace(`${localized}${query ? `?${query}` : ''}`);
        router.refresh();

        setTimeout(() => setSwitching(false), 300);
    };

    return { language: i18n.language, switching, switchLanguage };
}
