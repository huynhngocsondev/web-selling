import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { RefreshCw, Star } from 'lucide-react';
import {
  AuthApiError,
  getAdminReviews,
  moderateAdminReview,
  type AdminReviewItem,
  type AdminReviewPage,
} from '../../api';
import AdminStatusBadge from '../../components/AdminStatusBadge';
import FormField from '../../components/FormField';
import FormMessage from '../../components/FormMessage';
import ListPagination from '../../components/ListPagination';
import ListSearchForm from '../../components/ListSearchForm';
import UnderlineTabs, { underlineTabId, underlineTabPanelId } from '../../components/UnderlineTabs';
import { useToast } from '../../components/ToastProvider';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import {
  ADMIN_PAGE_SIZE_OPTIONS,
  patchListQuery,
  readAdminPageSize,
  readPositivePage,
} from '../../lib/list-query';
import useListFilterDraft from '../../lib/useListFilterDraft';

type StatusFilter = '' | 'PENDING' | 'APPROVED' | 'REJECTED';
type StatusTab = 'ALL' | Exclude<StatusFilter, ''>;
type Decision = 'APPROVE' | 'REJECT';

const statusOptions: Array<{ value: StatusTab; label: string }> = [
  { value: 'ALL', label: 'Tất cả' },
  { value: 'PENDING', label: 'Chờ duyệt' },
  { value: 'APPROVED', label: 'Đã hiển thị' },
  { value: 'REJECTED', label: 'Đã từ chối' },
];

const statusLabels: Record<'PENDING' | 'APPROVED' | 'REJECTED', string> = {
  PENDING: 'Chờ duyệt',
  APPROVED: 'Đã hiển thị',
  REJECTED: 'Đã từ chối',
};

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(date);
}

function statusTone(status: AdminReviewItem['status']): 'attention' | 'positive' | 'negative' {
  if (status === 'APPROVED') return 'positive';
  if (status === 'REJECTED') return 'negative';
  return 'attention';
}

function Rating({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-1" aria-label={`${value} trên 5 sao`}>
      {Array.from({ length: 5 }, (_, index) => (
        <Star
          key={index}
          aria-hidden="true"
          className={`size-4 ${index < value ? 'fill-warning text-warning' : 'text-line-hover'}`}
        />
      ))}
    </span>
  );
}

export default function AdminReviewModerationPage() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawStatus = searchParams.get('status') ?? '';
  const status: StatusFilter =
    rawStatus === 'PENDING' || rawStatus === 'APPROVED' || rawStatus === 'REJECTED' ? rawStatus : '';
  const q = searchParams.get('q') ?? '';
  const page = readPositivePage(searchParams.get('page'));
  const limit = readAdminPageSize(searchParams.get('limit'));
  const [filterDraft, setFilterDraft] = useListFilterDraft({ q });
  const [data, setData] = useState<AdminReviewPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [activeReview, setActiveReview] = useState<AdminReviewItem | null>(null);
  const [decision, setDecision] = useState<Decision>('APPROVE');
  const [reason, setReason] = useState('');
  const [moderationError, setModerationError] = useState('');
  const [moderationKey, setModerationKey] = useState('');
  const [saving, setSaving] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void getAdminReviews({ status, q, page, limit })
      .then((next) => {
        if (!current) return;
        setData(next);
        if (next.page !== page) patchListQuery(setSearchParams, { page: next.page }, null);
      })
      .catch((reason: unknown) => {
        if (!current) return;
        setData(null);
        setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được danh sách đánh giá.');
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [status, q, page, limit, reload, setSearchParams]);

  function openReview(review: AdminReviewItem, trigger: HTMLButtonElement) {
    triggerRef.current = trigger;
    setActiveReview(review);
    setDecision('APPROVE');
    setReason('');
    setModerationError('');
    setModerationKey(`review-moderation-${crypto.randomUUID()}`);
  }

  function closeDialog() {
    setActiveReview(null);
    setSaving(false);
    const trigger = triggerRef.current;
    window.requestAnimationFrame(() => {
      if (trigger?.isConnected) trigger.focus();
    });
  }

  function selectStatus(nextStatus: StatusFilter) {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (nextStatus) next.set('status', nextStatus);
      else next.delete('status');
      next.delete('page');
      return next;
    });
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextQ = filterDraft.q.trim();
    setFilterDraft({ q: nextQ });
    if (nextQ === q && page === 1 && !searchParams.has('page')) return;
    patchListQuery(setSearchParams, { q: nextQ || undefined });
  }

  function clearFilters() {
    setFilterDraft({ q: '' });
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('q');
        next.delete('status');
        next.delete('page');
        return next;
      },
      { replace: true },
    );
  }

  async function submitModeration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeReview || saving || !canModerate) return;
    if (decision === 'REJECT' && !reason.trim()) {
      setModerationError('Nhập lý do từ chối để ADMIN khác có thể đối chiếu.');
      return;
    }
    setSaving(true);
    setModerationError('');
    try {
      await moderateAdminReview(activeReview.id, {
        expectedVersion: activeReview.version,
        decision,
        ...(decision === 'REJECT' ? { reason: reason.trim() } : {}),
        idempotencyKey: moderationKey,
      });
      toast.success({
        title: decision === 'APPROVE' ? 'Đã duyệt đánh giá' : 'Đã từ chối đánh giá',
        message:
          decision === 'APPROVE'
            ? 'Đánh giá sẽ hiển thị công khai trên sản phẩm.'
            : 'Đánh giá sẽ không hiển thị công khai.',
      });
      closeDialog();
      setReload((value) => value + 1);
    } catch (reason: unknown) {
      setModerationError(
        reason instanceof AuthApiError ? reason.message : 'Chưa lưu được quyết định. Vui lòng thử lại.',
      );
    } finally {
      setSaving(false);
    }
  }

  const items = data?.items ?? [];
  const canModerate = activeReview?.status === 'PENDING';

  return (
    <section aria-labelledby="admin-reviews-heading" className="mx-auto max-w-screen-2xl">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 id="admin-reviews-heading" className="text-3xl font-semibold tracking-tight text-ink">
            Đánh giá sản phẩm
          </h1>
          <p className="mt-2 text-sm leading-6 text-secondary-text">
            Chỉ đánh giá từ đơn đã giao được phép hiển thị. Mọi nội dung mới đều chờ ADMIN duyệt.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() => setReload((value) => value + 1)}
        >
          <RefreshCw aria-hidden="true" />
          Tải lại
        </Button>
      </header>

      <div className="mt-6 border border-border bg-surface">
        <div className="border-b border-line px-4 pt-4 sm:px-6">
          <UnderlineTabs
            id="admin-review-status"
            label="Trạng thái đánh giá"
            value={status || 'ALL'}
            options={statusOptions}
            onChange={(value) => selectStatus(value === 'ALL' ? '' : value)}
          />
        </div>
        <div
          id={underlineTabPanelId('admin-review-status', status || 'ALL')}
          role="tabpanel"
          aria-labelledby={underlineTabId('admin-review-status', status || 'ALL')}
          className="grid min-w-0 gap-5 p-4 sm:p-6"
          aria-busy={loading}
        >
          <ListSearchForm
            id="admin-review-q"
            label="Tìm đánh giá"
            value={filterDraft.q}
            onChange={(value) => setFilterDraft({ q: value })}
            onSubmit={applyFilters}
            onClear={clearFilters}
            clearDisabled={!q && !status}
            placeholder="Tên sản phẩm, SKU hoặc nội dung"
            className="w-full"
            fieldsClassName="sm:grid-cols-[minmax(0,1fr)_9rem_auto]"
            inlineActions
          >
            <FormField id="admin-review-status-select" label="Trạng thái">
              <select
                id="admin-review-status-select"
                value={status}
                onChange={(event) => selectStatus(event.target.value as StatusFilter)}
                className="h-12 w-full rounded-md border border-input bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <option value="">Tất cả trạng thái</option>
                <option value="PENDING">Chờ duyệt</option>
                <option value="APPROVED">Đã hiển thị</option>
                <option value="REJECTED">Đã từ chối</option>
              </select>
            </FormField>
          </ListSearchForm>

          {error && (
            <FormMessage
              title="Chưa tải được đánh giá"
              message={error}
              action={
                <Button type="button" variant="outline" onClick={() => setReload((value) => value + 1)}>
                  Thử lại
                </Button>
              }
            />
          )}

          {loading && !data && (
            <p role="status" className="py-8 text-center text-sm text-secondary-text">
              Đang tải đánh giá…
            </p>
          )}

          {!loading && !error && items.length === 0 && (
            <p
              role="status"
              className="border border-line bg-surface-muted px-4 py-8 text-center text-sm text-secondary-text"
            >
              Không có đánh giá nào phù hợp bộ lọc hiện tại.
            </p>
          )}

          {items.length > 0 && (
            <>
              <div className="hidden min-w-0 overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-y border-line text-xs font-medium uppercase tracking-wide text-secondary-text">
                      <th scope="col" className="px-3 py-3">
                        Sản phẩm
                      </th>
                      <th scope="col" className="px-3 py-3">
                        Đánh giá
                      </th>
                      <th scope="col" className="px-3 py-3">
                        Trạng thái
                      </th>
                      <th scope="col" className="px-3 py-3">
                        Thời điểm
                      </th>
                      <th scope="col" className="px-3 py-3 text-right">
                        Thao tác
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {items.map((review) => (
                      <tr key={review.id} className="align-top">
                        <td className="min-w-44 px-3 py-4">
                          <p className="m-0 font-medium text-ink">{review.productName}</p>
                          <p className="mt-1 m-0 text-xs text-secondary-text">
                            {review.sku ?? 'Không có SKU'}
                          </p>
                        </td>
                        <td className="min-w-64 px-3 py-4">
                          <div className="flex flex-wrap items-center gap-2">
                            <Rating value={review.rating} />
                            <span className="text-xs text-secondary-text">
                              {review.reviewerName}
                              {review.reviewerLabel === 'Khách hàng đã mua'
                                ? ' · Đã mua hàng'
                                : ' · Ý kiến về thiết kế'}
                            </span>
                          </div>
                          <p className="m-0 mt-1 font-medium text-ink">
                            {review.title || 'Không có tiêu đề'}
                          </p>
                          <p className="m-0 mt-1 max-h-24 overflow-y-auto break-words text-secondary-text">
                            {review.content}
                          </p>
                        </td>
                        <td className="px-3 py-4">
                          <AdminStatusBadge tone={statusTone(review.status)}>
                            {statusLabels[review.status]}
                          </AdminStatusBadge>
                          {review.status === 'REJECTED' && review.rejectionReason && (
                            <p className="mt-2 max-w-48 break-words text-xs text-secondary-text">
                              {review.rejectionReason}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-4 text-secondary-text">
                          <p className="m-0">{formatDateTime(review.submittedAt)}</p>
                          {review.reviewedAt && (
                            <p className="mt-1 m-0 text-xs">Duyệt: {formatDateTime(review.reviewedAt)}</p>
                          )}
                        </td>
                        <td className="px-3 py-4 text-right">
                          <Button
                            type="button"
                            variant="outline"
                            className="min-h-11"
                            onClick={(event) => openReview(review, event.currentTarget)}
                          >
                            Xem &amp; duyệt
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <ul className="min-w-0 divide-y divide-line border-y border-line md:hidden">
                {items.map((review) => (
                  <li key={review.id} className="py-4">
                    <article className="grid gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Rating value={review.rating} />
                        <AdminStatusBadge tone={statusTone(review.status)}>
                          {statusLabels[review.status]}
                        </AdminStatusBadge>
                      </div>
                      <p className="m-0 font-medium text-ink">{review.productName}</p>
                      <dl className="m-0 grid gap-2 text-sm">
                        <div>
                          <dt className="text-xs font-medium text-secondary-text">SKU</dt>
                          <dd className="m-0 break-words text-ink">{review.sku ?? 'Không có SKU'}</dd>
                        </div>
                        <div>
                          <dt className="text-xs font-medium text-secondary-text">Tiêu đề</dt>
                          <dd className="m-0 break-words text-ink">{review.title || 'Không có tiêu đề'}</dd>
                        </div>
                        <div>
                          <dt className="text-xs font-medium text-secondary-text">Nội dung</dt>
                          <dd className="m-0 max-h-28 overflow-y-auto break-words text-ink">
                            {review.content}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs font-medium text-secondary-text">Người gửi</dt>
                          <dd className="m-0 text-ink">
                            {review.reviewerName} · {review.reviewerLabel}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs font-medium text-secondary-text">Thời điểm gửi</dt>
                          <dd className="m-0 text-ink">{formatDateTime(review.submittedAt)}</dd>
                        </div>
                        {review.rejectionReason && (
                          <div>
                            <dt className="text-xs font-medium text-secondary-text">Lý do từ chối</dt>
                            <dd className="m-0 break-words text-ink">{review.rejectionReason}</dd>
                          </div>
                        )}
                      </dl>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11"
                          onClick={(event) => openReview(review, event.currentTarget)}
                        >
                          Xem &amp; duyệt
                        </Button>
                      </div>
                    </article>
                  </li>
                ))}
              </ul>

              <ListPagination
                page={data?.page ?? page}
                pageSize={data?.pageSize ?? limit}
                totalItems={data?.totalItems ?? 0}
                label="đánh giá"
                onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage })}
                pageSizeOptions={ADMIN_PAGE_SIZE_OPTIONS}
                onPageSizeChange={(nextLimit) => patchListQuery(setSearchParams, { limit: nextLimit })}
              />
            </>
          )}
        </div>
      </div>

      <Dialog
        open={activeReview !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) closeDialog();
        }}
      >
        <DialogContent
          className="w-[min(40rem,calc(100vw-2rem))] max-h-[min(42rem,calc(100vh-2rem))] gap-5 overflow-y-auto p-5 sm:p-6"
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <DialogHeader className="gap-2">
            <DialogTitle>Duyệt đánh giá</DialogTitle>
            <DialogDescription>
              Chỉ nội dung đã được duyệt mới hiển thị công khai trên trang sản phẩm.
            </DialogDescription>
          </DialogHeader>
          {activeReview && (
            <form
              className="grid gap-4"
              onSubmit={(event) => void submitModeration(event)}
              aria-busy={saving}
            >
              <div className="grid gap-2 border-y border-line py-4">
                <Rating value={activeReview.rating} />
                <p className="m-0 font-medium text-ink">{activeReview.productName}</p>
                <p className="m-0 text-sm text-secondary-text">
                  {activeReview.sku ?? 'Không có SKU'} · {activeReview.reviewerName}
                </p>
                {activeReview.title && <p className="m-0 font-medium text-ink">{activeReview.title}</p>}
                <p className="m-0 max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-6 text-secondary-text">
                  {activeReview.content}
                </p>
                <p className="m-0 text-xs text-secondary-text">
                  Gửi lúc {formatDateTime(activeReview.submittedAt)} · Phiên bản {activeReview.version}
                </p>
              </div>
              {activeReview.status !== 'PENDING' && (
                <FormMessage
                  variant="info"
                  title={
                    activeReview.status === 'APPROVED' ? 'Đánh giá đang hiển thị' : 'Đánh giá đã bị từ chối'
                  }
                  message="Đánh giá này đã được xử lý. Chỉ các đánh giá đang chờ duyệt mới có thể đổi quyết định."
                />
              )}
              {moderationError && <FormMessage title="Chưa lưu được quyết định" message={moderationError} />}
              <FormField id="admin-review-decision" label="Quyết định">
                <select
                  id="admin-review-decision"
                  value={decision}
                  disabled={saving || !canModerate}
                  onChange={(event) => {
                    setDecision(event.target.value as Decision);
                    setModerationError('');
                  }}
                  className="h-11 w-full rounded-md border border-input bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <option value="APPROVE">Duyệt hiển thị</option>
                  <option value="REJECT">Từ chối</option>
                </select>
              </FormField>
              {decision === 'REJECT' && (
                <FormField id="admin-review-reason" label="Lý do từ chối">
                  <textarea
                    id="admin-review-reason"
                    rows={3}
                    maxLength={500}
                    required
                    disabled={saving || !canModerate}
                    value={reason}
                    onChange={(event) => {
                      setReason(event.target.value);
                      setModerationError('');
                    }}
                    className="w-full rounded-md border border-input bg-surface px-3 py-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  />
                </FormField>
              )}
              <DialogFooter className="border-t border-line pt-4">
                <Button type="button" variant="outline" disabled={saving} onClick={closeDialog}>
                  Hủy
                </Button>
                <Button
                  type="submit"
                  variant={decision === 'REJECT' ? 'destructive' : 'default'}
                  disabled={saving || !canModerate}
                >
                  {saving ? 'Đang lưu…' : decision === 'APPROVE' ? 'Duyệt hiển thị' : 'Từ chối đánh giá'}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
