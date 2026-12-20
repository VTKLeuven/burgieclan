'use client'

import { ExamEditorContext } from '@/components/exam/ExamContext';
import type { ExamPdfSource } from '@/components/exam/examPdf';
import { countQuestionsBySitting, setExamQuestionLabel, setExamQuestionSittingFilter } from '@/components/exam/ExamQuestion';
import type { QuestionDiscussion } from '@/components/exam/useQuestionDiscussion';
import { examExtensions } from '@/components/exam/extensions';
import SittingsBar from '@/components/exam/SittingsBar';
import type { Exam } from '@/types/entities';
import { EditorContent, useEditor } from '@tiptap/react';
import clsx from 'clsx';
import 'katex/dist/katex.min.css';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * The last stored copy of a reconstruction, rendered through the same schema as the live editor,
 * so only known nodes and marks ever reach the page. Shown until the live document has loaded,
 * and instead of it when the collab server cannot be reached.
 */
export default function ExamReadOnly({
    exam,
    courseId,
    courseSemesters,
    siblingExams,
    anonymous,
    onToggleAnonymous,
    discussion = null,
    selectedSittingId: controlledSittingId,
    onSelectSitting,
    threadUi,
    onActiveSittingChange,
    onExportSourceChange,
}: {
    exam: Exam;
    courseId?: number;
    courseSemesters?: string[];
    siblingExams?: Exam[];
    anonymous?: boolean;
    onToggleAnonymous?: (next: boolean) => void;
    discussion?: QuestionDiscussion | null;
    selectedSittingId?: string | null;
    onSelectSitting?: (id: string | null) => void;
    threadUi?: {
        isThreadOpen: (uid: string) => boolean;
        toggleThread: (uid: string) => void;
        getCommentDraft: (uid: string) => string;
        setCommentDraft: (uid: string, value: string) => void;
    };
    onActiveSittingChange?: (label: string | null) => void;
    onExportSourceChange?: (getter: (() => ExamPdfSource) | null) => void;
}) {
    const { t } = useTranslation();
    const [uncontrolledSittingId, setUncontrolledSittingId] = useState<string | null>(null);
    const selectedSittingId = controlledSittingId !== undefined ? controlledSittingId : uncontrolledSittingId;
    const setSelectedSittingId = onSelectSitting ?? setUncontrolledSittingId;
    const activeSitting = useMemo(
        () => exam.sittings.find((sitting) => sitting.id === selectedSittingId) ?? null,
        [exam.sittings, selectedSittingId],
    );
    const activeSittingId = activeSitting ? activeSitting.id : null;

    useEffect(() => {
        onActiveSittingChange?.(activeSitting?.label ?? null);
    }, [activeSitting?.label, onActiveSittingChange]);

    useEffect(() => {
        if (!onExportSourceChange) return;
        onExportSourceChange(() => ({
            content: exam.content,
            sittings: exam.sittings,
            activeSitting,
        }));
        return () => onExportSourceChange(null);
    }, [exam.content, exam.sittings, activeSitting, onExportSourceChange]);
    const hasContent = (exam.content?.content?.length ?? 0) > 0;

    const editor = useEditor({
        extensions: examExtensions({ collaborative: false }),
        content: hasContent ? exam.content : undefined,
        editable: false,
        immediatelyRender: false,
        editorProps: {
            attributes: { class: 'tiptap exam-editor mx-auto min-h-32 focus:outline-hidden' },
        },
    }, [exam.content]);

    // Copying questions takes their heading along, numbered as shown (see ExamQuestion).
    useEffect(() => {
        if (!editor) return;
        setExamQuestionLabel(editor, t('exam.question.label'));
        setExamQuestionSittingFilter(editor, activeSittingId);
    }, [editor, t, activeSittingId]);

    const counts = useMemo(
        () => (editor ? countQuestionsBySitting(editor.state.doc) : null),
        [editor],
    );

    const sittingEmpty = Boolean(
        activeSittingId && counts && (counts.bySitting[activeSittingId] ?? 0) === 0,
    );

    const context = useMemo(
        () => ({
            examId: exam.id,
            courseId,
            courseSemesters,
            currentExam: exam,
            siblingExams,
            sittings: exam.sittings,
            activeSittingId,
            editable: false,
            anonymous,
            onToggleAnonymous,
            discussion,
            ...threadUi,
        }),
        [exam, courseId, courseSemesters, siblingExams, activeSittingId, anonymous, onToggleAnonymous, discussion, threadUi],
    );

    return (
        <ExamEditorContext.Provider value={context}>
            <div className="grid gap-4">
                <SittingsBar
                    sittings={exam.sittings}
                    editable={false}
                    activeSittingId={activeSittingId}
                    countsBySitting={counts?.bySitting}
                    totalQuestions={counts?.total}
                    onSelect={setSelectedSittingId}
                />
                <div
                    className={clsx(
                        'editor-container rounded-card border border-border-raised bg-surface-raised',
                        activeSitting && 'exam-editor--filtered',
                    )}
                >
                    {hasContent ? (
                        <>
                            {activeSitting && !sittingEmpty && counts && (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-card border-b border-border bg-surface-muted px-4 py-2 text-small text-fg-secondary print:hidden">
                                    <span>
                                        {t('exam.sittings.filter-banner', {
                                            label: activeSitting.label,
                                            shown: counts.bySitting[activeSitting.id] ?? 0,
                                            total: counts.total,
                                        })}
                                    </span>
                                    <button
                                        type="button"
                                        className="vtk-button vtk-button-sm vtk-button-ghost"
                                        onClick={() => setSelectedSittingId(null)}
                                    >
                                        {t('exam.sittings.show-all')}
                                    </button>
                                </div>
                            )}
                            <EditorContent
                                editor={editor}
                                className={clsx(sittingEmpty && activeSitting && 'hidden')}
                            />
                            {sittingEmpty && activeSitting && (
                                <p className="vtk-empty">{t('exam.sittings.empty', { label: activeSitting.label })}</p>
                            )}
                        </>
                    ) : (
                        <p className="vtk-empty">{t('exam.editor.empty')}</p>
                    )}
                </div>
            </div>
        </ExamEditorContext.Provider>
    );
}
