'use client';

import Link from '@/components/ui/Link';
import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';
import { Name, Picture, PICTURE, tile } from './Tile';
import { brussels, clockText, formatSpan, t } from './lib/lang';
import type { AppStudyOverview, AppStudySitting, AppStudyStats } from './lib/vtkContract';
import { courseColors, days, partName, percent, type StatsPart } from './stats';

/**
 * Under your hours on Statistics (29 December 2026): each part of your numbers as a tile, like on My Leuven. Without
 * study time only the two that do not depend on the period are left. Ported from `StatsTegels.tsx` in vtk-app.
 */
export function StatsTiles({ stats, overview }: { stats: AppStudyStats; overview: AppStudyOverview }) {
    const colorOf = courseColors(overview, stats);
    const sat = stats.seconds > 0;
    const { allTime, sittings, rhythm } = stats;
    const focused = stats.pausedSeconds === undefined ? null : stats.seconds / Math.max(1, stats.seconds + stats.pausedSeconds);
    return (
        <div className={cn('grid grid-cols-2 gap-3', sat && 'md:grid-cols-3')}>
            {sat ? (
                <>
                    <Tile part="vakken">
                        <CoursesPicture subjects={stats.subjects} colorOf={colorOf} />
                    </Tile>
                    <Tile part="ritme">
                        {stats.period === 'week' && sittings ? (
                            <WeekPicture stats={stats} sittings={sittings} />
                        ) : stats.period === 'dag' && rhythm ? (
                            // The hours of one day are the chart above already.
                            <Figure value={clockText(rhythm.earliestStart)} unit={t(`tot ${clockText(rhythm.latestEnd)}`, `to ${clockText(rhythm.latestEnd)}`)} />
                        ) : (
                            <HoursPicture hours={stats.hours} />
                        )}
                    </Tile>
                    <Tile part="keren">
                        {sittings ? <SittingsPicture sittings={sittings} /> : <Figure value={String(stats.sessions)} unit={t('keer', stats.sessions === 1 ? 'time' : 'times')} />}
                    </Tile>
                    <Tile part="focus">{focused === null ? <Figure value={formatSpan(stats.longestSeconds)} unit={t('langste stuk', 'longest')} /> : <Ring share={focused} />}</Tile>
                </>
            ) : null}
            <Tile part="doelen">
                {/* On a week its own days, otherwise the last seven. */}
                <GoalsPicture days={stats.period === 'week' ? stats.days : overview.week} overview={overview} />
            </Tile>
            {allTime.seconds > 0 ? (
                <Tile part="begin">
                    <Figure value={formatSpan(allTime.seconds)} unit={days(allTime.days)} />
                </Tile>
            ) : null}
        </div>
    );
}

function Tile({ part, children }: { part: StatsPart; children: ReactNode }) {
    return (
        <Link href={`/blokken/statistieken/${part}`} className={tile}>
            <Picture>{children}</Picture>
            <Name>{partName(part)}</Name>
        </Link>
    );
}

/** The pictures stay this narrow, also in a wide tile. */
const inner = 'w-full max-w-56 px-3.5';

/** Your courses with the most time, each in its colour. */
function CoursesPicture({ subjects, colorOf }: { subjects: AppStudyStats['subjects']; colorOf: (subject: string | null) => string }) {
    const shown = [...subjects].sort((a, b) => b.seconds - a.seconds).slice(0, 4);
    const best = Math.max(1, shown[0]?.seconds ?? 1);
    return (
        <span className={cn(inner, 'grid gap-2')}>
            {shown.map((subject) => (
                <span key={subject.name ?? ''} className="block h-3.5 rounded" style={{ background: colorOf(subject.name), width: `${Math.max(4, (subject.seconds / best) * 100)}%` }} />
            ))}
        </span>
    );
}

/** A week as seven bars, with every sitting at its place in the day. */
function WeekPicture({ stats, sittings }: { stats: AppStudyStats; sittings: AppStudySitting[] }) {
    const blocks = sittings
        .filter((sitting) => sitting.endedAt)
        .map((sitting) => {
            const start = brussels(sitting.startedAt);
            const end = brussels(sitting.endedAt as string);
            return { date: start.date, from: start.minutes, to: end.date === start.date ? end.minutes : 1440 };
        });
    if (blocks.length === 0) return <HoursPicture hours={stats.hours} />;
    const from = Math.min(...blocks.map((block) => block.from)) - 30;
    const span = Math.max(240, Math.max(...blocks.map((block) => block.to)) + 30 - from);
    return (
        <span className={cn(inner, 'grid gap-[5px]')}>
            {stats.days.map((day) => (
                <span key={day.date} className="relative block h-[7px] overflow-hidden rounded-[2px] bg-surface">
                    {blocks
                        .filter((block) => block.date === day.date)
                        .map((block) => (
                            <span
                                key={block.from}
                                className="absolute inset-y-0 rounded-[2px] bg-primary"
                                style={{ left: `${((block.from - from) / span) * 100}%`, width: `${Math.max(2, ((block.to - block.from) / span) * 100)}%` }}
                            />
                        ))}
                </span>
            ))}
        </span>
    );
}

/** Per hour of the day, from the first to the last you studied in. */
function HoursPicture({ hours }: { hours: number[] }) {
    const used = hours.flatMap((seconds, hour) => (seconds > 0 ? [hour] : []));
    const shown = hours.slice(Math.min(used[0] ?? 8, 8), Math.max(used[used.length - 1] ?? 18, 18) + 1);
    const best = Math.max(1, ...shown);
    const height = PICTURE - 44;
    return (
        <span className={cn(inner, 'flex items-end gap-0.5')} style={{ height }}>
            {shown.map((seconds, index) => (
                <span
                    key={index}
                    className={cn('flex-1 rounded-t-[2px]', seconds > 0 ? 'bg-primary' : 'bg-border')}
                    style={{ height: seconds > 0 ? Math.max(3, Math.round((seconds / best) * height)) : 2 }}
                />
            ))}
        </span>
    );
}

/** The last three sittings: when you started and for how long. */
function SittingsPicture({ sittings }: { sittings: AppStudySitting[] }) {
    return (
        <span className={cn(inner, 'grid gap-1.5')}>
            {sittings
                .filter((sitting) => sitting.seconds > 0)
                .slice(-3)
                .reverse()
                .map((sitting) => (
                    <span key={sitting.id} className="flex h-6 items-center justify-between rounded-md bg-surface px-2 text-[12px] font-semibold tabular-nums text-page-title">
                        <span>{clockText(brussels(sitting.startedAt).minutes)}</span>
                        <span>{formatSpan(sitting.seconds)}</span>
                    </span>
                ))}
        </span>
    );
}

/** A dot per day: yellow where you reached your goal, dashed where you were off. */
function GoalsPicture({ days: shown, overview }: { days: AppStudyStats['days']; overview: AppStudyOverview }) {
    return (
        <span className="flex w-full justify-center gap-[5px] px-3">
            {shown.map((day) => {
                const off = overview.examDays?.includes(day.date) || overview.freeDays?.includes(day.date);
                return (
                    <span
                        key={day.date}
                        className={cn('aspect-square w-full max-w-[17px] rounded-full border-2', day.goalMet ? 'border-vtk-yellow bg-vtk-yellow' : 'border-border-field', off && !day.goalMet && 'border-dashed')}
                    />
                );
            })}
        </span>
    );
}

const RING = 80;
const RING_WIDTH = 11;

function Ring({ share }: { share: number }) {
    const radius = (RING - RING_WIDTH) / 2;
    const length = 2 * Math.PI * radius;
    return (
        <span className="relative flex items-center justify-center" style={{ width: RING, height: RING }}>
            <svg viewBox={`0 0 ${RING} ${RING}`} className="absolute inset-0 -rotate-90" fill="none" strokeWidth={RING_WIDTH}>
                <circle cx={RING / 2} cy={RING / 2} r={radius} stroke="var(--color-surface)" />
                <circle cx={RING / 2} cy={RING / 2} r={radius} stroke="var(--color-primary)" strokeDasharray={`${length * Math.min(1, share)} ${length}`} />
            </svg>
            <span className="relative text-[19px] font-bold tracking-[-0.03em] text-page-title">{percent(share, 1)}</span>
        </span>
    );
}

function Figure({ value, unit }: { value: string; unit: string }) {
    return (
        <span className="grid justify-items-center">
            <span className="text-[30px] leading-9 font-bold tracking-[-0.03em] whitespace-nowrap tabular-nums text-page-title">{value}</span>
            <span className="text-small text-fg-muted">{unit}</span>
        </span>
    );
}
