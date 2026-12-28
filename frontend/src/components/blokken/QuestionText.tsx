'use client';

import katex from 'katex';
import 'katex/dist/katex.min.css';
import { Fragment } from 'react';

/** The rules of the exam editor (`findPastedMath` in latexMath.ts): `van $50 naar $100` holds two prices. */
const FORMULA = /(?<![\\$])(?:\$\$([\s\S]+?)\$\$|\$([^\s$](?:[^$\n]*?[^\s$\\])?)\$|\$[^\S\n]+([^$\n]+?)[^\S\n]+\$)(?!\$)/g;

/**
 * A question as plain text (`others` of `AppStudyExamRecall`) with its formulas drawn. Everything between
 * them stays text; KaTeX builds its own markup and never trusts what was typed (`trust` is off). In a file of
 * its own so that KaTeX only loads once someone opens the list.
 */
export default function QuestionText({ text }: { text: string }) {
    const pieces: React.ReactNode[] = [];
    let from = 0;
    for (const match of text.matchAll(FORMULA)) {
        const latex = (match[1] ?? match[2] ?? match[3] ?? '').trim();
        pieces.push(text.slice(from, match.index));
        pieces.push(
            <span
                className="inline-block max-w-full overflow-x-auto overflow-y-hidden align-middle"
                dangerouslySetInnerHTML={{ __html: katex.renderToString(latex, { throwOnError: false, maxSize: 10 }) }}
            />,
        );
        from = match.index + match[0].length;
    }
    pieces.push(text.slice(from));
    return pieces.map((piece, index) => <Fragment key={index}>{piece}</Fragment>);
}
