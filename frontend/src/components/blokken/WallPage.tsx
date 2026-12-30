'use client';

import { useToast } from '@/components/ui/Toast';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { BlokError, fetchStudyWall, messageFor, paintStudyWall, useBlokResource } from './api';
import { Confirm } from './Art';
import { KeepsakesWait } from './BouquetPage';
import { DRAWING_HISTORY, DrawingPalette, DrawingTools, type DrawingTool } from './DrawingControls';
import { useWidth } from './Island';
import { nextPixelText, WallImage } from './Wall';
import { t } from './lib/lang';
import { PLASTER } from './lib/muur';
import { STUDY_DRAWING_PALETTE, STUDY_WALL_BATCH, STUDY_WALL_PIXEL_SECONDS, type AppStudyWall, type AppStudyWallPixel } from './lib/vtkContract';

/** The part you draw in is this many pixels wide and high. */
const PIXEL_MINUTES = STUDY_WALL_PIXEL_SECONDS / 60;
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
    const [tool, setTool] = useState<DrawingTool>('pen');
    const [clearing, setClearing] = useState(false);
    const [pending, setPending] = useState<Pending>(NOTHING);
    const [busy, setBusy] = useState(false);
    // The top left of the part you see large, counted from the middle of the wall.
    const [view, setView] = useState({ x: -Math.floor(VIEW / 2), y: -Math.floor(VIEW / 2) });
    const [frame, wide] = useWidth<HTMLDivElement>(320);
    const halfW = wall.width / 2;
    const halfH = wall.height / 2;
    const left = Math.max(0, wall.left - pending.size);
    // Whole pixels, so every square is exactly as large.
    const cell = Math.max(8, Math.floor(wide / VIEW));
    const board = cell * VIEW;

    // A fast stroke gives several moves before the next render.
    const latest = useRef(pending);
    const last = useRef<{ x: number; y: number } | null>(null);
    const drawing = useRef(false);
    // Undo goes per stroke: everything that was added between pressing and letting go.
    const history = useRef<Pending[]>([]);
    const before = useRef<Pending | null>(null);
    const change = (next: Pending) => {
        latest.current = next;
        setPending(next);
    };
    const remember = (state: Pending) => {
        history.current = [...history.current.slice(-(DRAWING_HISTORY - 1)), state];
    };
    /** A step in the current stroke; what changes nothing is no step back either. */
    const step = (next: Pending, changed: boolean) => {
        if (!changed) return;
        if (before.current) remember(before.current);
        before.current = null;
        change(next);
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
    const onWall = (x: number, y: number) => wall.pixels[(y + halfH) * wall.width + x + halfW];
    /** The colour of this place, with what you just placed yourself, in base 36; `.` is bare. */
    const charAt = (state: Pending, x: number, y: number) => state.get(keyOf(x, y))?.color.toString(36) ?? onWall(x, y);
    /**
     * One pixel, as long as you have any; changing its colour costs no extra one. The eraser takes away what
     * you did not save yet: what is on the wall stays until somebody draws over it.
     */
    const put = (next: Map<string, AppStudyWallPixel>, x: number, y: number): boolean => {
        const key = keyOf(x, y);
        // What already looks like this would cost a pixel for nothing.
        if (tool === 'gum' || onWall(x, y) === color.toString(36)) return next.delete(key);
        if (next.get(key)?.color === color || (!next.has(key) && next.size >= wall.left)) return false;
        next.set(key, { x, y, color });
        return true;
    };
    /** Fill: outwards from where you click, within the part you see and as long as you have pixels. */
    const pour = (next: Map<string, AppStudyWallPixel>, at: { x: number; y: number }): boolean => {
        const from = charAt(latest.current, at.x, at.y);
        if (from === color.toString(36)) return false;
        const seen = new Set([keyOf(at.x, at.y)]);
        const queue = [at];
        let changed = false;
        for (let index = 0; index < queue.length; index += 1) {
            const { x, y } = queue[index];
            if (put(next, x, y)) changed = true;
            for (const [nx, ny] of [
                [x + 1, y],
                [x - 1, y],
                [x, y + 1],
                [x, y - 1],
            ]) {
                const inside = nx >= view.x && ny >= view.y && nx < view.x + VIEW && ny < view.y + VIEW;
                if (!inside || seen.has(keyOf(nx, ny)) || charAt(latest.current, nx, ny) !== from) continue;
                seen.add(keyOf(nx, ny));
                queue.push({ x: nx, y: ny });
            }
        }
        return changed;
    };
    const start = (event: React.PointerEvent<HTMLDivElement>) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        const at = cellAt(event);
        last.current = null;
        before.current = latest.current;
        if (!at) return;
        if (tool === 'pipet') {
            const picked = parseInt(charAt(latest.current, at.x, at.y), 36);
            if (Number.isNaN(picked)) return;
            setColor(picked);
            setTool('pen');
            return;
        }
        const next = new Map(latest.current);
        if (tool === 'emmer') {
            step(next, pour(next, at));
            return;
        }
        drawing.current = true;
        last.current = at;
        step(next, put(next, at.x, at.y));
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
        let changed = false;
        for (let index = 1; index <= steps; index += 1) {
            const x = Math.round(origin.x + ((at.x - origin.x) * index) / steps);
            const y = Math.round(origin.y + ((at.y - origin.y) * index) / steps);
            if (put(next, x, y)) changed = true;
        }
        last.current = at;
        step(next, changed);
    };
    const end = () => {
        drawing.current = false;
        last.current = null;
        before.current = null;
    };
    const undo = () => {
        const previous = history.current.pop();
        if (previous) change(previous);
    };

    /**
     * vtk.be takes at most `STUDY_WALL_BATCH` pixels at a time, so more go in parts. After each part only
     * what was saved goes away: when it breaks off halfway, the rest is still there.
     */
    const save = async () => {
        setBusy(true);
        try {
            const keys = [...latest.current.keys()];
            for (let index = 0; index < keys.length; index += STUDY_WALL_BATCH) {
                const batch = keys.slice(index, index + STUDY_WALL_BATCH).flatMap((key) => latest.current.get(key) ?? []);
                if (batch.length === 0) continue;
                const saved = await paintStudyWall(groupId, batch);
                const rest = new Map(latest.current);
                for (const pixel of batch) {
                    const key = keyOf(pixel.x, pixel.y);
                    if (rest.get(key)?.color === pixel.color) rest.delete(key);
                }
                onSaved(saved);
                history.current = [];
                change(rest);
            }
        } catch (error) {
            showToast(
                error instanceof BlokError && error.code === 'NOT_ENOUGH_PIXELS'
                    ? t('Zoveel pixels heb je niet meer.', 'You do not have that many pixels left.')
                    : messageFor(error),
                'error',
            );
            void onReload();
        } finally {
            setBusy(false);
        }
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

            <div ref={frame} className="mx-auto grid w-full max-w-[600px] justify-items-center gap-3 lg:col-start-1 lg:row-span-3 lg:row-start-1">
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
                <DrawingTools tool={tool} onTool={setTool} onUndo={undo} onClear={() => pending.size > 0 && setClearing(true)} />
            </div>

            <div className="lg:col-start-2">
                <DrawingPalette color={color} tool={tool} onColor={setColor} onTool={setTool} />
            </div>

            <div className="flex min-h-12 items-center gap-2 self-start lg:col-start-2">
                <div className="grid min-w-0 flex-1 gap-0.5" aria-live="polite">
                    <span className="text-body font-semibold text-fg">{left === 1 ? t('Nog 1 pixel', '1 pixel left') : t(`Nog ${left} pixels`, `${left} pixels left`)}</span>
                    <span className="text-small text-fg-muted">
                        {left === 0 && pending.size === 0
                            ? nextPixelText(wall)
                            : t(`Je krijgt een pixel voor elke ${PIXEL_MINUTES} minuten dat je studeert.`, `You get a pixel for every ${PIXEL_MINUTES} minutes you study.`)}
                    </span>
                </div>
                {pending.size > 0 ? (
                    <button type="button" className="vtk-button vtk-button-primary" disabled={busy} onClick={() => void save()}>
                        {t('Bewaren', 'Save')}
                    </button>
                ) : null}
            </div>
            <Confirm
                open={clearing}
                title={t('Alles wissen?', 'Clear everything?')}
                body={t('Wat je nog niet bewaarde, gaat weg. De muur zelf blijft.', 'What you did not save yet goes away. The wall itself stays.')}
                confirm={t('Wissen', 'Clear')}
                danger
                onClose={() => setClearing(false)}
                onConfirm={() => {
                    remember(latest.current);
                    change(NOTHING);
                    setClearing(false);
                }}
            />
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
