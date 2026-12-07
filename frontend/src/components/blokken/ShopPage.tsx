'use client';

import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import { useState } from 'react';
import { fetchStudyShop, messageFor, updateStudyShop, useBlokResource } from './api';
import { AvatarImage, Card, CardTitle, Coins, Hint, Segments } from './Art';
import { useBlokken } from './BlokkenShell';
import { shopErrorText } from './groups';
import { Island } from './Island';
import { AVATARS } from './lib/avatars';
import { THEME_NAMES } from './lib/buildings';
import { t } from './lib/lang';
import { STUDY_AVATARS, STUDY_COIN_MINUTES, STUDY_THEMES } from './lib/vtkContract';

type Tab = 'burgie' | 'dieren' | 'themas';

/** What a theme card shows: a piece of island in that theme. */
const PREVIEW = ['park', 'kasteel', 'bos', 'alma3'].map((building) => ({ key: building, building, progress: 1 }));

/**
 * The shop of Samen blokken: avatars for your group, and themes for your island. You pay only with
 * bricks, and you earn those only by studying (with the lock, in the app). Ported from `blok-winkel.tsx`.
 */
export default function ShopPage() {
    const { reload: reloadOverview } = useBlokken();
    const { showToast } = useToast();
    const [tab, setTab] = useState<Tab>('burgie');
    const [picked, setPicked] = useState<string | null>(null);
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
    const run = async (steps: Parameters<typeof updateStudyShop>[0][]) => {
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
    const avatar = picked ?? shop.avatar ?? STUDY_AVATARS[0].key;
    const item = STUDY_AVATARS.find((entry) => entry.key === avatar) ?? STUDY_AVATARS[0];
    const owned = shop.owned.includes(`avatar:${item.key}`);
    const wearing = shop.avatar === item.key;

    return (
        <div className="grid gap-4">
            <div className="flex items-center gap-3">
                <Coins amount={shop.coins} size={36} />
                <Hint className="flex-1">
                    {t(
                        `1 baksteen per ${STUDY_COIN_MINUTES} minuten met je apps op slot, in de VTK-app.`,
                        `1 brick per ${STUDY_COIN_MINUTES} minutes with your apps locked, in the VTK app.`,
                    )}
                </Hint>
            </div>
            <Segments
                label={t('Winkel', 'Shop')}
                value={tab}
                options={[
                    { value: 'burgie', label: 'Burgie' },
                    { value: 'dieren', label: t('Dieren en co', 'Animals & co') },
                    { value: 'themas', label: t("Thema's", 'Themes') },
                ]}
                onChange={setTab}
            />

            {tab === 'themas' ? (
                STUDY_THEMES.map((theme) => {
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
                })
            ) : (
                <>
                    <Card className="grid gap-3">
                        <div className="flex items-center gap-4">
                            <AvatarImage avatar={item.key} size={72} />
                            <div className="min-w-0 flex-1">
                                <CardTitle>{names[item.key]?.name ?? item.key}</CardTitle>
                                <Hint>{t('Komt in je groep in de plaats van je profielfoto.', 'Replaces your profile photo in your group.')}</Hint>
                            </div>
                        </div>
                        <button
                            type="button"
                            className={cn('vtk-button', !wearing && 'vtk-button-primary')}
                            disabled={busy || (!owned && shop.coins < item.price)}
                            onClick={() => void run(wearing ? [{ avatar: null }] : owned ? [{ avatar: item.key }] : [{ buy: `avatar:${item.key}` }, { avatar: item.key }])}
                        >
                            {buyLabel(shop.coins, item.price, owned, wearing, t('Aandoen', 'Use'), t('Mijn foto terugzetten', 'Use my photo again'))}
                        </button>
                    </Card>
                    <div role="radiogroup" className="grid grid-cols-4 gap-2.5 sm:grid-cols-6">
                        {STUDY_AVATARS.filter((entry) => entry.shelf === tab).map((entry) => {
                            const has = shop.owned.includes(`avatar:${entry.key}`);
                            const active = entry.key === item.key;
                            return (
                                <button
                                    key={entry.key}
                                    type="button"
                                    role="radio"
                                    aria-checked={active}
                                    aria-label={`${names[entry.key]?.name ?? entry.key}, ${has ? t('van jou', 'yours') : t(`${entry.price} bakstenen`, `${entry.price} bricks`)}`}
                                    title={names[entry.key]?.name}
                                    onClick={() => setPicked(entry.key)}
                                    className={cn(
                                        'flex flex-col items-center gap-1.5 rounded-card border-2 bg-surface p-2 transition-colors',
                                        active ? 'border-vtk-yellow' : 'border-border hover:border-border-strong',
                                    )}
                                >
                                    <AvatarImage avatar={entry.key} size={56} />
                                    {has ? (
                                        <span className="text-caption font-semibold text-fg-secondary">{shop.avatar === entry.key ? t('Aan', 'In use') : t('Van jou', 'Yours')}</span>
                                    ) : (
                                        <Coins amount={entry.price} size={20} />
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </>
            )}
        </div>
    );
}

function buyLabel(coins: number, price: number, owned: boolean, active: boolean, use: string, inUse: string): string {
    if (active) return inUse;
    if (owned) return use;
    if (coins < price) return t(`Nog ${price - coins} bakstenen te gaan`, `${price - coins} bricks to go`);
    return t(`Kopen voor ${price} bakstenen`, `Buy for ${price} bricks`);
}
