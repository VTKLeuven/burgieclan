'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { intlLocale, t } from './lib/lang';
import type { AppStudyCityPeriod } from './lib/vtkContract';

/** A day, week, month or academic year, and paging back: My Leuven and Statistics. */
export const periods = (): { value: AppStudyCityPeriod; label: string }[] => [
    { value: 'dag', label: t('Dag', 'Day') },
    { value: 'week', label: t('Week', 'Week') },
    { value: 'maand', label: t('Maand', 'Month') },
    { value: 'jaar', label: t('Jaar', 'Year') },
];

const formatter = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(intlLocale(), { timeZone: 'UTC', ...options });

export function rangeText(range: { period: AppStudyCityPeriod; from: string; to: string }): string {
    const from = new Date(`${range.from}T12:00:00Z`);
    const to = new Date(`${range.to}T12:00:00Z`);
    if (range.period === 'dag') return formatter({ weekday: 'long', day: 'numeric', month: 'long' }).format(from);
    if (range.period === 'week') {
        const day = formatter({ day: 'numeric', month: 'short' });
        return `${day.format(from)} ${t('tot', 'to')} ${day.format(to)}`;
    }
    if (range.period === 'maand') return formatter({ month: 'long', year: 'numeric' }).format(from);
    return t(`Academiejaar ${range.from.slice(0, 4)}-${range.to.slice(2, 4)}`, `Academic year ${range.from.slice(0, 4)}-${range.to.slice(2, 4)}`);
}

/** A big number with the period underneath, or only the period, and an arrow back and one forward. */
export function PeriodStepper({ title, line, hasOlder, back, onBack }: { title?: string; line: string; hasOlder: boolean; back: number; onBack: (next: number) => void }) {
    return (
        <div className="flex items-center gap-3">
            <button type="button" className="vtk-icon-button" aria-label={t('Vroeger', 'Earlier')} disabled={!hasOlder} onClick={() => onBack(back + 1)}>
                <ChevronLeft className="size-5" />
            </button>
            <div className="min-w-0 flex-1 text-center">
                {title ? <div className="text-display font-bold tracking-[-0.02em] tabular-nums text-page-title">{title}</div> : null}
                <div className={title ? 'truncate text-small text-fg-muted' : 'truncate text-body font-semibold text-page-title'}>{line}</div>
            </div>
            <button type="button" className="vtk-icon-button" aria-label={t('Later', 'Later')} disabled={back === 0} onClick={() => onBack(back - 1)}>
                <ChevronRight className="size-5" />
            </button>
        </div>
    );
}
