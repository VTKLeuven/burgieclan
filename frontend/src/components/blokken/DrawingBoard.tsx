'use client';

import { cn } from '@/lib/utils';
import { Eraser, PaintBucket, Pencil, Pipette, Trash2, Undo2, type LucideIcon } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { Confirm } from './Art';
import { BACKGROUND, EMPTY, PALETTE, SIZE, colorAt, fill, paint } from './lib/avatar/drawing';
import { t } from './lib/lang';

type Tool = 'pen' | 'gum' | 'emmer' | 'pipet';
const TOOLS = (): { value: Tool; label: string; Icon: LucideIcon }[] => [
    { value: 'pen', label: t('Potlood', 'Pencil'), Icon: Pencil },
    { value: 'gum', label: t('Gom', 'Eraser'), Icon: Eraser },
    { value: 'emmer', label: t('Emmer', 'Fill'), Icon: PaintBucket },
    { value: 'pipet', label: t('Pipet', 'Colour picker'), Icon: Pipette },
];
/** This many steps back. */
const HISTORY = 40;

/**
 * The drawing board of 20 by 20 pixels: the board itself, pencil, eraser, fill and colour picker, undo,
 * clear everything, and the colours of `STUDY_DRAWING_PALETTE`. Drawing your avatar and a drawing on a
 * visit both use this board; what happens with it, the page decides. Ported from `DrawingBoard.tsx` in
 * vtk-app. Give another `key` for another board, so undo starts again.
 */
export function DrawingBoard({ value, onChange, width, bare = false }: { value: string; onChange: (next: string) => void; width: number; bare?: boolean }) {
    const [color, setColor] = useState(0);
    const [tool, setTool] = useState<Tool>('pen');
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
        history.current = [...history.current.slice(-(HISTORY - 1)), latest.current];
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
                <div className="flex w-full items-center gap-1">
                    {TOOLS().map(({ value: option, label, Icon }) => {
                        const on = tool === option;
                        return (
                            <button
                                key={option}
                                type="button"
                                aria-label={label}
                                aria-pressed={on}
                                title={label}
                                onClick={() => setTool(option)}
                                className={cn('flex size-11 items-center justify-center rounded-full', on ? 'bg-primary text-on-primary' : 'bg-surface-muted text-page-title hover:bg-surface-hover')}
                            >
                                <Icon className="size-5" />
                            </button>
                        );
                    })}
                    <span className="flex-1" />
                    <button type="button" aria-label={t('Ongedaan maken', 'Undo')} title={t('Ongedaan maken', 'Undo')} onClick={undo} className="flex size-11 items-center justify-center rounded-full bg-surface-muted text-page-title hover:bg-surface-hover">
                        <Undo2 className="size-5" />
                    </button>
                    <button
                        type="button"
                        aria-label={t('Alles wissen', 'Clear everything')}
                        title={t('Alles wissen', 'Clear everything')}
                        onClick={() => setClearing(true)}
                        className="flex size-11 items-center justify-center rounded-full bg-surface-muted text-page-title hover:bg-surface-hover"
                    >
                        <Trash2 className="size-5" />
                    </button>
                </div>
            </div>
            <div className="flex flex-wrap gap-1">
                {PALETTE.map((hex, index) => {
                    const on = index === color && tool !== 'gum';
                    return (
                        <button
                            key={hex}
                            type="button"
                            aria-label={t(`Kleur ${index + 1}`, `Colour ${index + 1}`)}
                            aria-pressed={on}
                            onClick={() => {
                                setColor(index);
                                if (tool === 'gum' || tool === 'pipet') setTool('pen');
                            }}
                            className={cn('size-[42px] rounded-full border-2 p-[3px]', on ? 'border-page-title' : 'border-transparent')}
                        >
                            <span className="block size-full rounded-full border border-border" style={{ background: hex }} />
                        </button>
                    );
                })}
            </div>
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
