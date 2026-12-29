'use client';

import { cn } from '@/lib/utils';
import { ArrowUp } from 'lucide-react';
import { useState } from 'react';
import { Card, CardTitle } from './Art';
import { formatSpan, t } from './lib/lang';

/** The charts of Statistics. Each shows one series, so one colour and no legend. */

/** `title` is what shows on top when picked, `label` what fits under the bar. */
export type Bar = {
    key: string;
    title: string;
    label?: string;
    seconds: number;
    /** The day or month that is running: its name is bold. */
    now?: boolean;
};

const CHART = 120;

/**
 * The big chart on top of Statistics: only the bars, with a dashed line at your daily goal, and one line below. First
 * how it compares to the period before, and on a bar what that one is worth.
 */
export function MainChart({ bars, goalSeconds, line }: { bars: Bar[]; goalSeconds?: number; line: { text: string; more: boolean } }) {
    const [picked, setPicked] = useState<string | null>(null);
    const [hovered, setHovered] = useState<string | null>(null);
    const top = Math.max(1, goalSeconds ?? 0, ...bars.map((bar) => bar.seconds));
    const shown = bars.find((bar) => bar.key === (hovered ?? picked));
    const gap = bars.length > 14 ? 'gap-0.5' : 'gap-2';
    return (
        <Card>
            <div className={cn('relative flex items-end', gap)} style={{ height: CHART }} onMouseLeave={() => setHovered(null)}>
                {bars.map((bar) => (
                    <button
                        key={bar.key}
                        type="button"
                        aria-label={`${bar.title}, ${formatSpan(bar.seconds)}`}
                        aria-pressed={bar.key === picked}
                        onClick={() => setPicked(bar.key === picked ? null : bar.key)}
                        onMouseEnter={() => setHovered(bar.key)}
                        className="flex h-full min-w-0 flex-1 items-end justify-center"
                    >
                        <span
                            className={cn('block w-full max-w-12 rounded-t-[4px]', bar.seconds === 0 ? 'bg-border' : bar.key === shown?.key ? 'bg-vtk-yellow' : 'bg-primary')}
                            style={{ height: bar.seconds === 0 ? 2 : Math.max(4, Math.round((bar.seconds / top) * CHART)) }}
                        />
                    </button>
                ))}
                {goalSeconds ? (
                    <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 border-t-[1.5px] border-dashed border-fg-muted" style={{ bottom: Math.round((goalSeconds / top) * CHART) - 1 }} />
                ) : null}
            </div>
            <div className={cn('mt-1 flex', gap)} aria-hidden="true">
                {bars.map((bar) => (
                    <span key={bar.key} className="relative h-4 min-w-0 flex-1">
                        {bar.label ? (
                            <span className={cn('absolute left-1/2 -translate-x-1/2 text-caption whitespace-nowrap', bar.now ? 'font-bold text-page-title' : 'text-fg-muted')}>{bar.label}</span>
                        ) : null}
                    </span>
                ))}
            </div>
            <p className={cn('m-0 mt-3 flex items-center justify-center gap-1 text-small tabular-nums', !shown && line.more ? 'font-semibold text-success-text' : 'text-fg-muted')} aria-live="polite">
                {shown ? (
                    <span>
                        {shown.title}, <strong className="font-semibold text-fg">{formatSpan(shown.seconds)}</strong>
                    </span>
                ) : (
                    <>
                        {line.more ? <ArrowUp className="size-3.5" strokeWidth={2.75} aria-hidden="true" /> : null}
                        {line.text}
                    </>
                )}
            </p>
        </Card>
    );
}

/** Standing bars. Hovering or clicking shows the value; until then the highest is shown. */
export function BarCard({ title, bars, format = formatSpan }: { title: string; bars: Bar[]; format?: (value: number) => string }) {
    const [picked, setPicked] = useState<string | null>(null);
    const best = bars.reduce((top, bar) => (bar.seconds > top.seconds ? bar : top), bars[0]);
    if (!best || best.seconds === 0) return null;
    const shown = bars.find((bar) => bar.key === picked) ?? best;
    const gap = bars.length > 14 ? 'gap-0.5' : 'gap-2';
    return (
        <Card>
            <div className="mb-3 flex items-baseline justify-between gap-3">
                <CardTitle>{title}</CardTitle>
                <span className="truncate text-small text-fg-muted">
                    {shown.title}, <strong className="font-semibold text-fg">{format(shown.seconds)}</strong>
                </span>
            </div>
            <div className={cn('flex items-end', gap)} style={{ height: CHART }}>
                {bars.map((bar) => (
                    <button
                        key={bar.key}
                        type="button"
                        aria-label={`${bar.title}, ${format(bar.seconds)}`}
                        aria-pressed={bar.key === shown.key}
                        onClick={() => setPicked(bar.key)}
                        onMouseEnter={() => setPicked(bar.key)}
                        className="flex h-full min-w-0 flex-1 items-end"
                    >
                        <span
                            className={cn('block w-full rounded-t-[4px]', bar.seconds === 0 ? 'bg-border' : bar.key === shown.key ? 'bg-vtk-yellow' : 'bg-primary')}
                            style={{ height: bar.seconds === 0 ? 2 : Math.max(4, Math.round((bar.seconds / best.seconds) * CHART)) }}
                        />
                    </button>
                ))}
            </div>
            <div className={cn('mt-1 flex', gap)} aria-hidden="true">
                {bars.map((bar) => (
                    // Wider than its bar: with 24 hours only every sixth has one.
                    <span key={bar.key} className="relative h-4 min-w-0 flex-1">
                        {bar.label ? <span className="absolute left-1/2 -translate-x-1/2 text-caption whitespace-nowrap text-fg-muted">{bar.label}</span> : null}
                    </span>
                ))}
            </div>
        </Card>
    );
}

/** Lying bars with the name next to them, for the courses. */
export function RowsCard({ title, rows }: { title?: string; rows: { label: string; seconds: number; color?: string }[] }) {
    if (rows.length === 0) return null;
    const best = Math.max(1, ...rows.map((row) => row.seconds));
    const total = Math.max(1, rows.reduce((sum, row) => sum + row.seconds, 0));
    return (
        <Card className="grid gap-3">
            {title ? <CardTitle>{title}</CardTitle> : null}
            {rows.map((row) => (
                <div key={row.label} className="grid gap-1">
                    <div className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 truncate text-body text-fg">{row.label}</span>
                        <span className="text-small text-fg-muted">
                            <strong className="font-semibold text-fg">{formatSpan(row.seconds)}</strong>
                            {`  ${Math.round((row.seconds / total) * 100)}%`}
                        </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-surface-muted">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(1, (row.seconds / best) * 100)}%`, background: row.color }} />
                    </div>
                </div>
            ))}
        </Card>
    );
}

/** The four steps of the year calendar: more time is the same colour, fuller. */
const STEPS = [0.25, 0.5, 0.75, 1];

/** Every day of the academic year, a row per month. `today`: days after it stay empty. */
export function YearCard({ days, monthName, today }: { days: { date: string; seconds: number }[]; monthName: (month: string) => string; today: string }) {
    const past = days.filter((day) => day.date <= today);
    const best = past.reduce((top, day) => (day.seconds > top.seconds ? day : top), past[0]);
    if (!best || best.seconds === 0) return null;
    const months = [...new Set(past.map((day) => day.date.slice(0, 7)))];
    return (
        <Card>
            <div className="mb-3 flex items-center justify-between gap-3">
                <CardTitle>{t('Elke dag', 'Every day')}</CardTitle>
                <span className="flex items-center gap-1 text-caption text-fg-muted" aria-hidden="true">
                    {t('minder', 'less')}
                    {STEPS.map((step) => (
                        <span key={step} className="size-2.5 rounded-[2px] bg-primary" style={{ opacity: step }} />
                    ))}
                    {t('meer', 'more')}
                </span>
            </div>
            <div className="grid gap-[3px]">
                {months.map((month) => {
                    const theirs = past.filter((day) => day.date.startsWith(month));
                    const total = theirs.reduce((sum, day) => sum + day.seconds, 0);
                    return (
                        <div key={month} className="flex items-center gap-[3px]" role="img" aria-label={`${monthName(month)}, ${formatSpan(total)}`}>
                            <span className="w-9 shrink-0 text-caption text-fg-muted">{monthName(month)}</span>
                            {Array.from({ length: 31 }, (_, index) => {
                                const day = theirs.find((entry) => Number(entry.date.slice(8)) === index + 1);
                                const step = day && day.seconds > 0 ? STEPS[Math.min(STEPS.length - 1, Math.ceil((day.seconds / best.seconds) * STEPS.length) - 1)] : null;
                                return (
                                    <span key={index} className={cn('relative aspect-square min-w-0 flex-1 overflow-hidden rounded-[2px]', day && 'bg-surface-muted')}>
                                        {step ? <span className="absolute inset-0 bg-primary" style={{ opacity: step }} /> : null}
                                    </span>
                                );
                            })}
                        </div>
                    );
                })}
            </div>
        </Card>
    );
}
