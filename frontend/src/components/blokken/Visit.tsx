'use client';

import { DrawingImage } from './Figure';
import { Pixel } from './Art';
import type { IslandFigure } from './Island';
import { WhoRow } from './WhoRow';
import { perLanguage, t } from './lib/lang';
import { PIXEL } from './lib/pixel';
import { figureSprite, flowerSprite, type FigureKey } from './lib/sprites';
import type { AppStudyMemberState, AppStudyNote, AppStudyNoteKind, AppStudyOverview } from './lib/vtkContract';

/**
 * On a visit: what a group member leaves on your island. A flower in front of your building, a drawing
 * on a little wall or a note at the door. One a day from the same person; what is allowed and how long it
 * stays, vtk.be decides (`lib/app-api/studyNotes.ts` there). Ported from `BlokBezoek.tsx` in vtk-app.
 */

const DAY = { theme: 'gewoon', night: false };

export const NOTE_TILES: Record<AppStudyNoteKind, string> = {
    bloem: PIXEL.tiles.rose,
    tekening: PIXEL.tiles.lilac,
    briefje: PIXEL.tiles.yellow,
};

export const NOTE_NAMES = perLanguage((): Record<AppStudyNoteKind, string> => ({
    bloem: t('Bloem', 'Flower'),
    tekening: t('Tekening', 'Drawing'),
    briefje: t('Briefje', 'Note'),
}));

/** The sixteen flowers (`STUDY_NOTE_FLOWERS`), in the order of `BLOEMEN` in `scripts/blokken/bezoek.py`. */
export const FLOWER_NAMES = perLanguage((): string[] => [
    t('Roze bloem', 'Pink flower'),
    t('Rode tulp', 'Red tulip'),
    t('Gele tulp', 'Yellow tulip'),
    t('Zonnebloem', 'Sunflower'),
    t('Madeliefje', 'Daisy'),
    t('Klaproos', 'Poppy'),
    t('Lavendel', 'Lavender'),
    t('Korenbloem', 'Cornflower'),
    t('Roos', 'Rose'),
    t('Narcis', 'Daffodil'),
    t('Viooltje', 'Pansy'),
    t('Lelie', 'Lily'),
    t('Hortensia', 'Hydrangea'),
    t('Pluisbol', 'Dandelion clock'),
    t('Cactus', 'Cactus'),
    t('Orchidee', 'Orchid'),
]);

const flowerName = (index: number | null | undefined) => FLOWER_NAMES()[index ?? 0] ?? FLOWER_NAMES()[0];

/** One of the sixteen flowers on a pastel tile. */
export function FlowerTile({ flower, size = 48 }: { flower: number; size?: number }) {
    const sprite = flowerSprite(flower, DAY);
    const fit = (size * 0.7) / Math.max(sprite.w, sprite.h);
    return (
        <span className="flex shrink-0 items-center justify-center rounded-[14px]" style={{ width: size, height: size, background: NOTE_TILES.bloem }}>
            <Pixel src={sprite.uri} style={{ width: sprite.w * fit, height: sprite.h * fit }} />
        </span>
    );
}

/** A figure on a pastel tile, so it also reads in the dark. */
export function FigureTile({ figure, size = 48, tile }: { figure: FigureKey; size?: number; tile: string }) {
    const sprite = figureSprite(figure, DAY);
    const fit = (size * 0.66) / Math.max(sprite.w, sprite.h);
    return (
        <span className="flex shrink-0 items-center justify-center rounded-[14px]" style={{ width: size, height: size, background: tile }}>
            <Pixel src={sprite.uri} style={{ width: sprite.w * fit, height: sprite.h * fit }} />
        </span>
    );
}

/**
 * What lies there, on the island: by the building it was left for, and when that is no longer there, by
 * the newest. A few by the same building stand next to each other on the pavement.
 */
export function noteFigures(notes: AppStudyNote[], plotKeys: string[]): IslandFigure[] {
    const newest = plotKeys[plotKeys.length - 1];
    if (!newest) return [];
    const used = new Map<string, number>();
    return notes.map((note) => {
        const plot = note.buildId && plotKeys.includes(note.buildId) ? note.buildId : newest;
        const slot = used.get(plot) ?? 0;
        used.set(plot, slot + 1);
        return { key: `notitie-${note.id}`, plot, figure: note.kind, spot: 'front' as const, slot, flower: note.flower ?? null };
    });
}

/** A group you and this person are both in; through it you visit. An ordinary group first, otherwise the praesidium group. */
export function sharedGroupId(overview: AppStudyOverview | null | undefined, userId: string): string | null {
    const shared = (overview?.groups ?? []).filter((entry) => entry.members.some((member) => member.userId === userId));
    return (shared.find((entry) => entry.kind !== 'praesidium') ?? shared[0])?.id ?? null;
}

function what(note: AppStudyNote, building: string | null): string {
    const where = building ? t(` bij ${building}`, ` at ${building}`) : '';
    if (note.kind === 'bloem') {
        const name = flowerName(note.flower);
        return note.flower ? t(`Een ${name.toLowerCase()}${where}.`, `A ${name.toLowerCase()}${where}.`) : t(`Een bloem${where}.`, `A flower${where}.`);
    }
    if (note.kind === 'tekening') return t(`Een tekening op een muurtje${where}.`, `A drawing on a little wall${where}.`);
    return t(`Een briefje${where}.`, `A note${where}.`);
}

/** Who left something, the way `MemberAvatar` draws them, without the state of a session. */
const asMember = (from: AppStudyNote['from']): AppStudyMemberState => ({
    ...from,
    building: null,
    studying: false,
    paused: false,
    subject: null,
    liveSeconds: null,
    startedAt: null,
    weekSeconds: 0,
    todaySeconds: 0,
    isYou: false,
});

/** The tile and the space next to it: here the text of a row starts. */
const INDENT = 60;

/** One thing someone left: who, what and where, the note itself when you may read it, and its buttons. A click on the row shows the full name. */
export function NoteRow({
    note,
    building,
    fresh = false,
    onVisit,
    onRemove,
}: {
    note: AppStudyNote;
    building: string | null;
    /** You have not seen it yet: a yellow word next to it. */
    fresh?: boolean;
    onVisit?: () => void;
    onRemove?: () => void;
}) {
    return (
        <li className="vtk-list-row flex-col items-stretch gap-1">
            <WhoRow people={[{ ...note.from, member: asMember(note.from) }]} className="gap-3" inset={INDENT}>
                {note.kind === 'bloem' && note.flower ? <FlowerTile flower={note.flower} /> : <FigureTile figure={note.kind} tile={NOTE_TILES[note.kind]} />}
                <span className="grid min-w-0 flex-1 gap-1">
                    <span className="flex items-center gap-2 text-body font-semibold text-fg">
                        {t(`${note.from.name} was op bezoek`, `${note.from.name} came by`)}
                        {fresh ? <span className="rounded-lg bg-vtk-yellow px-2 text-caption font-bold text-neutral-950">{t('Nieuw', 'New')}</span> : null}
                    </span>
                    <span className="text-body text-fg-secondary">{what(note, building)}</span>
                </span>
            </WhoRow>
            <div className="grid min-w-0 gap-1 empty:hidden" style={{ paddingLeft: INDENT }}>
                {note.text ? <q className="rounded-xl bg-surface-muted px-3 py-2 text-body text-fg">{note.text}</q> : null}
                {note.kind === 'tekening' && note.drawing ? (
                    <DrawingImage drawing={note.drawing} size={120} label={t(`Tekening van ${note.from.name}`, `Drawing by ${note.from.name}`)} />
                ) : null}
                {onVisit || onRemove ? (
                    <div className="mt-1 flex flex-wrap gap-2">
                        {onVisit ? (
                            <button type="button" className="vtk-button vtk-button-primary" onClick={onVisit}>
                                {t('Terug op bezoek', 'Visit back')}
                            </button>
                        ) : null}
                        {onRemove ? (
                            <button type="button" className="vtk-button" onClick={onRemove}>
                                {t('Weghalen', 'Remove')}
                            </button>
                        ) : null}
                    </div>
                ) : null}
            </div>
        </li>
    );
}
