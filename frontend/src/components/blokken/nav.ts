'use client';

import { localizedHref } from '@/components/ui/Link';
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

/** `router.push` with the reader's locale in the path, as `Link` does it. */
export function useGo(): (href: string) => void {
    const router = useRouter();
    const { i18n } = useTranslation();
    return useCallback((href: string) => router.push(localizedHref(href, i18n.language)), [router, i18n.language]);
}
