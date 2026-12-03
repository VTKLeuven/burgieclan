/**
 * The file types Burgieclan renders in the browser instead of handing over as a download.
 *
 * Mirrors `backend/src/Constants/PreviewableFile.php`, which decides what `?inline=1` actually
 * serves; the two lists have to be changed together. Extensions rather than the stored
 * mimetype on purpose: VichUploader falls back to application/octet-stream when the entity has
 * no mimeType field, so the filename is the more reliable signal - and it is the only one a
 * collection response carries.
 *
 * Deliberately absent, as on the backend: HTML and SVG. Both can carry script and are served
 * from the app's own origin, so drawing them inline would be stored XSS.
 */
export type PreviewKind = 'pdf' | 'image' | 'text';

const KIND_BY_EXTENSION: Record<string, PreviewKind> = {
    pdf: 'pdf',
    png: 'image',
    jpg: 'image',
    jpeg: 'image',
    gif: 'image',
    webp: 'image',
    txt: 'text',
    md: 'text',
    markdown: 'text',
    csv: 'text',
    m: 'text',
    py: 'text',
    r: 'text',
    c: 'text',
    cpp: 'text',
    h: 'text',
    java: 'text',
};

/**
 * Office formats previewed through a PDF copy the backend makes of them, not drawn themselves.
 * Mirrors CONVERTED_EXTENSIONS in `backend/src/Constants/PreviewableFile.php`; spreadsheets are
 * left out on purpose there. Whether the copy exists yet is the document's `previewStatus`.
 */
const CONVERTED_EXTENSIONS = new Set(['doc', 'docx', 'ppt', 'pptx', 'odt', 'odp', 'rtf']);

/** Whether this file is previewed through a generated PDF copy (see `previewStatus`). */
export function convertsToPdf(source?: string): boolean {
    const extension = fileExtensionFor(source);

    return extension !== null && CONVERTED_EXTENSIONS.has(extension);
}

/** The URL that opens the generated PDF copy of an office document in the browser. */
export function pdfCopyInlineUrl(contentUrl: string): string {
    return `${contentUrl}/pdf?inline=1`;
}

const MIME_KIND: [prefix: string, kind: PreviewKind][] = [
    ['application/pdf', 'pdf'],
    ['image/', 'image'],
];

/** Extract a normalized extension from either a filename or a document content URL. */
export function fileExtensionFor(source?: string): string | null {
    if (!source) return null;

    const path = source.split(/[?#]/)[0];
    const filename = path.slice(path.lastIndexOf('/') + 1);
    const lastDot = filename.lastIndexOf('.');

    if (lastDot <= 0 || lastDot === filename.length - 1) return null;

    return filename.slice(lastDot + 1).toLowerCase();
}

/**
 * How a file should be drawn, or null when it cannot be drawn at all.
 *
 * Takes anything that ends in the stored filename - the filename itself or the content URL,
 * which is that filename behind a download route - plus the mimetype when the response
 * carried one.
 */
export function previewKindFor(source?: string, mimetype?: string): PreviewKind | null {
    if (mimetype) {
        const match = MIME_KIND.find(([prefix]) => mimetype.startsWith(prefix));
        // SVG is an image by MIME type but never previewable; fall through to the extension.
        if (match && mimetype !== 'image/svg+xml') {
            return match[1];
        }
    }

    if (!source) return null;

    const extension = fileExtensionFor(source);

    return extension ? KIND_BY_EXTENSION[extension] ?? null : null;
}

/** The URL that opens a document in the browser's own viewer rather than downloading it. */
export function inlineUrl(contentUrl: string): string {
    return `${contentUrl}?inline=1`;
}
