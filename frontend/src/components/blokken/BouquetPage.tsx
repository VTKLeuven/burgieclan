'use client';

import { useState } from 'react';
import { fetchStudyKeepsakes, KEEPSAKES_KEY, messageFor, useBlokResource } from './api';
import { Card, CardTitle, Segments } from './Art';
import { BouquetView, flowerNameOf, flowersText, keepsakeDay, PotView } from './Bouquet';
import { useWidth } from './Island';
import { PeriodStepper } from './Period';
import { TapName } from './TapName';
import { FlowerTile } from './Visit';
import { bouquetsOf, giversOf } from './lib/boeket';
import { t } from './lib/lang';
import { PIXEL } from './lib/pixel';
import type { AppStudyKeepsake } from './lib/vtkContract';

type Kind = 'boeket' | 'potjes';

/**
 * All the flowers you got (29 December 2026): per exam period a bouquet in paper, where a click on a
 * flower says whom it is from, or per person a pot on a shelf. Ported from `boeket.tsx` in vtk-app.
 */
export default function BouquetPage() {
    const [view, setView] = useState<Kind>('boeket');
    const resource = useBlokResource(KEEPSAKES_KEY, fetchStudyKeepsakes);
    const notes = resource.data?.notes ?? null;
    const some = notes?.some((note) => note.kind === 'bloem') ?? false;
    return (
        <div className="mx-auto grid max-w-3xl gap-4">
            <h1 className="vtk-page-title m-0">{t('Je boeket', 'Your bouquet')}</h1>
            <Segments
                className="w-full max-w-xs"
                label={t('Weergave', 'View')}
                value={view}
                options={[
                    { value: 'boeket', label: t('Boeket', 'Bouquet') },
                    { value: 'potjes', label: t('Per persoon', 'Per person') },
                ]}
                onChange={setView}
            />
            {!notes ? <KeepsakesWait error={resource.error} onRetry={() => void resource.reload()} /> : !some ? (
                <Card>
                    <p className="m-0 py-4 text-center text-body text-fg-muted">{t('Nog geen bloemen', 'No flowers yet')}</p>
                </Card>
            ) : view === 'boeket' ? (
                <Bouquets notes={notes} />
            ) : (
                <Shelves notes={notes} />
            )}
        </div>
    );
}

/** While the scrapbook or the bouquet loads, or when it did not. */
export function KeepsakesWait({ error, onRetry }: { error: unknown; onRetry: () => void }) {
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
                <p className="m-0 py-4 text-center text-body text-fg-muted">{t('Even ophalen...', 'Loading...')}</p>
            )}
        </Card>
    );
}

function Bouquets({ notes }: { notes: AppStudyKeepsake[] }) {
    const groups = bouquetsOf(notes);
    const [back, setBack] = useState(0);
    const [picked, setPicked] = useState<string | null>(null);
    const [frame, width] = useWidth<HTMLDivElement>(320);
    const group = groups[Math.min(back, groups.length - 1)];
    return (
        <>
            {groups.length > 1 ? (
                <PeriodStepper
                    title={group.label}
                    line={flowersText(group.flowers.length)}
                    hasOlder={back < groups.length - 1}
                    back={back}
                    onBack={(next) => {
                        setBack(next);
                        setPicked(null);
                    }}
                />
            ) : (
                <p className="m-0 text-center text-title font-semibold text-page-title">{group.label}</p>
            )}
            {/* A click next to the flowers puts the name card away; every flower is a button of its own. */}
            <div className="flex justify-center rounded-panel p-4 pt-8" style={{ background: PIXEL.tiles.rose }} onClick={() => setPicked(null)}>
                <div ref={frame} className="w-full max-w-[460px]">
                    <BouquetView flowers={group.flowers} width={width} picked={picked} onPick={setPicked} />
                </div>
            </div>
        </>
    );
}

function Shelves({ notes }: { notes: AppStudyKeepsake[] }) {
    const givers = giversOf(notes);
    const [open, setOpen] = useState<string | null>(null);
    const [frame, width] = useWidth<HTMLDivElement>(320);
    const perShelf = width >= 600 ? 5 : 3;
    const pot = Math.min(width / perShelf, 132);
    const shelves = Array.from({ length: Math.ceil(givers.length / perShelf) }, (_, row) => givers.slice(row * perShelf, (row + 1) * perShelf));
    const columns = { gridTemplateColumns: `repeat(${perShelf}, minmax(0, 1fr))` };
    return (
        <div className="grid gap-6 rounded-panel py-6" style={{ background: PIXEL.tiles.sand }}>
            <div ref={frame} className="mx-4 h-0" />
            {shelves.map((row) => {
                const chosen = row.find((giver) => giver.key === open);
                return (
                    <div key={row[0].key}>
                        <div className="mx-4 grid items-end" style={columns}>
                            {row.map((giver) => (
                                <button
                                    key={giver.key}
                                    type="button"
                                    aria-expanded={giver.key === open}
                                    aria-label={`${giver.label}, ${flowersText(giver.flowers.length)}`}
                                    onClick={() => setOpen(giver.key === open ? null : giver.key)}
                                    className="flex cursor-pointer justify-center border-0 bg-transparent p-0 transition-transform hover:-translate-y-1"
                                >
                                    <PotView flowers={giver.flowers} seed={giver.key} width={pot} />
                                </button>
                            ))}
                        </div>
                        {/* The shelf: its top in the light, its edge in the shade. */}
                        <div className="h-3.5 border-b-[6px]" style={{ background: '#9A6B47', borderColor: PIXEL.wood }} />
                        <div className="mx-4 grid pt-2" style={columns}>
                            {row.map((giver) => (
                                // On wood and sand: dark, also in the dark theme.
                                <div key={giver.key} className="min-w-0 px-1 text-center" style={{ color: PIXEL.navy }}>
                                    <div className="truncate text-body font-semibold">{giver.label}</div>
                                    <div className="text-small" style={{ color: PIXEL.slate }}>
                                        {flowersText(giver.flowers.length)}
                                    </div>
                                </div>
                            ))}
                        </div>
                        {chosen ? <Given flowers={chosen.flowers} /> : null}
                    </div>
                );
            })}
        </div>
    );
}

/** Every flower of one person, with the day you got it. */
function Given({ flowers }: { flowers: AppStudyKeepsake[] }) {
    const from = flowers[0].from;
    return (
        <Card className="mx-4 mt-4 grid gap-2">
            <CardTitle>
                <TapName name={from.name} fullName={from.fullName} />
            </CardTitle>
            {flowers.slice(0, 40).map((note) => (
                <div key={note.id} className="flex items-center gap-3">
                    <FlowerTile flower={note.flower ?? 0} size={36} />
                    <span className="flex-1 text-body text-fg">{flowerNameOf(note)}</span>
                    <span className="text-small text-fg-muted">{keepsakeDay(note.createdAt)}</span>
                </div>
            ))}
        </Card>
    );
}
