import { Server, type Hocuspocus } from '@hocuspocus/server';
import * as Y from 'yjs';
import { BackendError, type Backend } from './backend.ts';
import { DocumentClosedError, handleInternalRequest, type AppendNode, type AppendRequest } from './internal.ts';
import { verifyCollabToken, type CollabIdentity } from './token.ts';

/**
 * The Yjs field the editor writes to. TipTap's Collaboration extension defaults to "default";
 * the frontend sets it explicitly so the two cannot drift apart silently.
 */
export const EDITOR_FIELD = 'default';

/**
 * Top-level Y.Arrays that live next to the editor content and belong to the document just as
 * much: they are sent along as JSON on every store and rolled back together with the content.
 * "sittings" holds the days an exam was given on (frontend: components/exam).
 *
 * This server has no editor schema and needs none: it copies these, and the editor field, as
 * plain Yjs structures.
 */
export const JSON_FIELDS = ['sittings'] as const;

/**
 * Root Y.Map written by `@tiptap/y-tiptap` v3 on structural edits (reordering, deleting or
 * wrapping blocks) so remote cursors/selections survive moves across `EDITOR_FIELD`.
 */
export const POSITION_MIGRATIONS_FIELD = `__tiptap_position_migrations:root:${EDITOR_FIELD}`;

/** The only top-level Yjs shared roots a client is allowed to create or mutate. */
const ALLOWED_ROOT_FIELDS: ReadonlySet<string> = new Set([
    EDITOR_FIELD,
    ...JSON_FIELDS,
    POSITION_MIGRATIONS_FIELD,
]);

/**
 * Close code for a websocket whose access changed, e.g. because its document locked while it
 * was open. The browser reconnects by itself and asks Symfony for a new token.
 */
export const CLOSE_ACCESS_CHANGED = { code: 4000, reason: 'Access changed, reconnect' };

/**
 * Close code for a document reset (e.g. a moderator rolling back an oversized/corrupted document
 * to a clean Y.Doc). Browsers must discard their local Y.Doc and reload cleanly on reconnect.
 */
export const CLOSE_DOCUMENT_RESET = { code: 4001, reason: 'Document reset, reload' };

/**
 * Close code when a single client message exceeded MAX_MESSAGE_BYTES (e.g. an oversized paste).
 * Distinct from transient network closes so browsers stop retrying the same oversized diff.
 */
export const CLOSE_MESSAGE_TOO_LARGE = { code: 4002, reason: 'Message too large' };

/**
 * Above this size, in bytes of stored Yjs state, a document stops taking edits: everyone is
 * reconnected read-only and told why (TOO_LARGE_MESSAGE). Symfony refuses to store anything over
 * 5 MB (CollabDocumentController::MAX_STATE_BYTES); without this, a document past that would go on
 * taking edits that are never stored, and lose them all when this server restarts. The margin
 * between the two covers what can be typed before the next store measures it again.
 *
 * Questions are text, so a real exam stays far below this. A moderator rolling the document back
 * to a smaller version reopens it for editing.
 */
export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;

/**
 * Maximum serialized JSON size (content + fields) allowed before locking read-only. Prevents
 * small Yjs states with repeated large mark objects from expanding past Symfony's 15 MB request
 * body cap and silently failing persistence with HTTP 413.
 */
export const MAX_JSON_BYTES = 6 * 1024 * 1024;

/**
 * Maximum XML nesting depth serialized into TipTap JSON. Keeps JSON nesting far below PHP's
 * json_decode default depth limit (512).
 */
export const MAX_XML_DEPTH = 64;

/**
 * Maximum size in bytes of a single incoming WebSocket message. Rejects oversized updates before
 * they can mutate the in-memory Y.Doc or lock out a document by pushing it past MAX_DOCUMENT_BYTES
 * in one frame.
 */
export const MAX_MESSAGE_BYTES = 64 * 1024;

/** Stateless message sent to everyone who opens a document over MAX_DOCUMENT_BYTES. */
export const TOO_LARGE_MESSAGE = JSON.stringify({ type: 'too-large' });

/**
 * Closes the websockets of everyone who has the document open. Closing only their document
 * connection is not enough: the provider then waits, unauthenticated, instead of asking for a
 * new token. A closed socket makes it reconnect and start over.
 */
export function reconnectEveryone(
    hocuspocus: Hocuspocus,
    documentName: string,
    closeWith: { code: number; reason: string } = CLOSE_ACCESS_CHANGED,
): void {
    for (const connection of hocuspocus.documents.get(documentName)?.getConnections() ?? []) {
        connection.webSocket.close(closeWith.code, closeWith.reason);
    }
}

export interface ConnectionContext {
    identity: CollabIdentity;
}

export interface CollabServerOptions {
    port: number;
    secret: string;
    backend: Backend;
    debounce: number;
    maxDebounce: number;
    /** Hocuspocus installs SIGINT/SIGTERM handlers that store open documents before exiting. */
    stopOnSignals?: boolean;
    log?: Pick<Console, 'info' | 'warn' | 'error'>;
    /** Current time in ms; tests move it forward. */
    now?: () => number;
    /** Defaults to MAX_DOCUMENT_BYTES; tests lower it. */
    maxDocumentBytes?: number;
    /** Defaults to min(maxDocumentBytes * 3, MAX_JSON_BYTES); tests may override it. */
    maxJsonBytes?: number;
    /** Defaults to MAX_MESSAGE_BYTES; tests may override it. */
    maxMessageBytes?: number;
    /** Delay before retrying a failed transient store (ms); tests lower it. */
    storeRetryDelayMs?: number;
}

const CARET_COLOR = /^#[0-9a-f]{6}$/i;
const FALLBACK_CARET_COLOR = '#5c6b7a';
const HASHED_MARK_NAME = /(.*)(--[a-zA-Z0-9+/=]{8})$/;
const MAX_CURSOR_BYTES = 2048;

function markNameFromYAttr(attrName: string): string {
    return HASHED_MARK_NAME.exec(attrName)?.[1] ?? attrName;
}

interface TipTapMarkJson {
    type: string;
    attrs?: Record<string, unknown>;
}

interface TipTapNodeJson {
    type: string;
    text?: string;
    attrs?: Record<string, unknown>;
    marks?: TipTapMarkJson[];
    content?: TipTapNodeJson[];
}

/**
 * Safe TipTap JSON serializer for a Y.XmlFragment. Unlike y-prosemirror's default serializer, this
 * never throws on unexpected Y.XmlHook nodes or null/undefined mark attributes, and caps XML
 * nesting depth well below PHP's json_decode limit (512).
 */
function serializeXmlItem(item: unknown, depth: number): TipTapNodeJson[] {
    if (item instanceof Y.XmlText) {
        const delta = item.toDelta() as Array<{ insert?: unknown; attributes?: Record<string, unknown> }>;
        const out: TipTapNodeJson[] = [];
        for (const op of delta) {
            if (typeof op.insert !== 'string' || op.insert.length === 0) {
                continue;
            }
            const textNode: TipTapNodeJson = { type: 'text', text: op.insert };
            if (op.attributes && typeof op.attributes === 'object') {
                const marks: TipTapMarkJson[] = [];
                for (const [rawType, rawAttrs] of Object.entries(op.attributes)) {
                    if (rawAttrs === null || rawAttrs === undefined) {
                        continue;
                    }
                    const mark: TipTapMarkJson = { type: markNameFromYAttr(rawType) };
                    if (typeof rawAttrs === 'object' && !Array.isArray(rawAttrs)) {
                        const cleanAttrs: Record<string, unknown> = {};
                        for (const [k, v] of Object.entries(rawAttrs as Record<string, unknown>)) {
                            if (v !== undefined) {
                                cleanAttrs[k] = v;
                            }
                        }
                        if (Object.keys(cleanAttrs).length > 0) {
                            mark.attrs = cleanAttrs;
                        }
                    }
                    marks.push(mark);
                }
                if (marks.length > 0) {
                    textNode.marks = marks;
                }
            }
            out.push(textNode);
        }
        return out;
    }

    if (item instanceof Y.XmlElement) {
        if (depth >= MAX_XML_DEPTH) {
            return [];
        }
        const node: TipTapNodeJson = { type: item.nodeName };
        const rawAttrs = item.getAttributes() as Record<string, unknown>;
        const cleanAttrs: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(rawAttrs)) {
            if (v !== undefined) {
                cleanAttrs[k] = v;
            }
        }
        if (Object.keys(cleanAttrs).length > 0) {
            node.attrs = cleanAttrs;
        }
        const children = item.toArray();
        if (children.length > 0) {
            const content: TipTapNodeJson[] = [];
            for (const child of children) {
                content.push(...serializeXmlItem(child, depth + 1));
            }
            if (content.length > 0) {
                node.content = content;
            }
        }
        return [node];
    }

    // Ignore Y.XmlHook and any unknown Yjs types rather than throwing and breaking persistence.
    return [];
}

/** The editor content and the JSON fields as the JSON copy Symfony keeps next to the state. */
export function jsonCopy(document: Y.Doc): { content: TipTapNodeJson; fields: Record<string, unknown> } {
    const fields: Record<string, unknown> = {};
    for (const field of JSON_FIELDS) {
        fields[field] = document.getArray(field).toJSON();
    }

    const content: TipTapNodeJson[] = [];
    for (const item of document.getXmlFragment(EDITOR_FIELD).toArray()) {
        content.push(...serializeXmlItem(item, 0));
    }

    return { content: { type: 'doc', content }, fields };
}

function cloneValue(value: unknown): unknown {
    return value instanceof Y.AbstractType ? value.clone() : value;
}

/** Recursively clones editor nodes while stripping Y.XmlHook at any depth and capping nesting. */
function cloneCleanXmlNode(node: unknown, depth: number): Y.XmlElement | Y.XmlText | null {
    if (node instanceof Y.XmlHook || depth >= MAX_XML_DEPTH) {
        return null;
    }
    if (node instanceof Y.XmlText) {
        return node.clone();
    }
    if (node instanceof Y.XmlElement) {
        const clone = new Y.XmlElement(node.nodeName);
        for (const [key, value] of Object.entries(node.getAttributes())) {
            if (value !== undefined) {
                clone.setAttribute(key, value);
            }
        }
        const children: (Y.XmlElement | Y.XmlText)[] = [];
        for (const child of node.toArray()) {
            const cleanChild = cloneCleanXmlNode(child, depth + 1);
            if (cleanChild !== null) {
                children.push(cleanChild);
            }
        }
        if (children.length > 0) {
            clone.insert(0, children);
        }
        return clone;
    }
    return null;
}

/** Copies of the editor content of `document`, ready to insert into another one. */
function clonedContent(document: Y.Doc): (Y.XmlElement | Y.XmlText)[] {
    const out: (Y.XmlElement | Y.XmlText)[] = [];
    for (const node of document.getXmlFragment(EDITOR_FIELD).toArray()) {
        const clean = cloneCleanXmlNode(node, 0);
        if (clean !== null) {
            out.push(clean);
        }
    }
    return out;
}

function hasUnknownRoots(document: Y.Doc): boolean {
    for (const key of document.share.keys()) {
        if (!ALLOWED_ROOT_FIELDS.has(key)) {
            return true;
        }
    }
    return false;
}

/**
 * Validates an incoming Yjs SyncStep2/Update payload before it mutates the live Y.Doc.
 * Rejects hidden top-level shared roots, Y.XmlHook nodes, and undefined mark attributes.
 */
function validateIncomingSyncUpdate(payload: Uint8Array): void {
    const decoded = Y.decodeUpdate(payload);
    for (const struct of decoded.structs) {
        if (!(struct instanceof Y.Item)) {
            continue;
        }
        if (typeof struct.parent === 'string' && !ALLOWED_ROOT_FIELDS.has(struct.parent)) {
            throw new Error(`Disallowed root shared type "${struct.parent}"`);
        }
        if (struct.content instanceof Y.ContentType && struct.content.type instanceof Y.XmlHook) {
            throw new Error('Disallowed Y.XmlHook node');
        }
        if (struct.content instanceof Y.ContentFormat) {
            const val = struct.content.value;
            if (val === undefined) {
                throw new Error('Invalid undefined mark attribute');
            }
            if (typeof val === 'object' && val !== null && Object.values(val).some((entry) => entry === undefined)) {
                throw new Error('Invalid undefined mark attribute value');
            }
        }
    }
}

/**
 * The days an exam was given on: a JSON field, and the same name as an attribute on every
 * question listing the days it came up on.
 */
const DAYS = 'sittings';

/** Builds a clean Y.Doc holding only allowed roots from `snapshot` (used for copies & hard resets). */
function buildCleanDoc(snapshot: Y.Doc, stripDays: boolean): Y.Doc {
    const clean = new Y.Doc();
    clean.transact(() => {
        const content = clean.getXmlFragment(EDITOR_FIELD);
        content.insert(0, clonedContent(snapshot));
        if (stripDays) {
            for (const node of content.toArray()) {
                if (node instanceof Y.XmlElement) {
                    node.removeAttribute(DAYS);
                }
            }
        }

        for (const field of JSON_FIELDS) {
            if (!stripDays || field !== DAYS) {
                clean.getArray(field).insert(0, snapshot.getArray(field).toArray().map(cloneValue));
            }
        }
    });
    return clean;
}

/**
 * A new document holding the content of `state`, for a reconstruction that starts as a copy of
 * an earlier one. The questions come along, the days do not: a copy is always another exam
 * period, so the days field stays empty and no question keeps its marks. Only this server can
 * build it, since Symfony cannot edit Yjs state. Nobody has the copy open yet, so it is built
 * apart from Hocuspocus and handed back for Symfony to store.
 */
export function freshCopy(state: Uint8Array): Y.Doc {
    const source = new Y.Doc();
    try {
        Y.applyUpdate(source, state);
        return buildCleanDoc(source, true);
    } finally {
        source.destroy();
    }
}

interface RestoreHelpers {
    backend: Backend;
    contributors: Map<string, Set<string>>;
    lastStoreError: Map<string, unknown>;
    sizes: Map<string, number>;
    pendingUpdateBytes: Map<string, number>;
    suppressedStores: WeakSet<Y.Doc>;
    clearRetryTimer: (documentName: string) => void;
    maxDocumentBytes: number;
    maxJsonBytes: number;
}

/**
 * Makes a live document look like `state` again, as one normal edit, so everyone who has it open
 * sees the change and it is stored like any other.
 *
 * When the existing Y.Doc cannot shrink back under `maxDocumentBytes` via in-place editing (for
 * instance after a multi-clientID tombstone flood or pre-existing hidden root shared types), falls
 * back to a clean-doc reset: writes a fresh Y.Doc directly to Symfony, unloads the bloated live
 * Y.Doc, and disconnects clients with CLOSE_DOCUMENT_RESET so they reload cleanly.
 */
export async function restoreDocument(
    hocuspocus: Hocuspocus,
    documentName: string,
    state: Uint8Array,
    helpers?: RestoreHelpers,
): Promise<void> {
    // Decode first: a broken update must fail before the live document is touched.
    const snapshot = new Y.Doc();
    try {
        Y.applyUpdate(snapshot, state);

        helpers?.lastStoreError.delete(documentName);
        helpers?.contributors.delete(documentName);
        helpers?.clearRetryTimer(documentName);

        let needsHardReset = false;
        const connection = await hocuspocus.openDirectConnection(documentName, {});
        try {
            await connection.transact((document) => {
                const content = document.getXmlFragment(EDITOR_FIELD);
                content.delete(0, content.length);
                content.insert(0, clonedContent(snapshot));

                for (const field of JSON_FIELDS) {
                    const items = document.getArray(field);
                    items.delete(0, items.length);
                    items.insert(0, snapshot.getArray(field).toArray().map(cloneValue));
                }

                if (document.share.has(POSITION_MIGRATIONS_FIELD)) {
                    document.getMap(POSITION_MIGRATIONS_FIELD).clear();
                }

                if (helpers) {
                    const afterSize = Y.encodeStateAsUpdate(document).byteLength;
                    const afterJsonSize = Buffer.byteLength(JSON.stringify(jsonCopy(document)), 'utf8');
                    if (
                        hasUnknownRoots(document)
                        || afterSize > helpers.maxDocumentBytes
                        || afterJsonSize > helpers.maxJsonBytes
                    ) {
                        needsHardReset = true;
                        helpers.suppressedStores.add(document);
                    }
                }
            });
        } finally {
            await connection.disconnect();
        }

        if (needsHardReset && helpers) {
            const clean = buildCleanDoc(snapshot, false);
            try {
                const cleanState = Y.encodeStateAsUpdate(clean);
                const cleanCopy = jsonCopy(clean);
                await helpers.backend.store(documentName, cleanState, { ...cleanCopy, contributors: [] });
                helpers.sizes.set(documentName, cleanState.byteLength);
                helpers.pendingUpdateBytes.delete(documentName);
                helpers.contributors.delete(documentName);
                helpers.lastStoreError.delete(documentName);

                const bloated = hocuspocus.documents.get(documentName);
                if (bloated) {
                    helpers.suppressedStores.add(bloated);
                    reconnectEveryone(hocuspocus, documentName, CLOSE_DOCUMENT_RESET);
                    hocuspocus.documents.delete(documentName);
                    bloated.destroy();
                }
                return;
            } finally {
                clean.destroy();
            }
        }

        const storeError = helpers?.lastStoreError.get(documentName);
        if (storeError !== undefined) {
            helpers?.lastStoreError.delete(documentName);
            throw storeError;
        }
    } finally {
        snapshot.destroy();
    }
}

/** A TipTap JSON block as the Yjs structure TipTap's Collaboration extension keeps. */
function yjsNode(node: AppendNode): Y.XmlElement | Y.XmlText {
    if (node.type === 'text') {
        return new Y.XmlText(node.text ?? '');
    }
    const element = new Y.XmlElement(node.type);
    for (const [key, value] of Object.entries(node.attrs ?? {})) {
        // Yjs keeps any JSON value; only its TypeScript declaration says string.
        element.setAttribute(key, value as string);
    }
    if (node.content && node.content.length > 0) {
        element.insert(0, node.content.map(yjsNode));
    }
    return element;
}

/** How two people write the same day: "Ma. 11 jan" and "ma 11 jan". */
function dayKey(label: string): string {
    return label.toLocaleLowerCase('nl').replaceAll('.', '').replace(/\s+/g, ' ').trim();
}

/**
 * Adds blocks at the end of a document as one normal edit, so nothing anyone typed is touched and
 * everyone who has it open sees them arrive. All of it happens in one transaction on this server,
 * which is what makes it safe to repeat: a block whose `id` is already in the document is skipped.
 *
 * The day is looked up, and added only when the document has none written in one of its ways; every
 * added block is marked with it. Returns the ids that were really added.
 */
export function appendNodes(document: Y.Doc, { nodes, day }: Pick<AppendRequest, 'nodes' | 'day'>): string[] {
    const content = document.getXmlFragment(EDITOR_FIELD);
    const present = new Set<unknown>();
    for (const node of content.toArray()) {
        if (node instanceof Y.XmlElement) {
            present.add(node.getAttribute('id'));
        }
    }
    const fresh = nodes.filter((node, index) => {
        const id = node.attrs?.id;
        return !present.has(id) && nodes.findIndex((other) => other.attrs?.id === id) === index;
    });
    if (fresh.length === 0) {
        return [];
    }

    let dayId: string | null = null;
    if (day !== null) {
        const days = document.getArray<unknown>(DAYS);
        const keys = new Set([day.label, ...day.aliases].map(dayKey));
        for (const entry of days.toArray()) {
            const label = entry instanceof Y.Map ? entry.get('label') : null;
            const id = entry instanceof Y.Map ? entry.get('id') : null;
            if (typeof label === 'string' && typeof id === 'string' && (id === day.id || keys.has(dayKey(label)))) {
                dayId = id;
                break;
            }
        }
        if (dayId === null) {
            dayId = day.id;
            const entry = new Y.Map<string>();
            entry.set('id', day.id);
            entry.set('label', day.label);
            days.push([entry]);
        }
    }

    content.push(fresh.map((node) => {
        const element = yjsNode(node) as Y.XmlElement;
        element.setAttribute(DAYS, (dayId === null ? [] : [dayId]) as unknown as string);
        return element;
    }));

    return fresh.map((node) => String(node.attrs?.id));
}

export function createCollabServer(options: CollabServerOptions): Server<ConnectionContext> {
    const log = options.log ?? console;
    const now = options.now ?? Date.now;

    /** Per document: ids of the users who changed it since the last store. */
    const contributors = new Map<string, Set<string>>();
    /** Per document: error thrown by the most recent onStoreDocument call, if it failed. */
    const lastStoreError = new Map<string, unknown>();
    /** Old Y.Docs replaced by a hard reset whose final onStoreDocument must not overwrite Symfony. */
    const suppressedStores = new WeakSet<Y.Doc>();
    /** Retry timers for documents whose last store failed transiently. */
    const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
    /** Approximate incoming update bytes since last load/store, for burst-bloat detection. */
    const pendingUpdateBytes = new Map<string, number>();

    /** Awareness ownership: pins each WebSocket connection (socketId) to a single Yjs clientID. */
    const socketClientIds = new Map<string, number>();
    const clientIdOwners = new Map<number, string>();

    const isPastLock = (identity: CollabIdentity): boolean =>
        identity.editableUntil !== undefined && now() / 1000 >= identity.editableUntil;

    /**
     * Per document: the effective size when it was last loaded or stored. Kept after the
     * document is unloaded, so a browser reconnecting to an oversized one is read-only from the
     * start instead of being let in and closed again, over and over. One number per document.
     */
    const sizes = new Map<string, number>();
    const maxDocumentBytes = options.maxDocumentBytes ?? MAX_DOCUMENT_BYTES;
    const maxJsonBytes = options.maxJsonBytes ?? Math.min(maxDocumentBytes * 3, MAX_JSON_BYTES);
    const maxMessageBytes = options.maxMessageBytes ?? MAX_MESSAGE_BYTES;
    const storeRetryDelayMs = options.storeRetryDelayMs ?? 5_000;
    const isTooLarge = (documentName: string): boolean => (sizes.get(documentName) ?? 0) > maxDocumentBytes;

    /** `append` of the internal routes: only answers once Symfony has stored the result. */
    const append = async (instance: Hocuspocus, documentName: string, request: AppendRequest): Promise<string[]> => {
        const identity: CollabIdentity = { userId: request.userId, name: '', document: documentName, mode: 'edit' };
        const connection = await instance.openDirectConnection(documentName, { identity } satisfies ConnectionContext);
        let added: string[] = [];
        try {
            // Known since the document was loaded, just now or by whoever has it open.
            if (isTooLarge(documentName)) {
                throw new DocumentClosedError(`"${documentName}" is too large`);
            }
            await connection.transact((document) => {
                added = appendNodes(document, request);
            });
        } finally {
            await connection.disconnect();
        }

        // A failed store is retried by this server on its own, but whoever asked must not hear
        // "done" before that; asking again adds nothing twice.
        const storeError = lastStoreError.get(documentName);
        if (storeError !== undefined) {
            throw storeError;
        }

        return added;
    };

    const clearRetryTimer = (documentName: string) => {
        const timer = retryTimers.get(documentName);
        if (timer !== undefined) {
            clearTimeout(timer);
            retryTimers.delete(documentName);
        }
    };

    const releaseSocketAwareness = (socketId: string) => {
        const ownedClientId = socketClientIds.get(socketId);
        if (ownedClientId !== undefined) {
            socketClientIds.delete(socketId);
            if (clientIdOwners.get(ownedClientId) === socketId) {
                clientIdOwners.delete(ownedClientId);
            }
        }
    };

    const scheduleStoreRetry = (instance: Hocuspocus, documentName: string) => {
        if (retryTimers.has(documentName)) {
            return;
        }
        const timer = setTimeout(() => {
            retryTimers.delete(documentName);
            const document = instance.documents.get(documentName);
            if (!document || document.isDestroyed || suppressedStores.has(document)) {
                return;
            }
            void instance.storeDocumentHooks(
                document,
                {
                    clientsCount: document.getConnectionsCount(),
                    document,
                    documentName,
                    instance,
                    lastContext: {} as ConnectionContext,
                    lastTransactionOrigin: { source: 'local' },
                },
                true,
            );
        }, storeRetryDelayMs);
        timer.unref?.();
        retryTimers.set(documentName, timer);
    };

    return new Server<ConnectionContext>({
        name: 'burgieclan-collab',
        port: options.port,
        quiet: true,
        stopOnSignals: options.stopOnSignals ?? true,
        debounce: options.debounce,
        maxDebounce: options.maxDebounce,
        // Cap WebSocket frames at the transport layer (ws) so unauthenticated peers cannot send
        // 100 MiB frames before onAuthenticate / beforeHandleMessage run. Leaves headroom above
        // maxMessageBytes so slightly oversized authenticated frames reach beforeHandleMessage
        // and receive CLOSE_MESSAGE_TOO_LARGE cleanly.
        websocketOptions: { maxPayload: maxMessageBytes * 2 },

        /**
         * Every connection brings a token from POST /api/collab/token. Symfony already decided
         * whether this user may open this document and whether they may edit it; we only check
         * that Symfony signed the token and that it was issued for this document.
         */
        async onAuthenticate({ token, documentName, connectionConfig }) {
            let identity: CollabIdentity;
            try {
                identity = await verifyCollabToken(token, options.secret);
            } catch (error) {
                log.warn(`Rejected connection to "${documentName}": ${(error as Error).message}`);
                throw error;
            }

            if (identity.document !== documentName) {
                log.warn(`Rejected connection to "${documentName}": token was issued for "${identity.document}"`);
                throw new Error('Token was issued for another document');
            }

            // Hocuspocus drops document updates from read-only connections; awareness (the
            // cursor) still goes through.
            connectionConfig.readOnly = identity.mode !== 'edit' || isPastLock(identity) || isTooLarge(documentName);

            return { identity } satisfies ConnectionContext;
        },

        /**
         * A connection opened before its document locked must not keep editing after. The token
         * says when the lock is; from then on its changes are dropped and it is closed, so the
         * browser reconnects and gets a read-only token. (When a moderator locks early, Symfony
         * asks us to close the connections instead, see internal.ts.)
         *
         * The same goes for a document that turns out to be too large once it is loaded: the
         * first connection to it was let in before its size was known.
         */
        async beforeHandleMessage({ connection, context, documentName, update }) {
            if (update.byteLength > maxMessageBytes) {
                log.warn(`Rejected oversized message (${update.byteLength} bytes) on "${documentName}"`);
                connection.webSocket.close(CLOSE_MESSAGE_TOO_LARGE.code, CLOSE_MESSAGE_TOO_LARGE.reason);
                throw new Error(`Message exceeds ${maxMessageBytes} bytes`);
            }
            if (connection.readOnly) {
                return;
            }
            const identity = (context as Partial<ConnectionContext> | undefined)?.identity;
            const pastLock = identity !== undefined && isPastLock(identity);
            if (!pastLock && !isTooLarge(documentName)) {
                return;
            }

            connection.readOnly = true;
            setTimeout(() => connection.webSocket.close(CLOSE_ACCESS_CHANGED.code, CLOSE_ACCESS_CHANGED.reason), 0);
        },

        /**
         * Validates incoming Yjs SyncStep2 (1) and Update (2) payloads before they mutate the live
         * document: blocks hidden root shared types, Y.XmlHook nodes, undefined mark attributes,
         * and burst writes that would push the document past MAX_DOCUMENT_BYTES before the next
         * debounced store.
         */
        async beforeSync({ connection, document, documentName, type, payload }) {
            if (connection.readOnly || (type !== 1 && type !== 2) || payload.byteLength === 0) {
                return;
            }

            try {
                validateIncomingSyncUpdate(payload);
            } catch (error) {
                log.warn(`Rejected invalid Yjs update on "${documentName}": ${(error as Error).message}`);
                throw error;
            }

            const approxPending = (pendingUpdateBytes.get(documentName) ?? 0) + payload.byteLength;
            pendingUpdateBytes.set(documentName, approxPending);
            const baseline = sizes.get(documentName) ?? 0;

            if (baseline + approxPending > maxDocumentBytes) {
                const exactSize = Y.encodeStateAsUpdate(document).byteLength;
                // Allow a single final update to trip the too-large lockout cleanly, but block
                // burst floods that would blow past Symfony's 5 MB storage limit before storing.
                if (exactSize > maxDocumentBytes) {
                    sizes.set(documentName, exactSize);
                    connection.readOnly = true;
                    setTimeout(() => connection.webSocket.close(CLOSE_ACCESS_CHANGED.code, CLOSE_ACCESS_CHANGED.reason), 0);
                    throw new Error('Document exceeded maximum size');
                }
            }
        },

        /** Says why editing is closed, to everyone who opens a document that grew too large. */
        async connected({ connection, documentName }) {
            if (isTooLarge(documentName)) {
                connection.sendStateless(TOO_LARGE_MESSAGE);
                // If this connection opened before the document's size was known (e.g. first
                // visitor after a collab restart), immediately downgrade & reconnect read-only.
                if (!connection.readOnly) {
                    connection.readOnly = true;
                    setTimeout(() => connection.webSocket.close(CLOSE_ACCESS_CHANGED.code, CLOSE_ACCESS_CHANGED.reason), 0);
                }
            }
        },

        /**
         * A throw here closes the connections instead of opening an empty document: the next
         * store would otherwise write that empty document over the real one.
         */
        async onLoadDocument({ documentName }) {
            try {
                const state = await options.backend.load(documentName);
                sizes.set(documentName, state?.byteLength ?? 0);
                pendingUpdateBytes.delete(documentName);

                return state ?? undefined;
            } catch (error) {
                log.error(`Could not load "${documentName}":`, error);
                throw error;
            }
        },

        /** Remembers who changed what, for the history moderators see. */
        async onChange({ documentName, context }) {
            const userId = (context as Partial<ConnectionContext> | undefined)?.identity?.userId;
            if (!userId) {
                return;
            }

            const ids = contributors.get(documentName) ?? new Set<string>();
            ids.add(userId);
            contributors.set(documentName, ids);
        },

        /**
         * Runs a moment after edits stop (debounce), at least every maxDebounce while they keep
         * coming, and when the last person leaves. Sends the Yjs state, which is the source of
         * truth, together with a JSON copy for rendering and search, and who changed it.
         */
        async onStoreDocument({ documentName, document, instance }) {
            if (suppressedStores.has(document)) {
                return;
            }

            clearRetryTimer(documentName);
            const state = Y.encodeStateAsUpdate(document);
            const copy = jsonCopy(document);
            const jsonBytes = Buffer.byteLength(JSON.stringify(copy), 'utf8');
            const effectiveSize = jsonBytes > maxJsonBytes
                ? Math.max(state.byteLength, maxDocumentBytes + 1)
                : state.byteLength;
            const wasTooLarge = isTooLarge(documentName);
            const changedBy = contributors.get(documentName) ?? new Set<string>();
            contributors.delete(documentName);
            pendingUpdateBytes.delete(documentName);
            lastStoreError.delete(documentName);

            let storeRejected413 = false;
            try {
                // If JSON amplification blew past our safe JSON limit, still persist the state
                // safely (or fall back to null JSON if it would exceed Symfony's 15 MB cap) so the
                // lockout state is recorded and editing closes immediately.
                const payloadCopy = jsonBytes > MAX_JSON_BYTES * 2
                    ? { content: null, fields: {}, contributors: [...changedBy] }
                    : { ...copy, contributors: [...changedBy] };
                await options.backend.store(documentName, state, payloadCopy);
            } catch (error) {
                if (error instanceof BackendError && error.status === 410) {
                    // Document was deleted in Symfony: disconnect everyone and return cleanly so
                    // Hocuspocus unloads it instead of leaking it in memory forever.
                    contributors.delete(documentName);
                    sizes.delete(documentName);
                    lastStoreError.delete(documentName);
                    reconnectEveryone(instance, documentName, CLOSE_ACCESS_CHANGED);
                    log.info(`"${documentName}" was deleted in backend (410); unloading`);
                    return;
                }

                if (error instanceof BackendError && error.status === 413) {
                    storeRejected413 = true;
                }

                lastStoreError.set(documentName, error);
                const pending = contributors.get(documentName) ?? new Set<string>();
                changedBy.forEach((id) => pending.add(id));
                contributors.set(documentName, pending);

                if (!(error instanceof BackendError) || error.status >= 500) {
                    scheduleStoreRetry(instance, documentName);
                }

                log.error(`Could not store "${documentName}":`, error);
                throw error;
            } finally {
                if (!suppressedStores.has(document)) {
                    const nextSize = storeRejected413
                        ? Math.max(effectiveSize, maxDocumentBytes + 1)
                        : effectiveSize;
                    sizes.set(documentName, nextSize);
                    if (isTooLarge(documentName) !== wasTooLarge) {
                        if (wasTooLarge) {
                            log.info(`"${documentName}" is back under ${maxDocumentBytes} bytes; editing is open again`);
                        } else {
                            log.warn(
                                `"${documentName}" grew to ${state.byteLength} bytes (JSON ${jsonBytes} bytes); editing is closed until it is rolled back`,
                            );
                        }
                        // Everyone reconnects and gets the access that fits the new size.
                        reconnectEveryone(instance, documentName);
                    }
                }
            }
        },

        /**
         * Pins each connection to a single awareness clientID, blocks cross-client removals or
         * spoofing, whitelists only cursor/user fields, and stamps the verified display name from
         * the token so nobody can impersonate or erase another collaborator's cursor.
         */
        async beforeHandleAwareness({ context, socketId, states, removedClients }) {
            if (!context || !socketId) {
                return;
            }

            let ownedClientId = socketClientIds.get(socketId);

            // Prevent removing any clientID this socket does not own.
            for (const removedId of [...removedClients]) {
                if (removedId !== ownedClientId) {
                    removedClients.delete(removedId);
                }
            }

            for (const [clientId, state] of [...states.entries()]) {
                if (ownedClientId === undefined) {
                    const existingOwner = clientIdOwners.get(clientId);
                    if (existingOwner !== undefined && existingOwner !== socketId) {
                        states.delete(clientId);
                        continue;
                    }
                    ownedClientId = clientId;
                    socketClientIds.set(socketId, clientId);
                    clientIdOwners.set(clientId, socketId);
                } else if (clientId !== ownedClientId) {
                    states.delete(clientId);
                    continue;
                }

                const sanitized: Record<string, unknown> = {};
                if (state.user !== undefined) {
                    const claimed = typeof state.user === 'object' && state.user !== null
                        ? state.user as Record<string, unknown>
                        : {};
                    const color = typeof claimed.color === 'string' && CARET_COLOR.test(claimed.color)
                        ? claimed.color
                        : FALLBACK_CARET_COLOR;
                    sanitized.user = { name: context.identity.name, color };
                }
                if (state.cursor !== undefined && state.cursor !== null && typeof state.cursor === 'object') {
                    try {
                        if (Buffer.byteLength(JSON.stringify(state.cursor), 'utf8') <= MAX_CURSOR_BYTES) {
                            sanitized.cursor = state.cursor;
                        }
                    } catch {
                        // Drop non-serializable cursor payloads.
                    }
                } else if (state.cursor === null) {
                    sanitized.cursor = null;
                }

                states.set(clientId, sanitized);
            }
        },

        async onDisconnect({ socketId }) {
            if (socketId) {
                releaseSocketAwareness(socketId);
            }
        },

        async afterUnloadDocument({ documentName }) {
            clearRetryTimer(documentName);
            pendingUpdateBytes.delete(documentName);
            const err = lastStoreError.get(documentName);
            // If an unpersisted 413 spike caused the lockout and the doc has now unloaded, clear
            // the stale size cache so the next visitor reads the true stored DB size.
            if (err instanceof BackendError && err.status === 413) {
                sizes.delete(documentName);
                lastStoreError.delete(documentName);
            }
        },

        async onDestroy() {
            for (const documentName of [...retryTimers.keys()]) {
                clearRetryTimer(documentName);
            }
            socketClientIds.clear();
            clientIdOwners.clear();
        },

        /**
         * Plain HTTP: a health check for Docker, and the internal routes Symfony calls. Rejecting
         * without an error stops Hocuspocus from writing its default response after ours.
         */
        async onRequest({ request, response, instance }) {
            let path: string;
            try {
                path = new URL(request.url ?? '/', 'http://collab').pathname;
            } catch {
                response.writeHead(400).end();
                return Promise.reject();
            }
            if (path === '/health' || path === '/collab/health') {
                response.writeHead(200, { 'Content-Type': 'application/json' });
                response.end(JSON.stringify({ status: 'ok' }));

                return Promise.reject();
            }

            const handled = await handleInternalRequest(request, response, options.secret, {
                restore: (documentName, state) => restoreDocument(instance, documentName, state, {
                    backend: options.backend,
                    contributors,
                    lastStoreError,
                    sizes,
                    pendingUpdateBytes,
                    suppressedStores,
                    clearRetryTimer,
                    maxDocumentBytes,
                    maxJsonBytes,
                }),
                append: (documentName, request) => append(instance, documentName, request),
                disconnect: async (documentName) => reconnectEveryone(instance, documentName),
                broadcast: (documentName, message) => instance.documents.get(documentName)?.broadcastStateless(message),
                copy: (state) => {
                    const copy = freshCopy(state);
                    try {
                        return { state: Y.encodeStateAsUpdate(copy), ...jsonCopy(copy) };
                    } finally {
                        copy.destroy();
                    }
                },
            }, log);

            return handled ? Promise.reject() : undefined;
        },
    });
}
