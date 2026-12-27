import { getFeatures } from '@/actions/features';
import { ApiSeed } from '@/components/ApiSeed';
import ToledoPage from '@/components/toledo/ToledoPage';
import { seedApi } from '@/lib/seedApi.server';
import { apiEndpoints } from '@/utils/apiEndpoints';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

export const metadata: Metadata = {
    title: 'Toledo | Burgieclan',
    description: 'Course material students share while Toledo is down.',
};

export default async function Page() {
    // Switched off in the admin: the page does not exist, like the API behind it.
    if (!(await getFeatures()).toledo) {
        notFound();
    }
    const seed = await seedApi([apiEndpoints.toledo()]);

    return <ApiSeed seed={seed}><ToledoPage /></ApiSeed>;
}
