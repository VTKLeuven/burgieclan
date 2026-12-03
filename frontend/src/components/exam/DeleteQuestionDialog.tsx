'use client'

import { Dialog, DialogActions, DialogBody, DialogTitle } from '@/components/ui/Dialog';
import { useTranslation } from 'react-i18next';

export interface QuestionDeletion {
    /** Permanent id of the question, if already assigned; preferred over `pos` on confirm. */
    uid: string | null;
    /** Document offset when delete was clicked; fallback when `uid` is null. */
    pos: number;
    /** 1-based position among questions when clicked, e.g. 3 for "Vraag 3". */
    number: number;
    /** Optional trimmed question title. */
    title: string;
    comments: number;
    confirmations: number;
}

/**
 * Asks before deleting a question that has content, comments or confirmations. Completely blank
 * questions with no discussion go without asking.
 */
export default function DeleteQuestionDialog({ deletion, open, onCancel, onConfirm }: {
    /** Kept while the dialog fades out, so its text does not vanish mid-animation. */
    deletion: QuestionDeletion | null;
    open: boolean;
    onCancel: () => void;
    onConfirm: (deletion: QuestionDeletion) => void;
}) {
    const { t } = useTranslation();

    const label = deletion
        ? deletion.title !== ''
            ? `${t('exam.question.label')} ${deletion.number} · ${deletion.title}`
            : `${t('exam.question.label')} ${deletion.number}`
        : '';

    const parts: string[] = [];
    if (deletion && deletion.comments > 0) {
        parts.push(t('exam.discussion.comments', { count: deletion.comments }));
    }
    if (deletion && deletion.confirmations > 0) {
        parts.push(t('exam.question.delete-confirm.confirmations', { count: deletion.confirmations }));
    }
    const discussion = parts.join(` ${t('exam.question.delete-confirm.and')} `);

    return (
        <Dialog isOpen={open} onClose={onCancel} size="md">
            <DialogTitle>
                {t('exam.question.delete-confirm.title', { label })}
            </DialogTitle>
            <DialogBody className="grid gap-2 text-body text-fg-secondary">
                <p className="m-0">
                    {discussion !== ''
                        ? t('exam.question.delete-confirm.body-with-discussion', { discussion })
                        : t('exam.question.delete-confirm.body')}
                </p>
                <p className="vtk-help m-0">{t('exam.question.delete-confirm.undo')}</p>
            </DialogBody>
            <DialogActions>
                <button
                    type="button"
                    autoFocus
                    onClick={onCancel}
                    className="vtk-button vtk-button-sm vtk-button-subtle cursor-pointer"
                >
                    {t('exam.cancel')}
                </button>
                <button
                    type="button"
                    onClick={() => deletion && onConfirm(deletion)}
                    className="vtk-button vtk-button-sm vtk-button-danger cursor-pointer"
                >
                    {t('exam.question.delete-confirm.submit')}
                </button>
            </DialogActions>
        </Dialog>
    );
}
