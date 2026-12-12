'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useReducedMotion } from './Island';
import { PIXEL } from './lib/pixel';

/**
 * The site collapses: whoever stops a timer before the building is finished sees the site shake and the
 * top pieces fall down, with some dust and a heap of rubble. Only a picture: your time and your bricks
 * stay what vtk.be says. Then the site turns into the ruin that lands on your island (`after`), since it
 * can never be finished. Fixed, so it falls the same way every time; with reduced motion the ruin is there
 * at once. Ported from `BlokInstorting.tsx` in vtk-app.
 */

/** When the pieces lie still and the site turns into the ruin, in milliseconds. */
const SETTLED = 1900;

/** The colours of the blocks: brick, stone, slate and wood, like the buildings in `vox.py`. */
const RUBBLE = [PIXEL.brick, PIXEL.brick2, PIXEL.stone, PIXEL.cream, PIXEL.slate, PIXEL.wood, PIXEL.orange];
const PIECES = 16;
const DUST = 7;

/** The same number between 0 and 1 every time. */
const chance = (seed: number) => {
    const value = Math.sin(seed * 78.233 + 1.7) * 43758.5453;
    return value - Math.floor(value);
};

type Piece = { left: number; top: number; size: number; color: string; fall: number; drift: number; turn: number; delay: number };

function piecesFor(width: number, height: number, progress: number): Piece[] {
    // What stands starts at the bottom; the pieces come from the top of what stands.
    const roof = height * (1 - Math.max(0.25, Math.min(1, progress)) * 0.85);
    return Array.from({ length: PIECES }, (_, index) => {
        const size = Math.round(width * (0.035 + chance(index * 3) * 0.04));
        const top = roof + chance(index * 5 + 1) * height * 0.18;
        return {
            left: width * (0.28 + chance(index * 7 + 2) * 0.44),
            top,
            size,
            color: RUBBLE[index % RUBBLE.length],
            fall: height - top - size * (1 + chance(index * 11 + 3) * 1.2),
            drift: (chance(index * 13 + 4) - 0.5) * width * 0.5,
            turn: (chance(index * 17 + 5) - 0.5) * 540,
            delay: 220 + index * 55 + chance(index * 19 + 6) * 160,
        };
    });
}

/**
 * `children` is the site (`BuildingImage` with the crane), as wide as `width`. `after`, the ruin, takes its
 * place once the pieces lie still; at the bottom, like every building on its plot.
 */
export function Collapse({ width, progress, children, after }: { width: number; progress: number; children: ReactNode; after?: ReactNode }) {
    const still = useReducedMotion();
    const site = useRef<HTMLDivElement>(null);
    const layer = useRef<HTMLDivElement>(null);
    const ruin = useRef<HTMLDivElement>(null);
    const [height, setHeight] = useState(0);
    const ruined = Boolean(after);

    useEffect(() => {
        if (!ruined) return;
        const fade = (element: HTMLElement | null, from: number, to: number) =>
            element?.animate([{ opacity: from }, { opacity: to }], { duration: still ? 0 : 600, delay: still ? 0 : SETTLED, easing: 'ease-in-out', fill: 'both' });
        const animations = [fade(site.current, 1, 0), fade(layer.current, 1, 0), fade(ruin.current, 0, 1)];
        return () => animations.forEach((animation) => animation?.cancel());
    }, [ruined, still, height]);

    useEffect(() => {
        const element = site.current;
        if (!element) return;
        const observer = new ResizeObserver(([entry]) => setHeight(entry.contentRect.height));
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        if (still || !site.current) return;
        const shake = site.current.animate(
            [0, 5, -5, 4, -4, 3, -2, 0].map((x) => ({ transform: `translateX(${x}px)` })),
            { duration: 55 * 7, easing: 'linear' },
        );
        return () => shake.cancel();
    }, [still]);

    const pieces = height > 0 ? piecesFor(width, height, progress) : [];
    useEffect(() => {
        const root = layer.current;
        if (!root || height === 0) return;
        const animations: Animation[] = [];
        root.querySelectorAll<HTMLElement>('[data-piece]').forEach((element, index) => {
            const piece = pieces[index];
            if (!piece) return;
            const end = `translate(${piece.drift}px, ${piece.fall}px) rotate(${piece.turn}deg)`;
            if (still) {
                element.style.transform = end;
                return;
            }
            const duration = 520 + piece.fall * 1.2;
            animations.push(
                element.animate(
                    [
                        { transform: 'translate(0, 0) rotate(0deg)', easing: 'cubic-bezier(0.55, 0, 1, 0.45)' },
                        { transform: end, offset: duration / (duration + 330), easing: 'ease-out' },
                        { transform: `translate(${piece.drift}px, ${piece.fall * 0.94}px) rotate(${piece.turn}deg)`, offset: (duration + 110) / (duration + 330) },
                        { transform: end },
                    ],
                    { duration: duration + 330, delay: piece.delay, fill: 'both' },
                ),
            );
        });
        root.querySelectorAll<HTMLElement>('[data-dust]').forEach((element, index) => {
            if (still) return;
            const side = (chance(index * 29 + 1) - 0.5) * width * 0.7;
            animations.push(
                element.animate(
                    [
                        { opacity: 0.55, transform: 'translate(0, 0) scale(0.6)' },
                        { opacity: 0, transform: `translate(${side}px, ${-height * 0.12}px) scale(1.6)` },
                    ],
                    { duration: 1100, delay: 700 + index * 70, easing: 'ease-out', fill: 'both' },
                ),
            );
        });
        return () => animations.forEach((animation) => animation.cancel());
        // The pieces follow from width, height and progress.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [still, width, height, progress]);

    return (
        <div className="relative" style={{ width }}>
            <div ref={site}>{children}</div>
            {after ? (
                <div ref={ruin} className="pointer-events-none absolute inset-x-0 bottom-0 opacity-0">
                    {after}
                </div>
            ) : null}
            {height > 0 ? (
                <div ref={layer} className="pointer-events-none absolute inset-0" aria-hidden="true">
                    {Array.from({ length: DUST }, (_, index) => {
                        const size = width * (0.05 + chance(index * 23) * 0.04);
                        return (
                            <span
                                key={`stof-${index}`}
                                data-dust=""
                                className="absolute rounded-xs opacity-0"
                                style={{ left: width / 2 - size / 2, top: height - size * 1.4, width: size, height: size, background: PIXEL.white2 }}
                            />
                        );
                    })}
                    {pieces.map((piece, index) => (
                        <span
                            key={index}
                            data-piece=""
                            className="absolute rounded-[1px]"
                            style={{ left: piece.left, top: piece.top, width: piece.size, height: piece.size, background: piece.color }}
                        />
                    ))}
                </div>
            ) : null}
        </div>
    );
}
