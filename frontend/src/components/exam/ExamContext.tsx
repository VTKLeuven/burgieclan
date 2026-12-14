'use client'

import type { QuestionDeletion } from '@/components/exam/DeleteQuestionDialog';
import type { QuestionDiscussion } from '@/components/exam/useQuestionDiscussion';
import type { Exam, ExamSitting } from '@/types/entities';
import { createContext, useContext } from 'react';

export interface ExamEditorContextValue {
    /** The exam shown; images fetch their links through it (examImageLinks). */
    examId: number | null;
    /** Course owning this exam, for cross-exam reference links and wiki jumps. */
    courseId?: number;
    /** Course semesters (e.g. ["Semester 1", "Semester 2"]), for exam title disambiguation. */
    courseSemesters?: string[];
    /** The exam currently displayed (used to exclude self-references and resolve relative years). */
    currentExam?: Exam | null;
    /** Sibling exams of the same course (newest first), for cross-exam reference resolution. */
    siblingExams?: Exam[];
    /** The days the exam was given on; each question marks which of them it came up on. */
    sittings: ExamSitting[];
    /** The day currently filtered to, or null when viewing all questions. */
    activeSittingId: string | null;
    /** False for a locked exam, a read-only connection, or the static copy shown while loading. */
    editable: boolean;
    /** Whether the current user posts new comments (and shows their cursor) anonymously on this exam. */
    anonymous?: boolean;
    /** Updates whether the current user posts comments anonymously on this exam. */
    onToggleAnonymous?: (next: boolean) => void;
    /** Omit `id="q-{uid}"` anchors while a hidden editor is mounting before sync. */
    suppressAnchors?: boolean;
    /**
     * Comments and "Ik had deze ook" per question. Open even when `editable` is false: they stay
     * available after a lock.
     */
    discussion: QuestionDiscussion | null;
    /** Opens the confirmation dialog before deleting a non-empty or discussed question. */
    requestQuestionDelete?: (deletion: QuestionDeletion) => void;
    /** Lifted open-thread state so collaborator reorders and read-only→live swaps keep threads open. */
    isThreadOpen?: (uid: string) => boolean;
    toggleThread?: (uid: string) => void;
    /** Lifted unsent comment draft per question uid so drafts survive remounts/reorders. */
    getCommentDraft?: (uid: string) => string;
    setCommentDraft?: (uid: string, value: string) => void;
}

/**
 * What the question node views need beyond their own node. They render inside EditorContent,
 * so a context above it reaches them.
 */
export const ExamEditorContext = createContext<ExamEditorContextValue>({
    examId: null,
    sittings: [],
    activeSittingId: null,
    editable: false,
    discussion: null,
});

export const useExamEditor = () => useContext(ExamEditorContext);
