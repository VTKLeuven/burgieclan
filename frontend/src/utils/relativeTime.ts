const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31_536_000],
    ['month', 2_592_000],
    ['week', 604_800],
    ['day', 86_400],
    ['hour', 3_600],
    ['minute', 60],
];

/** How long ago, in words: "2 weken geleden", "gisteren", "3 months ago". */
export function relativeTime(date: Date, locale: string, now = Date.now()): string {
    const seconds = Math.round((date.getTime() - now) / 1000);
    const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    const [unit, size] = UNITS.find(([, size]) => Math.abs(seconds) >= size) ?? ['minute', 60];
    return format.format(Math.trunc(seconds / size), unit);
}
