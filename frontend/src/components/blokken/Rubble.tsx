'use client';

import { useToast } from '@/components/ui/Toast';
import Link from '@/components/ui/Link';
import { ChevronRight, X } from 'lucide-react';
import { useState } from 'react';
import { takeRuinCart } from './api';
import { BuildingImage, DAY_LOOK, MemberAvatar, ProgressBar } from './Art';
import { shopErrorText } from './groups';
import { buildingName, minutesOf } from './lib/buildings';
import { intlLocale, t } from './lib/lang';
import { STUDY_RUIN_CART_PRICE, type AppStudyGroupRuins, type AppStudyMemberState, type AppStudyRuin } from './lib/vtkContract';

/**
 * Clearing rubble together (29 December 2026): a ruin is a few carts of rubble, and every group member or
 * friend takes one. How many there are, who can still help and from when you may do it yourself, vtk.be
 * decides (`lib/app-api/studyRuins.ts` there). Ported from `BlokPuin.tsx` in vtk-app.
 */
const cartsLeft = (ruin: AppStudyRuin) => Math.max(0, ruin.carts - ruin.helpers.length);

const leftText = (left: number) => (left === 1 ? t('Nog 1 kar puin', '1 cart of rubble left') : t(`Nog ${left} karren puin`, `${left} carts of rubble left`));

/** How high a ruin still stands on a visit: every cart makes it smaller. */
export function ruinProgress(building: string, seconds: number | undefined, ruin?: AppStudyRuin): number {
    const built = seconds === undefined ? 0.6 : Math.min(0.99, seconds / (minutesOf(building) * 60));
    return ruin && ruin.carts > 0 ? built * (cartsLeft(ruin) / ruin.carts) : built;
}

/** How many carts are gone, and who took them. */
function RuinCarts({ ruin }: { ruin: AppStudyRuin }) {
    if (ruin.carts === 0) return null;
    return (
        <>
            <span className="text-small text-fg-secondary">{leftText(cartsLeft(ruin))}</span>
            <ProgressBar share={ruin.helpers.length / ruin.carts} />
            {ruin.helpers.length > 0 ? (
                <span className="flex flex-wrap gap-1.5">
                    {ruin.helpers.map((helper) => (
                        <span key={helper.userId} title={helper.name}>
                            {/* Your own figure or drawing vtk.be does not send here: then your photo. */}
                            <MemberAvatar member={helper as unknown as AppStudyMemberState} size={28} ring={false} />
                        </span>
                    ))}
                </span>
            ) : null}
        </>
    );
}

/** On your own island: who helps, and from when you can clear it yourself. */
export function OwnRuin({ ruin, onClear }: { ruin: AppStudyRuin; onClear: (price: number) => void }) {
    const [now] = useState(Date.now);
    const self = ruin.self;
    const day = new Intl.DateTimeFormat(intlLocale(), { timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'long' });
    return (
        <div className="mt-1 grid gap-2">
            <RuinCarts ruin={ruin} />
            {!self ? null : Date.parse(self.from) > now ? (
                <span className="text-small text-fg-muted">
                    {t(
                        `Vanaf ${day.format(new Date(self.from))} kan je het zelf, voor ${self.price} bakstenen.`,
                        `From ${day.format(new Date(self.from))} you can do it yourself, for ${self.price} bricks.`,
                    )}
                </span>
            ) : (
                <button type="button" className="vtk-button vtk-button-primary justify-self-start" onClick={() => onClear(self.price)}>
                    {t(`Puin ruimen voor ${self.price} bakstenen`, `Clear the rubble for ${self.price} bricks`)}
                </button>
            )}
        </div>
    );
}

/** On a visit: a ruin with a button to take a cart. */
export function VisitRuin({
    groupId,
    userId,
    build,
    you,
    onTaken,
    onClose,
}: {
    groupId: string;
    userId: string;
    build: { id: string; building: string; seconds?: number; ruin: AppStudyRuin };
    /** Your own id: whoever already took a cart, reads that. */
    you: string | undefined;
    onTaken: (cleared: boolean) => void;
    onClose?: () => void;
}) {
    const { showToast } = useToast();
    const [busy, setBusy] = useState(false);
    const { ruin } = build;
    const helped = ruin.helpers.some((helper) => helper.userId === you);
    const take = () => {
        setBusy(true);
        takeRuinCart(groupId, userId, build.id)
            .then(
                (result) => onTaken(result.cleared),
                (error: unknown) => {
                    showToast(shopErrorText(error), 'error');
                    // Someone else was perhaps just ahead: show how it is now.
                    onTaken(false);
                },
            )
            .finally(() => setBusy(false));
    };
    return (
        <div className="flex items-center gap-4">
            <BuildingImage building={build.building} progress={ruinProgress(build.building, build.seconds, ruin)} ruin look={DAY_LOOK} width={84} />
            <div className="grid min-w-0 flex-1 gap-2">
                <span className="text-body font-semibold text-fg">{t(`${buildingName(build.building)}, ingestort`, `${buildingName(build.building)}, collapsed`)}</span>
                <RuinCarts ruin={ruin} />
                {ruin.canHelp ? (
                    <span className="flex flex-wrap items-center gap-3">
                        <button type="button" className="vtk-button vtk-button-primary" disabled={busy} onClick={take}>
                            {t('Neem een kar', 'Take a cart')}
                        </button>
                        <span className="text-small text-fg-muted">{t(`Kost je ${STUDY_RUIN_CART_PRICE} baksteen.`, `Costs you ${STUDY_RUIN_CART_PRICE} brick.`)}</span>
                    </span>
                ) : helped ? (
                    <span className="text-small text-fg-muted">{t('Jij nam er al een.', 'You already took one.')}</span>
                ) : null}
            </div>
            {onClose ? (
                <button
                    type="button"
                    aria-label={t('Sluiten', 'Close')}
                    onClick={onClose}
                    className="flex size-8 items-center justify-center self-start rounded-full text-fg-muted hover:bg-surface-hover"
                >
                    <X className="size-5" />
                </button>
            ) : null}
        </div>
    );
}

/** Whose rubble in the group you can help clear: a click goes for a visit. */
export function RuinRow({ entry, href }: { entry: AppStudyGroupRuins['ruins'][number]; href: string }) {
    return (
        <Link href={href} className="vtk-list-row vtk-list-row-hover">
            <BuildingImage building={entry.building} progress={ruinProgress(entry.building, entry.seconds)} ruin look={DAY_LOOK} width={48} />
            <span className="grid min-w-0 flex-1">
                <span className="truncate text-body font-semibold text-fg">{t(`Puin bij ${entry.name}`, `Rubble at ${entry.name}'s`)}</span>
                <span className="text-small text-fg-muted">{leftText(entry.left)}</span>
            </span>
            <ChevronRight className="size-4 text-fg-muted" aria-hidden="true" />
        </Link>
    );
}
