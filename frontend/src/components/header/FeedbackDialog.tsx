'use client'

import { useTheme } from '@/components/theme/ThemeProvider';
import { useUser } from '@/components/UserContext';
import { OPEN_FEEDBACK_EVENT } from '@/components/layout/navEvents';
import type { User } from '@/types/entities';
import { Dialog, DialogBackdrop, DialogPanel, DialogTitle } from '@headlessui/react';
import { ExternalLink, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

/** Where Dopl runs; only messages from here are read. */
const DOPL_ORIGIN = 'https://dopl.vtk.be';
/** The public form "Burgieclan Feedback" in Dopl, where IT tracks its work. */
const DOPL_FEEDBACK_FORM = `${DOPL_ORIGIN}/f/burgieclan-burgieclan-feedback`;

/**
 * The form with what we already know: the page language (`?lang=nl`, Dopl is English otherwise),
 * light or dark, and the signed-in user's email and name, which Dopl shows as one "sending as"
 * line that can still be changed (Dopl D-142). With `embedOrigin` it is the form for an iframe on
 * that site, without a close button of its own.
 */
function doplFeedbackUrl(user: User | null, language: string, theme: string, embedOrigin?: string): string {
    const params = new URLSearchParams();
    if (embedOrigin) {
        params.set('embed', '1');
        params.set('origin', embedOrigin);
    }
    if (language === 'nl') params.set('lang', 'nl');
    params.set('theme', theme);
    if (user?.email) params.set('email', user.email);
    if (user?.fullName) params.set('name', user.fullName);
    return `${DOPL_FEEDBACK_FORM}?${params.toString()}`;
}

/**
 * "Feedback geven" from the sidebar: Dopl's intake form in a modal instead of a new tab, mounted
 * once for the whole app and opened with `openFeedback()`.
 *
 * Closing only hides it. What someone typed is in the iframe, which we cannot read, so the iframe
 * itself stays: a click beside the window loses nothing, and you can go and look at the page you
 * are writing about and come back.
 *
 * Deliberately not Dopl's `embed.js`, which puts a floating button on every page and loads an
 * external script for everyone. The iframe speaks the same protocol, accepted only from Dopl and
 * only from this iframe.
 */
export default function FeedbackDialog() {
    const { user } = useUser();
    const [open, setOpen] = useState(false);
    // Dopl loads on the first click, not with every page. A new number is a new, empty form.
    const [form, setForm] = useState(0);
    const sent = useRef(false);

    useEffect(() => {
        const onOpen = () => {
            setForm((current) => Math.max(current, 1));
            setOpen(true);
        };
        window.addEventListener(OPEN_FEEDBACK_EVENT, onOpen);
        return () => window.removeEventListener(OPEN_FEEDBACK_EVENT, onOpen);
    }, []);

    const close = useCallback(() => {
        setOpen(false);
        if (sent.current) {
            sent.current = false;
            setForm((current) => current + 1);
        }
    }, []);
    const onSent = useCallback((value: boolean) => { sent.current = value; }, []);

    if (form === 0 || !user) return null;

    return (
        <Dialog open={open} onClose={close} unmount={false} className="relative z-[60]">
            <DialogBackdrop
                transition
                className="fixed inset-0 bg-neutral-900/25 transition-opacity duration-200 data-closed:opacity-0"
            />
            <div className="fixed inset-0 flex items-center justify-center p-3 sm:p-4">
                {/* Never taller than the screen: the form scrolls inside, the bar with the close
                    button stays. */}
                <DialogPanel
                    transition
                    className="flex max-h-full w-full max-w-[600px] flex-col overflow-hidden rounded-panel border border-border bg-surface shadow-dialog transition duration-200 data-closed:scale-95 data-closed:opacity-0"
                >
                    <FeedbackFrame key={form} user={user} open={open} onClose={close} onSent={onSent} />
                </DialogPanel>
            </div>
        </Dialog>
    );
}

function FeedbackFrame({ user, open, onClose, onSent }: {
    user: User;
    open: boolean;
    onClose: () => void;
    onSent: (sent: boolean) => void;
}) {
    const { t, i18n } = useTranslation();
    const { preference } = useTheme();
    const frameRef = useRef<HTMLIFrameElement>(null);
    // Fixed from here on: another address would load the form again, without what was typed.
    const [src] = useState(() => doplFeedbackUrl(user, i18n.language, preference, window.location.origin));
    const [height, setHeight] = useState(560);
    const [loaded, setLoaded] = useState(false);

    useEffect(() => {
        // Any window can post messages; "close" or "grow to 9000 px" only
        // counts from Dopl, and only from this iframe.
        function onMessage(event: MessageEvent) {
            if (event.origin !== DOPL_ORIGIN || event.source !== frameRef.current?.contentWindow) return;
            const data = (event.data ?? {}) as { type?: unknown; height?: unknown };
            if (data.type === 'dopl:close') onClose();
            // After sending, the next opening starts from an empty form; "another one" undoes that.
            if (data.type === 'dopl:submitted') onSent(true);
            if (data.type === 'dopl:reset') onSent(false);
            // While hidden everything in it measures 0.
            if (data.type === 'dopl:resize' && typeof data.height === 'number' && data.height > 0) {
                setHeight(Math.ceil(data.height));
            }
        }
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
    }, [onClose, onSent]);

    useEffect(() => {
        if (open && loaded) frameRef.current?.focus();
    }, [open, loaded]);

    return (
        <>
            <div className="flex shrink-0 items-center gap-2 border-b border-border py-2 pr-2 pl-5">
                <DialogTitle className="m-0 min-w-0 flex-1 truncate text-title font-semibold text-fg">
                    {t('shell.feedback')}
                </DialogTitle>
                <a
                    href={doplFeedbackUrl(user, i18n.language, preference)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="vtk-icon-button size-10!"
                    aria-label={t('header.feedback_open_in_tab')}
                    title={t('header.feedback_open_in_tab')}
                >
                    <ExternalLink className="size-[18px]" aria-hidden="true" />
                </a>
                <button
                    type="button"
                    onClick={onClose}
                    className="vtk-icon-button size-10!"
                    aria-label={t('header.feedback_close')}
                    title={t('header.feedback_close')}
                >
                    <X className="size-6" aria-hidden="true" />
                </button>
            </div>
            <div className="relative flex min-h-0 flex-col">
                {!loaded && (
                    <p role="status" className="absolute inset-0 m-0 grid place-items-center text-body text-fg-muted">
                        {t('header.feedback_loading')}
                    </p>
                )}
                <iframe
                    ref={frameRef}
                    src={src}
                    title={t('header.new_burgieclan_feedback')}
                    className="block min-h-0 w-full shrink border-0"
                    style={{ height, visibility: loaded ? 'visible' : 'hidden' }}
                    onLoad={() => setLoaded(true)}
                />
            </div>
        </>
    );
}
