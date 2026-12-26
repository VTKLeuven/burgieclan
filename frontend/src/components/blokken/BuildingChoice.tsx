'use client';

import { cn } from '@/lib/utils';
import { BuildingImage } from './Art';
import { buildingName, buildingSpan } from './lib/buildings';
import { t } from './lib/lang';

/** Buildings to choose from, as tiles side by side: after a stopwatch, or for your extra time. */
export function BuildingChoice({
    options,
    value,
    had,
    saving,
    theme,
    onPick,
}: {
    options: string[];
    value: string | null;
    /** How often you already had each building, or null while that is not known. */
    had: Map<string, number> | null;
    saving: boolean;
    theme: string;
    onPick: (key: string) => void;
}) {
    return (
        <div role="radiogroup" className="flex gap-2 overflow-x-auto pb-1">
            {options.map((key) => {
                const active = key === value;
                const count = had ? (had.get(key) ?? 0) : null;
                const owned = count === null ? null : count === 0 ? t('Nieuw', 'New') : t(`Heb je al ${count}×`, `You have ${count}`);
                return (
                    <button
                        key={key}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        aria-label={[buildingName(key), buildingSpan(key), owned].filter(Boolean).join(', ')}
                        disabled={saving}
                        onClick={() => onPick(key)}
                        className={cn(
                            'flex w-26 shrink-0 flex-col items-center gap-0.5 rounded-card border-2 bg-surface-muted p-2',
                            active ? 'border-page-title' : 'border-transparent hover:bg-surface-hover',
                        )}
                    >
                        <BuildingImage building={key} width={72} look={{ theme, night: false }} />
                        <span className="w-full truncate text-center text-small font-semibold text-fg">{buildingName(key)}</span>
                        <span className="text-caption text-fg-muted">{buildingSpan(key)}</span>
                        {owned ? (
                            <span
                                className={cn(
                                    'mt-0.5 rounded-full px-2 text-caption font-semibold',
                                    count === 0 ? 'bg-page-title text-vtk-yellow' : 'bg-surface text-fg-muted',
                                )}
                            >
                                {owned}
                            </span>
                        ) : null}
                    </button>
                );
            })}
        </div>
    );
}
