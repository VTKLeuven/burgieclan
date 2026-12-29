'use client';

import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import { Undo2 } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { BlokError, fetchStudyWall, messageFor, paintStudyWall, useBlokResource } from './api';
import { KeepsakesWait } from './BouquetPage';
import { useWidth } from './Island';
import { nextPixelText, WallImage } from './Wall';
import { t } from './lib/lang';
import { PLASTER } from './lib/muur';
import { STUDY_DRAWING_PALETTE, STUDY_WALL_BATCH, type AppStudyWall, type AppStudyWallPixel } from './lib/vtkContract';

/** The part you draw in is this many pixels wide and high. */
const VIEW = 25;
/** As long as the wall is open, you see what the others draw. */
const REFRESH_MS = 15_000;

/** A place on the wall, counted from the middle: so it stays right when the wall grows meanwhile. */
const keyOf = (x: number, y: number) => `${x},${y}`;
type Pending = ReadonlyMap<string, AppStudyWallPixel>;
const NOTHING: Pending = new Map();
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * The wall of your group: the whole wall, with a frame round the part that is shown large. What you draw
 * is only yours until you save it; how many pixels you may place, vtk.be decides (`studyWall.ts` there).
 * Ported from `muur/[id].tsx` in vtk-app.
 */
export function WallPage({ id }: { id: string }) {
    const resource = useBlokResource(`muur:${id}`, () => fetchStudyWall(id));
    const { reload } = resource;
    useEffect(() => {
        const timer = window.setInterval(() => document.visibilityState === 'visible' && void reload(), REFRESH_MS);
        return () => window.clearInterval(timer);
    }, [reload]);
    return (
        <div className="grid gap-4">
            <h1 className="vtk-page-title m-0">{t('Jullie muur', 'Your wall')}</h1>
            {resource.data ? (
                <Drawing groupId={id} wall={resource.data} onSaved={resource.set} onReload={reload} />
            ) : (
                <KeepsakesWait error={resource.error} onRetry={() => void reload()} />
            )}
        </div>
    );
}

function Drawing({ groupId, wall, onSaved, onReload }: { groupId: string; wall: AppStudyWall; onSaved: (wall: AppStudyWall) => void; onReload: () => Promise<void> }) {
    const { showToast } = useToast();
    const [color, setColor] = useState(0);
    const [pending, setPending] = useState<Pending>(NOTHING);
    const [busy, setBusy] = useState(false);
    // The top left of the part you see large, counted from the middle of the wall.
    const [view, setView] = useState({ x: -Math.floor(VIEW / 2), y: -Math.floor(VIEW / 2) });
    const [frame, board] = useWidth<HTMLDivElement>(320);
    const halfW = wall.width / 2;
    const halfH = wall.height / 2;
    const room = Math.min(wall.left, STUDY_WALL_BATCH);
    const left = Math.max(0, room - pending.size);
    const cell = board / VIEW;

    // A fast stroke gives several moves before the next render.
    const latest = useRef(pending);
    const last = useRef<{ x: number; y: number } | null>(null);
    const drawing = useRef(false);
    const change = (next: Pending) => {
        latest.current = next;
        setPending(next);
    };

    const look = (event: React.PointerEvent<HTMLDivElement>) => {
        const box = event.currentTarget.getBoundingClientRect();
        const x = Math.round(((event.clientX - box.left) / box.width) * wall.width - VIEW / 2);
        const y = Math.round(((event.clientY - box.top) / box.height) * wall.height - VIEW / 2);
        const next = { x: clamp(x, 0, wall.width - VIEW) - halfW, y: clamp(y, 0, wall.height - VIEW) - halfH };
        setView((current) => (current.x === next.x && current.y === next.y ? current : next));
    };

    const cellAt = (event: React.PointerEvent<HTMLDivElement>) => {
        const box = event.currentTarget.getBoundingClientRect();
        const x = Math.floor((event.clientX - box.left) / cell);
        const y = Math.floor((event.clientY - box.top) / cell);
        return x < 0 || y < 0 || x >= VIEW || y >= VIEW ? null : { x: view.x + x, y: view.y + y };
    };
    /** One pixel, as long as you have any; changing its colour costs no extra one. */
    const put = (next: Map<string, AppStudyWallPixel>, x: number, y: number) => {
        const key = keyOf(x, y);
        // What already looks like this would cost a pixel for nothing.
        if (wall.pixels[(y + halfH) * wall.width + x + halfW] === color.toString(36)) {
            next.delete(key);
            return;
        }
        if (!next.has(key) && next.size >= room) return;
        next.set(key, { x, y, color });
    };
    const start = (event: React.PointerEvent<HTMLDivElement>) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        const at = cellAt(event);
        drawing.current = true;
        last.current = at;
        if (!at) return;
        const next = new Map(latest.current);
        // Another click on what you just placed takes it away again.
        if (next.get(keyOf(at.x, at.y))?.color === color) next.delete(keyOf(at.x, at.y));
        else put(next, at.x, at.y);
        change(next);
    };
    const move = (event: React.PointerEvent<HTMLDivElement>) => {
        if (!drawing.current) return;
        const at = cellAt(event);
        const from = last.current;
        if (!at || (from && at.x === from.x && at.y === from.y)) return;
        const next = new Map(latest.current);
        // From the previous pixel to this one, so a fast stroke leaves no gaps.
        const origin = from ?? at;
        const steps = Math.max(1, Math.abs(at.x - origin.x), Math.abs(at.y - origin.y));
        for (let step = 1; step <= steps; step += 1) {
            put(next, Math.round(origin.x + ((at.x - origin.x) * step) / steps), Math.round(origin.y + ((at.y - origin.y) * step) / steps));
        }
        last.current = at;
        change(next);
    };
    const end = () => {
        drawing.current = false;
        last.current = null;
    };

    const save = () => {
        setBusy(true);
        paintStudyWall(groupId, [...pending.values()])
            .then(
                (next) => {
                    onSaved(next);
                    change(NOTHING);
                },
                (error: unknown) => {
                    showToast(
                        error instanceof BlokError && error.code === 'NOT_ENOUGH_PIXELS'
                            ? t('Zoveel pixels heb je niet meer.', 'You do not have that many pixels left.')
                            : messageFor(error),
                        'error',
                    );
                    void onReload();
                },
            )
            .finally(() => setBusy(false));
    };

    const rows = useMemo(
        () =>
            Array.from({ length: VIEW }, (_, row) => {
                const y = view.y + row;
                let cells = '';
                for (let col = 0; col < VIEW; col += 1) {
                    const x = view.x + col;
                    const own = pending.get(keyOf(x, y));
                    cells += own ? own.color.toString(36) : (wall.pixels[(y + halfH) * wall.width + x + halfW] ?? '.');
                }
                return cells;
            }),
        [view, pending, wall, halfW, halfH],
    );
    const share = (value: number, of: number) => `${(value / of) * 100}%`;

    return (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,600px)_minmax(0,1fr)] lg:grid-rows-[auto_auto_1fr] lg:gap-x-6">
            <div
                aria-label={t('De hele muur', 'The whole wall')}
                role="img"
                className="cursor-pointer touch-none self-start select-none lg:col-start-2 lg:row-start-1"
                onPointerDown={(event) => {
                    event.currentTarget.setPointerCapture(event.pointerId);
                    look(event);
                }}
                onPointerMove={(event) => event.buttons & 1 && look(event)}
            >
                <WallImage wall={wall}>
                    {[...pending.values()].map((pixel) => (
                        <span
                            key={keyOf(pixel.x, pixel.y)}
                            className="absolute"
                            style={{
                                left: share(pixel.x + halfW, wall.width),
                                top: share(pixel.y + halfH, wall.height),
                                width: share(1, wall.width),
                                height: share(1, wall.height),
                                background: STUDY_DRAWING_PALETTE[pixel.color],
                            }}
                        />
                    ))}
                    {/* Navy with a white line in it: so the frame shows on every colour. */}
                    <span
                        className="absolute border-2 border-[#0E1A36] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.85)]"
                        style={{ left: share(view.x + halfW, wall.width), top: share(view.y + halfH, wall.height), width: share(VIEW, wall.width), height: share(VIEW, wall.height) }}
                    />
                </WallImage>
            </div>

            <div ref={frame} className="mx-auto w-full max-w-[600px] lg:col-start-1 lg:row-span-3 lg:row-start-1">
                <div
                    role="img"
                    aria-label={t('Tekenblad', 'Drawing board')}
                    className="cursor-crosshair touch-none overflow-hidden rounded-xl select-none"
                    style={{ width: board, height: board, background: PLASTER }}
                    onPointerDown={start}
                    onPointerMove={move}
                    onPointerUp={end}
                    onPointerCancel={end}
                >
                    {rows.map((cells, row) => (
                        <Row key={row} cells={cells} size={cell} />
                    ))}
                </div>
            </div>

            <div className="flex flex-wrap gap-1 lg:col-start-2">
                {STUDY_DRAWING_PALETTE.map((hex, index) => (
                    <button
                        key={hex}
                        type="button"
                        aria-label={t(`Kleur ${index + 1}`, `Colour ${index + 1}`)}
                        aria-pressed={index === color}
                        onClick={() => setColor(index)}
                        className={cn('size-9 rounded-[10px] border-2 p-0.5', index === color ? 'border-page-title' : 'border-transparent')}
                    >
                        <span className="block size-full rounded-md border border-border" style={{ background: hex }} />
                    </button>
                ))}
            </div>

            <div className="flex min-h-12 items-center gap-2 self-start lg:col-start-2">
                <div className="grid min-w-0 flex-1 gap-0.5" aria-live="polite">
                    <span className="text-body font-semibold text-fg">{left === 1 ? t('Nog 1 pixel', '1 pixel left') : t(`Nog ${left} pixels`, `${left} pixels left`)}</span>
                    {left === 0 && pending.size === 0 ? <span className="text-small text-fg-muted">{nextPixelText(wall)}</span> : null}
                </div>
                {pending.size > 0 ? (
                    <>
                        <button
                            type="button"
                            aria-label={t('Ongedaan maken', 'Undo')}
                            title={t('Ongedaan maken', 'Undo')}
                            onClick={() => change(new Map([...pending].slice(0, -1)))}
                            className="flex size-11 items-center justify-center rounded-full bg-surface-muted text-page-title hover:bg-surface-hover"
                        >
                            <Undo2 className="size-5" />
                        </button>
                        <button type="button" className="vtk-button vtk-button-primary" disabled={busy} onClick={save}>
                            {t('Bewaren', 'Save')}
                        </button>
                    </>
                ) : null}
            </div>
        </div>
    );
}

/** One row of the board; only a row that changed draws again. */
const Row = memo(function Row({ cells, size }: { cells: string; size: number }) {
    return (
        <div className="flex">
            {Array.from(cells, (char, index) => (
                <span
                    key={index}
                    className="block"
                    style={{ width: size, height: size, background: STUDY_DRAWING_PALETTE[parseInt(char, 36)] ?? PLASTER, boxShadow: 'inset -0.5px -0.5px 0 rgba(14, 26, 54, 0.14)' }}
                />
            ))}
        </div>
    );
});
