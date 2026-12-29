'use client';

import { useState, type ReactNode } from 'react';
import { fetchStudyStats, messageFor, useBlokResource } from './api';
import { Card, Hint, Segments } from './Art';
import { useBlokken } from './BlokkenShell';
import { PeriodStepper, periods, rangeText } from './Period';
import { formatSpan, t } from './lib/lang';
import type { AppStudyCityPeriod, AppStudyOverview, AppStudyStats } from './lib/vtkContract';

export type StatsProps = {
    stats: AppStudyStats;
    overview: AppStudyOverview;
    /** Fetches the period again, after a change. */
    reload: () => void;
};

/**
 * The period you have open, shared by Statistics and the pages behind its tiles: a tile opens on the week you were
 * looking at, and going back keeps it. Until you reload the page.
 */
const opened: { period: AppStudyCityPeriod; back: number } = { period: 'week', back: 0 };

/** Picking a day, week, month or year and paging back, with below it what `children` shows of that period. */
export function StatsPeriod({
    showTotal = false,
    empty,
    children,
}: {
    /** Your hours big above the period; on Statistics itself only. */
    showTotal?: boolean;
    /** Under the line that you did not study in this period. */
    empty?: (props: StatsProps) => ReactNode;
    children: (props: StatsProps) => ReactNode;
}) {
    const { overview } = useBlokken();
    const [{ period, back }, setShown] = useState({ ...opened });
    const show = (next: { period: AppStudyCityPeriod; back: number }) => {
        Object.assign(opened, next);
        setShown(next);
    };
    const resource = useBlokResource(`statistieken:${period}:${back}`, () => fetchStudyStats(period, back));
    const stats = resource.data;
    const props = stats ? { stats, overview, reload: () => void resource.reload() } : null;

    return (
        <>
            <Segments label={t('Periode', 'Period')} value={period} options={periods()} onChange={(next) => show({ period: next, back: 0 })} />
            {props ? (
                <>
                    <PeriodStepper
                        title={showTotal ? formatSpan(props.stats.seconds) : undefined}
                        line={rangeText(props.stats)}
                        hasOlder={props.stats.hasOlder}
                        back={back}
                        onBack={(next) => show({ period, back: next })}
                    />
                    <div key={`${period}:${back}`} className="grid gap-4">
                        {props.stats.seconds === 0 ? (
                            <>
                                <Hint className="text-center">{t('In deze periode studeerde je nog niet.', 'You have not studied in this period.')}</Hint>
                                {empty?.(props)}
                            </>
                        ) : (
                            children(props)
                        )}
                    </div>
                </>
            ) : (
                <Loading error={resource.error} onRetry={() => void resource.reload()} />
            )}
        </>
    );
}

/** The numbers without picking a period, for what does not depend on it. */
export function AnyStats({ children }: { children: (stats: AppStudyStats) => ReactNode }) {
    const [{ period, back }] = useState({ ...opened });
    const resource = useBlokResource(`statistieken:${period}:${back}`, () => fetchStudyStats(period, back));
    return resource.data ? children(resource.data) : <Loading error={resource.error} onRetry={() => void resource.reload()} />;
}

function Loading({ error, onRetry }: { error: Parameters<typeof messageFor>[0]; onRetry: () => void }) {
    return (
        <Card>
            {error ? (
                <div className="grid justify-items-center gap-3 py-4">
                    <p className="m-0 text-body text-fg-muted">{messageFor(error)}</p>
                    <button type="button" className="vtk-button" onClick={onRetry}>
                        {t('Opnieuw proberen', 'Try again')}
                    </button>
                </div>
            ) : (
                <p className="m-0 py-4 text-center text-body text-fg-muted">{t('Statistieken ophalen...', 'Loading statistics...')}</p>
            )}
        </Card>
    );
}
