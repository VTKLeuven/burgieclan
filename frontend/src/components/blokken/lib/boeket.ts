import type { AppStudyKeepsake } from './vtkContract';
import { t } from './lang';
import data from './boeket.json';

/**
 * Het boeket van alle bloemen die je kreeg, en de potjes per persoon (29 december 2026). De
 * beelden en de maten maakt `scripts/blokken/boeket.py`; hier staat waar elke bloem komt. Geen
 * React, zodat Burgieclan het zo kan overnemen.
 */
export const HEAD_SIZES = data.koppen as [number, number][];
export const POT = data.pot as { w: number; h: number; plaatsen: [number, number][][] };
/** Zoveel bloemen staan er hoogstens in één potje: de nieuwste. */
export const POT_MAX = POT.plaatsen.length;

/** Tot hoeveel bloemen een maat papier genoeg is; meer dan de laatste past er niet in. */
const ROOM = [24, 50, 110];
export const BOUQUET_MAX = ROOM[ROOM.length - 1];
/** Het midden en de stralen van het groen, in blokjes van het kleinste papier. */
const BUSH = { x: 54, y: 40, rx: 40, ry: 28 };
/** De gulden hoek: zo ligt elke volgende bloem in het grootste gat. */
const TURN = Math.PI * (3 - Math.sqrt(5));

export type PlacedFlower<T> = { item: T; kind: number; x: number; y: number; w: number; h: number };
export type Bouquet<T> = { size: number; w: number; h: number; flowers: PlacedFlower<T>[] };

const kindOf = (flower: number | null) => (flower !== null && HEAD_SIZES[flower] ? flower : 0);

/** Elke bloem op haar plaats in het papier, van achter naar voren; `x` en `y` zijn de linkerbovenhoek. */
export function bouquetOf<T extends { flower: number | null }>(items: T[]): Bouquet<T> {
  const shown = items.slice(0, BOUQUET_MAX);
  const size = Math.max(0, ROOM.findIndex((room) => shown.length <= room));
  const scale = data.papier.schalen[size];
  // Met weinig bloemen staan ze samen in het midden, en niet elk aan een andere rand.
  const spread = Math.min(1, 0.3 + 0.7 * Math.sqrt(shown.length / ROOM[size]) + (size > 0 ? 0.2 : 0));
  const flowers = shown.map((item, index) => {
    const reach = Math.sqrt((index + 0.4) / shown.length) * spread;
    const angle = index * TURN - Math.PI / 2;
    const kind = kindOf(item.flower);
    const [w, h] = HEAD_SIZES[kind];
    return {
      item,
      kind,
      w,
      h,
      x: Math.round((BUSH.x + BUSH.rx * reach * Math.cos(angle)) * scale - w / 2),
      y: Math.round((BUSH.y + BUSH.ry * reach * Math.sin(angle)) * scale - h / 2),
    };
  });
  return {
    size,
    w: Math.round(data.papier.w * scale),
    h: Math.round(data.papier.h * scale),
    flowers: flowers.sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2)),
  };
}

/** De nieuwste bloemen van één persoon in een potje. Een enkele bloem krijgt een flesje. */
export function potOf<T extends { flower: number | null }>(items: T[], seed: string): { pot: number; flowers: PlacedFlower<T>[] } {
  const shown = items.slice(0, POT_MAX);
  const spots = POT.plaatsen[shown.length - 1] ?? [];
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) % 9973;
  return {
    pot: shown.length === 1 ? 3 : hash % 3,
    flowers: shown.map((item, index) => {
      const kind = kindOf(item.flower);
      const [w, h] = HEAD_SIZES[kind];
      const [x, y] = spots[index];
      return { item, kind, w, h, x: Math.floor(x - w / 2), y: Math.floor(y - h / 2) };
    }),
  };
}

const PARTS = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit' });

/** Naar welke blok een bloem hoort: de eerstvolgende examenperiode op dat moment. */
export function blokOf(createdAt: string): { key: string; label: string } {
  const [year, month, day] = PARTS.format(new Date(createdAt)).split('-').map(Number);
  // De januari-examens lopen tot in de eerste week van februari.
  if (month === 1 || (month === 2 && day <= 7) || month >= 10) {
    const of = month >= 10 ? year + 1 : year;
    return { key: `${of}-1`, label: t(`Blok januari ${of}`, `January exams ${of}`) };
  }
  if (month <= 6) return { key: `${year}-2`, label: t(`Blok juni ${year}`, `June exams ${year}`) };
  return { key: `${year}-3`, label: t(`Blok augustus ${year}`, `August exams ${year}`) };
}

export type FlowerGroup = { key: string; label: string; flowers: AppStudyKeepsake[] };

/** Alle bloemen per blok, de nieuwste eerst. */
export function bouquetsOf(notes: AppStudyKeepsake[]): FlowerGroup[] {
  const groups = new Map<string, FlowerGroup>();
  for (const note of notes) {
    if (note.kind !== 'bloem') continue;
    const { key, label } = blokOf(note.createdAt);
    const group = groups.get(key) ?? { key, label, flowers: [] };
    group.flowers.push(note);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** Alle bloemen per persoon, wie er het meeste gaf eerst. */
export function giversOf(notes: AppStudyKeepsake[]): FlowerGroup[] {
  const groups = new Map<string, FlowerGroup>();
  for (const note of notes) {
    if (note.kind !== 'bloem') continue;
    const group = groups.get(note.from.userId) ?? { key: note.from.userId, label: note.from.name, flowers: [] };
    group.flowers.push(note);
    groups.set(note.from.userId, group);
  }
  return [...groups.values()].sort((a, b) => b.flowers.length - a.flowers.length);
}
