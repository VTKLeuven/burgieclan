'use client';

import { Maximize2, UserRound } from 'lucide-react';
import { useState } from 'react';
import { Pixel } from './Art';
import { IslandViewer } from './IslandViewer';
import { drawingUri } from './lib/avatar/drawing';
import { useFigureImage, useGroupPhoto, type GroupPhoto } from './lib/avatar/render';
import { t } from './lib/lang';
import { PIXEL } from './lib/pixel';
import type { AppStudyLook } from './lib/vtkContract';

/**
 * Your figure as avatar: head and shoulders straight from the front, on a pastel tile like the other
 * avatars. While the picture is drawn, the tile is already there. Ported from `Figuur.tsx` in vtk-app;
 * the figure itself is drawn in the browser by the same code as in the app (`lib/avatar/`).
 */
export function FigurePortrait({ look, size, label }: { look: AppStudyLook; size: number; label?: string }) {
    const image = useFigureImage(look, 'portret', 4);
    return (
        <span
            role={label ? 'img' : undefined}
            aria-label={label}
            className="inline-flex shrink-0 justify-center overflow-hidden"
            style={{ width: size, height: size, borderRadius: size * 0.28, background: PIXEL.tiles.sky }}
        >
            {image ? <Pixel src={image.uri} style={{ width: size * 0.92, height: (size * 0.92 * image.h) / image.w, marginTop: size * 0.08 }} /> : null}
        </span>
    );
}

/** A drawn avatar of 20 by 20 pixels. */
export function DrawingImage({ drawing, size, label }: { drawing: string; size: number; label?: string }) {
    const uri = drawingUri(drawing, size > 60 ? 12 : 6);
    const shape = { width: size, height: size, borderRadius: size * 0.28 };
    if (!uri) return <span className="block shrink-0 bg-surface-muted" style={shape} />;
    return <Pixel src={uri} alt={label ?? t('Getekende avatar', 'Drawn avatar')} className="shrink-0 bg-surface-muted" style={shape} />;
}

type PhotoMember = { userId: string; name: string; look?: AppStudyLook | null };

/** Everyone with a figure, in a fixed order: so the photo does not jump. */
function withFigure(members: PhotoMember[]) {
    return members
        .filter((member): member is PhotoMember & { look: AppStudyLook } => Boolean(member.look))
        .sort((a, b) => a.userId.localeCompare(b.userId))
        .map((member) => ({ id: member.userId, name: member.name, look: member.look }));
}

/** How sharp the photo is drawn: in the card, and over the whole window to zoom in. */
const INLINE_SCALE = 3;
const zoomScale = (count: number) => (count > 30 ? 4 : 6);
/** How many pixels per pixel of the drawing a panorama gets in the card: a head about 25 wide. */
const WIDE_FACTOR = 1.75;

function Photo({ photo, width, onPick }: { photo: GroupPhoto; width: number; onPick?: (id: string) => void }) {
    const factor = width / photo.w;
    return (
        <div className="relative" style={{ width, height: photo.h * factor }}>
            <Pixel src={photo.uri} className="absolute inset-0" style={{ width: '100%', height: '100%' }} />
            {onPick
                ? photo.people.map((person) => (
                      <button
                          key={person.id}
                          type="button"
                          aria-label={t('Wie is dit?', 'Who is this?')}
                          onClick={() => onPick(person.id)}
                          className="absolute cursor-pointer"
                          style={{
                              left: (person.x + person.w * 0.25) * factor,
                              top: person.y * factor,
                              width: person.w * 0.5 * factor,
                              height: person.h * 0.45 * factor,
                          }}
                      />
                  ))
                : null}
        </div>
    );
}

/**
 * The group photo: everyone in the group with a figure, together in front of Arenberg Castle. A click
 * opens it over the whole window to zoom in, and there a click on someone says who it is.
 */
export function GroupPhotoCard({
    title,
    members,
    total,
    width,
    onMake,
}: {
    title: string;
    members: PhotoMember[];
    /** How many people are in the group, also without a figure. */
    total: number;
    /** The width inside the card. */
    width: number;
    /** Whoever has no figure yet can make one here. */
    onMake?: () => void;
}) {
    const [zoomed, setZoomed] = useState(false);
    const [picked, setPicked] = useState<string | null>(null);
    const people = withFigure(members);
    const photo = useGroupPhoto(people, INLINE_SCALE);
    const big = useGroupPhoto(zoomed ? people : [], zoomScale(people.length));
    const name = people.find((person) => person.id === picked)?.name;

    if (people.length === 0) {
        return onMake ? (
            <button type="button" onClick={onMake} className="vtk-panel flex items-center gap-3 p-4 text-left hover:bg-surface-hover">
                <UserRound className="size-5 shrink-0 text-page-title" aria-hidden="true" />
                <span className="text-body text-fg">
                    {t('Nog niemand heeft een figuur. Maak de jouwe, en dan sta je hier op de groepsfoto.', 'Nobody has a figure yet. Make yours and you will be in the group photo.')}
                </span>
            </button>
        ) : null;
    }

    return (
        <div className="vtk-panel grid gap-2 p-4">
            <button
                type="button"
                aria-label={t(`Groepsfoto van ${title}, opent over het hele scherm`, `Group photo of ${title}, opens full screen`)}
                onClick={() => setZoomed(true)}
                className="relative cursor-zoom-in overflow-hidden rounded-card"
                style={{ width }}
            >
                {photo?.wide ? (
                    <div className="overflow-x-auto" style={{ width }} onClick={(event) => event.stopPropagation()}>
                        <Photo photo={photo} width={photo.w * WIDE_FACTOR} />
                    </div>
                ) : photo ? (
                    <Photo photo={photo} width={width} />
                ) : (
                    <div className="flex items-center justify-center" style={{ height: width * 0.55, background: PIXEL.tiles.sky }}>
                        <span className="text-small text-fg-muted">{t('De foto wordt genomen...', 'Taking the photo...')}</span>
                    </div>
                )}
                <span className="pointer-events-none absolute top-2 right-2 flex size-8 items-center justify-center rounded-full bg-surface">
                    <Maximize2 className="size-4 text-page-title" aria-hidden="true" />
                </span>
            </button>
            {photo?.wide ? (
                <button type="button" onClick={() => setZoomed(true)} className="justify-self-start text-small font-semibold text-page-title underline">
                    {t('Over het hele scherm', 'Full screen')}
                </button>
            ) : null}
            <p className="m-0 text-small text-fg-muted">
                {people.length === total
                    ? t('Iedereen staat erop.', 'Everyone is in the photo.')
                    : t(`${people.length} van de ${total} hebben een figuur.`, `${people.length} of ${total} have a figure.`)}
                {photo?.wide ? t(' Scroll opzij om iedereen te zien.', ' Scroll sideways to see everyone.') : ''}
            </p>
            {onMake ? (
                <button type="button" onClick={onMake} className="justify-self-start text-small font-semibold text-page-title underline">
                    {t('Maak je figuur om erbij te staan', 'Make your figure to join them')}
                </button>
            ) : null}
            {zoomed ? (
                <IslandViewer
                    title={title}
                    night={false}
                    tappable={false}
                    island={(viewWidth) => (big ? <Photo photo={big} width={viewWidth} onPick={setPicked} /> : photo ? <Photo photo={photo} width={viewWidth} onPick={setPicked} /> : null)}
                    footer={
                        name ? (
                            <div className="mx-auto w-fit rounded-full bg-surface px-5 py-2 shadow-dialog">
                                <span className="text-body font-semibold text-fg">{name}</span>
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
