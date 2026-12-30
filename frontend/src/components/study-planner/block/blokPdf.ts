// The "Blok" calendar as a PDF to print or send: every day from the first to the last date of the
// plan under each other, like an exam roster in a spreadsheet, with the exams on top. Drawn with
// jsPDF (loaded only when asked for), in the courses' colours of the light theme.
import { addDays, shortDay, weekdayName, weekdayOf } from '../time';
import type { BlokView } from './model';

/** The light theme's --color-course-1 … 12 in globals.css and their marks; print has no dark mode. */
export const COURSE_HEX = ['#ddebfd', '#fae4ce', '#daf0ec', '#e6e4fb', '#fceeb5', '#f7e1eb', '#e1f1d3', '#d3dcf2', '#fbdcd6', '#d5f0f7', '#f1dff8', '#eeeccb'];
export const COURSE_MARK_HEX = ['#8bbbed', '#e5a570', '#83c2b7', '#a29cea', '#d2ab48', '#e09fbf', '#98c172', '#7f93c9', '#e48f80', '#72bcd1', '#c193d9', '#b5ad5c'];
export const INK: Rgb = [24, 24, 27];
export const MUTED: Rgb = [113, 113, 122];
export const LINE: Rgb = [228, 228, 231];
export const NEUTRAL: Rgb = [212, 212, 216];
const MAX_DAYS = 200;

export type Rgb = [number, number, number];

export interface BlokPdfLabels {
    title: string;
    /** "7 examens · 59 taken" */
    summary: string;
    exams: string;
    date: string;
    day: string;
    course: string;
    what: string;
    done: string;
    exam: string;
    free: string;
    pageOf: (page: number, total: number) => string;
    fileName: string;
}

export function rgb(hex: string): Rgb {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The colour a share of the way to white: a light tint behind an exam's row. */
export function tint([r, g, b]: Rgb, share: number): Rgb {
    return [r + (255 - r) * share, g + (255 - g) * share, b + (255 - b) * share].map(Math.round) as Rgb;
}

export async function downloadBlokPdf(view: BlokView, locale: string, labels: BlokPdfLabels): Promise<void> {
    const doc = await blokPdf(view, locale, labels);
    doc?.save(labels.fileName);
}

/** The PDF itself; null for a plan without a date yet. */
export async function blokPdf(view: BlokView, locale: string, labels: BlokPdfLabels) {
    if (!view.span) return null;
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 14;
    const right = pageW - margin;
    const bottom = pageH - margin - 6;

    const colourOf = (key: string | null): Rgb | null => {
        const course = view.course(key);
        return course ? rgb(COURSE_HEX[course.colour % COURSE_HEX.length]) : null;
    };
    const nameOf = (key: string | null, fallback: string | null) => view.course(key)?.label ?? fallback ?? '';
    const fill = (c: Rgb) => doc.setFillColor(c[0], c[1], c[2]);
    const text = (c: Rgb) => doc.setTextColor(c[0], c[1], c[2]);
    const stroke = (c: Rgb) => doc.setDrawColor(c[0], c[1], c[2]);

    /** A course as a coloured pill, its name cut to fit. */
    const pill = (label: string, colour: Rgb | null, x: number, y: number, maxW: number) => {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        let shown = label;
        if (doc.getTextWidth(shown) > maxW - 4) {
            while (shown.length > 1 && doc.getTextWidth(`${shown}...`) > maxW - 4) shown = shown.slice(0, -1);
            shown = `${shown.trimEnd()}...`;
        }
        const w = Math.min(maxW, doc.getTextWidth(shown) + 4);
        fill(colour ?? NEUTRAL);
        doc.roundedRect(x, y - 3.4, w, 4.8, 1.2, 1.2, 'F');
        text(INK);
        doc.text(shown, x + 2, y);
    };

    // ── The head: title, period, and the exams in a row ──────────────────────
    let y = margin + 6;
    text(INK);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.text(labels.title, margin, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    text(MUTED);
    y += 6;
    doc.text(`${shortDay(view.span.first, locale)} – ${shortDay(view.span.last, locale)} · ${labels.summary}`, margin, y);
    doc.text('Burgieclan', right, margin + 6, { align: 'right' });

    const exams = view.courses.filter((c) => c.exam);
    if (exams.length > 0) {
        y += 8;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        text(INK);
        doc.text(labels.exams, margin, y);
        y += 5.5;
        const colW = (right - margin) / 2;
        exams.forEach((c, i) => {
            const x = margin + (i % 2) * colW;
            const rowY = y + Math.floor(i / 2) * 6;
            const exam = c.exam!;
            fill(rgb(COURSE_MARK_HEX[c.colour % COURSE_MARK_HEX.length]));
            doc.roundedRect(x, rowY - 3, 3, 3, 0.6, 0.6, 'F');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9);
            text(INK);
            const when = `${shortDay(exam.date, locale)}${exam.time ? ` ${exam.time}` : ''}`;
            doc.text(when, x + 5, rowY);
            doc.setFont('helvetica', 'normal');
            const nameX = x + 5 + 30;
            doc.text(doc.splitTextToSize(c.label, colW - 37)[0] ?? '', nameX, rowY);
        });
        y += Math.ceil(exams.length / 2) * 6;
    }

    // ── The roster ───────────────────────────────────────────────────────────
    const col = { date: margin, day: margin + 14, course: margin + 24, what: margin + 70, done: right - 12 };
    const whatW = col.done - col.what - 3;

    const tableHead = () => {
        fill([244, 244, 245]);
        doc.rect(margin, y, right - margin, 7, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        text(MUTED);
        const baseline = y + 4.7;
        doc.text(labels.date.toUpperCase(), col.date + 1.5, baseline);
        doc.text(labels.day.toUpperCase(), col.day, baseline);
        doc.text(labels.course.toUpperCase(), col.course, baseline);
        doc.text(labels.what.toUpperCase(), col.what, baseline);
        doc.text(labels.done.toUpperCase(), col.done + 6, baseline, { align: 'center' });
        y += 7;
    };
    const room = (h: number) => {
        if (y + h <= bottom) return;
        doc.addPage();
        y = margin;
        tableHead();
    };

    y += 6;
    tableHead();
    let month = '';
    let count = 0;
    for (let date = view.span.first; date <= view.span.last && count < MAX_DAYS; date = addDays(date, 1), count++) {
        const day = view.day(date);
        if (date.slice(0, 7) !== month) {
            month = date.slice(0, 7);
            room(14);
            y += 2;
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(10);
            text(INK);
            const name = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'nl-BE', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
                new Date(`${date}T12:00:00Z`),
            );
            doc.text(name.charAt(0).toUpperCase() + name.slice(1), margin + 1.5, y + 4);
            y += 6;
        }

        type Row = { kind: 'exam' | 'task' | 'empty'; height: number; lines: string[]; draw: (top: number) => void };
        const rows: Row[] = [];
        doc.setFontSize(9);
        for (const exam of day.exams) {
            const colour = colourOf(exam.subject) ?? rgb(COURSE_HEX[0]);
            const mark = rgb(COURSE_MARK_HEX[(view.course(exam.subject)?.colour ?? 0) % COURSE_MARK_HEX.length]);
            const what = `${labels.exam}${exam.time ? ` · ${exam.time}` : ''}`;
            rows.push({
                kind: 'exam',
                height: 7,
                lines: [what],
                draw: (top) => {
                    fill(tint(colour, 0.6));
                    doc.rect(col.course - 2, top, right - col.course + 2, 7, 'F');
                    fill(mark);
                    doc.rect(col.course - 2, top, 1, 7, 'F');
                    pill(nameOf(exam.subject, exam.subjectLabel), colour, col.course, top + 4.7, col.what - col.course - 3);
                    doc.setFont('helvetica', 'bold');
                    doc.setFontSize(9);
                    text(INK);
                    doc.text(what, col.what, top + 4.7);
                },
            });
        }
        for (const task of day.tasks) {
            const name = nameOf(task.subject, task.subjectLabel);
            const title = name && task.title === name ? '' : task.title;
            doc.setFont('helvetica', 'normal');
            const lines: string[] = title ? doc.splitTextToSize(title, whatW) : [];
            const height = Math.max(7, 3 + lines.length * 4);
            rows.push({
                kind: 'task',
                height,
                lines,
                draw: (top) => {
                    if (name) pill(name, colourOf(task.subject), col.course, top + 4.7, col.what - col.course - 3);
                    doc.setFont('helvetica', 'normal');
                    doc.setFontSize(9);
                    text(task.done ? MUTED : INK);
                    lines.forEach((line, i) => doc.text(line, col.what, top + 4.7 + i * 4));
                    // The box to tick off, filled with a tick when done.
                    const bx = col.done + 4.2;
                    const by = top + 1.6;
                    stroke(task.done ? INK : NEUTRAL);
                    doc.setLineWidth(0.3);
                    if (task.done) {
                        fill(INK);
                        doc.roundedRect(bx, by, 3.6, 3.6, 0.6, 0.6, 'FD');
                        doc.setDrawColor(255, 255, 255);
                        doc.setLineWidth(0.5);
                        doc.line(bx + 0.8, by + 1.9, bx + 1.5, by + 2.7);
                        doc.line(bx + 1.5, by + 2.7, bx + 2.9, by + 0.9);
                    } else {
                        doc.roundedRect(bx, by, 3.6, 3.6, 0.6, 0.6, 'S');
                    }
                },
            });
        }
        if (rows.length === 0) {
            rows.push({
                kind: 'empty',
                height: 6,
                lines: [],
                draw: (top) => {
                    doc.setFont('helvetica', 'normal');
                    doc.setFontSize(8.5);
                    text(MUTED);
                    doc.text(day.free ? labels.free : '–', col.what, top + 4.2);
                },
            });
        }

        const weekend = weekdayOf(date) >= 5;
        room(rows[0].height);
        stroke(LINE);
        doc.setLineWidth(0.2);
        doc.line(margin, y, right, y);
        // The date only on the day's first row, as in a sheet.
        doc.setFont('helvetica', day.exams.length > 0 ? 'bold' : 'normal');
        doc.setFontSize(9);
        text(weekend ? MUTED : INK);
        const firstTop = y;
        doc.text(`${date.slice(8, 10)}/${date.slice(5, 7)}`, col.date + 1.5, firstTop + (rows[0].kind === 'empty' ? 4.2 : 4.7));
        doc.setFont('helvetica', 'normal');
        doc.text(weekdayName(date, locale, true).replace('.', ''), col.day, firstTop + (rows[0].kind === 'empty' ? 4.2 : 4.7));
        for (const row of rows) {
            room(row.height);
            row.draw(y);
            y += row.height;
        }
    }

    // ── Page numbers ─────────────────────────────────────────────────────────
    const pages = doc.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
        doc.setPage(page);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        text(MUTED);
        doc.text(labels.pageOf(page, pages), right, pageH - margin + 2, { align: 'right' });
    }
    return doc;
}
