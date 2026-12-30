'use client';

import Link from '@/components/ui/Link';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import { ChevronRight, Pencil, UserRound } from 'lucide-react';
import { useState } from 'react';
import { fetchStudyShop, messageFor, updateStudyShop, useBlokResource } from './api';
import { AvatarImage, BuildingImage, Card, CardTitle, Coins, Hint, SectionHeading, Segments } from './Art';
import { useBlokken } from './BlokkenShell';
import { DrawingImage, FigurePortrait } from './Figure';
import { shopErrorText } from './groups';
import { Island } from './Island';
import { PENCIL, isBlank } from './lib/avatar/drawing';
import { AVATARS, EARNED_HOW } from './lib/avatars';
import { THEME_NAMES, buildingName, minutesOf } from './lib/buildings';
import { formatSpan, t } from './lib/lang';
import {
    STUDY_AVATAR_DRAWN,
    STUDY_AVATARS,
    STUDY_AVATAR_VARIANT_PRICE,
    STUDY_COIN_MINUTES,
    STUDY_DRAWING_PRICE,
    STUDY_EARNED_AVATARS,
    STUDY_THEMES,
    studyAvatarBase,
    studyAvatarVariants,
    type AppStudyShop,
    type AppStudyShopInput,
} from './lib/vtkContract';

type Tab = 'burgie' | 'dieren' | 'varia' | 'verdiend' | 'themas';

/** Every avatar in the shop: what you buy, and what you earn. An earned one you do not buy; a hidden one only shows once you have it. */
type ShopAvatar = { key: string; shelf: string; price: number; earned: boolean };
const BOUGHT: ShopAvatar[] = STUDY_AVATARS.map((entry) => ({ ...entry, earned: false }));
function shelfOf(shop: AppStudyShop): ShopAvatar[] {
    const earned = STUDY_EARNED_AVATARS.filter((entry) => !('hidden' in entry) || shop.owned.includes(`avatar:${entry.key}`)).map((entry) => ({
        key: entry.key,
        shelf: 'verdiend',
        price: 0,
        earned: true,
    }));
    return [...BOUGHT, ...earned];
}

/** What a theme card shows: a piece of island in that theme. */
const PREVIEW = ['park', 'kasteel', 'bos', 'alma3'].map((building) => ({ key: building, building, progress: 1 }));

/** On the tile of the drawing board: the drawing you wear, otherwise your first with something on it, otherwise a pencil. */
export function shownDrawing(shop: AppStudyShop): string {
    const drawings = (shop.drawings ?? []).map((drawing) => (drawing && !isBlank(drawing) ? drawing : null));
    if (shop.avatar === STUDY_AVATAR_DRAWN && drawings[shop.drawingSlot ?? 0]) return drawings[shop.drawingSlot ?? 0]!;
    return drawings.find((drawing) => drawing) ?? PENCIL;
}

/** From cheap to expensive; what costs the same stays in the order of the contract. */
function byPrice<T extends { price: number }>(items: readonly T[]): T[] {
    return [...items].sort((a, b) => a.price - b.price);
}

/**
 * The shop of Samen blokken: your figure, avatars for your group (bought, earned or drawn yourself), and
 * buildings and themes for your island. You pay only with bricks, and you earn those only by studying
 * (with the lock, in the app). Ported from `blok-winkel.tsx`.
 */
export default function ShopPage() {
    const { overview, reload: reloadOverview } = useBlokken();
    const { showToast } = useToast();
    const [tab, setTab] = useState<Tab>('burgie');
    const [picked, setPicked] = useState<string | null>(null);
    const [pickedVariant, setPickedVariant] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const resource = useBlokResource('winkel', fetchStudyShop);
    const shop = resource.data;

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
                    <p className="m-0 py-4 text-center text-body text-fg-muted">{t('Winkel ophalen...', 'Loading shop...')}</p>
                )}
            </Card>
        );
    }

    /** Buy and put it on at once. */
    const run = async (steps: AppStudyShopInput[]) => {
        setBusy(true);
        try {
            for (const step of steps) resource.set(await updateStudyShop(step));
            // The balance, the avatar and the theme on the other pages.
            void reloadOverview();
        } catch (error) {
            showToast(shopErrorText(error), 'error');
        } finally {
            setBusy(false);
        }
    };

    const names = AVATARS();
    const themes = THEME_NAMES();
    const earnedHow = EARNED_HOW();
    const all = shelfOf(shop);
    // What you wear can be another drawing of an avatar (`panda.bamboe`); the tile is that of the avatar itself.
    const wornBase = shop.avatar ? studyAvatarBase(shop.avatar) : null;
    const avatar = picked ?? wornBase ?? STUDY_AVATARS[0].key;
    const item = all.find((entry) => entry.key === avatar) ?? all[0];
    const variants = studyAvatarVariants(item.key);
    const shown = pickedVariant && variants.includes(pickedVariant) ? pickedVariant : wornBase === item.key && shop.avatar ? shop.avatar : item.key;
    const owned = shop.owned.includes(`avatar:${item.key}`);
    const drawnOwned = shop.owned.includes(`avatar:${STUDY_AVATAR_DRAWN}`);
    const wearing = shop.avatar === shown;
    // Another style is bought apart, and only once you have the regular one.
    const style = shown !== item.key;
    const shownOwned = shop.owned.includes(`avatar:${shown}`);
    const shownPrice = style ? STUDY_AVATAR_VARIANT_PRICE : item.price;
    const needsBase = style && !owned;
    // Your photo of vtk.be, as your groups show it when you wear nothing else.
    const photo = overview.groups.flatMap((group) => group.members).find((member) => member.isYou && member.avatarUrl)?.avatarUrl ?? null;

    return (
        <div className="grid gap-4">
            <div className="flex items-center gap-3">
                <Coins amount={shop.coins} size={36} />
                <Hint className="flex-1">
                    {t(
                        `1 baksteen per ${STUDY_COIN_MINUTES} minuten met je apps op slot, in de VTK-app of in Blokken voor Mac, Windows en Linux.`,
                        `1 brick per ${STUDY_COIN_MINUTES} minutes with your apps locked, in the VTK app or in Blokken for Mac, Windows and Linux.`,
                    )}
                </Hint>
            </div>
            {/* On a wide screen what you picked stands beside the shelves and stays in view; elsewhere above them. */}
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start 2xl:grid-cols-[minmax(0,1fr)_380px]">
                <div className="grid grid-cols-1 gap-4 xl:sticky xl:top-4 xl:col-start-2 xl:row-start-1">
                        <Link href="/blokken/figuur" className="vtk-list-row vtk-list-row-hover vtk-panel">
                            {shop.look ? (
                                <FigurePortrait look={shop.look} size={56} />
                            ) : (
                                <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-surface-muted">
                                    <UserRound className="size-6 text-page-title" aria-hidden="true" />
                                </span>
                            )}
                            <span className="grid min-w-0 flex-1">
                                <span className="text-body font-semibold text-fg">{t('Je figuur', 'Your figure')}</span>
                                <span className="text-small text-fg-muted">
                                    {shop.look
                                        ? t('Kapsel, kleren en wat bij je richting hoort.', 'Hair, clothes and what fits your programme.')
                                        : t('Maak jezelf als blokjesfiguur, voor je groep en de groepsfoto.', 'Make yourself as a block figure, for your group and the group photo.')}
                                </span>
                            </span>
                            <ChevronRight className="size-5 text-fg-muted" aria-hidden="true" />
                        </Link>
                        {/* Whoever wears an avatar, figure or drawing puts their photo of vtk.be back here. Before, that was only
                            possible by clicking the avatar you wear once more, and nobody found that. */}
                        {shop.avatar !== null ? (
                            <Card className="flex items-start gap-3">
                                {photo ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={photo} alt="" className="size-14 shrink-0 rounded-2xl bg-surface-muted object-cover" />
                                ) : (
                                    <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-surface-muted">
                                        <UserRound className="size-6 text-page-title" aria-hidden="true" />
                                    </span>
                                )}
                                <div className="grid min-w-0 flex-1 justify-items-start gap-1">
                                    <CardTitle>{t('Je foto', 'Your photo')}</CardTitle>
                                    <Hint>
                                        {t(
                                            'In je groep staat nu je avatar. Je kan altijd terug naar je foto van vtk.be.',
                                            'Your group now shows your avatar. You can always go back to your vtk.be photo.',
                                        )}
                                    </Hint>
                                    <button type="button" className="vtk-button mt-1" disabled={busy} onClick={() => void run([{ avatar: null }])}>
                                        {t('Mijn foto terugzetten', 'Use my photo again')}
                                    </button>
                                </div>
                            </Card>
                        ) : null}
                        {tab === 'themas' ? null : (
                            <Card className="grid gap-3">
                                <div className="flex items-center gap-4">
                                    <AvatarImage avatar={shown} size={72} />
                                    <div className="min-w-0 flex-1">
                                        <CardTitle>{names[shown]?.name ?? shown}</CardTitle>
                                        <Hint>
                                            {variants.length > 1
                                                ? t(
                                                      `Er zijn nog ${variants.length - 1} andere stijlen, elk voor ${STUDY_AVATAR_VARIANT_PRICE} bakstenen.`,
                                                      `There are ${variants.length - 1} other styles, ${STUDY_AVATAR_VARIANT_PRICE} bricks each.`,
                                                  )
                                                : t('Komt in je groep in de plaats van je profielfoto.', 'Replaces your profile photo in your group.')}
                                        </Hint>
                                    </div>
                                </div>
                                {variants.length > 1 ? (
                                    <div role="radiogroup" className={cn('grid gap-2.5', variants.length > 3 ? 'grid-cols-4' : 'grid-cols-3')}>
                                        {variants.map((variant) => (
                                            <button
                                                key={variant}
                                                type="button"
                                                role="radio"
                                                aria-checked={variant === shown}
                                                aria-label={`${names[variant]?.name ?? variant}, ${
                                                    shop.owned.includes(`avatar:${variant}`)
                                                        ? t('van jou', 'yours')
                                                        : t(`${variant === item.key ? item.price : STUDY_AVATAR_VARIANT_PRICE} bakstenen`, `${variant === item.key ? item.price : STUDY_AVATAR_VARIANT_PRICE} bricks`)
                                                }`}
                                                title={names[variant]?.name}
                                                onClick={() => setPickedVariant(variant)}
                                                className={cn(
                                                    'flex flex-col items-center gap-1 rounded-card border-2 bg-surface p-2 transition-colors',
                                                    variant === shown ? 'border-vtk-yellow' : 'border-border hover:border-border-strong',
                                                )}
                                            >
                                                <AvatarImage avatar={variant} size={52} />
                                                {shop.avatar === variant || shop.owned.includes(`avatar:${variant}`) ? (
                                                    <span className="text-caption font-semibold text-fg-secondary">{shop.avatar === variant ? t('Aan', 'In use') : t('Van jou', 'Yours')}</span>
                                                ) : (
                                                    <Coins amount={variant === item.key ? item.price : STUDY_AVATAR_VARIANT_PRICE} size={18} />
                                                )}
                                            </button>
                                        ))}
                                    </div>
                                ) : null}
                                <button
                                    type="button"
                                    className={cn('vtk-button', !wearing && !needsBase && (owned || !item.earned) && 'vtk-button-primary')}
                                    disabled={busy || (!wearing && ((item.earned && !owned) || needsBase || (!shownOwned && shop.coins < shownPrice)))}
                                    onClick={() => void run(wearing ? [{ avatar: null }] : shownOwned ? [{ avatar: shown }] : [{ buy: `avatar:${shown}` }, { avatar: shown }])}
                                >
                                    {item.earned && !owned
                                        ? (earnedHow[item.key] ?? t('Nog niet verdiend', 'Not earned yet'))
                                        : needsBase && !wearing
                                          ? t('Koop eerst de gewone', 'Buy the regular one first')
                                          : buyLabel(shop.coins, shownPrice, shownOwned, wearing, t('Aandoen', 'Use'), t('Mijn foto terugzetten', 'Use my photo again'))}
                                </button>
                            </Card>
                        )}
                </div>
                <div className="grid grid-cols-1 gap-4 xl:col-start-1 xl:row-start-1">
                <Segments
                    label={t('Winkel', 'Shop')}
                    value={tab}
                    options={[
                        { value: 'burgie', label: 'Burgie' },
                        { value: 'dieren', label: t('Dieren', 'Animals') },
                        { value: 'varia', label: t('Varia', 'Other') },
                        { value: 'verdiend', label: t('Verdiend', 'Earned') },
                        { value: 'themas', label: t('Eiland', 'Island') },
                    ]}
                    onChange={setTab}
                />

                {tab === 'themas' ? (
                    <>
                        {(shop.buildings ?? []).length > 0 ? (
                            <>
                                <SectionHeading>{t('Gebouwen', 'Buildings')}</SectionHeading>
                                <Hint>{t('Deze gebouwen ontgrendel je eerst; daarna bouw je ze zo vaak je wil.', 'Unlock these buildings first; after that, build them as often as you like.')}</Hint>
                                {byPrice(shop.buildings ?? []).map((building) => {
                                    const has = shop.owned.includes(`building:${building.key}`);
                                    return (
                                        <Card key={building.key} className="flex items-center gap-4">
                                            <BuildingImage building={building.key} width={96} />
                                            <div className="grid flex-1 justify-items-start gap-1">
                                                <CardTitle>{buildingName(building.key)}</CardTitle>
                                                <Hint>{formatSpan(minutesOf(building.key) * 60)}</Hint>
                                                <button
                                                    type="button"
                                                    className={cn('vtk-button mt-1', !has && 'vtk-button-primary')}
                                                    disabled={busy || has || shop.coins < building.price}
                                                    onClick={() => void run([{ buy: `building:${building.key}` }])}
                                                >
                                                    {has
                                                        ? t('Ontgrendeld', 'Unlocked')
                                                        : shop.coins < building.price
                                                          ? t(`Nog ${building.price - shop.coins} bakstenen te gaan`, `${building.price - shop.coins} bricks to go`)
                                                          : t(`Ontgrendelen voor ${building.price} bakstenen`, `Unlock for ${building.price} bricks`)}
                                                </button>
                                            </div>
                                        </Card>
                                    );
                                })}
                                <SectionHeading>{t("Thema's", 'Themes')}</SectionHeading>
                            </>
                        ) : null}
                        {byPrice(STUDY_THEMES).map((theme) => {
                            const has = shop.owned.includes(`theme:${theme.key}`);
                            const active = shop.theme === theme.key;
                            return (
                                <Card key={theme.key} className="flex items-center gap-4">
                                    <Island plots={PREVIEW} look={{ theme: theme.key, night: false }} width={132} label={t(`Voorbeeld van ${themes[theme.key]}`, `Preview of ${themes[theme.key]}`)} />
                                    <div className="grid flex-1 justify-items-start gap-2">
                                        <CardTitle>{themes[theme.key]}</CardTitle>
                                        <button
                                            type="button"
                                            className={cn('vtk-button', !has && 'vtk-button-primary')}
                                            disabled={busy || active || (!has && shop.coins < theme.price)}
                                            onClick={() => void run(has ? [{ theme: theme.key }] : [{ buy: `theme:${theme.key}` }, { theme: theme.key }])}
                                        >
                                            {buyLabel(shop.coins, theme.price, has, active, t('Kiezen', 'Choose'), t('Gekozen', 'Chosen'))}
                                        </button>
                                    </div>
                                </Card>
                            );
                        })}
                    </>
                ) : (
                        <div role="radiogroup" className="grid grid-cols-4 gap-2.5 sm:grid-cols-6 lg:grid-cols-8 xl:grid-cols-6 2xl:grid-cols-8">
                            {byPrice(all.filter((entry) => entry.shelf === tab)).map((entry) => {
                                const has = shop.owned.includes(`avatar:${entry.key}`);
                                const active = entry.key === item.key;
                                return (
                                    <button
                                        key={entry.key}
                                        type="button"
                                        role="radio"
                                        aria-checked={active}
                                        aria-label={`${names[entry.key]?.name ?? entry.key}, ${
                                            has ? t('van jou', 'yours') : entry.earned ? t('nog niet verdiend', 'not earned yet') : t(`${entry.price} bakstenen`, `${entry.price} bricks`)
                                        }`}
                                        title={names[entry.key]?.name}
                                        onClick={() => setPicked(entry.key)}
                                        className={cn(
                                            'flex flex-col items-center gap-1.5 rounded-card border-2 bg-surface p-2 transition-colors',
                                            active ? 'border-vtk-yellow' : 'border-border hover:border-border-strong',
                                        )}
                                    >
                                        <span className={cn('block', entry.earned && !has && 'opacity-35 grayscale')}>
                                            <AvatarImage avatar={wornBase === entry.key && shop.avatar ? shop.avatar : entry.key} size={56} />
                                        </span>
                                        {has ? (
                                            <span className="text-caption font-semibold text-fg-secondary">{wornBase === entry.key ? t('Aan', 'In use') : t('Van jou', 'Yours')}</span>
                                        ) : entry.earned ? (
                                            <span className="text-caption font-semibold text-fg-secondary">{t('Verdienen', 'Earn it')}</span>
                                        ) : (
                                            <Coins amount={entry.price} size={20} />
                                        )}
                                    </button>
                                );
                            })}
                            {tab === 'burgie' ? (
                                // Your own drawing, as the most expensive of the row; drawing opens the board at once.
                                <Link
                                    href="/blokken/tekenen"
                                    aria-label={`${t('Teken je avatar', 'Draw your avatar')}, ${drawnOwned ? t('van jou', 'yours') : t(`${STUDY_DRAWING_PRICE} bakstenen`, `${STUDY_DRAWING_PRICE} bricks`)}`}
                                    className="flex flex-col items-center gap-1.5 rounded-card border-2 border-border bg-surface p-2 transition-colors hover:border-border-strong"
                                >
                                    <span className="relative block">
                                        <DrawingImage drawing={shownDrawing(shop)} size={56} label={t('Zelf tekenen', 'Draw it yourself')} />
                                        <span className="absolute -right-1.5 -bottom-1.5 flex size-5 items-center justify-center rounded-full bg-primary text-on-primary">
                                            <Pencil className="size-3" strokeWidth={2.5} aria-hidden="true" />
                                        </span>
                                    </span>
                                    {drawnOwned ? (
                                        <span className="text-caption font-semibold text-fg-secondary">{shop.avatar === STUDY_AVATAR_DRAWN ? t('Aan', 'In use') : t('Van jou', 'Yours')}</span>
                                    ) : (
                                        <Coins amount={STUDY_DRAWING_PRICE} size={20} />
                                    )}
                                </Link>
                            ) : null}
                        </div>
                )}
                </div>
            </div>
        </div>
    );
}

function buyLabel(coins: number, price: number, owned: boolean, active: boolean, use: string, inUse: string): string {
    if (active) return inUse;
    if (owned) return use;
    if (coins < price) return t(`Nog ${price - coins} bakstenen te gaan`, `${price - coins} bricks to go`);
    return t(`Kopen voor ${price} bakstenen`, `Buy for ${price} bricks`);
}
