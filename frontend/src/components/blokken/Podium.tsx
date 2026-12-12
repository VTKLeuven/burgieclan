'use client';

import { Pixel } from './Art';
import { formatSpan, t } from './lib/lang';
import { podiumPlaceSprite, postEmblemSprite } from './lib/podium';

/**
 * The podium of the praesidium group under "Per post": the three highest posts stand on three blocks next
 * to each other (2, 1, 3) with their own pixel emblem on top, the name and the time under it. A click on a
 * block shows who is in that post. Ported from `BlokPodium.tsx` in vtk-app; the drawings come from
 * `podium.json` (`lib/podium.ts`), so the caller waits for `podiumReady`.
 */

export type PostStanding = { key: string; name: string; memberCount: number; mine: boolean; seconds: number; place: number };

/** The highest a block and emblem together reach, in units of the drawing. */
const STAGE_UNITS = 58;
const SCALE = 2.4;

/** One emblem of a post, scaled to fit a little square (for the list). */
export function PostEmblem({ slug, size = 32 }: { slug: string; size?: number }) {
    const sprite = postEmblemSprite(slug);
    const scale = Math.min(size / sprite.w, size / sprite.h);
    return (
        <span className="flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
            <Pixel src={sprite.uri} style={{ width: sprite.w * scale, height: sprite.h * scale }} />
        </span>
    );
}

/** The three blocks (place 2, 1, 3) next to each other on a light surface. */
export function PostPodium({ top, onOpen }: { top: PostStanding[]; onOpen: (post: PostStanding) => void }) {
    const scale = SCALE;
    const stageHeight = Math.ceil(STAGE_UNITS * scale);
    // Order on a podium: silver (2) left, gold (1) in the middle, bronze (3) right.
    const slots: (1 | 2 | 3)[] = top.length >= 3 ? [2, 1, 3] : top.length === 2 ? [1, 2] : [1];
    return (
        <div className="flex items-end justify-around gap-1 rounded-card bg-surface-muted px-2 py-4">
            {slots.map((place) => {
                const post = top.find((entry) => entry.place === place) ?? top[place - 1];
                if (!post) return null;
                const ped = podiumPlaceSprite(place);
                const emblem = postEmblemSprite(post.key);
                const pedLeft = (Math.max(ped.w, emblem.w) - ped.w) / 2;
                const pedTop = stageHeight / scale - ped.h;
                const boxWidth = Math.max(ped.w, emblem.w) * scale;
                return (
                    <button
                        key={post.key}
                        type="button"
                        aria-label={t(`${place}. ${post.name}, ${formatSpan(post.seconds)}. Toont wie er op deze post staat`, `${place}. ${post.name}, ${formatSpan(post.seconds)}. Shows who is in this post`)}
                        onClick={() => onOpen(post)}
                        className="flex min-w-0 flex-1 flex-col items-center rounded-card p-1 transition-opacity hover:opacity-75"
                    >
                        <span className="relative block" style={{ width: boxWidth, height: stageHeight }}>
                            <Pixel src={ped.uri} className="absolute" style={{ left: pedLeft * scale, top: pedTop * scale, width: ped.w * scale, height: ped.h * scale }} />
                            <Pixel
                                src={emblem.uri}
                                className="absolute"
                                style={{
                                    left: (pedLeft + ped.ax - emblem.ax) * scale,
                                    top: (pedTop + ped.ay - emblem.ay) * scale,
                                    width: emblem.w * scale,
                                    height: emblem.h * scale,
                                }}
                            />
                        </span>
                        <span className={post.mine ? 'mt-1 line-clamp-2 text-center text-small font-bold text-fg' : 'mt-1 line-clamp-2 text-center text-small font-semibold text-fg'}>{post.name}</span>
                        <span className="text-small font-semibold tabular-nums text-page-title">{formatSpan(post.seconds)}</span>
                    </button>
                );
            })}
        </div>
    );
}
