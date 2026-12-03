'use client'

import { ExamEditorContext } from '@/components/exam/ExamContext';
import { countQuestionsWithSitting } from '@/components/exam/ExamQuestion';
import type { QuestionDiscussion } from '@/components/exam/useQuestionDiscussion';
import { examExtensions } from '@/components/exam/extensions';
import SittingsBar from '@/components/exam/SittingsBar';
import type { Exam } from '@/types/entities';
import { EditorContent, useEditor } from '@tiptap/react';
import clsx from 'clsx';
import 'katex/dist/katex.min.css';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * The last stored copy of a reconstruction, rendered through the same schema as the live editor,
 * so only known nodes and marks ever reach the page. Shown until the live document has loaded,
 * and instead of it when the collab server cannot be reached.
 */
export default function ExamReadOnly({ exam, discussion = null }: { exam: Exam; discussion?: QuestionDiscussion | null }) {
    const { t } = useTranslation();
    const [selectedSittingId, setSelectedSittingId] = useState<string | null>(null);
    const activeSitting = useMemo(
        () => exam.sittings.find((sitting) => sitting.id === selectedSittingId) ?? null,
        [exam.sittings, selectedSittingId],
    );
    const activeSittingId = activeSitting ? activeSitting.id : null;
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

    const sittingEmpty = Boolean(
        activeSittingId && editor && countQuestionsWithSitting(editor.state.doc, activeSittingId) === 0,
    );

    const context = useMemo(
        () => ({ examId: exam.id, sittings: exam.sittings, activeSittingId, editable: false, discussion }),
        [exam.id, exam.sittings, activeSittingId, discussion],
    );

    return (
        <ExamEditorContext.Provider value={context}>
            <div className="grid gap-4">
                <SittingsBar
                    sittings={exam.sittings}
                    editable={false}
                    activeSittingId={activeSittingId}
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
