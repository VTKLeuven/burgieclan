import Input from '@/components/ui/Input';
import { DocumentFilters } from '@/hooks/useRetrieveDocuments';
import { Course, DocumentCategory } from '@/types/entities';
import { Popover, PopoverButton, PopoverPanel } from '@headlessui/react';
import { Filter, X } from 'lucide-react';
import React, { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import TagFilter from './TagFilter';

interface DocumentFilterProps {
  filters: DocumentFilters;
  onFilterChange: (filters: DocumentFilters) => void;
  onClearFilters: () => void;
  course?: Course;
  category?: DocumentCategory;
  /** Behind the tag chips, which are the first filters: "More filters", without an icon. */
  more?: boolean;
}

/** How many of the filters are in use. */
export function countActiveFilters(filters: DocumentFilters): number {
  return Object.values(filters).filter(value => value !== undefined && value !== '' && (!Array.isArray(value) || value.length > 0)).length;
}

const DocumentFilter: React.FC<DocumentFilterProps> = ({
  filters,
  onFilterChange,
  onClearFilters,
  course,
  category,
  more = false,
}) => {
  const { t } = useTranslation();
  const idPrefix = useId();
  const [tempFilters, setTempFilters] = useState<DocumentFilters>(filters);

  // The chips beside "More filters" already show which tags are on.
  const activeFilterCount = countActiveFilters(more ? { ...filters, tagIds: [], tagNames: [] } : filters);
  const hasActiveFilters = activeFilterCount > 0;

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setTempFilters(prev => ({
      ...prev,
      [name]: value
    }));
  };

  // Handle tag filter changes
  const handleTagChange = (tagIds: number[], tagQueries: string[]) => {
    setTempFilters(prev => ({
      ...prev,
      tagIds,
      tagNames: tagQueries
    }));
  };

  const applyFilters = (close: () => void) => {
    onFilterChange(tempFilters);
    close();
  };

  const handleClearFilters = () => {
    const emptyFilters: DocumentFilters = {
      name: '',
      tagIds: [],
      tagNames: [],
      creator: '',
      year: ''
    };
    setTempFilters(emptyFilters);
    onClearFilters();
  };

  return (
    <Popover className="relative">
      {({ open }) => (
        <>
          <PopoverButton
            onClick={() => {
              if (!open) {
                setTempFilters(filters);
              }
            }}
            className={`vtk-button vtk-button-sm vtk-button-ghost ${more ? 'h-7!' : ''} ${hasActiveFilters ? 'bg-info-bg! text-info-text!' : ''}`}
          >
            {!more && <Filter size={16} className={hasActiveFilters ? 'text-info-text!' : ''} />}
            <span>{t(more ? 'document.more-filters' : 'document.filter')}</span>
            {hasActiveFilters && (
              <span className="rounded-full bg-sky-600 px-1.5 text-micro font-semibold leading-4 text-white tabular">
                {activeFilterCount}
              </span>
            )}
          </PopoverButton>

          <PopoverPanel
            anchor={{ to: 'bottom start', gap: 6, padding: 12 }}
            transition
            className="z-50 w-80 max-w-[calc(100vw-2rem)] rounded-card border border-border bg-surface p-4 shadow-popover transition duration-100 ease-out data-closed:-translate-y-1 data-closed:opacity-0"
          >
            {({ close }) => (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  applyFilters(close);
                }}
              >
                <div className="flex justify-between items-center mb-3">
                  <h3 className="m-0 text-body font-semibold">{t('document.filters')}</h3>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={handleClearFilters}
                      className="text-xs text-vtk-muted hover:text-vtk-body flex items-center"
                    >
                      <X size={12} className="mr-1" />
                      {t('document.clear-filters')}
                    </button>
                  )}
                </div>

                <div className="space-y-4">
                  <div>
                    <label htmlFor={`${idPrefix}-name`} className="vtk-field-label mb-1.5 block">
                      {t('document.name')}
                    </label>
                    <Input
                      type="text"
                      id={`${idPrefix}-name`}
                      name="name"
                      placeholder={t('document.search-by-name')}
                      value={tempFilters.name || ''}
                      onChange={handleInputChange}
                    />
                  </div>

                  <div>
                    <label htmlFor={`${idPrefix}-year`} className="vtk-field-label mb-1.5 block">
                      {t('document.year')}
                    </label>
                    <Input
                      type="text"
                      id={`${idPrefix}-year`}
                      name="year"
                      placeholder={t('document.search-by-year')}
                      value={tempFilters.year || ''}
                      onChange={handleInputChange}
                    />
                  </div>

                  <div>
                    <label className="vtk-field-label mb-1.5 block">
                      {t('document.tags')}
                      <span className="text-xs text-vtk-muted ml-1">
                        ({t('document.match-all-tags')})
                      </span>
                    </label>
                    <TagFilter
                      selectedTagIds={tempFilters.tagIds || []}
                      selectedTagQueries={tempFilters.tagNames || []}
                      onTagSelectionChange={handleTagChange}
                      course={course}
                      category={category}
                    />
                  </div>

                  <div>
                    <label htmlFor={`${idPrefix}-creator`} className="vtk-field-label mb-1.5 block">
                      {t('document.creator')}
                    </label>
                    <Input
                      type="text"
                      id={`${idPrefix}-creator`}
                      name="creator"
                      placeholder={t('document.search-by-creator')}
                      value={tempFilters.creator || ''}
                      onChange={handleInputChange}
                    />
                  </div>
                </div>

                <div className="mt-4 flex justify-end">
                  <button
                    type="button"
                    onClick={() => close()}
                    className="vtk-button vtk-button-sm vtk-button-ghost mr-2"
                  >
                    {t('document.cancel')}
                  </button>
                  <button
                    type="submit"
                    className="vtk-button vtk-button-sm vtk-button-primary"
                  >
                    {t('document.apply')}
                  </button>
                </div>
              </form>
            )}
          </PopoverPanel>
        </>
      )}
    </Popover>
  );
};

export default DocumentFilter;