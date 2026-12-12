'use client';

import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { fetchStudyShop, messageFor, updateStudyShop, useBlokResource } from './api';
import { Card, Coins, Confirm, Hint } from './Art';
import { useBlokken } from './BlokkenShell';
import { DrawingBoard } from './DrawingBoard';
import { DrawingImage } from './Figure';
import { useWidth } from './Island';
import { shopErrorText } from './groups';
import { EMPTY } from './lib/avatar/drawing';
import { t } from './lib/lang';
import { STUDY_AVATAR_DRAWN, STUDY_DRAWING_PRICE, STUDY_DRAWING_SLOTS } from './lib/vtkContract';

const KEY = `avatar:${STUDY_AVATAR_DRAWN}`;

/**
 * Drawing your own avatar: 20 by 20 pixels, like the other avatars, in their colours, in three slots side
 * by side. Drawing and saving are free, so you draw while you save up; only to wear one in place of your
 * photo you buy the drawing board (`STUDY_DRAWING_PRICE`). Ported from `tekenen.tsx` in vtk-app.
 */
export default function DrawPage() {
    const { reload: reloadOverview } = useBlokken();
    const { showToast } = useToast();
    const resource = useBlokResource('winkel', fetchStudyShop);
    const shop = resource.data;
    const [slot, setSlot] = useState<number | null>(null);
    const [drafts, setDrafts] = useState<(string | null)[]>(() => Array.from({ length: STUDY_DRAWING_SLOTS }, () => null));
    const [busy, setBusy] = useState(false);
    const [asking, setAsking] = useState<'remove' | 'buy' | null>(null);
    // Another slot (or a reset) starts undo over.
    const [sheet, setSheet] = useState(0);
    const [frame, frameWidth] = useWidth<HTMLDivElement>(360);

    if (!shop) {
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
                    <p className="m-0 py-4 text-center text-body text-fg-muted">{t('Je tekening ophalen...', 'Loading your drawing...')}</p>
                )}
            </Card>
        );
    }

    const savedAll = shop.drawings ?? [];
    const wornSlot = shop.avatar === STUDY_AVATAR_DRAWN ? (shop.drawingSlot ?? 0) : null;
    // You open on the drawing you wear.
    const current = slot ?? wornSlot ?? 0;
    const saved = savedAll[current] ?? null;
    const draft = drafts[current];
    const drawing = draft ?? saved ?? EMPTY;
    const changed = draft !== null && (drawing !== (saved ?? EMPTY) || !saved);
    const owned = shop.owned.includes(KEY);
    const wearing = wornSlot === current;
    const setDraft = (next: string | null) => setDrafts((all) => all.map((value, index) => (index === current ? next : value)));
    const pick = (index: number) => {
        setSheet((n) => n + 1);
        setSlot(index);
    };
    const short = STUDY_DRAWING_PRICE - shop.coins;

    const act = async (steps: () => Promise<void>) => {
        setBusy(true);
        try {
            await steps();
            void reloadOverview();
            return true;
        } catch (error) {
            showToast(shopErrorText(error), 'error');
            return false;
        } finally {
            setBusy(false);
        }
    };
    const save = () =>
        act(async () => {
            resource.set(await updateStudyShop({ drawing, slot: current }));
            setDraft(null);
        });
    const wear = (on: boolean) => act(async () => resource.set(await updateStudyShop(on ? { avatar: STUDY_AVATAR_DRAWN, slot: current } : { avatar: null })));
    const remove = () =>
        act(async () => {
            resource.set(await updateStudyShop({ drawing: null, slot: current }));
            setSheet((n) => n + 1);
            setDraft(null);
        }).then(() => setAsking(null));
    const buy = () =>
        act(async () => {
            if (changed || !saved) await updateStudyShop({ drawing, slot: current });
            setDraft(null);
            await updateStudyShop({ buy: KEY });
            resource.set(await updateStudyShop({ avatar: STUDY_AVATAR_DRAWN, slot: current }));
        }).then(() => setAsking(null));

    return (
        <div className="grid gap-5 pb-24 md:grid-cols-[auto_minmax(0,1fr)] md:items-start">
            <div ref={frame} className="grid w-full gap-3 md:w-[440px]">
                <div className="flex items-center justify-between gap-3">
                    <h1 className="vtk-page-title m-0">{t('Je avatar tekenen', 'Draw your avatar')}</h1>
                    <Coins amount={shop.coins} size={28} />
                </div>
                <div role="tablist" aria-label={t('Tekeningen', 'Drawings')} className="grid grid-cols-3 gap-2">
                    {Array.from({ length: STUDY_DRAWING_SLOTS }, (_, index) => {
                        const on = index === current;
                        const shown = drafts[index] ?? savedAll[index] ?? null;
                        return (
                            <button
                                key={index}
                                type="button"
                                role="tab"
                                aria-selected={on}
                                aria-label={t(`Tekening ${index + 1}`, `Drawing ${index + 1}`)}
                                onClick={() => pick(index)}
                                className={cn('flex flex-col items-center gap-1.5 rounded-2xl border-2 bg-surface p-2', on ? 'border-page-title' : 'border-border hover:border-border-strong')}
                            >
                                {shown ? (
                                    <DrawingImage drawing={shown} size={52} />
                                ) : (
                                    <span className="flex size-[52px] items-center justify-center rounded-[15px] bg-surface-muted">
                                        <Plus className="size-5 text-fg-muted" aria-hidden="true" />
                                    </span>
                                )}
                                <span className="w-full truncate text-center text-caption font-semibold text-fg-secondary">
                                    {wornSlot === index
                                        ? t('Draag je', 'Wearing')
                                        : drafts[index] !== null
                                          ? t('Niet bewaard', 'Not saved')
                                          : savedAll[index]
                                            ? t(`Tekening ${index + 1}`, `Drawing ${index + 1}`)
                                            : t('Leeg', 'Empty')}
                                </span>
                            </button>
                        );
                    })}
                </div>
                <DrawingBoard key={`${current}:${sheet}`} value={drawing} onChange={(next) => setDraft(next)} width={Math.min(frameWidth, 440)} />
            </div>

            <div className="grid gap-4 md:pt-12">
                <div className="flex items-center gap-3">
                    <DrawingImage drawing={drawing} size={56} />
                    <DrawingImage drawing={drawing} size={36} />
                    <Hint className="flex-1">{t('Zo sta je in de ranglijst van je groep.', 'This is how you appear on your group leaderboard.')}</Hint>
                </div>

                {saved && !changed ? (
                    owned ? (
                        <div className="flex items-center gap-3">
                            <p className="m-0 flex-1 text-body text-fg">
                                {wearing
                                    ? t('Je tekening staat in de ranglijst in de plaats van je foto.', 'Your drawing replaces your photo on the leaderboard.')
                                    : wornSlot !== null
                                      ? t(`In de ranglijst staat nu tekening ${wornSlot + 1}.`, `The leaderboard now shows drawing ${wornSlot + 1}.`)
                                      : t('In de ranglijst staat nu je foto of een andere avatar.', 'The leaderboard now shows your photo or another avatar.')}
                            </p>
                            <button type="button" className="vtk-button shrink-0" disabled={busy} onClick={() => void wear(!wearing)}>
                                {wearing ? t('Toon mijn foto', 'Show my photo') : t('Gebruik deze', 'Use this one')}
                            </button>
                        </div>
                    ) : (
                        <div className="flex items-center gap-3">
                            <div className="grid flex-1 gap-1">
                                <Coins amount={STUDY_DRAWING_PRICE} size={22} />
                                <Hint>
                                    {short > 0
                                        ? t(`Je tekening is bewaard. Nog ${short} bakstenen, dan kan je ze dragen.`, `Your drawing is saved. ${short} more bricks and you can wear it.`)
                                        : t('Je tekening is bewaard. Koop het tekenblad om ze te dragen.', 'Your drawing is saved. Buy the board to wear it.')}
                                </Hint>
                            </div>
                            <button type="button" className="vtk-button vtk-button-primary shrink-0" disabled={busy || short > 0} onClick={() => setAsking('buy')}>
                                {t('Kopen', 'Buy')}
                            </button>
                        </div>
                    )
                ) : null}

                {saved && !changed ? (
                    <button type="button" className="justify-self-start text-small font-semibold text-page-title underline" onClick={() => setAsking('remove')}>
                        {t('Deze tekening verwijderen', 'Delete this drawing')}
                    </button>
                ) : null}

                <Hint>
                    {owned
                        ? t(
                              `Je bewaart ${STUDY_DRAWING_SLOTS} tekeningen naast elkaar en wisselt wanneer je wil; bewaren is altijd gratis.`,
                              `You keep ${STUDY_DRAWING_SLOTS} drawings side by side and switch whenever you like; saving is always free.`,
                          )
                        : t(
                              `Tekenen en bewaren is gratis, zodat je al kan beginnen terwijl je spaart. Om ze als avatar te dragen, koop je het tekenblad voor ${STUDY_DRAWING_PRICE} bakstenen.`,
                              `Drawing and saving are free, so you can start while you save up. To wear it as your avatar, buy the board for ${STUDY_DRAWING_PRICE} bricks.`,
                          )}
                </Hint>
            </div>

            <Confirm
                open={asking === 'remove'}
                title={t('Tekening verwijderen?', 'Delete drawing?')}
                confirm={t('Verwijderen', 'Delete')}
                danger
                busy={busy}
                onConfirm={() => void remove()}
                onClose={() => setAsking(null)}
            />
            <Confirm
                open={asking === 'buy'}
                title={t('Tekenblad kopen?', 'Buy the drawing board?')}
                body={t(
                    `Voor ${STUDY_DRAWING_PRICE} bakstenen staat je tekening in de plaats van je foto. Daarna teken je zo vaak je wil.`,
                    `For ${STUDY_DRAWING_PRICE} bricks your drawing replaces your photo. After that you can redraw it as often as you like.`,
                )}
                confirm={t('Kopen', 'Buy')}
                busy={busy}
                onConfirm={() => void buy()}
                onClose={() => setAsking(null)}
            />

            {changed ? (
                <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
                    <div className="vtk-panel flex w-full max-w-xl items-center gap-4 py-3 pr-3 pl-5 shadow-dialog">
                        <div className="grid min-w-0 flex-1">
                            <span className="text-body font-semibold text-fg">{t('Gratis bewaren', 'Save for free')}</span>
                            <button
                                type="button"
                                className="justify-self-start text-small font-semibold text-page-title underline"
                                onClick={() => {
                                    setSheet((n) => n + 1);
                                    setDraft(null);
                                }}
                            >
                                {t('Terugzetten', 'Reset')}
                            </button>
                        </div>
                        <button type="button" className="vtk-button vtk-button-primary min-w-36" disabled={busy} onClick={() => void save()}>
                            {t('Bewaren', 'Save')}
                        </button>
                    </div>
                </div>
            ) : null}
        </div>
    );
}
