/**
 * Central configuration for cookie and storage key names
 * All keys are prefixed with BUR (burgieclan) for project identification
 */

const isDev = process.env.NODE_ENV === 'development';

// Cookie names with environment-specific prefixes
export const COOKIE_NAMES = {
    JWT: isDev ? 'BUR_DEV_jwt' : 'BUR_jwt',
    REFRESH_TOKEN: isDev ? 'BUR_DEV_refresh_token' : 'BUR_refresh_token',
    // Open/closed and width of the app sidebar, the curriculum column and the column beside a
    // document (ShellPanels). Cookies, not storage, so the server renders them the way the reader
    // left them.
    SIDEBAR: isDev ? 'BUR_DEV_sidebar' : 'BUR_sidebar',
    CURRICULUM_PANEL: isDev ? 'BUR_DEV_curriculum_panel' : 'BUR_curriculum_panel',
    DOCUMENT_ASIDE: isDev ? 'BUR_DEV_document_aside' : 'BUR_document_aside',
    // The tab of the study planner last chosen, so the server draws that one at once.
    PLANNER_VIEW: isDev ? 'BUR_DEV_planner_view' : 'BUR_planner_view',
    // Light, dark or follow the system. A cookie so the server already renders a chosen theme.
    THEME: isDev ? 'BUR_DEV_theme' : 'BUR_theme',
} as const;

// LocalStorage keys with environment-specific prefixes
export const STORAGE_KEYS = {
    COOKIE_CONSENT: isDev ? 'BUR_DEV_cookie_consent' : 'BUR_cookie_consent',
    PDF_ZOOM: isDev ? 'BUR_DEV_pdf_zoom' : 'BUR_pdf_zoom',
    EXAM_PROMPTS_DISMISSED: isDev ? 'BUR_DEV_exam_prompts_dismissed' : 'BUR_exam_prompts_dismissed',
} as const;

// SessionStorage keys (if needed in the future)
export const SESSION_KEYS = {
    // Add session storage keys here if needed
} as const;

// Type exports for better type safety
export type CookieName = typeof COOKIE_NAMES[keyof typeof COOKIE_NAMES];
export type StorageKey = typeof STORAGE_KEYS[keyof typeof STORAGE_KEYS];
export type SessionKey = typeof SESSION_KEYS[keyof typeof SESSION_KEYS];
