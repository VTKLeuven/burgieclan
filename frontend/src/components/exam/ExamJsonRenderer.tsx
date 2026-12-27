'use client';

import { useExamImageLink } from '@/components/exam/examImageLinks';
import {
    splitTextWithExamReferences,
    type ResolvedExamReference,
} from '@/components/exam/examReferences';
import type { Exam, ExamBundleImage, ExamSitting } from '@/types/entities';
import { withMathNodes } from '@/utils/plainMath';
import type { JSONContent } from '@tiptap/react';
import clsx from 'clsx';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import Link from '@/components/ui/Link';
import { ChevronDown } from 'lucide-react';
import { Fragment, memo, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

export interface ExamJsonRendererLabels {
    question: string;
    empty: string;
    imageRemoved: string;
    imageUnavailable: string;
}

export interface ExamJsonRendererProps {
    content: JSONContent | null | undefined;
    sittings?: ExamSitting[];
    examId: number;
    courseId: number;
    /** Sibling exams for auto-linking cross-exam references inline. */
    siblingExams?: Exam[];
    currentExam?: Exam | null;
    /** Batch image map from ExamBundle (when omitted, falls back to per-exam image links). */
    images?: Record<string, ExamBundleImage>;
    /** Render a single 1-based question only (used for inline reference peeks!). */
    onlyQuestionNumber?: number;
    /** Compact mode for inline peeks vs full wiki sheet mode. */
    compact?: boolean;
    /** Start long questions folded, for a page with every exam on it. */
    foldLong?: boolean;
    /** Custom callback when a cross-exam reference link is clicked (e.g. smooth scroll in wiki view). */
    onReferenceClick?: (ref: ResolvedExamReference) => void;
    /** Prefix for question DOM ids (e.g. `exam-42-q` -> `exam-42-q-1`). */
    anchorPrefix?: string;
    /** Labels passed by caller so this core component doesn't require hardcoded copy. */
    labels?: ExamJsonRendererLabels;
}

const DEFAULT_LABELS: ExamJsonRendererLabels = {
    question: 'Question',
    empty: 'No questions yet.',
    imageRemoved: 'Image removed',
    imageUnavailable: 'Image unavailable',
};

/** A paragraph numbered by hand: "1) …", "b. …", "- …". */
const HAND_NUMBERED = /^\s*(?:\(?(?:\d{1,2}|[a-z])[.)]|[-•–])\s+\S/;

const INLINE_LINK_CLASS =
    'inline cursor-pointer font-medium text-link underline decoration-link-underline decoration-[1.5px] underline-offset-3 transition-colors hover:decoration-current';

function safeExternalHref(raw: unknown): string | null {
    if (typeof raw !== 'string' || raw.trim() === '') {
        return null;
    }
    try {
        const parsed = new URL(raw);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
    } catch {
        return null;
    }
}

function renderKatexHtml(latex: string, displayMode: boolean): string {
    return katex.renderToString(latex, {
        throwOnError: false,
        displayMode,
    });
}

/**
 * Display-only cleanup of redundant leading numbering on an untitled question (e.g. a first
 * paragraph starting with `1) `, `1. `, `Vraag 1: `, or `Question 1: ` matching the question's
 * 1-based number). Never mutates the input `JSONContent`.
 */
function stripDuplicateLeadingNumber(
    blocks: JSONContent[],
    questionNumber: number,
    title: string,
): JSONContent[] {
    if (title !== '' || blocks.length === 0) {
        return blocks;
    }
    const first = blocks[0];
    if (first.type !== 'paragraph' || !Array.isArray(first.content) || first.content.length === 0) {
        return blocks;
    }

    // If the entire first paragraph is solely "Vraag N" / "Question N" and content follows below, drop it.
    if (
        blocks.length > 1
        && first.content.length === 1
        && first.content[0].type === 'text'
        && typeof first.content[0].text === 'string'
    ) {
        const soloMatch = /^\s*(?:vraag|question|oefening)\s*#?\s*(\d+)\s*[:.\-–—]?\s*$/i.exec(first.content[0].text);
        if (soloMatch && Number.parseInt(soloMatch[1], 10) === questionNumber) {
            return blocks.slice(1);
        }
    }

    const firstInline = first.content[0];
    if (firstInline.type !== 'text' || typeof firstInline.text !== 'string') {
        return blocks;
    }

    const prefixMatch = /^\s*(?:(?:vraag|question|oefening)\s*#?\s*)?(\d+)(?:\.\)|\)|[:\-–—]|\.(?=\s))\s*/i.exec(
        firstInline.text,
    );
    if (!prefixMatch || Number.parseInt(prefixMatch[1], 10) !== questionNumber) {
        return blocks;
    }

    const remainder = firstInline.text.slice(prefixMatch[0].length);
    const nextInlines = remainder !== ''
        ? [{ ...firstInline, text: remainder }, ...first.content.slice(1)]
        : first.content.slice(1);

    if (nextInlines.length === 0) {
        return blocks.length > 1 ? blocks.slice(1) : blocks;
    }

    return [{ ...first, content: nextInlines }, ...blocks.slice(1)];
}

interface RenderContext {
    examId: number;
    courseId: number;
    siblingExams?: Exam[];
    currentExam?: Exam | null;
    images?: Record<string, ExamBundleImage>;
    compact: boolean;
    onReferenceClick?: (ref: ResolvedExamReference) => void;
    labels: ExamJsonRendererLabels;
}

function ImageFigure({
    url,
    width,
    height,
    compact,
}: {
    url: string;
    width?: number;
    height?: number;
    compact: boolean;
}) {
    return (
        <div className={compact ? 'my-2' : 'my-3'}>
            <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block max-w-full cursor-zoom-in"
            >
                {/* Private signed URL: never routed through Next's image optimizer cache. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                    src={url}
                    width={width}
                    height={height}
                    alt=""
                    loading="lazy"
                    className={clsx(
                        'block h-auto w-auto max-w-full rounded-lg border border-border',
                        compact ? 'max-h-56' : 'max-h-96',
                    )}
                />
            </a>
        </div>
    );
}

function ImagePlaceholder({
    message,
    loading = false,
    width,
    height,
    compact,
}: {
    message?: string;
    loading?: boolean;
    width?: number;
    height?: number;
    compact: boolean;
}) {
    return (
        <div
            className={clsx(
                'flex w-full items-center justify-center rounded-lg border border-dashed border-border-strong bg-surface-muted px-4 text-center text-small text-fg-muted',
                compact ? 'my-2 py-3' : 'my-3 py-5',
                loading && 'animate-pulse',
            )}
            style={loading && width && height ? { aspectRatio: `${width} / ${height}`, maxWidth: width } : undefined}
        >
            {message}
        </div>
    );
}

function FallbackExamImage({
    examId,
    uuid,
    width,
    height,
    compact,
    labels,
}: {
    examId: number;
    uuid: string | null;
    width?: number;
    height?: number;
    compact: boolean;
    labels: ExamJsonRendererLabels;
}) {
    const { link, retry } = useExamImageLink(examId, uuid);

    if (link.status === 'ready') {
        return (
            <div className={compact ? 'my-2' : 'my-3'}>
                <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block max-w-full cursor-zoom-in"
                >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        src={link.url}
                        width={width}
                        height={height}
                        alt=""
                        loading="lazy"
                        onError={retry}
                        className={clsx(
                            'block h-auto w-auto max-w-full rounded-lg border border-border',
                            compact ? 'max-h-56' : 'max-h-96',
                        )}
                    />
                </a>
            </div>
        );
    }

    if (link.status === 'loading') {
        return <ImagePlaceholder loading width={width} height={height} compact={compact} />;
    }

    return (
        <ImagePlaceholder
            message={link.status === 'removed' ? labels.imageRemoved : labels.imageUnavailable}
            compact={compact}
        />
    );
}

function RendererExamImage({
    node,
    ctx,
}: {
    node: JSONContent;
    ctx: RenderContext;
}) {
    const uuid = typeof node.attrs?.uuid === 'string' ? node.attrs.uuid : null;
    const nodeWidth = typeof node.attrs?.width === 'number' ? node.attrs.width : undefined;
    const nodeHeight = typeof node.attrs?.height === 'number' ? node.attrs.height : undefined;

    if (ctx.images !== undefined) {
        const entry = uuid ? ctx.images[uuid] : undefined;
        if (!entry) {
            return <ImagePlaceholder message={ctx.labels.imageUnavailable} compact={ctx.compact} />;
        }
        if (entry.removed) {
            return <ImagePlaceholder message={ctx.labels.imageRemoved} compact={ctx.compact} />;
        }
        return (
            <ImageFigure
                url={entry.url}
                width={nodeWidth ?? entry.width}
                height={nodeHeight ?? entry.height}
                compact={ctx.compact}
            />
        );
    }

    return (
        <FallbackExamImage
            examId={ctx.examId}
            uuid={uuid}
            width={nodeWidth}
            height={nodeHeight}
            compact={ctx.compact}
            labels={ctx.labels}
        />
    );
}

function renderTextWithReferences(text: string, ctx: RenderContext, keyPrefix: string): ReactNode {
    if (!ctx.siblingExams || ctx.siblingExams.length === 0) {
        return text;
    }
    const segments = splitTextWithExamReferences(text, ctx.siblingExams, ctx.currentExam);
    if (segments.length === 1 && segments[0].type === 'text') {
        return text;
    }

    return segments.map((segment, index) => {
        if (segment.type === 'text') {
            return <Fragment key={`${keyPrefix}-t-${index}`}>{segment.text}</Fragment>;
        }
        const { ref } = segment;
        if (ref.kind !== 'exam' || !ref.targetExam) {
            return <Fragment key={`${keyPrefix}-r-${index}`}>{ref.matchedText}</Fragment>;
        }
        if (ctx.onReferenceClick) {
            return (
                <button
                    key={`${keyPrefix}-r-${index}`}
                    type="button"
                    className={INLINE_LINK_CLASS}
                    onClick={() => ctx.onReferenceClick?.(ref)}
                >
                    {ref.matchedText}
                </button>
            );
        }
        return (
            <Link
                key={`${keyPrefix}-r-${index}`}
                href={`/course/${ctx.courseId}/exams/${ref.targetExam.id}`}
                className={INLINE_LINK_CLASS}
            >
                {ref.matchedText}
            </Link>
        );
    });
}

function renderInlineNodes(nodes: JSONContent[] | undefined, ctx: RenderContext, keyPrefix: string): ReactNode {
    if (!nodes || nodes.length === 0) {
        return null;
    }

    return nodes.map((node, index) => {
        const key = `${keyPrefix}-${index}`;

        if (node.type === 'hardBreak') {
            return <br key={key} />;
        }

        if (node.type === 'inlineMath') {
            const latex = typeof node.attrs?.latex === 'string' ? node.attrs.latex : '';
            if (latex.trim() === '') {
                return null;
            }
            const html = renderKatexHtml(latex, false);
            return (
                <span
                    key={key}
                    className="inline-block max-w-full overflow-x-auto align-middle"
                    dangerouslySetInnerHTML={{ __html: html }}
                />
            );
        }

        if (node.type === 'text') {
            const rawText = typeof node.text === 'string' ? node.text : '';
            if (rawText === '') {
                return null;
            }

            const marks = Array.isArray(node.marks) ? node.marks : [];
            const hasCodeOrLink = marks.some((mark) => mark.type === 'code' || mark.type === 'link');
            let content: ReactNode = hasCodeOrLink
                ? rawText
                : renderTextWithReferences(rawText, ctx, key);

            for (let m = marks.length - 1; m >= 0; m--) {
                const mark = marks[m];
                switch (mark.type) {
                    case 'bold':
                        content = <strong>{content}</strong>;
                        break;
                    case 'italic':
                        content = <em>{content}</em>;
                        break;
                    case 'strike':
                        content = <s>{content}</s>;
                        break;
                    case 'underline':
                        content = <u>{content}</u>;
                        break;
                    case 'code':
                        content = (
                            <code className="rounded-sm bg-neutral-150 px-1 py-0.5 font-mono text-[0.875em] text-fg">
                                {content}
                            </code>
                        );
                        break;
                    case 'link': {
                        const href = safeExternalHref(mark.attrs?.href);
                        if (href) {
                            content = (
                                <a
                                    href={href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={INLINE_LINK_CLASS}
                                >
                                    {content}
                                </a>
                            );
                        }
                        break;
                    }
                    default:
                        break;
                }
            }

            return <Fragment key={key}>{content}</Fragment>;
        }

        return null;
    });
}

function renderBlockNodes(nodes: JSONContent[] | undefined, ctx: RenderContext, keyPrefix: string): ReactNode {
    if (!nodes || nodes.length === 0) {
        return null;
    }

    return nodes.map((node, index) => {
        const key = `${keyPrefix}-${index}`;

        switch (node.type) {
            case 'paragraph': {
                const children = renderInlineNodes(node.content, ctx, key);
                if (children === null) {
                    return <div key={key} className="h-2" aria-hidden="true" />;
                }
                return (
                    <p
                        key={key}
                        className={clsx(
                            'm-0 break-words text-fg-secondary',
                            ctx.compact ? 'text-small leading-relaxed' : 'text-body leading-relaxed',
                            HAND_NUMBERED.test(node.content?.[0]?.text ?? '') && 'exam-numbered',
                        )}
                    >
                        {children}
                    </p>
                );
            }

            case 'heading': {
                const rawLevel = typeof node.attrs?.level === 'number' ? node.attrs.level : 2;
                const level = Math.min(4, Math.max(1, rawLevel));
                const children = renderInlineNodes(node.content, ctx, key);
                const headingClass = clsx(
                    'm-0 break-words font-semibold text-fg',
                    level === 1 && (ctx.compact ? 'mt-2 text-body' : 'mt-3 text-title'),
                    level === 2 && (ctx.compact ? 'mt-2 text-small' : 'mt-2.5 text-nav'),
                    level >= 3 && (ctx.compact ? 'mt-1.5 text-small' : 'mt-2 text-body'),
                );
                if (level === 1) return <h1 key={key} className={headingClass}>{children}</h1>;
                if (level === 2) return <h2 key={key} className={headingClass}>{children}</h2>;
                if (level === 3) return <h3 key={key} className={headingClass}>{children}</h3>;
                return <h4 key={key} className={headingClass}>{children}</h4>;
            }

            case 'bulletList':
                return (
                    <ul
                        key={key}
                        className={clsx(
                            'my-1 ml-0 list-outside list-disc space-y-1 pl-5 pr-0 text-fg-secondary',
                            ctx.compact ? 'text-small' : 'text-body',
                        )}
                    >
                        {renderBlockNodes(node.content, ctx, key)}
                    </ul>
                );

            case 'orderedList': {
                const start = typeof node.attrs?.start === 'number' && node.attrs.start !== 1
                    ? node.attrs.start
                    : undefined;
                return (
                    <ol
                        key={key}
                        start={start}
                        className={clsx(
                            'my-1 ml-0 list-outside list-decimal space-y-1 pl-5 pr-0 text-fg-secondary',
                            ctx.compact ? 'text-small' : 'text-body',
                        )}
                    >
                        {renderBlockNodes(node.content, ctx, key)}
                    </ol>
                );
            }

            case 'listItem':
                return (
                    <li key={key} className="space-y-1">
                        {renderBlockNodes(node.content, ctx, key)}
                    </li>
                );

            case 'blockquote':
                return (
                    <blockquote
                        key={key}
                        className="my-2 border-l-3 border-border-strong pl-3.5 text-fg-secondary space-y-1.5"
                    >
                        {renderBlockNodes(node.content, ctx, key)}
                    </blockquote>
                );

            case 'codeBlock': {
                const codeText = (node.content ?? [])
                    .map((child) => (typeof child.text === 'string' ? child.text : ''))
                    .join('');
                return (
                    <pre
                        key={key}
                        className={clsx(
                            'my-2 overflow-x-auto rounded-control border border-border bg-surface-muted font-mono text-xs text-fg',
                            ctx.compact ? 'p-2.5' : 'p-3.5',
                        )}
                    >
                        <code className="bg-transparent p-0 text-inherit">{codeText}</code>
                    </pre>
                );
            }

            case 'horizontalRule':
                return <hr key={key} className="my-3 border-0 border-t border-border" />;

            case 'blockMath': {
                const latex = typeof node.attrs?.latex === 'string' ? node.attrs.latex : '';
                if (latex.trim() === '') {
                    return null;
                }
                const html = renderKatexHtml(latex, true);
                return (
                    <div
                        key={key}
                        className="my-2 overflow-x-auto text-center"
                        dangerouslySetInnerHTML={{ __html: html }}
                    />
                );
            }

            case 'examImage':
                return <RendererExamImage key={key} node={node} ctx={ctx} />;

            default:
                if (Array.isArray(node.content)) {
                    return <Fragment key={key}>{renderBlockNodes(node.content, ctx, key)}</Fragment>;
                }
                return null;
        }
    });
}

/** A question longer than this, in characters, fills a screen by itself. */
const LONG_QUESTION = 700;

function textLength(node: JSONContent): number {
    if (typeof node.text === 'string') return node.text.length;
    // A line of its own takes the room of about sixty characters, however short it is.
    const own = node.type === 'examImage' ? 400 : node.type === 'paragraph' ? 40 : 0;
    return (node.content ?? []).reduce((sum, child) => sum + textLength(child), own);
}

function Foldable({ long, className, children }: { long: boolean; className?: string; children: ReactNode }) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    if (!long) return <div className={className}>{children}</div>;
    return (
        <>
            <div className={clsx(className, !open && 'max-h-52 overflow-hidden mask-b-from-60% print:max-h-none print:mask-none')}>
                {children}
            </div>
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className="mt-1 inline-flex cursor-pointer items-center gap-1 rounded-[6px] text-small font-medium text-link hover:underline print:hidden"
            >
                {open ? t('common.show-less') : t('exam.question.show-all')}
                <ChevronDown className={clsx('size-3.5 transition-transform', open && 'rotate-180')} aria-hidden="true" />
            </button>
        </>
    );
}

interface TopLevelEntry {
    node: JSONContent;
    questionNumber: number | null;
    index: number;
}

function buildTopLevelEntries(
    content: JSONContent | null | undefined,
    onlyQuestionNumber: number | undefined,
): TopLevelEntry[] {
    const topNodes = content?.content ?? [];
    const all: TopLevelEntry[] = [];
    let qNum = 0;
    for (let index = 0; index < topNodes.length; index++) {
        const node = topNodes[index];
        if (node.type === 'examQuestion') {
            qNum += 1;
            all.push({ node, questionNumber: qNum, index });
        } else {
            all.push({ node, questionNumber: null, index });
        }
    }

    if (onlyQuestionNumber !== undefined && Number.isInteger(onlyQuestionNumber) && onlyQuestionNumber >= 1) {
        const matched = all.find((entry) => entry.questionNumber === onlyQuestionNumber);
        if (matched) {
            return [matched];
        }
    }

    return all;
}

/**
 * Pure-React read-only renderer for exam reconstruction TipTap JSON. Renders without mounting
 * TipTap or ProseMirror, supports KaTeX formulas, batch-loaded images, inline cross-exam
 * reference linking, and single-question peeking (`onlyQuestionNumber`).
 */
const ExamJsonRenderer = memo(function ExamJsonRenderer({
    content,
    sittings,
    examId,
    courseId,
    siblingExams,
    currentExam,
    images,
    onlyQuestionNumber,
    compact = false,
    foldLong = false,
    onReferenceClick,
    anchorPrefix,
    labels = DEFAULT_LABELS,
}: ExamJsonRendererProps) {
    const sittingMap = useMemo(() => {
        const map = new Map<string, ExamSitting>();
        for (const sitting of sittings ?? []) {
            map.set(sitting.id, sitting);
        }
        return map;
    }, [sittings]);

    const entries = useMemo<TopLevelEntry[]>(
        () => buildTopLevelEntries(content && withMathNodes(content), onlyQuestionNumber),
        [content, onlyQuestionNumber],
    );

    const ctx = useMemo<RenderContext>(
        () => ({
            examId,
            courseId,
            siblingExams,
            currentExam,
            images,
            compact,
            onReferenceClick,
            labels,
        }),
        [examId, courseId, siblingExams, currentExam, images, compact, onReferenceClick, labels],
    );

    if (entries.length === 0) {
        return (
            <p className={clsx('m-0 text-fg-muted italic', compact ? 'py-2 text-small' : 'px-4 py-6 text-body')}>
                {labels.empty}
            </p>
        );
    }

    return (
        <div className={clsx('divide-y divide-border', compact && 'divide-border/70')}>
            {entries.map((entry) => {
                const { node, questionNumber, index } = entry;

                if (node.type === 'examQuestion' && questionNumber !== null) {
                    const uid = typeof node.attrs?.id === 'string' && node.attrs.id !== '' ? node.attrs.id : undefined;
                    const title = typeof node.attrs?.title === 'string' ? node.attrs.title.trim() : '';
                    const questionSittings = Array.isArray(node.attrs?.sittings)
                        ? (node.attrs.sittings as unknown[])
                            .filter((id): id is string => typeof id === 'string')
                            .map((id) => sittingMap.get(id))
                            .filter((sitting): sitting is ExamSitting => sitting !== undefined)
                        : [];

                    const rawChildren = Array.isArray(node.content) ? node.content : [];
                    const displayChildren = stripDuplicateLeadingNumber(rawChildren, questionNumber, title);
                    const domId = anchorPrefix
                        ? `${anchorPrefix}-${questionNumber}`
                        : uid
                            ? `q-${uid}`
                            : undefined;

                    return (
                        <article
                            key={uid ?? `q-${index}`}
                            id={domId}
                            data-question-uid={uid}
                            className={clsx(
                                'scroll-mt-24',
                                compact ? 'py-2.5 first:pt-0 last:pb-0' : 'px-4 py-3.5',
                            )}
                        >
                            <header className="mb-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                                <span
                                    className={clsx(
                                        'font-semibold text-fg tabular',
                                        compact ? 'text-small' : 'text-body',
                                    )}
                                >
                                    {labels.question} {questionNumber}
                                </span>
                                {title !== '' && (
                                    <span
                                        className={clsx(
                                            'font-medium text-fg-secondary',
                                            compact ? 'text-small' : 'text-body',
                                        )}
                                    >
                                        {renderTextWithReferences(title, ctx, `q-${index}-title`)}
                                    </span>
                                )}
                                {questionSittings.length > 0 && (
                                    <span className="inline-flex flex-wrap items-center gap-1">
                                        {questionSittings.map((sitting) => (
                                            <span
                                                key={sitting.id}
                                                className="exam-chip exam-chip--day text-caption!"
                                            >
                                                {sitting.label}
                                            </span>
                                        ))}
                                    </span>
                                )}
                            </header>
                            <Foldable
                                long={foldLong && textLength(node) > LONG_QUESTION}
                                className={compact ? 'space-y-1.5' : 'space-y-2'}
                            >
                                {renderBlockNodes(displayChildren, ctx, `q-${index}`)}
                            </Foldable>
                        </article>
                    );
                }

                return (
                    <div
                        key={`b-${index}`}
                        className={clsx(
                            compact ? 'py-2 first:pt-0 last:pb-0 space-y-1.5' : 'px-4 py-3 space-y-2',
                        )}
                    >
                        {renderBlockNodes([node], ctx, `b-${index}`)}
                    </div>
                );
            })}
        </div>
    );
});

export default ExamJsonRenderer;
