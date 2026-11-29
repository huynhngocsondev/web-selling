/** Report source scope. `UNCLASSIFIED` is the absence of an evidenced REAL classification. */
export const REPORT_SCOPES = ['REAL', 'UNCLASSIFIED'] as const;
export type ReportScope = (typeof REPORT_SCOPES)[number];

/**
 * Legacy `DEMO` values are no longer a report scope. Any legacy/unknown value is
 * read as `UNCLASSIFIED` instead of being silently promoted to a business fact.
 */
export function normalizeReportScope(value: unknown): ReportScope {
  return value === 'REAL' ? 'REAL' : 'UNCLASSIFIED';
}
