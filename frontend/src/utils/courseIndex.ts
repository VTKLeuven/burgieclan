import type { Course } from '@/types/entities';
import { courseInitials } from '@/utils/courseLook';
import { courseTitle } from '@/utils/courseName';

/**
 * The whole curriculum as the browser keeps it (GET /api/course-index): every programme, module and
 * course, with where each course is taught, how many documents it holds and how large they are.
 * Searching, the one-page programme and the download sizes all answer from this, without a request.
 */
export interface IndexCourse extends Course {
    code: string;
    name: string;
    semesters: string[];
    professors: string[];
    documentCount: number;
    /** Bytes of every published document together. */
    size: number;
    /** Ids of the courses that teach the same under another code. */
    same: number[];
    placements: Placement[];
}

export interface IndexModule {
    id: number;
    name: string;
    elective: boolean;
    modules: IndexModule[];
    courses: IndexCourse[];
}

export interface IndexProgram {
    id: number;
    name: string;
    modules: IndexModule[];
}

/** One place a course is taught: the programme and the modules down to it. */
export interface Placement {
    program: IndexProgram;
    modules: IndexModule[];
}

interface CourseEntry {
    course: IndexCourse;
    code: string;
    /** The title shown, then the translated ones. */
    titles: SearchText[];
}

interface SearchText {
    text: string;
    words: string[];
    acronyms: string[];
}

export interface CourseIndex {
    programs: IndexProgram[];
    programById: Map<number, IndexProgram>;
    moduleById: Map<number, IndexModule>;
    courseById: Map<number, IndexCourse>;
    /** The programme a module sits in; the first one for a shared module. */
    programOfModule: Map<number, IndexProgram>;
    entries: CourseEntry[];
    moduleTexts: { module: IndexModule; text: SearchText }[];
    programTexts: { program: IndexProgram; text: SearchText }[];
}

export interface Totals {
    courses: number;
    documents: number;
    size: number;
}

/** Small words an abbreviation usually skips: "E&P" for "Elasticiteit en plasticiteit". */
const STOP_WORDS = new Set([
    'en', 'de', 'het', 'een', 'van', 'voor', 'in', 'op', 'tot', 'der', 'met', 'aan', 'bij', 'uit', 'te',
    'and', 'the', 'of', 'for', 'to', 'an', 'a', 'on', 'with',
]);

export function normalizeText(value: string | undefined | null): string {
    return (value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function searchText(value: string, abbreviation?: string): SearchText {
    const text = normalizeText(value);
    const words = text.split(/[^a-z0-9]+/).filter(Boolean);
    const main = words.filter((word) => !STOP_WORDS.has(word));
    const initials = (list: string[]) => list.map((word) => word[0]).join('');
    const acronyms = [...new Set([initials(words), initials(main), normalizeText(abbreviation)])].filter((acronym) => acronym.length > 1);

    return { text, words, acronyms };
}

type Raw = Record<string, unknown>;

const rows = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter((row): row is Raw => typeof row === 'object' && row !== null) : []);
const numbers = (value: unknown): number[] => (Array.isArray(value) ? value.filter((id): id is number => typeof id === 'number') : []);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const optionalText = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined);
const count = (value: unknown): number => (typeof value === 'number' ? value : 0);

export function convertToCourseIndex(payload: unknown): CourseIndex | null {
    if (typeof payload !== 'object' || payload === null || !Array.isArray((payload as Raw).courses)) return null;
    const data = payload as Raw;

    const courseById = new Map<number, IndexCourse>();
    for (const row of rows(data.courses)) {
        courseById.set(count(row.id), {
            id: count(row.id),
            code: text(row.code),
            name: text(row.name),
            nameNl: optionalText(row.nameNl),
            nameEn: optionalText(row.nameEn),
            language: optionalText(row.language),
            credits: typeof row.credits === 'number' ? row.credits : undefined,
            semesters: strings(row.semesters),
            professors: strings(row.professors),
            parts: strings(row.parts),
            documentCount: count(row.documents),
            size: count(row.size),
            same: numbers(row.same),
            placements: [],
        });
    }

    const moduleRows = rows(data.modules);
    const moduleById = new Map<number, IndexModule>();
    for (const row of moduleRows) {
        moduleById.set(count(row.id), {
            id: count(row.id),
            name: text(row.name),
            elective: row.elective === true,
            modules: [],
            courses: numbers(row.courses).flatMap((id) => courseById.get(id) ?? []),
        });
    }
    for (const row of moduleRows) {
        const parent = moduleById.get(count(row.id));
        if (parent) parent.modules = numbers(row.modules).flatMap((id) => moduleById.get(id) ?? []);
    }

    const programs: IndexProgram[] = rows(data.programs).map((row) => ({
        id: count(row.id),
        name: text(row.name),
        modules: numbers(row.modules).flatMap((id) => moduleById.get(id) ?? []),
    }));

    const programOfModule = new Map<number, IndexProgram>();
    const walk = (program: IndexProgram, module: IndexModule, trail: IndexModule[]) => {
        // A module that contains itself would never end.
        if (trail.includes(module)) return;
        const path = [...trail, module];
        if (!programOfModule.has(module.id)) programOfModule.set(module.id, program);
        module.courses.forEach((course) => course.placements.push({ program, modules: path }));
        module.modules.forEach((child) => walk(program, child, path));
    };
    programs.forEach((program) => program.modules.forEach((module) => walk(program, module, [])));

    return {
        programs,
        programById: new Map(programs.map((program) => [program.id, program])),
        moduleById,
        courseById,
        programOfModule,
        entries: [...courseById.values()].map((course) => {
            const titles = [courseTitle(course), course.name, course.nameNl ?? '', course.nameEn ?? ''];
            return {
                course,
                code: normalizeText(course.code),
                titles: [...new Set(titles.filter(Boolean))].map((title) => searchText(title, courseInitials(course))),
            };
        }),
        moduleTexts: [...programOfModule.keys()].flatMap((id) => {
            const found = moduleById.get(id);
            return found ? [{ module: found, text: searchText(found.name) }] : [];
        }),
        programTexts: programs.map((program) => ({ program, text: searchText(program.name) })),
    };
}

/** Courses, documents and bytes under some modules; a course taught twice in there counts once. */
export function totalsOf(modules: readonly IndexModule[], courses: readonly IndexCourse[] = []): Totals {
    const seen = new Set<IndexCourse>(courses);
    const visited = new Set<IndexModule>();
    const walk = (module: IndexModule) => {
        if (visited.has(module)) return;
        visited.add(module);
        module.courses.forEach((course) => seen.add(course));
        module.modules.forEach(walk);
    };
    modules.forEach(walk);

    const totals: Totals = { courses: seen.size, documents: 0, size: 0 };
    seen.forEach((course) => {
        totals.documents += course.documentCount;
        totals.size += course.size;
    });
    return totals;
}

/**
 * Whether `a` and `b` differ by at most `max` typing mistakes: a wrong, missing, extra or swapped
 * letter each count as one.
 */
function withinEdits(a: string, b: string, max: number): boolean {
    if (Math.abs(a.length - b.length) > max) return false;
    let beforePrevious: number[] = [];
    let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i++) {
        const current = [i];
        let best = i;
        for (let j = 1; j <= b.length; j++) {
            const same = a[i - 1] === b[j - 1];
            let cost = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (same ? 0 : 1));
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                cost = Math.min(cost, beforePrevious[j - 2] + 1);
            }
            current.push(cost);
            best = Math.min(best, cost);
        }
        if (best > max) return false;
        beforePrevious = previous;
        previous = current;
    }
    return previous[b.length] <= max;
}

/** A typo in `term`, also halfway through typing the word: "elastisi" is already "elastici…". */
function almost(term: string, words: readonly string[]): boolean {
    if (term.length < 4 || /\d/.test(term)) return false;
    const max = term.length < 7 ? 1 : 2;
    return words.some((word) => {
        if (word[0] !== term[0] && word[1] !== term[1]) return false;
        if (withinEdits(term, word, max)) return true;
        return word.length > term.length && withinEdits(term, word.slice(0, term.length), max);
    });
}

/** What one search asks for, taken apart once for all courses. */
interface Needle {
    whole: string;
    terms: string[];
    /** The letters only: "e&p" and "E. P." look for the abbreviation "ep". */
    letters: string;
}

function needleOf(query: string): Needle | null {
    const whole = normalizeText(query).trim().replace(/\s+/g, ' ');
    if (!whole) return null;
    return {
        whole,
        terms: whole.split(/[\s&/,.:;()-]+/).filter(Boolean),
        letters: whole.replace(/[^a-z0-9]/g, ''),
    };
}

/** Two or more word starts written as one: "numwis" for "Numerieke wiskunde". */
function gluedStarts(term: string, words: readonly string[], from = 0, pieces = 0): boolean {
    if (term === '') return pieces > 1;
    for (let index = from; index < words.length; index++) {
        const word = words[index];
        let length = 0;
        while (length < term.length && term[length] === word[length]) length++;
        for (; length >= 3; length--) {
            if (gluedStarts(term.slice(length), words, index + 1, pieces + 1)) return true;
        }
        if (pieces > 0 && !STOP_WORDS.has(word)) return false;
    }
    return false;
}

/** How well a title matches, lower is better; null when it does not. */
function rank(needle: Needle, target: SearchText): number | null {
    if (needle.whole.length > 1 && target.text === needle.whole) return 0;
    if (target.text.startsWith(needle.whole)) {
        // "P&O" as the title itself writes it, before every course those letters could stand for.
        if (/[^a-z0-9 ]/.test(needle.whole)) return 0.2;
        return needle.whole.length > 1 ? 1 : 2;
    }
    if (needle.letters.length > 1 && target.acronyms.some((acronym) => acronym === needle.letters)) return 1;
    if (needle.terms.length === 0) return null;
    // "e&p" is an abbreviation; that some words start with an e and a p says nothing.
    if (needle.terms.length > 1 && needle.terms.every((term) => term.length === 1)) {
        return target.acronyms.some((acronym) => acronym.startsWith(needle.letters)) ? 4 : null;
    }
    if (needle.terms.every((term) => target.words.some((word) => word.startsWith(term)))) return 3;
    if (needle.letters.length > 1 && target.acronyms.some((acronym) => acronym.startsWith(needle.letters))) return 4;
    if (needle.terms.length === 1 && gluedStarts(needle.whole, target.words)) return 4;
    // One letter inside a word says nothing.
    if (needle.whole.length < 2) return null;
    if (needle.terms.every((term) => target.text.includes(term))) return 5;
    if (needle.terms.every((term) => target.words.some((word) => word.startsWith(term)) || almost(term, target.words))) return 6;
    return null;
}

function rankCourse(needle: Needle, entry: CourseEntry): number | null {
    const code = needle.letters;
    if (code.length > 2 && entry.code === code) return 0;
    let best: number | null = null;
    entry.titles.forEach((title, index) => {
        const score = rank(needle, title);
        // The title on the page wins over the same match in its translation.
        if (score !== null) best = Math.min(best ?? Infinity, score + (index === 0 ? 0 : 0.5));
    });
    if (code.length > 2 && entry.code.startsWith(code)) best = Math.min(best ?? Infinity, 1);
    else if (best === null && code.length > 2 && /\d/.test(code) && entry.code.includes(code)) best = 5;
    return best;
}

export interface CourseHit {
    course: IndexCourse;
    score: number;
    /** The matching courses that teach the same under another code; shown under this one. */
    equivalents: IndexCourse[];
    /** Taught in one of the reader's own programmes. */
    own: boolean;
}

export type CourseSort = 'relevance' | 'name' | 'documents';

/** The programmes someone is in, as far as we can tell: the starred ones, else those of their courses. */
export function ownProgramIds(
    index: CourseIndex,
    favoritePrograms: readonly { id: number }[] = [],
    favoriteCourses: readonly { id: number }[] = [],
): Set<number> {
    if (favoritePrograms.length > 0) return new Set(favoritePrograms.map((program) => program.id));

    const votes = new Map<number, number>();
    favoriteCourses.forEach(({ id }) => {
        const programs = new Set(index.courseById.get(id)?.placements.map((placement) => placement.program.id));
        programs.forEach((program) => votes.set(program, (votes.get(program) ?? 0) + 1));
    });
    // A course shared with every other master says little; the programme most of them are in does.
    const most = Math.max(0, ...votes.values());
    return new Set([...votes].filter(([, value]) => value === most && value > 1).map(([id]) => id));
}

/**
 * The courses matching `query`, each once, best match first. With `matches` (semester, credits,
 * favourites) an empty query lists everything that passes it.
 */
export function searchCourses(index: CourseIndex, query: string, options: {
    ownPrograms?: ReadonlySet<number>;
    matches?: (course: IndexCourse) => boolean;
    sort?: CourseSort;
} = {}): CourseHit[] {
    const needle = needleOf(query);
    if (!needle && !options.matches) return [];

    const own = (course: IndexCourse) => course.placements.some(({ program }) => options.ownPrograms?.has(program.id));
    const found = new Map<number, { course: IndexCourse; score: number; own: boolean }>();
    for (const entry of index.entries) {
        if (options.matches && !options.matches(entry.course)) continue;
        const score = needle ? rankCourse(needle, entry) : 0;
        if (score === null) continue;
        found.set(entry.course.id, { course: entry.course, score, own: own(entry.course) });
    }

    // Typos only count when nothing was spelled that way.
    const exact = [...found.values()].filter((hit) => hit.score < 6);
    const hits = exact.length > 0 ? exact : [...found.values()];
    const collator = new Intl.Collator('nl', { sensitivity: 'base', numeric: true });
    const byName = (a: { course: IndexCourse }, b: { course: IndexCourse }) =>
        collator.compare(courseTitle(a.course), courseTitle(b.course)) || a.course.id - b.course.id;
    const byRelevance = (a: { course: IndexCourse; score: number; own: boolean }, b: typeof a) =>
        Math.floor(a.score) - Math.floor(b.score)
        || Number(b.own) - Number(a.own)
        || a.score - b.score
        // Not by how many there are: that put "deel 2" above "deel 1" for one document more.
        || Number(b.course.documentCount > 0) - Number(a.course.documentCount > 0)
        || byName(a, b);
    hits.sort(byRelevance);

    const taken = new Set<number>();
    const kept = new Set(hits.map((hit) => hit.course.id));
    const result: CourseHit[] = [];
    for (const hit of hits) {
        if (taken.has(hit.course.id)) continue;
        taken.add(hit.course.id);
        const equivalents = hit.course.same
            .filter((id) => kept.has(id) && !taken.has(id))
            .flatMap((id) => index.courseById.get(id) ?? []);
        equivalents.forEach((course) => taken.add(course.id));
        result.push({ ...hit, equivalents });
    }

    if (options.sort === 'name') result.sort(byName);
    else if (options.sort === 'documents') {
        result.sort((a, b) => b.course.documentCount - a.course.documentCount || byName(a, b));
    }
    return result;
}

/** Programmes and modules whose name matches; typos are left to the courses. */
export function searchPrograms(index: CourseIndex, query: string, limit: number): IndexProgram[] {
    return best(index.programTexts, query, limit).map((item) => item.program);
}

export function searchModules(index: CourseIndex, query: string, limit: number): IndexModule[] {
    return best(index.moduleTexts, query, limit).map((item) => item.module);
}

function best<T extends { text: SearchText }>(items: readonly T[], query: string, limit: number): T[] {
    const needle = needleOf(query);
    if (!needle || needle.whole.length < 3) return [];
    return items
        .map((item) => ({ item, score: rank(needle, item.text) }))
        .filter((hit): hit is { item: T; score: number } => hit.score !== null && hit.score < 6)
        .sort((a, b) => a.score - b.score || a.item.text.text.localeCompare(b.item.text.text))
        .slice(0, limit)
        .map((hit) => hit.item);
}

/** The distinct programmes a course is taught in, the reader's own first. */
export function programsOf(course: IndexCourse, ownPrograms?: ReadonlySet<number>): Placement[] {
    const seen = new Set<number>();
    const placements = course.placements.filter(({ program }) => {
        if (seen.has(program.id)) return false;
        seen.add(program.id);
        return true;
    });
    return placements.sort((a, b) =>
        Number(ownPrograms?.has(b.program.id) ?? false) - Number(ownPrograms?.has(a.program.id) ?? false));
}
