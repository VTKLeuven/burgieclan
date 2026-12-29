'use client';

import { useBlokken } from './BlokkenShell';
import { Columns } from './Layout';
import { LeuvenTiles } from './LeuvenTiles';
import { MyIsland } from './MyIsland';
import { WrappedCard } from './WrappedCard';

/**
 * My Leuven: everything about you. Your island per day, week, month or academic year, and next to it tiles to
 * the rest (29 December 2026). What stands on your island and who came by is on `leuven/eiland`, your study time
 * with your goals on `statistieken`. Do not add a list or a card here again. Ported from `leuven.tsx` in vtk-app.
 */
export default function LeuvenPage() {
    const { overview } = useBlokken();
    return (
        <Columns side={<LeuvenTiles />}>
            {overview.wrapped ? <WrappedCard ready={overview.wrapped} /> : null}
            <MyIsland asTile />
        </Columns>
    );
}
