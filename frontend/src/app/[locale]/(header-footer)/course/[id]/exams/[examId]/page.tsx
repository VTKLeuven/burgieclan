import { getFeatures } from '@/actions/features';
import { ApiSeed } from '@/components/ApiSeed';
import ExamPage from '@/components/exam/ExamPage';
import { curriculumTreeOpen, mergeSeeds, seedApi, treeEndpointsForCoursePaths } from '@/lib/seedApi.server';
import { apiEndpoints, numericId } from '@/utils/apiEndpoints';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

export const metadata: Metadata = {
    title: 'Exam reconstruction | Burgieclan',
    description: 'Rebuild an exam together with the students who took it.',
    robots: { index: false, follow: false },
};

type Params = Promise<{ locale: string; id: string; examId: string }>;

/**
 * Fetches the exam, its course, and the curriculum trail on the server so opening an exam draws
 * the header, breadcrumb, and stored copy on the first frame instead of waiting on client fetches.
 */
export default async function Page({ params }: { params: Params }) {
    // Switched off in the admin: the page does not exist, like the API behind it.
    if (!(await getFeatures()).exam_reconstructions) {
        notFound();
    }

    const { id, examId } = await params;
    const courseId = numericId(id);
    const validExamId = numericId(examId);

    const [page, treeOpen] = await Promise.all([
        seedApi([
            courseId && apiEndpoints.course(courseId),
            courseId && apiEndpoints.coursePaths(courseId),
            validExamId && apiEndpoints.exam(validExamId),
        ]),
        curriculumTreeOpen(),
    ]);
    // The folder tree beside the page, opened along the course's branch, when it is showing.
    const tree = await seedApi(treeOpen && courseId ? treeEndpointsForCoursePaths(page, courseId) : []);
    const seed = mergeSeeds(page, tree);

    return <ApiSeed seed={seed}><ExamPage /></ApiSeed>;
}
