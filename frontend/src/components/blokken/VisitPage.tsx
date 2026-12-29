'use client';

import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import { Maximize2 } from 'lucide-react';
import { useState } from 'react';
import { BlokError, fetchStudyMemberIsland, leaveStudyNote, messageFor, useBlokResource } from './api';
import { Card, CardTitle, Hint, LandmarkImage, ProgressBar, SectionHeading } from './Art';
import { DrawingBoard } from './DrawingBoard';
import { useFestivity } from './Feest';
import { useBlokken } from './BlokkenShell';
import { Island, useWidth } from './Island';
import { IslandViewer } from './IslandViewer';
import { FigureTile, FLOWER_NAMES, FlowerTile, NOTE_NAMES, NOTE_TILES, NoteRow, noteFigures } from './Visit';
import { Columns } from './Layout';
import { ruinProgress, VisitRuin } from './Rubble';
import { EMPTY, isBlank } from './lib/avatar/drawing';
import { buildingName, landmarkLine, landmarkProgress } from './lib/buildings';
import { islandSky, useDarkness } from './lib/daylight';
import { themeToday } from './lib/kerst';
import { t } from './lib/lang';
import { PIXEL } from './lib/pixel';
import { lookAt } from './lib/sprites';
import { STUDY_NOTE_FLOWERS, STUDY_NOTE_KINDS, STUDY_NOTE_MAX_TEXT, type AppStudyNoteKind } from './lib/vtkContract';

/**
 * On a visit to a group member: their island, what already lies there, and leaving something yourself. A
 * flower, a drawing on a little wall or a note at the door, one a day. The flower you choose out of
 * sixteen, the drawing you make yourself on the same board as your avatar. Everyone who visits sees the
 * drawing (since 13 December 2026); a note only you and whoever gets it. Where rubble lies, you can take a
 * cart of it (29 December 2026, `Rubble.tsx`). Through a group you share, also the praesidium group; vtk.be decides
 * (`lib/app-api/studyNotes.ts`). Ported from `bezoek/[id].tsx` in vtk-app.
 */
export function VisitPage({ groupId, userId }: { groupId: string; userId: string }) {
    const { showToast } = useToast();
    const [kind, setKind] = useState<AppStudyNoteKind>('briefje');
    const [text, setText] = useState('');
    const [flower, setFlower] = useState(0);
    const [drawing, setDrawing] = useState(EMPTY);
    const [busy, setBusy] = useState(false);
    const [zoomed, setZoomed] = useState(false);
    const [picked, setPicked] = useState<string | null>(null);
    const { overview } = useBlokken();
    const you = overview.groups.flatMap((group) => group.members).find((member) => member.isYou)?.userId;
    const resource = useBlokResource(`bezoek:${groupId}:${userId}`, () => fetchStudyMemberIsland(groupId, userId));
    const island = resource.data;
    const dusk = useDarkness();
    const festivity = useFestivity();
    const [frame, width] = useWidth<HTMLDivElement>(480);
    const [form, formWidth] = useWidth<HTMLDivElement>(480);
    const name = island?.name ?? t('je groepsgenoot', 'your group member');
    const names = FLOWER_NAMES();

    const leave = () => {
        if (kind === 'briefje' && !text.trim()) {
            showToast(t('Schrijf eerst iets op je briefje.', 'Write something on your note first.'), 'error');
            return;
        }
        if (kind === 'tekening' && isBlank(drawing)) {
            showToast(t('Teken eerst iets op het muurtje.', 'Draw something on the wall first.'), 'error');
            return;
        }
        setBusy(true);
        leaveStudyNote(groupId, userId, kind === 'briefje' ? { kind, text: text.trim() } : kind === 'tekening' ? { kind, drawing } : { kind, flower })
            .then(() => {
                setText('');
                setDrawing(EMPTY);
                return resource.reload();
            })
            .catch((error: unknown) => {
                showToast(
                    error instanceof BlokError && error.code === 'ALREADY_TODAY'
                        ? t(`Je liet vandaag al iets achter bij ${name}. Morgen kan het weer.`, `You already left something for ${name} today. Try again tomorrow.`)
                        : messageFor(error),
                    'error',
                );
            })
            .finally(() => setBusy(false));
    };

    // Rubble you can help clear, or already took a cart of; a ruin nobody can help with is the owner's own.
    const ruins = (island?.builds ?? []).flatMap((build) => (build.ruin && build.ruin.carts > 0 ? [{ ...build, ruin: build.ruin }] : []));
    const pickedRuin = ruins.find((build) => build.id === picked) ?? null;
    const onTaken = (cleared: boolean) => {
        if (cleared) setPicked(null);
        void resource.reload();
    };

    const renderIsland = (islandWidth: number, onPlot?: (key: string) => void) =>
        island ? (
            <Island
                plots={island.builds.map((build) => ({ key: build.id, building: build.building, progress: build.completed ? 1 : ruinProgress(build.building, build.seconds, build.ruin), ruin: !build.completed }))}
                landmarks={island.landmarks}
                look={lookAt(themeToday(island.theme), dusk)}
                size={6}
                width={islandWidth}
                alive
                festivity={festivity}
                onPlot={onPlot}
                figures={noteFigures(
                    island.notes,
                    island.builds.map((build) => build.id),
                )}
                label={t(`Het eiland van ${island.name}`, `${island.name}'s island`)}
            />
        ) : null;

    if (!island) {
        return (
            <Card>
                {resource.error ? (
                    <div className="grid justify-items-center gap-3 py-4">
                        <p className="m-0 text-body text-fg-muted">{messageFor(resource.error)}</p>
                        <button type="button" className="vtk-button" onClick={() => void resource.reload()}>
                            {t('Opnieuw proberen', 'Try again')}
                        </button>
                    </div>
                ) : (
                    <p className="m-0 py-4 text-center text-body text-fg-muted">{t('Eiland ophalen...', 'Loading island...')}</p>
                )}
            </Card>
        );
    }

    const landmark = island.landmark ? island.landmarks.find((entry) => entry.key === island.landmark) : null;
    const flowerSize = Math.max(40, Math.min(72, Math.floor((formWidth - 7 * 8) / 8)));

    return (
        <div className="grid gap-4">
            <div>
                <h1 className="vtk-page-title m-0">{t(`Bij ${name}`, `At ${name}'s`)}</h1>
                {island.fullName && island.fullName !== island.name ? <p className="m-0 text-body text-fg-muted">{island.fullName}</p> : null}
            </div>
            <Columns
                side={
                    <>
                        <Card>
                            <div ref={form} className="grid gap-3">
                                <CardTitle>{t('Laat iets achter', 'Leave something')}</CardTitle>
                                {island.leftToday ? (
                                    <p className="m-0 text-body text-fg-secondary">
                                        {t(`Je liet vandaag al iets achter bij ${island.name}. Morgen kan het weer.`, `You already left something for ${island.name} today. Try again tomorrow.`)}
                                    </p>
                                ) : (
                                    <>
                                        <p className="m-0 text-body text-fg-secondary">
                                            {t(`Eén ding per dag. ${island.name} ziet het de volgende keer op Mijn Leuven.`, `One thing a day. ${island.name} sees it next time on My Leuven.`)}
                                        </p>
                                        <div role="radiogroup" className="grid grid-cols-3 gap-2">
                                            {STUDY_NOTE_KINDS.map((option) => (
                                                <button
                                                    key={option}
                                                    type="button"
                                                    role="radio"
                                                    aria-checked={kind === option}
                                                    onClick={() => setKind(option)}
                                                    className={cn('grid justify-items-center gap-1 rounded-2xl border-2 py-2', kind === option ? 'border-page-title' : 'border-transparent')}
                                                    style={{ background: NOTE_TILES[option] }}
                                                >
                                                    <FigureTile figure={option} tile={NOTE_TILES[option]} size={44} />
                                                    <span className="text-small font-semibold" style={{ color: PIXEL.navy }}>
                                                        {NOTE_NAMES()[option]}
                                                    </span>
                                                </button>
                                            ))}
                                        </div>
                                        {kind === 'briefje' ? (
                                            <input
                                                value={text}
                                                onChange={(event) => setText(event.target.value)}
                                                placeholder={t('Succes morgen!', 'Good luck tomorrow!')}
                                                maxLength={STUDY_NOTE_MAX_TEXT}
                                                aria-label={t('Je briefje', 'Your note')}
                                                onKeyDown={(event) => event.key === 'Enter' && leave()}
                                                className="vtk-input"
                                            />
                                        ) : kind === 'bloem' ? (
                                            <>
                                                <div role="radiogroup" className="flex flex-wrap gap-2">
                                                    {Array.from({ length: STUDY_NOTE_FLOWERS }, (_, index) => (
                                                        <button
                                                            key={index}
                                                            type="button"
                                                            role="radio"
                                                            aria-checked={flower === index}
                                                            aria-label={names[index]}
                                                            title={names[index]}
                                                            onClick={() => setFlower(index)}
                                                            className={cn('rounded-2xl border-2 p-0.5', flower === index ? 'border-page-title' : 'border-transparent')}
                                                        >
                                                            <FlowerTile flower={index} size={flowerSize} />
                                                        </button>
                                                    ))}
                                                </div>
                                                <Hint>{t(`${names[flower]}. Ze staat drie dagen bij het nieuwste gebouw.`, `${names[flower]}. It stays by the newest building for three days.`)}</Hint>
                                            </>
                                        ) : (
                                            <>
                                                <DrawingBoard value={drawing} onChange={setDrawing} width={Math.min(formWidth, 360)} bare />
                                                <Hint>
                                                    {t(
                                                        `Het muurtje met je tekening staat een week bij het nieuwste gebouw. Iedereen die bij ${island.name} op bezoek komt, ziet wat erop staat.`,
                                                        `The little wall with your drawing stays by the newest building for a week. Everyone who visits ${island.name} can see what is on it.`,
                                                    )}
                                                </Hint>
                                            </>
                                        )}
                                        <button type="button" className="vtk-button vtk-button-primary justify-self-start" disabled={busy} onClick={leave}>
                                            {kind === 'bloem'
                                                ? t('Bloem neerzetten', 'Leave a flower')
                                                : kind === 'tekening'
                                                  ? t('Tekening achterlaten', 'Leave the drawing')
                                                  : t('Briefje ophangen', 'Leave the note')}
                                        </button>
                                    </>
                                )}
                            </div>
                        </Card>

                        {island.notes.length > 0 ? (
                            <>
                                <SectionHeading>{t('Wat er al ligt', 'Already here')}</SectionHeading>
                                <ul className="vtk-list">
                                    {island.notes.map((note) => {
                                        const built = island.builds.find((build) => build.id === note.buildId);
                                        return <NoteRow key={note.id} note={note} building={built ? buildingName(built.building) : null} />;
                                    })}
                                </ul>
                            </>
                        ) : null}
                    </>
                }
            >
                {/* A click opens the island over the whole window, to zoom in and look around. */}
                <button
                    type="button"
                    aria-label={t('Opent het eiland over het hele scherm', 'Opens the island full screen')}
                    onClick={() => setZoomed(true)}
                    className="relative flex cursor-zoom-in justify-center rounded-panel p-3"
                    style={{ background: islandSky(dusk) }}
                >
                    <div ref={frame} className="w-full max-w-[760px]">
                        {renderIsland(width)}
                    </div>
                    <span className="pointer-events-none absolute top-2 right-2 flex size-8 items-center justify-center rounded-full bg-surface">
                        <Maximize2 className="size-4 text-page-title" aria-hidden="true" />
                    </span>
                </button>
                {island.builds.length === 0 ? <Hint>{t(`${island.name} bouwde nog niets.`, `${island.name} has not built anything yet.`)}</Hint> : null}

                {ruins
                    .filter((build) => build.ruin.canHelp)
                    .slice(0, 3)
                    .map((build) => (
                        <Card key={build.id}>
                            <VisitRuin groupId={groupId} userId={userId} build={build} you={you} onTaken={onTaken} />
                        </Card>
                    ))}

                {landmark ? (
                    <Card className="flex items-center gap-3">
                        <LandmarkImage landmark={landmark} look={{ theme: themeToday(island.theme), night: false }} width={84} crane />
                        <div className="grid min-w-0 flex-1 gap-1">
                            <span className="text-small text-fg-muted">{t(`${island.name} bouwt aan`, `${island.name} is building`)}</span>
                            <span className="text-body font-semibold text-fg">{buildingName(landmark.key)}</span>
                            <span className="text-body text-fg-secondary">{landmarkLine(landmark)}</span>
                            <ProgressBar share={landmarkProgress(landmark)} />
                        </div>
                    </Card>
                ) : null}
            </Columns>

            {zoomed ? (
                <IslandViewer
                    title={t(`Bij ${island.name}`, `At ${island.name}'s`)}
                    dusk={dusk}
                    island={(islandWidth) => renderIsland(islandWidth, setPicked)}
                    tappable={ruins.length > 0}
                    footer={
                        pickedRuin ? (
                            <div className="vtk-panel mx-auto w-full max-w-md p-4 shadow-dialog">
                                <VisitRuin groupId={groupId} userId={userId} build={pickedRuin} you={you} onTaken={onTaken} onClose={() => setPicked(null)} />
                            </div>
                        ) : null
                    }
                    onClose={() => {
                        setZoomed(false);
                        setPicked(null);
                    }}
                />
            ) : null}
        </div>
    );
}
