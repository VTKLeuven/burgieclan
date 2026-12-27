'use client';

import { CalendarCheck, CalendarPlus, ChartNoAxesColumn, ExternalLink, EyeOff, GraduationCap } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * The KU Leuven timetable link: the first thing on an empty planner, and the "change link" form in
 * the settings.
 */
export function LinkForm({
    initial = '',
    busy,
    error,
    submitLabel,
    onSubmit,
    onCancel,
}: {
    initial?: string;
    busy: boolean;
    error: string | null;
    submitLabel: string;
    onSubmit: (link: string) => void;
    onCancel?: () => void;
}) {
    const { t } = useTranslation();
    const id = useId();
    const [link, setLink] = useState(initial);
    return (
        <form
            onSubmit={(e) => {
                e.preventDefault();
                onSubmit(link);
            }}
        >
            <div className="vtk-field">
                <label htmlFor={`${id}-link`} className="vtk-field-label">
                    {t('study_planner.setup.link_label')}
                </label>
                <input
                    id={`${id}-link`}
                    value={link}
                    onChange={(e) => setLink(e.target.value)}
                    required
                    inputMode="url"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={t('study_planner.setup.link_placeholder')}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `${id}-error` : undefined}
                    className="vtk-input"
                />
                {error && (
                    <p id={`${id}-error`} role="alert" className="vtk-error-text m-0 mt-1">
                        {error}
                    </p>
                )}
            </div>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
                {onCancel && (
                    <button type="button" onClick={onCancel} className="vtk-button">
                        {t('study_planner.form.cancel')}
                    </button>
                )}
                <button type="submit" disabled={busy || !link.trim()} className="vtk-button vtk-button-primary">
                    {busy ? t('study_planner.setup.loading') : submitLabel}
                </button>
            </div>
        </form>
    );
}

/** Where a student finds the link. This address leads on to KU Loket itself, whatever that runs on. */
const KU_LOKET_URL = 'https://www.kuleuven.be/kuloket';

const FEATURES = [
    { key: 'week', Icon: CalendarCheck },
    { key: 'marks', Icon: EyeOff },
    { key: 'overview', Icon: ChartNoAxesColumn },
    { key: 'export', Icon: CalendarPlus },
] as const;

function Step({ n, children }: { n: number; children: ReactNode }) {
    return (
        <li className="flex gap-3">
            <span className="mt-px grid size-6 shrink-0 place-items-center rounded-full bg-info-bg text-small font-semibold text-info-text" aria-hidden="true">
                {n}
            </span>
            <div className="min-w-0 flex-1 text-body text-fg">{children}</div>
        </li>
    );
}

/**
 * The planner without a timetable: the two ways to start side by side, so neither needs scrolling,
 * and below them in a few words what the planner does with a timetable.
 */
export default function SetupPanel({
    busy,
    error,
    onSubmit,
    onPlanExams,
}: {
    busy: boolean;
    error: string | null;
    onSubmit: (link: string) => void;
    /** Opens the exam planning, which needs no timetable. */
    onPlanExams: () => void;
}) {
    const { t } = useTranslation();
    return (
        <>
            <h1 className="vtk-page-title">{t('study_planner.setup.title')}</h1>

            <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <section className="vtk-panel p-5 sm:p-6">
                    <h2 className="m-0 text-title font-semibold">{t('study_planner.setup.timetable_title')}</h2>
                    <ol className="m-0 mt-4 flex list-none flex-col gap-4 p-0">
                        <Step n={1}>
                            <p className="m-0">{t('study_planner.setup.how_1')}</p>
                            <a href={KU_LOKET_URL} target="_blank" rel="noopener noreferrer" className="vtk-button vtk-button-sm mt-2">
                                {t('study_planner.setup.open_loket')}
                                <ExternalLink className="size-4" aria-hidden="true" />
                            </a>
                        </Step>
                        <Step n={2}>
                            <LinkForm busy={busy} error={error} submitLabel={t('study_planner.setup.submit')} onSubmit={onSubmit} />
                        </Step>
                    </ol>
                </section>

                <section className="vtk-panel flex flex-col items-start p-5 sm:p-6">
                    <h2 className="m-0 text-title font-semibold">{t('study_planner.setup.exams_title')}</h2>
                    <p className="m-0 mt-2 mb-5 text-body text-fg-secondary">{t('study_planner.setup.exams_text')}</p>
                    <button type="button" onClick={onPlanExams} className="vtk-button mt-auto">
                        <GraduationCap className="size-4" aria-hidden="true" />
                        {t('study_planner.setup.exams_button')}
                    </button>
                </section>
            </div>

            <h2 className="m-0 mt-10 text-title font-semibold">{t('study_planner.setup.features_title')}</h2>
            <ul className="m-0 mt-4 grid list-none gap-x-6 gap-y-4 p-0 sm:grid-cols-2 lg:grid-cols-4">
                {FEATURES.map(({ key, Icon }) => (
                    <li key={key} className="flex gap-3 text-body text-fg-secondary">
                        <Icon className="mt-0.5 size-[18px] shrink-0 text-info-text" aria-hidden="true" />
                        <span className="min-w-0">{t(`study_planner.setup.feature_${key}`)}</span>
                    </li>
                ))}
            </ul>
            <p className="m-0 mt-6 text-small text-fg-muted">{t('study_planner.setup.privacy')}</p>
        </>
    );
}
