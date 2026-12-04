export interface ReviewSummary {
  count: number;
  average: number | null;
  distribution: Record<'1' | '2' | '3' | '4' | '5', number>;
}

/** Pure summary over approved ratings; the average is rounded to one decimal place. */
export function summarizeReviewRatings(ratings: Iterable<number>): ReviewSummary {
  const distribution: ReviewSummary['distribution'] = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
  let count = 0;
  let total = 0;
  for (const rating of ratings) {
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) continue;
    const key = String(rating) as keyof ReviewSummary['distribution'];
    distribution[key] += 1;
    count += 1;
    total += rating;
  }
  return {
    count,
    average: count === 0 ? null : Math.round((total / count) * 10) / 10,
    distribution,
  };
}
