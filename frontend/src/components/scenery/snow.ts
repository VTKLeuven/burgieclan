/**
 * Winter on the drawings of Leuven: when it snows, and the snow that is drawn by hand. What lies on the roofs
 * is in snowCaps.ts, and the falling flakes are Snowfall.tsx.
 */

const SNOW = 'var(--scene-snow)';
const SHADE = 'var(--scene-snow-shade)';
const HAT = 'var(--scene-hat)';
const INK = '#0f1a36';

/** From 1 December up to and including 20 January, on the reader's calendar. */
export function isSnowSeason(date: Date, timeZone: string): boolean {
    const parts = new Intl.DateTimeFormat('en-GB', { month: 'numeric', day: 'numeric', timeZone }).formatToParts(date);
    const value = (type: 'month' | 'day') => Number(parts.find((part) => part.type === type)?.value);
    return value('month') === 12 || (value('month') === 1 && value('day') <= 20);
}

/** A strip of snow along the street that starts at `ground`, in front of the doors, with the street still showing under it. */
export function streetSnow(ground: number): string {
    const steps = Array.from({ length: 151 }, (_, i) => i * 8);
    const top = steps.map((x) => `${x} ${(ground - 2.8 - 0.8 * Math.sin(x * 0.031) - 0.6 * Math.sin(x * 0.083 + 1)).toFixed(1)}`);
    const bottom = steps.map((x) => `${x} ${(ground + 2.5 + 1.1 * Math.sin(x * 0.047 + 2) + 0.7 * Math.sin(x * 0.11)).toFixed(1)}`);
    return `<path d="M${top.join('L')}L${bottom.reverse().join('L')}z" fill="${SNOW}"/>`;
}

/** 27 high at scale 1, in a hat and a VTK yellow scarf. */
export function snowman(x: number, y: number, scale = 1): string {
    return `<g transform="translate(${x} ${y}) scale(${scale})">`
        + `<ellipse cx="1" rx="9" ry="1.6" fill="${SHADE}"/>`
        // The arms, each with a twig.
        + `<path d="M-4.5 -11.5l-6 -4.5m1.8 1.3l-.4 -2.4M4.5 -11.5l6 -5m-1.9 1.5l2.5 .2" stroke="${HAT}" stroke-width=".9" stroke-linecap="round" fill="none"/>`
        + `<circle cy="-5.5" r="6.5" fill="${SNOW}"/><circle cy="-13.6" r="4.7" fill="${SNOW}"/><circle cy="-20" r="3.5" fill="${SNOW}"/>`
        + `<path d="M4.2 -10a6.5 6.5 0 0 1 -1.5 10.3a8 8 0 0 0 1.5 -10.3zM3 -17.2a4.7 4.7 0 0 1 -.6 7.6a6 6 0 0 0 .6 -7.6z" fill="${SHADE}"/>`
        + '<path d="M-3.6 -17.8q3.6 1.9 7.2 0v2q-3.6 1.9 -7.2 0zM1.4 -16l2.6 -.4l.8 5.6l-2.5 .4z" fill="var(--scene-gold)"/>'
        + `<path d="M-4.3 -22.3h8.6v1.3h-8.6zM-2.7 -27h5.4v5h-5.4z" fill="${HAT}"/>`
        // Eyes, nose and buttons.
        + `<path d="M-.3 -19.6l-3.6 .9l3.6 .5z" fill="#e8963a"/>`
        + [[-1.4, -20.2], [1, -20.2], [0, -13.4], [0, -11]].map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r=".55" fill="${INK}"/>`).join('')
        + '</g>';
}
