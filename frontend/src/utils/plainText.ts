/** Characters without which a text holds no formula (see plainMath), so KaTeX need not be loaded. */
export const MAY_HOLD_MATH = /[\\_^$]/;

/** A line people numbered by hand: "1) …", "b. …", "- …". */
const NUMBERED = /^\s*(\(?(?:\d{1,2}|[a-z])[.)]|[-•–*])\s+(\S.*)$/;

export interface TextLine {
    kind: 'heading' | 'item' | 'text';
    /** "1.", "b)" or "-" of an item or a heading. */
    marker?: string;
    text: string;
    /** Below a heading, so set in from it. */
    nested: boolean;
}

/**
 * The structure in a text typed without any markup. A numbered line after which the numbering
 * starts again from one is the title of what follows ("2. Elastische oefening", then 1, 2, 3…);
 * without that, an exam question of two levels reads as one row of repeating numbers.
 */
export function textLines(text: string): TextLine[] {
    const lines = text.trim().split(/\r?\n/).map((line) => ({ line, match: NUMBERED.exec(line) }));
    const numbered = lines.filter(({ match }) => match);
    let nested = false;

    return lines.map(({ line, match }) => {
        if (!match) {
            return { kind: 'text', text: line.trim(), nested };
        }
        const [, marker, rest] = match;
        const next = numbered[numbered.findIndex((entry) => entry.match === match) + 1]?.match?.[1];
        const restarts = next !== undefined && /^\(?[1a][.)]$/.test(next) && /\d/.test(marker);
        if (restarts && rest.length <= 60 && !/[.?!;,]$/.test(rest)) {
            nested = true;
            return { kind: 'heading', marker, text: rest, nested: false };
        }
        return { kind: 'item', marker, text: rest, nested };
    });
}

/** More than this fills a screen on its own, so it starts folded. */
export function isLongText(text: string): boolean {
    return text.length > 700 || text.split('\n').length > 10;
}
