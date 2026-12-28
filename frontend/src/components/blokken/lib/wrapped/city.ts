import type { AppStudyBuild, AppStudyLandmark, AppStudyWrapped } from '../vtkContract';
import { landmarkProgress } from '../buildings';
import { buildProgress, islandLayout, plotsOf, type IslandLayout } from '../layout';
import { buildingSprite, groundSprite, landmarkSprite, lookAt, ruinSprite, type Look, type Sprite } from '../sprites';
import { artOf, type Art } from './decode';
import type { Rect } from './mp4';
import { blend, type Sheet } from './raster';
import { cityTimeline, landmarkShareAt, landmarksIn, shareAt, type CityTimeline } from './story';

/**
 * De stad van je Wrapped: waar elk gebouw staat en welk beeld het op elk moment toont. De kaart
 * in de app tekent dat met beelden; `CityCanvas` hieronder met pixels, voor het beeld en het
 * filmpje. Allebei uit dezelfde `CityPlan`.
 */
export type CityPlan = {
  timeline: CityTimeline;
  /** Elk gebouw op zijn perceel zoals het eindigt (op hele blokjes: een perceel kan op een half liggen), van achter naar voren; `turn` is zijn nummer in de timeline, -1 bij een groot bouwwerk. */
  places: { key: string; left: number; bottom: number; order: number; turn: number }[];
  layout: IslandLayout;
  /** De maat van het hele beeld in blokjes, met de lucht boven de bodem erbij. */
  w: number;
  h: number;
  spriteAt: (place: number, at: number, look: Look) => Sprite | null;
};

/** Zo klein kan een eiland zijn; met een paar gebouwen staat er dan nog groen omheen. */
const MIN_PLOTS = 6;

export function planCity(wrapped: AppStudyWrapped): CityPlan {
  const { builds } = wrapped;
  const landmarks = landmarksIn(wrapped);
  const timeline = cityTimeline(builds, landmarks);
  const layout = islandLayout(plotsOf(builds), landmarks, lookAt(wrapped.theme, 0), MIN_PLOTS);
  const turns = new Map(builds.map((build, index) => [build.id, index]));
  const places = [...layout.buildings]
    .sort((a, b) => a.order - b.order)
    .map(({ key, left, top, sprite, order }) => ({ key, left, bottom: Math.floor(top + sprite.h), order, turn: turns.get(key) ?? -1 }));
  const landmarkOf = new Map<string, AppStudyLandmark>(landmarks.map((landmark) => [landmark.key, landmark]));

  const spriteAt = (place: number, at: number, look: Look) => {
    const { key, turn } = places[place];
    if (turn < 0) {
      const landmark = landmarkOf.get(key);
      if (!landmark || at < 0) return null;
      const share = landmarkShareAt(timeline, at);
      return landmarkSprite(key, share * landmarkProgress(landmark), look);
    }
    const share = shareAt(timeline, turn, at);
    return share === 0 ? null : buildAt(builds[turn], share, look);
  };
  return { timeline, places, layout, w: layout.ground.w, h: layout.ground.h + layout.headroom, spriteAt };
}

/** Een werf die niet af raakte, staat er meteen als ruïne: ze eerst laten groeien en dan instorten is plagen. */
function buildAt(build: AppStudyBuild, share: number, look: Look): Sprite {
  return build.completed ? buildingSprite(build.building, share, look) : ruinSprite(build.building, buildProgress(build), look);
}

const OPAQUE = 0x1000000;
/** Zoveel rijen gaan er in een stuk werk: van de stad op ware grootte, en van het vel. */
const BAND = 32;
const LAY_BAND = 10;
const PATCH = 64;

/** De gewichten van een rij pixels in het grote beeld die samen een pixel van het kleine worden. */
type Spans = { from: Int32Array; to: Int32Array; first: Uint16Array; last: Uint16Array };
function spansOf(size: number, scale: number): Spans {
  const from = new Int32Array(size);
  const to = new Int32Array(size);
  const first = new Uint16Array(size);
  const last = new Uint16Array(size);
  for (let i = 0; i < size; i += 1) {
    const a = i / scale;
    const b = (i + 1) / scale;
    from[i] = Math.floor(a);
    to[i] = Math.max(from[i], Math.ceil(b - 1e-6) - 1);
    if (from[i] === to[i]) first[i] = last[i] = 64;
    else {
      first[i] = Math.round((from[i] + 1 - a) * 64);
      last[i] = Math.round((b - to[i]) * 64);
    }
  }
  return { from, to, first, last };
}

/**
 * De stad op ware grootte, en verkleind op een vel. Een gebouw dat groeit, hertekent enkel zijn
 * eigen stuk: de bodem en wat er in dat stuk staat, van achter naar voren.
 */
export class CityCanvas {
  private readonly plan: CityPlan;
  /** Kleur per blokje, met `OPAQUE` erbij waar er iets staat. */
  private readonly px: Uint32Array;
  private readonly shown: (Sprite | null)[];
  private readonly spans: { x: Spans; y: Spans };
  readonly w: number;
  readonly h: number;
  readonly scale: number;
  private look: Look;

  /** `width` en `height`: waar de stad in moet passen, in pixels van het vel. */
  constructor(plan: CityPlan, theme: string, width: number, height: number) {
    this.plan = plan;
    this.look = lookAt(theme, 0);
    this.scale = Math.min(width / plan.w, height / plan.h);
    this.w = Math.floor(plan.w * this.scale);
    this.h = Math.floor(plan.h * this.scale);
    this.px = new Uint32Array(plan.w * plan.h);
    this.shown = plan.places.map(() => null);
    this.spans = { x: spansOf(this.w, this.scale), y: spansOf(this.h, this.scale) };
  }

  /** Alles opnieuw, bij een ander licht; in stukken, want een grote stad kost een telefoon een seconde. */
  *repaint(dusk: number, at: number): Generator<void> {
    const { plan } = this;
    this.look = lookAt(this.look.theme, dusk);
    for (let place = 0; place < plan.places.length; place += 1) {
      this.shown[place] = plan.spriteAt(place, at, this.look);
      yield;
    }
    for (let y = 0; y < plan.h; y += BAND) {
      this.paint({ x: 0, y, w: plan.w, h: BAND });
      yield;
    }
  }

  /** Naar een later moment; geeft stuk voor stuk welk deel van het vel (vanaf de hoek van de stad) veranderde. */
  *advance(at: number): Generator<Rect> {
    const changed: Rect[] = [];
    this.plan.places.forEach((spot, place) => {
      const next = this.plan.spriteAt(place, at, this.look);
      const before = this.shown[place];
      if (next === before || !next) return;
      this.shown[place] = next;
      const h = Math.max(next.h, before?.h ?? 0);
      const y = spot.bottom + this.plan.layout.headroom - h;
      for (let from = 0; from < h; from += PATCH) changed.push({ x: spot.left, y: y + from, w: next.w, h: Math.min(PATCH, h - from) });
    });
    // Eerst alles getekend, dan pas verkleind: op een rand telt ook de rij van het volgende stuk mee.
    for (const rect of changed) this.paint(rect);
    for (const { x, y, w, h } of changed) {
      const left = Math.floor(x * this.scale) - 1;
      const top = Math.floor(y * this.scale) - 1;
      yield { x: left, y: top, w: Math.ceil((x + w) * this.scale) + 1 - left, h: Math.ceil((y + h) * this.scale) + 1 - top };
    }
  }

  private paint(rect: Rect) {
    const { plan, px } = this;
    const { headroom } = plan.layout;
    const x0 = Math.max(0, rect.x);
    const y0 = Math.max(0, rect.y);
    const clip = { x: x0, y: y0, w: Math.min(plan.w, rect.x + rect.w) - x0, h: Math.min(plan.h, rect.y + rect.h) - y0 };
    for (let row = 0; row < clip.h; row += 1) px.fill(0, (clip.y + row) * plan.w + clip.x, (clip.y + row) * plan.w + clip.x + clip.w);
    this.stamp(artOf(groundSprite(plan.layout.plan, this.look)), 0, headroom, clip);
    plan.places.forEach(({ left, bottom }, place) => {
      const sprite = this.shown[place];
      if (!sprite) return;
      const top = bottom + headroom - sprite.h;
      if (left >= clip.x + clip.w || left + sprite.w <= clip.x || top >= clip.y + clip.h || top + sprite.h <= clip.y) return;
      this.stamp(artOf(sprite), left, top, clip);
    });
  }

  private stamp(art: Art, left: number, top: number, clip: Rect) {
    const { px, plan } = this;
    const { index, colors } = art;
    const x0 = Math.max(left, clip.x);
    const x1 = Math.min(left + art.w, clip.x + clip.w);
    const y1 = Math.min(top + art.h, clip.y + clip.h);
    for (let y = Math.max(top, clip.y); y < y1; y += 1) {
      let from = (y - top) * art.w + x0 - left;
      let to = y * plan.w + x0;
      for (let x = x0; x < x1; x += 1) {
        const value = index[from++];
        if (value !== 0) px[to] = OPAQUE | colors[value];
        to += 1;
      }
    }
  }

  /** De hele stad op het vel. */
  *layAll(on: Sheet, left: number, top: number, sky: number): Generator<void> {
    for (let y = 0; y < this.h; y += LAY_BAND) {
      this.lay(on, left, top, sky, { x: 0, y, w: this.w, h: LAY_BAND });
      yield;
    }
  }

  /** Legt een stuk van de stad op het vel, met haar hoek op (`left`, `top`) en `sky` erachter. */
  lay(on: Sheet, left: number, top: number, sky: number, rect: Rect) {
    const { px, plan, spans } = this;
    const x1 = Math.min(this.w, rect.x + rect.w);
    const y1 = Math.min(this.h, rect.y + rect.h);
    for (let y = Math.max(0, rect.y); y < y1; y += 1) {
      const sy = spans.y.from[y];
      const ey = Math.min(plan.h - 1, spans.y.to[y]);
      for (let x = Math.max(0, rect.x); x < x1; x += 1) {
        const sx = spans.x.from[x];
        const ex = Math.min(plan.w - 1, spans.x.to[x]);
        const at = (top + y) * on.w + left + x;
        // De meeste stukjes zijn een kleur, of leeg: dan valt er niets te middelen.
        const first = px[sy * plan.w + sx];
        let flat = true;
        for (let row = sy; flat && row <= ey; row += 1) {
          for (let place = row * plan.w + sx, end = row * plan.w + ex; place <= end; place += 1) {
            if (px[place] !== first) {
              flat = false;
              break;
            }
          }
        }
        if (flat) {
          on.px[at] = first < OPAQUE ? sky : first & 0xffffff;
          continue;
        }
        let red = 0;
        let green = 0;
        let blue = 0;
        let solid = 0;
        let all = 0;
        for (let row = sy; row <= ey; row += 1) {
          const tall = row === sy ? spans.y.first[y] : row === ey ? spans.y.last[y] : 64;
          for (let column = sx; column <= ex; column += 1) {
            const weight = tall * (column === sx ? spans.x.first[x] : column === ex ? spans.x.last[x] : 64);
            const value = px[row * plan.w + column];
            all += weight;
            if (value < OPAQUE) continue;
            solid += weight;
            red += ((value >>> 16) & 255) * weight;
            green += ((value >>> 8) & 255) * weight;
            blue += (value & 255) * weight;
          }
        }
        const paint = (Math.round(red / solid) << 16) | (Math.round(green / solid) << 8) | Math.round(blue / solid);
        on.px[at] = solid === all ? paint : blend(sky, paint, Math.round((solid / all) * 256));
      }
    }
  }
}
