import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface PaginationProps {
    totalAmount: number;
    currentPage: number;
    itemsPerPage: number;
    onPageChange: (page: number) => void;
}

/** The first and last page and those beside the current one, null for what is left out between. */
function pagesAround(current: number, total: number): (number | null)[] {
    const pages = Array.from({ length: total }, (_, index) => index + 1)
        .filter((page) => total <= 7 || page === 1 || page === total || Math.abs(page - current) <= 1);
    return pages.flatMap((page, index) => (index > 0 && page - pages[index - 1] > 1 ? [null, page] : [page]));
}

export default function Pagination({ totalAmount, currentPage, itemsPerPage, onPageChange }: PaginationProps) {
    const { t } = useTranslation();

    const currentStart = (currentPage - 1) * itemsPerPage + 1;
    const currentEnd = Math.min(currentPage * itemsPerPage, totalAmount);
    const totalPages = Math.ceil(totalAmount / itemsPerPage);
    return (
        <div className="flex items-center justify-between gap-3">
            <p className="m-0 hidden text-sm text-vtk-muted sm:block">
                {t('pagination.showing', { start: currentStart, end: currentEnd, total: totalAmount })}
            </p>
            <p className="m-0 text-sm text-vtk-muted sm:hidden">
                <span className="font-medium text-vtk-ink">{currentPage}</span>
                <span className="mx-0.5">/</span>
                <span className="font-medium text-vtk-ink">{totalPages}</span>
            </p>

            <nav aria-label={t('pagination.label')} className="flex items-center gap-1">
                <button
                    onClick={() => onPageChange(currentPage - 1)}
                    className="vtk-icon-button h-8 w-8"
                    disabled={currentPage === 1}
                >
                    <span className="sr-only">{t('pagination.previous')}</span>
                    <ChevronLeft aria-hidden="true" className="h-4 w-4" />
                </button>

                <div className="hidden items-center gap-1 sm:flex">
                    {pagesAround(currentPage, totalPages).map((page, index) => page === null ? (
                        <span key={`gap-${index}`} aria-hidden="true" className="px-1 text-small text-fg-muted">…</span>
                    ) : (
                        <button
                            key={page}
                            onClick={() => onPageChange(page)}
                            aria-current={currentPage === page ? 'page' : undefined}
                            className={`h-8 min-w-8 rounded-control px-2.5 text-sm font-semibold transition-colors ${currentPage === page
                                ? 'bg-primary text-on-primary'
                                : 'text-fg-secondary hover:bg-surface-hover hover:text-fg'
                                }`}
                        >
                            {page}
                        </button>
                    ))}
                </div>

                <button
                    onClick={() => onPageChange(currentPage + 1)}
                    className="vtk-icon-button h-8 w-8"
                    disabled={currentPage === totalPages}
                >
                    <span className="sr-only">{t('pagination.next')}</span>
                    <ChevronRight aria-hidden="true" className="h-4 w-4" />
                </button>
            </nav>
        </div>
    );
}
