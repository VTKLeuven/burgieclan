/**
 * The locale to write dates and times in. Always a European one: plain "en", or no locale at all
 * on a computer set to American English, gives 12/27/2026 and 2:30 PM.
 */
export const dateLocale = (language: string): string => (language === 'en' ? 'en-GB' : 'nl-BE');
