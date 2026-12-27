/**
 * KU Leuven programme names carry a qualifier in brackets - "Bachelor in de
 * ingenieurswetenschappen (programma voor studenten gestart in 2024-2025 of later)" - that is
 * most of the string and none of the meaning once you are inside it. Breadcrumbs and tree rows
 * drop it; the programme's own page keeps the full name, where there is room and it matters.
 */
export function shortProgramName(name?: string): string {
    if (!name) return '';

    const bracket = name.indexOf('(');
    const trimmed = bracket > 0 ? name.slice(0, bracket) : name;

    return trimmed.trim() || name;
}

/**
 * Keep the distinguishing part of a programme visible in the narrow curriculum tree.
 * "Master in de ingenieurswetenschappen: bouwkunde" becomes "Master · Bouwkunde"; the full
 * imported name is still shown on hover and on the programme page.
 */
export function treeProgramName(name?: string): string {
    const shortened = shortProgramName(name);
    const specialized = shortened.match(/^(Bachelor|Master)\b[^:]*:\s*(.+)$/i);

    if (!specialized) return shortened;

    const specialization = specialized[2].trim();
    const capitalizedSpecialization = specialization.charAt(0).toLocaleUpperCase('nl-BE') + specialization.slice(1);

    return `${specialized[1]} · ${capitalizedSpecialization}`;
}

/**
 * The same name split for a tile: what tells programmes apart as the title, the degree in front of
 * it as a small line above. "Master in de ingenieurswetenschappen: bouwkunde" gives "Bouwkunde"
 * under "Master ingenieurswetenschappen", without "in de" so it fits on one line; "Master of
 * Biomedical Engineering" has no colon and splits after "of".
 */
export function programTitle(name?: string): { kicker: string | null; title: string } {
    const shortened = shortProgramName(name);
    const parts = shortened.match(/^((?:Bachelor|Master)\b[^:]*):\s*(.+)$/i) ?? shortened.match(/^(Master of)\s+(.+)$/i);
    if (!parts) return { kicker: null, title: shortened };

    const kicker = parts[1].trim().replace(/^(Bachelor|Master) in de /i, '$1 ');

    return { kicker, title: parts[2].charAt(0).toLocaleUpperCase('nl-BE') + parts[2].slice(1) };
}

/** The bracketed qualifier on its own, for pages with room to show it under the title. */
export function programQualifier(name?: string): string | null {
    if (!name) return null;

    const bracket = name.indexOf('(');
    if (bracket <= 0) return null;

    // Some have two: "(Programme for students started in 2026-2027 or later) (Leuven)".
    return name.slice(bracket).replace(/\)\s*\(/g, ' · ').replace(/^\(|\)$/g, '').trim() || null;
}
