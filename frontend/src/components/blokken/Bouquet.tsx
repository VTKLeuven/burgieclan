'use client';

import { cn } from '@/lib/utils';
import { Pixel } from './Art';
import { bouquetOf, POT, potOf, type PlacedFlower } from './lib/boeket';
import { intlLocale, t } from './lib/lang';
import { PIXEL } from './lib/pixel';
import type { AppStudyKeepsake } from './lib/vtkContract';
import { FLOWER_NAMES } from './Visit';

/** The flowers you got, in paper or in a pot. Ported from `BlokBoeket.tsx` in vtk-app; where each one goes is in `lib/boeket.ts`. */
const picture = (name: string) => `/images/blokken/${name}.png`;

export const keepsakeDay = (iso: string) => new Intl.DateTimeFormat(intlLocale(), { timeZone: 'Europe/Brussels', day: 'numeric', month: 'long' }).format(new Date(iso));

export const flowersText = (count: number) => (count === 1 ? t('1 bloem', '1 flower') : t(`${count} bloemen`, `${count} flowers`));

export const flowerNameOf = (note: AppStudyKeepsake) => FLOWER_NAMES()[note.flower ?? 0] ?? FLOWER_NAMES()[0];
/** "Marie, 14 januari": whom a flower is from. */
const giver = (note: AppStudyKeepsake) => `${note.from.name}, ${keepsakeDay(note.createdAt)}`;

/** This wide the name card can get; it stays within the bouquet. */
const TAG = 200;

const box = (flower: PlacedFlower<unknown>, scale: number) => ({
    left: flower.x * scale,
    top: flower.y * scale,
    width: flower.w * scale,
    height: flower.h * scale,
});

/** All flowers of one exam period in paper; a click on a flower says whom it is from. */
export function BouquetView({ flowers, width, picked, onPick }: { flowers: AppStudyKeepsake[]; width: number; picked: string | null; onPick: (id: string | null) => void }) {
    const bouquet = bouquetOf(flowers);
    const scale = width / bouquet.w;
    const chosen = bouquet.flowers.find((flower) => flower.item.id === picked);
    return (
        <div className="relative" style={{ width, height: bouquet.h * scale }}>
            <Pixel src={picture(`boeket-achter-${bouquet.size}`)} className="absolute inset-0 size-full" />
            {bouquet.flowers.map((flower) => {
                const on = flower.item.id === picked;
                const label = t(`${flowerNameOf(flower.item)} van ${giver(flower.item)}`, `${flowerNameOf(flower.item)} from ${giver(flower.item)}`);
                return (
                    <button
                        key={flower.item.id}
                        type="button"
                        aria-label={label}
                        onClick={(event) => {
                            event.stopPropagation();
                            onPick(on ? null : flower.item.id);
                        }}
                        className={cn('absolute cursor-pointer border-0 bg-transparent p-0 transition-transform hover:scale-125', on && 'z-[2] scale-125')}
                        style={box(flower, scale)}
                    >
                        <Pixel src={picture(`bloem-${flower.kind}`)} className="block size-full" />
                    </button>
                );
            })}
            {/* The paper lies in front of the flowers, but catches no click. */}
            <Pixel src={picture(`boeket-voor-${bouquet.size}`)} className="pointer-events-none absolute inset-0 size-full" />
            {chosen ? (
                <span
                    aria-live="polite"
                    className="pointer-events-none absolute z-[3] flex justify-center"
                    style={{ width: TAG, left: Math.min(width - TAG, Math.max(0, (chosen.x + chosen.w / 2) * scale - TAG / 2)), top: (chosen.y + chosen.h) * scale + 6 }}
                >
                    <span className="truncate rounded-xl px-3 py-1.5 text-small font-semibold" style={{ background: PIXEL.navy, color: PIXEL.white }}>
                        {giver(chosen.item)}
                    </span>
                </span>
            ) : null}
        </div>
    );
}

/** A pot with the newest flowers of one person. */
export function PotView({ flowers, seed, width }: { flowers: AppStudyKeepsake[]; seed: string; width: number }) {
    const { pot, flowers: placed } = potOf(flowers, seed);
    const scale = width / POT.w;
    if (placed.length === 0) return null;
    return (
        <span className="relative block" style={{ width, height: POT.h * scale }}>
            <Pixel src={picture(`pot-stelen-${placed.length}`)} className="absolute inset-0 size-full" />
            {placed.map((flower) => (
                <Pixel key={flower.item.id} src={picture(`bloem-${flower.kind}`)} className="absolute" style={box(flower, scale)} />
            ))}
            <Pixel src={picture(`pot-${pot}`)} className="absolute inset-0 size-full" />
        </span>
    );
}
