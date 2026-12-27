'use client';

import type { Course } from '@/types/entities';
import ApiPrefetchLink from '@/components/ui/ApiPrefetchLink';
import { courseTitle } from '@/utils/courseName';
import { ArrowLeft, ArrowRight, Equal } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface RelatedCoursesProps {
    course: Course;
}

/**
 * Names the other courses the same subject has been taught under that hold nothing of their own.
 * The ones that do hold documents have a tab among the documents (CodeTabs), so listing them here
 * too showed every equivalent course twice.
 *
 * Both directions are rendered: oldCourses is the owning side of a directional
 * relation, so a predecessor page only knows its successor through newCourses.
 */
export default function RelatedCourses({ course }: RelatedCoursesProps) {
    const { t, i18n } = useTranslation();

    const groups = [
        { key: 'predecessors', icon: ArrowLeft, courses: course.oldCourses ?? [] },
        { key: 'successors', icon: ArrowRight, courses: course.newCourses ?? [] },
        { key: 'equivalents', icon: Equal, courses: course.identicalCourses ?? [] },
    ]
        .map((group) => ({ ...group, courses: group.courses.filter((related) => !related.documentCount) }))
        .filter((group) => group.courses.length > 0);

    if (groups.length === 0) {
        return null;
    }

    return (
        <div className="mt-4 flex flex-col gap-2">
            {groups.map(({ key, icon: Icon, courses }) => (
                <div key={key} className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span className="vtk-label flex items-center gap-1.5 text-vtk-muted">
                        <Icon size={14} aria-hidden="true" />
                        {t(`course-page.related.${key}`)}
                    </span>
                    {courses.map((related) => (
                        <ApiPrefetchLink
                            key={related.id}
                            href={`/course/${related.id}`}
                            apiEndpoints={[
                                `/api/courses/${related.id}`,
                                `/api/document_categories?lang=${i18n.language}`,
                            ]}
                            className="vtk-badge transition-colors hover:border-border-strong hover:bg-surface-hover hover:text-fg"
                        >
                            {courseTitle(related) || related.code}
                        </ApiPrefetchLink>
                    ))}
                </div>
            ))}
        </div>
    );
}
