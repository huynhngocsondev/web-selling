import type { ProductReviewSummary, ReviewRating } from '../api';
import { formatVariantAttributes } from './variant-attributes';
import { formatDate } from '../lib/format';

export type ReviewFilter = 'ALL' | ReviewRating;

export interface ReviewDistributionView {
  rating: ReviewRating;
  count: number;
  percent: number;
}

export interface ReviewSummaryView {
  count: number;
  averageLabel: string | null;
  distribution: ReviewDistributionView[];
}

const RATINGS: ReviewRating[] = [5, 4, 3, 2, 1];

// Radix Select cannot use an empty string value, so "no title" needs a sentinel.
export const REVIEW_TITLE_NONE = '__none__';
export const REVIEW_TITLE_OPTIONS: { value: string; label: string }[] = [
  { value: REVIEW_TITLE_NONE, label: 'Không có tiêu đề' },
  { value: 'Rất hài lòng', label: 'Rất hài lòng' },
  { value: 'Hài lòng', label: 'Hài lòng' },
  { value: 'Chất lượng tốt', label: 'Chất lượng tốt' },
  { value: 'Đúng như mô tả', label: 'Đúng như mô tả' },
  { value: 'Giao hàng nhanh', label: 'Giao hàng nhanh' },
  { value: 'Đóng gói cẩn thận', label: 'Đóng gói cẩn thận' },
  { value: 'Đáng tiền', label: 'Đáng tiền' },
  { value: 'Tạm ổn', label: 'Tạm ổn' },
  { value: 'Cần cải thiện', label: 'Cần cải thiện' },
  { value: 'Không như mong đợi', label: 'Không như mong đợi' },
  { value: 'Không hài lòng', label: 'Không hài lòng' },
];

/** Keep a legacy free-text title selectable while editing an older PENDING review. */
export function reviewTitleOptions(currentTitle: string): { value: string; label: string }[] {
  const trimmed = currentTitle.trim();
  if (!trimmed || REVIEW_TITLE_OPTIONS.some((option) => option.value === trimmed))
    return REVIEW_TITLE_OPTIONS;
  return [
    { value: REVIEW_TITLE_NONE, label: 'Không có tiêu đề' },
    { value: trimmed, label: `${trimmed} (tiêu đề hiện tại)` },
    ...REVIEW_TITLE_OPTIONS.slice(1),
  ];
}

/** No average is rendered without real approved reviews. */
export function formatReviewAverage(average: number | null, count: number): string | null {
  if (count <= 0 || average === null || !Number.isFinite(average)) return null;
  return `${average.toFixed(1)} / 5`;
}

export function buildReviewSummaryView(summary: ProductReviewSummary): ReviewSummaryView {
  const count = Number.isSafeInteger(summary.count) && summary.count >= 0 ? summary.count : 0;
  return {
    count,
    averageLabel: formatReviewAverage(summary.average, count),
    distribution: RATINGS.map((rating) => {
      const raw = summary.distribution?.[rating];
      const value = typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0 ? raw : 0;
      return { rating, count: value, percent: count === 0 ? 0 : Math.round((value / count) * 100) };
    }),
  };
}

export function filterReviewsByRating<T extends { rating: number }>(
  items: readonly T[],
  filter: ReviewFilter,
): T[] {
  return filter === 'ALL' ? [...items] : items.filter((item) => item.rating === filter);
}

export function reviewDateLabel(iso: string): string {
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return '';
  try {
    return formatDate(timestamp);
  } catch {
    return iso;
  }
}

export function reviewVariantLabel(attributes: Record<string, string>): string {
  return formatVariantAttributes(attributes ?? {});
}

/** Avatar initials from the customer's display name, with a neutral fallback. */
export function reviewerInitials(name: string): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'KH';
  return (
    parts
      .slice(-2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'KH'
  );
}
