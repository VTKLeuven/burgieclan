import type { CommentCategory, Course, CourseComment, CourseRatingSummary } from '@/types/entities';
import { courseTitle } from '@/utils/courseName';
import type { TFunction } from 'i18next';

/** The evaluations of one code of the course. */
export interface EvaluatedCourse {
    course: Course;
    ratings: CourseRatingSummary | null;
}

/** Newest academic year first, comments without one last. */
function byYear(comments: CourseComment[]): [string, CourseComment[]][] {
    const years = new Map<string, CourseComment[]>();
    for (const comment of comments) {
        const year = comment.academicYear ?? '';
        years.set(year, [...(years.get(year) ?? []), comment]);
    }
    return [...years.entries()].sort(([a], [b]) => b.localeCompare(a));
}

/**
 * Everything students wrote about a course as one text file, to read offline or hand to an AI
 * assistant. Markdown, which such tools read best and which is plain enough for a text editor.
 *
 * Names are left out, also of comments that were not anonymous: whoever signed a comment on this
 * site did not agree to see their name end up in files and chatbots.
 */
export function evaluationsAsText(
    evaluated: EvaluatedCourse[],
    categories: CommentCategory[],
    t: TFunction,
    locale: string,
): string {
    const main = evaluated[0].course;
    const blocks = [
        `# ${t('course-page.comments.title')}: ${courseTitle(main)} (${main.code})`,
        t('course-page.comments.export.intro', {
            date: new Date().toLocaleDateString(locale === 'en' ? 'en-GB' : 'nl-BE'),
        }),
    ];

    for (const { course, ratings } of evaluated) {
        const comments = course.courseComments ?? [];
        const sections: string[] = [];

        for (const category of categories) {
            const own = comments.filter((comment) => comment.commentCategory?.id === category.id);
            const score = ratings?.sections.find((section) => section.categoryId === category.id)?.allTime;
            const hasScore = score !== undefined && score.average !== null;
            if (own.length === 0 && !hasScore) continue;

            sections.push(`### ${category.name ?? ''}`);
            if (category.description) sections.push(`_${category.description}_`);
            if (hasScore) {
                sections.push(t('course-page.comments.export.rating', {
                    average: score.average!.toLocaleString(locale, { maximumFractionDigits: 1 }),
                    count: score.count,
                }));
            }
            for (const [year, written] of byYear(own)) {
                sections.push(`#### ${year || t('course-page.comments.year-unknown')}`);
                sections.push(written.map((comment) => {
                    const parts = comment.parts?.length ? `[${comment.parts.join(', ')}] ` : '';
                    // Further lines are indented, so they stay part of their own bullet.
                    return `- ${parts}${(comment.content ?? '').trim().replace(/\r?\n/g, '\n  ')}`;
                }).join('\n'));
            }
        }

        if (sections.length === 0) continue;
        blocks.push(`## ${course.code} ${courseTitle(course)}`, ...sections);
    }

    return `${blocks.join('\n\n')}\n`;
}

/** "vakevaluatie-H0H51A.txt" */
export const evaluationFileName = (course: Course, t: TFunction): string =>
    `${t('course-page.comments.export.file-name')}-${(course.code ?? String(course.id)).replace(/[^\w-]+/g, '')}.txt`;
