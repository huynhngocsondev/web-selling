import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  AuthApiError,
  getAdminCatalogLifecycleEvents,
  type CatalogLifecycleEventDto,
  type CatalogPage,
} from '../../api';
import FormMessage from '../../components/FormMessage';
import ListPagination from '../../components/ListPagination';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { ADMIN_PAGE_SIZE_OPTIONS } from '../../lib/list-query';
import { CatalogEmpty, CatalogLoading } from '../CatalogStates';

export default function CatalogLifecycleHistoryDialog({
  open,
  targetType,
  targetId,
  label,
  triggerRef,
  fallbackFocusRef,
  focusReturnLabel,
  onClose,
}: {
  open: boolean;
  targetType: CatalogLifecycleEventDto['targetType'];
  targetId: string;
  label: string;
  triggerRef: RefObject<HTMLButtonElement | null>;
  fallbackFocusRef: RefObject<HTMLElement | null>;
  focusReturnLabel?: string;
  onClose: () => void;
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [data, setData] = useState<CatalogPage<CatalogLifecycleEventDto> | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [reload, setReload] = useState(0);
  const focusReturnTargetRef = useRef<HTMLButtonElement | null>(null);
  const focusReturnLabelRef = useRef(focusReturnLabel);
  const wasOpenRef = useRef(false);
  if (open && focusReturnLabel) focusReturnLabelRef.current = focusReturnLabel;

  useEffect(() => {
    if (!open) return;
    const namedTrigger = focusReturnLabelRef.current
      ? Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
          (button) =>
            button.getAttribute('aria-label') === focusReturnLabelRef.current &&
            button.isConnected &&
            button.getClientRects().length > 0,
        )
      : undefined;
    focusReturnTargetRef.current = namedTrigger ?? triggerRef.current;
  }, [open, focusReturnLabel, triggerRef]);

  useEffect(() => {
    if (!open) return;
    let current = true;
    setLoading(true);
    setError('');
    void getAdminCatalogLifecycleEvents({ targetType, targetId, page, limit: pageSize })
      .then((result) => {
        if (current) {
          setData(result);
          setPage(result.page);
        }
      })
      .catch((reason: unknown) => {
        if (current) {
          setData(null);
          setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được lịch sử thao tác.');
        }
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [open, targetType, targetId, page, pageSize, reload]);

  const formattedTime = (event: CatalogLifecycleEventDto) =>
    new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(event.occurredAt),
    );

  const restoreFocus = useCallback(() => {
    const labeledTrigger = focusReturnLabel
      ? Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
          (button) =>
            button.getAttribute('aria-label') === focusReturnLabel &&
            button.isConnected &&
            button.getClientRects().length > 0,
        )
      : undefined;
    const target = focusReturnTargetRef.current?.isConnected
      ? focusReturnTargetRef.current
      : labeledTrigger?.isConnected
        ? labeledTrigger
        : triggerRef.current?.isConnected
          ? triggerRef.current
          : null;
    if (target) {
      target.focus();
      if (document.activeElement === target) return;
    }
    fallbackFocusRef.current?.focus();
  }, [triggerRef, fallbackFocusRef, focusReturnLabel]);

  function closeDialog() {
    onClose();
  }

  useEffect(() => {
    if (wasOpenRef.current && !open) window.setTimeout(restoreFocus, 0);
    wasOpenRef.current = open;
  }, [open, restoreFocus]);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) closeDialog();
      }}
    >
      <DialogContent
        className="max-h-[min(42rem,calc(100dvh-2rem))] w-[min(42rem,calc(100vw-2rem))] gap-5 overflow-y-auto p-5 sm:p-6"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          window.setTimeout(restoreFocus, 0);
        }}
      >
        <DialogHeader className="gap-2">
          <DialogTitle>Lịch sử thao tác</DialogTitle>
          <DialogDescription>{label}</DialogDescription>
        </DialogHeader>
        {error && (
          <FormMessage
            title="Chưa tải được lịch sử"
            message={error}
            action={
              <Button type="button" variant="outline" onClick={() => setReload((value) => value + 1)}>
                Thử lại
              </Button>
            }
          />
        )}
        {loading ? (
          <CatalogLoading>Đang tải lịch sử…</CatalogLoading>
        ) : error ? null : !data?.items.length ? (
          <CatalogEmpty>Chưa có thao tác lưu trữ hoặc khôi phục.</CatalogEmpty>
        ) : (
          <>
            <ol className="m-0 grid gap-0 border-y border-border p-0">
              {data.items.map((event) => (
                <li key={event.id} className="list-none border-b border-border py-4 last:border-b-0">
                  <p className="m-0 font-semibold">
                    {event.action === 'ARCHIVE' ? 'Đã lưu trữ' : 'Đã khôi phục'}
                  </p>
                  <p className="mt-1 text-sm text-secondary-text">
                    {event.actorDisplayName ?? 'ADMIN'}
                    {event.actorEmail ? ` · ${event.actorEmail}` : ''} · {formattedTime(event)}
                  </p>
                </li>
              ))}
            </ol>
            <ListPagination
              page={data.page}
              pageSize={data.pageSize}
              totalItems={data.totalItems}
              label="thao tác"
              alwaysShowControls
              pageSizeOptions={ADMIN_PAGE_SIZE_OPTIONS}
              onPageSizeChange={(limit) => {
                setPageSize(limit);
                setPage(1);
              }}
              onPageChange={setPage}
            />
          </>
        )}
        <div className="border-t border-line pt-4">
          <Button type="button" variant="outline" className="min-h-11" onClick={closeDialog}>
            Đóng
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
