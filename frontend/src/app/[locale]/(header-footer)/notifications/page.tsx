import initTranslations from '@/app/i18n';
import { ApiSeed } from '@/components/ApiSeed';
import NotificationsPage from '@/components/notifications/NotificationsPage';
import { seedApi } from '@/lib/seedApi.server';
import { apiEndpoints } from '@/utils/apiEndpoints';
import type { Metadata } from 'next';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
    const { t } = await initTranslations((await params).locale);

    return { title: `${t('notifications.nav')} | Burgieclan` };
}

export default async function Page() {
    const seed = await seedApi([apiEndpoints.notifications()]);

    return <ApiSeed seed={seed}><NotificationsPage /></ApiSeed>;
}
