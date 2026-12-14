import { getFeatures } from '@/actions/features';
import initTranslations from '@/app/i18n';
import { ApiSeed } from '@/components/ApiSeed';
import ExamPage from '@/components/exam/ExamPage';
import { curriculumTreeOpen, mergeSeeds, seedApi, treeEndpointsForCoursePaths } from '@/lib/seedApi.server';
import { apiEndpoints, numericId } from '@/utils/apiEndpoints';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

type Params = Promise<{ locale: string; id: string; examId: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { locale } = await params;
    const { t } = await initTranslations(locale);
    return {
        title: `${t('exam.meta.title')} | Burgieclan`,
        description: t('exam.meta.description'),
        robots: { index: false, follow: false },
    };
}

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
    if (!courseId || !validExamId) {
        notFound();
    }

    const [page, treeOpen] = await Promise.all([
        seedApi([
            apiEndpoints.course(courseId),
            apiEndpoints.coursePaths(courseId),
            apiEndpoints.courseExams(courseId),
            apiEndpoints.exam(validExamId),
        ]),
        curriculumTreeOpen(),
    ]);
    // The folder tree beside the page, opened along the course's branch, when it is showing.
    const tree = await seedApi(treeOpen ? treeEndpointsForCoursePaths(page, courseId) : []);
    const seed = mergeSeeds(page, tree);

    return <ApiSeed seed={seed}><ExamPage /></ApiSeed>;
}
