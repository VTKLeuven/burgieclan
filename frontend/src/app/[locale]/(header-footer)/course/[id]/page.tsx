import { getFeatures } from '@/actions/features';
import { ApiSeed } from '@/components/ApiSeed';
import CoursePage from '@/components/coursepage/CoursePage';
import { curriculumTreeOpen, mergeSeeds, seedApi, titleMetadata, treeEndpointsForCoursePaths } from '@/lib/seedApi.server';
import { apiEndpoints, numericId } from '@/utils/apiEndpoints';
import { convertToCourse } from '@/utils/convertToEntity';
import { courseTitle } from '@/utils/courseName';
import type { Metadata } from 'next';

type Params = Promise<{ locale: string; id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const id = numericId((await params).id);

    return titleMetadata(id && apiEndpoints.course(id), (raw) => courseTitle(convertToCourse(raw)));
}

/**
 * Everything the course page draws above the fold is fetched here, side by side, so a click on a
 * course shows the whole page at once rather than its title first and each section after.
 */
export default async function Page({ params }: { params: Params }) {
    const { locale, id } = await params;
    const courseId = numericId(id);

    const [features, treeOpen] = await Promise.all([
        getFeatures(),
        curriculumTreeOpen(),
    ]);

    const page = await seedApi(courseId ? [
        apiEndpoints.course(courseId),
        apiEndpoints.coursePaths(courseId),
        apiEndpoints.documentCategories(locale),
        apiEndpoints.commentCategories(locale),
        apiEndpoints.courseRatings(courseId),
        features.exam_reconstructions && apiEndpoints.courseExams(courseId),
    ] : []);
    // The folder tree beside the page, opened along the course's branch, when it is showing.
    const tree = await seedApi(treeOpen && courseId ? treeEndpointsForCoursePaths(page, courseId) : []);
    const seed = mergeSeeds(page, tree);

    return <ApiSeed seed={seed}><CoursePage /></ApiSeed>;
};
