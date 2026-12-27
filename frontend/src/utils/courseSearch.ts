import type { Course } from '@/types/entities';

/**
 * Searching courses in the browser, on every letter typed. Ranked like the backend's `SearchRank`,
 * plus two things people type that are in no title: the initials of one ("e&p" for "Elasticiteits-
 * en plasticiteitsleer") and, only when nothing else matches, a word with a typing mistake in it.
 */
export type SearchableCourse = Pick<Course, 'id' | 'code' | 'name' | 'nameNl' | 'nameEn' | 'language'>;

/** Lower is better. A match in the title's translation counts half a step less than in the title. */
const RANK = { exact: 0, start: 1, phrase: 2, initials: 2.5, wordStarts: 3, contains: 4, acrossFields: 5, typo: 6 };
const TRANSLATED = 0.5;

/** Left out of initials: the E&P of "Elasticiteits- en plasticiteitsleer" has no second e. */
const SMALL_WORDS = new Set([
    'a', 'an', 'and', 'the', 'of', 'in', 'on', 'for', 'to', 'with', 'by', 'from',
    'de', 'het', 'een', 'en', 'van', 'voor', 'tot', 'met', 'op', 'der', 'te', 'aan', 'bij', 'uit',
]);

interface Title {
    text: string;
    /** With a space in front, so " dr" is a word that starts with "dr". */
    spaced: string;
    words: string[];
    initials: string[];
}

interface Prepared {
    code: string;
    own: Title;
    translations: Title[];
}

/** Lowercase, without accents, every run of anything but letters and digits a single space. */
const normalize = (text: string | undefined): string => (text ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function toTitle(value: string | undefined): Title {
    const text = normalize(value);
    const words = text ? text.split(' ') : [];
    const initialsOf = (list: string[]) => list.map((word) => word[0]).join('');
    return {
        text,
        spaced: ` ${text}`,
        words,
        initials: [initialsOf(words.filter((word) => !SMALL_WORDS.has(word))), initialsOf(words)],
    };
}

const prepared = new WeakMap<SearchableCourse, Prepared>();

function prepare(course: SearchableCourse): Prepared {
    const known = prepared.get(course);
    if (known) return known;
    const own = course.language === 'en' ? course.nameEn : course.language === 'nl' ? course.nameNl : undefined;
    const shown = own?.trim() || course.name || '';
    const result: Prepared = {
        code: normalize(course.code).replace(/ /g, ''),
        own: toTitle(shown),
        translations: [...new Set([course.name, course.nameNl, course.nameEn])]
            .filter((title) => title && title !== shown)
            .map(toTitle),
    };
    prepared.set(course, result);
    return result;
}

interface Query {
    text: string;
    terms: string[];
    /** Every letter typed, for initials: "E&P", "e&p" and "ep" are the same. */
    letters: string;
}

function rankTitle(query: Query, title: Title): number | null {
    if (!title.text) return null;
    if (title.text === query.text) return RANK.exact;
    if (title.text.startsWith(query.text)) return RANK.start;
    if (title.spaced.includes(` ${query.text}`)) return RANK.phrase;
    if (query.letters.length >= 2 && title.initials.includes(query.letters)) return RANK.initials;
    let rank = RANK.wordStarts;
    for (const term of query.terms) {
        if (title.spaced.includes(` ${term}`)) continue;
        // One letter in the middle of a word says nothing.
        if (term.length === 1 || !title.text.includes(term)) return null;
        rank = RANK.contains;
    }
    return rank;
}

function rankCode(query: Query, code: string): number | null {
    if (!code || !code.includes(query.letters)) return null;
    if (code === query.letters) return RANK.exact;
    if (code.startsWith(query.letters)) return RANK.start;
    // "75A" finds H0P75A, but the "0" of every code should not.
    return query.letters.length >= 3 ? RANK.contains : null;
}

function rank(query: Query, course: SearchableCourse): number | null {
    const { code, own, translations } = prepare(course);
    const ranks = [rankTitle(query, own), rankCode(query, code)];
    for (const title of translations) {
        const translated = rankTitle(query, title);
        ranks.push(translated === null ? null : translated + TRANSLATED);
    }
    const best = ranks.filter((value) => value !== null);
    if (best.length > 0) return Math.min(...best);

    // Each term somewhere, but not all in the same place: "h01a analyse".
    const titles = [own, ...translations];
    const everywhere = query.terms.length > 1 && query.terms.every((term) =>
        code.startsWith(term) || titles.some((title) => title.spaced.includes(` ${term}`)));
    return everywhere ? RANK.acrossFields : null;
}

const allowedTypos = (term: string): number => (term.length < 4 ? 0 : term.length < 8 ? 1 : 2);

/**
 * How many typing mistakes (a letter wrong, missing, extra, or two swapped) lie between the term
 * and the beginning of the word: someone still typing has not reached its end.
 */
function typosTo(term: string, word: string, limit: number): number {
    const columns = Math.min(word.length, term.length + limit);
    let beforePrevious: number[] = [];
    let previous = Array.from({ length: columns + 1 }, (_, column) => column);
    for (let row = 1; row <= term.length; row++) {
        const current = [row];
        for (let column = 1; column <= columns; column++) {
            const same = term[row - 1] === word[column - 1];
            let cost = Math.min(previous[column] + 1, current[column - 1] + 1, previous[column - 1] + (same ? 0 : 1));
            if (row > 1 && column > 1 && term[row - 1] === word[column - 2] && term[row - 2] === word[column - 1]) {
                cost = Math.min(cost, beforePrevious[column - 2] + 1);
            }
            current.push(cost);
        }
        if (Math.min(...current) > limit) return Infinity;
        beforePrevious = previous;
        previous = current;
    }
    return Math.min(...previous);
}

function rankWithTypos(query: Query, course: SearchableCourse): number | null {
    const { own, translations } = prepare(course);
    let best: number | null = null;
    [own, ...translations].forEach((title, index) => {
        let total = 0;
        for (const term of query.terms) {
            if (title.spaced.includes(` ${term}`)) continue;
            const limit = allowedTypos(term);
            if (limit === 0) return;
            const typos = Math.min(...title.words.map((word) => typosTo(term, word, limit)));
            if (typos > limit) return;
            total += typos;
        }
        const value = RANK.typo + total + (index > 0 ? TRANSLATED : 0);
        if (best === null || value < best) best = value;
    });
    return best;
}

/** The courses that answer the search, the best first, then by title. Nothing for an empty one. */
export function searchCourses<T extends SearchableCourse>(courses: readonly T[], search: string, limit = Infinity): T[] {
    const text = normalize(search);
    if (!text) return [];
    const query: Query = { text, terms: text.split(' '), letters: text.replace(/ /g, '') };

    const collect = (rankOf: (query: Query, course: T) => number | null) => {
        const found: { course: T; rank: number }[] = [];
        for (const course of courses) {
            const value = rankOf(query, course);
            if (value !== null) found.push({ course, rank: value });
        }
        return found;
    };

    let found = collect(rank);
    if (found.length === 0) found = collect(rankWithTypos);

    return found
        .sort((a, b) => {
            if (a.rank !== b.rank) return a.rank - b.rank;
            const [left, right] = [prepare(a.course).own.text, prepare(b.course).own.text];
            return left < right ? -1 : left > right ? 1 : a.course.id - b.course.id;
        })
        .slice(0, limit)
        .map(({ course }) => course);
}
