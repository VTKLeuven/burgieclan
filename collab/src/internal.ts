import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { HEADER_SIGNATURE, HEADER_TIMESTAMP, signRequest } from './backend.ts';
import { MIN_SECRET_BYTES } from './config.ts';

/**
 * Routes Symfony calls on this server, for the changes it starts itself
 * (App\Service\Collab\CollabServerClient):
 *
 *   POST /internal/documents/{name}/restore      {"state": "<base64 Yjs update>"}
 *   POST /internal/documents/{name}/disconnect
 *   POST /internal/documents/{name}/broadcast    {...}, any small JSON object
 *   POST /internal/documents/{name}/copy         {"state": "<base64 Yjs update>"}
 *        → 200 {"state": "<base64>", "content": {...}, "fields": {...}}: a new document {name}
 *          built from that state without the exam days (freshCopy), for Symfony to store.
 *   POST /internal/documents/{name}/append       {"nodes": [...], "day": {...} | null, "userId": "12"}
 *        → 200 {"added": ["<id>", ...]}, once it is stored: blocks added at the end of a live
 *          document, 409 when that document is closed because it grew too large.
 *
 * Requests are signed exactly like the ones this server sends to Symfony (backend.ts), and
 * checked like Symfony checks those (CollabRequestSignature): same secret, same clock skew.
 *
 * Only Symfony reaches these, over the internal Docker network. The public nginx proxies
 * /collab/... here, so these paths are not even reachable from outside; the signature is the
 * second lock.
 */

/** How far Symfony's clock may drift from ours, in seconds. Same as CollabRequestSignature::MAX_SKEW. */
export const MAX_SKEW_SECONDS = 300;

/** A restore carries a whole document; CollabDocumentController::MAX_STATE_BYTES is 5 MB, base64 adds a third. */
export const MAX_BODY_BYTES = 8 * 1024 * 1024;

/** A broadcast is a notification, like {"type": "question-activity", "uid": "…"}, never content. */
export const MAX_BROADCAST_BYTES = 4096;

/** An append is what one student typed after an exam: a handful of questions, as text. */
export const MAX_APPEND_BYTES = 256 * 1024;

const DOCUMENT_NAME = /^[a-z0-9][a-z0-9-]{0,99}$/;
const ROUTE = /^\/internal\/documents\/([^/]+)\/(restore|disconnect|broadcast|copy|append)$/;
const BASE64_STATE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** A block as TipTap JSON, without marks: only elements, their attributes and plain text. */
export interface AppendNode {
    type: string;
    attrs?: Record<string, string | number | boolean>;
    text?: string;
    content?: AppendNode[];
}

/**
 * The day the appended blocks belong to. `aliases` are the ways people write that same day: when
 * the document already has one of them, it is used instead of adding a twin.
 */
export interface AppendDay {
    id: string;
    label: string;
    aliases: string[];
}

export interface AppendRequest {
    /** Top-level blocks, each with a permanent `attrs.id`. One that is already there is skipped. */
    nodes: AppendNode[];
    day: AppendDay | null;
    /** Whose change this is, for the history moderators see. */
    userId: string;
}

/** Appending is refused: the document takes no edits (it grew too large). */
export class DocumentClosedError extends Error {}

export interface InternalActions {
    /** Add blocks at the end of a live document; answers with the ids it really added. */
    append(documentName: string, request: AppendRequest): Promise<string[]>;
    /** Replace the content of a live document with an earlier state. */
    restore(documentName: string, state: Uint8Array): Promise<void>;
    /** Close every connection to a document so clients reconnect with a fresh token. */
    disconnect(documentName: string): Promise<void>;
    /**
     * Send `message` (JSON text) as a stateless message to everyone who has the document open.
     * Does nothing when nobody does; never loads a document just for this.
     */
    broadcast(documentName: string, message: string): void;
    /** Build a new document from `state`, for a reconstruction that starts as a copy. */
    copy(state: Uint8Array): { state: Uint8Array; content: unknown; fields: Record<string, unknown> };
}

function hasFreshSignatureHeaders(headers: IncomingMessage['headers'], now = Date.now()): boolean {
    const signature = headers[HEADER_SIGNATURE.toLowerCase()];
    const timestamp = headers[HEADER_TIMESTAMP.toLowerCase()];

    if (typeof signature !== 'string' || typeof timestamp !== 'string' || !/^\d{1,12}$/.test(timestamp)) {
        return false;
    }

    return Math.abs(Math.floor(now / 1000) - Number(timestamp)) <= MAX_SKEW_SECONDS;
}

export function isValidSignature(
    secret: string,
    method: string,
    path: string,
    headers: IncomingMessage['headers'],
    body: string,
    now = Date.now(),
): boolean {
    if (Buffer.byteLength(secret) < MIN_SECRET_BYTES || !hasFreshSignatureHeaders(headers, now)) {
        return false;
    }

    const signature = headers[HEADER_SIGNATURE.toLowerCase()] as string;
    const timestamp = headers[HEADER_TIMESTAMP.toLowerCase()] as string;
    const expected = Buffer.from(signRequest(secret, method, path, Number(timestamp), body));
    const given = Buffer.from(signature);

    return expected.length === given.length && timingSafeEqual(expected, given);
}

class BodyTooLargeError extends Error {}

async function readBody(request: IncomingMessage, maxBytes = MAX_BODY_BYTES): Promise<string> {
    const chunks: Buffer[] = [];
    let size = 0;
    let exceeded = false;
    const hardLimit = Math.max(maxBytes, 64 * 1024);

    for await (const chunk of request) {
        size += (chunk as Buffer).length;
        if (size > maxBytes) {
            exceeded = true;
            if (size > hardLimit) {
                request.destroy();
                throw new BodyTooLargeError();
            }
            continue;
        }
        chunks.push(chunk as Buffer);
    }

    if (exceeded) {
        throw new BodyTooLargeError();
    }

    return Buffer.concat(chunks).toString('utf8');
}

function reply(response: ServerResponse, status: number, detail?: string): void {
    if (detail === undefined) {
        response.writeHead(status).end();
        return;
    }
    response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ detail }));
}

const NODE_TYPE = /^[A-Za-z]{1,40}$/;
const NODE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_APPEND_DEPTH = 8;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseNode(value: unknown, depth = 0): AppendNode | null {
    if (!isRecord(value) || depth > MAX_APPEND_DEPTH || typeof value.type !== 'string' || !NODE_TYPE.test(value.type)) {
        return null;
    }
    if (value.type === 'text') {
        return typeof value.text === 'string' && value.text !== '' ? { type: 'text', text: value.text } : null;
    }
    const node: AppendNode = { type: value.type };
    if (value.attrs !== undefined) {
        if (!isRecord(value.attrs)) {
            return null;
        }
        node.attrs = {};
        for (const [key, attribute] of Object.entries(value.attrs)) {
            if (typeof attribute !== 'string' && typeof attribute !== 'number' && typeof attribute !== 'boolean') {
                return null;
            }
            node.attrs[key] = attribute;
        }
    }
    if (value.content !== undefined) {
        if (!Array.isArray(value.content)) {
            return null;
        }
        const content = value.content.map((child) => parseNode(child, depth + 1));
        if (content.includes(null)) {
            return null;
        }
        node.content = content as AppendNode[];
    }
    return node;
}

/** The body of an append, or null when anything about it is off. */
function parseAppend(value: unknown): AppendRequest | null {
    if (!isRecord(value) || !Array.isArray(value.nodes) || value.nodes.length === 0) {
        return null;
    }
    if (typeof value.userId !== 'string' || !/^[1-9]\d{0,17}$/.test(value.userId)) {
        return null;
    }
    const nodes: AppendNode[] = [];
    for (const raw of value.nodes) {
        const node = parseNode(raw);
        if (node === null || node.type === 'text' || typeof node.attrs?.id !== 'string' || !NODE_ID.test(node.attrs.id)) {
            return null;
        }
        nodes.push(node);
    }
    let day: AppendDay | null = null;
    if (value.day !== null && value.day !== undefined) {
        const { day: raw } = value;
        if (
            !isRecord(raw)
            || typeof raw.id !== 'string' || !NODE_ID.test(raw.id)
            || typeof raw.label !== 'string' || raw.label.trim() === ''
            || !Array.isArray(raw.aliases) || !raw.aliases.every((alias) => typeof alias === 'string')
        ) {
            return null;
        }
        day = { id: raw.id, label: raw.label.trim(), aliases: raw.aliases as string[] };
    }
    return { nodes, day, userId: value.userId };
}

/**
 * Answers the request if it is one of the internal routes. Returns false for anything else, so
 * the caller can let Hocuspocus handle it.
 */
export async function handleInternalRequest(
    request: IncomingMessage,
    response: ServerResponse,
    secret: string,
    actions: InternalActions,
    log: Pick<Console, 'warn' | 'error'>,
): Promise<boolean> {
    let path: string;
    try {
        path = new URL(request.url ?? '/', 'http://collab').pathname;
    } catch {
        reply(response, 400);
        return true;
    }
    if (!path.startsWith('/internal/')) {
        return false;
    }

    const match = ROUTE.exec(path);
    if (!match || request.method !== 'POST') {
        reply(response, 404);
        return true;
    }

    if (!hasFreshSignatureHeaders(request.headers)) {
        log.warn(`Rejected unsigned or badly signed request to ${path}`);
        reply(response, 401);
        return true;
    }

    const action = match[2];
    const bodyLimit = action === 'broadcast'
        ? MAX_BROADCAST_BYTES
        : action === 'disconnect'
            ? 1024
            : action === 'append'
                ? MAX_APPEND_BYTES
                : MAX_BODY_BYTES;

    let body: string;
    try {
        body = await readBody(request, bodyLimit);
    } catch (error) {
        if (error instanceof BodyTooLargeError && action === 'broadcast') {
            reply(response, 400, `Expected a JSON object of at most ${MAX_BROADCAST_BYTES} bytes.`);
        } else {
            reply(response, error instanceof BodyTooLargeError ? 413 : 400);
        }
        return true;
    }

    if (!isValidSignature(secret, 'POST', path, request.headers, body)) {
        log.warn(`Rejected unsigned or badly signed request to ${path}`);
        reply(response, 401);
        return true;
    }

    let documentName = '';
    try {
        documentName = decodeURIComponent(match[1] ?? '');
    } catch {
        reply(response, 404);
        return true;
    }
    if (!DOCUMENT_NAME.test(documentName)) {
        reply(response, 404);
        return true;
    }

    try {
        if (match[2] === 'disconnect') {
            await actions.disconnect(documentName);
            reply(response, 204);
            return true;
        }

        if (match[2] === 'broadcast' && Buffer.byteLength(body, 'utf8') > MAX_BROADCAST_BYTES) {
            reply(response, 400, `Expected a JSON object of at most ${MAX_BROADCAST_BYTES} bytes.`);
            return true;
        }

        let payload: unknown;
        try {
            payload = JSON.parse(body);
        } catch {
            payload = null;
        }

        if (match[2] === 'broadcast') {
            if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
                reply(response, 400, `Expected a JSON object of at most ${MAX_BROADCAST_BYTES} bytes.`);
                return true;
            }
            actions.broadcast(documentName, JSON.stringify(payload));
            reply(response, 204);
            return true;
        }
        if (match[2] === 'append') {
            const append = parseAppend(payload);
            if (append === null) {
                reply(response, 400, 'Expected {"nodes": [blocks with attrs.id], "day": {...} | null, "userId": "12"}.');
                return true;
            }
            const added = await actions.append(documentName, append);
            response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ added }));
            return true;
        }
        const state = typeof payload === 'object' && payload !== null && 'state' in payload ? payload.state : null;
        if (typeof state !== 'string' || state === '' || !BASE64_STATE.test(state)) {
            reply(response, 400, 'Expected {"state": "<base64 Yjs update>"}.');
            return true;
        }

        const decoded = new Uint8Array(Buffer.from(state, 'base64'));
        if (match[2] === 'copy') {
            const copy = actions.copy(decoded);
            response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
                state: Buffer.from(copy.state).toString('base64'),
                content: copy.content,
                fields: copy.fields,
            }));
            return true;
        }

        await actions.restore(documentName, decoded);
        reply(response, 204);
    } catch (error) {
        if (error instanceof DocumentClosedError) {
            reply(response, 409, 'This document is closed for editing.');
            return true;
        }
        log.error(`Internal request ${path} failed:`, error);
        reply(response, 500, 'The document could not be changed.');
    }

    return true;
}
