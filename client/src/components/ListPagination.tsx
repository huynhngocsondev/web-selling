import { useTranslation } from 'react-i18next';
import { Button } from './ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

export interface ListPaginationProps {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (page: number) => void;
  label: string;
  pageSizeOptions?: number[];
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeLabel?: string;
  showOnlyWhenMultiplePages?: boolean;
  alwaysShowControls?: boolean;
  showPageNumbers?: boolean;
}

export default function ListPagination({
  page,
  pageSize,
  totalItems,
  onPageChange,
  label,
  pageSizeOptions,
  onPageSizeChange,
  pageSizeLabel,
  showOnlyWhenMultiplePages = false,
  alwaysShowControls = false,
  showPageNumbers = false,
}: ListPaginationProps) {
  const { t } = useTranslation('common');
  const pageSizeId = `list-page-size-${label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')}`;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(page, 1), totalPages);
  const firstItem = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const lastItem = Math.min(safePage * pageSize, totalItems);

  if (!alwaysShowControls && showOnlyWhenMultiplePages && totalPages <= 1 && !pageSizeOptions)
    return (
      <p aria-live="polite" className="text-sm text-secondary-text">
        {totalItems === 0
          ? t('pagination.noResults')
          : t('pagination.range', { from: firstItem, to: lastItem, total: totalItems })}
      </p>
    );

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
      <p aria-live="polite" className="m-0 text-sm text-secondary-text">
        {totalItems === 0
          ? alwaysShowControls
            ? t('pagination.rangeZero')
            : t('pagination.noResults')
          : t('pagination.range', { from: firstItem, to: lastItem, total: totalItems })}
      </p>
      <div className="flex flex-wrap items-center justify-end gap-3">
        {pageSizeOptions && onPageSizeChange && (
          <div className="flex items-center gap-2">
            <label htmlFor={pageSizeId} className="text-sm text-secondary-text">
              {pageSizeLabel ?? t('pagination.pageSize')}
            </label>
            <Select value={String(pageSize)} onValueChange={(value) => onPageSizeChange(Number(value))}>
              <SelectTrigger
                id={pageSizeId}
                aria-label={t('pagination.pageSizeAria')}
                className="min-h-11 w-24 bg-surface"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {!pageSizeOptions.includes(pageSize) && (
                  <SelectItem value={String(pageSize)} disabled>
                    {pageSize}
                  </SelectItem>
                )}
                {pageSizeOptions.map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        {(alwaysShowControls || totalPages > 1) && (
          <nav aria-label={t('pagination.paginationLabel', { label })} className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={safePage <= 1}
              onClick={() => onPageChange(safePage - 1)}
            >
              {t('pagination.previous')}
            </Button>
            {showPageNumbers ? (
              <ol className="flex items-center gap-1" aria-label={t('pagination.pages')}>
                {Array.from({ length: totalPages }, (_, index) => index + 1).map((pageNumber) => (
                  <li key={pageNumber}>
                    <Button
                      type="button"
                      variant={pageNumber === safePage ? 'default' : 'outline'}
                      aria-current={pageNumber === safePage ? 'page' : undefined}
                      className="min-h-11 min-w-11"
                      onClick={() => onPageChange(pageNumber)}
                    >
                      {pageNumber}
                    </Button>
                  </li>
                ))}
              </ol>
            ) : (
              <span aria-live="polite" className="min-w-20 text-center text-sm text-secondary-text">
                {t('pagination.pageOf', { page: safePage, total: totalPages })}
              </span>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={safePage >= totalPages}
              onClick={() => onPageChange(safePage + 1)}
            >
              {t('pagination.next')}
            </Button>
          </nav>
        )}
      </div>
    </div>
  );
}
