'use client';

import { Dialog as HeadlessDialog, DialogBackdrop, DialogPanel, DialogTitle } from '@headlessui/react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import { fetchStudyShop, messageFor, updateStudyShop } from './api';
import { Pixel } from './Art';
import { Fireworks, useOwnShow } from './Fireworks';
import { useClock, useReducedMotion, useWidth } from './Island';
import { useFigureImage } from './lib/avatar/render';
import { t } from './lib/lang';
import { useNewYear } from './lib/nieuwjaar';
import { PIXEL } from './lib/pixel';
import { STUDY_AVATAR_FIGURE, STUDY_LOOK_DEFAULT, STUDY_NEW_YEAR_HAT, type AppStudyLook, type AppStudyShop } from './lib/vtkContract';

/**
 * Whoever was studying at midnight on 1 January gets a hat (28 December 2026). vtk.be decides who (`gift`
 * in the overview); this shows it once, on your own figure in the snow under the fireworks, and puts it on
 * with one click. Whoever has no figure yet sees the ordinary one, and has one after that click. Ported
 * from `BlokNieuwjaar.tsx` in vtk-app: not over the first half minute of the fireworks, and never over
 * another window. Closed without choosing: it is there again next time, for two months.
 */
type Gift = { item: string; year: number };

const HAT = `head.${STUDY_NEW_YEAR_HAT}`;
const AFTER_MIDNIGHT = 25_000;
const SETTLE = 700;

export function NewYearGift({ gift, quiet, onChange }: { gift: Gift | undefined; /** Nothing else stands open. */ quiet: boolean; onChange: () => void }) {
    const newYear = useNewYear();
    const router = useRouter();
    const [open, setOpen] = useState<(Gift & { rehearsal: boolean; start: number }) | null>(null);
    // What you just closed stays closed, also while the overview still carries it.
    const closed = useRef('');

    const rehearsal = newYear.rehearsal && newYear.phase === 'show';
    const item = rehearsal ? HAT : gift?.item;
    const year = rehearsal ? newYear.year : gift?.year;
    const show = newYear.phase === 'show' ? newYear.at - newYear.offset : 0;
    const ready = quiet && newYear.phase !== 'soon' && item === HAT && year !== undefined;

    useEffect(() => {
        if (!ready || open) return;
        const key = `${item}:${year}:${rehearsal ? newYear.at : ''}`;
        if (closed.current === key) return;
        let timer = 0;
        const look = () => {
            // Someone choosing a course or a building is not interrupted.
            if (document.querySelector('[role="dialog"]')) {
                timer = window.setTimeout(look, 2000);
                return;
            }
            closed.current = key;
            setOpen({ item, year, rehearsal, start: Date.now() });
        };
        timer = window.setTimeout(look, Math.max(SETTLE, show + AFTER_MIDNIGHT - Date.now()));
        return () => window.clearTimeout(timer);
    }, [ready, open, item, year, rehearsal, newYear.at, show]);

    if (!open) return null;
    const close = () => {
        setOpen(null);
        if (!open.rehearsal) onChange();
    };
    return (
        <Moment
            gift={open}
            onClose={close}
            onFigure={() => {
                close();
                router.push('/blokken/figuur');
            }}
        />
    );
}

/** How high the scene is (the sky, the figure, and the snow): lower on a small phone, so the buttons stay in view. */
const sceneHeight = () => Math.min(380, Math.max(270, window.innerHeight - 270));
/** On a phone on its side the text and the buttons stand next to the scene: below it there was no height left. */
const isBeside = () => window.innerHeight < 480 && window.innerWidth > window.innerHeight;
const GROUND = 46;
const TREES = [
    [-176, 40],
    [-150, 60],
    [-119, 44],
    [112, 46],
    [142, 64],
    [172, 42],
];

function Moment({ gift, onClose, onFigure }: { gift: Gift & { rehearsal: boolean; start: number }; onClose: () => void; onFigure: () => void }) {
    const { showToast } = useToast();
    const still = useReducedMotion();
    const clock = useClock(!still);
    const [sceneRef, width] = useWidth<HTMLDivElement>(0);
    const [beside] = useState(isBeside);
    const [scene] = useState(() => (beside ? window.innerHeight - 32 : sceneHeight()));
    // It starts bursting when this opens, and once more when you put the hat on.
    const [start, setStart] = useState(gift.start);
    const moment = useOwnShow(gift.year, start);

    const [shop, setShop] = useState<AppStudyShop | null>(null);
    const [asked, setAsked] = useState(false);
    const [busy, setBusy] = useState(false);
    const [worn, setWorn] = useState(false);
    useEffect(() => {
        let live = true;
        fetchStudyShop()
            .then((next) => live && setShop(next))
            .catch(() => undefined)
            .finally(() => live && setAsked(true));
        return () => {
            live = false;
        };
    }, []);

    const own = shop?.look ?? null;
    // The hat is already on: that way you see what you get.
    const look: AppStudyLook | null = asked ? { ...(own ?? STUDY_LOOK_DEFAULT), head: STUDY_NEW_YEAR_HAT } : null;
    const image = useFigureImage(look, 'figuur', 4, 0, true);
    const figure = useRef<HTMLDivElement>(null);

    const answer = async (wear: boolean) => {
        if (busy) return;
        setBusy(true);
        try {
            if (!gift.rehearsal) await updateStudyShop({ gift: gift.item, wear });
        } catch (error) {
            setBusy(false);
            // "Not now" always works: if vtk.be does not know it, it is there again next time.
            if (!wear) return onClose();
            showToast(messageFor(error), 'error');
            return;
        }
        setBusy(false);
        if (!wear) return onClose();
        setWorn(true);
        if (still) return;
        setStart(Date.now());
        figure.current?.animate(
            [{ transform: 'translateY(0)' }, { transform: 'translateY(-26px)', easing: 'ease-in' }, { transform: 'translateY(0)' }, { transform: 'translateY(-7px)' }, { transform: 'translateY(0)' }],
            { duration: 620, easing: 'ease-out' },
        );
    };

    const line = !worn
        ? t('Dit hoedje kan je niet kopen. Je krijgt het enkel door om middernacht te blokken.', 'You can’t buy this hat. You only get it by studying at midnight.')
        : shop && !own
          ? t('Dit is nu je figuur. Hoe die eruitziet, kies je zelf.', 'This is your character now. You choose what it looks like.')
          : shop?.avatar === STUDY_AVATAR_FIGURE
            ? t('Iedereen in je groep ziet het.', 'Everyone in your group can see it.')
            : t('Je ziet het op je eiland en op de groepsfoto.', 'You’ll see it on your island and in the group photo.');

    return (
        <HeadlessDialog open onClose={() => (worn ? onClose() : void answer(false))} className="relative z-50">
            <DialogBackdrop transition className="fixed inset-0 bg-neutral-900/50 transition-opacity duration-300 data-closed:opacity-0" />
            <div className="fixed inset-0 overflow-y-auto">
                <div className="flex min-h-full items-center justify-center p-4">
                    <DialogPanel
                        transition
                        className={cn(beside ? 'flex max-w-3xl items-center' : 'max-w-md', 'w-full overflow-hidden rounded-panel border border-border bg-surface text-center shadow-dialog transition duration-300 data-closed:scale-95 data-closed:opacity-0')}
                    >
                        <div ref={sceneRef} className={cn('relative overflow-hidden', beside && 'w-1/2 shrink-0')} style={{ height: scene, background: PIXEL.navy }}>
                            {width > 0 ? (
                                <>
                                    <Fireworks
                                        moment={moment}
                                        clock={clock}
                                        width={width}
                                        sky={scene * 0.42}
                                        floor={scene - GROUND}
                                        pixel={width / 200}
                                        still={still}
                                        zIndex={0}
                                    />
                                    <Hill width={width} />
                                </>
                            ) : null}
                            {image ? (
                                <div ref={figure} className="absolute inset-x-0 flex justify-center" style={{ bottom: GROUND - 18 }}>
                                    <Pixel
                                        src={image.uri}
                                        alt={t('Je figuur met de vuurwerkhoed', 'Your character with the firework hat')}
                                        style={{ width: image.w * 2, height: image.h * 2 }}
                                    />
                                </div>
                            ) : null}
                        </div>
                        <div className={cn('grid gap-2 px-6', beside ? 'flex-1 py-4' : 'pt-3 pb-6')}>
                            <DialogTitle className="m-0 text-title font-bold text-page-title">
                                {worn ? t('Gelukkig nieuwjaar', 'Happy new year') : t(`Je blokte ${gift.year} in`, `You studied into ${gift.year}`)}
                            </DialogTitle>
                            <p className="m-0 text-body text-fg-secondary">{line}</p>
                            <div className="mt-3 flex justify-center gap-3">
                                {worn ? (
                                    <>
                                        {shop && !own ? (
                                            <button type="button" className="vtk-button h-11! flex-1 rounded-full!" onClick={onFigure}>
                                                {t('Pas je figuur aan', 'Change your character')}
                                            </button>
                                        ) : null}
                                        <button type="button" className="vtk-button vtk-button-primary h-11! flex-1 rounded-full!" onClick={onClose}>
                                            {t('Klaar', 'Done')}
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <button type="button" className="vtk-button h-11! flex-1 rounded-full!" disabled={busy} onClick={() => void answer(false)}>
                                            {t('Nu niet', 'Not now')}
                                        </button>
                                        <button type="button" className="vtk-button vtk-button-primary h-11! flex-1 rounded-full!" disabled={busy || !asked} onClick={() => void answer(true)}>
                                            {t('Zet het op', 'Put it on')}
                                        </button>
                                    </>
                                )}
                            </div>
                        </div>
                    </DialogPanel>
                </div>
            </div>
        </HeadlessDialog>
    );
}

/** A snowy hill with a few firs behind it, in the colour of the card (in the dark theme that is a dark hill), as on the site in vtk-app (`KerstHeuvel`). */
function Hill({ width }: { width: number }) {
    const middle = width / 2;
    const top = 74;
    const height = top + GROUND;
    const tree = ([x, tall]: number[]) => {
        const at = middle + x;
        const foot = top + 34 * ((2 * at) / width - 1) ** 2 + 6;
        const half = tall / 4;
        const point = (dx: number, up: number) => `${(at + dx * half).toFixed(1)} ${(foot - up * tall).toFixed(1)}`;
        const side = [
            [0.64, 0.62],
            [0.36, 0.62],
            [0.84, 0.3],
            [0.48, 0.3],
            [1.1, 0],
        ];
        return `M${[point(0, 1), ...side.map(([dx, up]) => point(dx, up)), ...[...side].reverse().map(([dx, up]) => point(-dx, up))].join('L')}Z`;
    };
    return (
        <svg aria-hidden="true" className="absolute bottom-0 left-0" width={width} height={height}>
            <path d={TREES.map(tree).join('')} style={{ fill: `color-mix(in srgb, white 62%, ${PIXEL.navy})` }} />
            <path
                d={`M0 ${top + 34}C${width * 0.155} ${top + 10} ${width * 0.315} ${top} ${middle} ${top}S${width * 0.845} ${top + 10} ${width} ${top + 34}V${height}H0Z`}
                style={{ fill: 'var(--color-surface)' }}
            />
        </svg>
    );
}
