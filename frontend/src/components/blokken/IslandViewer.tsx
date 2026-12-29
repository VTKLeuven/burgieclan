'use client';

import { Dialog as HeadlessDialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { Minus, Plus, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { IslandViewerContext } from './Island';
import { skyCss } from './lib/daylight';
import { t } from './lib/lang';
import { useNewYear } from './lib/nieuwjaar';
import { PIXEL } from './lib/pixel';

/**
 * An island (or a group photo) over the whole window: scroll or the buttons to zoom, drag to look around,
 * and a click on a building (`onPlot` of `Island`). The web form of `EilandViewer.tsx` in vtk-app.
 *
 * The island is drawn `RENDER` times as wide as it fits and shown smaller, so the pixels stay sharp when
 * zooming in.
 */
const RENDER = 2;
/** At its real size the island fits in the width; this far you can zoom in. */
const MAX_ZOOM = 5;
/** A drag of more than this many pixels is no click. */
const DRAG = 5;
/** From here the sky is purple enough for light text. */
const LIGHT_TEXT_FROM = 0.6;

export function IslandViewer({
    title,
    dusk,
    island,
    footer,
    tappable = true,
    onClose,
}: {
    title: string;
    /** How dark it is, from 0 to 1 (`useDarkness`): the sky follows the sun. */
    dusk: number;
    /** The island at the given width. */
    island: (width: number) => ReactNode;
    /** What lies at the bottom over the island, like the building you clicked. */
    footer?: ReactNode;
    /** Whether a click on a building does something; otherwise the hint at the top does not say so. */
    tappable?: boolean;
    onClose: () => void;
}) {
    const [box, setBox] = useState({ width: 0, height: 0 });
    const frame = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const element = frame.current;
        if (!element) return;
        const observer = new ResizeObserver(([entry]) => setBox({ width: entry.contentRect.width, height: entry.contentRect.height }));
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    const fit = 1 / RENDER;
    // On New Year's Eve there is a sky above the city: on a wide screen it is then a little smaller, so the
    // countdown and the fireworks are in view.
    const fireworks = useNewYear().phase !== 'off';
    const content = useRef<HTMLDivElement>(null);
    const [contentHeight, setContentHeight] = useState(0);
    useEffect(() => {
        const element = content.current;
        if (!element) return;
        const observer = new ResizeObserver(() => setContentHeight(element.offsetHeight));
        observer.observe(element);
        return () => observer.disconnect();
    }, [box.width]);
    const rest = fireworks && contentHeight > 0 ? Math.min(fit, box.height / contentHeight) : fit;
    const viewer = useMemo(() => ({ fit, height: box.height }), [fit, box.height]);

    // `scale` null: not zoomed in, so it follows `rest`.
    const [stored, setView] = useState<{ scale: number | null; x: number; y: number }>({ scale: null, x: 0, y: 0 });
    const view = { ...stored, scale: stored.scale ?? rest };
    const clamp = (next: { scale: number | null; x: number; y: number }) => {
        const scale = Math.min(MAX_ZOOM * fit, Math.max(rest, next.scale ?? rest));
        const room = (size: number) => Math.max(0, (size * RENDER * scale - size) / 2) + size * 0.15;
        return {
            scale: scale <= rest ? null : scale,
            x: Math.min(room(box.width), Math.max(-room(box.width), next.x)),
            y: Math.min(room(box.height), Math.max(-room(box.height), next.y)),
        };
    };
    const zoomBy = (factor: number) => setView((current) => clamp({ scale: (current.scale ?? rest) * factor, x: current.x * factor, y: current.y * factor }));

    const drag = useRef<{ x: number; y: number; from: { x: number; y: number }; moved: boolean } | null>(null);

    const big = box.width * RENDER;
    return (
        <HeadlessDialog open onClose={onClose} className="relative z-50">
            <DialogPanel className="fixed inset-0 flex flex-col" style={{ background: skyCss(PIXEL.tiles.sky, PIXEL.navy, dusk) }}>
                <div className="relative z-10 flex items-center gap-3 px-4 pt-4">
                    <div className="min-w-0 flex-1">
                        <DialogTitle className="m-0 truncate text-title font-semibold" style={{ color: dusk >= LIGHT_TEXT_FROM ? PIXEL.white : PIXEL.navy }}>
                            {title}
                        </DialogTitle>
                        <p className="m-0 text-small opacity-75" style={{ color: dusk >= LIGHT_TEXT_FROM ? PIXEL.white : PIXEL.navy }}>
                            {tappable
                                ? t('Scroll om in te zoomen, sleep om rond te kijken, klik op een gebouw.', 'Scroll to zoom, drag to look around, click a building.')
                                : t('Scroll om in te zoomen, sleep om rond te kijken.', 'Scroll to zoom, drag to look around.')}
                        </p>
                    </div>
                    <button type="button" className="vtk-icon-button bg-surface!" aria-label={t('Uitzoomen', 'Zoom out')} onClick={() => zoomBy(1 / 1.5)}>
                        <Minus className="size-5" />
                    </button>
                    <button type="button" className="vtk-icon-button bg-surface!" aria-label={t('Inzoomen', 'Zoom in')} onClick={() => zoomBy(1.5)}>
                        <Plus className="size-5" />
                    </button>
                    <button type="button" className="vtk-icon-button bg-surface!" aria-label={t('Sluiten', 'Close')} onClick={onClose}>
                        <X className="size-5" />
                    </button>
                </div>
                <div
                    ref={frame}
                    className="relative flex-1 cursor-grab touch-none overflow-hidden select-none active:cursor-grabbing"
                    onWheel={(event) => zoomBy(event.deltaY < 0 ? 1.12 : 1 / 1.12)}
                    onPointerDown={(event) => {
                        drag.current = { x: event.clientX, y: event.clientY, from: { x: view.x, y: view.y }, moved: false };
                    }}
                    onPointerMove={(event) => {
                        const start = drag.current;
                        if (!start || !(event.buttons & 1)) return;
                        const dx = event.clientX - start.x;
                        const dy = event.clientY - start.y;
                        if (!start.moved && Math.hypot(dx, dy) < DRAG) return;
                        start.moved = true;
                        setView((current) => clamp({ ...current, x: start.from.x + dx, y: start.from.y + dy }));
                    }}
                    onPointerUp={() => {
                        // The click after a drag must not count as a click on a building.
                        if (drag.current?.moved) setTimeout(() => (drag.current = null), 0);
                        else drag.current = null;
                    }}
                    onClickCapture={(event) => {
                        if (drag.current?.moved) event.stopPropagation();
                    }}
                >
                    {box.width > 0 ? (
                        <div className="absolute inset-0 flex items-center justify-center">
                            <div ref={content} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, transformOrigin: 'center', flex: 'none' }}><IslandViewerContext.Provider value={viewer}>{island(big)}</IslandViewerContext.Provider></div>
                        </div>
                    ) : null}
                </div>
                {footer ? <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 p-4 *:pointer-events-auto">{footer}</div> : null}
            </DialogPanel>
        </HeadlessDialog>
    );
}
