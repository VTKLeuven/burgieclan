import type { CourseComment } from '@/types/entities';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** "Zie Word document onderaan": the file is among the documents, higher up on the same page. */
const POINTS_TO_FILE = /\b(?:zie|see)\b[^.\n]{0,40}\b(?:word|pdf|document|bestand|bijlage|attachment|file)\b/i;

/** Who wrote a comment and when, in words, below it. */
export default function CommentMetadata({ comment }: { comment: CourseComment }) {
    const { t, i18n } = useTranslation();
    const format = (date: Date) => date.toLocaleDateString(i18n.language === 'nl' ? 'nl-BE' : 'en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
    });
    const edited = comment.updatedAt && comment.createdAt && comment.updatedAt.getTime() !== comment.createdAt.getTime();

    return (
        <p className="m-0 mt-1.5 flex flex-wrap items-center gap-x-1.5 text-caption text-fg-muted tabular">
            <span>{(!comment.anonymous && comment.creator?.fullName) || t('course-page.comments.anonymous')}</span>
            {comment.createdAt && <span>· {format(comment.createdAt)}</span>}
            {edited && <span>· {t('course-page.comments.edited', { date: format(comment.updatedAt!) })}</span>}
            {POINTS_TO_FILE.test(comment.content ?? '') && (
                <a href="#documents-heading" className="ml-1 inline-flex items-center gap-1 font-medium text-link hover:underline">
                    {t('course-page.comments.to-documents')}
                    <ArrowRight className="size-3" aria-hidden="true" />
                </a>
            )}
        </p>
    );
}
