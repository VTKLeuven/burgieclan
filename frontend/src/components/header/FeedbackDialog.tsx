'use client'

import { OPEN_FEEDBACK_EVENT } from '@/components/layout/navEvents';
import { useUser } from '@/components/UserContext';
import { ExternalLink, MessageSquareText, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { User } from '@/types/entities';

/** Where Dopl runs; only messages from here are read. */
const DOPL_ORIGIN = 'https://dopl.vtk.be';
/** The public form "Burgieclan Feedback" in Dopl, where IT tracks its work. */
const DOPL_FEEDBACK_FORM = `${DOPL_ORIGIN}/f/burgieclan-burgieclan-feedback`;

/**
 * The form with what we already know: the page language (`?lang=nl`, Dopl is
 * English otherwise) and the signed-in user's email and name, which Dopl shows
 * as one "sending as" line that can still be changed (Dopl D-142). With
 * `embedOrigin` it is the form without a frame or close button of its own.
 */
function doplFeedbackUrl(user: User | null, language: string, embedOrigin?: string): string {
    const params = new URLSearchParams();
    if (embedOrigin) {
        params.set('embed', '1');
        params.set('origin', embedOrigin);
    }
    if (language === 'nl') params.set('lang', 'nl');
    if (user?.email) params.set('email', user.email);
    if (user?.fullName) params.set('name', user.fullName);
    const query = params.toString();
    return query ? `${DOPL_FEEDBACK_FORM}?${query}` : DOPL_FEEDBACK_FORM;
}

/**
 * "Feedback geven" from the account menu: Dopl's intake form in a window over the page, the same
 * way vtk.be shows its website feedback.
 *
 * Deliberately not Dopl's `embed.js`, which puts a floating button on every page and loads an
 * external script for everyone. The iframe speaks the same protocol: `dopl:resize` and
 * `dopl:close`, accepted only from Dopl and only from this iframe. The bar above it is ours, so
 * closing works whatever the form is doing, and the window never grows past the screen: the form
 * scrolls inside it.
 *
 * Closing only hides it. The iframe stays, so what was typed is still there after a look at the
 * page it is about; it goes when the tab reloads. A native dialog, because that hides without
 * taking its content out of the page, which would reload the iframe.
 */
export default function FeedbackDialog() {
    const { t, i18n } = useTranslation();
    const { user } = useUser();
    const dialogRef = useRef<HTMLDialogElement>(null);
    // Dopl loads on the first click, not with every page.
    const [src, setSrc] = useState<string | null>(null);
    const title = t('header.new_burgieclan_feedback');

    useEffect(() => {
        const onOpen = () => {
            setSrc((current) => current ?? doplFeedbackUrl(user, i18n.language, window.location.origin));
            if (!dialogRef.current?.open) dialogRef.current?.showModal();
        };
        window.addEventListener(OPEN_FEEDBACK_EVENT, onOpen);
        return () => window.removeEventListener(OPEN_FEEDBACK_EVENT, onOpen);
    }, [i18n.language, user]);

    const close = () => dialogRef.current?.close();

    return (
        <dialog
            ref={dialogRef}
            aria-label={title}
            // The dialog element itself is only hit on the backdrop: its content covers the rest.
            onClick={(event) => { if (event.target === event.currentTarget) close(); }}
            className="m-auto w-[min(600px,calc(100vw-2rem))] overflow-hidden rounded-panel border border-border bg-surface p-0 text-fg shadow-dialog backdrop:bg-neutral-900/40"
        >
            <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
                <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-border pr-2.5 pl-4">
                    <span className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-primary text-brand" aria-hidden="true">
                        <MessageSquareText className="size-[18px]" />
                    </span>
                    <h2 className="m-0 min-w-0 flex-1 truncate text-title font-semibold text-page-title">
                        <span className="sm:hidden">{t('header.feedback_short')}</span>
                        <span className="max-sm:hidden">{title}</span>
                    </h2>
                    <a
                        href={doplFeedbackUrl(user, i18n.language)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="vtk-icon-button size-9!"
                        aria-label={t('header.feedback_open_in_tab')}
                        title={t('header.feedback_open_in_tab')}
                    >
                        <ExternalLink className="size-[18px]" aria-hidden="true" />
                    </a>
                    <button
                        type="button"
                        onClick={close}
                        className="vtk-icon-button size-9! bg-neutral-150! text-fg!"
                        aria-label={t('header.feedback_close')}
                        title={t('header.feedback_close')}
                    >
                        <X className="size-5" aria-hidden="true" />
                    </button>
                </div>
                {src && <FeedbackFrame src={src} title={title} onClose={close} />}
            </div>
        </dialog>
    );
}

function FeedbackFrame({ src, title, onClose }: { src: string; title: string; onClose: () => void }) {
    const { t } = useTranslation();
    const frameRef = useRef<HTMLIFrameElement>(null);
    const [height, setHeight] = useState<number | null>(null);
    const [loaded, setLoaded] = useState(false);

    useEffect(() => {
        // Any window can post messages; "close" or "grow to 9000 px" only
        // counts from Dopl, and only from this iframe.
        function onMessage(event: MessageEvent) {
            if (event.origin !== DOPL_ORIGIN || event.source !== frameRef.current?.contentWindow) return;
            const data = (event.data ?? {}) as { type?: unknown; height?: unknown };
            if (data.type === 'dopl:close') onClose();
            // Zero while the window is closed and the form has no size.
            if (data.type === 'dopl:resize' && typeof data.height === 'number' && data.height > 0) {
                setHeight(Math.ceil(data.height));
            }
        }
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
    }, [onClose]);

    return (
        // Dopl has no dark side, so its ground stays white under it.
        <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain bg-white">
            {!loaded && (
                <p role="status" className="absolute inset-0 m-0 grid place-items-center text-body text-neutral-700">
                    {t('header.feedback_loading')}
                </p>
            )}
            <iframe
                ref={frameRef}
                src={src}
                title={title}
                className="block w-full border-0"
                style={{ height: height ?? 560, visibility: loaded ? 'visible' : 'hidden' }}
                // Focus stays in the bar above: inside the iframe Escape would go to Dopl instead.
                onLoad={() => setLoaded(true)}
            />
        </div>
    );
}
