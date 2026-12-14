'use client';

import React from 'react';
import { useTranslation } from 'react-i18next';

type CommentPartPickerProps = {
    courseParts: string[];
    selectedParts: string[];
    onChange: (next: string[]) => void;
    disabled?: boolean;
};

/**
 * Multi-select picker for tagging a course comment with one or more course parts.
 * Matches UploadForm's part selector: clicking "Volledig vak" toggles all parts on/off.
 */
const CommentPartPicker: React.FC<CommentPartPickerProps> = ({
    courseParts,
    selectedParts,
    onChange,
    disabled = false,
}) => {
    const { t } = useTranslation();

    if (courseParts.length === 0) {
        return null;
    }

    const allPartsSelected = courseParts.length > 1 && courseParts.every((part) => selectedParts.includes(part));

    const handleToggleFullCourse = () => {
        onChange(allPartsSelected ? [] : [...courseParts]);
    };

    const handleTogglePart = (part: string) => {
        const nextSet = new Set(selectedParts);
        if (nextSet.has(part)) {
            nextSet.delete(part);
        } else {
            nextSet.add(part);
        }
        onChange(courseParts.filter((item) => nextSet.has(item)));
    };

    return (
        <div className="space-y-1.5">
            <span className="block text-caption font-medium text-fg-muted">
                {t('course-page.comments.parts-label')}
            </span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('course-page.comments.parts-label')}>
                {courseParts.length > 1 && (
                    <button
                        type="button"
                        disabled={disabled}
                        aria-pressed={allPartsSelected}
                        onClick={handleToggleFullCourse}
                        className={`inline-flex h-7 items-center rounded-[7px] border px-2.5 text-small font-medium transition-colors disabled:opacity-50 ${
                            allPartsSelected
                                ? 'border-primary bg-primary text-on-primary'
                                : 'border-border bg-surface text-fg-secondary hover:border-border-strong hover:text-fg'
                        }`}
                    >
                        {t('course-page.comments.full-course')}
                    </button>
                )}
                {courseParts.map((part) => {
                    const isActive = selectedParts.includes(part);
                    return (
                        <button
                            key={part}
                            type="button"
                            disabled={disabled}
                            aria-pressed={isActive}
                            onClick={() => handleTogglePart(part)}
                            className={`inline-flex h-7 items-center rounded-[7px] border px-2.5 text-small font-medium transition-colors disabled:opacity-50 ${
                                isActive
                                    ? 'border-primary bg-primary text-on-primary'
                                    : 'border-border bg-surface text-fg-secondary hover:border-border-strong hover:text-fg'
                            }`}
                        >
                            {part}
                        </button>
                    );
                })}
            </div>
        </div>
    );
};

export default CommentPartPicker;
