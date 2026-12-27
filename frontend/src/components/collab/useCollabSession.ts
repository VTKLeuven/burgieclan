'use client'

import { getCollabToken } from '@/actions/collab';
import { HocuspocusProvider, WebSocketStatus } from '@hocuspocus/provider';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';

/**
 * The Yjs field the editor writes to. The collab server reads the same field when it turns the
 * document into TipTap JSON (EDITOR_FIELD in collab/src/server.ts).
 */
export const EDITOR_FIELD = 'default';

/** Distinct, WCAG AA (>= 4.5:1) with white text, and none of them the brand yellow used for highlights. */
const CARET_COLORS = ['#2563eb', '#db2777', '#047857', '#b45309', '#7c3aed', '#dc2626', '#0e7490', '#4d7c0f'];

/** Custom WebSocket close codes sent by collab/src/server.ts. */
const CLOSE_DOCUMENT_RESET = 4001;
const CLOSE_MESSAGE_TOO_LARGE = 4002;

export type ConnectionStatus =
    | 'connecting'
    | 'connected'
    | 'disconnected'
    /** Symfony said no: not logged in or no access to this document. */
    | 'denied'
    /** Live editing is switched off on the server (no COLLAB_SECRET). */
    | 'unavailable';

/** An open socket only counts as connected once the server accepted the token (onAuthenticated). */
const SOCKET_STATUS: Record<WebSocketStatus, ConnectionStatus> = {
    [WebSocketStatus.Connecting]: 'connecting',
    [WebSocketStatus.Connected]: 'connecting',
    [WebSocketStatus.Disconnected]: 'disconnected',
};

export interface CollabSession {
    doc: Y.Doc;
    provider: HocuspocusProvider;
}

export interface CollabSessionState {
    session: CollabSession | null;
    status: ConnectionStatus;
    /** The server only lets this connection watch (a view token, or the document is locked). */
    readOnly: boolean;
    /** The document has been loaded from the server at least once since the page opened. */
    synced: boolean;
    /** Names on everyone's cursor who has the document open, yourself included. */
    people: string[];
    /**
     * The document grew past what the collab server lets anyone edit (MAX_DOCUMENT_BYTES in
     * collab/src/server.ts), so the connection is read-only until a moderator rolls it back.
     */
    tooLarge: boolean;
    /**
     * Increments whenever the collab server rejects an oversized single update (close code 4002),
     * so the editor can show a toast after resetting to the clean server document.
     */
    messageTooLargeCount: number;
    /** Local edits that have not yet been acknowledged by the collab server. */
    hasUnsyncedChanges: boolean;
    /**
     * Increments when local unsynced edits are discarded because the document was downgraded to
     * read-only while local edits were pending, so the editor can inform the user.
     */
    discardedOnLockCount: number;
    /**
     * Comments and confirmations on questions, as announced by Symfony (ExamQuestionActivity):
     * null until the first announcement.
     */
    activity: QuestionActivity | null;
    /** Closes and reopens the socket so the collab server picks up a freshly issued token. */
    reconnect: (nextAnonymous?: boolean | null) => void;
}

export interface QuestionActivity {
    /** Grows with every announcement, so the same question twice in a row still reads as new. */
    seq: number;
    /** Per question uid, how many announcements it had: a thread reloads when its own count moves. */
    byQuestion: Record<string, number>;
}

type Notice = { type: 'too-large' } | { type: 'question-activity'; uid: string };

/**
 * Stateless messages from the collab server: TOO_LARGE_MESSAGE in collab/src/server.ts, and the
 * question-activity messages Symfony sends through it. Anything else is ignored.
 */
function parseNotice(payload: string): Notice | null {
    let message: unknown;
    try {
        message = JSON.parse(payload);
    } catch {
        return null;
    }
    if (typeof message !== 'object' || message === null || !('type' in message)) {
        return null;
    }
    if (message.type === 'too-large') {
        return { type: 'too-large' };
    }
    if (message.type === 'question-activity' && 'uid' in message && typeof message.uid === 'string') {
        return { type: 'question-activity', uid: message.uid };
    }

    return null;
}

function collabUrl(): string {
    if (process.env.NEXT_PUBLIC_COLLAB_URL) {
        return process.env.NEXT_PUBLIC_COLLAB_URL;
    }

    // Deployed behind nginx on the same host as the site itself.
    const { protocol, host } = window.location;
    return `${protocol === 'https:' ? 'wss' : 'ws'}://${host}/collab`;
}

export function caretColor(userId: number | undefined): string {
    return CARET_COLORS[(userId ?? 0) % CARET_COLORS.length];
}

function namesOf(states: ReadonlyArray<Record<string, unknown>>): string[] {
    return states
        .map((state) => state.user)
        .map((user) => (typeof user === 'object' && user !== null && 'name' in user ? String(user.name) : ''))
        .filter((name) => name !== '');
}

/**
 * Opens a live document on the collab server for as long as the component is mounted.
 *
 * Access can change while it is open: when a moderator locks or reopens a document, or when it
 * locks by itself, the server closes the connection. The provider then reconnects on its own and
 * asks Symfony for a new token, so `readOnly` follows without a reload.
 */
export function useCollabSession(
    documentName: string,
    anonymous: boolean | null = null,
    unsyncedLeaveMessage?: string,
): CollabSessionState {
    const [session, setSession] = useState<CollabSession | null>(null);
    const [status, setStatus] = useState<ConnectionStatus>('connecting');
    const [readOnly, setReadOnly] = useState(false);
    const [synced, setSynced] = useState(false);
    const [people, setPeople] = useState<string[]>([]);
    const [tooLarge, setTooLarge] = useState(false);
    const [messageTooLargeCount, setMessageTooLargeCount] = useState(0);
    const [hasUnsyncedChanges, setHasUnsyncedChanges] = useState(false);
    const [discardedOnLockCount, setDiscardedOnLockCount] = useState(0);
    const [activity, setActivity] = useState<QuestionActivity | null>(null);
    const [sessionResetKey, setSessionResetKey] = useState(0);
    const providerRef = useRef<HocuspocusProvider | null>(null);
    const refusedRef = useRef<'denied' | 'unavailable' | null>(null);
    const anonymousRef = useRef<boolean | null>(anonymous);
    const unsyncedLeaveMessageRef = useRef<string | undefined>(unsyncedLeaveMessage);
    const quietReconnectRef = useRef(false);
    const quietTimerRef = useRef<number | null>(null);
    const unsyncedRef = useRef(0);

    useEffect(() => {
        anonymousRef.current = anonymous;
    }, [anonymous]);

    useEffect(() => {
        unsyncedLeaveMessageRef.current = unsyncedLeaveMessage;
    }, [unsyncedLeaveMessage]);

    const clearQuietReconnect = useCallback(() => {
        quietReconnectRef.current = false;
        if (quietTimerRef.current !== null) {
            window.clearTimeout(quietTimerRef.current);
            quietTimerRef.current = null;
        }
    }, []);

    const reconnect = useCallback((nextAnonymous?: boolean | null) => {
        if (nextAnonymous !== undefined) {
            anonymousRef.current = nextAnonymous;
        }
        const provider = providerRef.current;
        if (!provider || refusedRef.current !== null) {
            return;
        }
        quietReconnectRef.current = true;
        if (quietTimerRef.current !== null) {
            window.clearTimeout(quietTimerRef.current);
        }
        quietTimerRef.current = window.setTimeout(() => {
            quietReconnectRef.current = false;
            quietTimerRef.current = null;
        }, 4000);

        const ws = provider.configuration.websocketProvider.webSocket;
        if (ws) {
            // Closing the socket while shouldConnect stays true triggers an automatic reconnect
            // and invokes `token()` again so the server stamps the updated identity on our cursor.
            ws.close();
        } else {
            provider.connect();
        }
    }, []);

    useEffect(() => {
        const onBeforeUnload = (event: BeforeUnloadEvent) => {
            if (unsyncedRef.current > 0) {
                event.preventDefault();
                event.returnValue = '';
            }
        };
        const onDocumentClick = (event: MouseEvent) => {
            if (unsyncedRef.current <= 0) {
                return;
            }
            const leaveMessage = unsyncedLeaveMessageRef.current;
            if (!leaveMessage) {
                return;
            }
            if (
                event.defaultPrevented
                || event.button !== 0
                || event.metaKey
                || event.ctrlKey
                || event.shiftKey
                || event.altKey
            ) {
                return;
            }
            const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
            if (!(anchor instanceof HTMLAnchorElement)) {
                return;
            }
            if (anchor.hasAttribute('download')) {
                return;
            }
            const target = anchor.getAttribute('target');
            if (target && target !== '_self') {
                return;
            }
            let destination: URL;
            try {
                destination = new URL(anchor.href, window.location.href);
            } catch {
                return;
            }
            // External full-page links are guarded by beforeunload (and non-http schemes like
            // mailto: do not leave the document); ignore same-page #hash links as well.
            if (destination.origin !== window.location.origin) {
                return;
            }
            if (
                destination.pathname === window.location.pathname
                && destination.search === window.location.search
            ) {
                return;
            }
            if (!window.confirm(leaveMessage)) {
                event.preventDefault();
                event.stopPropagation();
            }
        };
        window.addEventListener('beforeunload', onBeforeUnload);
        document.addEventListener('click', onDocumentClick, true);
        return () => {
            window.removeEventListener('beforeunload', onBeforeUnload);
            document.removeEventListener('click', onDocumentClick, true);
        };
    }, []);

    useEffect(() => {
        const doc = new Y.Doc();
        let disposed = false;
        let refused: 'denied' | 'unavailable' | null = null;
        let transientFailure = false;
        let disconnected = false;
        let hasSyncedOnce = false;
        let wasEditable = false;
        refusedRef.current = null;
        unsyncedRef.current = 0;

        const provider = new HocuspocusProvider({
            url: collabUrl(),
            name: documentName,
            document: doc,
            // A function, so every reconnect asks Symfony for a fresh token.
            token: async () => {
                let result: Awaited<ReturnType<typeof getCollabToken>>;
                try {
                    result = await getCollabToken(documentName, anonymousRef.current);
                } catch {
                    if (disposed) {
                        return '';
                    }
                    transientFailure = true;
                    disconnected = true;
                    refused = null;
                    refusedRef.current = null;
                    clearQuietReconnect();
                    setStatus('disconnected');
                    provider.configuration.websocketProvider.webSocket?.close();
                    throw new Error('Transient token error');
                }
                if (disposed) {
                    return '';
                }
                if ('error' in result) {
                    const { status: errorStatus } = result.error;
                    if (errorStatus === 503) {
                        refused = 'unavailable';
                    } else if (errorStatus === 401 || errorStatus === 403 || errorStatus === 404) {
                        refused = 'denied';
                    } else {
                        transientFailure = true;
                        disconnected = true;
                        refused = null;
                        refusedRef.current = null;
                        clearQuietReconnect();
                        setStatus('disconnected');
                        provider.configuration.websocketProvider.webSocket?.close();
                        throw new Error('Transient token error');
                    }
                    transientFailure = false;
                    refusedRef.current = refused;
                    clearQuietReconnect();
                    setStatus(refused);
                    provider.disconnect();
                    // An empty token makes the collab server refuse the connection.
                    return '';
                }
                transientFailure = false;
                refused = null;
                refusedRef.current = null;
                return result.token;
            },
            onStatus: ({ status: next }) => {
                if (disposed || refused) {
                    return;
                }
                if (next === WebSocketStatus.Disconnected) {
                    if (quietReconnectRef.current) {
                        setStatus('connecting');
                        return;
                    }
                    disconnected = true;
                    setStatus('disconnected');
                    return;
                }
                // Keep showing disconnected while retrying in the background instead of strobing
                // between connecting and disconnected on every failed reconnect attempt.
                if (disconnected) {
                    return;
                }
                setStatus(SOCKET_STATUS[next]);
            },
            onAuthenticated: ({ scope }) => {
                if (disposed) {
                    return;
                }
                clearQuietReconnect();
                disconnected = false;
                const nextReadOnly = scope === 'readonly';
                // If an editor was downgraded to read-only while local unsynced edits were sitting
                // in its Y.Doc, reset the Y.Doc so rejected local edits do not linger as ghosts.
                if (hasSyncedOnce && wasEditable && nextReadOnly && unsyncedRef.current > 0) {
                    unsyncedRef.current = 0;
                    setHasUnsyncedChanges(false);
                    setDiscardedOnLockCount((current) => current + 1);
                    provider.disconnect();
                    setSessionResetKey((current) => current + 1);
                    return;
                }
                wasEditable = !nextReadOnly;
                setReadOnly(nextReadOnly);
                setStatus('connected');
                // Sent again right after this when it still applies.
                setTooLarge(false);
            },
            onClose: ({ event }) => {
                if (disposed) {
                    return;
                }
                if (event.code === CLOSE_DOCUMENT_RESET) {
                    unsyncedRef.current = 0;
                    setHasUnsyncedChanges(false);
                    provider.disconnect();
                    setSessionResetKey((current) => current + 1);
                    return;
                }
                if (event.code === CLOSE_MESSAGE_TOO_LARGE) {
                    unsyncedRef.current = 0;
                    setHasUnsyncedChanges(false);
                    provider.disconnect();
                    setMessageTooLargeCount((current) => current + 1);
                    setSessionResetKey((current) => current + 1);
                }
            },
            onUnsyncedChanges: ({ number }) => {
                if (!disposed) {
                    unsyncedRef.current = number;
                    setHasUnsyncedChanges(number > 0);
                }
            },
            onStateless: ({ payload }) => {
                if (disposed) {
                    return;
                }
                const notice = parseNotice(payload);
                if (notice?.type === 'too-large') {
                    setTooLarge(true);
                } else if (notice?.type === 'question-activity') {
                    setActivity((previous) => ({
                        seq: (previous?.seq ?? 0) + 1,
                        byQuestion: { ...previous?.byQuestion, [notice.uid]: (previous?.byQuestion[notice.uid] ?? 0) + 1 },
                    }));
                }
            },
            onAuthenticationFailed: () => {
                if (disposed) {
                    return;
                }
                clearQuietReconnect();
                if (transientFailure) {
                    disconnected = true;
                    setStatus('disconnected');
                    return;
                }
                refusedRef.current = refused ?? 'denied';
                setStatus(refused ?? 'denied');
                provider.disconnect();
            },
            onSynced: () => {
                if (!disposed) {
                    hasSyncedOnce = true;
                    setSynced(true);
                }
            },
            onAwarenessChange: ({ states }) => {
                if (!disposed) {
                    setPeople(namesOf(states));
                }
            },
        });

        // The provider opens a websocket, so it can only be created in an effect (and must be
        // destroyed when the effect is cleaned up); the editor needs it as state.
        providerRef.current = provider;
        setSession({ doc, provider });

        return () => {
            disposed = true;
            unsyncedRef.current = 0;
            refusedRef.current = null;
            clearQuietReconnect();
            providerRef.current = null;
            provider.destroy();
            doc.destroy();
            setSession(null);
            setStatus('connecting');
            setReadOnly(false);
            setSynced(false);
            setPeople([]);
            setTooLarge(false);
            setHasUnsyncedChanges(false);
            setActivity(null);
        };
    }, [documentName, sessionResetKey, clearQuietReconnect]);

    return {
        session,
        status,
        readOnly,
        synced,
        people,
        tooLarge,
        messageTooLargeCount,
        hasUnsyncedChanges,
        discardedOnLockCount,
        activity,
        reconnect,
    };
}
