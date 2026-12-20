import { STUDY_BUILDINGS, stopwatchBuilding, type AppStudyActiveBuild, type AppStudySession } from './vtkContract';

/**
 * Waar je nu staat met het gebouw, zonder React.
 *
 * De server zegt hoe het stond op het moment van zijn antwoord; hier tellen we
 * verder. Bij een pomodoro staat de tijd tijdens de pauze stil, en dat volgt enkel
 * uit de klok: er komt geen aanvraag aan te pas, ook niet met de app dicht.
 */

export type LiveBuild = {
  /** Netto seconden aan dit gebouw. */
  seconds: number;
  /** Bij een stopwatch verandert het gebouw met de tijd. */
  building: string;
  /** 0 tot 1; bij een stopwatch hoever je bent naar het volgende gebouw. */
  progress: number;
  finished: boolean;
  pomodoro: {
    resting: boolean;
    secondsLeft: number;
    round: number;
    rounds: number;
    /**
     * Je neemt de pauze zelf (intake #43): `secondsLeft` telt af tot je pauze, en daarna
     * telt `over` op hoelang je al langer doorwerkt. `resting` is dan altijd `false`; je
     * pauze is de gewone pauzeknop.
     */
    manual: boolean;
    over: number;
  } | null;
};

/**
 * De cyclus van een pomodoro die zelf pauzeert, of `null`: bij een timer, een stopwatch en
 * een pomodoro waar je de pauze zelf neemt (`manual`). Die laatste telt zoals een timer.
 */
export function autoCycle(build: AppStudyActiveBuild | null | undefined): AppStudyActiveBuild['pomodoro'] {
  const pomodoro = build?.pomodoro;
  return pomodoro && !pomodoro.manual ? pomodoro : null;
}

type Cycle = { focusSeconds: number; restSeconds: number };

/** Netto seconden in een pomodoro die `position` seconden bezig is. */
function focusIn(position: number, { focusSeconds, restSeconds }: Cycle): number {
  const cycle = focusSeconds + restSeconds;
  return Math.floor(position / cycle) * focusSeconds + Math.min(position % cycle, focusSeconds);
}

/** Hoeveel van de `elapsed` seconden sinds het antwoord van de server meetellen. */
export function countedSince(session: AppStudySession, elapsed: number): number {
  if (session.paused) return 0;
  const pomodoro = autoCycle(session.build);
  if (!pomodoro) return elapsed;
  return focusIn(pomodoro.position + elapsed, pomodoro) - focusIn(pomodoro.position, pomodoro);
}

export function liveBuild(session: AppStudySession, elapsed: number): LiveBuild | null {
  const build = session.build;
  if (!build) return null;
  const seconds = build.seconds + countedSince(session, elapsed);
  const target = build.targetSeconds;
  if (target === null) {
    const next = nextBuilding(seconds);
    return {
      seconds,
      building: stopwatchBuilding(seconds, build.id),
      // Onder het kleinste gebouw is er nog niets af; daarna staat er altijd iets.
      progress: Math.min(1, seconds / (STUDY_BUILDINGS[0].minutes * 60)),
      finished: next !== STUDY_BUILDINGS[0],
      pomodoro: null,
    };
  }
  return {
    seconds,
    building: build.building,
    progress: Math.min(1, seconds / target),
    finished: seconds >= target,
    pomodoro: phaseOf(session, build, seconds, elapsed),
  };
}

function phaseOf(session: AppStudySession, build: AppStudyActiveBuild, seconds: number, elapsed: number) {
  if (!build.pomodoro) return null;
  const { focusSeconds, restSeconds } = build.pomodoro;
  if (build.pomodoro.manual) {
    const position = build.pomodoro.position + (session.paused ? 0 : elapsed);
    return {
      resting: false,
      secondsLeft: Math.max(0, Math.ceil(focusSeconds - position)),
      round: Math.floor(seconds / focusSeconds) + 1,
      rounds: Math.ceil((build.targetSeconds ?? 0) / focusSeconds),
      manual: true,
      over: Math.max(0, Math.floor(position - focusSeconds)),
    };
  }
  const cycle = focusSeconds + restSeconds;
  const position = (build.pomodoro.position + (session.paused ? 0 : elapsed)) % cycle;
  const resting = position >= focusSeconds;
  const rounds = Math.ceil((build.targetSeconds ?? 0) / focusSeconds);
  return {
    resting,
    secondsLeft: Math.ceil((resting ? cycle : focusSeconds) - position),
    // Tijdens een pauze is dit de ronde die je net afwerkte.
    round: Math.max(1, resting ? Math.round(seconds / focusSeconds) : Math.floor(seconds / focusSeconds) + 1),
    rounds,
    manual: false,
    over: 0,
  };
}

/** Het volgende gebouw bij een stopwatch, of `null` wanneer je het grootste hebt. */
export function nextBuilding(seconds: number): (typeof STUDY_BUILDINGS)[number] | null {
  return STUDY_BUILDINGS.find((entry) => entry.minutes * 60 > seconds) ?? null;
}

/**
 * De rondes van een pomodoro als `[begin, einde]` in milliseconden, van nu tot
 * `until`. Buiten die vensters is het pauze: dan zijn de apps open en staat de
 * teller stil. Leeg wanneer er geen pomodoro loopt.
 */
export function focusWindows(session: AppStudySession, at: number, until: number): [number, number][] {
  const pomodoro = autoCycle(session.build);
  if (!pomodoro || session.paused) return [];
  return windowsFrom(at - pomodoro.position * 1000, pomodoro, at, until);
}

export function windowsFrom(start: number, cycle: Cycle, from: number, until: number): [number, number][] {
  const focus = cycle.focusSeconds * 1000;
  const length = focus + cycle.restSeconds * 1000;
  const windows: [number, number][] = [];
  for (let begin = start; begin < until; begin += length) {
    if (begin + focus > from) windows.push([begin, Math.min(begin + focus, until)]);
  }
  return windows;
}
