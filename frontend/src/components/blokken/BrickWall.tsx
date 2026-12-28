'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { MemberAvatar, Pixel } from './Art';
import { useReducedMotion } from './Island';
import { COIN } from './lib/avatars';
import { t } from './lib/lang';
import { PIXEL } from './lib/pixel';
import type { AppStudyMemberState } from './lib/vtkContract';

/**
 * The one festive moment of "Wat vroegen ze?": the bricks you got fall from the sky one by one and
 * become a little wall, the counter counts along, and in the end your avatar jumps on top. The same
 * brick as everywhere in Blokken (`COIN`), in the same slanted view as the city. With reduced motion
 * the wall is there at once. Ported from `BakstenenStapel.tsx` in vtk-app.
 */

/** The drawing of a brick is 28 by 22 pixels; `ALONG` is how far the next one shifts. */
const BRICK = { width: 28, height: 22 };
const ALONG = { x: 18, y: 9 };
const COURSE = 8;
const FALL_MS = 300;
const STAGGER_MS = 95;
const START_MS = 250;
const AVATAR = 46;
/** Above the wall: room for your avatar. */
const SKY = AVATAR + 26;
const PAPERS = [PIXEL.yellow, PIXEL.brick, PIXEL.green, PIXEL.blue, PIXEL.orange, PIXEL.gold];
const PAPER_COUNT = 26;

/** At most three rows, each a brick shorter: twelve becomes five, four and three. */
function brickRows(count: number): number[] {
    let base = 1;
    while (3 * base - 3 < count) base += 1;
    const rows: number[] = [];
    let left = count;
    for (let row = base; left > 0 && row > 0; row -= 1) {
        rows.push(Math.min(row, left));
        left -= Math.min(row, left);
    }
    return rows;
}

function plan(count: number) {
    const rows = brickRows(count);
    const base = rows[0] ?? 0;
    const lift = (rows.length - 1) * COURSE;
    const bricks = rows.flatMap((length, row) =>
        Array.from({ length }, (_, index) => ({ x: (index + row / 2) * ALONG.x, y: lift + (index + row / 2) * ALONG.y - row * COURSE })),
    );
    const last = rows.length - 1;
    const middle = ((rows[last] ?? 1) - 1) / 2 + last / 2;
    return {
        bricks,
        lift,
        width: Math.max(0, base - 1) * ALONG.x + BRICK.width,
        height: lift + Math.max(0, base - 1) * ALONG.y + BRICK.height,
        top: { x: middle * ALONG.x + BRICK.width / 2 - 1, y: lift + middle * ALONG.y - last * COURSE + 6 },
    };
}

export function BrickWall({ amount, you, width = 270 }: { amount: number; you: AppStudyMemberState | null; width?: number }) {
    const still = useReducedMotion();
    const wall = useMemo(() => plan(amount), [amount]);
    const scale = Math.min(3, width / wall.width);
    const root = useRef<HTMLDivElement>(null);
    const [counted, setCounted] = useState(0);
    const landed = still ? amount : counted;

    useEffect(() => {
        const element = root.current;
        if (still || !element) return;
        const done = START_MS + amount * STAGGER_MS + FALL_MS;
        const timers = Array.from({ length: amount }, (_, index) => window.setTimeout(() => setCounted(index + 1), START_MS + index * STAGGER_MS + FALL_MS));
        const animations = [...element.querySelectorAll<HTMLElement>('[data-brick]')].map((brick, index) =>
            brick.animate(
                [
                    { transform: 'translateY(-260px)', opacity: 0, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' },
                    { transform: 'translateY(-180px)', opacity: 1, offset: 0.2, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' },
                    { transform: 'translateY(0)', opacity: 1, offset: 0.64, easing: 'ease-out' },
                    { transform: 'translateY(-7px)', opacity: 1, offset: 0.81, easing: 'ease-in' },
                    { transform: 'translateY(0)', opacity: 1 },
                ],
                { duration: FALL_MS + 170, delay: START_MS + index * STAGGER_MS, fill: 'both' },
            ),
        );
        const avatar = element.querySelector<HTMLElement>('[data-avatar]');
        if (avatar) {
            animations.push(
                avatar.animate(
                    [
                        { transform: 'translateY(70px) scale(0)', opacity: 1, easing: 'ease-out' },
                        { transform: 'translateY(-26px) scale(1.12)', offset: 0.36, easing: 'ease-in' },
                        { transform: 'translateY(0) scale(1)', offset: 0.62, easing: 'ease-out' },
                        { transform: 'translateY(-7px) scale(1)', offset: 0.8, easing: 'ease-in' },
                        { transform: 'translateY(0) scale(1)', opacity: 1 },
                    ],
                    { duration: 720, delay: done, fill: 'both' },
                ),
            );
        }
        element.querySelectorAll<HTMLElement>('[data-paper]').forEach((paper, index) => {
            const angle = Math.PI * (1.08 + (index / (PAPER_COUNT - 1)) * 0.84);
            const reach = 85 + ((index * 37) % 75);
            const x = Math.cos(angle) * reach;
            const y = Math.sin(angle) * reach * 0.75;
            const turn = (index % 2 ? 1 : -1) * 200;
            animations.push(
                paper.animate(
                    [
                        { transform: 'translate(0, 0)', opacity: 1, easing: 'cubic-bezier(0.15, 0.7, 0.4, 1)' },
                        { transform: `translate(${x}px, ${y}px) rotate(${turn}deg)`, opacity: 1, offset: 0.5, easing: 'ease-in' },
                        { transform: `translate(${x * 1.08}px, ${y + 70}px) rotate(${turn * 1.6}deg)`, opacity: 0 },
                    ],
                    { duration: 1500, delay: done + 250, fill: 'forwards' },
                ),
            );
        });
        return () => {
            timers.forEach((timer) => window.clearTimeout(timer));
            animations.forEach((animation) => animation.cancel());
        };
    }, [amount, still]);

    const ground = [
        [-5, wall.lift + 13],
        [9, wall.lift + 6],
        [wall.width + 5, wall.height - 9],
        [wall.width - 9, wall.height + 2],
    ];
    return (
        <div ref={root} className="grid justify-items-center gap-3">
            <div
                role="img"
                aria-label={t(`Een muurtje van ${amount} bakstenen`, `A small wall of ${amount} bricks`)}
                className="relative"
                style={{ width: wall.width * scale, height: wall.height * scale + SKY }}
            >
                <svg
                    aria-hidden="true"
                    className="absolute overflow-visible text-surface-muted"
                    style={{ left: 0, top: SKY }}
                    width={wall.width * scale}
                    height={wall.height * scale}
                >
                    <polygon fill="currentColor" points={ground.map(([x, y]) => `${x * scale},${y * scale}`).join(' ')} />
                </svg>
                {wall.bricks.map((brick, index) => (
                    <div key={index} data-brick className={still ? 'absolute' : 'absolute opacity-0'} style={{ left: brick.x * scale, top: SKY + brick.y * scale }}>
                        <Pixel src={COIN} style={{ width: BRICK.width * scale, height: BRICK.height * scale }} />
                    </div>
                ))}
                {still
                    ? null
                    : Array.from({ length: PAPER_COUNT }, (_, index) => (
                          <span
                              key={index}
                              data-paper
                              aria-hidden="true"
                              className="absolute opacity-0"
                              style={{
                                  left: wall.top.x * scale,
                                  top: SKY + wall.top.y * scale - 20,
                                  width: index % 3 === 0 ? 9 : 7,
                                  height: index % 3 === 0 ? 9 : 7,
                                  background: PAPERS[index % PAPERS.length],
                              }}
                          />
                      ))}
                {you ? (
                    <div data-avatar className={still ? 'absolute' : 'absolute opacity-0'} style={{ left: wall.top.x * scale - AVATAR / 2, top: SKY + wall.top.y * scale - AVATAR }}>
                        <MemberAvatar member={you} size={AVATAR} ring={false} />
                    </div>
                ) : null}
            </div>
            <p className="m-0 text-[2.4rem] leading-none font-semibold tracking-tight text-page-title tabular-nums" aria-label={t(`Je kreeg ${amount} bakstenen`, `You got ${amount} bricks`)}>
                +{landed} <span className="text-title-lg text-fg-muted">{t('bakstenen', 'bricks')}</span>
            </p>
        </div>
    );
}
