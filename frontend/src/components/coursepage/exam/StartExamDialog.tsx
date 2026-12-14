'use client'

import { useUser } from '@/components/UserContext';
import { Dialog, DialogActions, DialogBody, DialogTitle } from '@/components/ui/Dialog';
import Select from '@/components/ui/Select';
import { useApi } from '@/hooks/useApi';
import type { Exam, ExamPeriod } from '@/types/entities';
import { convertToExam } from '@/utils/convertToEntity';
import type { ApiError } from '@/utils/error/apiError';
import {
    academicYearsWithExams,
    currentExamAcademicYear,
    currentExamPeriod,
    EXAM_PERIODS,
    formatExamTitle,
    periodHasStarted,
} from '@/utils/examPeriods';
import Link, { localizedHref } from '@/components/ui/Link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';

const YEARS_OFFERED = 8;

type SubmitErrorKey = 'rate-limited' | 'already-exists-race' | 'error';

/**
 * Picks the period most likely to be started for `year`:
 * 1. The currently running exam period, if it belongs to `year`, has started, and is not taken.
 * 2. Otherwise, the single started-and-available period in `year`, if there is exactly one.
 */
function defaultPeriodFor(year: string, exams: Exam[]): ExamPeriod | null {
    const taken = (candidate: ExamPeriod) =>
        exams.some((exam) => exam.academicYear === year && exam.period === candidate);

    const current = currentExamPeriod();
    if (current && current.academicYear === year && periodHasStarted(current.period, year) && !taken(current.period)) {
        return current.period;
    }

    const available = EXAM_PERIODS.filter(
        (candidate) => periodHasStarted(candidate, year) && !taken(candidate)
    );
    return available.length === 1 ? available[0] : null;
}

function isAlreadyExistsError(error: ApiError): boolean {
    if (error.status === 409) {
        return true;
    }
    if (error.status !== 422) {
        return false;
    }
    const message = error.message.toLowerCase();
    if (message.includes('already') || message.includes('exists') || error.message.includes('ALREADY_EXISTS')) {
        return true;
    }
    if ('violations' in error && Array.isArray(error.violations)) {
        return error.violations.some((violation: unknown) => {
            if (violation === null || typeof violation !== 'object') {
                return false;
            }
            const record = violation as { code?: unknown; message?: unknown };
            return record.code === 'ALREADY_EXISTS'
                || (typeof record.message === 'string' && /already|exists/i.test(record.message));
        });
    }
    return false;
}

interface StartExamDialogProps {
    isOpen: boolean;
    onClose: () => void;
    courseId: number;
    /** Course semesters (used for context-aware exam titles in the copy-from selector). */
    courseSemesters?: string[];
    /** The reconstructions this course already has. */
    exams: Exam[];
    /** Refreshes the course's reconstructions, e.g. after a race condition reveals a new one. */
    onReload?: () => void;
}

/**
 * Starts a reconstruction for the current academic year (or any past year for moderators),
 * optionally starting from a copy of another reconstruction of this course (for when June reused
 * January's exam). A period that has not started yet cannot be picked, and one that already has a
 * reconstruction opens it directly.
 */
export default function StartExamDialog({ isOpen, onClose, courseId, courseSemesters, exams, onReload }: StartExamDialogProps) {
    const { t, i18n } = useTranslation();
    const { isAdmin } = useUser();
    const router = useRouter();
    const currentYear = currentExamAcademicYear();
    const years = useMemo(() => (isAdmin ? academicYearsWithExams(YEARS_OFFERED) : [currentYear]), [isAdmin, currentYear]);
    const copyableExams = useMemo(() => exams.filter((exam) => exam.questionCount > 0), [exams]);
    const [selectedYear, setSelectedYear] = useState(currentYear);
    const academicYear = isAdmin ? selectedYear : currentYear;
    const [period, setPeriod] = useState<ExamPeriod | null>(() => defaultPeriodFor(currentYear, exams));
    const [copyExisting, setCopyExisting] = useState(false);
    const [copyFrom, setCopyFrom] = useState(() => (copyableExams[0] ? String(copyableExams[0].id) : ''));
    const [submitErrorKey, setSubmitErrorKey] = useState<SubmitErrorKey | null>(null);
    const { request, loading, error } = useApi();
    const handledError = useRef<ApiError | null>(null);

    useEffect(() => {
        if (!isOpen) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setSelectedYear(currentYear);
            setPeriod(defaultPeriodFor(currentYear, exams));
            setCopyExisting(false);
            setCopyFrom(copyableExams[0] ? String(copyableExams[0].id) : '');
            setSubmitErrorKey(null);
        }
    }, [isOpen, currentYear, exams, copyableExams]);

    useEffect(() => {
        if (!error || error === handledError.current) {
            return;
        }
        handledError.current = error;

        const alreadyExists = isAlreadyExistsError(error);
        if (alreadyExists) {
            onReload?.();
        }
        if (!isOpen) {
            return;
        }

        let nextError: SubmitErrorKey = 'error';
        if (error.status === 429) {
            nextError = 'rate-limited';
        } else if (alreadyExists) {
            nextError = 'already-exists-race';
        }
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSubmitErrorKey(nextError);
    }, [isOpen, error, onReload]);

    const existing = (candidate: ExamPeriod) =>
        exams.find((exam) => exam.academicYear === academicYear && exam.period === candidate);

    const existingExam = period !== null ? existing(period) : undefined;
    const chosenExists = existingExam !== undefined;
    const chosenStarted = period !== null && periodHasStarted(period, academicYear);
    const fallbackCopyId = copyableExams[0] ? String(copyableExams[0].id) : '';
    const validCopyFrom = copyableExams.some((exam) => String(exam.id) === copyFrom) ? copyFrom : fallbackCopyId;
    const selectedCopyId = copyExisting && !chosenExists ? validCopyFrom : '';

    const submitError = submitErrorKey === 'rate-limited'
        ? t('exam.start.rate-limited')
        : submitErrorKey === 'already-exists-race'
            ? t('exam.start.already-exists-race')
            : submitErrorKey === 'error'
                ? t('exam.start.error')
                : null;

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (period === null) {
            return;
        }
        if (existingExam) {
            onClose();
            router.push(localizedHref(`/course/${courseId}/exams/${existingExam.id}`, i18n.language));
            return;
        }
        if (!chosenStarted) {
            return;
        }
        setSubmitErrorKey(null);

        const created = await request('POST', '/api/exams', {
            course: `/api/courses/${courseId}`,
            academicYear,
            period,
            ...(selectedCopyId !== '' ? { copiedFrom: `/api/exams/${selectedCopyId}` } : {}),
        });
        if (created) {
            onClose();
            router.push(localizedHref(`/course/${courseId}/exams/${convertToExam(created).id}`, i18n.language));
        }
    };

    return (
        <Dialog isOpen={isOpen} onClose={onClose} size="xl">
            <form onSubmit={submit}>
                <DialogTitle className="flex flex-wrap items-center gap-2.5">
                    <span>{t('exam.start.title')}</span>
                    {!isAdmin && (
                        <span className="vtk-badge vtk-badge-muted font-normal tabular">
                            {academicYear}
                        </span>
                    )}
                </DialogTitle>
                <DialogBody className="grid gap-5">
                    <p className="m-0 text-body leading-relaxed text-fg-muted">{t('exam.start.description')}</p>

                    {isAdmin && (
                        <label className="vtk-field">
                            <span className="vtk-field-label">{t('exam.start.year')}</span>
                            <Select
                                value={academicYear}
                                onChange={(year) => {
                                    setSelectedYear(year);
                                    setPeriod(defaultPeriodFor(year, exams));
                                    setSubmitErrorKey(null);
                                }}
                                options={years.map((year) => ({ value: year, label: year }))}
                            />
                        </label>
                    )}

                    <fieldset className="vtk-field m-0 border-0 p-0">
                        <legend className="vtk-field-label mb-2">{t('exam.start.period')}</legend>
                        <div className="grid gap-2 sm:grid-cols-3">
                            {EXAM_PERIODS.map((candidate) => {
                                const started = periodHasStarted(candidate, academicYear);
                                const taken = existing(candidate);
                                return (
                                    <label
                                        key={candidate}
                                        className={`flex flex-col gap-1 rounded-card border p-3 text-body transition-colors ${
                                            period === candidate
                                                ? 'border-focus bg-surface-selected'
                                                : `border-border-raised bg-surface-raised ${started ? 'hover:border-border-strong' : ''}`
                                        } ${
                                            started ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'
                                        }`}
                                    >
                                        <span className="flex items-center gap-2 font-semibold text-fg">
                                            <input
                                                type="radio"
                                                name="period"
                                                value={candidate}
                                                checked={period === candidate}
                                                disabled={!started}
                                                onChange={() => {
                                                    setPeriod(candidate);
                                                    setSubmitErrorKey(null);
                                                }}
                                            />
                                            {t(`exam.period.${candidate}`)}
                                        </span>
                                        <span className="text-caption text-fg-muted">
                                            {!started ? t('exam.start.not-started') : taken ? t('exam.start.exists') : t(`exam.start.hint.${candidate}`)}
                                        </span>
                                    </label>
                                );
                            })}
                        </div>
                    </fieldset>

                    {existingExam && (
                        <p className="m-0 text-body text-fg-secondary">
                            {t('exam.start.exists-long')}{' '}
                            <Link href={`/course/${courseId}/exams/${existingExam.id}`} className="vtk-link" onClick={onClose}>
                                {t('exam.start.open-existing')}
                            </Link>
                        </p>
                    )}

                    {copyableExams.length > 0 && !chosenExists && (
                        <div className="grid gap-3">
                            <label className="flex cursor-pointer items-center gap-2 text-small text-fg-secondary">
                                <input
                                    type="checkbox"
                                    className="size-4 accent-[var(--color-primary)]"
                                    checked={copyExisting}
                                    onChange={(event) => {
                                        const checked = event.target.checked;
                                        setCopyExisting(checked);
                                        if (checked && copyFrom === '' && copyableExams[0]) {
                                            setCopyFrom(String(copyableExams[0].id));
                                        }
                                    }}
                                />
                                {t('exam.start.copy-toggle')}
                            </label>
                            {copyExisting && (
                                <label className="vtk-field">
                                    <span className="vtk-field-label">{t('exam.start.copy')}</span>
                                    <Select
                                        value={selectedCopyId}
                                        onChange={setCopyFrom}
                                        options={copyableExams.map((exam) => ({
                                            value: String(exam.id),
                                            label: `${formatExamTitle(exam, t, {
                                                courseSemesters,
                                                siblingExams: exams,
                                                variant: 'compact',
                                            })} (${t('exam.section.questions', { count: exam.questionCount })})`,
                                        }))}
                                    />
                                    <span className="vtk-help">{t('exam.start.copy-help')}</span>
                                </label>
                            )}
                        </div>
                    )}

                    {submitError && (
                        <p className="vtk-error-text m-0" role="alert">
                            {submitError}
                        </p>
                    )}
                </DialogBody>
                <DialogActions className="mt-6">
                    <button type="button" className="vtk-button vtk-button-ghost" onClick={onClose}>
                        {t('exam.cancel')}
                    </button>
                    <button
                        type="submit"
                        className="vtk-button vtk-button-primary"
                        disabled={loading || period === null || (!chosenExists && !chosenStarted)}
                    >
                        {chosenExists
                            ? t('exam.start.open-existing')
                            : loading
                                ? t('exam.start.submitting')
                                : t('exam.start.submit')}
                    </button>
                </DialogActions>
            </form>
        </Dialog>
    );
}
