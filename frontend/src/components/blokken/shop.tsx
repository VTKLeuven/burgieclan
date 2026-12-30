'use client';

import { useToast } from '@/components/ui/Toast';
import { useState } from 'react';
import { fetchStudyShop, messageFor, updateStudyShop, useBlokResource } from './api';
import { Card } from './Art';
import { useBlokken } from './BlokkenShell';
import { shopErrorText } from './groups';
import { t } from './lib/lang';
import type { AppStudyShopInput } from './lib/vtkContract';

/** The shop, for the page with the avatars and the one with everything for your island (31 December 2026). */
export function useShop() {
    const { reload: reloadOverview } = useBlokken();
    const { showToast } = useToast();
    const [busy, setBusy] = useState(false);
    const resource = useBlokResource('winkel', fetchStudyShop);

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

    return { shop: resource.data, resource, busy, run };
}

/** Until the shop is there, or when it did not come. */
export function ShopLoading({ resource }: { resource: { error: unknown; reload: () => Promise<void> } }) {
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

/** From cheap to expensive; what costs the same stays in the order of the contract. */
export function byPrice<T extends { price: number }>(items: readonly T[]): T[] {
    return [...items].sort((a, b) => a.price - b.price);
}

export function buyLabel(coins: number, price: number, owned: boolean, active: boolean, use: string, inUse: string): string {
    if (active) return inUse;
    if (owned) return use;
    if (coins < price) return t(`Nog ${price - coins} bakstenen te gaan`, `${price - coins} bricks to go`);
    return t(`Kopen voor ${price} bakstenen`, `Buy for ${price} bricks`);
}
