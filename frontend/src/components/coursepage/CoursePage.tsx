'use client';

import Loading from '@/components/loading/LoadingPage';
import CoursePlacement from "@/components/curriculum/CoursePlacement";
import { useCurriculumLocation, usePublishCurriculumLocation } from "@/components/curriculum/CurriculumLocationContext";
import CommentCategories from "@/components/coursepage/comment/CommentCategories";
import DocumentSections from "@/components/coursepage/DocumentSections";
import ExamSection from "@/components/coursepage/exam/ExamSection";
import { useFeature } from "@/components/FeaturesContext";
import ProfessorDiv from "@/components/coursepage/ProfessorDiv";
import RelatedCourses from "@/components/coursepage/RelatedCourses";
import ErrorPage from "@/components/error/ErrorPage";
import CreateDocumentButton from "@/components/ui/CreateDocumentButton";
import CourseTile from "@/components/ui/CourseTile";
import DownloadButton from "@/components/ui/DownloadButton";
import CurriculumPageHeader from "@/components/ui/DynamicBreadcrumb";
import FavoriteButton from "@/components/ui/FavoriteButton";
import CourseNotificationButton from "@/components/ui/CourseNotificationButton";
import { useApi } from "@/hooks/useApi";
import { usePreloadedApi } from '@/components/ApiSeed';
import { Course, CourseComment } from "@/types/entities";
import { convertToCourse } from "@/utils/convertToEntity";
import { ArrowUpRight } from "lucide-react";
import Link from '@/components/ui/Link';
import { useParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { courseTitle } from '@/utils/courseName';
import { apiEndpoints } from '@/utils/apiEndpoints';

/** A fact with its separator in front, which is clipped off at the start of a line. */
function Fact({ children }: { children: ReactNode }) {
    return (
        <span className="relative flex min-w-0 items-center pl-4">
            <span className="absolute left-0 w-4 text-center" aria-hidden="true">·</span>
            {children}
        </span>
    );
}

export default function CoursePage() {
    const readPreloadedApi = usePreloadedApi();
    const { id: courseId } = useParams();
    const endpoint = apiEndpoints.course(String(courseId));
    const [course, setCourse] = useState<Course | null>(() => {
        const preloaded = readPreloadedApi(endpoint);
        return preloaded ? convertToCourse(preloaded) : null;
    });
    const { t } = useTranslation();
    const examsEnabled = useFeature('exam_reconstructions');
    const { request, loading, error } = useApi();

    useEffect(() => {
        if (course?.id === Number(courseId)) return;

        let cancelled = false;

        async function getCourse() {
            const courseData = await request('GET', endpoint);

            if (cancelled || !courseData) {
                return null;
            }

            const fullCourse = convertToCourse(courseData);
            setCourse(fullCourse);
        }

        getCourse();

        return () => { cancelled = true; };
    }, [course?.id, courseId, endpoint, request]);

    // Feeds the folder tree and the breadcrumb in the layout, which cannot read this route.
    usePublishCurriculumLocation({ course: course ?? undefined });
    const { activePath } = useCurriculumLocation();

    const courseName = courseTitle(course);

    useEffect(() => {
        if (courseName) {
            document.title = `${courseName} | Burgieclan`;
        }
    }, [courseName]);

    const handleCommentsUpdate = (newComments: CourseComment[]) => {
        if (course) {
            setCourse({
                ...course,
                courseComments: newComments
            });
        }
    };

    if (error) {
        return <ErrorPage status={error.status} detail={error.message} />;
    }

    if (!courseId || !course || (loading && !course)) {
        return (
            <>
                <CurriculumPageHeader />
                <Loading variant="course" />
            </>
        );
    }

    const semesters = course.semesters ?? [];
    // In words: "Semester 1" next to the "Semester 5" of the programme in the trail above confuses.
    const semesterLabel = semesters.includes("Semester 1") && semesters.includes("Semester 2")
        ? t('course-page.year-course')
        : semesters.includes("Semester 1")
            ? t('course-page.first-half')
            : semesters.includes("Semester 2") ? t('course-page.second-half') : semesters.join(", ");
    const professors = course.professors ?? [];

    return (
        <>
            <CurriculumPageHeader
                actions={
                    <CreateDocumentButton initialData={{ course }} size={16} />
                }
            />

            <div className="vtk-shell">
                {/* Every fact about the course sits under its name, so the documents get the
                    full width of the page instead of sharing it with a properties column. */}
                <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
                    <div className="flex min-w-0 flex-1 basis-[26rem] items-start gap-3.5">
                        <CourseTile course={course} size="lg" className="hidden sm:grid" />
                        <div className="min-w-0">
                            {/* What you do with the course as a whole, right at its name: in the bar
                                above, readers overlooked it. */}
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                                <h1 className="vtk-page-title">{courseName}</h1>
                                <div className="-ml-1.5 flex items-center gap-0.5 sm:ml-0">
                                    <FavoriteButton itemId={course.id} itemType="course" size={20} className="vtk-icon-button" />
                                    <CourseNotificationButton courseId={course.id} size={20} className="vtk-icon-button" />
                                    <DownloadButton courses={[course]} showText className="vtk-button-sm ml-1.5" />
                                </div>
                            </div>
                            <div className="mt-1.5 overflow-x-clip [overflow-clip-margin:3px]">
                                <div className="-ml-4 flex flex-wrap items-center gap-y-1 text-body text-fg-muted">
                                    <Fact>{course.credits} {t('credits')}</Fact>
                                    {semesterLabel && <Fact>{semesterLabel}</Fact>}
                                    {activePath && <Fact><CoursePlacement /></Fact>}
                                    <Fact><span className="tabular">{course.code}</span></Fact>
                                    <Fact>
                                        <Link
                                            href={`https://onderwijsaanbod.kuleuven.be/syllabi/n/${course.code}N.htm`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 font-medium text-link hover:underline"
                                        >
                                            {t('course-page.ects-sheet')}
                                            <ArrowUpRight className="size-3.5" aria-hidden="true" />
                                        </Link>
                                    </Fact>
                                </div>
                            </div>
                        </div>
                    </div>

                    {professors.length > 0 && (
                        <div className="flex shrink-0 flex-col gap-1.5">
                            <span className="text-caption font-medium text-fg-muted">{t('course-page.teachers')}</span>
                            <div className="flex flex-wrap gap-1.5">
                                {professors.map((p, index) => (
                                    <ProfessorDiv key={p} unumber={p} index={index} size={36} />
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                <RelatedCourses course={course} />

                <div className="mt-8 grid gap-10">
                    <DocumentSections course={course} documentCounts={course.documentCounts} />
                    {examsEnabled && <ExamSection course={course} />}
                    <CommentCategories
                        comments={course.courseComments ?? []}
                        courseId={course.id}
                        course={course}
                        onCommentsUpdate={handleCommentsUpdate}
                    />
                </div>
            </div>
        </>
    )
}
