// The "Blok" calendar as a JSON file, to make a plan outside Burgieclan and import it, or to take
// one out. The file names courses by name; `courses` may add a Burgieclan course's code (or id) to
// link one. Reading is lenient: a few other names for the fields are understood too, and an item
// that cannot be read is skipped and reported rather than failing the whole file.
import type { StudyPlanner, StudyPlannerBlokImport } from '@/types/entities';
import { addDays } from '../time';
import type { BlokView } from './model';

export const BLOK_FORMAT = 'burgieclan-blok';
export const BLOK_VERSION = 1;

export interface BlokFile {
    format: typeof BLOK_FORMAT;
    version: typeof BLOK_VERSION;
    /** Says what the fields mean; ignored when importing. */
    about?: string;
    title?: string;
    courses: { name: string; code?: string; id?: number }[];
    /** `duration`: minutes, null for three hours. */
    exams: { course: string; date: string; time: string | null; duration: number | null }[];
    tasks: { date: string; course: string | null; title: string; done: boolean }[];
    freeDays: string[];
}

export type BlokProblemReason = 'not_object' | 'date' | 'course' | 'empty' | 'long';

export interface BlokProblem {
    list: 'exams' | 'tasks' | 'freeDays';
    /** Counted from 1, as in the file. */
    index: number;
    reason: BlokProblemReason;
}

export interface ParsedBlok {
    title: string | null;
    plan: Omit<StudyPlannerBlokImport, 'replace'>;
    courses: { name: string; known: boolean; linked: boolean }[];
    from: string | null;
    to: string | null;
    problems: BlokProblem[];
}

export type BlokParseError = 'json' | 'format' | 'version' | 'empty';

const MAX_LABEL = 200;
const MAX_TITLE = 300;

type Json = Record<string, unknown>;

const isObject = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);
const text = (x: unknown): string => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : typeof x === 'number' ? String(x) : '');
const first = (o: Json, ...keys: string[]): unknown => keys.map((k) => o[k]).find((v) => v !== undefined && v !== null && v !== '');
const list = (o: Json, ...keys: string[]): unknown[] => {
    const v = first(o, ...keys);
    return Array.isArray(v) ? v : [];
};

/** "2027-01-07", also "7/1/2027" or "07-01-2027"; null when it is not a real day. */
export function readDate(x: unknown): string | null {
    const s = text(x);
    let y: number, m: number, d: number;
    const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    const eu = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    else if (eu) [d, m, y] = [Number(eu[1]), Number(eu[2]), Number(eu[3])];
    else return null;
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
    return date.toISOString().slice(0, 10);
}

/** "13:00", also "9:00", "13u", "13u30" or "13.30"; null when there is none or it cannot be read. */
/** How long an exam takes: `duration` in minutes, or `hours`; null when not given or not sensible. */
export function readDuration(item: Json): number | null {
    const minutes = Number(text(item.duration ?? item.duur).replace(',', '.'));
    const hours = Number(text(item.hours ?? item.uren).replace(',', '.'));
    const value = text(item.duration ?? item.duur) ? Math.round(minutes) : text(item.hours ?? item.uren) ? Math.round(hours * 60) : NaN;
    return Number.isFinite(value) && value >= 15 && value <= 720 ? value : null;
}

export function readTime(x: unknown): string | null {
    const m = text(x).match(/^(\d{1,2})(?:[:hu.](\d{2})?)?$/i);
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    return h < 24 && min < 60 ? `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}` : null;
}

export function parseBlokFile(source: string, view: BlokView): { ok: true; parsed: ParsedBlok } | { ok: false; error: BlokParseError } {
    let data: unknown;
    try {
        data = JSON.parse(source);
    } catch {
        return { ok: false, error: 'json' };
    }
    if (!isObject(data)) return { ok: false, error: 'json' };
    if (data.format !== undefined && data.format !== BLOK_FORMAT) return { ok: false, error: 'format' };
    if (typeof data.version === 'number' && data.version > BLOK_VERSION) return { ok: false, error: 'version' };

    const problems: BlokProblem[] = [];
    const named = new Map<string, { code: string | null; id: number | null }>();
    for (const c of list(data, 'courses', 'vakken')) {
        if (!isObject(c)) continue;
        const name = text(first(c, 'name', 'naam'));
        if (!name) continue;
        const id = Number(c.id);
        named.set(name.toLowerCase(), { code: text(c.code) || null, id: Number.isInteger(id) && id > 0 ? id : null });
    }

    const used = new Map<string, { name: string; known: boolean; linked: boolean }>();
    /** A course by name: one already in the planner, a Burgieclan course from `courses`, or a new name. */
    const course = (raw: unknown, ownCode: unknown): { subject: string; code: string | null } | 'long' | null => {
        const value = isObject(raw) ? text(first(raw, 'name', 'naam')) : text(raw);
        if (!value) return null;
        if (/^(course:\d+|name:.+)$/.test(value)) {
            return { subject: value, code: null };
        }
        if (value.length > MAX_LABEL) return 'long';
        const entry = named.get(value.toLowerCase());
        const code = entry?.code ?? (text(ownCode) || (isObject(raw) ? text(raw.code) || null : null));
        const known = view.options.find((o) => o.label.toLowerCase() === value.toLowerCase());
        const subject = entry?.id ? `course:${entry.id}` : (known?.key ?? `name:${value}`);
        if (!used.has(value.toLowerCase())) used.set(value.toLowerCase(), { name: value, known: Boolean(known), linked: Boolean(entry?.id || code) });
        return { subject, code };
    };

    const exams: StudyPlannerBlokImport['exams'] = [];
    const addExam = (item: Json, index: number, listName: BlokProblem['list']) => {
        const date = readDate(first(item, 'date', 'datum'));
        const c = course(first(item, 'course', 'vak', 'subject'), item.code);
        if (!date) return problems.push({ list: listName, index, reason: 'date' });
        if (!c || c === 'long') return problems.push({ list: listName, index, reason: c === 'long' ? 'long' : 'course' });
        if (exams.some((e) => e.date === date && e.subject === c.subject)) return;
        exams.push({ ...c, date, time: readTime(first(item, 'time', 'start', 'uur')), duration: readDuration(item) });
    };
    list(data, 'exams', 'examens').forEach((item, i) => (isObject(item) ? addExam(item, i + 1, 'exams') : problems.push({ list: 'exams', index: i + 1, reason: 'not_object' })));

    const freeDays = new Set<string>();
    list(data, 'freeDays', 'free_days', 'vrijeDagen', 'vrije_dagen').forEach((item, i) => {
        const date = readDate(isObject(item) ? first(item, 'date', 'datum') : item);
        if (date) freeDays.add(date);
        else problems.push({ list: 'freeDays', index: i + 1, reason: 'date' });
    });

    const tasks: StudyPlannerBlokImport['tasks'] = [];
    list(data, 'tasks', 'planning', 'taken').forEach((item, i) => {
        const index = i + 1;
        if (!isObject(item)) return problems.push({ list: 'tasks', index, reason: 'not_object' });
        const kind = text(first(item, 'type', 'soort', 'kind')).toLowerCase();
        // A row of the planning that is an exam or a free day is one, not a task.
        if (kind === 'examen' || kind === 'exam') return addExam(item, index, 'tasks');
        const date = readDate(first(item, 'date', 'datum'));
        if (!date) return problems.push({ list: 'tasks', index, reason: 'date' });
        if (kind === 'vrij' || kind === 'free') {
            freeDays.add(date);
            return;
        }
        const c = course(first(item, 'course', 'vak', 'subject'), item.code);
        if (c === 'long') return problems.push({ list: 'tasks', index, reason: 'long' });
        let title = text(first(item, 'title', 'description', 'wat', 'what', 'titel'));
        if (!title && !c) return problems.push({ list: 'tasks', index, reason: 'empty' });
        if (title.length > MAX_TITLE) {
            problems.push({ list: 'tasks', index, reason: 'long' });
            title = `${title.slice(0, MAX_TITLE - 1)}…`;
        }
        tasks.push({ date, subject: c?.subject ?? null, code: c?.code ?? null, title, done: item.done === true || item.klaar === true });
    });

    if (exams.length === 0 && tasks.length === 0 && freeDays.size === 0) return { ok: false, error: 'empty' };
    const dates = [...exams.map((e) => e.date), ...tasks.map((t) => t.date), ...freeDays].sort();
    return {
        ok: true,
        parsed: {
            title: text(data.title) || null,
            plan: { exams, tasks, freeDays: [...freeDays].sort() },
            courses: [...used.values()],
            from: dates[0] ?? null,
            to: dates[dates.length - 1] ?? null,
            problems,
        },
    };
}

/** The planner's "Blok" calendar as a file, to keep or to change outside Burgieclan and import again. */
export function exportBlok(state: StudyPlanner, view: BlokView, about: string): BlokFile {
    const { exams, tasks, freeDays } = state.block;
    const label = (key: string | null, fallback: string | null) => (key ? (view.course(key)?.label ?? fallback ?? key.replace(/^name:/, '')) : null);
    const courses = new Map<string, BlokFile['courses'][number]>();
    const note = (key: string | null, name: string | null) => {
        if (!key || !name || courses.has(name)) return;
        const id = key.match(/^course:(\d+)$/);
        courses.set(name, id ? { name, id: Number(id[1]) } : { name });
    };
    return {
        format: BLOK_FORMAT,
        version: BLOK_VERSION,
        about,
        courses: (() => {
            for (const e of exams) note(e.subject, label(e.subject, e.subjectLabel));
            for (const t of tasks) note(t.subject, label(t.subject, t.subjectLabel));
            return [...courses.values()];
        })(),
        exams: exams.map((e) => ({ course: label(e.subject, e.subjectLabel) ?? '', date: e.date, time: e.time, duration: e.duration })),
        tasks: tasks.map((t) => {
            const name = label(t.subject, t.subjectLabel);
            return { date: t.date, course: name, title: name && t.title === name ? '' : t.title, done: t.done };
        }),
        freeDays: [...freeDays],
    };
}

/** An example to start from: two courses, an exam each, a few days of tasks and a free day. */
export function blokTemplate(today: string, about: string, example: { first: string; second: string; review: string; old: string }): BlokFile {
    return {
        format: BLOK_FORMAT,
        version: BLOK_VERSION,
        about,
        title: '',
        courses: [
            { name: example.first, code: '' },
            { name: example.second, code: '' },
        ],
        exams: [
            { course: example.first, date: addDays(today, 10), time: '09:00', duration: null },
            { course: example.second, date: addDays(today, 14), time: null, duration: 120 },
        ],
        tasks: [
            { date: addDays(today, 1), course: example.first, title: 'H1–H3', done: false },
            { date: addDays(today, 2), course: example.first, title: 'H4–H6', done: false },
            { date: addDays(today, 3), course: example.first, title: example.old, done: false },
            { date: addDays(today, 9), course: example.first, title: example.review, done: false },
            { date: addDays(today, 11), course: example.second, title: 'H1–H4', done: false },
            { date: addDays(today, 12), course: example.second, title: example.old, done: false },
        ],
        freeDays: [addDays(today, 5)],
    };
}

export function downloadJson(name: string, data: unknown): void {
    const url = URL.createObjectURL(new Blob([`${JSON.stringify(data, null, 2)}\n`], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
