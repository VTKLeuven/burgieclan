import type { AppStudyBuild, AppStudyLandmark } from './vtkContract';
import { landmarkProgress, minutesOf } from './buildings';
import { buildingSprite, cityPlan, groundSprite, landmarkSprite, roofOf, ruinRoofOf, ruinSprite, type Look, type Plan, type Sprite } from './sprites';

/**
 * Waar elk gebouw op het eiland staat, zonder React. Het eiland in de app
 * (`BlokEiland.tsx`) en de widgets (`src/blokken/widget.ts`) tekenen allebei hiermee,
 * zodat een gebouw op het startscherm op exact hetzelfde perceel staat als in de app.
 *
 * Alles staat in blokjes: `x` loopt naar rechtsonder, `y` naar linksonder.
 */
export const PLOT = { w: 60, d: 36 };
export const BIG = { w: 120, d: 72 };

/**
 * Hoever een gebouw staat, van 0 tot 1. `ruin`: een werf die niet af raakte; die maak je
 * nooit meer af, dus ze staat er als ruïne. De werf die nu gebouwd wordt, is er geen.
 */
export type Plot = { key: string; building: string; progress: number; ruin?: boolean };

/** Hoever een bewaard gebouw staat: af, of de werf waar je stopte. */
export function buildProgress(build: AppStudyBuild): number {
  if (build.completed) return 1;
  const built = Math.min(0.99, build.seconds / (minutesOf(build.building) * 60));
  // Elke kar puin die iemand wegnam, maakt de ruïne kleiner (29 december 2026).
  const ruin = build.ruin;
  return ruin && ruin.carts > 0 ? built * Math.max(0, 1 - ruin.helpers.length / ruin.carts) : built;
}

export function plotsOf(builds: AppStudyBuild[]): Plot[] {
  return builds.map((build) => ({ key: build.id, building: build.building, progress: buildProgress(build), ruin: !build.completed }));
}

/**
 * Een gebouw op zijn perceel: `left` en `top` in blokjes vanaf de bovenkant van de bodem.
 * `roof` is waar een vogel op het dak staat, in de blokjes van het beeld; `null` bij een groot bouwwerk.
 */
export type Placed = {
  key: string;
  sprite: Sprite;
  order: number;
  left: number;
  top: number;
  roof: { x: number; y: number } | null;
  /** Het perceel in blokjes (`PLOT` of `BIG`), om een tik op het gebouw te herkennen. */
  w: number;
  d: number;
  /** De achterste hoek van het perceel op de bodem, in blokjes (voor de parade rond een groot bouwwerk). */
  x: number;
  y: number;
};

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
    ...big.slice(0, plan.big).map((entry, index) => ({ ...entry, roof: null, slot: plan.slots[index] })),
    ...plots.slice(-plan.plots).map((plot, index) => ({
      key: plot.key,
      sprite: plot.ruin ? ruinSprite(plot.building, plot.progress, look) : buildingSprite(plot.building, plot.progress, look),
      roof: plot.ruin ? ruinRoofOf(plot.building, plot.progress) : roofOf(plot.building, plot.progress),
      ...PLOT,
      slot: plan.slots[plan.big + index],
    })),
  ].map(({ key, sprite, roof, w, d, slot: [x, y, order] }) => ({
    key,
    sprite,
    roof,
    order,
    w,
    d,
    x,
    y,
    left: x - y - d + plan.left,
    top: plan.top - 1 + (x + y + w + d) / 2 - sprite.h,
  }));
  // De torens achteraan steken boven de bodem uit, en wie daar wandelt ook een beetje.
  const headroom = Math.max(14, ...buildings.map(({ top }) => -top));
  return { plan, ground, buildings, headroom };
}

/**
 * Welk gebouw ligt onder een punt (in blokjes, vanaf de bovenkant van de bodem), het
 * voorste eerst. Een gebouw is zijn beeld min de twee driehoeken onder zijn perceel, waar
 * je de straat of het gebouw ervoor ziet: van de linkse hoek van het perceel (`w` / 2 boven
 * de onderkant) naar de voorste (onderaan, `w` naar rechts) en terug op naar de rechtse.
 */
export function placedAt(buildings: Placed[], x: number, y: number): Placed | null {
  const front = [...buildings].sort((a, b) => b.order - a.order);
  for (const building of front) {
    const px = x - building.left;
    const py = y - building.top;
    const { w: width, h: height } = building.sprite;
    if (px < 0 || py < 0 || px > width || py > height) continue;
    const bottom = height - 2;
    const edge = px <= building.w ? bottom - building.w / 2 + px / 2 : bottom - (px - building.w) / 2;
    if (py <= edge + 1) return building;
  }
  return null;
}
