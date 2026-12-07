import { todayInLeuven } from './lang';

/**
 * Christmas Day in the pixel city: on 25 December, in Brussels, every city lies in the snow, also
 * without the Winter theme. Only a picture: the theme someone bought stays what vtk.be says, and the
 * shop shows each theme as it is. (The app also flies Santa over the island; that stays in the app.)
 */
export function isChristmas(): boolean {
    return todayInLeuven().endsWith('-12-25');
}

/** The theme of your city today: on Christmas Day, winter. */
export function themeToday(theme: string | null | undefined): string {
    return isChristmas() ? 'winter' : (theme ?? 'gewoon');
}
