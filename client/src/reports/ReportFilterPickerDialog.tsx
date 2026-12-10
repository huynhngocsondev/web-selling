import { useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Input } from '../components/ui/input';

interface Option {
  id: string;
  label: string;
}

export default function ReportFilterPickerDialog({
  open,
  title,
  description,
  options,
  selectedId,
  triggerRef,
  fallbackFocusRef,
  onClose,
  onSelect,
}: {
  open: boolean;
  title: string;
  description: string;
  options: Option[];
  selectedId: string;
  triggerRef: RefObject<HTMLButtonElement | null>;
  fallbackFocusRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  onSelect: (id: string) => void;
}) {
  const { t } = useTranslation('report');
  const [query, setQuery] = useState('');
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  useEffect(() => {
    if (wasOpenRef.current && !open) {
      window.setTimeout(() => {
        if (triggerRef.current?.isConnected && triggerRef.current.getClientRects().length > 0)
          triggerRef.current.focus();
        else fallbackFocusRef.current?.focus();
      }, 0);
    }
    wasOpenRef.current = open;
  }, [open, triggerRef, fallbackFocusRef]);

  const filtered = options.filter(
    (option) =>
      option.label.toLowerCase().includes(query.trim().toLowerCase()) ||
      option.id.toLowerCase().includes(query.trim().toLowerCase()),
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogContent
        className="max-h-[min(90vh,48rem)] w-[min(42rem,calc(100vw-2rem))] gap-5 overflow-y-auto p-5 sm:p-6"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          window.requestAnimationFrame(() =>
            window.requestAnimationFrame(() => {
              if (triggerRef.current?.isConnected && triggerRef.current.getClientRects().length > 0)
                triggerRef.current.focus();
              else fallbackFocusRef.current?.focus();
            }),
          );
        }}
      >
        <DialogHeader className="gap-2">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('picker.searchPlaceholder')}
            aria-label={t('picker.searchPlaceholder')}
            className="min-h-11"
          />
          <Button type="button" variant="outline" className="min-h-11 shrink-0" onClick={() => setQuery('')}>
            {t('picker.clearSearch')}
          </Button>
        </div>
        <div className="max-h-80 overflow-y-auto border border-line bg-surface">
          {filtered.length === 0 ? (
            <p className="p-4 text-sm text-secondary-text">{t('picker.noResults')}</p>
          ) : (
            <ul className="divide-y divide-line">
              {filtered.map((option) => (
                <li key={option.id}>
                  <button
                    type="button"
                    className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm transition hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${selectedId === option.id ? 'bg-surface-muted font-semibold text-forest' : 'text-ink'}`}
                    onClick={() => {
                      onSelect(option.id);
                      onClose();
                    }}
                  >
                    <span className="min-w-0 truncate">{option.label}</span>
                    <span className="shrink-0 text-xs text-secondary-text">{option.id}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex justify-end border-t border-line pt-4">
          <Button type="button" variant="outline" onClick={onClose}>
            {t('picker.close')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
