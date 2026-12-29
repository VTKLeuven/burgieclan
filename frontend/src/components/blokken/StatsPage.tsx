'use client';

import { MainChart } from './Charts';
import { StatsPeriod } from './StatsPeriod';
import { StatsTiles } from './StatsTiles';
import { comparison, mainBars } from './stats';

/**
 * Statistics: your study time of a day, week, month or year, with the rest behind six tiles (`StatsParts.tsx`). Nobody
 * else sees this; a group member sees part of it. Ported from `blok-statistieken.tsx` in vtk-app.
 *
 * Do not add a card here: until 29 December 2026 everything was below each other, four screens long. A new number goes
 * behind a tile.
 */
export default function StatsPage() {
    return (
        <div className="grid gap-4">
            <StatsPeriod showTotal empty={({ stats, overview }) => <StatsTiles stats={stats} overview={overview} />}>
                {({ stats, overview }) => (
                    <>
                        <MainChart
                            bars={mainBars(stats, overview)}
                            goalSeconds={stats.period === 'week' || stats.period === 'maand' ? overview.dailyGoalMinutes * 60 : undefined}
                            line={comparison(stats)}
                        />
                        <StatsTiles stats={stats} overview={overview} />
                    </>
                )}
            </StatsPeriod>
        </div>
    );
}
