/**
 * Window events that let any page open the shell's drawer, the search palette or the feedback form without
 * threading callbacks through the layout, which is a server component.
 */
export const OPEN_NAV_EVENT = 'burgieclan:open-nav';
export const OPEN_SEARCH_EVENT = 'burgieclan:open-search';

export function openMobileNav() {
    window.dispatchEvent(new Event(OPEN_NAV_EVENT));
}

export function openSearch() {
    window.dispatchEvent(new Event(OPEN_SEARCH_EVENT));
}

export const OPEN_FEEDBACK_EVENT = 'burgieclan:open-feedback';

export function openFeedback() {
    window.dispatchEvent(new Event(OPEN_FEEDBACK_EVENT));
}
