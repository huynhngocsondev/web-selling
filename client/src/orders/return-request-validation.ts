import i18n from '../i18n';

export interface ReturnSubmissionLine {
  description: string;
  explanation: string;
  visibleDefect: boolean;
  evidenceIds: readonly string[];
}

export function validateReturnSubmission(lines: readonly ReturnSubmissionLine[]): string | null {
  if (lines.some((line) => line.visibleDefect && line.evidenceIds.length === 0)) {
    return i18n.t('order:return.validation.photo');
  }
  if (lines.some((line) => !line.description.trim())) {
    return i18n.t('order:return.validation.description');
  }
  if (lines.some((line) => line.evidenceIds.length === 0 && !line.explanation.trim())) {
    return i18n.t('order:return.validation.explanation');
  }
  return null;
}
