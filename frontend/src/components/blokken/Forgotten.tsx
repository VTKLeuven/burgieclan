'use client';

import { useState } from 'react';
import { countedSince } from './lib/clock';
import { brussels, brusselsInstant, formatSpan, formatTime, t } from './lib/lang';
import type { AppStudySession } from './lib/vtkContract';

/**
 * "Vergeten je timer af te zetten?" (20 December 2026, intake #44 of vtk-app; `BlokVergeten` there).
 *
 * A member studied four hours on end every morning with his phone away, and his stopwatch stopped at
 * three hours each time: after three hours without a heartbeat vtk.be closed the session. Now a running
 * session waits for an answer instead (`awaySince`). "No" counts everything and the timer keeps running;
 * "Yes" stops at the moment you choose, between the last heartbeat and now. A break of three hours still
 * collapses the site at once; nobody is asked anything there.
 */

const MINUTE = 60_000;
const two = (value: number) => String(value).padStart(2, '0');
/** `HH:MM` in Brussels, as an `<input type="time">` takes it. */
const hhmm = (at: number) => {
    const { minutes } = brussels(new Date(at));
    return `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
};
const time = (at: number) => formatTime(new Date(at).toISOString());

/** About how much counts when you stop at `at`. vtk.be counts it exactly. */
function estimate(session: AppStudySession, counted: number, at: number): number {
    const base = session.build?.seconds ?? session.seconds;
    const seconds = at >= counted ? base + countedSince(session, (at - counted) / 1000) : base - (counted - at) / 1000;
    return Math.max(0, Math.min(session.maxSeconds, seconds));
}

/** The moment with this Brussels time between `since` and `now`, the latest if it falls in twice; `null` if never. */
function momentOf(value: string, since: number, now: number): number | null {
    const match = /^(\d{1,2}):(\d{2})$/.exec(value);
    if (!match) return null;
    const minutes = Number(match[1]) * 60 + Number(match[2]);
    const days = [...new Set([brussels(new Date(now)).date, brussels(new Date(since)).date])];
    for (const day of days) {
        const at = brusselsInstant(day, minutes).getTime();
        if (at >= since - MINUTE && at <= now) return Math.max(since, at);
    }
    return null;
}

export function Forgotten({
    session,
    busy,
    onKeep,
    onStopAt,
}: {
    session: AppStudySession;
    busy: boolean;
    /** "No": everything counts, the timer keeps running. */
    onKeep: () => void;
    /** "Yes": stop at this moment, in milliseconds. */
    onStopAt: (at: number) => void;
}) {
    const since = Date.parse(session.awaySince as string);
    // This is where it counts until now; without an answer it stays so.
    const counted = session.closesAt ? Date.parse(session.closesAt) : since;
    const [now] = useState(() => Date.now());
    const [picking, setPicking] = useState(false);
    const [at, setAt] = useState(() => Math.min(now, Math.max(since, Math.floor(counted / MINUTE) * MINUTE)));
    const [value, setValue] = useState(() => hhmm(at));
    const valid = momentOf(value, since, now) !== null;

    if (!picking) {
        return (
            <div className="grid gap-3 text-center">
                <h3 className="m-0 text-lg font-semibold text-fg">{t('Vergeten je timer af te zetten?', 'Forgot to stop your timer?')}</h3>
                <p className="m-0 text-body text-fg-secondary">
                    {t(
                        `Je teller liep nog, maar je opende de app niet meer sinds ${time(since)}. Zonder antwoord telt hij tot ${time(counted)}.`,
                        `Your timer was still running, but you have not opened the app since ${time(since)}. Without an answer it counts until ${time(counted)}.`,
                    )}
                </p>
                <div className="mx-auto grid w-full max-w-md gap-2">
                    <button type="button" className="vtk-button vtk-button-primary h-11! rounded-full!" disabled={busy} onClick={onKeep}>
                        {t('Nee, laat alles meetellen', 'No, count all of it')}
                    </button>
                    <p className="m-0 text-small text-fg-muted">
                        {t(
                            `Dan telt ${formatSpan(estimate(session, counted, now))}, en je teller loopt verder tot je stopt.`,
                            `Then ${formatSpan(estimate(session, counted, now))} counts, and your timer keeps running until you stop.`,
                        )}
                    </p>
                    <button type="button" className="vtk-button h-11! rounded-full!" disabled={busy} onClick={() => setPicking(true)}>
                        {t('Ja, pas aan', 'Yes, adjust it')}
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="grid gap-3 text-center">
            <h3 className="m-0 text-lg font-semibold text-fg">{t('Tot wanneer studeerde je?', 'Until when did you study?')}</h3>
            <label className="mx-auto flex items-center gap-2">
                <span className="sr-only">{t('Gestopt om', 'Stopped at')}</span>
                <input
                    type="time"
                    step={60}
                    required
                    value={value}
                    onChange={(event) => {
                        setValue(event.target.value);
                        const next = momentOf(event.target.value, since, now);
                        if (next !== null) setAt(next);
                    }}
                    className="vtk-input w-auto! tabular-nums"
                />
            </label>
            {valid ? (
                <p className="m-0 text-body text-fg-secondary">
                    {t(`Telt ongeveer ${formatSpan(estimate(session, counted, at))}`, `Counts about ${formatSpan(estimate(session, counted, at))}`)}
                </p>
            ) : (
                <p className="m-0 text-small text-fg-secondary">
                    {t(`Kies een moment tussen ${time(since)} en ${time(now)}.`, `Choose a moment between ${time(since)} and ${time(now)}.`)}
                </p>
            )}
            <div className="mx-auto flex w-full max-w-md gap-3">
                <button type="button" className="vtk-button h-11! flex-1 rounded-full!" disabled={busy} onClick={() => setPicking(false)}>
                    {t('Terug', 'Back')}
                </button>
                <button type="button" className="vtk-button vtk-button-primary h-11! flex-1 rounded-full!" disabled={busy || !valid} onClick={() => onStopAt(at)}>
                    {t(`Stoppen om ${time(at)}`, `Stop at ${time(at)}`)}
                </button>
            </div>
        </div>
    );
}
