import { useEffect, useMemo, useState } from 'react';

import type { AppStudyLook } from '../vtkContract';
import type { StreetSprite } from '../sprites';
import { miniColors, miniWalker, type MiniColors } from './mini';
import {
  composeGroupPhoto,
  couplePlan,
  couplesOf,
  frontOf,
  fronts,
  layoutGroup,
  lookKey,
  posed,
  posedFront,
  posedKey,
  type GroupPhoto,
  type Member,
} from './photo';
import { pngUri } from './png';
import { renderFigure, type FigurePart, type Pose } from './voxel';

export { lookKey, type GroupPhoto } from './photo';

/**
 * Figuren tekenen zonder dat de app hapert (december 2026).
 *
 * Eén figuur tekenen kost op een telefoon enkele tientallen milliseconden, en een groep
 * van tachtig is dan seconden werk. Daarom gaat alles door één wachtrij die per beeld
 * werkt en tussendoor de app laat ademen, en wordt elk beeld bewaard: een figuur die je
 * één keer zag, staat er de volgende keer meteen.
 */

export type FigureImage = { uri: string; w: number; h: number };

const images = new Map<string, FigureImage>();
const MAX_IMAGES = 400;

function remember(key: string, image: FigureImage) {
  if (images.size >= MAX_IMAGES) images.delete(images.keys().next().value as string);
  images.set(key, image);
}

type Job = { key: string; run: () => void; waiting: (() => void)[]; urgent: boolean };
const queue: Job[] = [];
const byKey = new Map<string, Job>();
let pumping = false;

function cancel(job: Job, done: () => void) {
  const at = job.waiting.indexOf(done);
  if (at >= 0) job.waiting.splice(at, 1);
  if (job.waiting.length === 0 && byKey.get(job.key) === job) {
    byKey.delete(job.key);
    const qi = queue.indexOf(job);
    if (qi >= 0) queue.splice(qi, 1);
  }
}

/**
 * Werkt de wachtrij per één opdracht af, met een pauze ertussen zodat aanrakingen,
 * bladen en animaties altijd tijd krijgen op de JS-thread.
 */
function pump() {
  try {
    const job = queue.shift();
    if (job) {
      byKey.delete(job.key);
      try {
        job.run();
      } catch {
        // Een figuur die niet lukt, blijft leeg; de rest van de rij gaat door.
      }
      while (job.waiting.length > 0) job.waiting.shift()!();
    }
  } finally {
    if (queue.length > 0) setTimeout(pump, queue[0].urgent ? 4 : 16);
    else pumping = false;
  }
}

function schedule(key: string, run: () => void, done: () => void, urgent = false): () => void {
  const known = byKey.get(key);
  if (known) {
    known.waiting.push(done);
    if (urgent && !known.urgent) {
      known.urgent = true;
      const at = queue.indexOf(known);
      if (at > 0) {
        queue.splice(at, 1);
        queue.unshift(known);
      }
    }
    return () => cancel(known, done);
  }
  const job: Job = { key, run, waiting: [done], urgent };
  byKey.set(key, job);
  if (urgent) queue.unshift(job);
  else queue.push(job);
  if (!pumping) {
    pumping = true;
    setTimeout(pump, urgent ? 4 : 16);
  }
  return () => cancel(job, done);
}

/**
 * Een ander beeld dat in dezelfde wachtrij getekend wordt (de status rond een avatar,
 * `src/blokken/status.ts`), zodat een volle ranglijst de app niet laat haperen.
 */
export const queueDrawing = schedule;

const imageKey = (look: AppStudyLook, part: FigurePart, scale: number, turns: number) => `${part}:${scale}:${turns}:${lookKey(look)}`;

/** Een figuur of een stuk ervan als beeld, al getekend of `null`. */
export function figureImageNow(look: AppStudyLook, part: FigurePart, scale: number, turns = 0): FigureImage | null {
  return images.get(imageKey(look, part, scale, turns)) ?? null;
}

/**
 * Een figuur als beeld, zodra het getekend is. `urgent` gaat voor in de rij: de figuur
 * die je nu aanpast, wacht niet op de tegels eronder.
 */
export function useFigureImage(look: AppStudyLook | null, part: FigurePart = 'portret', scale = 4, turns = 0, urgent = false): FigureImage | null {
  const key = look ? imageKey(look, part, scale, turns) : '';
  const [, setTick] = useState(0);
  const ready = key ? (images.get(key) ?? null) : null;
  const hit = ready !== null;
  useEffect(() => {
    if (!look || !key || hit) return;
    let alive = true;
    const stop = schedule(
      key,
      () => {
        if (images.has(key)) return;
        const picture = renderFigure(look, part, turns);
        remember(key, { uri: pngUri(picture, scale), w: picture.w, h: picture.h });
      },
      () => {
        if (alive) setTick((n) => n + 1);
      },
      urgent,
    );
    return () => {
      alive = false;
      stop();
    };
    // `key` zegt alles over `look`, `part`, `scale` en `turns`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, urgent, hit]);
  return ready;
}

// ── Op straat ─────────────────────────────────────────────────────────────

const miniColorsByLook = new Map<string, MiniColors>();
const walkers = new Map<string, StreetSprite[]>();

/**
 * Je figuur als wandelaar op het eiland (`miniWalker`), zodra hij getekend is: beide
 * passen in de vier richtingen. `dusk` gaat per kwart, zodat de schemering niet bij elke
 * stap van de klok een nieuw figuurtje vraagt. De kleuren uit de grote figuur halen is
 * het dure deel en gebeurt één keer per figuur.
 */
export function useMiniWalker(look: AppStudyLook | null, dusk = 0): StreetSprite[] | null {
  const step = Math.round(Math.max(0, Math.min(1, dusk)) * 4) / 4;
  const lk = look ? lookKey(look) : '';
  const key = look ? `mini:${step}:${lk}` : '';
  const [, setTick] = useState(0);
  const ready = key ? (walkers.get(key) ?? null) : null;
  const hit = ready !== null;
  useEffect(() => {
    if (!look || !key || hit) return;
    let alive = true;
    const stop = schedule(
      key,
      () => {
        if (walkers.has(key)) return;
        let colors = miniColorsByLook.get(lk);
        if (!colors) {
          colors = miniColors(look);
          if (miniColorsByLook.size >= MAX_IMAGES) miniColorsByLook.delete(miniColorsByLook.keys().next().value as string);
          miniColorsByLook.set(lk, colors);
        }
        if (walkers.size >= 40) walkers.delete(walkers.keys().next().value as string);
        walkers.set(key, miniWalker(look, step, colors));
      },
      () => {
        if (alive) setTick((n) => n + 1);
      },
    );
    return () => {
      alive = false;
      stop();
    };
    // `key` zegt alles over `look` en `dusk`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, hit]);
  return ready;
}

// ── De groepsfoto ─────────────────────────────────────────────────────────

const photos = new Map<string, GroupPhoto>();

/**
 * Wacht kort na het openen van een scherm voor de groepsfoto begint, zodat de navigatie
 * en een eerste tik niet achter tientallen figuren in de rij hoeven te wachten.
 */
function deferStart(run: () => void): () => void {
  let idle: number | null = null;
  const timer = setTimeout(() => {
    if (typeof requestIdleCallback === 'function') {
      idle = requestIdleCallback(() => run(), { timeout: 150 });
    } else {
      run();
    }
  }, 120);
  return () => {
    clearTimeout(timer);
    if (idle !== null && typeof cancelIdleCallback === 'function') cancelIdleCallback(idle);
  };
}

/**
 * Wie de foto kant-en-klaar kan geven (29 december 2026). Een groep van tachtig tekenen kost een telefoon
 * vele seconden, en na elke herstart opnieuw. vtk.be tekent ze met dezelfde code en houdt ze bij, en wat je
 * het laatst zag, blijft op het toestel staan. De app en Burgieclan melden zich elk met hun eigen opslag en
 * hun eigen weg naar vtk.be; meldt niemand zich, of lukt het niet, dan tekent het toestel zelf.
 */
export type PhotoDesk = {
  /** De foto van vtk.be, met de `id` van elk lid; gooit als het niet lukt. Zonder tekent het toestel altijd zelf. */
  ask?: (members: Member[]) => Promise<SharpPhoto>;
  read: (key: string) => KeptPhoto | null;
  write: (key: string, kept: KeptPhoto) => void;
};
/** Een foto en hoe scherp ze getekend is. */
export type SharpPhoto = { photo: GroupPhoto; scale: number };
/** `who`: van welke figuren het beeld is, zodat een andere trui een nieuwe foto vraagt. */
export type KeptPhoto = SharpPhoto & { who: string };

let desk: PhotoDesk | null = null;
export function setPhotoDesk(next: PhotoDesk) {
  desk = next;
}

/** Foto's van vtk.be, per `who`. */
const served = new Map<string, SharpPhoto>();
const asking = new Map<string, Promise<SharpPhoto>>();
/** Lukt vragen niet (geen netwerk, een oudere site), dan proberen we het een tijd niet meer. */
const ASK_AGAIN = 5 * 60 * 1000;
let askAfter = 0;
/** Zo lang krijgt vtk.be voor het toestel er zelf aan begint. */
const HEAD_START = 1500;

const whoOf = (members: Member[]) => members.map((member) => `${member.id}=${lookKey(member.look)}>${member.holdsHandWith ?? ''}`).join(',');

/** Een korte sleutel voor wie erop staat, zonder hun figuur: per groep blijft er zo één foto bewaard. */
function slotOf(members: Member[]): string {
  let a = 0x811c9dc5;
  let b = members.length;
  for (const { id } of members)
    for (let i = 0; i <= id.length; i++) {
      const c = i < id.length ? id.charCodeAt(i) : 44;
      a = Math.imul(a ^ c, 0x01000193);
      b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 13);
    }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

function keepServed(who: string, photo: SharpPhoto) {
  if (served.size > 20) served.delete(served.keys().next().value as string);
  served.set(who, photo);
}

/** Vraagt de foto aan vtk.be, één keer tegelijk, en bewaart ze. */
function askDesk(ask: NonNullable<PhotoDesk['ask']>, who: string, members: Member[]): Promise<SharpPhoto> {
  const running = asking.get(who);
  if (running) return running;
  const request = ask(members)
    .then(
      (photo) => {
        keepServed(who, photo);
        desk?.write(slotOf(members), { who, ...photo });
        return photo;
      },
      (error: unknown) => {
        askAfter = Date.now() + ASK_AGAIN;
        throw error;
      },
    )
    .finally(() => asking.delete(who));
  asking.set(who, request);
  return request;
}

/**
 * De groepsfoto, zodra ze klaar is. Eerst wat op het toestel bewaard staat (ook als iemand intussen iets
 * anders aantrok: dan komt de nieuwe erover zodra ze er is), dan die van vtk.be, en anders tekent het
 * toestel ze zelf, met elke figuur en pose als een eigen stap in de wachtrij.
 */
export function useGroupPhoto(members: Member[], scale: number): GroupPhoto | null {
  const who = whoOf(members);
  const key = `${scale}:${who}`;
  const [, setTick] = useState(0);
  const kept = useMemo(
    () => (members.length > 0 ? (desk?.read(slotOf(members)) ?? null) : null),
    // `who` zegt alles over de leden en hun figuur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [who],
  );
  const sharp = served.get(who) ?? (kept?.who === who ? kept : undefined);
  const ready = members.length > 0 ? ((sharp && sharp.scale >= scale ? sharp.photo : null) ?? photos.get(key) ?? null) : null;
  const hit = ready !== null;
  useEffect(() => {
    if (members.length === 0 || hit) return;
    let alive = true;
    const cancels: (() => void)[] = [];
    const enqueue = (jobKey: string, run: () => void, done: () => void) => {
      if (!alive) return;
      const stop = schedule(jobKey, run, () => {
        if (alive) done();
      });
      cancels.push(stop);
    };
    const compose = () => {
      if (!alive) return;
      enqueue(
        `foto:${key}`,
        () => {
          if (photos.has(key)) return;
          if (photos.size > 20) photos.delete(photos.keys().next().value as string);
          const photo = composeGroupPhoto(members, scale);
          photos.set(key, photo);
          // Ook wat het toestel zelf tekende, staat er de volgende keer meteen.
          desk?.write(slotOf(members), { who, photo, scale });
        },
        () => setTick((n) => n + 1),
      );
    };
    const queueCoupleHoldings = () => {
      if (!alive) return;
      const couples = couplesOf(members);
      if (couples.length === 0) {
        compose();
        return;
      }
      const pictures = members.map((member) => frontOf(member.look));
      const layout = layoutGroup(members, pictures);
      const plans = couplePlan(members, pictures, layout);
      const tasks: { jobKey: string; look: AppStudyLook; pose: Pose }[] = [];
      const seen = new Set<string>();
      for (const { L, R, poseL, poseR } of plans) {
        for (const [look, pose] of [
          [members[L].look, poseL],
          [members[R].look, poseR],
        ] as const) {
          const pk = posedKey(look, pose);
          if (!posed.has(pk) && !seen.has(pk)) {
            seen.add(pk);
            tasks.push({ jobKey: `posed:${pk}`, look, pose });
          }
        }
      }
      if (tasks.length === 0) {
        compose();
        return;
      }
      let left = tasks.length;
      for (const task of tasks) {
        enqueue(
          task.jobKey,
          () => void posedFront(task.look, task.pose),
          () => {
            left -= 1;
            if (left === 0) compose();
          },
        );
      }
    };
    const draw = () => {
      if (!alive) return;
      if (photos.has(key)) {
        setTick((n) => n + 1);
        return;
      }
      const tasks: { jobKey: string; run: () => void }[] = [];
      const seenFront = new Set<string>();
      for (const member of members) {
        const lk = lookKey(member.look);
        if (!fronts.has(lk) && !seenFront.has(lk)) {
          seenFront.add(lk);
          tasks.push({ jobKey: `front:${lk}`, run: () => void frontOf(member.look) });
        }
      }
      const seenPlain = new Set<string>();
      for (const [a, b] of couplesOf(members)) {
        for (const look of [members[a].look, members[b].look]) {
          const pk = posedKey(look, {});
          if (!posed.has(pk) && !seenPlain.has(pk)) {
            seenPlain.add(pk);
            tasks.push({ jobKey: `posed:${pk}`, run: () => void posedFront(look, {}) });
          }
        }
      }
      if (tasks.length === 0) {
        queueCoupleHoldings();
        return;
      }
      let left = tasks.length;
      for (const task of tasks) {
        enqueue(task.jobKey, task.run, () => {
          left -= 1;
          if (left === 0) queueCoupleHoldings();
        });
      }
    };
    let stopDefer = () => {};
    const start = () => {
      stopDefer();
      if (alive) stopDefer = deferStart(draw);
    };
    let late: ReturnType<typeof setTimeout> | undefined;
    if (desk?.ask && Date.now() >= askAfter) {
      late = setTimeout(start, HEAD_START);
      askDesk(desk.ask, who, members).then(
        () => {
          clearTimeout(late);
          if (!alive) return;
          stopDefer();
          for (const stop of cancels) stop();
          setTick((n) => n + 1);
        },
        () => {
          // Was het toestel al begonnen, laat het dan doen.
          clearTimeout(late);
          if (cancels.length === 0) start();
        },
      );
    } else {
      start();
    }
    return () => {
      alive = false;
      clearTimeout(late);
      stopDefer();
      for (const stop of cancels) stop();
    };
    // `key` zegt alles over de leden en hun figuur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, hit]);
  return ready ?? kept?.photo ?? null;
}
