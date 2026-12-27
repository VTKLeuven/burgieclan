'use client';

import { useToast } from '@/components/ui/Toast';
import { useApi } from '@/hooks/useApi';
import type { CommentCategory, Course } from '@/types/entities';
import { apiEndpoints } from '@/utils/apiEndpoints';
import { saveTextFile } from '@/utils/browserDownload';
import { convertToCourse, convertToCourseRatingSummary } from '@/utils/convertToEntity';
import { evaluationFileName, evaluationsAsText, type EvaluatedCourse } from '@/utils/evaluationExport';
import { Download, LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Saves the evaluations of a course as a text file, with those of its former and equivalent codes:
 * after a reform most of what students wrote is under the old one.
 */
export default function ExportEvaluationsButton({ course, relatedIds, categories }: {
    course: Course;
    /** The related courses that hold evaluations, in the order of their tabs. */
    relatedIds: number[];
    categories: CommentCategory[];
}) {
    const { t, i18n } = useTranslation();
    const { showToast } = useToast();
    const { request } = useApi();
    const [loading, setLoading] = useState(false);

    const evaluationsOf = async (id: number): Promise<EvaluatedCourse | null> => {
        const [data, ratings] = await Promise.all([
            // The page's own course is already here, with a comment that was just added.
            id === course.id ? null : request('GET', apiEndpoints.course(id)),
            request('GET', apiEndpoints.courseRatings(id)),
        ]);
        if (!ratings || (id !== course.id && !data)) return null;
        return {
            course: data ? convertToCourse(data) : course,
            ratings: convertToCourseRatingSummary(ratings),
        };
    };

    const handleExport = async () => {
        setLoading(true);
        const evaluated = await Promise.all([course.id, ...relatedIds].map(evaluationsOf));
        setLoading(false);

        // A file that misses a code, or its scores, would pass for complete.
        const complete = evaluated.filter((entry) => entry !== null);
        if (complete.length < evaluated.length) {
            showToast(t('course-page.comments.export.error'), 'error');
            return;
        }
        saveTextFile(evaluationFileName(course, t), evaluationsAsText(complete, categories, t, i18n.language));
    };

    return (
        <button
            type="button"
            onClick={() => void handleExport()}
            disabled={loading}
            title={t('course-page.comments.export.title')}
            className="vtk-button vtk-button-sm vtk-button-ghost"
        >
            {loading
                ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
                : <Download className="size-3.5" aria-hidden="true" />}
            {t('download.download')}
        </button>
    );
}
