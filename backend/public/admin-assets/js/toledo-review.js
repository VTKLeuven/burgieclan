/**
 * The full-screen review of the Toledo tab (App\Controller\Admin\ToledoReviewController).
 *
 * The server hands this page a few items at a time and gives them to no other moderator while the
 * page keeps asking (`claim`). The first is on screen, the others already load behind it. A
 * decision is sent UNDO_MS later, so it can still be taken back; closing the page sends what is
 * left at once and lets go of the rest.
 *
 * Files are read in parts (Range requests): production has few PHP workers, and one page of a
 * 200 MB PDF should not take the whole file.
 */
const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.9.155';
const UNDO_MS = 6000;
/** Well within the ten minutes a claim lasts (ToledoReview::CLAIM_MINUTES). */
const RENEW_MS = 2 * 60 * 1000;
/** After this long without a key, click or scroll the claims are left to run out. */
const IDLE_MS = 8 * 60 * 1000;
/** What is read of a PDF at first, and then per step: pdf.js asks for steps that touch in one go. */
const PDF_START = 512 * 1024;
const PDF_STEP = 128 * 1024;
/** pdf.js can ask for dozens of parts at once; one moderator must not keep every PHP worker busy. */
const READS_AT_ONCE = 3;
const TEXT_LIMIT = 300 * 1024;
const ZIP_ENTRY_LIMIT = 100 * 1024 * 1024;

const $ = (id) => document.getElementById(id);
const { claimUrl, releaseUrl, token } = document.body.dataset;
const stage = $('stage');

/** @type {{item: object, view: object}[]} the first one is on screen */
let queue = [];
/** @type {{entry: object, decision: string, timer: number, sent: boolean}[]} */
let decisions = [];
const decided = new Set();
const skipped = new Set();
let waiting = 0;
let others = 0;
let shownAt = 0;
let lastActive = Date.now();
let stopped = false;
let overview = localStorage.getItem('toledo-review-overview') === '1';

/* ---- Talking to the server ---- */

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Tries a 401 once more: of two requests that renew an expired login together, one loses. */
async function request(url, options = {}) {
    const response = await fetch(url, { credentials: 'same-origin', ...options });
    if (response.status !== 401) return response;
    await pause(700);
    return fetch(url, { credentials: 'same-origin', ...options });
}

const post = (url, body = {}, keepalive = false) => request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token },
    body: JSON.stringify(body),
    keepalive,
});

let reading = 0;
const readers = [];

/** Bytes start..end (inclusive), or the last ones with a negative start. */
async function readPart(url, start, end = '') {
    if (reading >= READS_AT_ONCE) await new Promise((resolve) => { readers.push(resolve); });
    else reading += 1;
    try {
        return await fetchPart(url, start < 0 ? `bytes=${start}` : `bytes=${start}-${end}`);
    } finally {
        // Hands its place to the next in line, if there is one.
        const following = readers.shift();
        if (following) following();
        else reading -= 1;
    }
}

async function fetchPart(url, range) {
    const response = await request(url, { headers: { Range: range } });
    if (response.status === 416) return { data: new Uint8Array(), total: 0 };
    if (!response.ok) throw new Error(`The file could not be read (${response.status}).`);
    const data = new Uint8Array(await response.arrayBuffer());
    const total = /\/(\d+)$/.exec(response.headers.get('Content-Range') ?? '')?.[1];
    return { data, total: total ? Number(total) : data.length };
}

/** The same, however many answers it takes: the server caps what it sends at once. */
async function readAll(url, start, end) {
    const result = new Uint8Array(end - start + 1);
    let at = 0;
    while (at < result.length) {
        const { data } = await readPart(url, start + at, end);
        if (data.length === 0) throw new Error('The file ended too early.');
        result.set(data.subarray(0, result.length - at), at);
        at += data.length;
    }
    return result;
}

/* ---- Drawing ---- */

function el(tag, className = '', text = '') {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

function message(...parts) {
    const box = el('div', 'message');
    box.append(...parts.map((part) => (typeof part === 'string' ? el('p', '', part) : part)));
    return box;
}

const size = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} kB`);

function openLink(url, label) {
    const link = el('a', '', label);
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
}

let pdfjs;
function loadPdfjs() {
    pdfjs ??= import(`${PDFJS}/pdf.min.mjs`).then((library) => {
        library.GlobalWorkerOptions.workerSrc = `${PDFJS}/pdf.worker.min.mjs`;
        return library;
    });
    pdfjs.catch(() => { pdfjs = undefined; });
    return pdfjs;
}

/** What getDocument needs to read a PDF from the server part by part. */
async function pdfSource(library, url) {
    const first = await readPart(url, 0, PDF_START - 1);
    if (first.data.length >= first.total) return { data: first.data };
    const transport = new library.PDFDataRangeTransport(first.total, first.data);
    transport.requestDataRange = async (begin, end) => {
        for (let attempt = 0; attempt < 3; attempt += 1) {
            try {
                transport.onDataRange(begin, await readAll(url, begin, end - 1));
                return;
            } catch {
                await pause(1000 * (attempt + 1));
            }
        }
    };
    return { range: transport, rangeChunkSize: PDF_STEP, disableAutoFetch: true, disableStream: true };
}

/** All pages below each other, or side by side; only the ones in and near view are drawn. */
async function drawPdf(view, box, source) {
    const library = await loadPdfjs();
    const task = library.getDocument({ ...(typeof source === 'string' ? await pdfSource(library, source) : source), isEvalSupported: false });
    view.cleanups.push(() => { task.destroy(); });
    const pdf = await task.promise;
    const firstPage = (await pdf.getPage(1)).getViewport({ scale: 1 });
    if (view.destroyed) return;

    const pages = el('div', 'pages');
    const drawings = new Map();
    const draw = async (holder) => {
        const width = Math.round(holder.clientWidth * Math.min(window.devicePixelRatio || 1, 2));
        if (drawings.get(holder)?.width === width) return;
        const drawing = { width };
        drawings.set(holder, drawing);
        try {
            const page = await pdf.getPage(Number(holder.dataset.page));
            const { width: pageWidth, height: pageHeight } = page.getViewport({ scale: 1 });
            holder.style.aspectRatio = `${pageWidth} / ${pageHeight}`;
            if (drawings.get(holder) !== drawing) return;
            const viewport = page.getViewport({ scale: width / pageWidth });
            const canvas = el('canvas');
            canvas.width = Math.floor(viewport.width);
            canvas.height = Math.floor(viewport.height);
            drawing.render = page.render({ canvasContext: canvas.getContext('2d'), viewport });
            await drawing.render.promise;
            if (drawings.get(holder) === drawing) holder.replaceChildren(canvas);
        } catch (error) {
            if (error?.name !== 'RenderingCancelledException' && drawings.get(holder) === drawing) {
                holder.replaceChildren(el('p', '', `Page ${holder.dataset.page} could not be drawn.`));
            }
        }
    };
    const forget = (holder) => {
        drawings.get(holder)?.render?.cancel();
        drawings.delete(holder);
        holder.replaceChildren();
    };
    const near = new Set();
    const observer = new IntersectionObserver((changes) => {
        changes.forEach(({ target, isIntersecting }) => {
            if (isIntersecting) {
                near.add(target);
                draw(target);
            } else if (near.delete(target)) {
                forget(target);
            }
        });
    }, { root: view.element, rootMargin: '60% 0px' });
    view.cleanups.push(() => observer.disconnect());

    for (let number = 1; number <= pdf.numPages; number += 1) {
        const holder = el('div', 'pdf-page');
        holder.dataset.page = String(number);
        holder.style.aspectRatio = `${firstPage.width} / ${firstPage.height}`;
        pages.append(holder);
    }
    const layOut = () => {
        pages.classList.toggle('grid', overview);
        near.forEach(draw);
    };
    pages.classList.toggle('grid', overview);
    box.replaceChildren(pages);
    [...pages.children].forEach((holder) => observer.observe(holder));

    view.layOut = layOut;
    view.pageNote = () => {
        if (pages.classList.contains('grid')) return `${pdf.numPages} ${pdf.numPages === 1 ? 'page' : 'pages'}`;
        const middle = view.element.getBoundingClientRect().top + view.element.clientHeight / 2;
        const holders = [...pages.children];
        const past = holders.findIndex((holder) => holder.getBoundingClientRect().bottom >= middle);
        return `Page ${past < 0 ? pdf.numPages : past + 1} of ${pdf.numPages}`;
    };
    updateBar();
}

function drawText(box, data, cut) {
    let text;
    try {
        text = new TextDecoder('utf-8', { fatal: !cut }).decode(data);
    } catch {
        text = new TextDecoder('windows-1252').decode(data);
    }
    // textContent, never innerHTML: this is an uploaded file on the admin's own origin.
    box.replaceChildren(el('pre', '', cut ? `${text}\n\n[Only the beginning is shown. Open the original for the rest.]` : text || '(empty file)'));
}

async function drawImageData(box, data) {
    // On a canvas: the page's Content-Security-Policy allows no blob: images.
    const bitmap = await createImageBitmap(new Blob([data]));
    const canvas = el('canvas', 'picture');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    box.replaceChildren(canvas);
}

/* ---- Zip files: the list of what is inside, and the files a browser can show ---- */

const ENTRY_KINDS = {
    pdf: 'pdf', png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image',
    txt: 'text', md: 'text', markdown: 'text', csv: 'text', m: 'text', py: 'text', r: 'text',
    c: 'text', cpp: 'text', h: 'text', java: 'text', html: 'text', htm: 'text', svg: 'text',
};

async function readZip(url) {
    const tail = await readPart(url, -65557);
    const view = new DataView(tail.data.buffer, tail.data.byteOffset, tail.data.byteLength);
    let end = tail.data.length - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
    if (end < 0) throw new Error('This zip file is damaged.');
    const length = view.getUint32(end + 12, true);
    const offset = view.getUint32(end + 16, true);
    if (length === 0) return [];
    if (offset + length > tail.total) throw new Error('This zip file is damaged.');

    const directory = await readAll(url, offset, offset + length - 1);
    const data = new DataView(directory.buffer);
    const entries = [];
    for (let at = 0; at + 46 <= length && data.getUint32(at, true) === 0x02014b50;) {
        const nameLength = data.getUint16(at + 28, true);
        const bytes = directory.subarray(at + 46, at + 46 + nameLength);
        let name;
        try {
            name = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        } catch {
            name = new TextDecoder('windows-1252').decode(bytes);
        }
        entries.push({
            name,
            encrypted: (data.getUint16(at + 8, true) & 1) === 1,
            method: data.getUint16(at + 10, true),
            packed: data.getUint32(at + 20, true),
            size: data.getUint32(at + 24, true),
            offset: data.getUint32(at + 42, true),
        });
        at += 46 + nameLength + data.getUint16(at + 30, true) + data.getUint16(at + 32, true);
    }
    return entries.filter(({ name }) => !name.endsWith('/') && !name.startsWith('__MACOSX/'));
}

async function readZipEntry(url, entry) {
    const header = new DataView((await readAll(url, entry.offset, entry.offset + 29)).buffer);
    const start = entry.offset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
    const packed = entry.packed === 0 ? new Uint8Array() : await readAll(url, start, start + entry.packed - 1);
    if (entry.method === 0) return packed;
    // Counted while unpacking: the size in the zip is only what its maker claims.
    const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const parts = [];
    let total = 0;
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
        total += part.value.length;
        if (total > ZIP_ENTRY_LIMIT) {
            await reader.cancel();
            throw new Error('This file is too large to show.');
        }
        parts.push(part.value);
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
}

async function drawZip(view, box, url) {
    const entries = await readZip(url);
    const list = el('div', 'entries');
    list.append(el('strong', '', `${entries.length} ${entries.length === 1 ? 'file' : 'files'} in this zip`));
    const items = el('ul');
    entries.forEach((entry) => {
        const kind = ENTRY_KINDS[entry.name.split('.').pop().toLowerCase()];
        const canShow = kind && !entry.encrypted && [0, 8].includes(entry.method) && entry.size <= ZIP_ENTRY_LIMIT;
        const row = el('li');
        const name = el(canShow ? 'button' : 'span', '', entry.name + (entry.encrypted ? ' (password)' : ''));
        if (canShow) {
            name.type = 'button';
            name.addEventListener('click', () => showEntry(entry, kind));
        }
        row.append(name, el('span', '', size(entry.size)));
        items.append(row);
    });
    list.append(items);
    box.replaceChildren(list);

    async function showEntry(entry, kind) {
        const scrolled = view.element.scrollTop;
        const back = el('button', 'back', '← All files in the zip');
        back.type = 'button';
        const content = el('div');
        content.append(message('Loading…'));
        const opened = { element: view.element, cleanups: [], destroyed: false };
        const close = () => {
            opened.destroyed = true;
            opened.cleanups.splice(0).forEach((cleanup) => cleanup());
        };
        view.cleanups.push(close);
        back.addEventListener('click', () => {
            close();
            view.layOut = view.pageNote = undefined;
            box.replaceChildren(list);
            view.element.scrollTop = scrolled;
            updateBar();
        });
        box.replaceChildren(back, content);
        view.element.scrollTop = 0;
        try {
            const data = await readZipEntry(url, entry);
            if (opened.destroyed) return;
            if (kind === 'pdf') {
                await drawPdf(opened, content, { data });
                if (!opened.destroyed) {
                    view.layOut = opened.layOut;
                    view.pageNote = opened.pageNote;
                    updateBar();
                }
            } else if (kind === 'image') {
                await drawImageData(content, data);
            } else {
                drawText(content, data.subarray(0, TEXT_LIMIT), data.length > TEXT_LIMIT);
            }
        } catch (error) {
            if (!opened.destroyed) content.replaceChildren(message(`Could not show this file: ${error.message}`));
        }
    }
}

/* ---- One item ---- */

function createView(item) {
    const element = el('div', 'view');
    element.tabIndex = -1;
    const box = el('div');
    box.style.minHeight = '100%';
    element.append(box);
    stage.append(element);
    const view = { element, cleanups: [], destroyed: false, item };

    const cannotShow = (reason) => box.replaceChildren(message(reason, openLink(item.url, 'Download the file')));
    const draw = async () => {
        box.replaceChildren(message('Loading…'));
        try {
            if (item.kind === 'link') {
                const host = el('p', 'big', new URL(item.url).hostname);
                box.replaceChildren(message(host, el('p', 'url', item.url), openLink(item.url, 'Open the link in a new tab')));
            } else if (item.kind === 'pdf') {
                await drawPdf(view, box, item.viewUrl);
            } else if (item.kind === 'office') {
                if (item.preview === 'ready') await drawPdf(view, box, item.viewUrl);
                else if (item.preview === 'failed') cannotShow('This file could not be converted to show it here.');
                else box.replaceChildren(message('Being converted to show it here. This takes a moment…', openLink(item.url, 'Download the file')));
            } else if (item.kind === 'image') {
                const image = el('img', 'picture');
                image.alt = item.title;
                image.addEventListener('error', () => cannotShow('This image could not be shown.'));
                image.src = item.viewUrl;
                box.replaceChildren(image);
            } else if (item.kind === 'text') {
                const { data, total } = await readPart(item.viewUrl, 0, TEXT_LIMIT - 1);
                drawText(box, data, total > data.length);
            } else if (item.kind === 'video') {
                const video = el('video');
                video.controls = true;
                video.preload = 'metadata';
                video.addEventListener('error', () => cannotShow('This video cannot be played here.'));
                video.src = item.viewUrl;
                box.style.height = '100%';
                box.replaceChildren(video);
                view.cleanups.push(() => { video.removeAttribute('src'); video.load(); });
            } else if (item.kind === 'zip') {
                await drawZip(view, box, item.viewUrl);
            } else {
                cannotShow(`A .${item.extension ?? '?'} file cannot be shown here.`);
            }
        } catch (error) {
            if (!view.destroyed) {
                cannotShow(error?.name === 'PasswordException' ? 'This PDF is locked with a password.' : `This file could not be shown: ${error.message}`);
            }
        }
    };
    element.addEventListener('scroll', updateBar, { passive: true });
    view.update = (fresh) => {
        const converted = fresh.preview !== view.item.preview;
        Object.assign(item, fresh);
        if (converted) draw();
    };
    view.destroy = () => {
        view.destroyed = true;
        view.cleanups.splice(0).forEach((cleanup) => cleanup());
        element.remove();
    };
    draw();
    return view;
}

/* ---- The page around it ---- */

function updateBar() {
    const current = queue[0];
    $('page').textContent = current?.view.pageNote?.() ?? '';
    $('grid').hidden = !current?.view.layOut;
    $('grid').setAttribute('aria-pressed', String(overview));
}

function show() {
    const current = queue[0];
    queue.forEach(({ view }) => view.element.classList.toggle('current', view === current?.view));
    ['approve', 'delete', 'skip'].forEach((id) => { $(id).disabled = !current; });
    $('open').hidden = $('edit').hidden = !current;
    $('message').hidden = Boolean(current);
    const left = Math.max(0, waiting - decisions.length);
    $('count').textContent = `${left} to review${others > 0 ? `, ${others} other ${others === 1 ? 'moderator' : 'moderators'} busy` : ''}`;
    if (current) {
        const { item, view } = current;
        $('title').textContent = item.title;
        const type = item.kind === 'link' ? 'link' : (item.extension ?? 'file').toUpperCase();
        $('details').textContent = [item.course, type, item.size ? size(item.size) : '', `added ${item.addedOn}`].filter(Boolean).join(' · ');
        $('open').href = item.url;
        $('edit').href = item.editUrl;
        if (document.activeElement === document.body || stage.contains(document.activeElement)) view.element.focus({ preventScroll: true });
    } else {
        $('title').textContent = 'Review Toledo';
        $('details').textContent = '';
    }
    updateBar();
}

/** Moves on to the first item in the queue; briefly deaf, so one press never decides on two. */
function next() {
    shownAt = Date.now();
    show();
    refill();
}

function nothingLeft() {
    const box = $('message');
    if (skipped.size > 0) {
        const again = el('button', '', `Go through the ${skipped.size} you skipped`);
        again.type = 'button';
        again.addEventListener('click', () => { skipped.clear(); claim(); });
        box.replaceChildren(el('p', 'big', 'That was everything, except what you skipped.'), again);
    } else if (waiting - decisions.length > 0) {
        box.replaceChildren(el('p', 'big', 'Others are reviewing the last ones.'), el('p', '', 'This page shows new files as soon as there are any.'));
    } else {
        box.replaceChildren(el('p', 'big', 'All done, everything is reviewed.'), el('p', '', 'This page shows new files as soon as there are any.'));
    }
}

function stop(reason) {
    stopped = true;
    queue.splice(0).forEach(({ view }) => view.destroy());
    const reload = el('button', '', 'Reload');
    reload.type = 'button';
    reload.addEventListener('click', () => window.location.reload());
    $('message').replaceChildren(el('p', 'big', reason), reload);
    show();
}

let toastTimer;
function toast(text, undo = false) {
    $('toast').firstElementChild.textContent = text;
    $('undo').hidden = !undo;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, UNDO_MS);
}

/* ---- Getting items ---- */

let claiming = false;
let claimAgain = false;
async function claim() {
    if (stopped) return;
    if (claiming) {
        claimAgain = true;
        return;
    }
    claiming = true;
    const asked = new Set(queue.map(({ item }) => item.id));
    try {
        const response = await post(claimUrl, { skip: [...skipped, ...decisions.map(({ entry }) => entry.item.id)] });
        if (response.status === 401 || response.status === 403) {
            stop('You are logged out, or this page has been open too long.');
            return;
        }
        if (!response.ok) throw new Error();
        const answer = await response.json();
        ({ waiting, others } = answer);
        const mine = new Map(answer.items.filter(({ id }) => !decided.has(id) && !skipped.has(id)).map((item) => [item.id, item]));
        const before = queue[0];
        // Held too long without a sign of life, so somebody else has it now, or it is gone.
        queue = queue.filter((entry) => {
            if (mine.has(entry.item.id) || !asked.has(entry.item.id)) return true;
            entry.view.destroy();
            return false;
        });
        if (before && queue[0] !== before) {
            toast('Someone else took over the previous one.');
            shownAt = Date.now();
        }
        queue.forEach(({ item, view }) => {
            if (mine.has(item.id)) view.update(mine.get(item.id));
            mine.delete(item.id);
        });
        mine.forEach((item) => queue.push({ item, view: createView(item) }));
        if (queue.length === 0) nothingLeft();
        show();
    } catch {
        if (queue.length === 0) $('message').replaceChildren(el('p', 'big', 'No connection. Trying again…'));
    } finally {
        claiming = false;
        if (claimAgain) {
            claimAgain = false;
            claim();
        }
    }
}

function refill() {
    if (queue.length < 4) claim();
}

/* ---- Deciding ---- */

const ready = () => queue.length > 0 && Date.now() - shownAt > 250;

function decide(decision) {
    if (!ready()) return;
    const entry = queue.shift();
    entry.view.element.classList.remove('current');
    decided.add(entry.item.id);
    const made = { entry, decision, sent: false };
    made.timer = setTimeout(() => send(made), UNDO_MS);
    decisions.push(made);
    toast(`${decision === 'approve' ? 'Kept' : 'Deleted'}: ${entry.item.title}`, true);
    if (queue.length === 0) nothingLeft();
    next();
}

async function send(made, keepalive = false) {
    clearTimeout(made.timer);
    made.sent = true;
    const { entry, decision } = made;
    let status = 0;
    try {
        status = (await post(`${claimUrl.replace(/claim$/, 'items')}/${entry.item.id}/${decision}`, {}, keepalive)).status;
    } catch { /* No connection: status stays 0. */ }
    decisions = decisions.filter((other) => other !== made);
    if (status === 204 || status === 409) {
        entry.view.destroy();
        waiting -= 1;
        if (status === 409) toast(`Someone else already handled: ${entry.item.title}`);
    } else if (stopped) {
        entry.view.destroy();
    } else {
        decided.delete(entry.item.id);
        queue.unshift(entry);
        shownAt = Date.now();
        toast(`Not saved, decide again: ${entry.item.title}`);
    }
    show();
}

function undo() {
    const made = decisions.findLast(({ sent }) => !sent);
    if (!made) return;
    clearTimeout(made.timer);
    decisions = decisions.filter((other) => other !== made);
    decided.delete(made.entry.item.id);
    queue.unshift(made.entry);
    $('toast').hidden = true;
    shownAt = Date.now();
    show();
}

function skip() {
    if (!ready()) return;
    const { item, view } = queue.shift();
    skipped.add(item.id);
    view.destroy();
    post(releaseUrl, { ids: [item.id] }).catch(() => {});
    if (queue.length === 0) nothingLeft();
    next();
}

function toggleOverview() {
    if (!queue[0]?.view.layOut) return;
    overview = !overview;
    localStorage.setItem('toledo-review-overview', overview ? '1' : '0');
    queue.forEach(({ view }) => view.layOut?.());
    updateBar();
}

$('approve').addEventListener('click', () => decide('approve'));
$('delete').addEventListener('click', () => decide('delete'));
$('skip').addEventListener('click', skip);
$('undo').addEventListener('click', undo);
$('grid').addEventListener('click', toggleOverview);

const KEYS = {
    y: () => decide('approve'), j: () => decide('approve'), arrowright: () => decide('approve'),
    n: () => decide('delete'), arrowleft: () => decide('delete'),
    s: skip, z: undo, g: toggleOverview, o: () => { if (queue[0]) $('open').click(); },
};
document.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    const undoing = key === 'z' && (event.ctrlKey || event.metaKey);
    if (event.repeat || event.altKey || ((event.ctrlKey || event.metaKey) && !undoing)) return;
    // The arrows seek in a video.
    if (event.target instanceof HTMLVideoElement && key.startsWith('arrow')) return;
    if (Object.hasOwn(KEYS, key)) {
        event.preventDefault();
        KEYS[key]();
    }
});

/* ---- Keeping and letting go ---- */

['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchmove'].forEach((type) => {
    document.addEventListener(type, () => {
        const away = Date.now() - lastActive > IDLE_MS;
        lastActive = Date.now();
        // Back after a break: the items on screen may be someone else's by now.
        if (away) claim();
    }, { passive: true, capture: true });
});
const isActive = () => Date.now() - lastActive <= IDLE_MS;
setInterval(() => { if (isActive()) claim(); }, RENEW_MS);
setInterval(() => {
    const converting = queue.some(({ item }) => item.preview === 'pending');
    if (converting && isActive()) claim();
}, 3000);
setInterval(() => { if (queue.length === 0 && !document.hidden) claim(); }, 20000);

window.addEventListener('pagehide', () => {
    decisions.filter(({ sent }) => !sent).forEach((made) => send(made, true));
    const ids = queue.map(({ item }) => item.id);
    stopped = true;
    if (ids.length > 0) post(releaseUrl, { ids }, true).catch(() => {});
});
window.addEventListener('pageshow', (event) => { if (event.persisted) window.location.reload(); });
let resizeTimer;
window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => queue.forEach(({ view }) => view.layOut?.()), 200);
});

claim();
