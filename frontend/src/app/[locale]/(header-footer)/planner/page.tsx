import { ApiSeed } from '@/components/ApiSeed';
import StudyPlannerPage from '@/components/study-planner/StudyPlannerPage';
import { seedApi, startRead } from '@/lib/seedApi.server';
import { plannerParams } from '@/components/study-planner/plannerParams';
import { apiEndpoints } from '@/utils/apiEndpoints';
import { COOKIE_NAMES } from '@/utils/cookieNames';
import { cookies } from 'next/headers';

export const metadata = {
    title: 'Planner | Burgieclan',
    description: 'Your KU Leuven timetable: tick off sessions, hide what you skip, mark what is mandatory and export it to your calendar.',
};

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
    const initial = plannerParams(await searchParams, (await cookies()).get(COOKIE_NAMES.PLANNER_VIEW)?.value);
    // The hours studied come from vtk.be, which takes a while: asked now, sent after the page.
    const vtkStudy = startRead(apiEndpoints.vtkStudy());
    const seed = await seedApi([apiEndpoints.studyPlanner()]);

    return <ApiSeed seed={seed}><StudyPlannerPage initial={initial} vtkStudy={vtkStudy} /></ApiSeed>;
}
