'use client'

import { Dialog, DialogActions, DialogBody, DialogTitle } from '@/components/ui/Dialog';
import Select from '@/components/ui/Select';
import { useApi } from '@/hooks/useApi';
import type { Exam, ExamPeriod } from '@/types/entities';
import { convertToExam } from '@/utils/convertToEntity';
import { academicYearsWithExams, EXAM_PERIODS, examCalendarYear, periodHasStarted } from '@/utils/examPeriods';
import Link, { localizedHref } from '@/components/ui/Link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';

const YEARS_OFFERED = 8;

interface StartExamDialogProps {
    isOpen: boolean;
    onClose: () => void;
    courseId: number;
    /** The reconstructions this course already has. */
    exams: Exam[];
}

/**
 * Starts a reconstruction: pick the academic year and exam period, optionally start from a copy
 * of another reconstruction of this course (for when June reused January's exam). A period that
 * has not started yet cannot be picked, and one that already has a reconstruction links to it.
 */
export default function StartExamDialog({ isOpen, onClose, courseId, exams }: StartExamDialogProps) {
    const { t, i18n } = useTranslation();
    const router = useRouter();
    const years = useMemo(() => academicYearsWithExams(YEARS_OFFERED), []);
    const [academicYear, setAcademicYear] = useState(years[0]);
    const [period, setPeriod] = useState<ExamPeriod | null>(null);
    const [copyExisting, setCopyExisting] = useState(false);
    const [copyFrom, setCopyFrom] = useState(() => (exams[0] ? String(exams[0].id) : ''));
    const [submitError, setSubmitError] = useState<string | null>(null);
    const { request, loading, error } = useApi();

    useEffect(() => {
        if (!isOpen) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setAcademicYear(years[0]);
            setPeriod(null);
            setCopyExisting(false);
            setCopyFrom(exams[0] ? String(exams[0].id) : '');
            setSubmitError(null);
        }
    }, [isOpen, years, exams]);

    useEffect(() => {
        if (!isOpen || !error) {
            return;
        }
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSubmitError(error.status === 429 ? t('exam.start.rate-limited') : t('exam.start.error'));
    }, [isOpen, error, t]);

    const existing = (candidate: ExamPeriod) =>
        exams.find((exam) => exam.academicYear === academicYear && exam.period === candidate);

    const chosenExists = period !== null && existing(period) !== undefined;
    const chosenStarted = period !== null && periodHasStarted(period, academicYear);
    const selectedCopyId = copyExisting ? (copyFrom || (exams[0] ? String(exams[0].id) : '')) : '';

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (period === null || chosenExists || !chosenStarted) {
            return;
        }
        setSubmitError(null);

        const created = await request('POST', '/api/exams', {
            course: `/api/courses/${courseId}`,
            academicYear,
            period,
            ...(selectedCopyId !== '' ? { copiedFrom: `/api/exams/${selectedCopyId}` } : {}),
        });
        if (created) {
            router.push(localizedHref(`/course/${courseId}/exams/${convertToExam(created).id}`, i18n.language));
        }
    };

    return (
        <Dialog isOpen={isOpen} onClose={onClose} size="xl">
            <form onSubmit={submit}>
                <DialogTitle>{t('exam.start.title')}</DialogTitle>
                <DialogBody className="grid gap-5">
                    <p className="m-0 text-body leading-relaxed text-fg-muted">{t('exam.start.description')}</p>

                    <label className="vtk-field">
                        <span className="vtk-field-label">{t('exam.start.year')}</span>
                        <Select
                            value={academicYear}
                            onChange={(year) => {
                                setAcademicYear(year);
                                setPeriod(null);
                            }}
                            options={years.map((year) => ({ value: year, label: year }))}
                        />
                    </label>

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
                                                onChange={() => setPeriod(candidate)}
                                            />
                                            {t(`exam.period.${candidate}`)} {examCalendarYear(academicYear)}
                                        </span>
                                        <span className="text-caption text-fg-muted">
                                            {!started ? t('exam.start.not-started') : taken ? t('exam.start.exists') : t(`exam.start.hint.${candidate}`)}
                                        </span>
                                    </label>
                                );
                            })}
                        </div>
                    </fieldset>

                    {period !== null && chosenExists && (
                        <p className="m-0 text-body text-fg-secondary">
                            {t('exam.start.exists-long')}{' '}
                            <Link href={`/course/${courseId}/exams/${existing(period)?.id}`} className="vtk-link" onClick={onClose}>
                                {t('exam.start.open-existing')}
                            </Link>
                        </p>
                    )}

                    {exams.length > 0 && !chosenExists && (
                        <div className="grid gap-3">
                            <label className="flex cursor-pointer items-center gap-2 text-small text-fg-secondary">
                                <input
                                    type="checkbox"
                                    className="size-4 accent-[var(--color-primary)]"
                                    checked={copyExisting}
                                    onChange={(event) => {
                                        const checked = event.target.checked;
                                        setCopyExisting(checked);
                                        if (checked && copyFrom === '' && exams[0]) {
                                            setCopyFrom(String(exams[0].id));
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
                                        options={exams.map((exam) => ({
                                            value: String(exam.id),
                                            label: `${t(`exam.name.${exam.period}`, { year: examCalendarYear(exam.academicYear) })} (${t('exam.section.questions', { count: exam.questionCount })})`,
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
                        disabled={loading || period === null || chosenExists || !chosenStarted}
                    >
                        {loading ? t('exam.start.submitting') : t('exam.start.submit')}
                    </button>
                </DialogActions>
            </form>
        </Dialog>
    );
}
