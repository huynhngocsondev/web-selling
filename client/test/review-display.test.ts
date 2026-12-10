import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildReviewSummaryView,
  filterReviewsByRating,
  formatReviewAverage,
  REVIEW_TITLE_NONE,
  REVIEW_TITLE_OPTIONS,
  reviewDateLabel,
  reviewTitleOptions,
  reviewVariantLabel,
  reviewerInitials,
} from '../src/catalog/review-display.ts';

test('no average or distribution bars are produced without approved reviews', () => {
  const empty = buildReviewSummaryView({
    count: 0,
    average: null,
    distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  });
  assert.equal(empty.averageLabel, null);
  assert.equal(empty.count, 0);
  assert.deepEqual(
    empty.distribution.map((row) => row.percent),
    [0, 0, 0, 0, 0],
  );
  assert.deepEqual(
    empty.distribution.map((row) => row.rating),
    [5, 4, 3, 2, 1],
  );
  assert.equal(formatReviewAverage(null, 0), null);
  assert.equal(formatReviewAverage(5, 0), null);
  assert.equal(formatReviewAverage(null, 3), null);
});

test('summary view formats a real average and safe distribution percentages', () => {
  const view = buildReviewSummaryView({
    count: 4,
    average: 4.25,
    distribution: { 1: 0, 2: 0, 3: 1, 4: 2, 5: 1 },
  });
  assert.equal(view.averageLabel, '4.3 / 5');
  const byRating = new Map(view.distribution.map((row) => [row.rating, row]));
  assert.equal(byRating.get(5)?.percent, 25);
  assert.equal(byRating.get(4)?.count, 2);
  assert.equal(byRating.get(3)?.percent, 25);
  assert.equal(byRating.get(1)?.percent, 0);
});

test('rating filter is local to the loaded page and never invents items', () => {
  const items = [
    { id: 'a', rating: 5 },
    { id: 'b', rating: 3 },
    { id: 'c', rating: 5 },
  ];
  assert.deepEqual(
    filterReviewsByRating(items, 'ALL').map((item) => item.id),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(
    filterReviewsByRating(items, 5).map((item) => item.id),
    ['a', 'c'],
  );
  assert.deepEqual(filterReviewsByRating(items, 1), []);
});

test('review metadata renders only real dates and variant attributes', () => {
  assert.match(reviewDateLabel('2026-11-20T08:00:00.000Z'), /2026/);
  assert.equal(reviewDateLabel('not-a-date'), '');
  assert.equal(reviewVariantLabel({ color: 'Nâu', size: 'Lớn' }).includes('Nâu'), true);
  assert.equal(reviewVariantLabel({}), '');
});

test('reviewer initials use the customer display name without inventing one', () => {
  assert.equal(reviewerInitials('Nguyễn Minh Anh'), 'MA');
  assert.equal(reviewerInitials('An'), 'A');
  assert.equal(reviewerInitials('  '), 'KH');
  assert.equal(reviewerInitials(''), 'KH');
});

test('review title options stay fixed and keep a legacy title selectable', () => {
  assert.equal(REVIEW_TITLE_OPTIONS[0]?.value, REVIEW_TITLE_NONE);
  assert.equal(reviewTitleOptions(''), REVIEW_TITLE_OPTIONS);
  assert.equal(reviewTitleOptions('Hài lòng'), REVIEW_TITLE_OPTIONS);
  const legacy = reviewTitleOptions('  Tiêu đề cũ  ');
  assert.equal(legacy[1]?.value, 'Tiêu đề cũ');
  assert.match(legacy[1]?.label ?? '', /tiêu đề hiện tại/);
  assert.equal(legacy.length, REVIEW_TITLE_OPTIONS.length + 1);
  assert.equal(legacy[0]?.value, REVIEW_TITLE_NONE);
});
