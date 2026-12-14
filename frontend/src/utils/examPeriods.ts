import type { Exam, ExamPeriod } from '@/types/entities';

/**
 * The exam periods of an academic year, in the order they happen. Mirrors
 * App\Constants\ExamPeriod in the backend, which has the final say: this copy only decides what
 * the start dialog offers.
 */
export const EXAM_PERIODS: readonly ExamPeriod[] = ['january', 'june', 'august'];

/**
 * When a reconstruction for each period may be started, mirroring App\Constants\ExamPeriod::startsOn().
 * January opens on 1 October (start of semester 1) and June opens on 1 March (after January exams
 * are over and semester 2 is underway) so midterms and early exams during the year can be started.
 */
const STARTS: Record<ExamPeriod, { yearOffset: number; month: number; day: number }> = {
    january: { yearOffset: -1, month: 10, day: 1 },
    june: { yearOffset: 0, month: 3, day: 1 },
    august: { yearOffset: 0, month: 8, day: 1 },
};

/**
 * When the actual exam block begins, used for the homepage "Did you just take one of these exams?"
 * prompt so it stays quiet during lecture weeks even though reconstructions may be started earlier.
 */
const PROMPT_STARTS: Record<ExamPeriod, { yearOffset: number; month: number; day: number }> = {
    january: { yearOffset: -1, month: 12, day: 15 },
    june: { yearOffset: 0, month: 5, day: 20 },
    august: { yearOffset: 0, month: 8, day: 10 },
};

/** "2025 - 2026" gives 2026, the calendar year every exam period of that academic year falls in. */
export function examCalendarYear(academicYear: string): number {
    return Number(academicYear.slice(-4));
}

export function formatAcademicYear(startYear: number): string {
    return `${startYear} - ${startYear + 1}`;
}

/**
 * The academic year that new exam reconstructions belong to, rolling over on 1 October
 * (matching App\Constants\ExamPeriod::currentAcademicYear()).
 * Keeps August/September resits open through 30 September before switching to the new year.
 */
export function currentExamAcademicYear(now = new Date()): string {
    const year = now.getFullYear();
    // JS Date months are 0-indexed: 9 is October.
    const startYear = now.getMonth() >= 9 ? year : year - 1;
    return formatAcademicYear(startYear);
}

/** Roughly when each period is over, the same way; App\Constants\ExamPeriod::endsOn(). */
const ENDS: Record<ExamPeriod, { yearOffset: number; month: number; day: number }> = {
    january: { yearOffset: 0, month: 2, day: 7 },
    june: { yearOffset: 0, month: 7, day: 7 },
    august: { yearOffset: 0, month: 9, day: 15 },
};

function periodDate(when: { yearOffset: number; month: number; day: number }, academicYear: string): Date {
    return new Date(examCalendarYear(academicYear) + when.yearOffset, when.month - 1, when.day);
}

/**
 * The exam period running right now, from its exam block start up to its end date, or null between
 * exam blocks. Used for the homepage prompt and defaulting the active period.
 */
export function currentExamPeriod(now = new Date()): { period: ExamPeriod; academicYear: string } | null {
    // January's exams of "2025 - 2026" start in December 2025, so try both academic years.
    for (const startYear of [now.getFullYear() - 1, now.getFullYear()]) {
        const academicYear = formatAcademicYear(startYear);
        for (const period of EXAM_PERIODS) {
            if (now >= periodDate(PROMPT_STARTS[period], academicYear) && now < periodDate(ENDS[period], academicYear)) {
                return { period, academicYear };
            }
        }
    }

    return null;
}

export function periodHasStarted(period: ExamPeriod, academicYear: string, now = new Date()): boolean {
    return now >= periodDate(STARTS[period], academicYear);
}

/**
 * Current and past academic years offered to moderators when backfilling older reconstructions,
 * newest first, starting from currentExamAcademicYear().
 */
export function academicYearsWithExams(count: number, now = new Date()): string[] {
    const currentStart = Number(currentExamAcademicYear(now).slice(0, 4));
    const years: string[] = [];
    for (let i = 0; i < count; i++) {
        years.push(formatAcademicYear(currentStart - i));
    }

    return years;
}

/** Newest exam first: by academic year, then August before June before January. */
export function compareExamsNewestFirst(a: Exam, b: Exam): number {
    if (a.academicYear !== b.academicYear) {
        return a.academicYear < b.academicYear ? 1 : -1;
    }

    return EXAM_PERIODS.indexOf(b.period) - EXAM_PERIODS.indexOf(a.period);
}
