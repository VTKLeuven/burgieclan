'use client';

import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { chooseStudyLandmark, messageFor } from './api';
import { Card, CardTitle, LandmarkImage, ProgressBar, Sheet } from './Art';
import { buildingName, landmarkLine, landmarkProgress } from './lib/buildings';
import { formatSpan, t } from './lib/lang';
import type { Look } from './lib/sprites';
import { STUDY_LANDMARKS, studyLandmarkSeconds, type AppStudyLandmark, type AppStudyLandmarkKey, type AppStudyOverview } from './lib/vtkContract';

/**
 * The landmarks: the university library, imec, Gasthuisberg, the Oude Markt, the castle and the town hall.
 * You choose one as a goal, and everything you study after that counts towards it, next to the building
 * of the session itself.
 */

export const landmarkTitle = () => t('Groot bouwwerk', 'Landmark');

/** Where you study towards now, or `null`. */
export function currentLandmark(overview: AppStudyOverview): AppStudyLandmark | null {
    return overview.landmarks?.find((landmark) => landmark.key === overview.landmark) ?? null;
}

/** There is at least one left to build. */
export function canChooseLandmark(overview: AppStudyOverview): boolean {
    return overview.landmarks?.some((landmark) => !landmark.completed) ?? false;
}

/** Your landmark got finished and you have not chosen the next one yet (28 December 2026, intake #75 of vtk-app). */
export function finishedLandmark(overview: AppStudyOverview): boolean {
    return !currentLandmark(overview) && canChooseLandmark(overview) && Boolean(overview.landmarks?.some((landmark) => landmark.completed));
}

export function LandmarkPicker({ overview, onChange, onDone }: { overview: AppStudyOverview; onChange: (next: AppStudyOverview) => void; onDone: () => void }) {
    const { showToast } = useToast();
    const [busy, setBusy] = useState(false);

    const choose = async (key: AppStudyLandmarkKey | null) => {
        if (key === overview.landmark) return onDone();
        setBusy(true);
        try {
            onChange(await chooseStudyLandmark(key));
            onDone();
        } catch (error) {
            showToast(messageFor(error), 'error');
        } finally {
            setBusy(false);
        }
    };

    return (
        <>
            <p className="m-0 text-body text-fg-secondary">
                {t(
                    'Alles wat je vanaf nu studeert, telt mee. Wissel je, dan houdt het vorige zijn uren.',
                    'Everything you study from now on counts. If you switch, the previous one keeps its hours.',
                )}
            </p>
            <div role="radiogroup" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {(overview.landmarks ?? []).map((landmark) => {
                    const active = landmark.key === overview.landmark;
                    const goal = formatSpan(studyLandmarkSeconds(landmark.key) ?? 0);
                    const line = landmark.seconds > 0 ? landmarkLine(landmark) : goal;
                    return (
                        <button
                            key={landmark.key}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            aria-label={`${buildingName(landmark.key)}, ${line}`}
                            disabled={busy || landmark.completed}
                            onClick={() => void choose(landmark.key)}
                            className={cn(
                                'flex flex-col items-center justify-end gap-1 rounded-card border-2 bg-surface p-2.5 transition-colors disabled:opacity-60',
                                active ? 'border-vtk-yellow' : 'border-border hover:border-border-strong',
                            )}
                        >
                            {/* Drawn finished: that is what you choose. */}
                            <LandmarkImage landmark={{ ...landmark, completed: true }} width={120} />
                            <span className="truncate text-small font-semibold text-fg">{buildingName(landmark.key)}</span>
                            <span className="text-caption tabular-nums text-fg-muted">{line}</span>
                        </button>
                    );
                })}
            </div>
            {/* Whoever only came to look has to be able to go back to none. */}
            {overview.landmark ? (
                <button type="button" className="vtk-button self-center" disabled={busy} onClick={() => void choose(null)}>
                    {t('Geen bouwwerk', 'No landmark')}
                </button>
            ) : null}
        </>
    );
}

/** On My Leuven: the site in large, how far it is, and choosing. */
export function LandmarkCard({ overview, look, onChange }: { overview: AppStudyOverview; look: Look; onChange: (next: AppStudyOverview) => void }) {
    const [picking, setPicking] = useState(false);
    const landmark = currentLandmark(overview);
    if (!landmark && !canChooseLandmark(overview)) return null;
    const hours = STUDY_LANDMARKS.map((entry) => entry.hours);
    const range = t(`${Math.min(...hours)} tot ${Math.max(...hours)}`, `${Math.min(...hours)} to ${Math.max(...hours)}`);

    return (
        <Card>
            {landmark ? (
                <>
                    <div className="mb-4 flex justify-center">
                        <LandmarkImage
                            landmark={landmark}
                            look={{ ...look, night: false }}
                            width={300}
                            crane
                            label={t(`${buildingName(landmark.key)} in aanbouw`, `${buildingName(landmark.key)} under construction`)}
                        />
                    </div>
                    <div className="mb-2 flex items-baseline justify-between gap-3">
                        <CardTitle>{buildingName(landmark.key)}</CardTitle>
                        <span className="text-small tabular-nums text-fg-muted">{landmarkLine(landmark)}</span>
                    </div>
                    <ProgressBar share={landmarkProgress(landmark)} />
                    <button type="button" onClick={() => setPicking(true)} className="mt-2 flex min-h-12 w-full items-center gap-2 text-left">
                        <span className="flex-1 text-body font-semibold text-fg">{t('Ander bouwwerk kiezen', 'Choose another landmark')}</span>
                        <ChevronRight className="size-4 text-fg-muted" aria-hidden="true" />
                    </button>
                </>
            ) : (
                <div className="grid gap-2">
                    <CardTitle>{t('Bouw iets groots', 'Build something big')}</CardTitle>
                    <p className="m-0 text-body text-fg-secondary">
                        {t(
                            `De bib, imec, Gasthuisberg, de Oude Markt, het kasteel of het stadhuis: je studeert er ${range} uur naartoe, sessie na sessie.`,
                            `The library, imec, Gasthuisberg, the Oude Markt, the castle or the town hall: ${range} hours of studying, session after session.`,
                        )}
                    </p>
                    <div>
                        <button type="button" className="vtk-button vtk-button-primary" onClick={() => setPicking(true)}>
                            {t('Kies je bouwwerk', 'Choose your landmark')}
                        </button>
                    </div>
                </div>
            )}
            <Sheet open={picking} title={landmarkTitle()} onClose={() => setPicking(false)} size="xl">
                <LandmarkPicker overview={overview} onChange={onChange} onDone={() => setPicking(false)} />
            </Sheet>
        </Card>
    );
}
