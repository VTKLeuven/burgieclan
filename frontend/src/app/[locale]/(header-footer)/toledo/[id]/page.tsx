import { getFeatures } from '@/actions/features';
import { ApiSeed } from '@/components/ApiSeed';
import ToledoCoursePage from '@/components/toledo/ToledoCoursePage';
import { seedApi } from '@/lib/seedApi.server';
import { apiEndpoints, numericId } from '@/utils/apiEndpoints';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

export const metadata: Metadata = {
    title: 'Toledo | Burgieclan',
    description: 'Course material students share while Toledo is down.',
};

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
    const courseId = numericId((await params).id);
    if (!courseId || !(await getFeatures()).toledo) {
        notFound();
    }
    const seed = await seedApi([apiEndpoints.toledoCourse(courseId)]);

    return <ApiSeed seed={seed}><ToledoCoursePage /></ApiSeed>;
}
