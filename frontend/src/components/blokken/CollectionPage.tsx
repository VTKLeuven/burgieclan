'use client';

import { cn } from '@/lib/utils';
import { useState } from 'react';
import { fetchStudyCollection, messageFor, useBlokResource } from './api';
import { AvatarImage, BuildingImage, Card, CardTitle, Hint, LandmarkImage, ProgressBar, SectionHeading, Segments, VisitorImage } from './Art';
import { AVATARS, EARNED_HOW } from './lib/avatars';
import { ACHIEVEMENT_IN_TIME, ACHIEVEMENT_TEXT, TIER_NAMES, buildingFact, buildingName, buildingSpan, landmarkLine } from './lib/buildings';
import { PIXEL } from './lib/pixel';
import { formatDate, formatSpan, t } from './lib/lang';
import { VISITORS } from './lib/visitors';
import { STUDY_BUILDINGS, STUDY_VISITORS_PER_DAY, studyBuildingsFor, type AppStudyCollection, type AppStudyTier } from './lib/vtkContract';

type Tab = 'gebouwen' | 'figuren' | 'prestaties';

/**
 * The collection: every building there is, with a fact for what you finished, and your achievements.
 * What you did not build yet is faded, so you see what is coming. Ported from `verzameling.tsx`.
 */
export default function CollectionPage() {
    const [tab, setTab] = useState<Tab>('gebouwen');
    const resource = useBlokResource('verzameling', fetchStudyCollection);
    const data = resource.data;

    return (
        <div className="grid gap-4">
            <Segments
                label={t('Verzameling', 'Collection')}
                value={tab}
                options={[
                    { value: 'gebouwen', label: t('Gebouwen', 'Buildings') },
                    ...(data?.visitors ? [{ value: 'figuren' as const, label: t('Figuren', 'Characters') }] : []),
                    { value: 'prestaties', label: t('Prestaties', 'Achievements') },
                ]}
                onChange={setTab}
            />
            {!data ? (
                <Card>
                    {resource.error ? (
                        <div className="grid justify-items-center gap-3 py-4">
                            <p className="m-0 text-body text-fg-muted">{messageFor(resource.error)}</p>
                            <button type="button" className="vtk-button" onClick={() => void resource.reload()}>
                                {t('Opnieuw proberen', 'Try again')}
                            </button>
                        </div>
                    ) : (
                        <p className="m-0 py-4 text-center text-body text-fg-muted">{t('Verzameling ophalen...', 'Loading collection...')}</p>
                    )}
                </Card>
            ) : tab === 'gebouwen' ? (
                <Buildings data={data} />
            ) : tab === 'figuren' ? (
                <Characters data={data} />
            ) : (
                <Achievements data={data} />
            )}
        </div>
    );
}

const grid = 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5';
/** Six of them, so rows of three, or all in one. */
const landmarkGrid = 'grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-6';
const tile = 'vtk-panel flex flex-col items-center gap-1 p-3 text-center';

function Buildings({ data }: { data: AppStudyCollection }) {
    const counts = new Map(data.buildings.map((entry) => [entry.key, entry]));
    const done = STUDY_BUILDINGS.filter((entry) => (counts.get(entry.key)?.count ?? 0) > 0).length;
    return (
        <>
            <p className="m-0 text-title font-semibold text-page-title">{t(`${done} van de ${STUDY_BUILDINGS.length} gebouwen`, `${done} of ${STUDY_BUILDINGS.length} buildings`)}</p>
            {data.landmarks?.length ? (
                <>
                    <SectionHeading>{t('Grote bouwwerken', 'Landmarks')}</SectionHeading>
                    <div className={landmarkGrid}>
                        {data.landmarks.map((landmark) => (
                            <div key={landmark.key} className={tile}>
                                <div className={cn('flex h-36 items-end', !landmark.completed && 'opacity-30 grayscale')}>
                                    <LandmarkImage landmark={{ ...landmark, completed: true }} width={140} />
                                </div>
                                <CardTitle>{buildingName(landmark.key)}</CardTitle>
                                <Hint>{landmarkLine(landmark)}</Hint>
                                {landmark.completed ? <p className="m-0 text-small text-fg-secondary">{buildingFact(landmark.key)}</p> : null}
                            </div>
                        ))}
                    </div>
                    <SectionHeading>{t('Gebouwen', 'Buildings')}</SectionHeading>
                </>
            ) : null}
            <div className={grid}>
                {/* A hidden building is only in the answer for who may see it, and does not count above. */}
                {studyBuildingsFor([...counts.keys()]).map(({ key }) => {
                    const count = counts.get(key)?.count ?? 0;
                    return (
                        <div key={key} className={tile}>
                            <div className={cn('flex h-36 items-end', count === 0 && 'opacity-30 grayscale')}>
                                <BuildingImage building={key} width={130} />
                            </div>
                            <CardTitle>{buildingName(key)}</CardTitle>
                            <Hint>
                                {count === 0
                                    ? t(`Nog niet, ${buildingSpan(key)}`, `Not yet, ${buildingSpan(key)}`)
                                    : t(`${count} keer gebouwd`, `Built ${count} ${count === 1 ? 'time' : 'times'}`)}
                            </Hint>
                            {count > 0 ? <p className="m-0 text-small text-fg-secondary">{buildingFact(key)}</p> : null}
                        </div>
                    );
                })}
            </div>
        </>
    );
}

/** Whoever you clicked on your island. Of the rest you only see the outline. */
function Characters({ data }: { data: AppStudyCollection }) {
    const info = VISITORS();
    const known = (data.visitors ?? []).filter((visitor) => info[visitor.key]);
    const done = known.filter((visitor) => visitor.count > 0).length;
    return (
        <>
            <p className="m-0 text-title font-semibold text-page-title">{t(`${done} van de ${known.length} gevonden`, `${done} of ${known.length} found`)}</p>
            <Hint>
                {t(
                    `Elke dag lopen er ${STUDY_VISITORS_PER_DAY} over je eiland in Mijn Leuven. Klik erop voor bakstenen.`,
                    `Every day, ${STUDY_VISITORS_PER_DAY} of them walk around your island in My Leuven. Click them for bricks.`,
                )}
            </Hint>
            <div className={grid}>
                {known.map(({ key, count }) => (
                    <div key={key} className={tile}>
                        <VisitorImage visitor={key} size={84} hidden={count === 0} />
                        <CardTitle>{count > 0 ? info[key].name : t('Nog niet gezien', 'Not seen yet')}</CardTitle>
                        {count > 0 ? (
                            <>
                                <Hint>{t(`${count} keer gevonden`, `Found ${count} ${count === 1 ? 'time' : 'times'}`)}</Hint>
                                <p className="m-0 text-small text-fg-secondary">{info[key].fact}</p>
                            </>
                        ) : null}
                    </div>
                ))}
            </div>
            <Earned data={data} />
        </>
    );
}

/** The avatars you do not buy but earn. A hidden one only shows once you have it. */
function Earned({ data }: { data: AppStudyCollection }) {
    const names = AVATARS();
    const how = EARNED_HOW();
    const earned = (data.earned ?? []).filter((entry) => names[entry.key]);
    if (earned.length === 0) return null;
    return (
        <>
            <SectionHeading>{t('Verdiende avatars', 'Earned avatars')}</SectionHeading>
            <Hint>
                {t(
                    'Die koop je niet: je krijgt ze voor een groot bouwwerk, en een paar voor hoe je studeert. Je draagt ze via de winkel.',
                    'You can not buy these: you get them for a landmark, and a few for how you study. Wear them from the shop.',
                )}
            </Hint>
            <div className={grid}>
                {earned.map((entry) => (
                    <div key={entry.key} className={tile}>
                        <span className={cn('block', !entry.achievedAt && 'opacity-30 grayscale')}>
                            <AvatarImage avatar={entry.key} size={84} />
                        </span>
                        <CardTitle>{names[entry.key].name}</CardTitle>
                        <Hint>{entry.achievedAt ? t(`Verdiend op ${formatDate(entry.achievedAt)}`, `Earned on ${formatDate(entry.achievedAt)}`) : (how[entry.key] ?? '')}</Hint>
                    </div>
                ))}
            </div>
        </>
    );
}

const MEDAL: Record<AppStudyTier, string> = { brons: PIXEL.copper, zilver: PIXEL.steel, goud: PIXEL.gold };

/**
 * Your achievements, each in three levels: bronze, silver and gold. The card shows the next level you did
 * not reach yet, or gold when everything is in.
 */
function Achievements({ data }: { data: AppStudyCollection }) {
    const texts = ACHIEVEMENT_TEXT();
    const tierNames = TIER_NAMES();
    // An achievement this page does not know yet stays out.
    const known = data.achievements.filter((entry) => texts[entry.key]);
    const tiersOf = (entry: AppStudyCollection['achievements'][number]) =>
        entry.tiers ?? [{ tier: 'brons' as const, progress: entry.progress, target: entry.target, achievedAt: entry.achievedAt }];
    const total = known.reduce((sum, entry) => sum + tiersOf(entry).length, 0);
    const done = known.reduce((sum, entry) => sum + tiersOf(entry).filter((tier) => tier.achievedAt).length, 0);
    return (
        <>
            <p className="m-0 text-title font-semibold text-page-title">{t(`${done} van de ${total} gehaald`, `${done} of ${total} unlocked`)}</p>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {known.map((entry) => {
                    const text = texts[entry.key];
                    const tiers = tiersOf(entry);
                    const next = tiers.find((tier) => !tier.achievedAt) ?? null;
                    const last = [...tiers].reverse().find((tier) => tier.achievedAt) ?? null;
                    const shown = next ?? tiers[tiers.length - 1];
                    const time = ACHIEVEMENT_IN_TIME.has(entry.key);
                    const amount = (value: number) => (time ? formatSpan(value) : String(value));
                    return (
                        <Card key={entry.key} className="flex items-center gap-4">
                            <BuildingImage building={text.building} width={72} />
                            <div className="grid min-w-0 flex-1 gap-1.5">
                                <CardTitle>{text.named(time ? Math.round(shown.target / 3600) : shown.target, shown.tier)}</CardTitle>
                                <div className="flex gap-1.5" role="img" aria-label={tiers.map((tier) => `${tierNames[tier.tier]}${tier.achievedAt ? t(', gehaald', ', unlocked') : ''}`).join('. ')}>
                                    {tiers.map((tier) => (
                                        <span
                                            key={tier.tier}
                                            className={cn('rounded-full px-2 py-0.5 text-small font-semibold', tier.achievedAt ? '' : 'border border-border text-fg-muted')}
                                            style={tier.achievedAt ? { background: MEDAL[tier.tier], color: PIXEL.navy } : undefined}
                                        >
                                            {tierNames[tier.tier]}
                                        </span>
                                    ))}
                                </div>
                                <Hint>{last ? t(`${tierNames[last.tier]} op ${formatDate(last.achievedAt as string)}`, `${tierNames[last.tier]} on ${formatDate(last.achievedAt as string)}`) : text.hint}</Hint>
                                {next ? (
                                    <>
                                        <ProgressBar share={Math.min(1, next.progress / next.target)} />
                                        <Hint>
                                            {t(
                                                `${amount(Math.min(next.progress, next.target))} van ${amount(next.target)} voor ${tierNames[next.tier].toLowerCase()}`,
                                                `${amount(Math.min(next.progress, next.target))} of ${amount(next.target)} for ${tierNames[next.tier].toLowerCase()}`,
                                            )}
                                        </Hint>
                                    </>
                                ) : null}
                            </div>
                        </Card>
                    );
                })}
            </div>
        </>
    );
}
