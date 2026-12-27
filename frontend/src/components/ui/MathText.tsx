'use client';

import { splitPlainMath } from '@/utils/plainMath';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { Fragment } from 'react';

/** A line of text with the formulas someone typed in it drawn as formulas (utils/plainMath). */
export default function MathText({ text }: { text: string }) {
    return splitPlainMath(text).map((segment, index) => (segment.latex === undefined ? (
        <Fragment key={index}>{segment.text}</Fragment>
    ) : (
        <span
            key={index}
            title={segment.text}
            dangerouslySetInnerHTML={{ __html: katex.renderToString(segment.latex, { throwOnError: false }) }}
        />
    )));
}
