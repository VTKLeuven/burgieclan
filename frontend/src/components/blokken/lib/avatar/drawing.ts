import { useEffect, useState } from 'react';

import { STUDY_DRAWING_EMPTY, STUDY_DRAWING_PALETTE, STUDY_DRAWING_SIZE, isStudyDrawing } from '../vtkContract';
import { pngUri } from './png';
import { queueDrawing } from './render';

/**
 * Je eigen avatar, getekend op 20 bij 20 (december 2026). De server bewaart enkel
 * kleurnummers (`STUDY_DRAWING_PALETTE`, één teken per pixel in base 36); hier wordt dat
 * een PNG met harde randen, zoals de figuur (`png.ts`).
 */

export const SIZE = STUDY_DRAWING_SIZE;
export const PALETTE: readonly string[] = STUDY_DRAWING_PALETTE;
export const EMPTY = STUDY_DRAWING_EMPTY;
/** Het lichtblauwe vlak: de achtergrond van een leeg blad, en wat de gom zet. */
export const BACKGROUND = parseInt(EMPTY[0], 36);

const RGB = PALETTE.map((color) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)));

export const colorAt = (drawing: string, index: number) => parseInt(drawing[index], 36);

/** Een blad in één kleur: daar valt niets op te zien. */
export const isBlank = (drawing: string) => drawing.split('').every((char) => char === drawing[0]);

/**
 * Een potlood in pixels, op de tegel in de winkel zolang je zelf niets tekende: zo zie je
 * dat je hier zelf tekent, en niet een leeg vlak.
 */
export const PENCIL =
  '555555555555555555555555555555555555555555cc555555555005555555cc55ee555500h05555555555ee55500hhh055555555555550033hhh055555dd555500aa33h0055555dd55500aaab300555555555500aaabb00555555555500aaabb00555555555500aaabb00555555555500aaabb00555555555550aaabb00555555555550jjabb005555555555550jjjb00555555555555500jj055555555555555500055555555555555555555555555555555555555555555555555555555555555555555555555';

/** Eén pixel een andere kleur. */
export function paint(drawing: string, index: number, color: number): string {
  const char = color.toString(36);
  if (drawing[index] === char) return drawing;
  return drawing.slice(0, index) + char + drawing.slice(index + 1);
}

/** De emmer: elk aangrenzend pixel van dezelfde kleur (niet schuin) krijgt de nieuwe. */
export function fill(drawing: string, index: number, color: number): string {
  const from = drawing[index];
  const to = color.toString(36);
  if (from === to) return drawing;
  const cells = drawing.split('');
  const stack = [index];
  while (stack.length > 0) {
    const at = stack.pop()!;
    if (cells[at] !== from) continue;
    cells[at] = to;
    const x = at % SIZE;
    if (x > 0) stack.push(at - 1);
    if (x < SIZE - 1) stack.push(at + 1);
    if (at >= SIZE) stack.push(at - SIZE);
    if (at < SIZE * (SIZE - 1)) stack.push(at + SIZE);
  }
  return cells.join('');
}

const cache = new Map<string, string>();

/** De tekening als PNG, `scale` keer vergroot; `null` voor iets wat geen tekening is. */
export function drawingUri(drawing: string | null | undefined, scale = 8): string | null {
  if (!isStudyDrawing(drawing)) return null;
  const key = `${scale}:${drawing}`;
  const known = cache.get(key);
  if (known) return known;
  const d = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let index = 0; index < SIZE * SIZE; index += 1) {
    const [r, g, b] = RGB[colorAt(drawing, index)];
    d[index * 4] = r;
    d[index * 4 + 1] = g;
    d[index * 4 + 2] = b;
    d[index * 4 + 3] = 255;
  }
  const uri = pngUri({ w: SIZE, h: SIZE, d }, scale);
  if (cache.size >= 200) cache.delete(cache.keys().next().value as string);
  cache.set(key, uri);
  return uri;
}

/**
 * De tekening als PNG, zonder het scherm op te houden: wat al in de cache zit, komt meteen,
 * de rest gaat door de tekenwachtrij.
 */
export function useDrawingUri(drawing: string | null | undefined, scale = 8): string | null {
  const valid = isStudyDrawing(drawing);
  const key = valid ? `${scale}:${drawing}` : '';
  const [, setTick] = useState(0);
  const ready = key ? (cache.get(key) ?? null) : null;
  const hit = ready !== null;
  useEffect(() => {
    if (!valid || !key || hit) return;
    let alive = true;
    const stop = queueDrawing(
      `drawing:${key}`,
      () => {
        if (!cache.has(key)) drawingUri(drawing, scale);
      },
      () => {
        if (alive) setTick((n) => n + 1);
      },
    );
    return () => {
      alive = false;
      stop();
    };
    // `key` zegt alles over `drawing` en `scale`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, hit]);
  return ready;
}
