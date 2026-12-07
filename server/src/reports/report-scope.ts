/** Legacy ledger/audit values only. New reports do not classify orders by scope. */
export const REPORT_SCOPES = ['REAL', 'UNCLASSIFIED'] as const;
export type ReportScope = (typeof REPORT_SCOPES)[number];

/**
 * Legacy `DEMO` values are no longer a report scope. Any legacy/unknown value is
 * read as `UNCLASSIFIED` instead of being silently promoted to a business fact.
 */
export function normalizeReportScope(value: unknown): ReportScope {
  return value === 'REAL' ? 'REAL' : 'UNCLASSIFIED';
}
