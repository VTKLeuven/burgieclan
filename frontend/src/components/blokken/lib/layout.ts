import type { AppStudyBuild, AppStudyLandmark } from './vtkContract';
import { landmarkProgress, minutesOf } from './buildings';
import { buildingSprite, cityPlan, groundSprite, landmarkSprite, type Look, type Plan, type Sprite } from './sprites';

/**
 * Waar elk gebouw op het eiland staat, zonder React. Het eiland in de app
 * (`BlokEiland.tsx`) en de widgets (`src/blokken/widget.ts`) tekenen allebei hiermee,
 * zodat een gebouw op het startscherm op exact hetzelfde perceel staat als in de app.
 *
 * Alles staat in blokjes: `x` loopt naar rechtsonder, `y` naar linksonder.
 */
export const PLOT = { w: 60, d: 36 };
export const BIG = { w: 120, d: 72 };

/** Hoever een gebouw staat, van 0 tot 1. */
export type Plot = { key: string; building: string; progress: number };

/** Hoever een bewaard gebouw staat: af, of de werf waar je stopte. */
export function buildProgress(build: AppStudyBuild): number {
  return build.completed ? 1 : Math.min(0.99, build.seconds / (minutesOf(build.building) * 60));
}

export function plotsOf(builds: AppStudyBuild[]): Plot[] {
  return builds.map((build) => ({ key: build.id, building: build.building, progress: buildProgress(build) }));
}

/** Een gebouw op zijn perceel: `left` en `top` in blokjes vanaf de bovenkant van de bodem. */
export type Placed = { key: string; sprite: Sprite; order: number; left: number; top: number };

export type IslandLayout = {
  plan: Plan;
  ground: Sprite;
  /** Van achter naar voren is `order` oplopend. */
  buildings: Placed[];
  /** Zoveel blokjes lucht boven de bodem, voor de torens achteraan. */
  headroom: number;
};

/** Elk gebouw op zijn perceel, het oudste in het midden. `size`: minstens zoveel gewone percelen. */
export function islandLayout(plots: Plot[], landmarks: AppStudyLandmark[], look: Look, size = 0): IslandLayout {
  const big = landmarks.flatMap((landmark) => {
    const sprite = landmarkSprite(landmark.key, landmarkProgress(landmark), look);
    return sprite ? [{ key: landmark.key as string, sprite, ...BIG }] : [];
  });
  const plan = cityPlan(Math.max(size, plots.length), big.length);
  const ground = groundSprite(plan, look);

  const buildings = [
    ...big.slice(0, plan.big).map((entry, index) => ({ ...entry, slot: plan.slots[index] })),
    ...plots.slice(-plan.plots).map((plot, index) => ({
      key: plot.key,
      sprite: buildingSprite(plot.building, plot.progress, look),
      ...PLOT,
      slot: plan.slots[plan.big + index],
    })),
  ].map(({ key, sprite, w, d, slot: [x, y, order] }) => ({
    key,
    sprite,
    order,
    left: x - y - d + plan.left,
    top: plan.top - 1 + (x + y + w + d) / 2 - sprite.h,
  }));
  // De torens achteraan steken boven de bodem uit, en wie daar wandelt ook een beetje.
  const headroom = Math.max(14, ...buildings.map(({ top }) => -top));
  return { plan, ground, buildings, headroom };
}
