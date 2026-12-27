import type { DocumentCategory } from '@/types/entities';
import {
    Archive,
    BookOpenText,
    FileCode,
    FileImage,
    FileSpreadsheet,
    FileText,
    FlaskConical,
    Folder,
    GraduationCap,
    NotebookPen,
    PencilRuler,
    Presentation,
    Shapes,
    type LucideIcon,
} from 'lucide-react';
import type { CSSProperties } from 'react';

/**
 * What a folder of a course holds, told from its name (the folders are made in the admin, in both
 * languages). Every kind has an icon and a colour of its own, the same on every page.
 */
export type DocumentKind = 'summary' | 'exam' | 'exercise' | 'lecture' | 'lab' | 'misc' | 'other';

const PATTERNS: [DocumentKind, RegExp][] = [
    ['summary', /samenvat|summar|notes|notities/i],
    ['exam', /exam|toets|test/i],
    ['exercise', /oefen|exercis|werkzitting|problem/i],
    ['lab', /lab|project|verslag|report|practic/i],
    ['lecture', /les|lecture|cursus|slides|course|theor|hoorcollege|handboek/i],
    ['misc', /varia|andere|other|misc|divers/i],
];

const LOOK: Record<DocumentKind, { icon: LucideIcon; color: number }> = {
    summary: { icon: NotebookPen, color: 3 },
    exam: { icon: GraduationCap, color: 7 },
    exercise: { icon: PencilRuler, color: 1 },
    lecture: { icon: BookOpenText, color: 4 },
    lab: { icon: FlaskConical, color: 6 },
    misc: { icon: Shapes, color: 2 },
    other: { icon: Folder, color: 8 },
};

/** The colour as the --course that .tint-tile reads. */
const tint = (color: number) => ({ '--course': `var(--color-course-${color})` }) as CSSProperties;

export function documentKind(category?: Pick<DocumentCategory, 'name'>): DocumentKind {
    const name = category?.name ?? '';
    return PATTERNS.find(([, pattern]) => pattern.test(name))?.[0] ?? 'other';
}

export function kindLook(category?: Pick<DocumentCategory, 'name'>): { icon: LucideIcon; style: CSSProperties } {
    const { icon, color } = LOOK[documentKind(category)];
    return { icon, style: tint(color) };
}

const FILES: { extensions: string[]; label: string; icon: LucideIcon; color: number }[] = [
    { extensions: ['pdf'], label: 'PDF', icon: FileText, color: 7 },
    { extensions: ['doc', 'docx', 'odt', 'rtf'], label: 'Word', icon: FileText, color: 1 },
    { extensions: ['ppt', 'pptx', 'odp'], label: 'PowerPoint', icon: Presentation, color: 2 },
    { extensions: ['xls', 'xlsx', 'csv', 'ods'], label: 'Excel', icon: FileSpreadsheet, color: 3 },
    { extensions: ['zip', 'rar', '7z', 'gz', 'tar'], label: 'ZIP', icon: Archive, color: 9 },
    { extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic'], label: '', icon: FileImage, color: 11 },
    { extensions: ['m', 'py', 'r', 'c', 'cpp', 'h', 'java', 'ipynb', 'tex', 'mlx'], label: '', icon: FileCode, color: 6 },
];

/** What a file is, from its extension: "PDF", "Word", "ZIP", with an icon and colour. */
export function fileLook(filename?: string): { icon: LucideIcon; style: CSSProperties; label: string } {
    const extension = /\.([a-z0-9]{1,5})$/i.exec(filename ?? '')?.[1].toLowerCase() ?? '';
    const file = FILES.find(({ extensions }) => extensions.includes(extension));
    return {
        icon: file?.icon ?? FileText,
        style: tint(file?.color ?? 8),
        label: file?.label || extension.toUpperCase(),
    };
}

/** The folder a file most likely belongs in, going by its name; for the upload form. */
export function suggestCategory(filename: string, categories: readonly DocumentCategory[]): DocumentCategory | undefined {
    const name = filename.replace(/[_-]+/g, ' ');
    const kind = PATTERNS.find(([kind, pattern]) => kind !== 'misc' && pattern.test(name))?.[0]
        ?? (/\boz\b|\bwz\b/i.test(name) ? 'exercise' : undefined)
        ?? (/\b(hoofdstuk|hfst|chapter|college|week)\b|\bh\d{1,2}\b/i.test(name) ? 'lecture' : undefined);
    return kind ? categories.find((category) => documentKind(category) === kind) : undefined;
}
