import type { DocumentSortOptions } from '@/hooks/useRetrieveDocuments';
import { Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react';
import { ArrowUpDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Every order with the direction people want it in, so choosing one is a single click. */
const ORDERS: (DocumentSortOptions & { key: string })[] = [
    { key: 'newest', field: 'year', direction: 'desc' },
    { key: 'oldest', field: 'year', direction: 'asc' },
    { key: 'name', field: 'name', direction: 'asc' },
    { key: 'creator', field: 'creator.fullName', direction: 'asc' },
    { key: 'updated', field: 'updatedAt', direction: 'desc' },
    { key: 'added', field: 'createdAt', direction: 'desc' },
];

interface DocumentSortProps {
    currentSort: DocumentSortOptions;
    onSortChange: (sort: DocumentSortOptions) => void;
}

export default function DocumentSort({ currentSort, onSortChange }: DocumentSortProps) {
    const { t } = useTranslation();
    const current = ORDERS.find(
        (order) => order.field === currentSort.field && order.direction === currentSort.direction,
    ) ?? ORDERS[0];

    return (
        <Menu as="div" className="relative">
            <MenuButton className="vtk-button vtk-button-sm vtk-button-ghost">
                <ArrowUpDown size={16} aria-hidden="true" />
                <span className="sr-only">{t('document.sort-by')}</span>
                {t(`document.order.${current.key}`)}
            </MenuButton>

            <MenuItems
                anchor={{ to: 'bottom start', gap: 6, padding: 12 }}
                transition
                className="z-50 w-52 overflow-hidden rounded-card border border-border bg-surface p-1 shadow-popover transition duration-100 ease-out focus:outline-hidden data-closed:-translate-y-1 data-closed:opacity-0"
            >
                {ORDERS.map((order) => (
                    <MenuItem key={order.key}>
                        <button
                            type="button"
                            onClick={() => onSortChange({ field: order.field, direction: order.direction })}
                            className={`block h-8 w-full rounded-[8px] px-2 text-left text-body data-focus:bg-neutral-150 ${
                                order === current ? 'font-medium text-fg' : 'text-fg-secondary'
                            }`}
                        >
                            {t(`document.order.${order.key}`)}
                        </button>
                    </MenuItem>
                ))}
            </MenuItems>
        </Menu>
    );
}
