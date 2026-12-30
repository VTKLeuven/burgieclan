'use client';

import { Dialog, DialogTitle } from '@/components/ui/Dialog';
import { cn } from '@/lib/utils';
import type { CSSProperties, ReactNode } from 'react';
import { DrawingImage, FigurePortrait } from './Figure';
import { AVATARS, COIN } from './lib/avatars';
import { landmarkProgress } from './lib/buildings';
import { t } from './lib/lang';
import type { StudyTier } from './lib/status';
import { buildingSprite, craneSprite, landmarkSprite, ruinSprite, visitorSprite, type Look, type Sprite } from './lib/sprites';
import { VISITORS } from './lib/visitors';
import { StudyStatus } from './StudyStatus';
import { STUDY_AVATAR_DRAWN, STUDY_AVATAR_FIGURE, type AppStudyLandmark, type AppStudyMemberState, type AppStudyVisitorKey } from './lib/vtkContract';

/** The pictures and small building blocks the pages of Blokken share. */

export const DAY_LOOK: Look = { theme: 'gewoon', night: false };

/** A pixel image at any size, sharp: the drawings are a few dozen pixels wide. */
export function Pixel({ src, alt = '', className, style }: { src: string; alt?: string; className?: string; style?: CSSProperties }) {
    // A data URI or a tiny PNG from public/: next/image would only add a round trip.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={alt} draggable={false} className={cn('[image-rendering:pixelated] select-none', className)} style={style} />;
}

function Picture({ sprite, under, progress, width, label }: { sprite: Sprite; under: Sprite | null; progress: number; width: number; label?: string }) {
    const scale = width / sprite.w;
    const height = Math.max(sprite.h, under?.h ?? 0) * scale;
    return (
        <div className="relative shrink-0" style={{ width, height }} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
            {under && progress < 1 ? (
                <Pixel src={under.uri} className="absolute bottom-0 left-0" style={{ width, height: under.h * scale }} />
            ) : null}
            <Pixel src={sprite.uri} className="absolute bottom-0 left-0" style={{ width, height: sprite.h * scale }} />
        </div>
    );
}

/**
 * A building, or its construction site while `progress` is under 1. `crane` adds a crane and keeps the
 * picture equally high, so nothing jumps while you build. `ruin`: a site that never got finished, as a ruin.
 */
export function BuildingImage({
    building,
    progress = 1,
    look = DAY_LOOK,
    width,
    crane = false,
    ruin = false,
    label,
}: {
    building: string;
    progress?: number;
    look?: Look;
    width: number;
    crane?: boolean;
    ruin?: boolean;
    label?: string;
}) {
    if (ruin) return <Picture sprite={ruinSprite(building, progress, look)} under={null} progress={progress} width={width} label={label} />;
    return <Picture sprite={buildingSprite(building, progress, look)} under={crane ? craneSprite(look) : null} progress={progress} width={width} label={label} />;
}

/** A landmark, with its crane while it is not finished and `crane` is on. */
export function LandmarkImage({ landmark, look = DAY_LOOK, width, crane = false, label }: { landmark: AppStudyLandmark; look?: Look; width: number; crane?: boolean; label?: string }) {
    const progress = landmarkProgress(landmark);
    const sprite = landmarkSprite(landmark.key, progress, look);
    if (!sprite) return null;
    return <Picture sprite={sprite} under={crane && progress < 1 ? craneSprite(look, true) : null} progress={progress} width={width} label={label} />;
}

/** A visitor of the island, as large as fits in a square. `hidden` is only the outline. */
export function VisitorImage({ visitor, size, hidden = false }: { visitor: AppStudyVisitorKey; size: number; hidden?: boolean }) {
    const sprite = visitorSprite(visitor, DAY_LOOK);
    const scale = size / Math.max(sprite.w, sprite.h);
    return (
        <div className="flex items-end justify-center" style={{ width: size, height: size }}>
            <Pixel
                src={sprite.uri}
                alt={hidden ? '' : VISITORS()[visitor]?.name}
                className={hidden ? 'opacity-30 [filter:brightness(0)] dark:[filter:brightness(0)_invert(1)]' : undefined}
                style={{ width: sprite.w * scale, height: sprite.h * scale }}
            />
        </div>
    );
}

/** An amount in bricks, to pay with in the shop. Not VTK vouchers. */
export function Coins({ amount, prefix = '', size = 24, className }: { amount: number; prefix?: string; size?: number; className?: string }) {
    return (
        <span
            className={cn('inline-flex items-center gap-1.5 font-semibold tabular-nums text-fg', className)}
            aria-label={`${prefix}${amount} ${amount === 1 ? t('baksteen', 'brick') : t('bakstenen', 'bricks')}`}
        >
            <Pixel src={COIN} style={{ width: size, height: (size * 22) / 28 }} />
            <span aria-hidden="true">
                {prefix}
                {amount}
            </span>
        </span>
    );
}

export function AvatarImage({ avatar, size }: { avatar: string; size: number }) {
    const known = AVATARS()[avatar];
    // Stays square when its tile is narrower than `size`.
    const style = { width: size, height: 'auto', maxWidth: '100%', aspectRatio: '1', borderRadius: size * 0.28 };
    if (!known) return <span className="block bg-surface-muted" style={style} />;
    return <Pixel src={known.image} alt={known.name} className="bg-surface-muted" style={style} />;
}

function initials(name: string): string {
    const parts = name.trim().split(/\s+/);
    return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?';
}

/** A member's figure, drawing or chosen avatar, otherwise their profile photo, otherwise their initials. `ring`: a yellow edge on whoever studies. */
export function MemberAvatar({
    member,
    size = 36,
    ring = true,
    status,
}: {
    member: AppStudyMemberState;
    size?: number;
    ring?: boolean;
    /** How long they studied today, round the avatar (`StudyStatus`); then the ring falls away. */
    status?: { tier: StudyTier; live: boolean } | null;
}) {
    if (status && status.tier > 0) {
        return (
            <StudyStatus tier={status.tier} live={status.live} size={size} avatar={member.avatar} drawing={member.avatar === STUDY_AVATAR_DRAWN ? member.drawing : null}>
                <MemberAvatar member={member} size={size} ring={false} />
            </StudyStatus>
        );
    }
    const live = ring && member.studying ? 'ring-2 ring-vtk-yellow' : '';
    const round = { width: size, height: size, borderRadius: size * 0.28 };
    if (member.avatar === STUDY_AVATAR_FIGURE && member.look) {
        return (
            <span className={cn('inline-block shrink-0', live)} style={{ borderRadius: size * 0.3 }}>
                <FigurePortrait look={member.look} size={size} label={member.name} />
            </span>
        );
    }
    if (member.avatar === STUDY_AVATAR_DRAWN && member.drawing) {
        return (
            <span className={cn('inline-block shrink-0', live)} style={{ borderRadius: size * 0.3 }}>
                <DrawingImage drawing={member.drawing} size={size} label={member.name} />
            </span>
        );
    }
    if (member.avatar && AVATARS()[member.avatar]) {
        return (
            <span className={cn('inline-block shrink-0', live)} style={{ borderRadius: size * 0.3 }}>
                <AvatarImage avatar={member.avatar} size={size} />
            </span>
        );
    }
    if (member.avatarUrl) {
        // eslint-disable-next-line @next/next/no-img-element
        return <img src={member.avatarUrl} alt="" className={cn('shrink-0 bg-surface-muted object-cover', live)} style={round} />;
    }
    return (
        <span className={cn('inline-flex shrink-0 items-center justify-center bg-surface-muted text-caption font-semibold text-fg-secondary', live)} style={round}>
            {initials(member.name)}
        </span>
    );
}

/** One continuous bar with the chosen option as a pill. */
export function Segments<T extends string>({
    value,
    options,
    onChange,
    className,
    label,
}: {
    value: T;
    options: { value: T; label: string }[];
    onChange: (next: T) => void;
    className?: string;
    label?: string;
}) {
    return (
        <div role="tablist" aria-label={label} className={cn('flex h-10 rounded-full bg-surface-muted p-1', className)}>
            {options.map((option) => {
                const active = option.value === value;
                return (
                    <button
                        key={option.value}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => onChange(option.value)}
                        className={cn(
                            'min-w-0 flex-auto truncate rounded-full font-semibold transition-colors',
                            // Five words side by side only fit a narrow phone a little smaller.
                            options.length > 4 ? 'px-0.5 text-caption sm:px-2 sm:text-small' : 'px-2 text-small',
                            active ? 'bg-primary text-on-primary' : 'text-fg-secondary hover:bg-surface-hover',
                        )}
                    >
                        {option.label}
                    </button>
                );
            })}
        </div>
    );
}

/** A row of small choices that wraps, like the minutes of a goal. */
export function Choices<T>({
    value,
    options,
    onChange,
    disabled,
}: {
    value: T;
    options: { value: T; label: string }[];
    onChange: (next: T) => void;
    disabled?: boolean;
}) {
    return (
        <div role="radiogroup" className="flex flex-wrap gap-2">
            {options.map((option) => {
                const active = option.value === value;
                return (
                    <button
                        key={option.label}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={disabled}
                        onClick={() => onChange(option.value)}
                        className={cn(
                            'h-9 rounded-full px-3.5 text-small font-semibold transition-colors disabled:opacity-50',
                            active ? 'bg-primary text-on-primary' : 'bg-surface-muted text-fg-secondary hover:bg-surface-hover',
                        )}
                    >
                        {option.label}
                    </button>
                );
            })}
        </div>
    );
}

export function ProgressBar({ share, strong = false }: { share: number; strong?: boolean }) {
    const width = `${Math.round(Math.max(0, Math.min(1, share)) * 100)}%`;
    return (
        <div className="h-2 overflow-hidden rounded-full bg-surface-muted">
            <div className={cn('h-full rounded-full', strong ? 'bg-primary' : 'bg-vtk-yellow')} style={{ width }} />
        </div>
    );
}

/** A dialog with a title: the sheets of the app. */
export function Sheet({ open, title, onClose, children, size = 'md' }: { open: boolean; title: string; onClose: () => void; children: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
    return (
        <Dialog isOpen={open} onClose={onClose} size={size}>
            <DialogTitle className="px-0! pr-10!">{title}</DialogTitle>
            <div className="mt-4 grid gap-3">{children}</div>
        </Dialog>
    );
}

/** Ask before something that cannot be undone. */
export function Confirm({
    open,
    title,
    body,
    confirm,
    cancel = t('Annuleren', 'Cancel'),
    danger = false,
    busy = false,
    onConfirm,
    onClose,
}: {
    open: boolean;
    title: string;
    body?: string;
    confirm: string;
    cancel?: string;
    danger?: boolean;
    busy?: boolean;
    onConfirm: () => void;
    onClose: () => void;
}) {
    return (
        <Sheet open={open} title={title} onClose={onClose} size="sm">
            {body ? <p className="m-0 text-body text-fg-secondary">{body}</p> : null}
            <div className="mt-2 flex justify-end gap-2">
                <button type="button" className="vtk-button" onClick={onClose}>
                    {cancel}
                </button>
                <button type="button" className={danger ? 'vtk-button vtk-button-danger' : 'vtk-button vtk-button-primary'} disabled={busy} onClick={onConfirm}>
                    {confirm}
                </button>
            </div>
        </Sheet>
    );
}

/** A white card, the panel of Burgieclan. */
export function Card({ children, className }: { children: ReactNode; className?: string }) {
    return <div className={cn('vtk-panel p-4', className)}>{children}</div>;
}

export function CardTitle({ children, className }: { children: ReactNode; className?: string }) {
    return <h2 className={cn('m-0 text-body font-semibold text-fg', className)}>{children}</h2>;
}

/** A small heading above a part of a page. */
export function SectionHeading({ children }: { children: ReactNode }) {
    return <h2 className="vtk-label m-0 mt-2">{children}</h2>;
}

export function Hint({ children, className }: { children: ReactNode; className?: string }) {
    return <p className={cn('m-0 text-small text-fg-muted', className)}>{children}</p>;
}

/** A number with what it is underneath. */
export function Fact({ label, value }: { label: string; value: string }) {
    return (
        // What it is first, then the number, as in vtk-app. Aligned to the bottom, so two numbers
        // side by side line up even when one label takes two lines.
        <div className="flex min-w-0 flex-col justify-end">
            <div className="text-small text-fg-muted">{label}</div>
            <div className="truncate text-title font-semibold tabular-nums text-page-title">{value}</div>
        </div>
    );
}
