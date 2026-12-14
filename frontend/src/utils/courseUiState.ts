'use client';

import { useCallback, useSyncExternalStore } from 'react';

export type ExamViewMode = 'grid' | 'list' | 'wiki';
export type ExamSortOrder = 'newest' | 'oldest';

export interface CourseUiState {
    openDocFolders: string[];
    docTabId: number | null;
    showEmptyDocs: boolean;
    openCommentCategories: number[];
    commentTabId: number | null;
    examViewMode: ExamViewMode;
    examSectionOpen: boolean;
    examTabId: number | null;
    examSort: ExamSortOrder;
}

export type CourseUiStatePatch =
    | Partial<CourseUiState>
    | ((previous: CourseUiState) => Partial<CourseUiState>);

export const DEFAULT_COURSE_UI_STATE: CourseUiState = Object.freeze({
    openDocFolders: [],
    docTabId: null,
    showEmptyDocs: false,
    openCommentCategories: [],
    commentTabId: null,
    examViewMode: 'grid',
    examSectionOpen: true,
    examTabId: null,
    examSort: 'newest',
});

const STORAGE_PREFIX = 'burgieclan:course-ui:';

/** In-memory fallback when sessionStorage is unavailable or blocked. */
const memoryStorage = new Map<string, string>();
/** Referentially stable parsed snapshots keyed by storage key (required by useSyncExternalStore). */
const snapshotCache = new Map<string, { raw: string | null; value: CourseUiState }>();
/** Subscribers per course storage key so sibling components stay in sync on the same page. */
const listenersByKey = new Map<string, Set<() => void>>();

function storageKey(courseId: number | string): string {
    return `${STORAGE_PREFIX}${courseId}`;
}

function readRaw(key: string): string | null {
    if (typeof window === 'undefined') {
        return null;
    }
    try {
        return window.sessionStorage.getItem(key);
    } catch {
        return memoryStorage.get(key) ?? null;
    }
}

function writeRaw(key: string, raw: string): void {
    if (typeof window === 'undefined') {
        memoryStorage.set(key, raw);
        return;
    }
    try {
        window.sessionStorage.setItem(key, raw);
    } catch {
        memoryStorage.set(key, raw);
    }
}

function sanitizeStringArray(value: unknown): string[] {
    if (!Array.isArray(value)) {
        return [];
    }
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const item of value) {
        if (typeof item === 'string' && !seen.has(item)) {
            seen.add(item);
            unique.push(item);
        }
    }
    return unique;
}

function sanitizeNumberArray(value: unknown): number[] {
    if (!Array.isArray(value)) {
        return [];
    }
    const unique: number[] = [];
    const seen = new Set<number>();
    for (const item of value) {
        if (typeof item === 'number' && Number.isFinite(item) && !seen.has(item)) {
            seen.add(item);
            unique.push(item);
        }
    }
    return unique;
}

function sanitizeNullableNumber(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function sanitizeExamViewMode(value: unknown): ExamViewMode {
    return value === 'grid' || value === 'list' || value === 'wiki' ? value : DEFAULT_COURSE_UI_STATE.examViewMode;
}

function sanitizeExamSort(value: unknown): ExamSortOrder {
    return value === 'newest' || value === 'oldest' ? value : DEFAULT_COURSE_UI_STATE.examSort;
}

function sanitizeState(value: unknown): CourseUiState {
    if (!value || typeof value !== 'object') {
        return DEFAULT_COURSE_UI_STATE;
    }
    const raw = value as Record<string, unknown>;
    return Object.freeze({
        openDocFolders: sanitizeStringArray(raw.openDocFolders),
        docTabId: sanitizeNullableNumber(raw.docTabId),
        showEmptyDocs: typeof raw.showEmptyDocs === 'boolean' ? raw.showEmptyDocs : DEFAULT_COURSE_UI_STATE.showEmptyDocs,
        openCommentCategories: sanitizeNumberArray(raw.openCommentCategories),
        commentTabId: sanitizeNullableNumber(raw.commentTabId),
        examViewMode: sanitizeExamViewMode(raw.examViewMode),
        examSectionOpen: typeof raw.examSectionOpen === 'boolean' ? raw.examSectionOpen : DEFAULT_COURSE_UI_STATE.examSectionOpen,
        examTabId: sanitizeNullableNumber(raw.examTabId),
        examSort: sanitizeExamSort(raw.examSort),
    });
}

function parseRaw(raw: string | null): CourseUiState {
    if (!raw) {
        return DEFAULT_COURSE_UI_STATE;
    }
    try {
        return sanitizeState(JSON.parse(raw));
    } catch {
        return DEFAULT_COURSE_UI_STATE;
    }
}

function getCachedSnapshot(key: string): CourseUiState {
    const raw = readRaw(key);
    const cached = snapshotCache.get(key);
    if (cached && cached.raw === raw) {
        return cached.value;
    }
    const value = parseRaw(raw);
    snapshotCache.set(key, { raw, value });
    return value;
}

function notifyKey(key: string): void {
    const listeners = listenersByKey.get(key);
    if (!listeners) {
        return;
    }
    listeners.forEach((listener) => listener());
}

function subscribeKey(key: string, listener: () => void): () => void {
    let listeners = listenersByKey.get(key);
    if (!listeners) {
        listeners = new Set();
        listenersByKey.set(key, listeners);
    }
    listeners.add(listener);
    return () => {
        const current = listenersByKey.get(key);
        if (!current) {
            return;
        }
        current.delete(listener);
        if (current.size === 0) {
            listenersByKey.delete(key);
        }
    };
}

/** Reads the persisted UI state for one course, falling back cleanly to defaults. */
export function readCourseUiState(courseId: number | string): CourseUiState {
    if (typeof window === 'undefined') {
        return DEFAULT_COURSE_UI_STATE;
    }
    return getCachedSnapshot(storageKey(courseId));
}

/** Merges a partial update into a course's persisted UI state and notifies live listeners. */
export function patchCourseUiState(courseId: number | string, partial: CourseUiStatePatch): CourseUiState {
    const key = storageKey(courseId);
    const previous = getCachedSnapshot(key);
    const delta = typeof partial === 'function' ? partial(previous) : partial;
    const next = sanitizeState({ ...previous, ...delta });
    const raw = JSON.stringify(next);
    const existingRaw = readRaw(key);
    if (existingRaw === raw) {
        return previous;
    }
    writeRaw(key, raw);
    snapshotCache.set(key, { raw, value: next });
    notifyKey(key);
    return next;
}

function getServerSnapshot(): CourseUiState {
    return DEFAULT_COURSE_UI_STATE;
}

/**
 * Hydration-safe per-course UI state backed by sessionStorage (with in-memory fallback).
 * SSR renders defaults so markup matches on hydration; client switches to persisted state and
 * keeps all components on the course page synchronized via useSyncExternalStore.
 */
export function useCourseUiState(courseId: number | string): {
    state: CourseUiState;
    patch: (partial: CourseUiStatePatch) => CourseUiState;
} {
    const key = storageKey(courseId);

    const subscribe = useCallback(
        (listener: () => void) => subscribeKey(key, listener),
        [key],
    );

    const getSnapshot = useCallback(
        () => getCachedSnapshot(key),
        [key],
    );

    const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

    const patch = useCallback(
        (partial: CourseUiStatePatch) => patchCourseUiState(courseId, partial),
        [courseId],
    );

    return { state, patch };
}
