// The "Blok" calendar as a wall calendar on landscape A4: a column per weekday, a row per week, from
// the week of the first date of the plan to that of the last. Everything on one sheet as long as the
// text stays readable; a longer or fuller plan runs on to a next one, whole weeks at a time.
import { addDays, mondayOf, shortDay, weekdayName } from '../time';
import type { BlokView } from './model';
import { COURSE_HEX, COURSE_MARK_HEX, INK, LINE, MUTED, NEUTRAL, rgb, tint, type BlokPdfLabels, type Rgb } from './blokPdf';

const MARGIN = 8;
const HEAD = 16;
const WEEKDAYS = 6;
/** Font sizes tried for one sheet, largest first; below the last one it takes more sheets. */
const SIZES = [8, 7.5, 7, 6.5, 6, 5.5];
/** The size when it takes more sheets anyway. */
const PAGED_SIZE = 7;
const MAX_WEEKS = 30;
const PT = 0.3528;

/** One thing under each other in a day: an exam, or the tasks of one course. */
type Item = { height: number; draw: (x: number, y: number) => void };
type Day = { date: string; inPlan: boolean; free: boolean; exam: boolean; items: Item[] };

export async function downloadBlokCalendarPdf(view: BlokView, locale: string, labels: BlokPdfLabels): Promise<void> {
    const doc = await blokCalendarPdf(view, locale, labels);
    doc?.save(labels.fileName);
}

/** The PDF itself; null for a plan without a date yet. */
export async function blokCalendarPdf(view: BlokView, locale: string, labels: BlokPdfLabels) {
    if (!view.span) return null;
    const { first, last } = view.span;
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const colW = (pageW - 2 * MARGIN) / 7;
    const gridTop = MARGIN + HEAD + WEEKDAYS;
    const room = pageH - MARGIN - 4 - gridTop;

    const fill = (c: Rgb) => doc.setFillColor(c[0], c[1], c[2]);
    const text = (c: Rgb) => doc.setTextColor(c[0], c[1], c[2]);
    const stroke = (c: Rgb) => doc.setDrawColor(c[0], c[1], c[2]);
    const font = (style: 'normal' | 'bold', size: number) => {
        doc.setFont('helvetica', style);
        doc.setFontSize(size);
    };
    const split = (value: string, width: number): string[] => doc.splitTextToSize(value, width);

    const mondays: string[] = [];
    for (let monday = mondayOf(first); monday <= last && mondays.length < MAX_WEEKS; monday = addDays(monday, 7)) mondays.push(monday);

    /** The weeks laid out at one font size, each with the height its fullest day needs. */
    const layout = (size: number) => {
        const line = size * PT * 1.18;
        const width = colW - 2.4;
        const box = size * PT * 0.85;

        const dayOf = (date: string): Day => {
            const day = view.day(date);
            const items: Item[] = [];
            for (const exam of day.exams) {
                const colour = view.course(exam.subject)?.colour ?? 0;
                font('bold', size);
                const head = `${labels.exam}${exam.time ? ` ${exam.time}` : ''}`;
                const name = split(view.course(exam.subject)?.label ?? exam.subjectLabel ?? '', width - 1.6);
                const height = (name.length + 1) * line + 1.4;
                items.push({
                    height,
                    draw: (x, y) => {
                        fill(tint(rgb(COURSE_MARK_HEX[colour % COURSE_MARK_HEX.length]), 0.35));
                        doc.roundedRect(x, y, width, height, 0.8, 0.8, 'F');
                        font('bold', size);
                        text(INK);
                        [head, ...name].forEach((value, i) => doc.text(value, x + 1, y + 0.6 + (i + 0.8) * line));
                    },
                });
            }

            const groups = new Map<string, typeof day.tasks>();
            for (const task of day.tasks) {
                const key = view.course(task.subject)?.label ?? task.subjectLabel ?? '';
                groups.set(key, [...(groups.get(key) ?? []), task]);
            }
            for (const [name, tasks] of groups) {
                const course = view.course(tasks[0].subject);
                font('bold', size);
                const head = name ? split(name, width - 1.6) : [];
                font('normal', size);
                const parts = tasks.map((task) => ({
                    done: task.done,
                    lines: task.title && task.title !== name ? split(task.title, width - box - 1.2) : [''],
                }));
                const headH = head.length ? head.length * line + 0.8 : 0;
                const height = headH + parts.reduce((sum, part) => sum + part.lines.length * line + 0.5, 0);
                items.push({
                    height,
                    draw: (x, y) => {
                        if (head.length) {
                            fill(course ? rgb(COURSE_HEX[course.colour % COURSE_HEX.length]) : NEUTRAL);
                            doc.roundedRect(x, y, width, headH, 0.8, 0.8, 'F');
                            font('bold', size);
                            text(INK);
                            head.forEach((value, i) => doc.text(value, x + 1, y + 0.2 + (i + 0.8) * line));
                        }
                        let top = y + headH + 0.4;
                        for (const part of parts) {
                            // The box to tick off, filled with a tick when done.
                            const by = top + (line - box) / 2;
                            doc.setLineWidth(0.2);
                            if (part.done) {
                                fill(MUTED);
                                doc.rect(x, by, box, box, 'F');
                                doc.setDrawColor(255, 255, 255);
                                doc.setLineWidth(0.3);
                                doc.line(x + box * 0.2, by + box * 0.55, x + box * 0.42, by + box * 0.75);
                                doc.line(x + box * 0.42, by + box * 0.75, x + box * 0.8, by + box * 0.25);
                            } else {
                                stroke(MUTED);
                                doc.rect(x, by, box, box, 'S');
                            }
                            font('normal', size);
                            text(part.done ? MUTED : INK);
                            part.lines.forEach((value, i) => doc.text(value, x + box + 1, top + (i + 0.8) * line));
                            top += part.lines.length * line + 0.5;
                        }
                    },
                });
            }
            return { date, inPlan: date >= first && date <= last, free: day.free, exam: day.exams.length > 0, items };
        };

        return mondays.map((monday) => {
            const days = Array.from({ length: 7 }, (_, i) => dayOf(addDays(monday, i)));
            const height = Math.max(14, ...days.map((day) => 5 + day.items.reduce((sum, item) => sum + item.height + 0.6, 0)));
            return { days, height };
        });
    };

    const total = (weeks: { height: number }[]) => weeks.reduce((sum, week) => sum + week.height, 0);
    let size = SIZES[0];
    let weeks = layout(size);
    for (const next of SIZES.slice(1)) {
        if (total(weeks) <= room) break;
        size = next;
        weeks = layout(size);
    }
    if (total(weeks) > room) weeks = layout((size = PAGED_SIZE));

    const pages: (typeof weeks)[] = [[]];
    for (const week of weeks) {
        const page = pages[pages.length - 1];
        if (page.length > 0 && total(page) + week.height > room) pages.push([week]);
        else page.push(week);
    }

    pages.forEach((page, index) => {
        if (index > 0) doc.addPage();
        font('bold', 16);
        text(INK);
        doc.text(labels.title, MARGIN, MARGIN + 6);
        font('normal', 9);
        text(MUTED);
        doc.text(`${shortDay(first, locale)} – ${shortDay(last, locale)} · ${labels.summary}`, MARGIN, MARGIN + 11.5);
        doc.text(pages.length > 1 ? `Burgieclan · ${labels.pageOf(index + 1, pages.length)}` : 'Burgieclan', pageW - MARGIN, MARGIN + 6, { align: 'right' });

        fill([244, 244, 245]);
        doc.rect(MARGIN, gridTop - WEEKDAYS, pageW - 2 * MARGIN, WEEKDAYS, 'F');
        font('bold', 8);
        page[0].days.forEach((day, i) => doc.text(weekdayName(day.date, locale, true).replace('.', '').toUpperCase(), MARGIN + i * colW + 1.2, gridTop - 1.9));

        // Room that is left over goes to the weeks alike, so the sheet is full.
        const extra = Math.max(0, room - total(page)) / page.length;
        let y = gridTop;
        for (const week of page) {
            const height = week.height + extra;
            week.days.forEach((day, i) => {
                const x = MARGIN + i * colW;
                if (!day.inPlan || day.free) {
                    fill([247, 247, 248]);
                    doc.rect(x, y, colW, height, 'F');
                }
                stroke(LINE);
                doc.setLineWidth(0.2);
                doc.rect(x, y, colW, height, 'S');

                const [, month, number] = day.date.split('-');
                font(day.exam ? 'bold' : 'normal', 8);
                text(day.inPlan ? INK : MUTED);
                // The month with the first day of the sheet and of each month.
                const named = number === '01' || (day === page[0].days[0]);
                const monthName = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'nl-BE', { month: 'short', timeZone: 'UTC' })
                    .format(new Date(Date.UTC(2000, Number(month) - 1, 15)))
                    .replace('.', '');
                doc.text(named ? `${Number(number)} ${monthName}` : String(Number(number)), x + 1.2, y + 3.4);
                if (day.free) {
                    font('normal', 6.5);
                    text(MUTED);
                    doc.text(labels.free, x + colW - 1.2, y + 3.4, { align: 'right' });
                }

                let top = y + 4.6;
                for (const item of day.items) {
                    item.draw(x + 1.2, top);
                    top += item.height + 0.6;
                }
            });
            y += height;
        }
    });
    return doc;
}
