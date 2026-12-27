import { Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

export type SortOption = {
    field: string;
    direction: 'asc' | 'desc';
};

export type SortableField = {
    value: string;
    label: string;
};

interface DocumentSortProps {
    currentSort: SortOption;
    onSortChange: (sort: SortOption) => void;
}

const DocumentSort: React.FC<DocumentSortProps> = ({ currentSort, onSortChange }) => {
    const { t } = useTranslation();

    const sortableFields: SortableField[] = [
        { value: 'name', label: t('document.name') },
        { value: 'creator.fullName', label: t('document.creator') },
        { value: 'year', label: t('document.year') },
        { value: 'updatedAt', label: t('document.update-date') },
        { value: 'createdAt', label: t('document.create-date') },
    ];

    const toggleDirection = () => {
        onSortChange({
            field: currentSort.field,
            direction: currentSort.direction === 'asc' ? 'desc' : 'asc'
        });
    };

    const handleFieldChange = (field: string) => {
        if (field === currentSort.field) return;
        // Names read from A to Z, years and dates start at the newest.
        onSortChange({
            field,
            direction: field === 'name' || field === 'creator.fullName' ? 'asc' : 'desc',
        });
    };

    const currentFieldLabel = sortableFields.find(f => f.value === currentSort.field)?.label || t('document.sort-by');

    // Common button style to ensure consistent height
    const buttonStyle = "h-8 flex items-center gap-1.5 border border-border-field bg-surface px-2.5 text-body text-fg shadow-xs transition-colors hover:bg-surface-hover focus:outline-hidden focus-visible:ring-2 focus-visible:ring-focus";

    return (
        <div className="relative">
            <div className="flex items-center">
                <Menu as="div" className="relative">
                    <MenuButton
                        className={`${buttonStyle} rounded-l-control`}
                    >
                        <ArrowUpDown size={16} className="text-icon" aria-hidden="true" />
                        <span className="text-fg-muted">{t('document.sort-by')}</span>
                        <span className="font-medium">{currentFieldLabel}</span>
                        <ChevronDown size={14} className="text-icon" aria-hidden="true" />
                    </MenuButton>

                    <MenuItems
                        anchor={{ to: 'bottom start', gap: 6, padding: 12 }}
                        transition
                        className="z-50 w-52 overflow-hidden rounded-card border border-border bg-surface p-1 shadow-popover transition duration-100 ease-out focus:outline-hidden data-closed:-translate-y-1 data-closed:opacity-0"
                    >
                        {sortableFields.map((field) => (
                            <MenuItem key={field.value}>
                                <button
                                    type="button"
                                    onClick={() => handleFieldChange(field.value)}
                                    className={`block h-8 w-full rounded-[8px] px-2 text-left text-body data-focus:bg-neutral-150 ${
                                        currentSort.field === field.value ? 'font-medium text-fg' : 'text-fg-secondary'
                                    }`}
                                >
                                    {field.label}
                                </button>
                            </MenuItem>
                        ))}
                    </MenuItems>
                </Menu>

                <button
                    type="button"
                    onClick={toggleDirection}
                    className={`${buttonStyle} -ml-px rounded-r-control px-2 text-icon`}
                    title={currentSort.direction === 'asc' ? t('document.sort-ascending') : t('document.sort-descending')}
                >
                    {currentSort.direction === 'asc' ? (
                        <ArrowUp size={16} />
                    ) : (
                        <ArrowDown size={16} />
                    )}
                </button>
            </div>
        </div>
    );
};

export default DocumentSort;