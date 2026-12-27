import type { JSONContent } from '@tiptap/react';
import katex from 'katex';

/**
 * Formulas people typed as plain text, such as "\epsilon_xx = 0.002" or "f_tu", found so they can
 * be drawn as formulas. The stored text never changes; anything KaTeX cannot read stays text.
 */
export type MathSegment = { text: string; latex?: string };

const GREEK = 'alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|phi|varphi|chi|psi|omega';

const GROUP = String.raw`\{(?:[^{}]|\{[^{}]*\})*\}`;
const COMMAND = String.raw`\\[a-zA-Z]+(?:${GROUP})*`;
/** What may stand under or above a symbol: {anything}, a command, or a few letters or digits. */
const SCRIPT = String.raw`[_^]\s?(?:${GROUP}|${COMMAND}|[+-]?[A-Za-z0-9]{1,4}(?![A-Za-z0-9]))`;
const SYMBOL = String.raw`(?:${COMMAND}|(?:${GREEK})(?=[_^])|[A-Za-zΑ-ω])`;

/** $…$, a command on its own, or a symbol with something under or above it. */
const ATOM = new RegExp(
    String.raw`\$(?=[^\s$])[^$\n]*[^\s$]\$(?!\d)|(?<![\w/.\\@-])(?:${SYMBOL}(?:${SCRIPT})+|${COMMAND})(?![\w@/])(?!\.\w)`,
    'g',
);

/** What may stand between two formulas for them to be one: operators, numbers, brackets. */
const GLUE = /^[\s=+\-*/<>()0-9.|≤≥≈]{1,16}$/;
const HAS_OPERATOR = /[=+\-*/<>≤≥≈]/;

/** Only names LaTeX knows as mathematics: a path such as C:\Users is not a formula. */
const cache = new Map<string, boolean>();

function readable(latex: string): boolean {
    let ok = cache.get(latex);
    if (ok === undefined) {
        try {
            katex.renderToString(latex, { throwOnError: true, strict: 'ignore' });
            ok = true;
        } catch {
            ok = false;
        }
        if (cache.size > 2000) cache.clear();
        cache.set(latex, ok);
    }
    return ok;
}

/** "\epsilon_xx" puts only the first x below the line in LaTeX; the writer meant all of it. */
function toLatex(source: string): string {
    if (source.startsWith('$')) return source.slice(1, -1).trim();
    return source
        .replace(/([_^])\s?([+-]?[A-Za-z0-9]{2,4})(?![A-Za-z0-9{])/g, '$1{$2}')
        .replace(new RegExp(String.raw`(?<![\\A-Za-z])(${GREEK})(?=[_^])`, 'g'), '\\$1')
        .replace(/\s*\*\s*/g, ' \\cdot ')
        .replace(/≤/g, '\\le ')
        .replace(/≥/g, '\\ge ')
        .replace(/≈/g, '\\approx ');
}

/** The text cut into plain pieces and formulas; one plain piece when there is none. */
export function splitPlainMath(text: string): MathSegment[] {
    if (!/[\\_^$]/.test(text)) return [{ text }];

    const spans: { from: number; to: number }[] = [];
    for (const match of text.matchAll(ATOM)) {
        const from = match.index;
        const to = from + match[0].length;
        if (!readable(toLatex(match[0]))) continue;
        const last = spans.at(-1);
        const between = last && text.slice(last.to, from);
        if (last && between && !match[0].startsWith('$') && text[last.from] !== '$'
            && GLUE.test(between) && HAS_OPERATOR.test(between)
            && readable(toLatex(text.slice(last.from, to)))) {
            last.to = to;
        } else {
            spans.push({ from, to });
        }
    }

    // "(\sigma_1 - \sigma_3)/2": the closing bracket and what follows it belong to the formula too.
    for (const span of spans) {
        const source = text.slice(span.from, span.to);
        const tail = /^\s*\)(?:\s*[*/]\s*\d+(?:\.\d+)?)?/.exec(text.slice(span.to));
        if (tail && source.split('(').length > source.split(')').length && readable(toLatex(source + tail[0]))) {
            span.to += tail[0].length;
        }
    }

    const segments: MathSegment[] = [];
    let at = 0;
    for (const { from, to } of spans) {
        if (from > at) segments.push({ text: text.slice(at, from) });
        const source = text.slice(from, to);
        segments.push({ text: source, latex: toLatex(source) });
        at = to;
    }
    if (at < text.length || segments.length === 0) segments.push({ text: text.slice(at) });
    return segments;
}

/** The same document with the formulas typed as text turned into the formulas they stand for, for a reader. */
export function withMathNodes(node: JSONContent): JSONContent {
    if (!node.content || node.type === 'codeBlock') return node;
    return {
        ...node,
        content: node.content.flatMap((child) => {
            if (child.type !== 'text' || !child.text) return withMathNodes(child);
            if (child.marks?.some(({ type }) => type === 'code' || type === 'link')) return child;
            const segments = splitPlainMath(child.text);
            if (segments.length === 1 && segments[0].latex === undefined) return child;
            return segments.map(({ text, latex }): JSONContent => (latex === undefined
                ? { ...child, text }
                : { type: 'inlineMath', attrs: { latex } }));
        }),
    };
}
