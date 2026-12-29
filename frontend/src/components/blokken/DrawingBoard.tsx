'use client';

import { cn } from '@/lib/utils';
import { memo, useEffect, useRef, useState } from 'react';
import { Confirm } from './Art';
import { DRAWING_HISTORY, DrawingPalette, DrawingTools, type DrawingTool } from './DrawingControls';
import { BACKGROUND, EMPTY, PALETTE, SIZE, colorAt, fill, paint } from './lib/avatar/drawing';
import { t } from './lib/lang';

/**
 * The drawing board of 20 by 20 pixels: the board itself, pencil, eraser, fill and colour picker, undo,
 * clear everything, and the colours of `STUDY_DRAWING_PALETTE`. Drawing your avatar and a drawing on a
 * visit both use this board; what happens with it, the page decides. Ported from `DrawingBoard.tsx` in
 * vtk-app. Give another `key` for another board, so undo starts again.
 */
export function DrawingBoard({ value, onChange, width, bare = false }: { value: string; onChange: (next: string) => void; width: number; bare?: boolean }) {
    const [color, setColor] = useState(0);
    const [tool, setTool] = useState<DrawingTool>('pen');
    const [clearing, setClearing] = useState(false);
    const history = useRef<string[]>([]);
    const last = useRef<number | null>(null);
    const drawing = useRef(false);
    // A fast stroke gives several moves before the next render: each step builds on the previous one.
    const latest = useRef(value);
    useEffect(() => {
        latest.current = value;
    }, [value]);
    const cell = width / SIZE;

    const emit = (next: string) => {
        latest.current = next;
        onChange(next);
    };
    const remember = () => {
        history.current = [...history.current.slice(-(DRAWING_HISTORY - 1)), latest.current];
    };
    const cellAt = (event: React.PointerEvent<HTMLDivElement>): number | null => {
        const box = event.currentTarget.getBoundingClientRect();
        const x = Math.floor((event.clientX - box.left) / cell);
        const y = Math.floor((event.clientY - box.top) / cell);
        if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return null;
        return y * SIZE + x;
    };
    /** From the previous pixel to this one, so a fast stroke leaves no gaps. */
    const stroke = (from: number | null, to: number) => {
        const ink = tool === 'gum' ? BACKGROUND : color;
        let next = latest.current;
        if (from === null) {
            emit(paint(next, to, ink));
            return;
        }
        let [x0, y0] = [from % SIZE, Math.floor(from / SIZE)];
        const [x1, y1] = [to % SIZE, Math.floor(to / SIZE)];
        const dx = Math.abs(x1 - x0);
        const dy = -Math.abs(y1 - y0);
        const sx = x0 < x1 ? 1 : -1;
        const sy = y0 < y1 ? 1 : -1;
        let error = dx + dy;
        for (;;) {
            next = paint(next, y0 * SIZE + x0, ink);
            if (x0 === x1 && y0 === y1) break;
            const twice = 2 * error;
            if (twice >= dy) {
                error += dy;
                x0 += sx;
            }
            if (twice <= dx) {
                error += dx;
                y0 += sy;
            }
        }
        emit(next);
    };
    const start = (event: React.PointerEvent<HTMLDivElement>) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        const at = cellAt(event);
        last.current = null;
        if (at === null) return;
        if (tool === 'pipet') {
            setColor(colorAt(latest.current, at));
            setTool('pen');
            return;
        }
        remember();
        if (tool === 'emmer') {
            emit(fill(latest.current, at, color));
            return;
        }
        drawing.current = true;
        stroke(null, at);
        last.current = at;
    };
    const move = (event: React.PointerEvent<HTMLDivElement>) => {
        if (!drawing.current || (tool !== 'pen' && tool !== 'gum')) return;
        const at = cellAt(event);
        if (at === null || at === last.current) return;
        stroke(last.current, at);
        last.current = at;
    };
    const end = () => {
        drawing.current = false;
        last.current = null;
    };
    const undo = () => {
        const previous = history.current.pop();
        if (previous !== undefined) emit(previous);
    };

    return (
        <div className="grid gap-4">
            <div className={cn('grid justify-items-center gap-3', bare ? '' : 'vtk-panel p-4')}>
                <div
                    role="img"
                    aria-label={t('Tekenblad van 20 bij 20 pixels', 'Drawing board of 20 by 20 pixels')}
                    className="cursor-crosshair touch-none overflow-hidden rounded-lg select-none"
                    style={{ width, height: width }}
                    onPointerDown={start}
                    onPointerMove={move}
                    onPointerUp={end}
                    onPointerCancel={end}
                >
                    {Array.from({ length: SIZE }, (_, row) => (
                        <Row key={row} cells={value.slice(row * SIZE, row * SIZE + SIZE)} size={cell} />
                    ))}
                </div>
                <DrawingTools tool={tool} onTool={setTool} onUndo={undo} onClear={() => setClearing(true)} />
            </div>
            <DrawingPalette color={color} tool={tool} onColor={setColor} onTool={setTool} />
            <Confirm
                open={clearing}
                title={t('Alles wissen?', 'Clear everything?')}
                body={t('Je begint dan met een leeg blad.', 'You start again with an empty sheet.')}
                confirm={t('Wissen', 'Clear')}
                danger
                onClose={() => setClearing(false)}
                onConfirm={() => {
                    remember();
                    emit(EMPTY);
                    setClearing(false);
                }}
            />
        </div>
    );
}

/** One row of the board; only a row that changed draws again. A soft grid shows where a pixel starts. */
const Row = memo(function Row({ cells, size }: { cells: string; size: number }) {
    return (
        <div className="flex">
            {Array.from(cells, (char, index) => (
                <span key={index} className="block" style={{ width: size, height: size, background: PALETTE[parseInt(char, 36)], boxShadow: 'inset -0.5px -0.5px 0 rgba(14, 26, 54, 0.1)' }} />
            ))}
        </div>
    );
});
