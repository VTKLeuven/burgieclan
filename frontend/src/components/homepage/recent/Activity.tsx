import ApiPrefetchLink from '@/components/ui/ApiPrefetchLink';
import KindTile from '@/components/ui/KindTile';
import type { Document } from '@/types/entities';
import { courseTitle } from '@/utils/courseName';
import { fileLook, kindLook } from '@/utils/documentKinds';
import { relativeTime } from '@/utils/relativeTime';
import { useTranslation } from 'react-i18next';

/** A document you opened lately: what kind it is, its name, and its course and when below it. */
export function Activity({ document, viewed }: { document: Document; viewed?: Date }) {
    const { i18n } = useTranslation();
    const file = fileLook(document.filename ?? document.contentUrl);

    return (
        <ApiPrefetchLink
            className="flex min-h-14 items-center gap-3 px-4 py-2 transition-colors hover:bg-surface-hover"
            href={`/document/${document.id}`}
            apiEndpoints={[
                `/api/documents/${document.id}?lang=${i18n.language}`,
                `/api/document_comments?document=/api/documents/${document.id}`,
            ]}
        >
            <KindTile look={document.category?.name ? kindLook(document.category) : file} title={document.category?.name ?? file.label} />
            <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-body font-medium break-words text-fg">{document.name}</span>
                <span className="block text-caption text-fg-muted" suppressHydrationWarning>
                    {[courseTitle(document.course), viewed && relativeTime(viewed, i18n.language)].filter(Boolean).join(' · ')}
                </span>
            </span>
        </ApiPrefetchLink>
    );
}
