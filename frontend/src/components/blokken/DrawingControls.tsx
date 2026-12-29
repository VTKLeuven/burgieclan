'use client';

import { cn } from '@/lib/utils';
import { Eraser, PaintBucket, Pencil, Pipette, Trash2, Undo2, type LucideIcon } from 'lucide-react';
import { PALETTE } from './lib/avatar/drawing';
import { t } from './lib/lang';

/**
 * The tools of every drawing board (29 December 2026, taken out of `DrawingBoard.tsx`): your avatar, a drawing
 * on a visit and the wall of a group have exactly the same buttons and colours. Ported from
 * `DrawingControls.tsx` in vtk-app.
 */
export type DrawingTool = 'pen' | 'gum' | 'emmer' | 'pipet';
const TOOLS = (): { value: DrawingTool; label: string; Icon: LucideIcon }[] => [
    { value: 'pen', label: t('Potlood', 'Pencil'), Icon: Pencil },
    { value: 'gum', label: t('Gom', 'Eraser'), Icon: Eraser },
    { value: 'emmer', label: t('Emmer', 'Fill'), Icon: PaintBucket },
    { value: 'pipet', label: t('Pipet', 'Colour picker'), Icon: Pipette },
];
/** This many steps back; a step is everything between pressing and letting go. */
export const DRAWING_HISTORY = 40;

export function DrawingTools({ tool, onTool, onUndo, onClear }: { tool: DrawingTool; onTool: (next: DrawingTool) => void; onUndo: () => void; onClear: () => void }) {
    return (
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
                        onClick={() => onTool(option)}
                        className={cn('flex size-11 items-center justify-center rounded-full', on ? 'bg-primary text-on-primary' : 'bg-surface-muted text-page-title hover:bg-surface-hover')}
                    >
                        <Icon className="size-5" />
                    </button>
                );
            })}
            <span className="flex-1" />
            <button type="button" aria-label={t('Ongedaan maken', 'Undo')} title={t('Ongedaan maken', 'Undo')} onClick={onUndo} className="flex size-11 items-center justify-center rounded-full bg-surface-muted text-page-title hover:bg-surface-hover">
                <Undo2 className="size-5" />
            </button>
            <button
                type="button"
                aria-label={t('Alles wissen', 'Clear everything')}
                title={t('Alles wissen', 'Clear everything')}
                onClick={onClear}
                className="flex size-11 items-center justify-center rounded-full bg-surface-muted text-page-title hover:bg-surface-hover"
            >
                <Trash2 className="size-5" />
            </button>
        </div>
    );
}

export function DrawingPalette({ color, tool, onColor, onTool }: { color: number; tool: DrawingTool; onColor: (next: number) => void; onTool: (next: DrawingTool) => void }) {
    return (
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
                            onColor(index);
                            if (tool === 'gum' || tool === 'pipet') onTool('pen');
                        }}
                        className={cn('size-[42px] rounded-full border-2 p-[3px]', on ? 'border-page-title' : 'border-transparent')}
                    >
                        <span className="block size-full rounded-full border border-border" style={{ background: hex }} />
                    </button>
                );
            })}
        </div>
    );
}
