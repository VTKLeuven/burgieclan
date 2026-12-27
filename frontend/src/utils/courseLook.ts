import type { Course } from '@/types/entities';
import { courseTitle } from '@/utils/courseName';

/** Words an abbreviation of a course name leaves out. */
const SMALL_WORDS = new Set(['en', 'de', 'het', 'een', 'van', 'voor', 'in', 'op', 'tot', 'der', 'met', 'aan', 'and', 'the', 'of', 'for', 'to', 'a', 'an', 'on', 'with', 'deel', 'part']);

/** Twelve colours, --color-course-1 to -12 in globals.css, lighter in dark mode. */
const COLORS = 12;

/**
 * Two or three letters that stand for a course where its name does not fit: "EP" for "Elasticiteit
 * en plasticiteit", "AN2" for "Analyse 2".
 */
export function courseInitials(course: Pick<Course, 'name' | 'nameNl' | 'nameEn' | 'language' | 'code'>): string {
    const words = (courseTitle(course) || course.code || '?')
        .split(/[^\p{L}\p{N}]+/u)
        .filter((word) => word && !SMALL_WORDS.has(word.toLowerCase()));
    const last = words.at(-1) ?? '';
    const number = words.length > 1 && /^(\d|i{1,3}|iv|v)$/i.test(last) ? last : '';
    const main = number ? words.slice(0, -1) : words;
    const letters = main.length === 1
        ? main[0].slice(0, 2)
        : main.slice(0, number ? 2 : 3).map((word) => word[0]).join('');
    return (letters + number).toUpperCase().slice(0, 4) || '?';
}

/** The colour a course keeps everywhere, as the --course the tint classes read. */
export function courseColor(courseId: number): React.CSSProperties {
    return { '--course': `var(--color-course-${(courseId % COLORS) + 1})` } as React.CSSProperties;
}
