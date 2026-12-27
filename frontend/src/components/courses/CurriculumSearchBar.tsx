'use client';

import Input from '@/components/ui/Input';
import { EMPTY_FILTERS, isEmptySearch } from '@/utils/courseSearchParams';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface SearchFilters {
    query: string;
    semester?: number | null;
    minCredits?: number | null;
    maxCredits?: number | null;
    showOnlyFavorites: boolean;
}

/** The search field above the courses, and what to narrow the results down to. */
export default function CurriculumSearchBar({ filters, onChange, onClear }: {
    filters: SearchFilters;
    onChange: (filters: SearchFilters) => void;
    onClear: () => void;
}) {
    const { t } = useTranslation();
    const id = useId();
    const active = [filters.semester, filters.minCredits || filters.maxCredits, filters.showOnlyFavorites].filter(Boolean).length;
    const [showFilters, setShowFilters] = useState(active > 0);
    const change = (part: Partial<SearchFilters>) => onChange({ ...filters, ...part });
    const credits = (value: string) => {
        const number = Number.parseInt(value, 10);
        return number > 0 ? number : null;
    };

    return (
        <div>
            <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-0 flex-1 basis-64">
                    <Input
                        id="curriculum-search-input"
                        aria-label={t('curriculum-navigator.search-placeholder')}
                        type="text"
                        autoComplete="off"
                        placeholder={t('curriculum-navigator.search-placeholder')}
                        value={filters.query}
                        onChange={(event) => change({ query: event.target.value })}
                        onKeyDown={(event) => { if (event.key === 'Escape') onClear(); }}
                        icon={Search}
                    />
                    {!isEmptySearch(filters) && (
                        <button
                            type="button"
                            onClick={onClear}
                            className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded-[6px] text-icon transition-colors hover:bg-neutral-150 hover:text-fg"
                            title={t('curriculum-navigator.clear-search')}
                            aria-label={t('curriculum-navigator.clear-search')}
                        >
                            <X size={14} aria-hidden="true" />
                        </button>
                    )}
                </div>
                <button
                    type="button"
                    onClick={() => setShowFilters(!showFilters)}
                    aria-expanded={showFilters}
                    aria-controls={id}
                    className={`vtk-button ${active > 0 ? 'border-info-border! bg-info-bg! text-info-text!' : ''}`}
                >
                    <SlidersHorizontal size={16} aria-hidden="true" className={active > 0 ? 'text-info-text!' : ''} />
                    {t('curriculum-navigator.filters')}
                    {active > 0 && (
                        <span className="rounded-full bg-sky-600 px-1.5 text-micro leading-4 font-semibold text-white tabular dark:text-neutral-950">
                            {active}
                        </span>
                    )}
                </button>
            </div>

            {showFilters && (
                <div id={id} role="region" aria-label={t('curriculum-navigator.filters')} className="mt-2 flex flex-wrap items-end gap-x-6 gap-y-3 rounded-card border border-border bg-surface-muted p-3">
                    <div className="vtk-field">
                        <span className="vtk-field-label" id={`${id}-semester`}>{t('curriculum-navigator.semester')}</span>
                        <div role="group" aria-labelledby={`${id}-semester`} className="flex gap-1">
                            {[null, 1, 2].map((semester) => {
                                const chosen = (filters.semester ?? null) === semester;
                                return (
                                    <button
                                        key={semester ?? 'any'}
                                        type="button"
                                        aria-pressed={chosen}
                                        onClick={() => change({ semester })}
                                        className={`vtk-button ${chosen ? 'vtk-button-primary' : ''}`}
                                    >
                                        {semester ?? t('curriculum-navigator.any-semester')}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    <div className="vtk-field">
                        <span className="vtk-field-label">{t('curriculum-navigator.credits')}</span>
                        <div className="flex items-center gap-2">
                            {(['minCredits', 'maxCredits'] as const).map((field) => (
                                <input
                                    key={field}
                                    type="number"
                                    min="0"
                                    placeholder={t(`courses-table.${field === 'minCredits' ? 'min' : 'max'}`)}
                                    aria-label={`${t('curriculum-navigator.credits')} ${t(`courses-table.${field === 'minCredits' ? 'min' : 'max'}`)}`}
                                    className="vtk-input w-20!"
                                    value={filters[field] ?? ''}
                                    onChange={(event) => change({ [field]: credits(event.target.value) })}
                                />
                            ))}
                        </div>
                    </div>
                    <label className="flex h-9 cursor-pointer items-center gap-2 text-body text-fg-secondary">
                        <input
                            type="checkbox"
                            checked={filters.showOnlyFavorites}
                            onChange={(event) => change({ showOnlyFavorites: event.target.checked })}
                            className="size-4 accent-sky-600"
                        />
                        {t('curriculum-navigator.show-only-favorites')}
                    </label>
                    {active > 0 && (
                        <button type="button" onClick={() => onChange({ ...EMPTY_FILTERS, query: filters.query })} className="vtk-button vtk-button-ghost ml-auto">
                            {t('courses-table.reset-filters')}
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
