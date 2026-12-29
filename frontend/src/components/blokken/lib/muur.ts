import { useEffect, useState } from 'react';

import { STUDY_DRAWING_PALETTE, type AppStudyWall } from './vtkContract';
import { pngUri } from './avatar/png';
import { queueDrawing } from './avatar/render';
import { PLOT, type IslandLayout } from './layout';
import ART from './muurkunst.json';
import { duskOf, type Look } from './sprites';

/**
 * De muur van een groep (29 december 2026): samen één tekening, een pixel per tien minuten studeren.
 * De server bewaart enkel kleurnummers; hier worden dat twee beelden: de muur van voren, en
 * dezelfde muur schuin op een vrij perceel van het eiland.
 */
type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb;
const PAINT = STUDY_DRAWING_PALETTE.map(rgb);
/** De kalk waar nog niemand tekende, en de steen eronder. */
export const PLASTER = '#EDE7DA';
const BARE = rgb(PLASTER);
const STONE = rgb('#B9B2A3');
const TOP = rgb('#DDD7CA');

/** Op het eiland is elke muur even groot, hoe groot de tekening ook is. */
const ISLAND = { w: 52, h: 26 };

/** Wat er van een muur te tekenen valt: de tekening en haar maten. */
export type WallDrawing = Pick<AppStudyWall, 'width' | 'height' | 'pixels'>;

/**
 * Zolang er niemand tekende, is een muur een beige vlak, en dat zag er saai uit (29 december 2026). Op de
 * tegel en op het eiland staat er dan een tekening uit `scripts/blokken/muurkunst.py`, elke dag een andere
 * en niet voor elke groep dezelfde. Eén echte pixel, en je ziet de muur zelf; op de muur zelf (`muur/[id]`)
 * is ze altijd echt, want daar teken je erop.
 */
export function wallOrArt(wall: AppStudyWall, groupId: string): WallDrawing {
  if (/[^.]/.test(wall.pixels)) return wall;
  const day = Math.floor(Date.now() / 86_400_000);
  const seed = Array.from(groupId).reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 9973, 7);
  return { width: ART.width, height: ART.height, pixels: ART.art[(seed + day) % ART.art.length] };
}

const colorOf = (wall: WallDrawing, index: number): Rgb => PAINT[parseInt(wall.pixels[index], 36)] ?? BARE;

/** De muur van voren. Een kleine muur wordt meer vergroot, zodat ze scherp blijft. */
function frontUri(wall: WallDrawing): string {
  const { width: w, height: h } = wall;
  const d = new Uint8ClampedArray(w * h * 4);
  for (let index = 0; index < w * h; index += 1) {
    const [r, g, b] = colorOf(wall, index);
    d[index * 4] = r;
    d[index * 4 + 1] = g;
    d[index * 4 + 2] = b;
    d[index * 4 + 3] = 255;
  }
  return pngUri({ w, h, d }, Math.max(3, Math.round(640 / w)));
}

export type IslandWall = { uri: string; w: number; h: number };

/**
 * De muur zoals ze op het eiland staat: de voorkant loopt van linksboven naar rechtsonder, met
 * een rand van steen en een schaduw rechts. Een grote tekening wordt verkleind door per blokje
 * het gemiddelde te nemen.
 */
function islandWall(wall: WallDrawing, dusk: number): IslandWall {
  const inner = ISLAND;
  const cols = inner.w + 2;
  const rows = inner.h + 3;
  const depth = 3;
  const w = cols + depth;
  const h = rows + depth + Math.ceil(cols / 2) + 1;
  const d = new Uint8ClampedArray(w * h * 4);
  const night = 1 - 0.5 * dusk;
  const put = (x: number, y: number, [r, g, b]: Rgb, light: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const at = (y * w + x) * 4;
    d[at] = r * light * night;
    d[at + 1] = g * light * night;
    // 's Nachts zoals de rest van de stad: donkerder, en wat blauwer.
    d[at + 2] = b * light * (1 - 0.32 * dusk);
    d[at + 3] = 255;
  };
  const cell = (col: number, row: number): Rgb => {
    const x0 = Math.floor((col * wall.width) / inner.w);
    const x1 = Math.max(x0 + 1, Math.floor(((col + 1) * wall.width) / inner.w));
    const y0 = Math.floor((row * wall.height) / inner.h);
    const y1 = Math.max(y0 + 1, Math.floor(((row + 1) * wall.height) / inner.h));
    const sum: Rgb = [0, 0, 0];
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) colorOf(wall, y * wall.width + x).forEach((value, part) => (sum[part] += value));
    }
    const count = (x1 - x0) * (y1 - y0);
    return [sum[0] / count, sum[1] / count, sum[2] / count];
  };
  for (let col = 0; col < cols; col += 1) {
    const slope = Math.floor(col / 2);
    // De bovenkant, een paar blokjes diep naar achter.
    for (let back = 1; back <= depth; back += 1) put(col + back, depth + slope - Math.ceil(back / 2), TOP, 1.05);
    for (let row = 0; row < rows; row += 1) {
      const edge = col === 0 || col === cols - 1 || row === 0 || row >= rows - 2;
      put(col, depth + slope + row, edge ? STONE : cell(col - 1, row - 1), 1);
    }
  }
  // De zijkant rechts, in de schaduw.
  const last = Math.floor((cols - 1) / 2);
  for (let back = 0; back < depth; back += 1) {
    for (let row = 0; row < rows; row += 1) put(cols + back, depth + last + row - Math.floor(back / 2), STONE, 0.76);
  }
  return { uri: pngUri({ w, h, d }, 4), w, h };
}

/** De muur op haar perceel, met haar linkerbovenhoek in blokjes, zoals een gebouw in `islandLayout`. */
export type PlacedWall = IslandWall & { order: number; left: number; top: number };

/** Het voorste vrije perceel; `skip` zijn er die al iets anders dragen (de zaal van een VTK-dag). */
export function placeWall(layout: IslandLayout, used: number, skip: number, image: IslandWall): PlacedWall | null {
  const { plan } = layout;
  const free = plan.slots
    .slice(plan.big + Math.min(used, plan.plots), plan.big + plan.plots)
    .sort((a, b) => b[0] + b[1] - (a[0] + a[1]));
  const slot = free[skip];
  if (!slot) return null;
  const [x, y, order] = slot;
  // De voet van de muur loopt over het midden van het perceel.
  const footX = 3;
  const footY = PLOT.d / 2 + 2;
  const left = x - y - PLOT.d + plan.left + footX + (PLOT.d - footY);
  const ground = plan.top - 1 + (x + y + footX + footY) / 2 - 2;
  return { ...image, order, left, top: ground - (ISLAND.h + 3) - 3 };
}

/** Of een punt (in blokjes, zoals bij `placedAt`) op de muur ligt. */
export function onWall(wall: PlacedWall, x: number, y: number): boolean {
  const px = x - wall.left;
  const py = y - wall.top - px / 2;
  return px >= 0 && px <= wall.w && py >= -2 && py <= ISLAND.h + 8;
}

const cache = new Map<string, unknown>();

/** Een beeld dat even duurt, buiten het tekenen van het scherm om. Het vorige blijft staan tot het nieuwe er is. */
export function useDrawn<T>(key: string | null, make: () => T): T | null {
  const [shown, setShown] = useState<{ key: string; image: T } | null>(null);
  const ready = key ? ((cache.get(key) as T | undefined) ?? null) : null;
  useEffect(() => {
    if (!key) return;
    let alive = true;
    const stop = queueDrawing(
      key,
      () => {
        if (cache.has(key)) return;
        if (cache.size >= 24) cache.delete(cache.keys().next().value as string);
        cache.set(key, make());
      },
      () => {
        if (alive) setShown({ key, image: cache.get(key) as T });
      },
    );
    return () => {
      alive = false;
      stop();
    };
    // `key` zegt alles over wat `make` tekent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!key) return null;
  return ready ?? shown?.image ?? null;
}

export function useWallUri(wall: WallDrawing | null | undefined): string | null {
  return useDrawn(wall ? `muur:${wall.width}:${wall.pixels}` : null, () => frontUri(wall!));
}

export function useIslandWall(wall: WallDrawing | null | undefined, look: Look): IslandWall | null {
  const dusk = duskOf(look);
  return useDrawn(wall ? `eilandmuur:${dusk}:${wall.width}:${wall.pixels}` : null, () => islandWall(wall!, dusk));
}
