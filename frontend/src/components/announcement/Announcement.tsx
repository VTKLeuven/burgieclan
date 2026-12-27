import type { Announcement } from '@/types/entities';
import { AlertTriangle, Bell } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { dateLocale } from '@/utils/dateLocale';

const BLANK = String.raw`(?:\s|&nbsp;|<br\s*/?>)`;
const EMPTY_BLOCKS = new RegExp(`(?:${BLANK}*<(p|div)>${BLANK}*</\\1>)+\\s*$`, 'i');
const BLANK_END = new RegExp(`${BLANK}+(</(?:p|div)>)?\\s*$`, 'i');

/** Without the empty lines the admin's editor tends to leave at the end, which made the box lopsided. */
const withoutBlankEnd = (html: string) => html.replace(EMPTY_BLOCKS, '').replace(BLANK_END, '$1');

export default function Announcement(props: Announcement) {
    const { i18n } = useTranslation();
    const { priority, title, content, createdAt } = props;

    return (
        <div className="flex items-center gap-4">
            {/* Priority swaps the glyph and the colour; never colour alone. */}
            <span className={`shrink-0 [&_svg]:size-8 sm:[&_svg]:size-9 ${priority ? 'text-warning-text' : 'text-primary-text'}`}>
                {priority
                    ? <AlertTriangle strokeWidth={1.75} aria-hidden="true" />
                    : <Bell strokeWidth={1.75} aria-hidden="true" />}
            </span>
            <div className="min-w-0 flex-1">
                <h2 className="m-0 text-body font-semibold text-fg">{title}</h2>
                {/* vtk-prose: without it a link looks just like the text around it. */}
                <div
                    className="vtk-prose mt-0.5 break-words text-body text-fg-secondary [&_p]:m-0 [&_p]:text-body"
                    dangerouslySetInnerHTML={{ __html: withoutBlankEnd(content || '') }}
                />
            </div>
            <span className="hidden shrink-0 self-start text-small text-tile-soft-muted tabular sm:block">
                {createdAt?.toLocaleDateString(dateLocale(i18n.language))}
            </span>
        </div>
    );
}