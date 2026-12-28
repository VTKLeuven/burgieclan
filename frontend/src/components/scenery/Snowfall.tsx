'use client';

import { useEffect, useRef, type ReactNode } from 'react';

interface Flake {
    near: boolean;
    crystal: boolean;
    /** 0 is far away, 1 close by: closer flakes are larger, faster and whiter. */
    depth: number;
    x: number;
    y: number;
    radius: number;
    speed: number;
    sway: number;
    beat: number;
    phase: number;
    turn: number;
}

/** The part of the band that shows, in the drawing's units: right and bottom are the drawing's own. */
interface View {
    left: number;
    top: number;
    right: number;
}

/** The drawing it snows over. */
interface Stage {
    height: number;
    /** From here to the right there is no text over the drawing. */
    clearFrom: number;
}

/** Per square unit of the drawing: 95 flakes over the whole of Home's. */
const DENSITY = 95 / (1200 * 172);

const between = (from: number, to: number) => from + Math.random() * (to - from);
const share = (value: number) => Math.max(0, Math.min(1, value));

function newFlake(view: View, height: number, anywhere: boolean): Flake {
    const near = Math.random() < 0.45;
    const crystal = near && Math.random() < 0.45;
    const depth = near ? between(0.55, 1) : between(0, 0.5);
    return {
        near,
        crystal,
        depth,
        x: between(view.left - 20, view.right + 20),
        y: anywhere ? between(view.top, height) : view.top - between(6, 18),
        radius: crystal ? between(2.6, 4.4) : 0.55 + depth * 1.1,
        speed: crystal ? 6.8 : 6 + depth * 12.8,
        sway: between(3, 9),
        beat: between(0.5, 1.4),
        phase: between(0, 2 * Math.PI),
        turn: between(0, 2 * Math.PI),
    };
}

function move(flake: Flake, view: View, height: number, clock: number, seconds: number) {
    const wind = Math.sin(clock * 0.21) * 5 + Math.sin(clock * 0.083 + 2) * 4;
    flake.x += (wind * (0.4 + flake.depth * 0.8) + Math.sin(clock * flake.beat + flake.phase) * flake.sway) * seconds;
    flake.y += flake.speed * seconds;
    flake.turn += seconds * 0.35;
    const width = view.right - view.left + 40;
    if (flake.x < view.left - 20) flake.x += width;
    else if (flake.x > view.right + 20) flake.x -= width;
    if (flake.y > height) Object.assign(flake, newFlake(view, height, false), { near: flake.near });
}

function paint(context: CanvasRenderingContext2D, flake: Flake, { height, clearFrom }: Stage) {
    // Fainter behind the text: left of the buildings, or above them on a phone. They melt into the street.
    const quiet = Math.min(share((flake.x - clearFrom + 160) / 160), share((flake.y + 30) / 30));
    const alpha = (0.6 + flake.depth * 0.4) * (0.45 + 0.55 * quiet) * share((height - 1 - flake.y) / 9);
    if (alpha <= 0) return;
    context.globalAlpha = alpha;

    if (!flake.crystal) {
        context.beginPath();
        context.arc(flake.x, flake.y, flake.radius, 0, 2 * Math.PI);
        context.fill();
        return;
    }
    const r = flake.radius;
    context.save();
    context.translate(flake.x, flake.y);
    context.rotate(flake.turn);
    context.beginPath();
    for (let arm = 0; arm < 6; arm++) {
        context.moveTo(0, 0);
        context.lineTo(r, 0);
        context.moveTo(r * 0.86, r * 0.27);
        context.lineTo(r * 0.58, 0);
        context.lineTo(r * 0.86, -r * 0.27);
        context.rotate(Math.PI / 3);
    }
    context.stroke();
    context.restore();
}

/**
 * Snow over a drawing of Leuven, on two canvases: one behind the buildings (the children) and one in front.
 * It stands still for who asked for less motion, and stops while the band is out of sight.
 */
export default function Snowfall({ height, clearFrom, children }: Stage & { children: ReactNode }) {
    const frame = useRef<HTMLDivElement>(null);
    const behind = useRef<HTMLCanvasElement>(null);
    const front = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const box = frame.current;
        const drawing = box?.querySelector('svg');
        const layers = [behind.current, front.current].map((canvas) => ({ canvas, context: canvas?.getContext('2d') }));
        if (!box || !drawing) return;

        const still = window.matchMedia('(prefers-reduced-motion: reduce)');
        let flakes: Flake[] = [];
        let view: View = { left: 0, top: 0, right: 0 };
        let visible = true;
        let request = 0;
        let last = 0;
        let clock = 0;

        const draw = () => layers.forEach(({ canvas, context }, layer) => {
            if (!canvas || !context) return;
            context.save();
            context.setTransform(1, 0, 0, 1, 0, 0);
            context.clearRect(0, 0, canvas.width, canvas.height);
            context.restore();
            flakes.forEach((flake) => {
                if (flake.near === (layer === 1)) paint(context, flake, { height, clearFrom });
            });
        });

        const tick = (now: number) => {
            // After a pause (another tab), go on from here instead of catching up.
            const seconds = Math.min(0.05, (now - last) / 1000);
            last = now;
            clock += seconds;
            flakes.forEach((flake) => move(flake, view, height, clock, seconds));
            draw();
            request = requestAnimationFrame(tick);
        };

        const run = () => {
            cancelAnimationFrame(request);
            if (still.matches || !visible) return;
            last = performance.now();
            request = requestAnimationFrame(tick);
        };

        const measure = () => {
            const outer = box.getBoundingClientRect();
            const inner = drawing.getBoundingClientRect();
            if (outer.width === 0 || inner.height === 0) return;
            const scale = inner.height / height;
            const density = Math.min(2, window.devicePixelRatio || 1);
            view = {
                left: (outer.left - inner.left) / scale,
                top: (outer.top - inner.top) / scale,
                right: (outer.right - inner.left) / scale,
            };
            layers.forEach(({ canvas, context }) => {
                if (!canvas || !context) return;
                canvas.width = Math.round(outer.width * density);
                canvas.height = Math.round(outer.height * density);
                const k = scale * density;
                context.setTransform(k, 0, 0, k, -view.left * k, -view.top * k);
                context.fillStyle = context.strokeStyle = '#ffffff';
                context.lineCap = 'round';
                context.lineWidth = 0.75;
            });
            const area = (view.right - view.left) * (height - view.top);
            flakes = Array.from({ length: Math.round(DENSITY * area) }, () => newFlake(view, height, true));
            draw();
        };

        const resized = new ResizeObserver(measure);
        const seen = new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            run();
        });
        resized.observe(box);
        seen.observe(box);
        still.addEventListener('change', run);
        measure();
        run();

        return () => {
            cancelAnimationFrame(request);
            resized.disconnect();
            seen.disconnect();
            still.removeEventListener('change', run);
        };
    }, [height, clearFrom]);

    return (
        <div ref={frame} className="pointer-events-none absolute inset-0 print:hidden" aria-hidden="true">
            <canvas ref={behind} className="absolute inset-0 size-full dark:opacity-90" />
            {children}
            <canvas ref={front} className="absolute inset-0 size-full dark:opacity-90" />
        </div>
    );
}
