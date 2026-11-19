export interface ReturnSubmissionLine {
  description: string;
  explanation: string;
  visibleDefect: boolean;
  evidenceIds: readonly string[];
}

export function validateReturnSubmission(lines: readonly ReturnSubmissionLine[]): string | null {
  if (lines.some((line) => line.visibleDefect && line.evidenceIds.length === 0)) {
    return 'Hãy tải ảnh minh chứng cho vấn đề có thể nhìn thấy trong ảnh.';
  }
  if (lines.some((line) => !line.description.trim())) {
    return 'Hãy mô tả vấn đề của từng sản phẩm được chọn.';
  }
  if (lines.some((line) => line.evidenceIds.length === 0 && !line.explanation.trim())) {
    return 'Hãy giải thích vấn đề nếu chưa tải ảnh minh chứng.';
  }
  return null;
}
