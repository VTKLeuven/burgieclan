'use client';

import { cn } from '@/lib/utils';
import { BuildingImage, Card, CardTitle, Coins, Hint, SectionHeading } from './Art';
import { Island } from './Island';
import { THEME_NAMES, buildingName, minutesOf } from './lib/buildings';
import { formatSpan, t } from './lib/lang';
import { STUDY_THEMES } from './lib/vtkContract';
import { buyLabel, byPrice, ShopLoading, useShop } from './shop';

/** What a theme card shows: a piece of island in that theme. */
const PREVIEW = ['park', 'kasteel', 'bos', 'alma3'].map((building) => ({ key: building, building, progress: 1 }));

/** The shop for your island (31 December 2026), behind its row in the shop: buildings to unlock, and themes. Ported from `winkel-eiland.tsx`. */
export default function ShopIslandPage() {
    const { shop, resource, busy, run } = useShop();
    if (!shop) return <ShopLoading resource={resource} />;
    const themes = THEME_NAMES();

    return (
        <div className="grid gap-4">
            <Coins amount={shop.coins} size={36} />
            {(shop.buildings ?? []).length > 0 ? (
                <>
                    <SectionHeading>{t('Gebouwen', 'Buildings')}</SectionHeading>
                    <Hint>{t('Deze gebouwen ontgrendel je eerst; daarna bouw je ze zo vaak je wil.', 'Unlock these buildings first; after that, build them as often as you like.')}</Hint>
                    {byPrice(shop.buildings ?? []).map((building) => {
                        const has = shop.owned.includes(`building:${building.key}`);
                        return (
                            <Card key={building.key} className="flex items-center gap-4">
                                <BuildingImage building={building.key} width={96} />
                                <div className="grid min-w-0 flex-1 justify-items-start gap-1">
                                    <CardTitle>{buildingName(building.key)}</CardTitle>
                                    <Hint>{formatSpan(minutesOf(building.key) * 60)}</Hint>
                                    <button
                                        type="button"
                                        className={cn('vtk-button mt-1 h-auto min-h-9 max-w-full py-1.5 whitespace-normal', !has && 'vtk-button-primary')}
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
                        <div className="grid min-w-0 flex-1 justify-items-start gap-2">
                            <CardTitle>{themes[theme.key]}</CardTitle>
                            <button
                                type="button"
                                className={cn('vtk-button h-auto min-h-9 max-w-full py-1.5 whitespace-normal', !has && 'vtk-button-primary')}
                                disabled={busy || active || (!has && shop.coins < theme.price)}
                                onClick={() => void run(has ? [{ theme: theme.key }] : [{ buy: `theme:${theme.key}` }, { theme: theme.key }])}
                            >
                                {buyLabel(shop.coins, theme.price, has, active, t('Kiezen', 'Choose'), t('Gekozen', 'Chosen'))}
                            </button>
                        </div>
                    </Card>
                );
            })}
        </div>
    );
}
