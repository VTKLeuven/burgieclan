/**
 * Language and formatting for Blokken.
 *
 * Blokken is "Samen blokken" of the VTK app, and its texts are kept as in the app: Dutch and English
 * side by side (`t('Terug', 'Back')`) rather than as keys in `translations/*.json`. Most of them were
 * written there first, and keeping them in the same shape keeps the two easy to compare.
 *
 * The language is set by `BlokkenShell` before anything under it renders (`setBlokLanguage`), and the
 * shell remounts everything when it changes. Tables that hold texts are built per language with
 * `perLanguage`, so nothing keeps the language it was first read in.
 */

export type BlokLanguage = 'nl' | 'en';

let current: BlokLanguage = 'nl';

export function setBlokLanguage(language: string): void {
    current = language === 'en' ? 'en' : 'nl';
}

export function blokLanguage(): BlokLanguage {
    return current;
}

export const isEnglish = (): boolean => current === 'en';

export function t(nl: string, en: string): string {
    return current === 'en' ? en : nl;
}

/** A table of texts, built once per language on first use. */
export function perLanguage<T>(build: () => T): () => T {
    const built: Partial<Record<BlokLanguage, T>> = {};
    return () => (built[current] ??= build());
}

export const intlLocale = (): string => (current === 'en' ? 'en-GB' : 'nl-BE');

/** "45 min", "2u 05" (Dutch) or "2h 05" (English). */
export function formatSpan(seconds: number): string {
    const minutes = Math.max(0, Math.round(seconds / 60));
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    const h = t('u', 'h');
    return rest === 0 ? `${hours}${h}` : `${hours}${h} ${String(rest).padStart(2, '0')}`;
}

/** "54:12", and "1:04:12" from an hour on. With `inMinutes` the minutes keep going: "64:12". */
export function shortClock(seconds: number, inMinutes = false): string {
    const safe = Math.max(0, Math.floor(seconds));
    const pad = (value: number) => String(value).padStart(2, '0');
    const hours = inMinutes ? 0 : Math.floor(safe / 3600);
    const minutes = Math.floor(safe / 60) - hours * 60;
    return hours > 0 ? `${hours}:${pad(minutes)}:${pad(safe % 60)}` : `${minutes}:${pad(safe % 60)}`;
}

const PARTS = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Brussels',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
});

/** The date in Brussels (`yyyy-mm-dd`) and the minutes after midnight of a moment. */
export function brussels(when: string | Date): { date: string; minutes: number } {
    const parts = Object.fromEntries(PARTS.formatToParts(new Date(when)).map((part) => [part.type, part.value]));
    return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** How many minutes Brussels is ahead of UTC at a moment. */
function brusselsOffset(at: Date): number {
    const { date, minutes } = brussels(at);
    const [y, m, d] = date.split('-').map(Number);
    return Math.round((Date.UTC(y, m - 1, d, 0, minutes) - Math.floor(at.getTime() / 60_000) * 60_000) / 60_000);
}

/** The moment it is `minutes` after midnight on `day` (`yyyy-mm-dd`) in Brussels, also around a change of summer time. */
export function brusselsInstant(day: string, minutes: number): Date {
    const [y, m, d] = day.split('-').map(Number);
    const wall = Date.UTC(y, m - 1, d, Math.floor(minutes / 60), minutes % 60);
    const first = new Date(wall - brusselsOffset(new Date(wall)) * 60_000);
    return new Date(wall - brusselsOffset(first) * 60_000);
}

/** Today in Leuven, `yyyy-mm-dd`. */
export const todayInLeuven = (): string => brussels(new Date()).date;

export function addDays(date: string, days: number): string {
    const [y, m, d] = date.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** "di 9 dec", "Tue 9 Dec". */
export function shortDay(date: string): string {
    return new Intl.DateTimeFormat(intlLocale(), { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })
        .format(new Date(`${date}T12:00:00Z`))
        .replace(/\./g, '');
}

/** "14:05" in Brussels. */
export function formatTime(iso: string): string {
    return new Intl.DateTimeFormat(intlLocale(), { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}

/** "9 dec 2026". */
export function formatDate(iso: string): string {
    return new Intl.DateTimeFormat(intlLocale(), { timeZone: 'Europe/Brussels', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
}

/** "9:05"; after midnight of the day before "1:30 +1". */
export function clockText(minutes: number): string {
    // Until midnight, not "0:00 +1": since December 15, 2026 a day stops there.
    if (minutes === 1440) return '24:00';
    const day = Math.floor(minutes / 1440);
    const rest = ((minutes % 1440) + 1440) % 1440;
    const text = `${Math.floor(rest / 60)}:${String(rest % 60).padStart(2, '0')}`;
    return day > 0 ? `${text} +${day}` : text;
}

export const count = (value: number, one: string, many: string): string => `${value} ${value === 1 ? one : many}`;
