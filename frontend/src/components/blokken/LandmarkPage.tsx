'use client';

import { useBlokken } from './BlokkenShell';
import { LandmarkCard, landmarkTitle } from './Landmark';
import { useDarkness } from './lib/daylight';
import { themeToday } from './lib/kerst';
import { lookAt } from './lib/sprites';

/** Your landmark (29 December 2026), behind its tile on My Leuven: the site, how far it is, and choosing one. Ported from `bouwwerk.tsx` in vtk-app. */
export default function LandmarkPage() {
    const { overview, apply } = useBlokken();
    const dusk = useDarkness();
    return (
        <div className="mx-auto grid w-full max-w-xl gap-4">
            <h1 className="vtk-page-title m-0">{landmarkTitle()}</h1>
            <LandmarkCard overview={overview} look={lookAt(themeToday(overview.theme), dusk)} onChange={apply} />
        </div>
    );
}
