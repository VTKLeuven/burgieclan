'use client'

import DocumentList from "@/components/documentcategorypage/DocumentList";
import FavoriteDocuments from "@/components/documentcategorypage/FavoriteDocuments";
import CreateDocumentButton from "@/components/ui/CreateDocumentButton";
import DownloadButton from "@/components/ui/DownloadButton";
import KindTile from "@/components/ui/KindTile";
import CurriculumPageHeader from "@/components/ui/DynamicBreadcrumb";
import type { Course, DocumentCategory } from "@/types/entities";
import { kindLook } from '@/utils/documentKinds';
import { courseTitle } from '@/utils/courseName';
import Link from '@/components/ui/Link';

interface DocumentCategoryPageProps {
    category: DocumentCategory;
    course: Course;
}

/**
 * One folder of a course, as a Dopl list view: the breadcrumb and the one primary action in the
 * header, the folder's name with its course under it, your favourites from this folder pinned on
 * top, then every document as a row.
 */
export default function DocumentCategoryPage({ category, course }: DocumentCategoryPageProps) {
    const courseName = courseTitle(course);

    return (
        <>
            <CurriculumPageHeader
                actions={
                    <CreateDocumentButton initialData={{ course, category }} size={16} />
                }
            />

            <div className="vtk-shell">
                <div className="flex items-center gap-3.5">
                    <KindTile look={kindLook(category)} size="xl" className="hidden sm:grid" />
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <h1 className="vtk-page-title">{category.name}</h1>
                            <DownloadButton courses={[course]} category={category} showText className="vtk-button-sm" />
                        </div>
                        <p className="vtk-page-subtitle m-0">
                            <Link href={`/course/${course.id}`} className="hover:text-fg hover:underline">
                                {courseName}
                            </Link>
                        </p>
                    </div>
                </div>

                <div className="mt-6 grid gap-8">
                    <FavoriteDocuments category={category} course={course} />
                    <DocumentList category={category} course={course} />
                </div>
            </div>
        </>
    )
}
