'use client';

import { useToast } from '@/components/ui/Toast';
import { useMemo, useState } from 'react';
import { fetchStudyKeepsakes, KEEPSAKES_KEY, messageFor, removeStudyNote, useBlokResource } from './api';
import { Card, Confirm, Segments, Sheet } from './Art';
import { keepsakeDay } from './Bouquet';
import { KeepsakesWait } from './BouquetPage';
import { DrawingImage } from './Figure';
import { useWidth } from './Island';
import { TapName } from './TapName';
import { intlLocale, t } from './lib/lang';
import { PIXEL } from './lib/pixel';
import type { AppStudyKeepsake } from './lib/vtkContract';

type Kind = 'alles' | 'tekening' | 'briefje';
/** This many are there at first; the rest comes with a button. */
const PAGE = 60;
const GAP = 16;

const drawingsText = (count: number) => (count === 1 ? t('1 tekening', '1 drawing') : t(`${count} tekeningen`, `${count} drawings`));
const notesText = (count: number) => (count === 1 ? t('1 briefje', '1 note') : t(`${count} briefjes`, `${count} notes`));

/** "14 drawings, 9 notes", and only what there is. */
export function keepsakeText(notes: AppStudyKeepsake[]): string {
    const drawings = notes.filter((note) => note.kind === 'tekening').length;
    const words = notes.filter((note) => note.kind === 'briefje').length;
    return [drawings > 0 ? drawingsText(drawings) : null, words > 0 ? notesText(words) : null].filter(Boolean).join(', ');
}

/**
 * Your scrapbook (29 December 2026): every drawing and every note someone ever left on your island, per
 * month. On the island itself they are gone after a few days; here they stay. Ported from
 * `plakboek.tsx` in vtk-app.
 */
export default function ScrapbookPage() {
    const { showToast } = useToast();
    const [kind, setKind] = useState<Kind>('alles');
    const [shown, setShown] = useState(PAGE);
    const [open, setOpen] = useState<AppStudyKeepsake | null>(null);
    const [removing, setRemoving] = useState<AppStudyKeepsake | null>(null);
    const [busy, setBusy] = useState(false);
    const [frame, width] = useWidth<HTMLDivElement>(480);
    const resource = useBlokResource(KEEPSAKES_KEY, fetchStudyKeepsakes);
    const all = resource.data?.notes ?? null;
    const columns = Math.min(5, Math.max(2, Math.floor((width + GAP) / (190 + GAP))));
    const column = Math.floor((width - GAP * (columns - 1)) / columns);

    const notes = useMemo(() => (all ?? []).filter((note) => (kind === 'alles' ? note.kind !== 'bloem' : note.kind === kind)), [all, kind]);
    const months = useMemo(() => {
        const month = new Intl.DateTimeFormat(intlLocale(), { timeZone: 'Europe/Brussels', month: 'long', year: 'numeric' });
        const groups = new Map<string, AppStudyKeepsake[]>();
        for (const note of notes.slice(0, shown)) {
            const label = month.format(new Date(note.createdAt));
            groups.set(label, [...(groups.get(label) ?? []), note]);
        }
        return [...groups];
    }, [notes, shown]);

    return (
        <div ref={frame} className="grid gap-4">
            <h1 className="vtk-page-title m-0">{t('Plakboek', 'Scrapbook')}</h1>
            <Segments
                className="w-full max-w-sm"
                label={t('Wat je ziet', 'What you see')}
                value={kind}
                options={[
                    { value: 'alles', label: t('Alles', 'All') },
                    { value: 'tekening', label: t('Tekeningen', 'Drawings') },
                    { value: 'briefje', label: t('Briefjes', 'Notes') },
                ]}
                onChange={(next) => {
                    setKind(next);
                    setShown(PAGE);
                }}
            />
            {!all ? <KeepsakesWait error={resource.error} onRetry={() => void resource.reload()} /> : notes.length === 0 ? (
                <Card>
                    <p className="m-0 py-4 text-center text-body text-fg-muted">
                        {kind === 'tekening' ? t('Nog geen tekeningen', 'No drawings yet') : kind === 'briefje' ? t('Nog geen briefjes', 'No notes yet') : t('Nog niets', 'Nothing yet')}
                    </p>
                </Card>
            ) : (
                months.map(([label, items]) => (
                    <section key={label} className="mt-2 grid gap-3">
                        <div className="flex items-baseline justify-between gap-3">
                            <h2 className="m-0 text-title font-semibold text-page-title first-letter:uppercase">{label}</h2>
                            <span className="text-small text-fg-muted">{keepsakeText(items)}</span>
                        </div>
                        <div className="flex items-start" style={{ gap: GAP }}>
                            {split(items, columns).map((list, index) => (
                                <div key={index} className="grid gap-5" style={{ width: column }}>
                                    {list.map((note) => (
                                        <button key={note.id} type="button" onClick={() => setOpen(note)} className="block cursor-pointer border-0 bg-transparent p-0 text-left hover:opacity-80">
                                            <Leaf note={note} size={column} />
                                            <span className="mt-1.5 block truncate text-small font-semibold text-fg">{note.from.name}</span>
                                            <span className="block text-small text-fg-muted">{keepsakeDay(note.createdAt)}</span>
                                        </button>
                                    ))}
                                </div>
                            ))}
                        </div>
                    </section>
                ))
            )}
            {notes.length > shown ? (
                <button type="button" className="vtk-button justify-self-center" onClick={() => setShown((count) => count + PAGE)}>
                    {t('Toon meer', 'Show more')}
                </button>
            ) : null}

            <Sheet open={open !== null && removing === null} title={open?.kind === 'tekening' ? t('Tekening', 'Drawing') : t('Briefje', 'Note')} onClose={() => setOpen(null)} size="sm">
                {open ? (
                    <div className="grid justify-items-center gap-4">
                        <Leaf note={open} size={300} large />
                        <span className="text-body font-semibold text-fg">
                            <TapName name={open.from.name} fullName={open.from.fullName} />
                            {`, ${keepsakeDay(open.createdAt)}`}
                        </span>
                        <button type="button" className="vtk-button" onClick={() => setRemoving(open)}>
                            {t('Weghalen', 'Remove')}
                        </button>
                    </div>
                ) : null}
            </Sheet>
            <Confirm
                open={removing !== null}
                title={t('Weghalen', 'Remove')}
                body={removing ? t(`Het is dan voorgoed weg. ${removing.from.name} ziet dat niet.`, `It will be gone for good. ${removing.from.name} won't see that.`) : undefined}
                confirm={t('Weghalen', 'Remove')}
                cancel={t('Laten staan', 'Keep')}
                danger
                busy={busy}
                onClose={() => setRemoving(null)}
                onConfirm={() => {
                    const note = removing;
                    if (!note) return;
                    setBusy(true);
                    removeStudyNote(note.id)
                        .then(
                            () => {
                                setOpen(null);
                                void resource.reload();
                            },
                            (error: unknown) => showToast(messageFor(error), 'error'),
                        )
                        .finally(() => {
                            setRemoving(null);
                            setBusy(false);
                        });
                }}
            />
        </div>
    );
}

/** A drawing, or a note on yellow paper. */
export function Leaf({ note, size, large = false }: { note: AppStudyKeepsake; size: number; large?: boolean }) {
    if (note.kind === 'tekening' && note.drawing) {
        return <DrawingImage drawing={note.drawing} size={size} radius={12} label={t(`Tekening van ${note.from.name}`, `Drawing by ${note.from.name}`)} />;
    }
    return (
        <span
            className={large ? 'flex min-h-40 items-center rounded-xl p-6 text-title leading-snug font-medium' : 'flex min-h-21 items-center rounded-xl p-3.5 text-body leading-snug font-medium'}
            style={{ width: size, background: PIXEL.tiles.yellow, color: PIXEL.navy, overflowWrap: 'anywhere' }}
        >
            {note.text}
        </span>
    );
}

/** Spread over the columns, each time in the shortest; a drawing is square, a note as long as its text. */
function split(items: AppStudyKeepsake[], columns: number): AppStudyKeepsake[][] {
    const lists = Array.from({ length: columns }, () => ({ height: 0, items: [] as AppStudyKeepsake[] }));
    for (const note of items) {
        const shortest = lists.reduce((best, list) => (list.height < best.height ? list : best));
        shortest.items.push(note);
        shortest.height += note.kind === 'tekening' ? 1.3 : 0.55 + Math.ceil((note.text ?? '').length / 16) * 0.14;
    }
    return lists.map((list) => list.items);
}
