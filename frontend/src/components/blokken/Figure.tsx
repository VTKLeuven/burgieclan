'use client';

import { Maximize2, UserRound } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pixel } from './Art';
import { useReducedMotion } from './Island';
import { IslandViewer } from './IslandViewer';
import { drawingUri } from './lib/avatar/drawing';
import { useFigureImage, useGroupPhoto, type GroupPhoto } from './lib/avatar/render';
import './lib/groupPhoto';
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
export function DrawingImage({ drawing, size, label, radius = size * 0.28 }: { drawing: string; size: number; label?: string; radius?: number }) {
    const uri = drawingUri(drawing, size > 60 ? 12 : 6);
    const shape = { width: size, height: size, borderRadius: radius };
    if (!uri) return <span className="block shrink-0 bg-surface-muted" style={shape} />;
    return <Pixel src={uri} alt={label ?? t('Getekende avatar', 'Drawn avatar')} className="shrink-0 bg-surface-muted" style={shape} />;
}

type PhotoMember = { userId: string; name: string; look?: AppStudyLook | null; holdsHandWith?: string };

/** Everyone with a figure, in a fixed order: so the photo does not jump. */
function withFigure(members: PhotoMember[]) {
    return members
        .filter((member): member is PhotoMember & { look: AppStudyLook } => Boolean(member.look))
        .sort((a, b) => a.userId.localeCompare(b.userId))
        .map((member) => ({ id: member.userId, name: member.name, look: member.look, holdsHandWith: member.holdsHandWith }));
}

/** How sharp the photo is drawn: in the card, and over the whole window to zoom in. */
const INLINE_SCALE = 3;
const zoomScale = (count: number) => (count > 30 ? 4 : 6);
/** How many pixels per pixel of the drawing a panorama gets in the card: a head about 25 wide. */
const WIDE_FACTOR = 1.75;

/**
 * A couple in the group photo (an easter egg from the admin, December 2026): every twenty seconds a
 * pixel heart rises from their hands and fades after three. Each couple at its own moment, so they do
 * not go together. Whoever asks for less motion sees nothing. Ported from `RisingHearts` in `Figuur.tsx`.
 */
const HEART_EVERY = 20000;
const HEART_RISE = 3200;
const HEART_UP = 26;

function RisingHeart({ x, y, factor, offset }: { x: number; y: number; factor: number; offset: number }) {
    const ref = useRef<SVGSVGElement>(null);
    useEffect(() => {
        const rise = HEART_RISE / HEART_EVERY;
        const animation = ref.current?.animate(
            [
                { offset: 0, opacity: 0, transform: 'translate(0, 0)' },
                { offset: rise * 0.12, opacity: 1, transform: `translate(${2 * factor}px, ${-3 * factor}px)` },
                { offset: rise * 0.7, opacity: 1, transform: `translate(${-1 * factor}px, ${-18 * factor}px)` },
                { offset: rise, opacity: 0, transform: `translate(${-2 * factor}px, ${-HEART_UP * factor}px)` },
                { offset: 1, opacity: 0, transform: `translate(${-2 * factor}px, ${-HEART_UP * factor}px)` },
            ],
            { duration: HEART_EVERY, delay: offset, iterations: Infinity, fill: 'both' },
        );
        return () => animation?.cancel();
    }, [factor, offset]);
    return (
        <svg
            ref={ref}
            aria-hidden="true"
            viewBox="0 0 7 6"
            shapeRendering="crispEdges"
            className="pointer-events-none absolute opacity-0"
            style={{ left: (x - 3.5) * factor, top: (y - 9) * factor, width: 7 * factor, height: 6 * factor }}
        >
            <path d="M1 0h2v1h1V0h2v1h1v2H6v1H5v1H4v1H3V5H2V4H1V3H0V1h1z" fill="#E5486A" />
            <path d="M1 1h1v1H1z" fill="#FF9DB2" />
        </svg>
    );
}

function RisingHearts({ hands, factor }: { hands: GroupPhoto['hands']; factor: number }) {
    const still = useReducedMotion();
    if (still) return null;
    return hands.map((hand, i) => <RisingHeart key={`${hand.x}:${hand.y}`} x={hand.x} y={hand.y} factor={factor} offset={600 + i * 1700} />);
}

function Photo({ photo, width, onPick }: { photo: GroupPhoto; width: number; onPick?: (id: string) => void }) {
    const factor = width / photo.w;
    return (
        <div className="relative" style={{ width, height: photo.h * factor }}>
            <Pixel src={photo.uri} className="absolute inset-0" style={{ width: '100%', height: '100%' }} />
            {photo.hands.length > 0 ? <RisingHearts hands={photo.hands} factor={factor} /> : null}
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

/** The photo over the whole window, drawn sharper to zoom in; a click on someone says who it is. */
function GroupPhotoViewer({
    title,
    people,
    photo,
    total,
    onMake,
    onClose,
}: {
    title: string;
    people: ReturnType<typeof withFigure>;
    /** The photo as it is on the page, until the sharp one is there. */
    photo: GroupPhoto | null;
    total: number;
    /** Whoever has no figure yet can make one here. */
    onMake?: () => void;
    onClose: () => void;
}) {
    const [picked, setPicked] = useState<string | null>(null);
    const sharp = useGroupPhoto(people, zoomScale(people.length));
    const shown = sharp ?? photo;
    const name = people.find((person) => person.id === picked)?.name;
    const pill = 'mx-auto block w-fit rounded-full bg-surface px-5 py-2 shadow-dialog';
    return (
        <IslandViewer
            title={title}
            dusk={0}
            tappable={false}
            island={(viewWidth) => (shown ? <Photo photo={shown} width={viewWidth} onPick={setPicked} /> : null)}
            footer={
                name ? (
                    <div className={pill}>
                        <span className="text-body font-semibold text-fg">{name}</span>
                    </div>
                ) : onMake ? (
                    <button type="button" onClick={onMake} className={`${pill} text-body font-semibold text-fg hover:bg-surface-hover`}>
                        {t('Maak je figuur om erbij te staan', 'Make your figure to join them')}
                    </button>
                ) : people.length < total ? (
                    <div className={pill}>
                        <span className="text-small text-fg-muted">{t(`${people.length} van de ${total} hebben een figuur.`, `${people.length} of ${total} have a figure.`)}</span>
                    </div>
                ) : null
            }
            onClose={onClose}
        />
    );
}

/**
 * The group photo as a tile on the group's page (29 December 2026): a click opens it over the whole window
 * at once. When nobody has a figure yet, it opens making yours.
 */
export function GroupPhotoTile({
    title,
    members,
    total,
    onMake,
    children,
}: {
    title: string;
    members: PhotoMember[];
    total: number;
    onMake?: () => void;
    children: (picture: ReactNode, open: () => void) => ReactNode;
}) {
    const [zoomed, setZoomed] = useState(false);
    const people = withFigure(members);
    const photo = useGroupPhoto(people, INLINE_SCALE);
    const picture =
        people.length === 0 ? (
            <UserRound className="size-9" style={{ color: PIXEL.navy }} aria-hidden="true" />
        ) : photo ? (
            // A panorama shows its middle, so there are still faces to see.
            <Pixel src={photo.uri} className="absolute inset-0 size-full object-cover object-bottom" />
        ) : null;
    return (
        <>
            {children(picture, () => (people.length === 0 ? onMake?.() : setZoomed(true)))}
            {zoomed ? <GroupPhotoViewer title={title} people={people} photo={photo} total={total} onMake={onMake} onClose={() => setZoomed(false)} /> : null}
        </>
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
    const people = withFigure(members);
    const photo = useGroupPhoto(people, INLINE_SCALE);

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
            {zoomed ? <GroupPhotoViewer title={title} people={people} photo={photo} total={total} onClose={() => setZoomed(false)} /> : null}
        </div>
    );
}
