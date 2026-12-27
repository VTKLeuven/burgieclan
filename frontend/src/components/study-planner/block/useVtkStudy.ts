'use client';

import { ApiClient } from '@/actions/api';
import { useUser } from '@/components/UserContext';
import { apiGet, isErrorResponse } from '@/hooks/useApi';
import type { StartedRead } from '@/lib/seedApi.server';
import type { VtkStudy } from '@/types/entities';
import { apiEndpoints } from '@/utils/apiEndpoints';
import { convertToVtkStudy } from '@/utils/convertToEntity';
import { captureException } from '@sentry/nextjs';
import { useCallback, useEffect, useRef, useState } from 'react';

/** As often as the VTK app: vtk.be counts a session up to its last sign of life. */
const HEARTBEAT_MS = 60_000;

export type VtkStudyAction = 'start' | 'pause' | 'resume' | 'stop';

export interface VtkStudyHandle {
    /** null while loading, or when vtk.be could not be reached. */
    study: VtkStudy | null;
    /** Nothing known yet: not even whose timer this is, so it cannot be started either. */
    loading: boolean;
    busy: boolean;
    error: boolean;
    act: (action: VtkStudyAction) => Promise<void>;
}

/** Past this, what came with the page (or was restored with it from the router's cache) is asked again. */
const FRESH_MS = 30_000;

/**
 * The last answer in this tab, so coming back to the planner shows the hours at once while the new
 * ones are on their way. Written in the browser only: on the server it would be shared.
 */
let remembered: { userId: number; study: VtkStudy } | null = null;

const recall = (userId: number | undefined): VtkStudy | null =>
    remembered && remembered.userId === userId && leuvenDate(remembered.study.receivedAt) === leuvenDate(Date.now()) ? remembered.study : null;

const leuvenDate = (at: number) => new Date(at).toLocaleDateString('sv-SE', { timeZone: 'Europe/Brussels' });

/**
 * "Samen blokken" of the VTK app as the study timer (GET/POST /api/vtk_study): the same session,
 * kept on vtk.be. While a session runs and is not paused, a heartbeat goes out every minute, also
 * from a tab in the background (studying from a PDF in another tab is not a break); closing the
 * page stops it, and vtk.be then counts up to the last one, as with the app.
 *
 * vtk.be takes a moment to answer, so the server already asked while it made the page: `started`.
 */
export function useVtkStudy(started?: Promise<StartedRead>): VtkStudyHandle {
    const userId = useUser().user?.id;
    const [study, setStudy] = useState<VtkStudy | null>(() => recall(userId));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(false);
    // Only the last question counts: a slow first answer must not undo a timer started meanwhile.
    const asked = useRef(0);

    const receive = useCallback((result: unknown) => {
        if (result === null || isErrorResponse(result)) {
            setError(true);
            return;
        }
        const next = convertToVtkStudy(result);
        setError(false);
        setStudy(next);
        if (userId !== undefined) remembered = { userId, study: next };
    }, [userId]);

    const send = useCallback(async (method: 'GET' | 'POST', action?: string) => {
        const turn = ++asked.current;
        try {
            const result = method === 'GET'
                ? await apiGet(apiEndpoints.vtkStudy())
                : await ApiClient(method, apiEndpoints.vtkStudy(), { action });
            if (turn === asked.current) receive(result);
        } catch (err) {
            captureException(err);
            if (turn === asked.current) setError(true);
        }
    }, [receive]);

    useEffect(() => {
        let cancelled = false;
        const turn = asked.current;
        void (async () => {
            // Awaited as it is: what React hands over is no full promise, its `catch` gives nothing back.
            const early = await started;
            if (cancelled || turn !== asked.current) return;
            if (early && Date.now() - early.at < FRESH_MS) receive(early.value);
            else await send('GET');
        })();
        return () => { cancelled = true; };
    }, [started, receive, send]);

    const running = Boolean(study?.available && study.session && !study.session.paused);
    useEffect(() => {
        if (!running) return;
        const timer = window.setInterval(() => void send('POST', 'heartbeat'), HEARTBEAT_MS);
        return () => window.clearInterval(timer);
    }, [running, send]);

    const act = useCallback(
        async (action: VtkStudyAction) => {
            setBusy(true);
            await send('POST', action);
            setBusy(false);
        },
        [send],
    );

    return { study, loading: study === null && !error, busy, error, act };
}
