import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useLocation } from 'react-router';
import { ChevronDown, MessageSquare, Pencil, Star, ThumbsUp, X } from 'lucide-react';
import {
  AuthApiError,
  catalogImageSrc,
  createProductReview,
  getCatalogProductReviews,
  getMyHelpfulReviews,
  getReviewEligibility,
  listMyReviews,
  toggleReviewHelpful,
  updateProductReview,
  uploadReviewImage,
  type CatalogProductReview,
  type CatalogProductReviewPage,
  type CustomerReview,
  type ProductReviewSummary,
  type ReviewEligibility,
  type ReviewRating,
} from '../api';
import FormMessage from '../components/FormMessage';
import ListPagination from '../components/ListPagination';
import LoginRequiredDialog from '../components/LoginRequiredDialog';
import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { useToast } from '../components/ToastProvider';
import { CatalogEmpty, CatalogLoading } from './CatalogStates';
import {
  buildReviewSummaryView,
  reviewDateLabel,
  REVIEW_TITLE_NONE,
  reviewTitleOptions,
  reviewVariantLabel,
  reviewerInitials,
  type ReviewFilter,
} from './review-display';

const PAGE_SIZE = 5;
const MY_REVIEWS_PAGE_SIZE = 3;
const FILTERS: ReviewFilter[] = ['ALL', 5, 4, 3, 2, 1];
const RATING_OPTIONS: ReviewRating[] = [1, 2, 3, 4, 5];
const SORT_OPTIONS: { value: 'newest' | 'oldest' | 'highest' | 'lowest' | 'helpful'; label: string }[] = [
  { value: 'newest', label: 'Mới nhất' },
  { value: 'oldest', label: 'Cũ nhất' },
  { value: 'highest', label: 'Điểm cao nhất' },
  { value: 'lowest', label: 'Điểm thấp nhất' },
  { value: 'helpful', label: 'Hữu ích nhất' },
];

function filterLabel(filter: ReviewFilter): string {
  return filter === 'ALL' ? 'Tất cả' : `${filter} sao`;
}

function reviewStatusMeta(status: CustomerReview['status']): { label: string; className: string } {
  if (status === 'APPROVED')
    return { label: 'Đã duyệt', className: 'border-line-success bg-surface-success text-success' };
  if (status === 'PENDING') return { label: 'Chờ duyệt', className: 'bg-surface-warning text-warning' };
  return { label: 'Bị từ chối', className: 'border-line-error bg-surface-error text-error' };
}

interface Draft {
  orderItemId: string;
  rating: ReviewRating | 0;
  title: string;
  content: string;
  images: string[];
}

const emptyDraft: Draft = { orderItemId: '', rating: 0, title: '', content: '', images: [] };

export default function ReviewsSection({
  slug,
  productId,
  productName,
  productImage,
  summary,
  isCustomer,
  isGuest,
  onSummaryChange,
}: {
  slug: string;
  productId: string;
  productName: string;
  productImage?: { url: string; altText?: string } | null;
  summary: ProductReviewSummary;
  isCustomer: boolean;
  isGuest: boolean;
  onSummaryChange: (next: ProductReviewSummary) => void;
}) {
  const location = useLocation();
  const toast = useToast();
  const [filter, setFilter] = useState<ReviewFilter>('ALL');
  const [hasImagesOnly, setHasImagesOnly] = useState(false);
  const [sort, setSort] = useState<'newest' | 'oldest' | 'highest' | 'lowest' | 'helpful'>('newest');
  const [page, setPage] = useState(1);
  const [reviews, setReviews] = useState<CatalogProductReviewPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [eligibility, setEligibility] = useState<ReviewEligibility | null>(null);
  const [myReviews, setMyReviews] = useState<CustomerReview[]>([]);
  const [customerLoading, setCustomerLoading] = useState(false);
  const [customerError, setCustomerError] = useState('');
  const [customerReloadKey, setCustomerReloadKey] = useState(0);

  const [helpfulIds, setHelpfulIds] = useState<Set<string>>(new Set());
  const [helpfulPending, setHelpfulPending] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [lightbox, setLightbox] = useState<{
    images: string[];
    index: number;
    imageSource?: 'CATALOG' | 'CUSTOMER';
  } | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  // Uploaded review images stay READY (not public) until the review is saved, so the
  // server URL cannot be previewed yet. Keep a local blob URL per uploaded asset.
  const [imagePreviews, setImagePreviews] = useState<Record<string, string>>({});
  const imagePreviewsRef = useRef<Record<string, string>>({});

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerReview | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [hoverRating, setHoverRating] = useState<ReviewRating | 0>(0);
  const idempotencyKeyRef = useRef('');
  const [loginOpen, setLoginOpen] = useState(false);
  const loginTriggerRef = useRef<HTMLButtonElement>(null);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const [myReviewsPage, setMyReviewsPage] = useState(1);
  const draftSnapshotRef = useRef<Draft | null>(null);

  function resetImagePreviews() {
    for (const preview of Object.values(imagePreviewsRef.current)) URL.revokeObjectURL(preview);
    imagePreviewsRef.current = {};
    setImagePreviews({});
  }

  function forgetImagePreview(serverUrl: string) {
    const next = { ...imagePreviewsRef.current };
    const preview = next[serverUrl];
    if (preview) URL.revokeObjectURL(preview);
    delete next[serverUrl];
    imagePreviewsRef.current = next;
    setImagePreviews(next);
  }

  useEffect(
    () => () => {
      for (const preview of Object.values(imagePreviewsRef.current)) URL.revokeObjectURL(preview);
    },
    [],
  );

  const loadReviews = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await getCatalogProductReviews(slug, {
        rating: filter === 'ALL' ? '' : filter,
        sort,
        hasImages: hasImagesOnly,
        page,
        limit: PAGE_SIZE,
      });
      setReviews(result);
      onSummaryChange(result.summary);
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được đánh giá. Hãy thử lại.');
    } finally {
      setLoading(false);
    }
  }, [slug, filter, hasImagesOnly, sort, page, reloadKey, onSummaryChange]);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews]);

  const loadCustomerState = useCallback(async () => {
    if (!isCustomer) return;
    setCustomerLoading(true);
    setCustomerError('');
    try {
      const [eligible, own, helpful] = await Promise.all([
        getReviewEligibility(productId),
        listMyReviews(productId, { limit: 50 }),
        getMyHelpfulReviews(productId),
      ]);
      setEligibility(eligible);
      setMyReviews(own.items.filter((item) => item.productId === productId));
      setHelpfulIds(new Set(helpful));
    } catch (reason) {
      setEligibility(null);
      setMyReviews([]);
      setHelpfulIds(new Set());
      setCustomerError(
        reason instanceof AuthApiError ? reason.message : 'Chưa tải được thông tin đánh giá của bạn.',
      );
    } finally {
      setCustomerLoading(false);
    }
  }, [isCustomer, productId, customerReloadKey]);

  useEffect(() => {
    void loadCustomerState();
  }, [loadCustomerState]);
  useEffect(() => {
    setMyReviewsPage(1);
  }, [myReviews]);

  function openForm(review: CustomerReview | null) {
    setFormError('');
    resetImagePreviews();
    const nextDraft: Draft = review
      ? {
          orderItemId: review.orderItemId ?? '',
          rating: review.rating,
          title: review.title,
          content: review.content,
          images: review.images ?? [],
        }
      : { ...emptyDraft, orderItemId: eligibility?.items[0]?.orderItemId ?? '' };
    setEditing(review);
    setDraft(nextDraft);
    draftSnapshotRef.current = nextDraft;
    if (!review && !idempotencyKeyRef.current) {
      idempotencyKeyRef.current =
        globalThis.crypto?.randomUUID?.() ?? `review-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }
    setFormOpen(true);
  }

  function draftHasUnsavedChanges(): boolean {
    const snapshot = draftSnapshotRef.current;
    if (!snapshot) return false;
    return (
      snapshot.rating !== draft.rating ||
      snapshot.title.trim() !== draft.title.trim() ||
      snapshot.content.trim() !== draft.content.trim() ||
      snapshot.orderItemId !== draft.orderItemId ||
      snapshot.images.join('|') !== draft.images.join('|')
    );
  }

  function closeForm() {
    resetImagePreviews();
    setFormOpen(false);
    setEditing(null);
    setDraft(emptyDraft);
    draftSnapshotRef.current = null;
    setFormError('');
    setCloseConfirmOpen(false);
  }

  function requestCloseForm() {
    if (draftHasUnsavedChanges()) {
      setCloseConfirmOpen(true);
      return;
    }
    closeForm();
  }

  function handleDialogOpenChange(nextOpen: boolean) {
    if (nextOpen) {
      setFormOpen(true);
      return;
    }
    requestCloseForm();
  }

  async function submitForm() {
    if (!draft.rating) {
      setFormError('Chọn số sao trước khi gửi đánh giá.');
      return;
    }
    if (draft.title.trim().length > 120) {
      setFormError('Tiêu đề không được vượt quá 120 ký tự.');
      return;
    }
    if (draft.content.trim().length < 20 || draft.content.trim().length > 2000) {
      setFormError('Nội dung cần từ 20 đến 2000 ký tự.');
      return;
    }
    if (!editing && !draft.orderItemId) {
      setFormError('Chọn mặt hàng đã mua để gửi đánh giá.');
      return;
    }
    const title = draft.title.trim();
    setSubmitting(true);
    setFormError('');
    try {
      if (editing) {
        await updateProductReview(editing.id, {
          expectedVersion: editing.version,
          rating: draft.rating,
          ...(title ? { title } : {}),
          content: draft.content.trim(),
          imageUrls: draft.images,
        });
      } else {
        await createProductReview({
          orderItemId: draft.orderItemId,
          rating: draft.rating,
          ...(title ? { title } : {}),
          content: draft.content.trim(),
          imageUrls: draft.images,
          idempotencyKey: idempotencyKeyRef.current,
        });
      }
      idempotencyKeyRef.current = '';
      closeForm();
      toast.success('Đã gửi đánh giá', 'Đánh giá của bạn đang chờ ADMIN duyệt trước khi hiển thị công khai.');
      setCustomerReloadKey((value) => value + 1);
      setReloadKey((value) => value + 1);
    } catch (reason) {
      setFormError(reason instanceof AuthApiError ? reason.message : 'Chưa gửi được đánh giá. Hãy thử lại.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleHelpful(reviewId: string) {
    if (!isCustomer) {
      setLoginOpen(true);
      return;
    }
    if (helpfulPending.has(reviewId)) return;
    setHelpfulPending((current) => new Set(current).add(reviewId));
    try {
      const result = await toggleReviewHelpful(reviewId);
      setHelpfulIds((current) => {
        const next = new Set(current);
        if (result.helpful) next.add(reviewId);
        else next.delete(reviewId);
        return next;
      });
      setReviews((current) =>
        current
          ? {
              ...current,
              items: current.items.map((item) =>
                item.id === reviewId ? { ...item, helpfulCount: result.helpfulCount } : item,
              ),
            }
          : current,
      );
    } catch (reason) {
      toast.error('Chưa cập nhật được', reason instanceof AuthApiError ? reason.message : 'Hãy thử lại.');
    } finally {
      setHelpfulPending((current) => {
        const next = new Set(current);
        next.delete(reviewId);
        return next;
      });
    }
  }

  async function handleImageSelect(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!files.length) return;
    if (draft.images.length + files.length > 5) {
      toast.error('Quá nhiều ảnh', 'Đánh giá chỉ được kèm tối đa 5 ảnh.');
      return;
    }
    setUploadingImage(true);
    try {
      const uploaded: string[] = [];
      for (const file of files) {
        const result = await uploadReviewImage(file);
        uploaded.push(result.url);
      }
      const previews = { ...imagePreviewsRef.current };
      for (let index = 0; index < uploaded.length; index += 1) {
        const file = files[index];
        if (!file) continue;
        previews[uploaded[index]!] = URL.createObjectURL(file);
      }
      imagePreviewsRef.current = previews;
      setImagePreviews(previews);
      setDraft((current) => ({ ...current, images: [...current.images, ...uploaded] }));
    } catch (reason) {
      toast.error('Chưa tải được ảnh', reason instanceof AuthApiError ? reason.message : 'Hãy thử lại.');
    } finally {
      setUploadingImage(false);
    }
  }

  const view = buildReviewSummaryView(summary);
  const loginReturn = `${location.pathname}${location.search}${location.hash}`;

  const starRows = view.distribution; // 5..1

  const totalMyReviewPages = Math.max(1, Math.ceil(myReviews.length / MY_REVIEWS_PAGE_SIZE));
  const visibleMyReviews = myReviews.slice(
    (myReviewsPage - 1) * MY_REVIEWS_PAGE_SIZE,
    myReviewsPage * MY_REVIEWS_PAGE_SIZE,
  );

  return (
    <section aria-labelledby="reviews-heading" className="mt-12 border-t border-line-accent pt-8">
      <h2 id="reviews-heading" className="text-xl font-semibold tracking-tight text-ink">
        Nhận xét về sản phẩm
      </h2>

      <div className="mt-5 grid gap-8 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
        {/* Overview */}
        <div aria-label="Tổng hợp đánh giá" className="rounded-lg border border-line bg-surface p-5">
          {view.count > 0 ? (
            <>
              <div className="flex items-baseline gap-2">
                <span className="text-4xl font-semibold text-forest tabular-nums">
                  {view.averageLabel ?? '—'}
                </span>
                <span className="text-sm text-secondary-text">/ 5</span>
              </div>
              <div
                className="mt-1 flex items-center gap-1 text-star"
                aria-label={`Điểm trung bình ${view.averageLabel ?? ''}`}
              >
                {Array.from({ length: 5 }).map((_, index) => {
                  const value = summary.average ?? 0;
                  const filled = index + 1 <= Math.round(value);
                  return (
                    <Star
                      key={index}
                      aria-hidden="true"
                      className={`size-4 ${filled ? 'fill-current' : ''}`}
                    />
                  );
                })}
              </div>
              <p className="mt-1 text-sm text-secondary-text">{view.count} đánh giá đã được duyệt</p>
              {summary.helpfulCount > 0 && (
                <p className="mt-1 text-xs text-secondary-text">
                  {summary.helpfulCount} lượt đánh dấu hữu ích
                </p>
              )}
              {summary.reviewsWithImages > 0 && (
                <p className="mt-1 text-xs text-secondary-text">
                  {summary.reviewsWithImages} đánh giá có hình ảnh
                </p>
              )}

              <ul className="mt-4 grid gap-2">
                {starRows.map((row) => {
                  const active = filter === row.rating;
                  return (
                    <li key={row.rating}>
                      <button
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setFilter(row.rating);
                          setPage(1);
                        }}
                        className="grid w-full grid-cols-[3.25rem_minmax(0,1fr)_3rem] items-center gap-2 text-xs text-secondary-text hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        <span>{row.rating} sao</span>
                        <span
                          aria-hidden="true"
                          className="h-2 w-full overflow-hidden rounded-pill bg-surface-muted"
                        >
                          <span
                            className="block h-full rounded-pill bg-forest motion-safe:transition-[width] duration-300"
                            style={{ width: `${row.percent}%` }}
                          />
                        </span>
                        <span className="text-right tabular-nums">{row.count}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <p className="text-sm text-secondary-text" role="status">
              Chưa có đánh giá được duyệt.
            </p>
          )}
        </div>

        {/* List */}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Lọc đánh giá theo số sao"
              className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {FILTERS.map((option) => (
                <Button
                  key={option}
                  type="button"
                  size="sm"
                  variant={filter === option ? 'default' : 'outline'}
                  aria-pressed={filter === option}
                  className="shrink-0"
                  onClick={() => {
                    setFilter(option);
                    setPage(1);
                  }}
                >
                  {filterLabel(option)}
                </Button>
              ))}
            </div>
            <Button
              type="button"
              size="sm"
              variant={hasImagesOnly ? 'default' : 'outline'}
              aria-pressed={hasImagesOnly}
              className="shrink-0"
              onClick={() => {
                setHasImagesOnly((value) => !value);
                setPage(1);
              }}
            >
              Có hình ảnh
            </Button>
            <div className="shrink-0">
              <Select
                value={sort}
                onValueChange={(value) => {
                  setSort(value as typeof sort);
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Sắp xếp đánh giá" className="min-h-11 min-w-[10.5rem] bg-surface">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SORT_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {loading ? (
            <div className="mt-5">
              <CatalogLoading>Đang tải đánh giá…</CatalogLoading>
            </div>
          ) : error ? (
            <div className="mt-5">
              <FormMessage
                title="Chưa tải được đánh giá"
                message={error}
                action={
                  <Button type="button" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>
                    Thử lại
                  </Button>
                }
              />
            </div>
          ) : reviews && reviews.items.length === 0 ? (
            <div className="mt-5">
              {filter === 'ALL' ? (
                <div className="rounded-lg border border-dashed border-line bg-surface p-10 text-center">
                  <p className="text-sm font-medium text-ink">Sản phẩm chưa có đánh giá</p>
                  <p className="mt-1 text-sm text-secondary-text">
                    Hãy là người đầu tiên chia sẻ trải nghiệm của bạn về sản phẩm này.
                  </p>
                </div>
              ) : (
                <CatalogEmpty>{`Chưa có đánh giá ${filter} sao nào được duyệt.`}</CatalogEmpty>
              )}
            </div>
          ) : (
            <ul className="mt-5 grid gap-4">
              {(reviews?.items ?? []).map((review: CatalogProductReview) => {
                const isExpanded = expanded.has(review.id);
                const isHelpful = helpfulIds.has(review.id);
                const helpfulBusy = helpfulPending.has(review.id);
                return (
                  <li key={review.id} className="rounded-lg border border-line bg-surface p-4 sm:p-5">
                    <article
                      aria-label={`Đánh giá ${review.rating} sao${review.title ? `: ${review.title}` : ''}`}
                    >
                      <div className="lg:flex lg:items-start lg:gap-8">
                        <div className="min-w-0 flex-1">
                          <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span
                              className="inline-flex size-9 items-center justify-center rounded-full bg-surface-muted text-sm font-semibold text-forest"
                              aria-hidden="true"
                            >
                              {reviewerInitials(review.reviewerName)}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-ink">{review.reviewerName}</p>
                              <p className="text-xs text-secondary-text">{review.reviewerLabel}</p>
                              <p className="text-xs text-secondary-text">
                                {reviewDateLabel(review.createdAt)}
                              </p>
                            </div>
                          </header>

                          <div
                            className="mt-3 flex items-center gap-1 text-star"
                            aria-label={`${review.rating} trên 5 sao`}
                          >
                            {Array.from({ length: 5 }).map((_, index) => (
                              <Star
                                key={index}
                                aria-hidden="true"
                                className={`size-4 ${index < review.rating ? 'fill-current' : 'opacity-30'}`}
                              />
                            ))}
                            <span className="ml-2 text-sm font-semibold text-ink">{review.rating}/5</span>
                          </div>

                          {review.title && (
                            <h3 className="mt-2 break-words text-base font-semibold text-ink">
                              {review.title}
                            </h3>
                          )}
                          <p
                            className={`mt-2 whitespace-pre-line break-words text-sm leading-6 text-secondary-text ${isExpanded ? '' : 'line-clamp-3'}`}
                          >
                            {review.content}
                          </p>
                          {review.content.length > 180 && (
                            <button
                              type="button"
                              className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-forest hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                              onClick={() =>
                                setExpanded((current) => {
                                  const next = new Set(current);
                                  if (next.has(review.id)) next.delete(review.id);
                                  else next.add(review.id);
                                  return next;
                                })
                              }
                              aria-expanded={isExpanded}
                            >
                              {isExpanded ? 'Thu gọn' : 'Xem thêm'}
                              <ChevronDown
                                aria-hidden="true"
                                className={`size-4 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                              />
                            </button>
                          )}

                          {reviewVariantLabel(review.variantAttributes) && (
                            <p className="mt-2 text-xs text-secondary-text">
                              {reviewVariantLabel(review.variantAttributes)}
                            </p>
                          )}

                          <footer className="mt-3 flex flex-wrap items-center gap-3">
                            <button
                              type="button"
                              disabled={helpfulBusy}
                              aria-pressed={isHelpful}
                              onClick={() => void handleHelpful(review.id)}
                              className={`inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                                isHelpful
                                  ? 'border-forest bg-surface-success text-forest'
                                  : 'border-line bg-surface text-secondary-text hover:text-ink hover:border-forest/60'
                              }`}
                            >
                              <ThumbsUp aria-hidden="true" className="size-4" />
                              Hữu ích
                              {review.helpfulCount > 0 && (
                                <span className="tabular-nums">({review.helpfulCount})</span>
                              )}
                            </button>
                          </footer>
                        </div>

                        {review.images && review.images.length > 0 && (
                          <div className="mt-3 shrink-0 lg:mt-0 lg:w-28">
                            {review.imageSource === 'CATALOG' && (
                              <p className="mb-1 text-xs text-secondary-text">Ảnh sản phẩm</p>
                            )}
                            <div className="flex flex-wrap gap-2">
                              {review.images.slice(0, 4).map((url, index) => {
                                const remaining = review.images.length - 4;
                                const isLast = index === 3 && remaining > 0;
                                return (
                                  <button
                                    key={`${url}-${index}`}
                                    type="button"
                                    className="relative size-28 overflow-hidden rounded-md border border-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                                    onClick={() =>
                                       setLightbox({
                                         images: review.images,
                                         index: isLast ? 3 : index,
                                         imageSource: review.imageSource,
                                       })
                                    }
                                    aria-label={`Xem ${review.imageSource === 'CATALOG' ? 'ảnh sản phẩm' : 'ảnh đánh giá'} ${index + 1} của ${review.images.length}`}
                                  >
                                    <img
                                      src={catalogImageSrc(url)}
                                      alt={`${review.imageSource === 'CATALOG' ? 'Ảnh sản phẩm' : 'Ảnh đánh giá'} ${index + 1}`}
                                      className="size-full object-cover"
                                      loading="lazy"
                                    />
                                    {isLast && (
                                      <span className="absolute inset-0 grid place-items-center bg-scrim/60 text-sm font-semibold text-art-ink">
                                        +{remaining + 1}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    </article>
                  </li>
                );
              })}
            </ul>
          )}

          {!error && reviews && reviews.totalItems > 0 && (
            <div className="mt-5">
              <ListPagination
                page={page}
                pageSize={reviews.pageSize || PAGE_SIZE}
                totalItems={reviews.totalItems}
                onPageChange={setPage}
                label="đánh giá"
                showOnlyWhenMultiplePages
                showPageNumbers
              />
            </div>
          )}
        </div>
      </div>

      <div className="mt-8 border-t border-line pt-6">
        <h3 className="text-base font-semibold text-ink">Đánh giá của bạn</h3>
        {isGuest && (
          <>
            <Button
              ref={loginTriggerRef}
              type="button"
              variant="outline"
              className="mt-3"
              aria-haspopup="dialog"
              aria-expanded={loginOpen}
              onClick={() => setLoginOpen(true)}
            >
              Đăng nhập để đánh giá
            </Button>
            <LoginRequiredDialog
              open={loginOpen}
              title="Cần đăng nhập để đánh giá"
              description={`Đăng nhập để viết đánh giá cho “${productName}”.`}
              impact="Chỉ khách đã mua và nhận hàng mới gửi được đánh giá. Sau khi đăng nhập, bạn quay lại sản phẩm để tiếp tục."
              returnTo={loginReturn}
              triggerRef={loginTriggerRef}
              onOpenChange={setLoginOpen}
            />
          </>
        )}

        {isCustomer && customerLoading && (
          <p className="mt-3 text-sm text-secondary-text" role="status">
            Đang tải thông tin đánh giá của bạn…
          </p>
        )}
        {isCustomer && customerError && (
          <div className="mt-3">
            <FormMessage
              title="Chưa tải được thông tin đánh giá"
              message={customerError}
              action={
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCustomerReloadKey((value) => value + 1)}
                >
                  Thử lại
                </Button>
              }
            />
          </div>
        )}

        {isCustomer && !customerLoading && !customerError && myReviews.length > 0 && (
          <>
            <ul className="mt-3 grid gap-3">
              {visibleMyReviews.map((review, reviewIndex) => {
                const status = reviewStatusMeta(review.status);
                const reviewNumber = (myReviewsPage - 1) * MY_REVIEWS_PAGE_SIZE + reviewIndex + 1;
                return (
                  <li key={review.id} className="rounded-lg border border-line bg-surface p-4 sm:p-5">
                    <article aria-label={`Đánh giá ${reviewNumber}`}>
                      <header className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-ink">Đánh giá #{reviewNumber}</h4>
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-flex items-center rounded-pill border px-2.5 py-1 text-xs font-medium ${status.className}`}
                          >
                            {status.label}
                          </span>
                          {review.status === 'PENDING' && (
                            <Button
                              type="button"
                              variant="brandOutline"
                              size="sm"
                              className="h-8 min-h-8 px-2.5"
                              onClick={() => openForm(review)}
                            >
                              <Pencil aria-hidden="true" className="size-3.5" />
                              Sửa
                            </Button>
                          )}
                        </div>
                      </header>
                      <div
                        className="mt-3 flex items-center gap-1 text-star"
                        aria-label={`${review.rating} trên 5 sao`}
                      >
                        {Array.from({ length: 5 }).map((_, starIndex) => (
                          <Star
                            key={starIndex}
                            aria-hidden="true"
                            className={`size-4 ${starIndex < review.rating ? 'fill-current' : 'opacity-30'}`}
                          />
                        ))}
                        <span className="ml-2 text-sm font-semibold text-ink">{review.rating}/5</span>
                      </div>
                      {review.title && (
                        <h5 className="mt-2 text-base font-semibold text-ink">{review.title}</h5>
                      )}
                      <p className="mt-2 whitespace-pre-line break-words text-sm leading-6 text-secondary-text">
                        {review.content}
                      </p>
                      <p className="mt-2 text-xs text-secondary-text">
                        {reviewDateLabel(review.submittedAt)}
                      </p>
                      {review.status === 'REJECTED' && review.rejectionReason && (
                        <p className="mt-2 text-sm text-error-text">Lý do: {review.rejectionReason}</p>
                      )}
                    </article>
                  </li>
                );
              })}
            </ul>
            {totalMyReviewPages > 1 && (
              <nav
                aria-label="Phân trang đánh giá của bạn"
                className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4"
              >
                <p aria-live="polite" className="m-0 text-sm text-secondary-text">
                  Hiển thị {(myReviewsPage - 1) * MY_REVIEWS_PAGE_SIZE + 1}–
                  {Math.min(myReviewsPage * MY_REVIEWS_PAGE_SIZE, myReviews.length)} trên {myReviews.length}{' '}
                  đánh giá
                </p>
                <div className="flex flex-wrap items-center justify-end gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={myReviewsPage <= 1}
                    onClick={() => setMyReviewsPage((current) => Math.max(1, current - 1))}
                  >
                    Trang trước
                  </Button>
                  <ol className="flex items-center gap-1" aria-label="Các trang">
                    {Array.from({ length: totalMyReviewPages }, (_, index) => index + 1).map((pageNumber) => (
                      <li key={pageNumber}>
                        <Button
                          type="button"
                          variant={pageNumber === myReviewsPage ? 'default' : 'outline'}
                          aria-current={pageNumber === myReviewsPage ? 'page' : undefined}
                          className="min-h-11 min-w-11"
                          onClick={() => setMyReviewsPage(pageNumber)}
                        >
                          {pageNumber}
                        </Button>
                      </li>
                    ))}
                  </ol>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={myReviewsPage >= totalMyReviewPages}
                    onClick={() => setMyReviewsPage((current) => Math.min(totalMyReviewPages, current + 1))}
                  >
                    Trang sau
                  </Button>
                </div>
              </nav>
            )}
          </>
        )}

        {isCustomer && !customerLoading && !customerError && myReviews.length === 0 && (
          <div className="mt-3 rounded-lg border border-line bg-surface p-6 text-center">
            <span
              className="mx-auto inline-flex size-11 items-center justify-center rounded-full bg-surface-muted text-forest"
              aria-hidden="true"
            >
              <MessageSquare aria-hidden="true" className="size-5" />
            </span>
            <h4 className="mt-3 text-base font-semibold text-ink">Bạn chưa có đánh giá nào</h4>
            <p className="mt-1 text-sm text-secondary-text">
              Hãy chia sẻ trải nghiệm của bạn về sản phẩm này.
            </p>
            <Button type="button" variant="brandOutline" className="mt-4" onClick={() => openForm(null)}>
              <Pencil aria-hidden="true" className="size-4" />
              Viết đánh giá
            </Button>
          </div>
        )}

        {isCustomer &&
          !customerLoading &&
          !customerError &&
          myReviews.length > 0 &&
          Boolean(eligibility?.items.length) &&
          !formOpen && (
            <div className="mt-3 rounded-lg border border-line bg-surface p-4 sm:p-5">
              <p className="text-sm text-secondary-text">
                Bạn đã trải nghiệm sản phẩm? Hãy chia sẻ cảm nhận của bạn nhé!
              </p>
              <Button type="button" variant="brandOutline" className="mt-3" onClick={() => openForm(null)}>
                <Pencil aria-hidden="true" className="size-4" />
                Viết thêm đánh giá
              </Button>
            </div>
          )}

        {isCustomer && formOpen && (
          <Dialog open={formOpen} onOpenChange={handleDialogOpenChange}>
            <DialogContent
              aria-labelledby="review-dialog-title"
              aria-describedby="review-dialog-description"
              className="w-[min(42rem,calc(100vw-2rem))] gap-5 p-5 sm:p-6"
            >
              <div className="flex items-start justify-between gap-3">
                <DialogHeader className="gap-1">
                  <DialogTitle id="review-dialog-title" className="text-base">
                    {editing ? 'Sửa đánh giá của bạn' : 'Viết đánh giá sản phẩm'}
                  </DialogTitle>
                  <DialogDescription id="review-dialog-description" className="text-xs">
                    {editing
                      ? 'Cập nhật cảm nhận của bạn về sản phẩm này.'
                      : 'Chia sẻ trải nghiệm của bạn về sản phẩm này.'}
                  </DialogDescription>
                </DialogHeader>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="text-secondary-text hover:text-ink"
                  onClick={() => requestCloseForm()}
                  aria-label="Đóng"
                >
                  <X aria-hidden="true" />
                </Button>
              </div>
              <form
                className="grid gap-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submitForm();
                }}
              >
                {!editing && (
                  <div className="rounded-md bg-surface-success px-3 py-2 text-sm text-success">
                    Bạn đã mua sản phẩm này. Hãy chia sẻ cảm nhận của bạn nhé!
                  </div>
                )}
                <div className="flex items-center gap-3 rounded-md border border-line bg-surface p-3">
                  {productImage ? (
                    <img
                      src={catalogImageSrc(productImage.url)}
                      alt={productImage.altText || productName}
                      className="size-14 rounded-md object-cover"
                    />
                  ) : (
                    <span
                      className="inline-flex size-14 shrink-0 items-center justify-center rounded-md bg-surface-muted text-xs text-secondary-text"
                      aria-hidden="true"
                    >
                      SP
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink">{productName}</p>
                    {editing && reviewVariantLabel(editing.variantAttributes) ? (
                      <p className="mt-0.5 text-xs text-secondary-text">
                        {reviewVariantLabel(editing.variantAttributes)}
                      </p>
                    ) : null}
                  </div>
                </div>
                {!editing && eligibility && eligibility.items.length > 0 && (
                  <div className="grid gap-1.5">
                    <label htmlFor="review-order-item" className="text-sm font-medium text-ink">
                      Mặt hàng đã mua
                    </label>
                    <select
                      id="review-order-item"
                      value={draft.orderItemId}
                      onChange={(event) =>
                        setDraft((current) => ({ ...current, orderItemId: event.target.value }))
                      }
                      className="min-h-11 w-full rounded-md border border-line bg-surface px-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      <option value="">Chọn mặt hàng</option>
                      {eligibility.items.map((item) => (
                        <option key={item.orderItemId} value={item.orderItemId}>
                          {[item.productName, item.sku].filter(Boolean).join(' — ') || 'Mặt hàng đã mua'}
                          {item.remainingReviews > 1 ? ` (còn ${item.remainingReviews} lượt đánh giá)` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <fieldset>
                  <legend className="text-sm font-medium text-ink">
                    Số sao{' '}
                    <span className="text-error-text" aria-hidden="true">
                      *
                    </span>
                  </legend>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {RATING_OPTIONS.map((rating) => {
                      const active = draft.rating === rating;
                      const effectiveRating = hoverRating > 0 ? hoverRating : draft.rating;
                      const preview = effectiveRating > 0 && rating <= effectiveRating;
                      return (
                        <button
                          key={rating}
                          type="button"
                          aria-pressed={active}
                          aria-label={`${rating} sao`}
                          onClick={() => setDraft((current) => ({ ...current, rating }))}
                          onMouseEnter={() => setHoverRating(rating)}
                          onMouseLeave={() => setHoverRating(0)}
                          onFocus={() => setHoverRating(rating)}
                          onBlur={() => setHoverRating(0)}
                          className="inline-flex rounded-md p-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          <Star
                            aria-hidden="true"
                            className={`size-8 transition-colors ${preview ? 'fill-current text-star' : 'text-ink opacity-40'}`}
                          />
                        </button>
                      );
                    })}
                    <span className="ml-2 text-sm text-secondary-text" aria-live="polite">
                      {draft.rating ? `${draft.rating} sao` : 'Vui lòng chọn số sao'}
                    </span>
                  </div>
                </fieldset>
                <div className="grid gap-1.5">
                  <label id="review-title-label" className="text-sm font-medium text-ink">
                    Tiêu đề đánh giá
                  </label>
                  <Select
                    value={draft.title.trim() || REVIEW_TITLE_NONE}
                    onValueChange={(value) =>
                      setDraft((current) => ({ ...current, title: value === REVIEW_TITLE_NONE ? '' : value }))
                    }
                  >
                    <SelectTrigger
                      id="review-title"
                      aria-labelledby="review-title-label"
                      className="min-h-11 w-full bg-surface"
                    >
                      <SelectValue placeholder="Chọn tiêu đề" />
                    </SelectTrigger>
                    <SelectContent>
                      {reviewTitleOptions(draft.title).map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs text-secondary-text">
                      Chọn tiêu đề phù hợp với trải nghiệm của bạn.
                    </p>
                    <p className="text-xs text-secondary-text tabular-nums">
                      {draft.title.trim().length}/120
                    </p>
                  </div>
                </div>
                <div className="grid gap-1.5">
                  <label htmlFor="review-content" className="text-sm font-medium text-ink">
                    Nội dung đánh giá
                  </label>
                  <textarea
                    id="review-content"
                    value={draft.content}
                    maxLength={2000}
                    rows={5}
                    onChange={(event) => setDraft((current) => ({ ...current, content: event.target.value }))}
                    className="min-h-28 w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  />
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs text-secondary-text">Nội dung cần từ 20 đến 2000 ký tự.</p>
                    <p className="text-xs text-secondary-text tabular-nums">{draft.content.length}/2000</p>
                  </div>
                </div>
                <div className="grid gap-1.5">
                  <label htmlFor="review-images" className="text-sm font-medium text-ink">
                    Ảnh (tối đa 5)
                  </label>
                  <div className="grid gap-2 rounded-md border border-dashed border-line p-3">
                    <input
                      id="review-images"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      disabled={uploadingImage || draft.images.length >= 5}
                      onChange={handleImageSelect}
                      className="block w-full text-sm text-secondary-text file:mr-3 file:min-h-11 file:rounded-md file:border-0 file:bg-surface-muted file:px-3 file:text-sm file:font-medium file:text-ink"
                    />
                    <p className="text-xs text-secondary-text">
                      Nhấn để tải ảnh lên. JPEG/PNG/WebP, tối đa 5 MiB/ảnh và tối đa 5 ảnh.
                    </p>
                  </div>
                  {uploadingImage && (
                    <p className="text-xs text-secondary-text" role="status">
                      Đang tải ảnh…
                    </p>
                  )}
                  {draft.images.length > 0 && (
                    <ul className="mt-2 flex flex-wrap gap-2">
                      {draft.images.map((url, index) => (
                        <li key={`${url}-${index}`} className="relative">
                          <img
                            src={imagePreviews[url] ?? catalogImageSrc(url)}
                            alt={`Ảnh đánh giá ${index + 1}`}
                            className="size-28 rounded-md border border-line object-cover"
                          />
                          <button
                            type="button"
                            aria-label={`Xóa ảnh ${index + 1}`}
                            className="absolute -right-1 -top-1 inline-flex size-6 items-center justify-center rounded-full bg-scrim text-art-ink"
                            onClick={() => {
                              forgetImagePreview(url);
                              setDraft((current) => ({
                                ...current,
                                images: current.images.filter((_, i) => i !== index),
                              }));
                            }}
                          >
                            ×
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                {formError && <FormMessage title="Chưa gửi được đánh giá" message={formError} />}
                <p className="text-xs text-secondary-text">
                  Đánh giá được gửi đi sẽ chờ ADMIN duyệt trước khi hiển thị công khai.
                </p>
                <DialogFooter className="border-t border-line pt-4">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={submitting}
                    onClick={() => requestCloseForm()}
                  >
                    Hủy bỏ
                  </Button>
                  <Button type="submit" disabled={submitting}>
                    {submitting ? 'Đang gửi…' : 'Gửi đánh giá'}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        )}

        {closeConfirmOpen && (
          <Dialog
            open={closeConfirmOpen}
            onOpenChange={(next) => {
              if (!next) setCloseConfirmOpen(false);
            }}
          >
            <DialogContent
              aria-labelledby="review-close-confirm-title"
              aria-describedby="review-close-confirm-description"
              className="w-[min(24rem,calc(100vw-2rem))] gap-5 p-5"
            >
              <DialogHeader>
                <DialogTitle id="review-close-confirm-title" className="text-base">
                  Bỏ đánh giá chưa lưu?
                </DialogTitle>
                <DialogDescription id="review-close-confirm-description">
                  Bạn đang nhập nhưng chưa gửi. Nếu bỏ, nội dung vừa nhập sẽ không được lưu.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter className="border-t border-line pt-4">
                <Button type="button" variant="outline" onClick={() => setCloseConfirmOpen(false)}>
                  Tiếp tục nhập
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    setCloseConfirmOpen(false);
                    closeForm();
                  }}
                >
                  Bỏ đánh giá
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </div>

      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
           aria-label={lightbox.imageSource === 'CATALOG' ? 'Xem ảnh sản phẩm' : 'Xem ảnh đánh giá'}
          className="fixed inset-0 z-50 grid place-items-center bg-scrim/80 p-4"
          onClick={() => setLightbox(null)}
        >
          <div className="relative max-h-full max-w-3xl" onClick={(event) => event.stopPropagation()}>
            <img
              src={catalogImageSrc(lightbox.images[lightbox.index] ?? '')}
               alt={`${lightbox.imageSource === 'CATALOG' ? 'Ảnh sản phẩm' : 'Ảnh đánh giá'} ${lightbox.index + 1}`}
              className="max-h-[80vh] max-w-full rounded-md object-contain"
            />
            <div className="mt-3 flex items-center justify-between gap-3">
              <Button
                type="button"
                variant="outline"
                disabled={lightbox.index <= 0}
                onClick={() =>
                  setLightbox((current) => (current ? { ...current, index: current.index - 1 } : current))
                }
              >
                Ảnh trước
              </Button>
              <span className="text-sm text-art-ink">
                {lightbox.index + 1} / {lightbox.images.length}
              </span>
              <Button
                type="button"
                variant="outline"
                disabled={lightbox.index >= lightbox.images.length - 1}
                onClick={() =>
                  setLightbox((current) => (current ? { ...current, index: current.index + 1 } : current))
                }
              >
                Ảnh sau
              </Button>
            </div>
            <button
              type="button"
              className="absolute -right-3 -top-3 inline-flex size-9 items-center justify-center rounded-full bg-surface text-ink"
              onClick={() => setLightbox(null)}
              aria-label="Đóng"
            >
              ×
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
