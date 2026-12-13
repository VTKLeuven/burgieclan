'use client'

import { ApiClient } from '@/actions/api';
import type { QuestionActivity } from '@/components/collab/useCollabSession';
import { useToast } from '@/components/ui/Toast';
import { isErrorResponse, useApi } from '@/hooks/useApi';
import type { ExamQuestionStats } from '@/types/entities';
import { convertToExamQuestionStats } from '@/utils/convertToEntity';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

/** Debounce + small jitter on collab activity broadcasts to avoid thundering-herd refetches. */
const ACTIVITY_DEBOUNCE_MIN_MS = 250;
const ACTIVITY_DEBOUNCE_JITTER_MS = 350;
/** Own mutations already return fresh stats; skip the echo broadcast that arrives right after. */
const SELF_MUTATION_SUPPRESS_MS = 1200;

/**
 * Comments and "Ik had deze ook" around the questions of one exam, for the question views.
 */
export interface QuestionDiscussion {
    examId: number;
    /** By question uid. Questions without comments or confirmations are missing. */
    stats: Record<string, ExamQuestionStats>;
    setConfirmed: (uid: string, confirmed: boolean) => Promise<void>;
    /** Reload the counts, e.g. after your own comment. */
    refresh: () => void;
    /** Announced changes per question, so an open thread reloads when its question had one. */
    activity: QuestionActivity | null;
}

/**
 * Loads the counts with the page and again whenever the collab server says someone changed
 * something around a question (`activity`), so nobody polls. Without a live connection, as on
 * the stored copy, the counts still follow your own actions.
 */
export function useQuestionDiscussion(examId: number, activity: QuestionActivity | null): QuestionDiscussion {
    const { t } = useTranslation();
    const { showToast } = useToast();
    const { request } = useApi();
    const [stats, setStats] = useState<Record<string, ExamQuestionStats>>({});
    const [version, setVersion] = useState(0);
    const activitySeq = activity?.seq ?? 0;
    const lastSelfMutationRef = useRef(0);
    const inFlightUidsRef = useRef<Map<string, boolean>>(new Map());

    const fetchStats = useCallback(async (signal: { cancelled: boolean }) => {
        const data = await request('GET', `/api/exams/${examId}/question_stats`);
        if (!signal.cancelled && data && !isErrorResponse(data)) {
            const incoming = convertToExamQuestionStats(data);
            setStats((current) => {
                if (inFlightUidsRef.current.size === 0) {
                    return incoming;
                }
                const merged = { ...incoming };
                for (const uid of inFlightUidsRef.current.keys()) {
                    if (current[uid]) {
                        merged[uid] = current[uid];
                    }
                }
                return merged;
            });
        }
    }, [examId, request]);

    useEffect(() => {
        const signal = { cancelled: false };
        void fetchStats(signal);
        return () => { signal.cancelled = true; };
    }, [fetchStats, version]);

    useEffect(() => {
        if (activitySeq === 0) {
            return;
        }
        if (Date.now() - lastSelfMutationRef.current < SELF_MUTATION_SUPPRESS_MS) {
            return;
        }
        const signal = { cancelled: false };
        const delay = ACTIVITY_DEBOUNCE_MIN_MS + Math.floor(Math.random() * ACTIVITY_DEBOUNCE_JITTER_MS);
        const timer = window.setTimeout(() => void fetchStats(signal), delay);
        return () => {
            signal.cancelled = true;
            window.clearTimeout(timer);
        };
    }, [activitySeq, fetchStats]);

    const refresh = useCallback(() => {
        lastSelfMutationRef.current = Date.now();
        setVersion((current) => current + 1);
    }, []);

    const setConfirmed = useCallback(async (uid: string, confirmed: boolean) => {
        inFlightUidsRef.current.set(uid, confirmed);
        lastSelfMutationRef.current = Date.now();

        // Show it at once; the answer brings the real counts, including other people's.
        setStats((current) => {
            const previous = current[uid] ?? { uid, comments: 0, confirmations: 0, confirmed: false };
            if (previous.confirmed === confirmed) {
                return current;
            }
            const confirmations = Math.max(0, previous.confirmations + (confirmed ? 1 : -1));
            return { ...current, [uid]: { ...previous, confirmed, confirmations } };
        });

        const result = await ApiClient('POST', `/api/exams/${examId}/confirmations`, { questionUid: uid, confirmed });
        if (inFlightUidsRef.current.get(uid) === confirmed) {
            inFlightUidsRef.current.delete(uid);
        }

        if (isErrorResponse(result) || !result) {
            const limited = isErrorResponse(result) && result.error.status === 429;
            showToast(t(limited ? 'exam.discussion.rate-limited' : 'exam.discussion.error'), 'error');
            refresh();
            return;
        }

        const serverStats = convertToExamQuestionStats(result);
        setStats((current) => {
            if (inFlightUidsRef.current.size === 0) {
                return serverStats;
            }
            const merged = { ...serverStats };
            for (const pendingUid of inFlightUidsRef.current.keys()) {
                if (current[pendingUid]) {
                    merged[pendingUid] = current[pendingUid];
                }
            }
            return merged;
        });
    }, [examId, refresh, showToast, t]);

    return useMemo(
        () => ({ examId, stats, setConfirmed, refresh, activity }),
        [examId, stats, setConfirmed, refresh, activity],
    );
}
