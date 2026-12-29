import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, afterEach, before, describe, it } from 'node:test';
import { HocuspocusProvider } from '@hocuspocus/provider';
import type { Server } from '@hocuspocus/server';
import { SignJWT } from 'jose';
import * as Y from 'yjs';
import { createBackend, HEADER_SIGNATURE, HEADER_TIMESTAMP, signRequest } from '../src/backend.ts';
import { createCollabServer, EDITOR_FIELD, jsonCopy, MAX_MESSAGE_BYTES, MAX_XML_DEPTH, POSITION_MIGRATIONS_FIELD, TOO_LARGE_MESSAGE, type ConnectionContext } from '../src/server.ts';
import { TOKEN_AUDIENCE, TOKEN_ISSUER } from '../src/token.ts';

/**
 * Runs the real collab server against a fake Symfony and real Hocuspocus clients, the way two
 * browsers would use it.
 */

const SECRET = 'test-collab-secret-0123456789abcdef0123456789';

// ---------------------------------------------------------------------------------------------
// Fake Symfony: keeps documents in memory and checks signatures like CollabRequestSignature.
// ---------------------------------------------------------------------------------------------

interface StoredDocument {
    state: Buffer;
    content: unknown;
    fields: Record<string, unknown>;
    contributors: string[];
}

interface FakeBackend {
    url: string;
    documents: Map<string, StoredDocument>;
    stores: { name: string; contributors: string[] }[];
    requests: { method: string; path: string }[];
    failLoadsFor: Set<string>;
    failStoresFor: Set<string>;
    goneFor: Set<string>;
    close(): Promise<void>;
}

async function readBody(request: IncomingMessage): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
        chunks.push(chunk as Buffer);
    }

    return Buffer.concat(chunks).toString('utf8');
}

async function startFakeBackend(): Promise<FakeBackend> {
    const documents = new Map<string, StoredDocument>();
    const stores: { name: string; contributors: string[] }[] = [];
    const requests: { method: string; path: string }[] = [];
    const failLoadsFor = new Set<string>();
    const failStoresFor = new Set<string>();
    const goneFor = new Set<string>();

    const server: HttpServer = createServer(async (request, response) => {
        const method = request.method ?? 'GET';
        const path = new URL(request.url ?? '/', 'http://backend').pathname;
        const body = await readBody(request);
        requests.push({ method, path });

        const timestamp = Number(request.headers[HEADER_TIMESTAMP.toLowerCase()]);
        const signature = request.headers[HEADER_SIGNATURE.toLowerCase()];
        if (signature !== signRequest(SECRET, method, path, timestamp, body)) {
            response.writeHead(401).end();
            return;
        }

        const match = /^\/internal\/collab\/documents\/([a-z0-9-]+)$/.exec(path);
        const name = match?.[1];
        if (!name) {
            response.writeHead(404).end();
            return;
        }

        if (method === 'GET') {
            if (failLoadsFor.has(name)) {
                response.writeHead(500).end();
                return;
            }
            const document = documents.get(name);
            if (!document) {
                response.writeHead(404).end();
                return;
            }
            response.writeHead(200, { 'Content-Type': 'application/octet-stream' }).end(document.state);
            return;
        }

        if (method === 'PUT') {
            if (goneFor.has(name)) {
                response.writeHead(410).end();
                return;
            }
            if (failStoresFor.has(name)) {
                response.writeHead(500).end();
                return;
            }
            const payload = JSON.parse(body) as Omit<StoredDocument, 'state'> & { state: string };
            documents.set(name, { ...payload, state: Buffer.from(payload.state, 'base64') });
            stores.push({ name, contributors: payload.contributors });
            response.writeHead(204).end();
            return;
        }

        response.writeHead(405).end();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;

    return {
        url: `http://127.0.0.1:${port}`,
        documents,
        stores,
        requests,
        failLoadsFor,
        failStoresFor,
        goneFor,
        close: () => new Promise((resolve) => server.close(() => resolve())),
    };
}

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

interface TokenClaims {
    doc: string;
    mode: 'edit' | 'view';
    name: string;
    sub: string;
    until: number;
}

/** Mints a token the way CollabTokenIssuer does. */
async function mintToken(claims: Partial<TokenClaims> = {}, options: { secret?: string; expiresIn?: string } = {}) {
    const { doc = 'collab-test', mode = 'edit', name = 'Alice', sub = '1', until } = claims;

    return new SignJWT({ doc, mode, name, ...(until === undefined ? {} : { until }) })
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setIssuer(TOKEN_ISSUER)
        .setAudience(TOKEN_AUDIENCE)
        .setSubject(sub)
        .setIssuedAt()
        .setExpirationTime(options.expiresIn ?? '10m')
        .sign(new TextEncoder().encode(options.secret ?? SECRET));
}

async function waitFor(check: () => boolean, what: string, timeout = 3000): Promise<void> {
    const deadline = Date.now() + timeout;
    while (!check()) {
        if (Date.now() > deadline) {
            throw new Error(`Timed out waiting for ${what}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
}

/** Appends a paragraph the way TipTap's Collaboration extension stores one. */
function addParagraph(doc: Y.Doc, text: string): void {
    const paragraph = new Y.XmlElement('paragraph');
    paragraph.insert(0, [new Y.XmlText(text)]);
    doc.getXmlFragment(EDITOR_FIELD).push([paragraph]);
}

function paragraphs(doc: Y.Doc): string[] {
    return doc.getXmlFragment(EDITOR_FIELD).toArray().map((node) =>
        node instanceof Y.XmlElement ? node.toArray().map((child) => child.toString()).join('') : '',
    );
}

let collabUrl = '';
const openProviders: HocuspocusProvider[] = [];

interface Client {
    provider: HocuspocusProvider;
    doc: Y.Doc;
    scope: string | undefined;
}

/** Connects like a browser does and resolves once the document is synced. */
function connect(name: string, token: string | (() => Promise<string>)): Promise<Client> {
    return new Promise((resolve, reject) => {
        const doc = new Y.Doc();
        let scope: string | undefined;
        const provider = new HocuspocusProvider({
            url: collabUrl,
            name,
            document: doc,
            token,
            onAuthenticated: (data) => {
                scope = data.scope;
            },
            onSynced: () => resolve({ provider, doc, scope }),
            onAuthenticationFailed: (data) => {
                provider.destroy();
                reject(new Error(`authentication failed: ${data.reason}`));
            },
        });
        openProviders.push(provider);
    });
}

/** Calls an internal route the way CollabServerClient in Symfony does. */
function internalRequest(path: string, body: unknown, secret = SECRET): Promise<Response> {
    const raw = typeof body === 'string' ? body : JSON.stringify(body);
    const timestamp = Math.floor(Date.now() / 1000);

    return fetch(collabUrl.replace('ws://', 'http://') + path, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            [HEADER_TIMESTAMP]: String(timestamp),
            [HEADER_SIGNATURE]: signRequest(secret, 'POST', path, timestamp, raw),
        },
        body: raw,
    });
}

// ---------------------------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------------------------

describe('collab server', () => {
    let backend: FakeBackend;
    let server: Server<ConnectionContext>;
    const warnings: string[] = [];
    /** Added to the server's clock, to get past a lock without waiting for it. */
    let clockOffset = 0;

    before(async () => {
        backend = await startFakeBackend();
        server = createCollabServer({
            port: 0,
            secret: SECRET,
            debounce: 50,
            maxDebounce: 200,
            stopOnSignals: false,
            backend: createBackend({ baseUrl: backend.url, secret: SECRET, retryDelay: 10 }),
            log: { info: () => {}, warn: (message: string) => warnings.push(message), error: () => {} },
            now: () => Date.now() + clockOffset,
            // Far above what the other tests write, easy to reach on purpose.
            maxDocumentBytes: 20_000,
            storeRetryDelayMs: 120,
        });
        await server.listen();
        collabUrl = `ws://127.0.0.1:${server.address.port}`;
    });

    afterEach(() => {
        for (const provider of openProviders.splice(0)) {
            provider.destroy();
        }
        clockOffset = 0;
    });

    after(async () => {
        await server.destroy();
        await backend.close();
    });

    it('signs requests exactly like the PHP side', () => {
        // Same vector as CollabRequestSignatureTest in the backend.
        assert.equal(
            signRequest(SECRET, 'put', '/internal/collab/documents/collab-test', 1700000000, '{"state":"AQI=","content":null}'),
            'sha256=d64da9e2d00802bb65daa29f5e5f5825d0fd7b57024116f9cb64ee7da8b7d161',
        );
    });

    it('answers the health check', async () => {
        const response = await fetch(`http://127.0.0.1:${server.address.port}/health`);
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { status: 'ok' });
    });

    it('shows one editor\'s changes to the other live', async () => {
        const alice = await connect('live-doc', await mintToken({ doc: 'live-doc', name: 'Alice', sub: '1' }));
        const bob = await connect('live-doc', await mintToken({ doc: 'live-doc', name: 'Bob', sub: '2' }));

        assert.equal(alice.scope, 'read-write');

        addParagraph(alice.doc, 'Vraag 1: bewijs de stelling');
        await waitFor(() => paragraphs(bob.doc).length === 1, 'Bob to receive Alice\'s paragraph');
        assert.deepEqual(paragraphs(bob.doc), ['Vraag 1: bewijs de stelling']);

        // Both typing in the same paragraph at once: Yjs merges, nobody loses text.
        const aliceText = alice.doc.getXmlFragment(EDITOR_FIELD).get(0) as Y.XmlElement;
        const bobText = bob.doc.getXmlFragment(EDITOR_FIELD).get(0) as Y.XmlElement;
        (aliceText.get(0) as Y.XmlText).insert(0, '[A] ');
        (bobText.get(0) as Y.XmlText).insert((bobText.get(0) as Y.XmlText).length, ' [B]');

        await waitFor(
            () => paragraphs(alice.doc)[0] === paragraphs(bob.doc)[0] && paragraphs(alice.doc)[0]?.includes('[B]') === true,
            'both edits to merge',
        );
        assert.equal(paragraphs(alice.doc)[0], '[A] Vraag 1: bewijs de stelling [B]');
    });

    it('stores the document with a TipTap JSON copy and loads it back for the next visitor', async () => {
        const alice = await connect('stored-doc', await mintToken({ doc: 'stored-doc' }));
        addParagraph(alice.doc, 'Hello');
        addParagraph(alice.doc, 'World');

        await waitFor(() => backend.documents.get('stored-doc')?.content !== undefined
            && JSON.stringify(backend.documents.get('stored-doc')?.content).includes('World'), 'the debounced store');

        assert.deepEqual(backend.documents.get('stored-doc')?.content, {
            type: 'doc',
            content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] },
                { type: 'paragraph', content: [{ type: 'text', text: 'World' }] },
            ],
        });

        // Everyone leaves, so the server unloads the document from memory ...
        alice.provider.destroy();
        await waitFor(() => server.hocuspocus.getDocumentsCount() === 0, 'the document to unload');

        // ... and the next visitor gets it from the backend.
        const loadsBefore = backend.requests.filter((r) => r.method === 'GET' && r.path.endsWith('/stored-doc')).length;
        const carol = await connect('stored-doc', await mintToken({ doc: 'stored-doc', name: 'Carol', sub: '3' }));
        assert.deepEqual(paragraphs(carol.doc), ['Hello', 'World']);
        assert.equal(backend.requests.filter((r) => r.method === 'GET' && r.path.endsWith('/stored-doc')).length, loadsBefore + 1);
    });

    it('fetches a fresh token on every connect when given a function', async () => {
        let calls = 0;
        const client = await connect('token-fn-doc', async () => {
            calls++;
            return mintToken({ doc: 'token-fn-doc' });
        });

        assert.equal(calls, 1);
        assert.equal(client.scope, 'read-write');
    });

    it('lets a view-only token watch but not change the document', async () => {
        const alice = await connect('readonly-doc', await mintToken({ doc: 'readonly-doc' }));
        const viewer = await connect('readonly-doc', await mintToken({ doc: 'readonly-doc', mode: 'view', name: 'Viewer', sub: '9' }));

        assert.equal(viewer.scope, 'readonly');

        addParagraph(viewer.doc, 'should not arrive');
        addParagraph(alice.doc, 'from alice');

        await waitFor(() => paragraphs(viewer.doc).includes('from alice'), 'the viewer to receive Alice\'s edit');
        await new Promise((resolve) => setTimeout(resolve, 200));

        assert.deepEqual(paragraphs(alice.doc), ['from alice']);
    });

    it('rejects tokens that are forged, expired, missing or for another document', async () => {
        await assert.rejects(connect('collab-test', await mintToken({}, { secret: 'x'.repeat(40) })), /authentication failed/);
        await assert.rejects(connect('collab-test', await mintToken({}, { expiresIn: '-1m' })), /authentication failed/);
        await assert.rejects(connect('collab-test', await mintToken({ doc: 'exam-1' })), /authentication failed/);
        await assert.rejects(connect('collab-test', ''), /authentication failed/);

        assert.ok(warnings.some((w) => w.includes('issued for "exam-1"')));
        assert.equal(server.hocuspocus.getDocumentsCount(), 0);
    });

    it('puts the name from the token on the cursor, whatever the browser claims', async () => {
        const alice = await connect('awareness-doc', await mintToken({ doc: 'awareness-doc', name: 'Alice' }));
        const bob = await connect('awareness-doc', await mintToken({ doc: 'awareness-doc', name: 'Bob', sub: '2' }));

        alice.provider.setAwarenessField('user', { name: 'Not Alice', color: '#ff0000' });

        const aliceId = alice.doc.clientID;
        await waitFor(() => bob.provider.awareness?.getStates().get(aliceId)?.user !== undefined, 'Alice\'s cursor to reach Bob');

        assert.deepEqual(bob.provider.awareness?.getStates().get(aliceId)?.user, { name: 'Alice', color: '#ff0000' });

        alice.provider.setAwarenessField('user', { name: 'Alice', color: 'javascript:alert(1)' });
        await waitFor(() => bob.provider.awareness?.getStates().get(aliceId)?.user?.color !== '#ff0000', 'the new colour');
        assert.equal(bob.provider.awareness?.getStates().get(aliceId)?.user?.color, '#5c6b7a');
    });

    it('refuses to open a document it cannot load, and never stores an empty one over it', async () => {
        backend.failLoadsFor.add('broken-doc');
        let synced = false;

        const doc = new Y.Doc();
        const provider = new HocuspocusProvider({
            url: collabUrl,
            name: 'broken-doc',
            document: doc,
            token: await mintToken({ doc: 'broken-doc' }),
            onSynced: () => {
                synced = true;
            },
        });
        openProviders.push(provider);
        addParagraph(doc, 'typed while the backend is down');

        await new Promise((resolve) => setTimeout(resolve, 500));

        assert.equal(synced, false);
        assert.equal(backend.documents.has('broken-doc'), false);
        assert.equal(backend.requests.some((r) => r.method === 'PUT' && r.path.endsWith('/broken-doc')), false);
    });
    it('sends who changed the document, and the days, along with each store', async () => {
        const alice = await connect('contrib-doc', await mintToken({ doc: 'contrib-doc', sub: '11' }));
        const bob = await connect('contrib-doc', await mintToken({ doc: 'contrib-doc', name: 'Bob', sub: '12' }));
        await connect('contrib-doc', await mintToken({ doc: 'contrib-doc', mode: 'view', name: 'Viewer', sub: '13' }));

        addParagraph(alice.doc, 'from alice');
        addParagraph(bob.doc, 'from bob');
        const day = new Y.Map<string>();
        day.set('id', 'd1');
        day.set('label', 'ma 20 jan');
        alice.doc.getArray('sittings').push([day]);

        await waitFor(() => JSON.stringify(backend.documents.get('contrib-doc')?.fields ?? {}).includes('ma 20 jan')
            && backend.stores.filter((s) => s.name === 'contrib-doc').flatMap((s) => s.contributors).includes('12'),
            'a store with both editors and the day');

        const everyone = new Set(backend.stores.filter((s) => s.name === 'contrib-doc').flatMap((s) => s.contributors));
        assert.deepEqual([...everyone].sort(), ['11', '12']);
        assert.deepEqual(backend.documents.get('contrib-doc')?.fields, { sittings: [{ id: 'd1', label: 'ma 20 jan' }] });

        // Each store only lists the editors since the one before.
        const storesBefore = backend.stores.length;
        addParagraph(bob.doc, 'bob again');
        await waitFor(() => backend.stores.length > storesBefore, 'the next store');
        assert.deepEqual(backend.stores.at(-1)?.contributors, ['12']);
    });

    it('rolls a live document back when Symfony asks, for everyone who has it open', async () => {
        const alice = await connect('restore-doc', await mintToken({ doc: 'restore-doc' }));
        addParagraph(alice.doc, 'good question');
        const day = new Y.Map<string>();
        day.set('id', 'd1');
        day.set('label', 'ma 20 jan');
        alice.doc.getArray('sittings').push([day]);
        await waitFor(() => JSON.stringify(backend.documents.get('restore-doc')?.content ?? {}).includes('good question'), 'the store');
        const goodState = backend.documents.get('restore-doc')!.state;

        // Vandalised: content and days gone, something else in their place.
        const fragment = alice.doc.getXmlFragment(EDITOR_FIELD);
        fragment.delete(0, fragment.length);
        alice.doc.getArray('sittings').delete(0, 1);
        addParagraph(alice.doc, 'spam');
        const bob = await connect('restore-doc', await mintToken({ doc: 'restore-doc', name: 'Bob', sub: '2' }));
        assert.deepEqual(paragraphs(bob.doc), ['spam']);

        const response = await internalRequest('/internal/documents/restore-doc/restore', { state: goodState.toString('base64') });
        assert.equal(response.status, 204);

        await waitFor(() => paragraphs(bob.doc).join() === 'good question', 'Bob to see the restored content');
        assert.deepEqual(paragraphs(alice.doc), ['good question']);
        assert.deepEqual(bob.doc.getArray('sittings').toJSON(), [{ id: 'd1', label: 'ma 20 jan' }]);

        // And the result is stored like any edit.
        await waitFor(() => !JSON.stringify(backend.documents.get('restore-doc')?.content).includes('spam'), 'the store');
    });

    it('restores a document nobody has open by loading it first', async () => {
        const source = new Y.Doc();
        addParagraph(source, 'old version');
        const current = new Y.Doc();
        addParagraph(current, 'current version');
        backend.documents.set('closed-doc', {
            state: Buffer.from(Y.encodeStateAsUpdate(current)),
            content: null,
            fields: {},
            contributors: [],
        });

        const response = await internalRequest('/internal/documents/closed-doc/restore', {
            state: Buffer.from(Y.encodeStateAsUpdate(source)).toString('base64'),
        });
        assert.equal(response.status, 204);

        await waitFor(() => JSON.stringify(backend.documents.get('closed-doc')?.content ?? {}).includes('old version'), 'the store');
        const reloaded = new Y.Doc();
        Y.applyUpdate(reloaded, backend.documents.get('closed-doc')!.state);
        assert.deepEqual(paragraphs(reloaded), ['old version']);

        // When storing the restored document fails, Symfony is told (500) instead of getting 204.
        backend.failStoresFor.add('closed-doc');
        const failedRestore = await internalRequest('/internal/documents/closed-doc/restore', {
            state: Buffer.from(Y.encodeStateAsUpdate(current)).toString('base64'),
        });
        assert.equal(failedRestore.status, 500);
        backend.failStoresFor.delete('closed-doc');
    });

    /** What Symfony sends for one question a student typed after the exam. */
    const question = (id: string, text: string) => ({
        type: 'examQuestion',
        attrs: { id },
        content: [{ type: 'paragraph', content: [{ type: 'text', text }, { type: 'inlineMath', attrs: { latex: 'x^2' } }] }],
    });
    const monday = { id: 'day-20270111', label: 'ma 11 jan', aliases: ['mon 11 jan', '11/01'] };
    const questionIds = (doc: Y.Doc) => doc.getXmlFragment(EDITOR_FIELD).toArray()
        .filter((node): node is Y.XmlElement => node instanceof Y.XmlElement && node.nodeName === 'examQuestion')
        .map((node) => node.getAttribute('id'));

    it('adds questions to a live document while someone is typing in it, and loses nothing', async () => {
        const alice = await connect('append-doc', await mintToken({ doc: 'append-doc' }));
        addParagraph(alice.doc, 'what Alice was typing');
        // Alice already named the day, her own way.
        const day = new Y.Map<string>();
        day.set('id', 'alices-day');
        day.set('label', 'Ma. 11 jan');
        alice.doc.getArray('sittings').push([day]);

        const path = '/internal/documents/append-doc/append';
        const send = (id: string, text: string, userId: string) => internalRequest(path, { nodes: [question(id, text)], day: monday, userId });
        const typing = (async () => {
            for (let index = 0; index < 20; index++) {
                addParagraph(alice.doc, `line ${index}`);
                await new Promise((resolve) => setTimeout(resolve, 3));
            }
        })();
        const responses = await Promise.all([send('q-bob', 'Van Bob <script>alert(1)</script>', '2'), send('q-carol', 'Van Carol', '3')]);
        await typing;
        assert.deepEqual(responses.map((response) => response.status), [200, 200]);
        assert.deepEqual(await responses[0].json(), { added: ['q-bob'] });

        await waitFor(() => questionIds(alice.doc).length === 2, 'Alice to see both questions');
        assert.deepEqual(questionIds(alice.doc).sort(), ['q-bob', 'q-carol']);
        const lines = paragraphs(alice.doc);
        assert.ok(lines.includes('what Alice was typing'));
        for (let index = 0; index < 20; index++) {
            assert.ok(lines.includes(`line ${index}`), `line ${index} is gone`);
        }
        // Her day is used, not doubled, and marked on both questions.
        assert.deepEqual(alice.doc.getArray('sittings').toJSON(), [{ id: 'alices-day', label: 'Ma. 11 jan' }]);
        const added = alice.doc.getXmlFragment(EDITOR_FIELD).toArray()
            .find((node): node is Y.XmlElement => node instanceof Y.XmlElement && node.getAttribute('id') === 'q-bob');
        assert.deepEqual(added?.getAttribute('sittings'), ['alices-day']);

        // The text is text, the formula a formula node, and the people who added are in the history.
        await waitFor(() => JSON.stringify(backend.documents.get('append-doc')?.content).includes('line 19'), 'the store');
        const stored = backend.documents.get('append-doc')!;
        assert.ok(JSON.stringify(stored.content).includes('Van Bob <script>alert(1)</script>'));
        assert.ok(JSON.stringify(stored.content).includes('{"type":"inlineMath","attrs":{"latex":"x^2"}}'));
    });

    it('adds a question once, however often it is asked to, also to a document nobody has open', async () => {
        const path = '/internal/documents/append-closed/append';
        const body = { nodes: [question('q1', 'Bewijs de stelling'), question('q1', 'Bewijs de stelling')], day: monday, userId: '7' };
        const first = await Promise.all([internalRequest(path, body), internalRequest(path, body)]);
        assert.deepEqual(first.map((response) => response.status), [200, 200]);
        const added = (await Promise.all(first.map(async (response) => (await response.json() as { added: string[] }).added))).flat();
        assert.deepEqual(added, ['q1']);
        assert.deepEqual(await (await internalRequest(path, body)).json(), { added: [] });

        const reloaded = new Y.Doc();
        Y.applyUpdate(reloaded, backend.documents.get('append-closed')!.state);
        assert.deepEqual(questionIds(reloaded), ['q1']);
        assert.deepEqual(reloaded.getArray('sittings').toJSON(), [{ id: monday.id, label: 'ma 11 jan' }]);
        assert.ok(backend.stores.some((store) => store.name === 'append-closed' && store.contributors.includes('7')));
    });

    it('does not say a question is added while Symfony could not store it', async () => {
        const path = '/internal/documents/append-fail/append';
        const body = { nodes: [question('q1', 'Vraag')], day: null, userId: '7' };
        backend.failStoresFor.add('append-fail');
        assert.equal((await internalRequest(path, body)).status, 500);
        backend.failStoresFor.delete('append-fail');
        // Asking again is safe: it is there once, and now it is stored.
        assert.equal((await internalRequest(path, body)).status, 200);
        const reloaded = new Y.Doc();
        Y.applyUpdate(reloaded, backend.documents.get('append-fail')!.state);
        assert.deepEqual(questionIds(reloaded), ['q1']);
    });

    it('refuses an append that is not made of blocks with an id, and one to a closed document', async () => {
        const path = '/internal/documents/append-bad/append';
        for (const body of [
            {}, { nodes: [], day: null, userId: '1' },
            { nodes: [{ type: 'examQuestion' }], day: null, userId: '1' },
            { nodes: [{ type: 'text', text: 'los' }], day: null, userId: '1' },
            { nodes: [question('q1', 'x')], day: null, userId: 'me' },
            { nodes: [question('q1', 'x')], day: { id: 'd' }, userId: '1' },
            { nodes: [{ ...question('q1', 'x'), attrs: { id: 'q1', nested: { a: 1 } } }], day: null, userId: '1' },
        ]) {
            assert.equal((await internalRequest(path, body)).status, 400, JSON.stringify(body));
        }
        assert.equal((await internalRequest(path, { nodes: [question('q1', 'x')], day: null, userId: '1' }, 'wrong-secret-wrong-secret-wrong-s')).status, 401);
        assert.equal(backend.documents.has('append-bad'), false);

        const large = new Y.Doc();
        addParagraph(large, 'x'.repeat(30_000));
        backend.documents.set('append-large', {
            state: Buffer.from(Y.encodeStateAsUpdate(large)), content: null, fields: {}, contributors: [],
        });
        assert.equal((await internalRequest('/internal/documents/append-large/append', { nodes: [question('q1', 'x')], day: null, userId: '1' })).status, 409);
    });

    it('builds a copy of an exam for Symfony to store, without its days, and keeps none of it', async () => {
        const source = new Y.Doc();
        // y-prosemirror keeps attributes as JSON values, so the days marked on a question are an array.
        const question = new Y.XmlElement<{ id: string; sittings: string[] }>('examQuestion');
        question.setAttribute('id', 'q1');
        question.setAttribute('sittings', ['d1']);
        const paragraph = new Y.XmlElement('paragraph');
        paragraph.insert(0, [new Y.XmlText('Bewijs de stelling van Rolle.')]);
        question.insert(0, [paragraph]);
        source.getXmlFragment(EDITOR_FIELD).push([question as unknown as Y.XmlElement]);
        addParagraph(source, 'Deel 2: oefeningen');
        const day = new Y.Map<string>();
        day.set('id', 'd1');
        day.set('label', 'ma 20 jan');
        source.getArray('sittings').push([day]);

        const response = await internalRequest('/internal/documents/copy-doc/copy', {
            state: Buffer.from(Y.encodeStateAsUpdate(source)).toString('base64'),
        });
        assert.equal(response.status, 200);
        const body = await response.json() as { state: string; content: unknown; fields: Record<string, unknown> };

        const copy = new Y.Doc();
        Y.applyUpdate(copy, Buffer.from(body.state, 'base64'));
        const [copied] = copy.getXmlFragment(EDITOR_FIELD).toArray();
        assert.ok(copied instanceof Y.XmlElement);
        assert.equal(copied.nodeName, 'examQuestion');
        assert.deepEqual(copied.getAttributes(), { id: 'q1' });
        assert.deepEqual(paragraphs(copy).slice(1), ['Deel 2: oefeningen']);
        assert.deepEqual(copy.getArray('sittings').toJSON(), []);

        assert.deepEqual(body.fields, { sittings: [] });
        assert.ok(JSON.stringify(body.content).includes('Bewijs de stelling van Rolle.'));
        assert.ok(!JSON.stringify(body.content).includes('d1'));

        // The copy is only built: nothing is loaded, kept or stored under its name.
        assert.equal(server.hocuspocus.documents.has('copy-doc'), false);
        assert.equal(backend.documents.has('copy-doc'), false);

        const garbage = Buffer.from([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x7f]).toString('base64');
        assert.equal((await internalRequest('/internal/documents/copy-doc/copy', { state: garbage })).status, 500);
        assert.equal((await internalRequest('/internal/documents/copy-doc/copy', { state: '' })).status, 400);
    });

    it('refuses internal requests that are unsigned, malformed or unknown', async () => {
        const unsigned = await fetch(`http://127.0.0.1:${server.address.port}/internal/documents/x/disconnect`, { method: 'POST' });
        assert.equal(unsigned.status, 401);

        const forged = await internalRequest('/internal/documents/x/disconnect', '', 'y'.repeat(40));
        assert.equal(forged.status, 401);

        assert.equal((await internalRequest('/internal/documents/x/restore', { state: '' })).status, 400);
        assert.equal((await internalRequest('/internal/documents/x/restore', { state: '!!!not-base64!!!' })).status, 400);
        assert.equal((await internalRequest('/internal/documents/x/restore', 'not json')).status, 400);
        // Not a Yjs update: fails before anything is touched.
        const garbage = Buffer.from([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x7f]).toString('base64');
        assert.equal((await internalRequest('/internal/documents/garbage-doc/restore', { state: garbage })).status, 500);
        assert.equal((await internalRequest('/internal/documents/Bad_Name/disconnect', '')).status, 404);
        assert.equal((await internalRequest('/internal/documents/%E0%A4%A/disconnect', '')).status, 404);
        assert.equal((await internalRequest('/internal/documents/x/explode', '')).status, 404);
        assert.equal(backend.documents.has('garbage-doc'), false);
    });

    it('reconnects everyone when Symfony asks, so a lock takes effect at once', async () => {
        let mode: 'edit' | 'view' = 'edit';
        let tokens = 0;
        const client = await connect('lock-doc', async () => {
            tokens++;
            return mintToken({ doc: 'lock-doc', mode });
        });
        assert.equal(client.scope, 'read-write');

        mode = 'view';
        const response = await internalRequest('/internal/documents/lock-doc/disconnect', '');
        assert.equal(response.status, 204);

        await waitFor(() => tokens === 2 && client.provider.isAuthenticated, 'the client to reconnect with a new token', 5000);
        assert.equal(client.provider.authorizedScope, 'readonly');
        addParagraph(client.doc, 'typed after the lock');
        await new Promise((resolve) => setTimeout(resolve, 200));
        assert.equal(JSON.stringify(backend.documents.get('lock-doc')?.content ?? {}).includes('after the lock'), false);
    });

    it('stops a connection from editing once its document locks, even if it was opened before', async () => {
        let tokens = 0;
        const until = Math.floor(Date.now() / 1000) + 60;
        const client = await connect('until-doc', async () => {
            tokens++;
            return mintToken({ doc: 'until-doc', until, mode: tokens === 1 ? 'edit' : 'view' });
        });

        addParagraph(client.doc, 'before the lock');
        await waitFor(() => JSON.stringify(backend.documents.get('until-doc')?.content ?? {}).includes('before the lock'), 'the store');

        clockOffset = 120_000;
        addParagraph(client.doc, 'after the lock');

        await waitFor(() => tokens === 2 && client.provider.isAuthenticated, 'the client to come back for a new token', 5000);
        assert.equal(client.provider.authorizedScope, 'readonly');
        await new Promise((resolve) => setTimeout(resolve, 200));
        assert.equal(JSON.stringify(backend.documents.get('until-doc')?.content).includes('after the lock'), false);
    });

    it('passes a notification from Symfony to everyone who has the document open, without loading others', async () => {
        const client = await connect('notify-doc', await mintToken({ doc: 'notify-doc' }));
        const received: string[] = [];
        client.provider.on('stateless', ({ payload }: { payload: string }) => received.push(payload));

        const message = { type: 'question-activity', uid: 'q1' };
        const response = await internalRequest('/internal/documents/notify-doc/broadcast', message);
        assert.equal(response.status, 204);
        await waitFor(() => received.length === 1, 'the notification');
        assert.deepEqual(JSON.parse(received[0] ?? ''), message);

        // Nobody has this one open: nothing to tell, and nothing is loaded for it.
        const idle = await internalRequest('/internal/documents/idle-doc/broadcast', message);
        assert.equal(idle.status, 204);
        assert.equal(backend.requests.some((request) => request.path.endsWith('/idle-doc')), false);

        // Only a small JSON object, never content.
        assert.equal((await internalRequest('/internal/documents/notify-doc/broadcast', [1, 2])).status, 400);
        assert.equal((await internalRequest('/internal/documents/notify-doc/broadcast', { text: 'x'.repeat(5000) })).status, 400);
        assert.equal((await internalRequest('/internal/documents/notify-doc/broadcast', message, 'wrong-secret-0123456789abcdef0123456789')).status, 401);
        assert.equal(received.length, 1);
    });

    it('closes editing on a document that grew too large, says why, and reopens it once rolled back', async () => {
        let tokens = 0;
        const client = await connect('big-doc', async () => {
            tokens++;
            return mintToken({ doc: 'big-doc' });
        });
        const notices: string[] = [];
        client.provider.on('stateless', ({ payload }: { payload: string }) => notices.push(payload));

        addParagraph(client.doc, 'a normal question');
        await waitFor(() => JSON.stringify(backend.documents.get('big-doc')?.content ?? {}).includes('a normal question'), 'the store');
        const beforePaste = Buffer.from(backend.documents.get('big-doc')!.state);

        addParagraph(client.doc, 'x'.repeat(30_000));
        await waitFor(() => tokens === 2 && client.provider.isAuthenticated, 'the client to reconnect', 5000);
        assert.equal(client.provider.authorizedScope, 'readonly');
        await waitFor(() => notices.includes(TOO_LARGE_MESSAGE), 'the notice');
        assert.ok(warnings.some((warning) => warning.includes('"big-doc" grew to')));

        // Someone opening it now is read-only from the start.
        const latecomer = await connect('big-doc', await mintToken({ doc: 'big-doc', sub: '2' }));
        assert.equal(latecomer.provider.authorizedScope, 'readonly');

        // A moderator rolls it back to before the paste: editing opens again for everyone.
        const response = await internalRequest('/internal/documents/big-doc/restore', { state: beforePaste.toString('base64') });
        assert.equal(response.status, 204);
        await waitFor(
            () => tokens === 3 && client.provider.isAuthenticated && client.provider.authorizedScope === 'read-write',
            'editing to reopen',
            5000,
        );
    });

    it('rejects an oversized single message without mutating, persisting, or locking out the document', async () => {
        const alice = await connect('dos-doc', await mintToken({ doc: 'dos-doc', name: 'Alice', sub: '1' }));
        const attacker = await connect('dos-doc', await mintToken({ doc: 'dos-doc', name: 'Attacker', sub: '2' }));

        addParagraph(alice.doc, 'initial question');
        await waitFor(() => paragraphs(attacker.doc).includes('initial question'), 'initial sync to attacker');
        await waitFor(
            () => JSON.stringify(backend.documents.get('dos-doc')?.content ?? {}).includes('initial question'),
            'initial store',
        );

        let attackerClosed = false;
        attacker.provider.on('close', () => {
            attackerClosed = true;
        });

        addParagraph(attacker.doc, 'x'.repeat(MAX_MESSAGE_BYTES + 1024));

        await waitFor(
            () => warnings.some((w) => w.includes('Rejected oversized message') && w.includes('"dos-doc"')),
            'oversized message warning',
        );
        await waitFor(() => attackerClosed, 'attacker connection to close');
        attacker.provider.destroy();

        // Other users can keep editing and the document is not locked or polluted.
        addParagraph(alice.doc, 'still editable');
        await waitFor(
            () => JSON.stringify(backend.documents.get('dos-doc')?.content ?? {}).includes('still editable'),
            'subsequent store from Alice',
        );

        assert.deepEqual(paragraphs(alice.doc), ['initial question', 'still editable']);
        assert.equal(JSON.stringify(backend.documents.get('dos-doc')?.content).includes('xxxx'), false);

        const carol = await connect('dos-doc', await mintToken({ doc: 'dos-doc', name: 'Carol', sub: '3' }));
        assert.equal(carol.scope, 'read-write');
        assert.deepEqual(paragraphs(carol.doc), ['initial question', 'still editable']);
    });

    it('rejects hidden root shared types and Y.XmlHook nodes without breaking persistence', async () => {
        const alice = await connect('poison-doc', await mintToken({ doc: 'poison-doc', name: 'Alice', sub: '1' }));
        const attacker = await connect('poison-doc', await mintToken({ doc: 'poison-doc', name: 'Attacker', sub: '2' }));

        addParagraph(alice.doc, 'clean start');
        await waitFor(() => paragraphs(attacker.doc).includes('clean start'), 'initial sync');

        attacker.doc.getText('junk').insert(0, 'hidden bloat');
        await waitFor(() => warnings.some((w) => w.includes('Disallowed root shared type') && w.includes('"poison-doc"')), 'root rejection');
        attacker.provider.destroy();

        const attacker2 = await connect('poison-doc', await mintToken({ doc: 'poison-doc', name: 'Attacker2', sub: '3' }));
        attacker2.doc.getXmlFragment(EDITOR_FIELD).insert(0, [new Y.XmlHook('x') as unknown as Y.XmlElement]);
        await waitFor(() => warnings.some((w) => w.includes('Disallowed Y.XmlHook') && w.includes('"poison-doc"')), 'XmlHook rejection');
        attacker2.provider.destroy();

        addParagraph(alice.doc, 'saved after attack');
        await waitFor(
            () => JSON.stringify(backend.documents.get('poison-doc')?.content ?? {}).includes('saved after attack'),
            'clean store after rejected attacks',
        );
        assert.equal(server.hocuspocus.documents.get('poison-doc')?.share.has('junk'), false);
    });

    it('accepts TipTap position-migration root updates on structural edits', async () => {
        const alice = await connect('migration-doc', await mintToken({ doc: 'migration-doc', name: 'Alice', sub: '1' }));
        const bob = await connect('migration-doc', await mintToken({ doc: 'migration-doc', name: 'Bob', sub: '2' }));

        alice.doc.transact(() => {
            addParagraph(alice.doc, 'wrapped question');
            alice.doc.getMap(POSITION_MIGRATIONS_FIELD).set('1:2', { version: 1, transfers: [] });
        });

        await waitFor(() => paragraphs(bob.doc).includes('wrapped question'), 'sync with position migrations');
        await waitFor(
            () => JSON.stringify(backend.documents.get('migration-doc')?.content ?? {}).includes('wrapped question'),
            'store after position migration update',
        );
        assert.equal(
            warnings.some((w) => w.includes('Disallowed root shared type') && w.includes('"migration-doc"')),
            false,
        );
    });

    it('caps deeply nested XML in jsonCopy and survives Y.XmlHook or undefined marks in stored state', () => {
        const doc = new Y.Doc();
        let current = new Y.XmlElement('blockquote');
        const root = current;
        for (let i = 0; i < 120; i++) {
            const next = new Y.XmlElement('blockquote');
            current.insert(0, [next]);
            current = next;
        }
        current.insert(0, [new Y.XmlText('too deep')]);
        doc.getXmlFragment(EDITOR_FIELD).insert(0, [root, new Y.XmlHook('bad') as unknown as Y.XmlElement]);

        const copy = jsonCopy(doc);
        let depth = 0;
        let node: { content?: unknown[] } | undefined = copy.content;
        while (node && Array.isArray(node.content) && node.content.length > 0) {
            depth++;
            node = node.content[0] as { content?: unknown[] };
        }
        assert.ok(depth <= MAX_XML_DEPTH + 1, `expected depth <= ${MAX_XML_DEPTH + 1}, got ${depth}`);
        doc.destroy();
    });

    it('unbricks a document bloated with hidden roots via clean-doc reset on moderator restore', async () => {
        // Seed a clean snapshot and a pre-existing bloated state with a hidden root over 20 KB.
        const cleanDoc = new Y.Doc();
        addParagraph(cleanDoc, 'clean version');
        const cleanState = Buffer.from(Y.encodeStateAsUpdate(cleanDoc));
        cleanDoc.destroy();

        const bloatedDoc = new Y.Doc();
        addParagraph(bloatedDoc, 'vandalized');
        bloatedDoc.getText('junk').insert(0, 'j'.repeat(25_000));
        backend.documents.set('bricked-doc', {
            state: Buffer.from(Y.encodeStateAsUpdate(bloatedDoc)),
            content: null,
            fields: {},
            contributors: [],
        });
        bloatedDoc.destroy();

        // First visitor triggers load (> maxDocumentBytes), gets downgraded to read-only.
        const viewer = await connect('bricked-doc', async () => mintToken({ doc: 'bricked-doc', sub: '1' }));
        await waitFor(() => viewer.provider.authorizedScope === 'readonly', 'viewer downgraded to readonly', 5000);

        const response = await internalRequest('/internal/documents/bricked-doc/restore', {
            state: cleanState.toString('base64'),
        });
        assert.equal(response.status, 204);

        const stored = backend.documents.get('bricked-doc');
        assert.ok(stored && stored.state.byteLength < 20_000, 'stored state shrunk under limit');
        const freshClient = await connect('bricked-doc', await mintToken({ doc: 'bricked-doc', sub: '2' }));
        assert.equal(freshClient.scope, 'read-write');
        assert.deepEqual(paragraphs(freshClient.doc), ['clean version']);
    });

    it('prevents a peer from erasing another user\'s cursor awareness', async () => {
        const alice = await connect('aware-guard-doc', await mintToken({ doc: 'aware-guard-doc', name: 'Alice', sub: '1' }));
        const attacker = await connect('aware-guard-doc', await mintToken({ doc: 'aware-guard-doc', mode: 'view', name: 'Mallory', sub: '2' }));

        alice.provider.setAwarenessField('user', { name: 'Alice', color: '#2563eb' });
        const aliceId = alice.doc.clientID;
        await waitFor(
            () => attacker.provider.awareness?.getStates().get(aliceId)?.user !== undefined,
            'Mallory to see Alice',
        );

        // Mallory attempts to spoof a higher-clock removal of Alice's clientID.
        const serverDoc = server.hocuspocus.documents.get('aware-guard-doc');
        assert.ok(serverDoc);
        const awareness = attacker.provider.awareness!;
        awareness.states.delete(aliceId);
        awareness.meta.set(aliceId, { clock: 9999, lastUpdated: Date.now() });
        awareness.emit('update', [{ added: [], updated: [], removed: [aliceId] }, 'local']);

        await new Promise((resolve) => setTimeout(resolve, 150));
        assert.ok(serverDoc.awareness.getStates().has(aliceId), 'Alice remains present on the server');
    });

    it('unloads cleanly without leaking when backend responds 410 Gone', async () => {
        const alice = await connect('deleted-doc', await mintToken({ doc: 'deleted-doc', sub: '1' }));
        backend.goneFor.add('deleted-doc');
        addParagraph(alice.doc, 'edit right before delete');

        await waitFor(
            () => server.hocuspocus.documents.has('deleted-doc') === false,
            'deleted document to unload cleanly after 410',
            3000,
        );
        backend.goneFor.delete('deleted-doc');
    });

    it('retries failed transient stores once the backend recovers', async () => {
        backend.failStoresFor.add('retry-doc');
        const alice = await connect('retry-doc', await mintToken({ doc: 'retry-doc', sub: '1' }));
        addParagraph(alice.doc, 'must survive transient outage');

        // Wait for initial store attempts to fail.
        await waitFor(
            () => backend.requests.filter((r) => r.method === 'PUT' && r.path.endsWith('/retry-doc')).length >= 3,
            'initial store attempts to fail',
        );
        assert.equal(backend.documents.has('retry-doc'), false);

        // Backend recovers: scheduled retry persists the edit without needing another keystroke.
        backend.failStoresFor.delete('retry-doc');
        await waitFor(
            () => JSON.stringify(backend.documents.get('retry-doc')?.content ?? {}).includes('must survive transient outage'),
            'scheduled retry to persist document',
            3000,
        );
    });
});
