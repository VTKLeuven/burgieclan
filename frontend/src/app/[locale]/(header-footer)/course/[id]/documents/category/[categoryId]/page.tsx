import { ApiSeed } from '@/components/ApiSeed';
import CourseDocumentsContent from '@/components/coursepage/CourseDocumentsContent';
import { curriculumTreeOpen, mergeSeeds, seedApi, titleMetadata, treeEndpointsForCoursePaths } from '@/lib/seedApi.server';
import { apiEndpoints, numericId } from '@/utils/apiEndpoints';
import { convertToDocumentCategory } from '@/utils/convertToEntity';
import { categoryPageCourseEndpoint } from '@/utils/courseEndpoints';
import type { Metadata } from 'next';

type Params = Promise<{ locale: string; id: number, categoryId: number }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { locale, categoryId } = await params;
    const category = numericId(String(categoryId));

    return titleMetadata(
        category && `/api/document_categories/${category}?lang=${locale}`,
        (raw) => convertToDocumentCategory(raw).name,
    );
}

export default async function CourseDocumentsPage({ params }: { params: Params }) {
    const { locale, id: courseId, categoryId } = await params;
    const course = numericId(String(courseId));
    const category = numericId(String(categoryId));
    const [page, treeOpen] = await Promise.all([
        seedApi([
            course && categoryPageCourseEndpoint(course),
            course && apiEndpoints.coursePaths(course),
            category && `/api/document_categories/${category}?lang=${locale}`,
        ]),
        curriculumTreeOpen(),
    ]);
    const tree = await seedApi(treeOpen && course ? treeEndpointsForCoursePaths(page, course) : []);
    const seed = mergeSeeds(page, tree);

    return (
        <ApiSeed seed={seed}>
            <CourseDocumentsContent courseId={courseId} categoryId={categoryId} />
        </ApiSeed>
    );
}