'use client';

import { apiGet, isErrorResponse } from '@/hooks/useApi';
import type { ExamBundleImage, ExamSitting } from '@/types/entities';
import { examCalendarYear } from '@/utils/examPeriods';
import { withMathNodes } from '@/utils/plainMath';
import type { JSONContent } from '@tiptap/react';
import { jsPDF } from 'jspdf';
import { svg2pdf } from 'svg2pdf.js';
import { mathjax } from '@mathjax/src/mjs/mathjax.js';
import { TeX } from '@mathjax/src/mjs/input/tex.js';
import { SVG } from '@mathjax/src/mjs/output/svg.js';
import { liteAdaptor } from '@mathjax/src/mjs/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from '@mathjax/src/mjs/handlers/html.js';
import '@mathjax/src/mjs/input/tex/base/BaseConfiguration.js';
import '@mathjax/src/mjs/input/tex/ams/AmsConfiguration.js';
import '@mathjax/src/mjs/input/tex/newcommand/NewcommandConfiguration.js';
import '@mathjax/src/mjs/input/tex/boldsymbol/BoldsymbolConfiguration.js';
import '@mathjax/src/mjs/input/tex/cancel/CancelConfiguration.js';
import '@mathjax/src/mjs/input/tex/cases/CasesConfiguration.js';
import '@mathjax/src/mjs/input/tex/color/ColorConfiguration.js';
import '@mathjax/src/mjs/input/tex/mathtools/MathtoolsConfiguration.js';
import '@mathjax/src/mjs/input/tex/mhchem/MhchemConfiguration.js';
import '@mathjax/src/mjs/input/tex/physics/PhysicsConfiguration.js';
import '@mathjax/src/mjs/input/tex/textmacros/TextMacrosConfiguration.js';
import '@mathjax/src/mjs/input/tex/upgreek/UpgreekConfiguration.js';
import '@mathjax/src/mjs/input/tex/braket/BraketConfiguration.js';
import '@mathjax/src/mjs/input/tex/noerrors/NoErrorsConfiguration.js';
import '@mathjax/src/mjs/input/tex/noundefined/NoUndefinedConfiguration.js';
import { MathJaxNewcmFont } from '@mathjax/mathjax-newcm-font/mjs/svg.js';
import '@mathjax/mathjax-newcm-font/mjs/svg/dynamic/double-struck.js';
import '@mathjax/mathjax-newcm-font/mjs/svg/dynamic/calligraphic.js';
import '@mathjax/mathjax-newcm-font/mjs/svg/dynamic/script.js';
import '@mathjax/mathjax-newcm-font/mjs/svg/dynamic/fraktur.js';
import '@mathjax/mathjax-newcm-font/mjs/svg/dynamic/math.js';
import '@mathjax/mathjax-newcm-font/mjs/svg/dynamic/arrows.js';
import '@mathjax/mathjax-newcm-font/mjs/svg/dynamic/symbols.js';
import '@mathjax/mathjax-newcm-font/mjs/svg/dynamic/greek.js';
import '@mathjax/mathjax-newcm-font/mjs/svg/dynamic/latin.js';
import '@mathjax/mathjax-newcm-font/mjs/svg/dynamic/accents.js';

export interface ExamPdfSource {
    content: JSONContent | null | undefined;
    sittings: ExamSitting[];
    activeSitting: ExamSitting | null;
}

export interface ExamPdfLabels {
    question: string;
    questionsCount: (count: number) => string;
    pageOf: (page: number, total: number) => string;
    empty: string;
    imageRemoved: string;
    imageUnavailable: string;
}

export interface ExamPdfOptions {
    examId: number;
    title: string;
    courseName: string;
    courseCode?: string;
    academicYear: string;
    source: ExamPdfSource;
    labels: ExamPdfLabels;
}

export interface ExamBundlePdfItem {
    examId: number;
    title: string;
    academicYear: string;
    source: ExamPdfSource;
}

export interface ExamBundlePdfOptions {
    courseName: string;
    courseCode?: string;
    items: ExamBundlePdfItem[];
    /** Optional pre-fetched batch images from /api/courses/{id}/exams/bundle to avoid N requests. */
    preloadedImages?: Record<string, ExamBundleImage>;
    labels: ExamPdfLabels & {
        examsCount: (count: number) => string;
        contentsHeading: string;
    };
    /** Optional callback for progress (e.g. 1..N). */
    onProgress?: (completed: number, total: number) => void;
}

export interface GeneratedExamPdf {
    blob: Blob;
    filename: string;
    pageCount: number;
}

// Classic LaTeX A4 geometry (\usepackage[a4paper, margin=25mm]{geometry}).
const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN_X = 25;
const MARGIN_TOP = 24;
const MARGIN_BOTTOM = 24;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const CONTENT_BOTTOM = PAGE_H - MARGIN_BOTTOM;

// Pure black ink and understated academic greys (LaTeX article/exam aesthetic).
const COLOR_BLACK: [number, number, number] = [0, 0, 0];
const COLOR_MUTED: [number, number, number] = [82, 82, 88];
const COLOR_RULE: [number, number, number] = [30, 30, 30];
const COLOR_RULE_LIGHT: [number, number, number] = [175, 175, 180];
const COLOR_CODE_BG: [number, number, number] = [250, 250, 250];

const PT_TO_MM = 25.4 / 72;
const BODY_PT = 10.8;
const BODY_LINE_MM = 5.2;
const MAX_IMAGE_HEIGHT_MM = 110;

// OFL-licensed Computer Modern Unicode TTF fonts served statically from public/fonts/cmu/.
const CMU_FONT_URLS = {
    normal: '/fonts/cmu/cmu-serif-500-roman.ttf',
    bold: '/fonts/cmu/cmu-serif-700-roman.ttf',
    italic: '/fonts/cmu/cmu-serif-500-italic.ttf',
    bolditalic: '/fonts/cmu/cmu-serif-700-italic.ttf',
    mono: '/fonts/cmu/cmu-typewriter-text-500-roman.ttf',
} as const;

type FontVariantKey = keyof typeof CMU_FONT_URLS;

const fontBase64Cache = new Map<FontVariantKey, string>();

function arrayBufferToBase64(buffer: ArrayBuffer): string {
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
}

async function fetchFontBase64(key: FontVariantKey): Promise<string | null> {
    const cached = fontBase64Cache.get(key);
    if (cached) return cached;
    try {
        const res = await fetch(CMU_FONT_URLS[key]);
        if (!res.ok) return null;
        const base64 = arrayBufferToBase64(await res.arrayBuffer());
        fontBase64Cache.set(key, base64);
        return base64;
    } catch {
        return null;
    }
}

interface NeededFonts {
    bolditalic: boolean;
    mono: boolean;
}

function scanNeededFonts(node: JSONContent | null | undefined, out: NeededFonts) {
    if (!node) return;
    if (node.type === 'codeBlock') {
        out.mono = true;
    }
    if (node.type === 'heading' && typeof node.attrs?.level === 'number' && node.attrs.level >= 3) {
        out.bolditalic = true;
    }
    if (Array.isArray(node.marks)) {
        const types = new Set(node.marks.map((m) => m.type));
        if (types.has('code')) out.mono = true;
        if (types.has('bold') && types.has('italic')) out.bolditalic = true;
    }
    if (Array.isArray(node.content)) {
        for (const child of node.content) {
            scanNeededFonts(child, out);
        }
    }
}

interface LoadedFonts {
    serifFamily: 'CMUSerif' | 'times';
    monoFamily: 'CMUTypewriter' | 'courier';
    hasBoldItalic: boolean;
    unicodeNative: boolean;
}

async function loadLatexFonts(
    doc: jsPDF,
    content: JSONContent | null | undefined | Array<JSONContent | null | undefined>,
): Promise<LoadedFonts> {
    const needed: NeededFonts = { bolditalic: false, mono: false };
    if (Array.isArray(content)) {
        for (const item of content) {
            scanNeededFonts(item, needed);
        }
    } else {
        scanNeededFonts(content, needed);
    }

    const [normal, bold, italic, bolditalic, mono] = await Promise.all([
        fetchFontBase64('normal'),
        fetchFontBase64('bold'),
        fetchFontBase64('italic'),
        needed.bolditalic ? fetchFontBase64('bolditalic') : Promise.resolve(null),
        needed.mono ? fetchFontBase64('mono') : Promise.resolve(null),
    ]);

    let serifFamily: 'CMUSerif' | 'times' = 'times';
    let hasBoldItalic = false;
    if (normal && bold && italic) {
        doc.addFileToVFS('cmu-serif-normal.ttf', normal);
        doc.addFont('cmu-serif-normal.ttf', 'CMUSerif', 'normal');
        doc.addFileToVFS('cmu-serif-bold.ttf', bold);
        doc.addFont('cmu-serif-bold.ttf', 'CMUSerif', 'bold');
        doc.addFileToVFS('cmu-serif-italic.ttf', italic);
        doc.addFont('cmu-serif-italic.ttf', 'CMUSerif', 'italic');
        if (bolditalic) {
            doc.addFileToVFS('cmu-serif-bolditalic.ttf', bolditalic);
            doc.addFont('cmu-serif-bolditalic.ttf', 'CMUSerif', 'bolditalic');
            hasBoldItalic = true;
        }
        serifFamily = 'CMUSerif';
    }

    let monoFamily: 'CMUTypewriter' | 'courier' = 'courier';
    if (mono) {
        doc.addFileToVFS('cmu-mono-normal.ttf', mono);
        doc.addFont('cmu-mono-normal.ttf', 'CMUTypewriter', 'normal');
        monoFamily = 'CMUTypewriter';
    }

    return {
        serifFamily,
        monoFamily,
        hasBoldItalic,
        unicodeNative: serifFamily === 'CMUSerif',
    };
}

// Math symbols not present in CMU Serif's BMP table (or WinAnsi) get rendered via MathJax vector
// New Computer Modern so they look identical to formulas typed inside `$...$`.
const UNICODE_MATH_TO_TEX: Record<string, string> = {
    '≤': '\\le', '≥': '\\ge', '≠': '\\ne', '≈': '\\approx', '≡': '\\equiv',
    '⇒': '\\Rightarrow', '⇐': '\\Leftarrow', '⇔': '\\Leftrightarrow',
    '∞': '\\infty', '∈': '\\in', '∉': '\\notin', '⊂': '\\subset', '⊆': '\\subseteq',
    '∪': '\\cup', '∩': '\\cap', '∀': '\\forall', '∃': '\\exists',
    '∑': '\\sum', '∏': '\\prod', '∫': '\\int', '√': '\\sqrt{}', '∂': '\\partial',
    '∇': '\\nabla', '∅': '\\emptyset', '⊥': '\\perp', '∥': '\\parallel',
    'ℝ': '\\mathbb{R}', 'ℕ': '\\mathbb{N}', 'ℤ': '\\mathbb{Z}', 'ℚ': '\\mathbb{Q}', 'ℂ': '\\mathbb{C}',
};

const UNICODE_MATH_PATTERN = new RegExp(
    `([${Object.keys(UNICODE_MATH_TO_TEX).map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('')}])`,
    'g',
);

const WINANSI_FALLBACKS: Record<string, string> = {
    '\u00A0': ' ',
    '\u200B': '',
    '\u2010': '-',
    '\u2011': '-',
    '\u2012': '-',
    '\u2013': '-',
    '\u2014': '--',
    '\u2018': "'",
    '\u2019': "'",
    '\u201C': '"',
    '\u201D': '"',
    '\u2026': '...',
    '\u2212': '-',
};

function sanitizeText(text: string, unicodeNative: boolean): string {
    if (unicodeNative) {
        return text.replaceAll('\u00A0', ' ').replaceAll('\u200B', '');
    }
    let out = '';
    for (const ch of text) {
        if (ch in WINANSI_FALLBACKS) {
            out += WINANSI_FALLBACKS[ch];
            continue;
        }
        const code = ch.charCodeAt(0);
        if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || code === 0x20ac || ch === '\n' || ch === '\t') {
            out += ch;
        } else {
            out += '?';
        }
    }
    return out;
}

export function examPdfFilename(courseName: string, title: string, sittingLabel?: string | null): string {
    const raw = `${courseName} - ${title}${sittingLabel ? ` (${sittingLabel})` : ''}`;
    const safe = raw
        .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '-')
        .replace(/\s+/g, ' ')
        .trim();
    return `${safe || 'exam-reconstruction'}.pdf`;
}

export function examBundlePdfFilename(courseName: string, count: number): string {
    const raw = count > 0 ? `${courseName} - ${count} exams` : `${courseName} - exams`;
    const safe = raw
        .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '-')
        .replace(/\s+/g, ' ')
        .trim();
    return `${safe || 'exam-reconstructions'}.pdf`;
}

// Lazily initialized MathJax SVG renderer (expensive font setup is reused across builds, while
// a fresh TeX input jax is created per PDF build so \newcommand macros never leak between runs).
let mathAdaptor: ReturnType<typeof liteAdaptor> | null = null;
let mathSvgJax: SVG<unknown, unknown, unknown> | null = null;
let mathDocument: ReturnType<typeof mathjax.document> | null = null;

const TEX_PACKAGES = [
    'base', 'ams', 'newcommand', 'boldsymbol', 'cancel', 'cases', 'color',
    'mathtools', 'mhchem', 'physics', 'textmacros', 'upgreek', 'braket',
    'noerrors', 'noundefined',
];

function initMathShared() {
    if (!mathAdaptor || !mathSvgJax) {
        mathAdaptor = liteAdaptor();
        RegisterHTMLHandler(mathAdaptor);
        const svgJax = new SVG({ fontCache: 'none', fontData: MathJaxNewcmFont });
        // Apply every pre-imported glyph table synchronously so formulas never trigger asyncLoad.
        const dynamicFiles = (
            MathJaxNewcmFont as unknown as {
                dynamicFiles: Record<string, { setup?: (font: typeof svgJax.font) => void }>;
            }
        ).dynamicFiles;
        for (const entry of Object.values(dynamicFiles)) {
            if (typeof entry.setup === 'function') {
                entry.setup(svgJax.font);
            }
        }
        mathSvgJax = svgJax;
    }
    return { adaptor: mathAdaptor, svgJax: mathSvgJax };
}

function resetMathConverter() {
    const { svgJax } = initMathShared();
    mathDocument = mathjax.document('', {
        InputJax: new TeX({ packages: TEX_PACKAGES }),
        OutputJax: svgJax,
    });
}

function getMathConverter() {
    const { adaptor } = initMathShared();
    if (!mathDocument) {
        resetMathConverter();
    }
    return { document: mathDocument!, adaptor };
}

interface RenderedMath {
    svg: SVGSVGElement;
    widthMm: number;
    heightMm: number;
    ascentMm: number;
    descentMm: number;
}

function renderLatexToSvg(latex: string, display: boolean, fontSizePt: number): RenderedMath | null {
    const trimmed = latex.trim();
    if (!trimmed) return null;

    try {
        const { document: mjDoc, adaptor } = getMathConverter();
        const container = mjDoc.convert(trimmed, { display });
        const rawHtml = adaptor.innerHTML(container);
        // Replace currentColor directly so svg2pdf paints crisp pure black ink.
        const colored = rawHtml.replaceAll('currentColor', '#000000');
        const parsed = new DOMParser().parseFromString(colored, 'image/svg+xml');
        const svg = parsed.documentElement;
        if (!(svg instanceof SVGSVGElement) || svg.querySelector('parsererror')) {
            return null;
        }

        const viewBoxAttr = svg.getAttribute('viewBox');
        if (!viewBoxAttr) return null;
        const parts = viewBoxAttr.trim().split(/[\s,]+/).map(Number);
        if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;

        const [, minY, vbW, vbH] = parts;
        if (vbW <= 0 || vbH <= 0) return null;

        // MathJax uses 1000 SVG units per em; matches CMU Serif at 1:1 optical scale.
        const emMm = fontSizePt * PT_TO_MM * 0.96;
        const scale = emMm / 1000;
        const widthMm = vbW * scale;
        const heightMm = vbH * scale;
        const ascentMm = Math.max(0, -minY) * scale;
        const descentMm = Math.max(0, vbH + minY) * scale;

        return { svg, widthMm, heightMm, ascentMm, descentMm };
    } catch {
        return null;
    }
}

type PreparedImage =
    | { status: 'ready'; dataUrl: string; format: 'PNG' | 'JPEG'; width: number; height: number }
    | { status: 'removed' }
    | { status: 'unavailable' };

type ApiImages = Record<string, { url?: unknown; removed?: unknown }>;

function collectImageUuids(node: JSONContent | null | undefined, out: Set<string>) {
    if (!node) return;
    if (node.type === 'examImage' && typeof node.attrs?.uuid === 'string') {
        out.add(node.attrs.uuid);
    }
    if (Array.isArray(node.content)) {
        for (const child of node.content) {
            collectImageUuids(child, out);
        }
    }
}

function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result === 'string') {
                resolve(reader.result);
            } else {
                reject(new Error('Unreadable image blob'));
            }
        };
        reader.onerror = () => reject(reader.error ?? new Error('Failed to read image'));
        reader.readAsDataURL(blob);
    });
}

async function decodeImageForPdf(url: string): Promise<PreparedImage> {
    try {
        const response = await fetch(url);
        if (!response.ok) return { status: 'unavailable' };
        const blob = await response.blob();
        const bitmap = await createImageBitmap(blob);
        const { width, height } = bitmap;

        if (blob.type === 'image/jpeg' || blob.type === 'image/jpg') {
            bitmap.close();
            const dataUrl = await blobToDataUrl(blob);
            return { status: 'ready', dataUrl, format: 'JPEG', width, height };
        }
        if (blob.type === 'image/png') {
            bitmap.close();
            const dataUrl = await blobToDataUrl(blob);
            return { status: 'ready', dataUrl, format: 'PNG', width, height };
        }

        // Convert WebP or any other format to JPEG on a white background so jsPDF embeds it compactly.
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            bitmap.close();
            return { status: 'unavailable' };
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        return { status: 'ready', dataUrl: canvas.toDataURL('image/jpeg', 0.88), format: 'JPEG', width, height };
    } catch {
        return { status: 'unavailable' };
    }
}

function resolvePdfImageUrl(url: string): string {
    if (/^https?:\/\//i.test(url)) {
        return url;
    }
    const base = process.env.NEXT_PUBLIC_BACKEND_URL;
    if (!base) {
        return url;
    }
    try {
        return new URL(url, base).toString();
    } catch {
        return url;
    }
}

async function mapWithConcurrency<T>(
    items: T[],
    concurrency: number,
    worker: (item: T) => Promise<void>,
): Promise<void> {
    if (items.length === 0) return;
    let nextIndex = 0;
    const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
        while (nextIndex < items.length) {
            const current = nextIndex;
            nextIndex += 1;
            await worker(items[current]);
        }
    });
    await Promise.all(workers);
}

async function fetchExamImages(examId: number, content: JSONContent | null | undefined): Promise<Map<string, PreparedImage>> {
    const uuids = new Set<string>();
    collectImageUuids(content, uuids);
    const map = new Map<string, PreparedImage>();
    if (uuids.size === 0) return map;

    let apiImages: ApiImages | null = null;
    try {
        const result = await apiGet(`/api/exams/${examId}/image-urls`);
        if (!isErrorResponse(result)) {
            apiImages = (result as { images?: ApiImages } | null)?.images ?? null;
        }
    } catch {
        apiImages = null;
    }

    await mapWithConcurrency(Array.from(uuids), 6, async (uuid) => {
        const entry = apiImages?.[uuid];
        if (entry?.removed === true) {
            map.set(uuid, { status: 'removed' });
            return;
        }
        if (typeof entry?.url === 'string') {
            map.set(uuid, await decodeImageForPdf(resolvePdfImageUrl(entry.url)));
            return;
        }
        map.set(uuid, { status: 'unavailable' });
    });

    return map;
}

async function prepareBundleImages(
    items: Array<{ examId: number; visibleDoc: JSONContent }>,
    preloadedImages?: Record<string, ExamBundleImage>,
): Promise<Map<string, PreparedImage>> {
    const map = new Map<string, PreparedImage>();
    const allUuids = new Set<string>();
    const missingByExam = new Map<number, Set<string>>();

    for (const item of items) {
        const itemUuids = new Set<string>();
        collectImageUuids(item.visibleDoc, itemUuids);
        for (const uuid of itemUuids) {
            allUuids.add(uuid);
            if (!preloadedImages || !(uuid in preloadedImages)) {
                let set = missingByExam.get(item.examId);
                if (!set) {
                    set = new Set<string>();
                    missingByExam.set(item.examId, set);
                }
                set.add(uuid);
            }
        }
    }

    if (allUuids.size === 0) {
        return map;
    }

    const toDecode: Array<{ uuid: string; url: string }> = [];
    const queued = new Set<string>();

    // First consume all preloaded batch image entries without any extra API requests.
    if (preloadedImages) {
        for (const uuid of allUuids) {
            if (!(uuid in preloadedImages)) continue;
            const entry = preloadedImages[uuid];
            if (entry.removed) {
                map.set(uuid, { status: 'removed' });
            } else if (typeof entry.url === 'string') {
                queued.add(uuid);
                toDecode.push({ uuid, url: resolvePdfImageUrl(entry.url) });
            } else {
                map.set(uuid, { status: 'unavailable' });
            }
        }
    }

    // Fetch per-exam /image-urls ONLY for UUIDs not already covered by preloadedImages.
    if (missingByExam.size > 0) {
        const fetchedByUuid = new Map<string, { url?: unknown; removed?: unknown }>();
        await mapWithConcurrency(Array.from(missingByExam.entries()), 4, async ([examId, uuids]) => {
            try {
                const result = await apiGet(`/api/exams/${examId}/image-urls`);
                if (isErrorResponse(result)) return;
                const apiImages = (result as { images?: ApiImages } | null)?.images ?? null;
                if (!apiImages) return;
                for (const uuid of uuids) {
                    const entry = apiImages[uuid];
                    if (entry && !fetchedByUuid.has(uuid)) {
                        fetchedByUuid.set(uuid, entry);
                    }
                }
            } catch {
                // Leave missing entries as unavailable below.
            }
        });

        for (const uuid of allUuids) {
            if (map.has(uuid) || queued.has(uuid)) continue;
            const entry = fetchedByUuid.get(uuid);
            if (entry?.removed === true) {
                map.set(uuid, { status: 'removed' });
            } else if (typeof entry?.url === 'string') {
                queued.add(uuid);
                toDecode.push({ uuid, url: resolvePdfImageUrl(entry.url) });
            } else {
                map.set(uuid, { status: 'unavailable' });
            }
        }
    }

    await mapWithConcurrency(toDecode, 6, async ({ uuid, url }) => {
        map.set(uuid, await decodeImageForPdf(url));
    });

    return map;
}

function toLowerRoman(num: number): string {
    const table: [number, string][] = [
        [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'],
        [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i'],
    ];
    let n = Math.max(1, num);
    let out = '';
    for (const [value, symbol] of table) {
        while (n >= value) {
            out += symbol;
            n -= value;
        }
    }
    return out;
}

function orderedMarker(depth: number, value: number): string {
    if (depth === 0) return `${value}.`;
    if (depth === 1) {
        const idx = Math.max(0, value - 1);
        const letter = String.fromCharCode(97 + (idx % 26));
        return `(${letter})`;
    }
    return `${toLowerRoman(value)}.`;
}

interface TextStyle {
    bold: boolean;
    italic: boolean;
    strike: boolean;
    code: boolean;
    fontSizePt: number;
    color: [number, number, number];
}

type InlineToken =
    | { kind: 'text'; text: string; style: TextStyle; widthMm: number; isSpace: boolean }
    | { kind: 'math'; rendered: RenderedMath; widthMm: number }
    | { kind: 'break' };

interface WriterConfig {
    courseName: string;
    courseCode?: string;
    headerRight: string;
    pdfTitle: string;
    pdfSubject: string;
    labels: ExamPdfLabels;
}

interface PreparedBundleItem {
    item: ExamBundlePdfItem;
    visibleNodes: JSONContent[];
    visibleDoc: JSONContent;
    questionCount: number;
}

function formatBundleYearRange(items: ExamBundlePdfItem[]): string | null {
    const academicYears = Array.from(
        new Set(items.map((item) => item.academicYear.trim()).filter(Boolean)),
    );
    if (academicYears.length === 0) return null;
    if (academicYears.length === 1) return academicYears[0];

    const calendarYears = academicYears
        .map((year) => examCalendarYear(year))
        .filter((year) => Number.isFinite(year) && year > 0);
    if (calendarYears.length === 0) return academicYears[0];

    const minYear = Math.min(...calendarYears);
    const maxYear = Math.max(...calendarYears);
    return minYear === maxYear ? academicYears[0] : `${minYear}–${maxYear}`;
}

class LatexExamPdfWriter {
    private y = MARGIN_TOP;
    private page = 1;

    constructor(
        private readonly doc: jsPDF,
        private readonly fonts: LoadedFonts,
        private readonly config: WriterConfig,
        private readonly images: Map<string, PreparedImage>,
    ) {
        this.doc.setProperties({
            title: config.pdfTitle,
            subject: config.pdfSubject,
            creator: 'Burgieclan',
        });
    }

    private text(value: string): string {
        return sanitizeText(value, this.fonts.unicodeNative);
    }

    private setSerif(variant: 'normal' | 'bold' | 'italic' | 'bolditalic', sizePt: number, color: [number, number, number] = COLOR_BLACK) {
        const resolved = variant === 'bolditalic' && !this.fonts.hasBoldItalic && this.fonts.serifFamily === 'CMUSerif'
            ? 'bold'
            : variant;
        this.doc.setFont(this.fonts.serifFamily, resolved);
        this.doc.setFontSize(sizePt);
        this.doc.setTextColor(...color);
    }

    private setMono(sizePt: number, color: [number, number, number] = COLOR_BLACK) {
        this.doc.setFont(this.fonts.monoFamily, 'normal');
        this.doc.setFontSize(sizePt);
        this.doc.setTextColor(...color);
    }

    private applyFont(style: TextStyle) {
        if (style.code) {
            this.setMono(Math.max(8.5, style.fontSizePt - 1), style.color);
        } else {
            const variant = style.bold && style.italic
                ? 'bolditalic'
                : style.bold
                    ? 'bold'
                    : style.italic
                        ? 'italic'
                        : 'normal';
            this.setSerif(variant, style.fontSizePt, style.color);
        }
    }

    private measureText(text: string, style: TextStyle): number {
        this.applyFont(style);
        return this.doc.getTextWidth(text);
    }

    private newPage() {
        this.doc.addPage();
        this.page += 1;
        this.y = MARGIN_TOP + 4;
    }

    private ensureSpace(neededMm: number) {
        if (this.y + neededMm > CONTENT_BOTTOM) {
            this.newPage();
        }
    }

    private drawDoubleRule() {
        // Classic LaTeX double horizontal rule (\hrule height 1pt \kern 2.5pt \hrule height 0.4pt).
        this.y += 4.5;
        this.doc.setDrawColor(...COLOR_RULE);
        this.doc.setLineWidth(0.35);
        this.doc.line(MARGIN_X, this.y, PAGE_W - MARGIN_X, this.y);
        this.y += 0.9;
        this.doc.setLineWidth(0.14);
        this.doc.line(MARGIN_X, this.y, PAGE_W - MARGIN_X, this.y);
        this.y += 8.5;
    }

    /**
     * Classic centered LaTeX `\maketitle` / `exam` header: course code kicker, bold Computer Modern
     * course title, exam period subtitle, italic metadata line, and crisp double `\hrule`.
     */
    private drawLatexTitleBlock(options: ExamPdfOptions, questionCount: number) {
        const { courseCode, courseName, title, academicYear, source, labels } = options;
        const centerX = PAGE_W / 2;

        if (courseCode) {
            this.setSerif('normal', 9.5, COLOR_MUTED);
            const spacedCode = this.text(courseCode.toUpperCase());
            this.doc.text(spacedCode, centerX, this.y, { align: 'center' });
            this.y += 7;
        }

        // Course title (centered, bold 16.5pt Computer Modern).
        this.setSerif('bold', 16.5, COLOR_BLACK);
        const wrappedCourse = this.doc.splitTextToSize(this.text(courseName), CONTENT_W) as string[];
        for (const line of wrappedCourse) {
            this.doc.text(line, centerX, this.y, { align: 'center' });
            this.y += 6.8;
        }

        // Exam period + optional active sitting filter (centered, 12pt Computer Modern).
        this.y += 0.5;
        this.setSerif('normal', 12, COLOR_BLACK);
        const examLine = source.activeSitting ? `${title} — ${source.activeSitting.label}` : title;
        const wrappedExam = this.doc.splitTextToSize(this.text(examLine), CONTENT_W) as string[];
        for (const line of wrappedExam) {
            this.doc.text(line, centerX, this.y, { align: 'center' });
            this.y += 5.2;
        }

        // Academic year & question count (centered, 10pt italic).
        this.y += 0.5;
        this.setSerif('italic', 10, COLOR_MUTED);
        const metaParts: string[] = [];
        if (academicYear && !title.includes(academicYear)) {
            metaParts.push(academicYear);
        }
        if (questionCount > 0) {
            metaParts.push(labels.questionsCount(questionCount));
        }
        if (metaParts.length > 0) {
            this.doc.text(this.text(metaParts.join('  ·  ')), centerX, this.y, { align: 'center' });
        }

        this.drawDoubleRule();
    }

    /**
     * Classic LaTeX cover header for a multi-exam bundle: course code kicker, bold course title,
     * italic subtitle with exam count, year range, and total question count, and double `\hrule`.
     */
    private drawBundleTitleBlock(options: ExamBundlePdfOptions, yearRange: string | null, totalQuestions: number) {
        const { courseCode, courseName, items, labels } = options;
        const centerX = PAGE_W / 2;

        if (courseCode) {
            this.setSerif('normal', 9.5, COLOR_MUTED);
            this.doc.text(this.text(courseCode.toUpperCase()), centerX, this.y, { align: 'center' });
            this.y += 7;
        }

        this.setSerif('bold', 16.5, COLOR_BLACK);
        const wrappedCourse = this.doc.splitTextToSize(this.text(courseName), CONTENT_W) as string[];
        for (const line of wrappedCourse) {
            this.doc.text(line, centerX, this.y, { align: 'center' });
            this.y += 6.8;
        }

        this.y += 0.8;
        this.setSerif('italic', 10.5, COLOR_MUTED);
        const subtitleParts: string[] = [labels.examsCount(items.length)];
        if (yearRange) {
            subtitleParts.push(yearRange);
        }
        if (totalQuestions > 0) {
            subtitleParts.push(labels.questionsCount(totalQuestions));
        }
        const wrappedSubtitle = this.doc.splitTextToSize(this.text(subtitleParts.join('  ·  ')), CONTENT_W) as string[];
        for (const line of wrappedSubtitle) {
            this.doc.text(line, centerX, this.y, { align: 'center' });
            this.y += 4.8;
        }

        this.drawDoubleRule();
    }

    /** Compact LaTeX-style Table of Contents for bundles of 3+ exams. */
    private drawBundleTableOfContents(
        preparedItems: PreparedBundleItem[],
        labels: ExamBundlePdfOptions['labels'],
    ) {
        this.ensureSpace(18);
        this.setSerif('bold', 11, COLOR_BLACK);
        this.doc.text(this.text(labels.contentsHeading), MARGIN_X, this.y);
        this.y += 5.5;

        for (let i = 0; i < preparedItems.length; i++) {
            const { item, questionCount } = preparedItems[i];
            this.ensureSpace(5.4);

            const countText = this.text(labels.questionsCount(questionCount));
            this.setSerif('italic', 9, COLOR_MUTED);
            const countW = this.doc.getTextWidth(countText);

            const sittingSuffix = item.source.activeSitting ? ` — ${item.source.activeSitting.label}` : '';
            const rawLabel = `${i + 1}.  ${item.title}${sittingSuffix}`;
            const maxLeftW = Math.max(40, CONTENT_W - countW - 8);
            this.setSerif('normal', 9.5, COLOR_BLACK);
            const leftText = this.truncateLine(rawLabel, maxLeftW);
            const leftW = this.doc.getTextWidth(leftText);

            this.doc.text(leftText, MARGIN_X, this.y);

            // Subtle dot leader between title and question count when space allows.
            const leaderStart = MARGIN_X + leftW + 2.5;
            const leaderEnd = PAGE_W - MARGIN_X - countW - 2.5;
            if (leaderEnd - leaderStart > 8) {
                this.setSerif('normal', 9, COLOR_RULE_LIGHT);
                const dotW = Math.max(1.8, this.doc.getTextWidth('. '));
                const dots = Math.floor((leaderEnd - leaderStart) / dotW);
                if (dots > 1) {
                    this.doc.text('. '.repeat(dots).trimEnd(), leaderStart, this.y);
                }
            }

            this.setSerif('italic', 9, COLOR_MUTED);
            this.doc.text(countText, PAGE_W - MARGIN_X, this.y, { align: 'right' });
            this.y += 4.8;
        }

        this.y += 2;
        this.doc.setDrawColor(...COLOR_RULE_LIGHT);
        this.doc.setLineWidth(0.16);
        this.doc.line(MARGIN_X, this.y, PAGE_W - MARGIN_X, this.y);
        this.y += 7;
    }

    /** Bold 13.5pt exam section banner + academic year + hairline rule, protected against orphaning. */
    private drawExamSectionBanner(item: ExamBundlePdfItem, isFirst: boolean) {
        if (!isFirst) {
            this.y += 7.5;
        }
        // Keep the exam section header together with the start of Question 1.
        this.ensureSpace(34);

        const bannerTitle = item.source.activeSitting
            ? `${item.title} — ${item.source.activeSitting.label}`
            : item.title;
        const yearText = item.academicYear && !bannerTitle.includes(item.academicYear)
            ? this.text(item.academicYear)
            : '';

        this.setSerif('italic', 10, COLOR_MUTED);
        const yearW = yearText ? this.doc.getTextWidth(yearText) : 0;
        const inlineYear = yearText !== '' && yearW <= CONTENT_W * 0.35;

        this.setSerif('bold', 13.5, COLOR_BLACK);
        const maxTitleW = inlineYear ? Math.max(60, CONTENT_W - yearW - 6) : CONTENT_W;
        const wrappedTitle = this.doc.splitTextToSize(this.text(bannerTitle), maxTitleW) as string[];

        const baselineStart = this.y + 4.2;
        for (let i = 0; i < wrappedTitle.length; i++) {
            const lineBaseline = baselineStart + i * 5.8;
            this.setSerif('bold', 13.5, COLOR_BLACK);
            this.doc.text(wrappedTitle[i], MARGIN_X, lineBaseline);
            if (i === 0 && inlineYear) {
                this.setSerif('italic', 10, COLOR_MUTED);
                this.doc.text(yearText, PAGE_W - MARGIN_X, lineBaseline, { align: 'right' });
            }
        }

        this.y += wrappedTitle.length * 5.8 + 1.2;
        if (yearText !== '' && !inlineYear) {
            this.setSerif('italic', 10, COLOR_MUTED);
            this.doc.text(yearText, MARGIN_X, this.y + 2.5);
            this.y += 4.6;
        }

        this.doc.setDrawColor(...COLOR_RULE);
        this.doc.setLineWidth(0.24);
        this.doc.line(MARGIN_X, this.y, PAGE_W - MARGIN_X, this.y);
        this.y += 5.5;
    }

    private tokenizeInline(
        nodes: JSONContent[] | undefined,
        baseStyle: TextStyle,
    ): InlineToken[] {
        const tokens: InlineToken[] = [];
        if (!nodes) return tokens;

        const pushText = (raw: string, style: TextStyle, allowUnicodeMath = true) => {
            if (!raw) return;

            if (allowUnicodeMath && !style.code && UNICODE_MATH_PATTERN.test(raw)) {
                UNICODE_MATH_PATTERN.lastIndex = 0;
                const segments = raw.split(UNICODE_MATH_PATTERN);
                for (const seg of segments) {
                    if (!seg) continue;
                    const tex = UNICODE_MATH_TO_TEX[seg];
                    if (tex) {
                        const rendered = renderLatexToSvg(tex, false, style.fontSizePt);
                        if (rendered) {
                            tokens.push({ kind: 'math', rendered, widthMm: rendered.widthMm + 0.4 });
                            continue;
                        }
                    }
                    pushText(seg, style, false);
                }
                return;
            }

            const clean = this.text(raw);
            const pieces = clean.match(/\s+|\S+/g) ?? [];
            for (const piece of pieces) {
                const isSpace = /^\s+$/.test(piece);
                const text = isSpace ? ' ' : piece;
                tokens.push({
                    kind: 'text',
                    text,
                    style,
                    widthMm: this.measureText(text, style),
                    isSpace,
                });
            }
        };

        for (const node of nodes) {
            if (node.type === 'text' && typeof node.text === 'string') {
                const marks = new Set((node.marks ?? []).map((mark) => mark.type));
                const style: TextStyle = {
                    ...baseStyle,
                    bold: baseStyle.bold || marks.has('bold'),
                    italic: baseStyle.italic || marks.has('italic'),
                    strike: baseStyle.strike || marks.has('strike'),
                    code: baseStyle.code || marks.has('code'),
                };
                pushText(node.text, style);
            } else if (node.type === 'hardBreak') {
                tokens.push({ kind: 'break' });
            } else if (node.type === 'inlineMath' && typeof node.attrs?.latex === 'string') {
                const rendered = renderLatexToSvg(node.attrs.latex, false, baseStyle.fontSizePt);
                if (rendered) {
                    tokens.push({ kind: 'math', rendered, widthMm: rendered.widthMm + 0.5 });
                } else {
                    pushText(`$${node.attrs.latex}$`, { ...baseStyle, code: true });
                }
            }
        }

        return tokens;
    }

    private splitOverlongWord(token: Extract<InlineToken, { kind: 'text' }>, maxWidth: number): Extract<InlineToken, { kind: 'text' }>[] {
        const parts: Extract<InlineToken, { kind: 'text' }>[] = [];
        let current = '';
        for (const ch of token.text) {
            const candidate = current + ch;
            if (current && this.measureText(candidate, token.style) > maxWidth) {
                parts.push({
                    kind: 'text',
                    text: current,
                    style: token.style,
                    widthMm: this.measureText(current, token.style),
                    isSpace: false,
                });
                current = ch;
            } else {
                current = candidate;
            }
        }
        if (current) {
            parts.push({
                kind: 'text',
                text: current,
                style: token.style,
                widthMm: this.measureText(current, token.style),
                isSpace: false,
            });
        }
        return parts;
    }

    private async renderInlineTokens(
        tokens: InlineToken[],
        x: number,
        maxWidth: number,
        baseLineHeight: number,
        prefix?: { text: string; widthMm: number; style: TextStyle },
    ) {
        const lines: InlineToken[][] = [];
        let currentLine: InlineToken[] = [];
        let currentWidth = 0;

        const flushLine = () => {
            while (
                currentLine.length > 0
                && currentLine[currentLine.length - 1].kind === 'text'
                && (currentLine[currentLine.length - 1] as Extract<InlineToken, { kind: 'text' }>).isSpace
            ) {
                currentLine.pop();
            }
            lines.push(currentLine);
            currentLine = [];
            currentWidth = 0;
        };

        for (const token of tokens) {
            if (token.kind === 'break') {
                flushLine();
                continue;
            }
            if (token.kind === 'text' && token.isSpace && currentLine.length === 0) {
                continue;
            }

            if (token.kind === 'text' && !token.isSpace && token.widthMm > maxWidth) {
                if (currentLine.length > 0) flushLine();
                const chunks = this.splitOverlongWord(token, maxWidth);
                for (let i = 0; i < chunks.length; i++) {
                    currentLine.push(chunks[i]);
                    currentWidth += chunks[i].widthMm;
                    if (i < chunks.length - 1) flushLine();
                }
                continue;
            }

            if (currentLine.length > 0 && currentWidth + token.widthMm > maxWidth) {
                flushLine();
                if (token.kind === 'text' && token.isSpace) continue;
            }

            currentLine.push(token);
            currentWidth += token.widthMm;
        }
        if (currentLine.length > 0 || lines.length === 0) {
            flushLine();
        }

        for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
            const line = lines[lineIndex];
            let maxAscent = baseLineHeight * 0.72;
            let maxDescent = baseLineHeight * 0.28;
            for (const token of line) {
                if (token.kind === 'math') {
                    const scale = token.rendered.widthMm > maxWidth ? maxWidth / token.rendered.widthMm : 1;
                    maxAscent = Math.max(maxAscent, token.rendered.ascentMm * scale + 0.5);
                    maxDescent = Math.max(maxDescent, token.rendered.descentMm * scale + 0.5);
                }
            }
            const lineHeight = Math.max(baseLineHeight, maxAscent + maxDescent);

            this.ensureSpace(lineHeight);
            const baselineY = this.y + maxAscent;

            if (lineIndex === 0 && prefix) {
                this.applyFont(prefix.style);
                const prefixW = this.doc.getTextWidth(prefix.text);
                // Right-align list labels against the text column like LaTeX's itemize/enumerate.
                this.doc.text(prefix.text, x - 1.8 - prefixW, baselineY);
            }

            let cursorX = x;
            for (const token of line) {
                if (token.kind === 'text') {
                    this.applyFont(token.style);
                    this.doc.text(token.text, cursorX, baselineY);
                    if (token.style.strike && !token.isSpace) {
                        const strikeY = baselineY - token.style.fontSizePt * PT_TO_MM * 0.3;
                        this.doc.setDrawColor(...token.style.color);
                        this.doc.setLineWidth(0.18);
                        this.doc.line(cursorX, strikeY, cursorX + token.widthMm, strikeY);
                    }
                    cursorX += token.widthMm;
                } else if (token.kind === 'math') {
                    const scale = token.rendered.widthMm > maxWidth ? maxWidth / token.rendered.widthMm : 1;
                    const w = token.rendered.widthMm * scale;
                    const h = token.rendered.heightMm * scale;
                    const asc = token.rendered.ascentMm * scale;
                    await svg2pdf(token.rendered.svg, this.doc, {
                        x: cursorX + 0.25,
                        y: baselineY - asc,
                        width: w,
                        height: h,
                    });
                    cursorX += w + 0.5;
                }
            }

            this.y += lineHeight;
        }
    }

    private async renderBlockMath(latex: string, x: number, maxWidth: number) {
        const rendered = renderLatexToSvg(latex, true, BODY_PT + 0.8);
        if (!rendered) {
            await this.renderCodeBlock(latex, x, maxWidth);
            return;
        }
        const scale = rendered.widthMm > maxWidth ? maxWidth / rendered.widthMm : 1;
        const w = rendered.widthMm * scale;
        const h = rendered.heightMm * scale;
        this.ensureSpace(h + 5);
        const drawX = x + Math.max(0, (maxWidth - w) / 2);
        this.y += 2;
        await svg2pdf(rendered.svg, this.doc, { x: drawX, y: this.y, width: w, height: h });
        this.y += h + 3.5;
    }

    /** LaTeX `listings` frame=tb style: top and bottom hairline rules with Computer Modern Typewriter. */
    private async renderCodeBlock(text: string, x: number, maxWidth: number) {
        const padX = 2.5;
        const padY = 2.5;
        const codeLineH = 4.3;
        this.setMono(9, COLOR_BLACK);

        const rawLines = this.text(text).split('\n');
        const wrapped: string[] = [];
        for (const raw of rawLines) {
            if (raw === '') {
                wrapped.push('');
            } else {
                const split = this.doc.splitTextToSize(raw, maxWidth - padX * 2) as string[];
                wrapped.push(...split);
            }
        }
        if (wrapped.length === 0) wrapped.push('');

        const drawChunk = (chunk: string[]) => {
            const boxH = chunk.length * codeLineH + padY * 2;
            this.doc.setFillColor(...COLOR_CODE_BG);
            this.doc.rect(x, this.y, maxWidth, boxH, 'F');
            this.doc.setDrawColor(...COLOR_RULE_LIGHT);
            this.doc.setLineWidth(0.2);
            this.doc.line(x, this.y, x + maxWidth, this.y);
            this.doc.line(x, this.y + boxH, x + maxWidth, this.y + boxH);

            let lineY = this.y + padY + 3.2;
            this.setMono(9, COLOR_BLACK);
            for (const line of chunk) {
                this.doc.text(line, x + padX, lineY);
                lineY += codeLineH;
            }
            this.y += boxH + 3;
        };

        const totalH = wrapped.length * codeLineH + padY * 2;
        if (totalH <= CONTENT_BOTTOM - MARGIN_TOP - 8) {
            this.ensureSpace(totalH + 3);
            drawChunk(wrapped);
            return;
        }

        let index = 0;
        while (index < wrapped.length) {
            const available = CONTENT_BOTTOM - this.y - padY * 2;
            const fit = Math.floor(available / codeLineH);
            if (fit < 1) {
                this.newPage();
                continue;
            }
            const chunk = wrapped.slice(index, index + fit);
            drawChunk(chunk);
            index += chunk.length;
        }
    }

    /** Centered LaTeX figure placement (`\begin{figure}[h]\centering\includegraphics...\end{figure}`). */
    private renderImage(uuid: string | null, x: number, maxWidth: number) {
        const prepared = uuid ? this.images.get(uuid) : undefined;
        if (!prepared || prepared.status !== 'ready') {
            const message = prepared?.status === 'removed'
                ? this.config.labels.imageRemoved
                : this.config.labels.imageUnavailable;
            const boxH = 10;
            this.ensureSpace(boxH + 3);
            this.doc.setDrawColor(...COLOR_RULE_LIGHT);
            this.doc.setLineWidth(0.2);
            this.doc.rect(x, this.y, maxWidth, boxH, 'S');
            this.setSerif('italic', 9.5, COLOR_MUTED);
            this.doc.text(this.text(message), x + maxWidth / 2, this.y + 6.2, { align: 'center' });
            this.y += boxH + 3.5;
            return;
        }

        const naturalW = Math.max(1, prepared.width) * 0.2646;
        const naturalH = Math.max(1, prepared.height) * 0.2646;
        const scale = Math.min(1, maxWidth / naturalW, MAX_IMAGE_HEIGHT_MM / naturalH);
        const drawW = Math.max(1, naturalW * scale);
        const drawH = Math.max(1, naturalH * scale);
        const drawX = x + (maxWidth - drawW) / 2;

        this.ensureSpace(drawH + 5);
        this.y += 1.5;
        this.doc.addImage(prepared.dataUrl, prepared.format, drawX, this.y, drawW, drawH, undefined, 'FAST');
        this.doc.setDrawColor(...COLOR_RULE_LIGHT);
        this.doc.setLineWidth(0.18);
        this.doc.rect(drawX, this.y, drawW, drawH, 'S');
        this.y += drawH + 4;
    }

    private async renderBlocks(
        nodes: JSONContent[] | undefined,
        x: number,
        maxWidth: number,
        depth = 0,
        textColor: [number, number, number] = COLOR_BLACK,
    ) {
        if (!nodes) return;

        for (const node of nodes) {
            switch (node.type) {
                case 'paragraph': {
                    const baseStyle: TextStyle = {
                        bold: false,
                        italic: false,
                        strike: false,
                        code: false,
                        fontSizePt: BODY_PT,
                        color: textColor,
                    };
                    const tokens = this.tokenizeInline(node.content, baseStyle);
                    if (tokens.length === 0) {
                        this.y += 2.5;
                    } else {
                        await this.renderInlineTokens(tokens, x, maxWidth, BODY_LINE_MM);
                        this.y += 2.2;
                    }
                    break;
                }

                case 'heading': {
                    const level = typeof node.attrs?.level === 'number' ? node.attrs.level : 2;
                    const fontSizePt = level === 1 ? 13.5 : level === 2 ? 11.8 : 10.8;
                    const lineMm = fontSizePt * PT_TO_MM + 1.8;
                    this.y += level === 1 ? 4 : 2.5;
                    this.ensureSpace(lineMm + 14);
                    const headingStyle: TextStyle = {
                        bold: true,
                        italic: level >= 3,
                        strike: false,
                        code: false,
                        fontSizePt,
                        color: COLOR_BLACK,
                    };
                    const tokens = this.tokenizeInline(node.content, headingStyle);
                    await this.renderInlineTokens(tokens, x, maxWidth, lineMm);
                    if (level === 1) {
                        this.doc.setDrawColor(...COLOR_RULE);
                        this.doc.setLineWidth(0.18);
                        this.doc.line(x, this.y + 0.6, x + maxWidth, this.y + 0.6);
                        this.y += 3;
                    } else {
                        this.y += 1.5;
                    }
                    break;
                }

                case 'bulletList': {
                    const markers = ['•', '–', '*'];
                    const bullet = markers[Math.min(depth, markers.length - 1)];
                    await this.renderList(node.content, x, maxWidth, depth, textColor, () => bullet);
                    this.y += 1.5;
                    break;
                }

                case 'orderedList': {
                    const start = typeof node.attrs?.start === 'number' ? node.attrs.start : 1;
                    await this.renderList(node.content, x, maxWidth, depth, textColor, (index) => orderedMarker(depth, start + index));
                    this.y += 1.5;
                    break;
                }

                case 'blockquote': {
                    // Classic LaTeX quote environment: indented on both margins with a subtle rule.
                    const inset = 7;
                    const barX = x + 2;
                    const innerX = x + inset;
                    const innerW = maxWidth - inset * 2;
                    const startPage = this.page;
                    const startY = this.y;
                    await this.renderBlocks(node.content, innerX, innerW, depth, COLOR_BLACK);
                    const endPage = this.page;
                    const endY = endPage === startPage
                        ? Math.max(startY + 4, this.y - 1.5)
                        : Math.max(MARGIN_TOP + 8, this.y - 1.5);

                    for (let p = startPage; p <= endPage; p++) {
                        this.doc.setPage(p);
                        const segTop = p === startPage ? startY : MARGIN_TOP + 4;
                        const segBottom = p === endPage ? endY : CONTENT_BOTTOM;
                        if (segBottom > segTop) {
                            this.doc.setDrawColor(...COLOR_RULE_LIGHT);
                            this.doc.setLineWidth(0.25);
                            this.doc.line(barX, segTop, barX, segBottom);
                        }
                    }
                    this.doc.setPage(endPage);
                    this.y += 1.5;
                    break;
                }

                case 'codeBlock': {
                    const codeText = (node.content ?? [])
                        .map((child) => (typeof child.text === 'string' ? child.text : ''))
                        .join('');
                    await this.renderCodeBlock(codeText, x, maxWidth);
                    break;
                }

                case 'blockMath': {
                    const latex = typeof node.attrs?.latex === 'string' ? node.attrs.latex : '';
                    await this.renderBlockMath(latex, x, maxWidth);
                    break;
                }

                case 'examImage': {
                    const uuid = typeof node.attrs?.uuid === 'string' ? node.attrs.uuid : null;
                    this.renderImage(uuid, x, maxWidth);
                    break;
                }

                case 'horizontalRule': {
                    this.ensureSpace(6);
                    this.y += 2.5;
                    this.doc.setDrawColor(...COLOR_RULE_LIGHT);
                    this.doc.setLineWidth(0.2);
                    this.doc.line(x, this.y, x + maxWidth, this.y);
                    this.y += 3.5;
                    break;
                }

                default: {
                    if (Array.isArray(node.content)) {
                        await this.renderBlocks(node.content, x, maxWidth, depth, textColor);
                    }
                    break;
                }
            }
        }
    }

    private async renderList(
        items: JSONContent[] | undefined,
        x: number,
        maxWidth: number,
        depth: number,
        textColor: [number, number, number],
        markerFor: (index: number) => string,
    ) {
        if (!items) return;
        const indent = 7.5;
        const markerStyle: TextStyle = {
            bold: false,
            italic: false,
            strike: false,
            code: false,
            fontSizePt: BODY_PT,
            color: textColor,
        };

        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const children = item.content ?? [];
            const marker = this.text(markerFor(i));

            if (children.length > 0 && children[0].type === 'paragraph') {
                const baseStyle: TextStyle = {
                    bold: false,
                    italic: false,
                    strike: false,
                    code: false,
                    fontSizePt: BODY_PT,
                    color: textColor,
                };
                const tokens = this.tokenizeInline(children[0].content, baseStyle);
                await this.renderInlineTokens(tokens, x + indent, maxWidth - indent, BODY_LINE_MM, {
                    text: marker,
                    widthMm: indent,
                    style: markerStyle,
                });
                this.y += 1.1;
                if (children.length > 1) {
                    await this.renderBlocks(children.slice(1), x + indent, maxWidth - indent, depth + 1, textColor);
                }
            } else {
                this.ensureSpace(BODY_LINE_MM);
                this.applyFont(markerStyle);
                const markerW = this.doc.getTextWidth(marker);
                this.doc.text(marker, x + indent - 1.8 - markerW, this.y + BODY_LINE_MM * 0.72);
                await this.renderBlocks(children, x + indent, maxWidth - indent, depth + 1, textColor);
            }
        }
    }

    /**
     * Classic LaTeX `exam` / `\section*` question block:
     * `Vraag 1.  Title` flush-left in bold Computer Modern, optional `(sitting days)` flush-right
     * in italic, clean vertical rhythm without web-card borders or rounded pills.
     */
    private async renderQuestion(
        node: JSONContent,
        number: number,
        isFirst: boolean,
        source: ExamPdfSource,
    ) {
        const { labels } = this.config;
        const title = typeof node.attrs?.title === 'string' ? node.attrs.title.trim() : '';
        const marked: string[] = Array.isArray(node.attrs?.sittings) ? node.attrs.sittings : [];
        const activeId = source.activeSitting?.id ?? null;
        const shownDays = source.sittings.filter((s) => marked.includes(s.id) && s.id !== activeId);
        const daysNote = shownDays.length > 0 ? `(${shownDays.map((d) => d.label).join(', ')})` : '';

        if (!isFirst) {
            this.y += 5;
        }
        // Keep the question heading together with at least the start of its content.
        this.ensureSpace(22);

        const headingBaseline = this.y + 4;
        const label = this.text(`${labels.question} ${number}.`);
        const fullHeading = title !== '' ? `${label}  ${this.text(title)}` : label;

        let daysW = 0;
        if (daysNote) {
            this.setSerif('italic', 9.5, COLOR_MUTED);
            daysW = this.doc.getTextWidth(this.text(daysNote));
        }

        const inlineDays = Boolean(daysNote) && daysW <= CONTENT_W * 0.45;
        this.setSerif('bold', 11.5, COLOR_BLACK);
        const maxHeadingW = inlineDays ? Math.max(60, CONTENT_W - daysW - 6) : CONTENT_W;
        const wrappedHeading = this.doc.splitTextToSize(fullHeading, maxHeadingW) as string[];

        for (let i = 0; i < wrappedHeading.length; i++) {
            const lineBaseline = headingBaseline + i * 5.2;
            this.setSerif('bold', 11.5, COLOR_BLACK);
            this.doc.text(wrappedHeading[i], MARGIN_X, lineBaseline);
            if (i === 0 && inlineDays) {
                this.setSerif('italic', 9.5, COLOR_MUTED);
                this.doc.text(this.text(daysNote), PAGE_W - MARGIN_X, lineBaseline, { align: 'right' });
            }
        }

        this.y += wrappedHeading.length * 5.2 + 1.8;
        if (daysNote && !inlineDays) {
            this.setSerif('italic', 9.5, COLOR_MUTED);
            const wrappedDays = this.doc.splitTextToSize(this.text(daysNote), CONTENT_W) as string[];
            for (const line of wrappedDays) {
                this.ensureSpace(4.6);
                this.doc.text(line, MARGIN_X, this.y + 2.8);
                this.y += 4.6;
            }
            this.y += 1.2;
        }
        await this.renderBlocks(node.content, MARGIN_X, CONTENT_W);
    }

    private async renderDocumentNodes(visibleNodes: JSONContent[], source: ExamPdfSource) {
        if (visibleNodes.length === 0) {
            this.ensureSpace(8);
            this.setSerif('italic', BODY_PT, COLOR_MUTED);
            this.doc.text(this.text(this.config.labels.empty), PAGE_W / 2, this.y + 4, { align: 'center' });
            this.y += 8;
            return;
        }

        let questionNumber = 0;
        for (let i = 0; i < visibleNodes.length; i++) {
            const node = visibleNodes[i];
            if (node.type === 'examQuestion') {
                questionNumber += 1;
                await this.renderQuestion(node, questionNumber, i === 0, source);
            } else {
                if (i > 0 && visibleNodes[i - 1].type === 'examQuestion') {
                    this.y += 4;
                }
                await this.renderBlocks([node], MARGIN_X, CONTENT_W);
            }
        }
    }

    private truncateLine(value: string, maxWidth: number): string {
        const clean = this.text(value);
        if (this.doc.getTextWidth(clean) <= maxWidth) {
            return clean;
        }
        const ellipsis = this.text('…');
        let trimmed = clean;
        while (trimmed.length > 1 && this.doc.getTextWidth(trimmed + ellipsis) > maxWidth) {
            trimmed = trimmed.slice(0, -1);
        }
        return `${trimmed.trimEnd()}${ellipsis}`;
    }

    /** Classic LaTeX `fancyhdr`: italic running header on pages 2+ with thin `\headrule`, centered page number at bottom. */
    private drawRunningHeadersAndFooters() {
        const total = this.doc.getNumberOfPages();
        const { courseName, headerRight, labels } = this.config;

        for (let p = 1; p <= total; p++) {
            this.doc.setPage(p);

            if (p > 1) {
                this.setSerif('italic', 9, COLOR_MUTED);
                this.doc.text(this.truncateLine(courseName, CONTENT_W * 0.55), MARGIN_X, 15);
                this.doc.text(this.truncateLine(headerRight, CONTENT_W * 0.42), PAGE_W - MARGIN_X, 15, { align: 'right' });

                this.doc.setDrawColor(...COLOR_RULE_LIGHT);
                this.doc.setLineWidth(0.16);
                this.doc.line(MARGIN_X, 17, PAGE_W - MARGIN_X, 17);
            }

            const footerY = PAGE_H - 13;
            // Subtle muted source label on the left, classic centered LaTeX page number.
            this.setSerif('italic', 8.5, COLOR_MUTED);
            this.doc.text('Burgieclan', MARGIN_X, footerY);

            this.setSerif('normal', 10, COLOR_BLACK);
            const pageNum = total > 1 ? this.text(labels.pageOf(p, total)) : `${p}`;
            this.doc.text(pageNum, PAGE_W / 2, footerY, { align: 'center' });
        }
    }

    async buildSingle(options: ExamPdfOptions, visibleNodes: JSONContent[]): Promise<GeneratedExamPdf> {
        const questionCount = visibleNodes.filter((node) => node.type === 'examQuestion').length;
        this.drawLatexTitleBlock(options, questionCount);
        await this.renderDocumentNodes(visibleNodes, options.source);
        this.drawRunningHeadersAndFooters();
        const blob = this.doc.output('blob');
        return {
            blob,
            filename: examPdfFilename(options.courseName, options.title, options.source.activeSitting?.label),
            pageCount: this.doc.getNumberOfPages(),
        };
    }

    async buildBundle(
        options: ExamBundlePdfOptions,
        preparedItems: PreparedBundleItem[],
        yearRange: string | null,
    ): Promise<GeneratedExamPdf> {
        const totalQuestions = preparedItems.reduce((sum, entry) => sum + entry.questionCount, 0);
        this.drawBundleTitleBlock(options, yearRange, totalQuestions);

        if (preparedItems.length === 0) {
            this.setSerif('italic', BODY_PT, COLOR_MUTED);
            this.doc.text(this.text(options.labels.empty), PAGE_W / 2, this.y + 4, { align: 'center' });
        } else {
            if (preparedItems.length >= 3) {
                this.drawBundleTableOfContents(preparedItems, options.labels);
            }

            for (let i = 0; i < preparedItems.length; i++) {
                const { item, visibleNodes } = preparedItems[i];
                this.drawExamSectionBanner(item, i === 0);
                await this.renderDocumentNodes(visibleNodes, item.source);
                options.onProgress?.(i + 1, preparedItems.length);
            }
        }

        this.drawRunningHeadersAndFooters();
        const blob = this.doc.output('blob');
        return {
            blob,
            filename: examBundlePdfFilename(options.courseName, options.items.length),
            pageCount: this.doc.getNumberOfPages(),
        };
    }
}

function visiblePdfNodes(source: ExamPdfSource): JSONContent[] {
    const topNodes = (source.content && withMathNodes(source.content).content) ?? [];
    const activeId = source.activeSitting?.id ?? null;
    if (!activeId) {
        return topNodes;
    }
    return topNodes.filter(
        (node) => node.type === 'examQuestion'
            && Array.isArray(node.attrs?.sittings)
            && node.attrs.sittings.includes(activeId),
    );
}

export async function generateExamPdf(options: ExamPdfOptions): Promise<GeneratedExamPdf> {
    resetMathConverter();
    const visibleNodes = visiblePdfNodes(options.source);
    const visibleDoc: JSONContent = { type: 'doc', content: visibleNodes };
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
    const [fonts, images] = await Promise.all([
        loadLatexFonts(doc, visibleDoc),
        fetchExamImages(options.examId, visibleDoc),
    ]);
    const writer = new LatexExamPdfWriter(
        doc,
        fonts,
        {
            courseName: options.courseName,
            courseCode: options.courseCode,
            headerRight: options.title,
            pdfTitle: `${options.courseName} - ${options.title}`,
            pdfSubject: options.academicYear,
            labels: options.labels,
        },
        images,
    );
    return writer.buildSingle(options, visibleNodes);
}

export async function generateExamBundlePdf(options: ExamBundlePdfOptions): Promise<GeneratedExamPdf> {
    resetMathConverter();
    const preparedItems: PreparedBundleItem[] = options.items.map((item) => {
        const visibleNodes = visiblePdfNodes(item.source);
        return {
            item,
            visibleNodes,
            visibleDoc: { type: 'doc', content: visibleNodes },
            questionCount: visibleNodes.filter((node) => node.type === 'examQuestion').length,
        };
    });

    const yearRange = formatBundleYearRange(options.items);
    const examsCountLabel = options.labels.examsCount(options.items.length);
    const headerRight = yearRange ? `${examsCountLabel} · ${yearRange}` : examsCountLabel;

    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
    const [fonts, images] = await Promise.all([
        loadLatexFonts(doc, preparedItems.map((entry) => entry.visibleDoc)),
        prepareBundleImages(
            preparedItems.map((entry) => ({ examId: entry.item.examId, visibleDoc: entry.visibleDoc })),
            options.preloadedImages,
        ),
    ]);

    const writer = new LatexExamPdfWriter(
        doc,
        fonts,
        {
            courseName: options.courseName,
            courseCode: options.courseCode,
            headerRight,
            pdfTitle: `${options.courseName} - ${examsCountLabel}`,
            pdfSubject: yearRange ?? examsCountLabel,
            labels: options.labels,
        },
        images,
    );
    return writer.buildBundle(options, preparedItems, yearRange);
}

export function downloadPdfBlob(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
