import { getFeatures } from '@/actions/features';
import initTranslations from '@/app/i18n';
import { ApiSeed } from '@/components/ApiSeed';
import { CourseExamsWikiPage } from '@/components/coursepage/exam/ExamWikiView';
import { curriculumTreeOpen, mergeSeeds, seedApi, treeEndpointsForCoursePaths } from '@/lib/seedApi.server';
import { apiEndpoints, numericId } from '@/utils/apiEndpoints';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

type Params = Promise<{ locale: string; id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { locale } = await params;
    const { t } = await initTranslations(locale);
    return {
        title: `${t('exam.wiki.meta-title')} | Burgieclan`,
        description: t('exam.wiki.meta-description'),
        robots: { index: false, follow: false },
    };
}

/**
 * Full-page wiki reader for every exam reconstruction of a course: fetches the course,
 * curriculum trail, exam list, and full exam bundle on the server so opening "All exams" paints
 * the entire sheet on the first frame.
 */
export default async function Page({ params }: { params: Params }) {
    if (!(await getFeatures()).exam_reconstructions) {
        notFound();
    }

    const { id } = await params;
    const courseId = numericId(id);
    if (!courseId) {
        notFound();
    }

    const [page, treeOpen] = await Promise.all([
        seedApi([
            apiEndpoints.course(courseId),
            apiEndpoints.coursePaths(courseId),
            apiEndpoints.courseExams(courseId),
            apiEndpoints.courseExamsBundle(courseId),
        ]),
        curriculumTreeOpen(),
    ]);
    const tree = await seedApi(treeOpen ? treeEndpointsForCoursePaths(page, courseId) : []);
    const seed = mergeSeeds(page, tree);

    return <ApiSeed seed={seed}><CourseExamsWikiPage /></ApiSeed>;
}
