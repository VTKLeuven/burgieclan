'use client';

import KindTile from '@/components/ui/KindTile';
import { cn } from '@/lib/utils';
import type { DocumentCategory } from '@/types/entities';
import { documentKind, kindLook } from '@/utils/documentKinds';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * The folders of a course to choose from, each with what belongs in it: told apart only by their
 * names, theory chapters ended up among the exercises.
 */
export default function CategoryPicker({ categories, value, onChange, suggested, disabled, error }: {
    categories: DocumentCategory[];
    value?: number;
    onChange: (id: number) => void;
    /** The folder the file most likely belongs in, going by its name. */
    suggested?: DocumentCategory;
    disabled?: boolean;
    error?: string;
}) {
    const { t } = useTranslation();
    const labelId = useId();
    const name = useId();

    return (
        <fieldset aria-labelledby={labelId} disabled={disabled} className="m-0 min-w-0 border-0 p-0">
            <span id={labelId} className="mb-1.5 block text-sm font-medium text-vtk-ink">
                {t('upload.form.category.label')}
            </span>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {categories.map((category) => {
                    const kind = documentKind(category);
                    const selected = value === category.id;
                    return (
                        <label
                            key={category.id}
                            className={cn(
                                'flex cursor-pointer items-center gap-2.5 rounded-control border px-2.5 py-2 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-focus',
                                selected
                                    ? 'border-primary bg-surface-selected shadow-[inset_0_0_0_1px_var(--color-primary)]'
                                    : 'border-border bg-surface hover:border-border-strong hover:bg-surface-hover',
                                disabled && 'pointer-events-none opacity-50',
                            )}
                        >
                            <input
                                type="radio"
                                name={name}
                                className="sr-only"
                                checked={selected}
                                onChange={() => onChange(category.id)}
                            />
                            <KindTile look={kindLook(category)} />
                            <span className="min-w-0">
                                <span className="block truncate text-small font-medium text-fg">{category.name}</span>
                                {kind !== 'other' && (
                                    <span className="block text-caption text-fg-muted">{t(`upload.form.category.hint.${kind}`)}</span>
                                )}
                            </span>
                        </label>
                    );
                })}
            </div>
            {suggested && value !== undefined && value !== suggested.id && (
                <p className="m-0 mt-2 text-small text-warning-text">
                    {t('upload.form.category.other-likely')}{' '}
                    <button
                        type="button"
                        onClick={() => onChange(suggested.id)}
                        className="cursor-pointer font-semibold underline underline-offset-2"
                    >
                        {t('upload.form.category.choose', { name: suggested.name })}
                    </button>
                </p>
            )}
            {error && <p className="vtk-error-text m-0 mt-1.5" role="alert">{error}</p>}
        </fieldset>
    );
}
