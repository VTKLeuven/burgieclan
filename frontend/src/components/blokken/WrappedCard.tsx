'use client';

import { ChevronRight } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { BuildingImage } from './Art';
import { t } from './lib/lang';
import { WRAPPED } from './lib/pixel';
import { lookAt } from './lib/sprites';
import { periodLabel } from './lib/wrapped/story';
import type { AppStudyWrappedReady } from './lib/vtkContract';

// Only fetched when you open it: it brings the code that draws the image and the video.
const WrappedStory = dynamic(() => import('./WrappedStory'), { ssr: false });

/** The card that opens your Blok Wrapped, on Mijn Leuven while vtk.be has one for you (`overview.wrapped`). */
export function WrappedCard({ ready }: { ready: AppStudyWrappedReady }) {
    const [open, setOpen] = useState(false);
    const night = lookAt('gewoon', 1);
    const period = periodLabel({ t }, ready);
    return (
        <>
            <button
                type="button"
                aria-label={t(`Je Blok Wrapped, ${period}`, `Your Blok Wrapped, ${period}`)}
                onClick={() => setOpen(true)}
                className="flex w-full items-end overflow-hidden rounded-panel text-left transition-opacity hover:opacity-90"
                style={{ background: WRAPPED.night }}
            >
                <span className="flex-1 self-center py-4 pl-5">
                    <span className="block text-title font-bold" style={{ color: WRAPPED.accent }}>
                        Blok Wrapped
                    </span>
                    <span className="mt-0.5 flex items-center gap-0.5 text-small" style={{ color: WRAPPED.lightSoft }}>
                        {t('Bekijk je blok', 'See your exam period')}
                        <ChevronRight className="size-4" />
                    </span>
                </span>
                <span className="flex items-end pr-4 pb-2" aria-hidden>
                    <BuildingImage building="cba" look={night} width={70} />
                    <span className="-ml-4">
                        <BuildingImage building="hal" look={night} width={84} />
                    </span>
                </span>
            </button>
            {open ? <WrappedStory ready={ready} onClose={() => setOpen(false)} /> : null}
        </>
    );
}
