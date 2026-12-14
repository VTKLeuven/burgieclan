import type { Exam, ExamPeriod } from '@/types/entities';
import { examCalendarYear } from '@/utils/examPeriods';
import type { JSONContent } from '@tiptap/react';

export interface ResolvedExamReference {
    /** Matched text snippet as it appeared in the question. */
    matchedText: string;
    /** Character offsets in the scanned string (when splitting a single text string). */
    start: number;
    end: number;
    /** Target exam when resolved to a sibling exam, or null for relative-page hints like "zie hierboven". */
    targetExam: Exam | null;
    /** Optional 1-based question number if mentioned (e.g. "vraag 2", "2)", "tweede vraag", "question 3"). */
    questionNumber?: number;
    /** Optional sitting label hint when a specific date was mentioned (e.g. "13 juni 2021"). */
    dateHint?: string;
    /** 'exam' for resolved exam link, 'relative-page' for "zie hierboven"/"hieronder" when no explicit exam was named. */
    kind: 'exam' | 'relative-page';
}

export type ExamReferenceSegment =
    | { type: 'text'; text: string }
    | { type: 'ref'; ref: ResolvedExamReference };

const MIN_YEAR = 1998;
const MAX_YEAR = 2035;

const BLOCK_NODE_TYPES = new Set([
    'doc',
    'examQuestion',
    'paragraph',
    'heading',
    'bulletList',
    'orderedList',
    'listItem',
    'blockquote',
    'codeBlock',
]);

/**
 * Extracts plain text from a TipTap JSON node (such as an `examQuestion` or whole `doc`).
 * Includes an `examQuestion`'s `title` attribute when present, and skips math/images so formula
 * numbers never trigger false-positive year matches.
 */
export function extractPlainText(node: JSONContent | null | undefined): string {
    if (!node) {
        return '';
    }
    if (node.type === 'text') {
        return typeof node.text === 'string' ? node.text : '';
    }
    if (node.type === 'hardBreak') {
        return '\n';
    }
    if (node.type === 'inlineMath' || node.type === 'blockMath' || node.type === 'examImage') {
        return '';
    }

    const parts: string[] = [];
    if (node.type === 'examQuestion' && typeof node.attrs?.title === 'string') {
        const title = node.attrs.title.trim();
        if (title !== '') {
            parts.push(title);
        }
    }

    if (Array.isArray(node.content)) {
        const isInlineContainer = node.type === 'paragraph' || node.type === 'heading' || node.type === 'codeBlock';
        if (isInlineContainer) {
            const inline = node.content.map((child) => extractPlainText(child)).join('');
            if (inline !== '') {
                parts.push(inline);
            }
        } else {
            for (const child of node.content) {
                const childText = extractPlainText(child);
                if (childText !== '') {
                    parts.push(childText);
                }
            }
        }
    }

    return parts.join(BLOCK_NODE_TYPES.has(node.type ?? '') ? '\n' : '');
}

const ORDINAL_TO_NUMBER: Record<string, number> = {
    eerste: 1, '1e': 1, '1ste': 1, first: 1, '1st': 1,
    tweede: 2, '2e': 2, '2de': 2, second: 2, '2nd': 2,
    derde: 3, '3e': 3, '3de': 3, third: 3, '3rd': 3,
    vierde: 4, '4e': 4, '4de': 4, fourth: 4, '4th': 4,
    vijfde: 5, '5e': 5, '5de': 5, fifth: 5, '5th': 5,
    zesde: 6, '6e': 6, '6de': 6, sixth: 6, '6th': 6,
    zevende: 7, '7e': 7, '7de': 7, seventh: 7, '7th': 7,
    achtste: 8, '8e': 8, '8de': 8, eighth: 8, '8th': 8,
    negende: 9, '9e': 9, '9de': 9, ninth: 9, '9th': 9,
    tiende: 10, '10e': 10, '10de': 10, tenth: 10, '10th': 10,
};

const URL_PATTERN = /https?:\/\/\S+/gi;

/** Strong reference cue words indicating the surrounding clause refers to another exam/question. */
const STRONG_CUE_PATTERN = /\b(?:zie|kijk|zelfde|dezelfde|hetzelfde|gelijk|gelijkaardig|gelijkaardige|identiek|identieke|idem|zoals|herhaling|herhaald|analoog|vergelijkbaar|vergelijkbare|vglijkbaar|soortgelijk|soortgelijke|kopie|copy(?:-?paste)?|letterlijk|exact|exacte|bijna|vrijwel|ongeveer|see|refer|same|similar|identical|repeated|like|opnieuw|again)\b|=>|->|(?:\(|^|\s)=/i;

/** Broader cue words including exam/question nouns (for explicit dates, academic years, relative years). */
const GENERAL_CUE_PATTERN = /\b(?:zie|kijk|zelfde|dezelfde|hetzelfde|gelijk|gelijkaardig|gelijkaardige|identiek|identieke|idem|zoals|herhaling|herhaald|analoog|vergelijkbaar|vergelijkbare|vglijkbaar|soortgelijk|soortgelijke|kopie|copy(?:-?paste)?|letterlijk|exact|exacte|examen|examens|examenvraag|examenvragen|voorbeeldexamen|vraag|vragen|oefening|oefeningen|see|refer|same|similar|identical|repeated|exam|exams|question|questions|exercise|exercises|q\d+|task|case)\b|=>|->|(?:\(|^|\s)=/i;

/** Preceding/local markers that indicate a date belongs to a news article, law, wiki signature, or lecture. */
const NEGATIVE_DATE_BEFORE = /(?:wet(?:\s+van)?|kb(?:\s+van)?|richtlijn|verordening|decree|directive|artikel|de\s+tijd|gisteren|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag|monday|tuesday|wednesday|thursday|friday|saturday|sunday|ontploffing|gasleiding|college\s+van|visie\s+van|lanceerde|overleden|opgericht|\(talk\)|\d{1,2}:\d{2},?)\s*(?:\([^)]*)?$/i;

const NEGATIVE_DATE_AFTER = /^\s*\((?:CET|CEST|UTC|GMT)\)/i;

/** Negative markers around a standalone 4-digit year (units, physics, history, papers, legislation). */
const NEGATIVE_YEAR_BEFORE = /(?:euro|jpeg|isscc|ieee|ce|iso|rfc|wet(?:\s+van)?|wetsaanpassing|kb(?:\s+van)?|verordening|richtlijn|decree|directive|cursus|course|begroting|budget|sinds|since|vanaf|tegen|during|between|tussen|spain\s+in|belgi[ëe]\s+in|vub\s+in|publication\s+year|manual\s+from|drive\s+van|paper|jaartal\s*\(?|dit\s+jaar\s*\(?|uit\s+de\s+oplossingenbundel(?:\s*\([^)]*\))?|studentencursus\)?|,\s*[A-Z][a-z]+)\s*$/i;

const NEGATIVE_YEAR_AFTER = /^\s*(?:lumen|mhz|ghz|khz|hz|bar|uur|hours?|km|mm|cm|m\b|kg|g\b|v\b|mv|kv|w\b|kw|mw|a\b|ma|ohm|Ω|%|::|:|\^|onwards|fall\b|spring\b|werd\b|was\s+dit\s+examen|ziet\b|en\s+erna)/i;

interface Span {
    start: number;
    end: number;
}

interface CandidateMatch {
    start: number;
    end: number;
    year: number;
    period: ExamPeriod | null;
    dateHint?: string;
    questionNumber?: number;
    allowFirstSittingFallback?: boolean;
    priority: number;
}

function findUrlSpans(text: string): Span[] {
    const spans: Span[] = [];
    URL_PATTERN.lastIndex = 0;
    for (let match = URL_PATTERN.exec(text); match !== null; match = URL_PATTERN.exec(text)) {
        spans.push({ start: match.index, end: match.index + match[0].length });
    }
    return spans;
}

function overlapsAny(start: number, end: number, spans: Span[]): boolean {
    return spans.some((span) => start < span.end && end > span.start);
}

/** Returns the local clause window around [start, end] without crossing hard sentence boundaries. */
function localClauseBefore(text: string, start: number, maxChars: number): string {
    const raw = text.slice(Math.max(0, start - maxChars), start);
    const boundary = Math.max(raw.lastIndexOf('\n'), raw.lastIndexOf('. '), raw.lastIndexOf('? '), raw.lastIndexOf('! '));
    return boundary >= 0 ? raw.slice(boundary + 1) : raw;
}

function localClauseAfter(text: string, end: number, maxChars: number): string {
    const raw = text.slice(end, Math.min(text.length, end + maxChars));
    const matches = [raw.indexOf('\n'), raw.indexOf('. '), raw.indexOf('? '), raw.indexOf('! ')].filter((i) => i >= 0);
    if (matches.length === 0) {
        return raw;
    }
    return raw.slice(0, Math.min(...matches));
}

function mapMonthToken(
    token: string,
    day: number | null,
    hasStrongCue: boolean,
): { period: ExamPeriod; borderline: boolean } | null {
    const normalized = token.toLowerCase().replace(/\.$/, '');
    if (normalized === 'jan' || normalized === 'januari' || normalized === 'january') {
        return { period: 'january', borderline: false };
    }
    if (normalized === 'jun' || normalized === 'juni' || normalized === 'june') {
        return { period: 'june', borderline: false };
    }
    if (normalized === 'aug' || normalized === 'augustus' || normalized === 'august'
        || normalized === 'sep' || normalized === 'sept' || normalized === 'september') {
        return { period: 'august', borderline: false };
    }
    if (normalized === 'feb' || normalized === 'februari' || normalized === 'february') {
        if (day !== null && (day <= 10 || hasStrongCue)) {
            return { period: 'january', borderline: true };
        }
        return null;
    }
    if (normalized === 'mei' || normalized === 'may') {
        if (day !== null && day >= 15) {
            return { period: 'june', borderline: true };
        }
        return null;
    }
    if (normalized === 'jul' || normalized === 'juli' || normalized === 'july') {
        if (day !== null && day <= 10) {
            return { period: 'june', borderline: true };
        }
        return null;
    }
    return null;
}

function mapNumericMonth(month: number, day: number): ExamPeriod | null {
    if (month === 1 || (month === 2 && day <= 10)) {
        return 'january';
    }
    if (month === 6 || (month === 5 && day >= 15) || (month === 7 && day <= 10)) {
        return 'june';
    }
    if (month === 8 || (month === 9 && day <= 20)) {
        return 'august';
    }
    return null;
}

function resolveYearFromToken(fourDigit: string | undefined, twoDigit: string | undefined): number | null {
    if (fourDigit) {
        const y = Number.parseInt(fourDigit, 10);
        return y >= MIN_YEAR && y <= MAX_YEAR ? y : null;
    }
    if (twoDigit) {
        const short = Number.parseInt(twoDigit, 10);
        const y = short >= 98 ? 1900 + short : 2000 + short;
        return y >= MIN_YEAR && y <= MAX_YEAR ? y : null;
    }
    return null;
}

function resolveExamTarget(
    year: number,
    period: ExamPeriod | null,
    siblingExams: Exam[],
    currentExam?: Exam | null,
    allowFirstSittingFallback = false,
): Exam | null {
    const candidates = siblingExams.filter(
        (exam) => exam.id !== currentExam?.id && examCalendarYear(exam.academicYear) === year,
    );
    if (candidates.length === 0) {
        return null;
    }

    if (period !== null) {
        const exact = candidates.find((exam) => exam.period === period);
        if (exact) {
            return exact;
        }
        if (allowFirstSittingFallback && period === 'january') {
            return candidates.find((exam) => exam.period === 'june') ?? null;
        }
        return null;
    }

    if (candidates.length === 1) {
        return candidates[0];
    }

    if (currentExam) {
        const samePeriod = candidates.find((exam) => exam.period === currentExam.period);
        if (samePeriod) {
            return samePeriod;
        }
    }

    return (
        candidates.find((exam) => exam.period === 'june')
        ?? candidates.find((exam) => exam.period === 'january')
        ?? candidates[0]
    );
}

/**
 * Looks immediately before or after a matched date/year span for a question number (e.g.
 * "vraag 2 van", "tweede vraag van", "2)", "Q3", ", question 3", "(1)") and returns the
 * parsed 1-based question number along with the widened span to highlight/link.
 */
function attachAdjacentQuestionNumber(
    text: string,
    start: number,
    end: number,
    occupiedSpans: Span[],
): { start: number; end: number; questionNumber?: number } {
    const lookBehindStart = Math.max(0, start - 55);
    const before = text.slice(lookBehindStart, start);

    // Connectors allowed between a preceding question label and the date/year token.
    const connector = String.raw`(?:[\s,;:\-–—']+(?:van|of|from|feom|uit|in|for|op|to|het|de|the|exam(?:en|ens)?|voorbeeldexamen|sample\s+exam|oplossing)\b)*[\s,;:\-–—']+`;

    const beforePatterns: Array<{ re: RegExp; kind: 'num' | 'ord' }> = [
        {
            re: new RegExp(
                String.raw`\b(?:(?:theorie|theory)\s+)?(?:vraag|vragen|oefening|question|exercise|task|case)\s*#?\s*(\d{1,2})(?:\.[A-Za-z])?${connector}$`,
                'i',
            ),
            kind: 'num',
        },
        {
            re: new RegExp(String.raw`\bq\s*#?(\d{1,2})\b${connector}$`, 'i'),
            kind: 'num',
        },
        {
            re: new RegExp(
                String.raw`\b(eerste|tweede|derde|vierde|vijfde|zesde|zevende|achtste|negende|tiende|1e|1ste|2e|2de|3e|3de|4e|4de|5e|5de|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|1st|2nd|3rd|[4-9]th)\s+(?:vraag|oefening|question|exercise)\b${connector}$`,
                'i',
            ),
            kind: 'ord',
        },
        // Bare "2) Jan 2023" immediately before the date/period (no words in between).
        {
            re: /(?:^|[\s(])(\d{1,2})\)\s+$/,
            kind: 'num',
        },
    ];

    for (const { re, kind } of beforePatterns) {
        const match = re.exec(before);
        if (!match) {
            continue;
        }
        const parsed = kind === 'num'
            ? Number.parseInt(match[1], 10)
            : ORDINAL_TO_NUMBER[match[1].toLowerCase()];
        if (!parsed || parsed < 1 || parsed > 40) {
            continue;
        }
        let matchOffset = match.index;
        // For the bare `2)` pattern, don't include a leading space or `(` in the link span.
        if (match[0].startsWith(' ') || match[0].startsWith('(')) {
            matchOffset += 1;
        }
        const newStart = lookBehindStart + matchOffset;
        if (!overlapsAny(newStart, start, occupiedSpans)) {
            return { start: newStart, end, questionNumber: parsed };
        }
        return { start, end, questionNumber: parsed };
    }

    const lookAheadEnd = Math.min(text.length, end + 45);
    const after = text.slice(end, lookAheadEnd);

    // Optional sitting time / period suffix between date and trailing question label (e.g. "14/6/2018 8:30: question 2").
    const afterPrefix = String.raw`^(?:\s*(?:\d{1,2}[:u]\d{2}|am|pm|nm|vm|morning|afternoon|voormiddag|namiddag)\b)?(?:\s*[,:\-–—]\s*|\s+)`;
    const afterPatterns: RegExp[] = [
        new RegExp(
            String.raw`${afterPrefix}(?:(?:theorie|theory)\s+)?(?:vraag|oefening|question|exercise|task)\s*#?\s*(?:\((\d{1,2})\)|(\d{1,2}))`,
            'i',
        ),
        new RegExp(String.raw`${afterPrefix}q\s*#?(\d{1,2})\b`, 'i'),
        // "June 2014 (1)" / "14/06/2017 (1)" — avoid points/percent like "(30%)" or "(4pt)".
        /^\s*\((\d{1,2})\)(?!\s*(?:%|pt|p\b|punten|points))/i,
    ];

    for (const re of afterPatterns) {
        const match = re.exec(after);
        if (!match) {
            continue;
        }
        const parsed = Number.parseInt(match[1] ?? match[2], 10);
        if (!parsed || parsed < 1 || parsed > 40) {
            continue;
        }
        const newEnd = end + match[0].length;
        if (!overlapsAny(end, newEnd, occupiedSpans)) {
            return { start, end: newEnd, questionNumber: parsed };
        }
        return { start, end, questionNumber: parsed };
    }

    return { start, end };
}

/**
 * Scans `text` for cross-exam references (Dutch & English dates, periods, academic years,
 * contextual years, relative years, and relative wiki-page hints) and resolves them against
 * `siblingExams`.
 */
export function findExamReferences(
    text: string,
    siblingExams: Exam[],
    currentExam?: Exam | null,
): ResolvedExamReference[] {
    if (!text || text.trim() === '') {
        return [];
    }

    const urlSpans = findUrlSpans(text);
    const candidates: CandidateMatch[] = [];
    const occupied: Span[] = [];
    /**
     * Explicit period/date spans parsed even if no sibling exam existed for that period, so
     * standalone-year matching never steals the year out of e.g. "June 2015" and mis-links it
     * to a January 2015 exam.
     */
    const parsedExplicitDateSpans: Span[] = [];

    const addCandidate = (candidate: CandidateMatch, reserveExplicitPeriod = false) => {
        if (overlapsAny(candidate.start, candidate.end, urlSpans)) {
            return;
        }
        if (overlapsAny(candidate.start, candidate.end, occupied)) {
            return;
        }
        if (reserveExplicitPeriod) {
            parsedExplicitDateSpans.push({ start: candidate.start, end: candidate.end });
        }
        const target = resolveExamTarget(
            candidate.year,
            candidate.period,
            siblingExams,
            currentExam,
            candidate.allowFirstSittingFallback,
        );
        if (!target) {
            return;
        }
        candidates.push(candidate);
        occupied.push({ start: candidate.start, end: candidate.end });
    };

    const isShortText = text.trim().length <= 60;

    // 1. Period keywords + year: "1e zit 2021", "2e zit 2022", "herexamen 2023", "resit '22", or reversed "2022 2e zit".
    const periodForwardRe = /\b((?:1e|1ste|eerste)\s*zit|(?:2e|2de|tweede)\s*zit|herexamen|resit)\s+(?:van\s+|in\s+|of\s+)?(?:'?((?:199\d|20[0-3]\d))|'([0-3]\d))\b/gi;
    for (let m = periodForwardRe.exec(text); m !== null; m = periodForwardRe.exec(text)) {
        const year = resolveYearFromToken(m[2], m[3]);
        if (year === null) continue;
        const token = m[1].toLowerCase();
        const isFirstSitting = token.startsWith('1') || token.startsWith('eerste');
        addCandidate({
            start: m.index,
            end: m.index + m[0].length,
            year,
            period: isFirstSitting ? 'january' : 'august',
            allowFirstSittingFallback: isFirstSitting,
            priority: 1,
        }, true);
    }

    const periodReverseRe = /\b(199\d|20[0-3]\d)\s+((?:1e|1ste|eerste)\s*zit|(?:2e|2de|tweede)\s*zit|herexamen|resit)\b/gi;
    for (let m = periodReverseRe.exec(text); m !== null; m = periodReverseRe.exec(text)) {
        const year = resolveYearFromToken(m[1], undefined);
        if (year === null) continue;
        const token = m[2].toLowerCase();
        const isFirstSitting = token.startsWith('1') || token.startsWith('eerste');
        addCandidate({
            start: m.index,
            end: m.index + m[0].length,
            year,
            period: isFirstSitting ? 'january' : 'august',
            allowFirstSittingFallback: isFirstSitting,
            priority: 1,
        }, true);
    }

    // 2a. Day + Month + Year OR Month + Year (European/Dutch & English):
    // e.g. "13 juni 2021", "22juni 2012", "03 June 2021", "25th Jan 2022", "Jan 2023", "juni '22", "12 jan 09", "Jan 22".
    const dmyRe = /\b(?:(\d{1,2})(?:st|nd|rd|th|e|de|ste)?\s*)?(jan(?:uari|uary)?|feb(?:ruari|ruary)?|mei|may|jun[ei]?|jul[iy]?|aug(?:ustus|ust)?|sept?(?:ember)?)\.?\s*(?:'(9[89]|[0-3]\d)|(199\d|20[0-3]\d)|(\d{2}))\b/gi;
    for (let m = dmyRe.exec(text); m !== null; m = dmyRe.exec(text)) {
        const day = m[1] ? Number.parseInt(m[1], 10) : null;
        if (day !== null && (day < 1 || day > 31)) continue;
        const apostropheTwoDigit = m[3];
        const fourDigit = m[4];
        const bareTwoDigit = m[5];

        const before = localClauseBefore(text, m.index, 95);
        const after = localClauseAfter(text, m.index + m[0].length, 50);
        if (NEGATIVE_DATE_BEFORE.test(before) || NEGATIVE_DATE_AFTER.test(after)) {
            continue;
        }

        const clause = `${before} ${after}`;
        const hasStrongCue = STRONG_CUE_PATTERN.test(clause);
        const hasCue = hasStrongCue || GENERAL_CUE_PATTERN.test(clause);

        // Bare 2-digit year without apostrophe and without day (e.g. "Jan 22", "juni 24"):
        // could be a day ("Jan 22") unless clearly a reference cue!
        if (bareTwoDigit && day === null && !hasStrongCue) {
            continue;
        }
        // Avoid misreading "June 13 2022" as "June 13" (bare two-digit year 2013):
        if (bareTwoDigit && /^\s*(?:,?\s*(?:199\d|20[0-3]\d)|st|nd|rd|th)\b/i.test(text.slice(m.index + m[0].length))) {
            continue;
        }

        const year = resolveYearFromToken(fourDigit, apostropheTwoDigit ?? bareTwoDigit);
        if (year === null) continue;

        const mapped = mapMonthToken(m[2], day, hasStrongCue);
        if (!mapped) continue;

        if (mapped.borderline && !hasCue) {
            continue;
        }
        if (!mapped.borderline && !hasCue && !isShortText) {
            continue;
        }

        addCandidate({
            start: m.index,
            end: m.index + m[0].length,
            year,
            period: mapped.period,
            dateHint: day !== null ? m[0].trim() : undefined,
            priority: 2,
        }, true);
    }

    // 2b. English Month + Day + Year: e.g. "June 13 2022", "June 11, 2020", "June 13th 2025", "January 25 2019".
    const mdyRe = /\b(jan(?:uari|uary)?|feb(?:ruari|ruary)?|mei|may|jun[ei]?|jul[iy]?|aug(?:ustus|ust)?|sept?(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(199\d|20[0-3]\d)\b/gi;
    for (let m = mdyRe.exec(text); m !== null; m = mdyRe.exec(text)) {
        const day = Number.parseInt(m[2], 10);
        if (day < 1 || day > 31) continue;
        const year = resolveYearFromToken(m[3], undefined);
        if (year === null) continue;

        const before = localClauseBefore(text, m.index, 95);
        const after = localClauseAfter(text, m.index + m[0].length, 50);
        if (NEGATIVE_DATE_BEFORE.test(before) || NEGATIVE_DATE_AFTER.test(after)) {
            continue;
        }

        const clause = `${before} ${after}`;
        const hasStrongCue = STRONG_CUE_PATTERN.test(clause);
        const hasCue = hasStrongCue || GENERAL_CUE_PATTERN.test(clause);
        const mapped = mapMonthToken(m[1], day, hasStrongCue);
        if (!mapped) continue;
        if ((mapped.borderline && !hasCue) || (!hasCue && !isShortText)) {
            continue;
        }

        addCandidate({
            start: m.index,
            end: m.index + m[0].length,
            year,
            period: mapped.period,
            dateHint: m[0].trim(),
            priority: 2,
        }, true);
    }

    // 3. Numeric dates: "25/01/2023", "14/6/2018", "17-06-2011", "20/06 2022", "2/09/2013".
    const numDateRe = /\b(\d{1,2})[/.-](\d{1,2})(?:[/.-]|\s+)(199\d|20[0-3]\d)\b/g;
    for (let m = numDateRe.exec(text); m !== null; m = numDateRe.exec(text)) {
        const day = Number.parseInt(m[1], 10);
        const month = Number.parseInt(m[2], 10);
        const year = resolveYearFromToken(m[3], undefined);
        if (day < 1 || day > 31 || year === null) continue;
        const period = mapNumericMonth(month, day);
        if (!period) continue;

        const before = localClauseBefore(text, m.index, 95);
        const after = localClauseAfter(text, m.index + m[0].length, 50);
        if (NEGATIVE_DATE_BEFORE.test(before) || NEGATIVE_DATE_AFTER.test(after)) {
            continue;
        }
        // Skip filename-embedded dates like "exam 12-01-2026.jpg".
        if (/^\.[a-z0-9]{2,4}\b/i.test(text.slice(m.index + m[0].length))) {
            continue;
        }

        const clause = `${before} ${after}`;
        if (!GENERAL_CUE_PATTERN.test(clause) && !isShortText) {
            continue;
        }

        addCandidate({
            start: m.index,
            end: m.index + m[0].length,
            year,
            period,
            dateHint: m[0].trim(),
            priority: 3,
        }, true);
    }

    // 4. Academic years: "2018-2019", "2018 - 2019", "2021/2022" (consecutive years only, cue required).
    const acadYearRe = /\b(199\d|20[0-3]\d)\s*[-/]\s*(199\d|20[0-3]\d)\b/g;
    for (let m = acadYearRe.exec(text); m !== null; m = acadYearRe.exec(text)) {
        const y1 = Number.parseInt(m[1], 10);
        const y2 = Number.parseInt(m[2], 10);
        if (y2 !== y1 + 1 || y2 < MIN_YEAR || y2 > MAX_YEAR) {
            continue;
        }
        const before = localClauseBefore(text, m.index, 80);
        const after = localClauseAfter(text, m.index + m[0].length, 45);
        if (NEGATIVE_YEAR_BEFORE.test(before) || NEGATIVE_YEAR_AFTER.test(after)) {
            continue;
        }
        const clause = `${before} ${after}`;
        const isCurrentAcademicYear = currentExam ? examCalendarYear(currentExam.academicYear) === y2 : false;
        const hasCue = isCurrentAcademicYear
            ? STRONG_CUE_PATTERN.test(clause)
            : (GENERAL_CUE_PATTERN.test(clause)
                || /\b(?:from|uit|van)\s+(?:het\s+)?(?:examen|exam|vraag|vragen|question|questions|oefening)\b/i.test(before));
        if (!hasCue) {
            continue;
        }

        addCandidate({
            start: m.index,
            end: m.index + m[0].length,
            year: y2,
            period: null,
            priority: 4,
        }, true);
    }

    // 5. Standalone 4-digit years ("zelfde als 2024", "same as 2023", "zie 2022", "examen 2017", "Q3 2025", "uit 2021").
    const standaloneYearRe = /\b(199[89]|20[0-3]\d)\b/g;
    // Allow chained second year in e.g. "hetzelfde als 2018 & 2019" / "zie 2022 en 2023".
    const matchedYearEnds: number[] = [];

    for (let m = standaloneYearRe.exec(text); m !== null; m = standaloneYearRe.exec(text)) {
        const start = m.index;
        const end = start + m[0].length;
        if (
            overlapsAny(start, end, urlSpans)
            || overlapsAny(start, end, occupied)
            || overlapsAny(start, end, parsedExplicitDateSpans)
        ) {
            continue;
        }

        const year = Number.parseInt(m[1], 10);
        const before = localClauseBefore(text, start, 70);
        const after = localClauseAfter(text, end, 40);

        if (NEGATIVE_YEAR_BEFORE.test(before) || NEGATIVE_YEAR_AFTER.test(after)) {
            continue;
        }
        // Skip numbers adjacent to arithmetic/equation markers or currency/decimal/code.
        const charBefore = start > 0 ? text[start - 1] : '';
        const charAfter = end < text.length ? text[end] : '';
        if (charBefore === '.' || charBefore === ',' || charAfter === '.' && /\d/.test(text[end + 1] ?? '')) {
            continue;
        }
        if (/[:=+\-*/^]\s*$/.test(before) && !/(?:=>|->|\(\s*=)\s*$/.test(before)) {
            continue;
        }
        // Skip "in 2014 werd..." / "van 1990 tot 2010" / "op 2020" ranges.
        if (/\b(?:tot|to|until|t\.e\.m\.)\s*$/i.test(before) || /^\s*(?:tot|to|until)\s+\d{4}/i.test(after)) {
            continue;
        }
        // Skip filenames like "2014-01-22.pdf" or "Oplossing examen 2010.pdf" is OK only if strong cue!
        if (/^[-/]\d{1,2}[-/]\d{1,2}/.test(after)) {
            continue;
        }

        const isChainedAfterMatchedYear = matchedYearEnds.some((prevEnd) => {
            if (prevEnd > start || start - prevEnd > 10) return false;
            return /^\s*(?:&|en|and|\/|,)\s*$/i.test(text.slice(prevEnd, start));
        });

        const hasPrecedingStrongRef = STRONG_CUE_PATTERN.test(before);
        const hasImmediateExamNounBefore = /\b(?:exam(?:en|ens|envraag|envragen)?|voorbeeldexamen|sample\s+exam|meerkeuzevragen|vragen|vraag(?:\s*#?\d{1,2})?|oefening(?:en)?(?:\s*#?\d{1,2})?|question(?:\s*#?\d{1,2})?|questions|exercise(?:\s*#?\d{1,2})?|q\s*#?\d{1,2})\s+(?:(?:van|uit|from|feom|of|in|op|aan|met|bij|die|de|het|the|pdf)\s+){0,3}$/i.test(before);
        const hasImmediateExamNounAfter = /^\s+(?:exam(?:en|ens)?|in\s+class\s+exam|exercise|oefening|vraag|question)\b/i.test(after);
        const hasShortFromBefore = /(?:^|[(,]\s*)\b(?:uit|from)\s+$/i.test(before);

        // Guard against prose like "In 2017 the extra questions were..." or "in 2014 werd Python...".
        const isNarrativeInYear = /\bin\s+$/i.test(before) && !hasPrecedingStrongRef && !hasImmediateExamNounBefore && !hasImmediateExamNounAfter;

        if (
            !isNarrativeInYear
            && (isChainedAfterMatchedYear || hasPrecedingStrongRef || hasImmediateExamNounBefore || hasImmediateExamNounAfter || hasShortFromBefore)
        ) {
            const countBefore = candidates.length;
            addCandidate({
                start,
                end,
                year,
                period: null,
                priority: 5,
            });
            if (candidates.length > countBefore) {
                matchedYearEnds.push(end);
            }
        }
    }

    // 6. Relative year: "vorig jaar", "vorige jaar", "previous year", "last year" (needs currentExam + cue).
    if (currentExam) {
        const currentCalYear = examCalendarYear(currentExam.academicYear);
        if (Number.isFinite(currentCalYear) && currentCalYear > MIN_YEAR) {
            const relYearRe = /\b(vorig(?:e)?\s+jaar|previous\s+year|last\s+year)\b/gi;
            const negativeRelYear = /\b(?:cursus|course|geproduceerd|produced|sold|worth|prices?|spike|ik\s+heb|stuks)\b/i;

            for (let m = relYearRe.exec(text); m !== null; m = relYearRe.exec(text)) {
                const start = m.index;
                const end = start + m[0].length;
                const before = localClauseBefore(text, start, 65);
                const after = localClauseAfter(text, end, 45);
                const clause = `${before} ${after}`;

                if (negativeRelYear.test(clause)) {
                    continue;
                }
                if (!GENERAL_CUE_PATTERN.test(clause)) {
                    continue;
                }

                addCandidate({
                    start,
                    end,
                    year: currentCalYear - 1,
                    period: null,
                    priority: 6,
                });
            }
        }
    }

    // Resolve final spans (attaching adjacent question numbers) and deduplicate by targetExam.id + questionNumber.
    candidates.sort((a, b) => a.start - b.start);

    const resolved: ResolvedExamReference[] = [];
    const seenKeys = new Set<string>();
    const finalizedSpans: Span[] = [];

    for (const candidate of candidates) {
        const targetExam = resolveExamTarget(
            candidate.year,
            candidate.period,
            siblingExams,
            currentExam,
            candidate.allowFirstSittingFallback,
        );
        if (!targetExam) {
            continue;
        }

        const otherSpans = [
            ...urlSpans,
            ...finalizedSpans,
            ...candidates
                .filter((other) => other !== candidate)
                .map((other) => ({ start: other.start, end: other.end })),
        ];

        const { start, end, questionNumber } = attachAdjacentQuestionNumber(
            text,
            candidate.start,
            candidate.end,
            otherSpans,
        );

        const dedupKey = `${targetExam.id}:${questionNumber ?? ''}`;
        if (seenKeys.has(dedupKey)) {
            continue;
        }
        seenKeys.add(dedupKey);
        finalizedSpans.push({ start, end });

        resolved.push({
            matchedText: text.slice(start, end),
            start,
            end,
            targetExam,
            ...(questionNumber !== undefined ? { questionNumber } : {}),
            ...(candidate.dateHint ? { dateHint: candidate.dateHint } : {}),
            kind: 'exam',
        });
    }

    if (resolved.length > 0) {
        return resolved.sort((a, b) => a.start - b.start);
    }

    // 7. Relative wiki-page cues ("zie hierboven", "zelfde als hierboven", etc.) ONLY when no explicit exam matched.
    const relativePagePatterns: RegExp[] = [
        /\bzie\s+(?:de\s+)?(?:examenvra(?:ag|gen)\s+|vra(?:ag|gen)\s+|oefening(?:en)?\s+)?hier(?:boven|onder)\b/i,
        /\b(?:de|het)?zelfde\s+(?:[\w-]+\s+){0,3}als\s+(?:(?:die\s+)?van\s+)?hier(?:boven|onder)\b/i,
        /\b(?:die|dat)\s+hier(?:boven|onder)\s+(?:al\s+|ergens\s+)?staat\b/i,
        /\b(?:vraag|oefening)(?:\s+(?:\d{1,2}|een|twee|drie|vier|vijf|zes|zeven|acht|negen|tien))?\s+van\s+hier(?:boven|onder)\b/i,
        /\bals\s+hier(?:boven|onder)\b/i,
        /\bsame\s+(?:[\w-]+\s+){0,2}as\s+(?:above|below)\b/i,
    ];

    for (const pattern of relativePagePatterns) {
        const match = pattern.exec(text);
        if (!match) {
            continue;
        }
        const start = match.index;
        const end = start + match[0].length;
        if (overlapsAny(start, end, urlSpans)) {
            continue;
        }
        const before = localClauseBefore(text, start, 35);
        // Skip negated references like "niet dezelfde vraag als hieronder" or "heeft niets met ... van hierboven".
        if (/\b(?:niet|niets|not|no)\b/i.test(before)) {
            continue;
        }
        return [
            {
                matchedText: text.slice(start, end),
                start,
                end,
                targetExam: null,
                kind: 'relative-page',
            },
        ];
    }

    return [];
}

/**
 * Splits a plain string into alternating text and resolved-reference segments so UI components
 * can render inline clickable exam links without touching surrounding text.
 */
export function splitTextWithExamReferences(
    text: string,
    siblingExams: Exam[],
    currentExam?: Exam | null,
): ExamReferenceSegment[] {
    if (!text) {
        return [];
    }
    const refs = findExamReferences(text, siblingExams, currentExam);
    if (refs.length === 0) {
        return [{ type: 'text', text }];
    }

    const segments: ExamReferenceSegment[] = [];
    let cursor = 0;

    for (const ref of refs) {
        if (ref.start < cursor || ref.end <= ref.start) {
            continue;
        }
        if (ref.start > cursor) {
            segments.push({ type: 'text', text: text.slice(cursor, ref.start) });
        }
        segments.push({ type: 'ref', ref });
        cursor = ref.end;
    }

    if (cursor < text.length) {
        segments.push({ type: 'text', text: text.slice(cursor) });
    }

    return segments;
}
