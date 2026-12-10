import { createHash } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import AdministrativeLocality from '../models/AdministrativeLocality.js';
import LocalityCatalogVersion from '../models/LocalityCatalogVersion.js';
import User from '../models/User.js';
import { assertOrderTransactionReady } from '../orders/readiness.js';
import { initializeShippingReadiness } from './readiness.js';

export const DECISION_19_PROVINCE_CATALOGUE = Object.freeze({
  sourceUrl:
    'https://congbaocdn.chinhphu.vn/CongBaoCP/VanBan/2025/6/45430/57438-1-2025919-92019-2025-qd-ttg.pdf',
  sourcePublisher: 'Thủ tướng Chính phủ — Công báo Chính phủ',
  sourceDocumentId: '19/2025/QĐ-TTg',
  sourceVersion: '19/2025/QĐ-TTg@2025-07-01',
  effectiveDate: new Date('2025-07-01T00:00:00.000Z'),
  format: 'application/pdf',
  expectedProvinceCount: 34,
});

const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
const SOURCE_TIMEOUT_MS = 30_000;

export interface ProvinceCatalogueEntry {
  sourceLocalityCode: string;
  name: string;
  level: 'PROVINCE';
}

export interface LocalityMigrationDecision {
  fromCode: string;
  toCode: string | null;
  reason: string;
  rateDisposition: 'RECONFIGURE' | 'KEEP_RETIRED';
}

export interface LocalityMigrationReview {
  fromCatalogVersionId: string;
  reviewedBy: string;
  evidenceUrl: string;
  evidenceDocumentId: string;
  evidenceEffectiveDate: string;
  decisions: LocalityMigrationDecision[];
}

export class LocalityImportError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'LocalityImportError';
  }
}

function sourceError(message: string, code = 'LOCALITY_SOURCE_INVALID'): LocalityImportError {
  return new LocalityImportError(code, message);
}

function foldVietnamese(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/gu, '')
    .replace(/[Đđ]/gu, 'd')
    .toUpperCase();
}

function foldVietnameseWords(value: string): string {
  return foldVietnamese(value)
    .replace(/[^A-Z0-9]+/gu, ' ')
    .trim();
}

function textLines(text: string): string[] {
  return text
    .replace(/\r\n?/gu, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+/gu, ' ').trim());
}

export function computeCatalogueSha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function parseDecision19ProvinceAppendix(text: string): ProvinceCatalogueEntry[] {
  const lines = textLines(text);
  const appendixIndex = lines.findIndex((line, index) => {
    if (foldVietnameseWords(line) !== 'PHU LUC I') return false;
    return lines
      .slice(index, index + 10)
      .some((candidate) =>
        foldVietnameseWords(candidate).includes('DANH MUC VA MA SO CAC DON VI HANH CHINH CAP TINH'),
      );
  });
  if (appendixIndex < 0) throw sourceError('Không tìm thấy Phụ lục I danh mục đơn vị hành chính cấp tỉnh.');

  const appendixEnd = lines.findIndex(
    (line, index) => index > appendixIndex && foldVietnameseWords(line) === 'PHU LUC II',
  );
  if (appendixEnd < 0) throw sourceError('Không tìm thấy ranh giới Phụ lục II sau danh mục cấp tỉnh.');

  const headerIndex = lines.findIndex(
    (line, index) =>
      index > appendixIndex &&
      index < appendixEnd &&
      foldVietnameseWords(line).includes('STT MA SO TEN TINH THANH PHO'),
  );
  if (headerIndex < 0) throw sourceError('Không nhận dạng được các cột STT, mã số và tên tỉnh/thành phố.');

  const entries: ProvinceCatalogueEntry[] = [];
  const seenCodes = new Set<string>();
  const rowPattern = /^(\d{1,2})\s+(\d{2})\s+(Tỉnh|Thành phố)\s+(.+)$/u;
  for (const line of lines.slice(headerIndex + 1, appendixEnd)) {
    if (!line) continue;
    const match = rowPattern.exec(line);
    if (!match) continue;
    const [, ordinal, code, levelText, remainder] = match;
    if (!/^\d{2}$/u.test(code!)) throw sourceError(`Mã đơn vị cấp tỉnh không đúng hai chữ số: ${code}`);
    if (seenCodes.has(code!)) throw sourceError(`Mã đơn vị cấp tỉnh bị trùng: ${code}`);
    seenCodes.add(code!);
    const expectedOrdinal = String(entries.length + 1);
    if (ordinal !== expectedOrdinal)
      throw sourceError(`STT Phụ lục I không liên tục: nhận ${ordinal}, cần ${expectedOrdinal}`);
    entries.push({
      sourceLocalityCode: code!,
      name: `${levelText} ${remainder}`.replace(/\s+/gu, ' ').trim(),
      level: 'PROVINCE',
    });
  }

  if (entries.length !== DECISION_19_PROVINCE_CATALOGUE.expectedProvinceCount) {
    throw sourceError(`Phụ lục I phải có đúng 34 tỉnh/thành phố; trích xuất được ${entries.length}.`);
  }
  if (seenCodes.size !== entries.length) throw sourceError('Mã tỉnh/thành trong Phụ lục I không duy nhất.');
  return entries;
}

async function extractPdfText(bytes: Uint8Array): Promise<string> {
  if (
    bytes.byteLength < 8 ||
    bytes.byteLength > MAX_SOURCE_BYTES ||
    new TextDecoder('ascii').decode(bytes.subarray(0, 5)) !== '%PDF-'
  ) {
    throw sourceError('Nguồn danh mục phải là tệp PDF hợp lệ trong giới hạn kích thước cho phép.');
  }

  const loadingTask = getDocument({ data: Uint8Array.from(bytes), verbosity: 0 });
  try {
    const pdf = await loadingTask.promise;
    if (pdf.numPages < 5 || pdf.numPages > 200)
      throw sourceError('Số trang PDF không phù hợp với Quyết định 19.');
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText = content.items
        .filter((item): item is typeof item & { str: string; hasEOL?: boolean } => 'str' in item)
        .map((item) => `${item.str}${item.hasEOL ? '\n' : ''}`)
        .join('');
      pages.push(pageText);
      page.cleanup();
    }
    return pages.join('\n');
  } catch (error) {
    if (error instanceof LocalityImportError) throw error;
    throw sourceError(
      `Không thể đọc PDF Công báo: ${error instanceof Error ? error.message : 'lỗi không xác định'}`,
    );
  } finally {
    await loadingTask.destroy();
  }
}

export async function parseDecision19ProvinceCataloguePdf(
  bytes: Uint8Array,
): Promise<ProvinceCatalogueEntry[]> {
  const text = await extractPdfText(bytes);
  const documentText = foldVietnamese(text).replace(/\s+/gu, ' ');
  if (
    !documentText.includes('19/2025/QD-TTG') ||
    !documentText.includes('NGAY 30 THANG 6 NAM 2025') ||
    !documentText.includes('01 THANG 7 NAM 2025')
  ) {
    throw sourceError('PDF không khớp số hiệu/ngày ban hành/hiệu lực của Quyết định 19/2025/QĐ-TTg.');
  }
  return parseDecision19ProvinceAppendix(text);
}

export async function downloadDecision19ProvinceCataloguePdf(fetcher: typeof fetch = fetch): Promise<{
  bytes: Uint8Array;
  downloadedAt: Date;
}> {
  let response: Response;
  try {
    response = await fetcher(DECISION_19_PROVINCE_CATALOGUE.sourceUrl, {
      headers: { Accept: 'application/pdf' },
      redirect: 'error',
      signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS),
    });
  } catch {
    throw sourceError(
      'Không tải được PDF Quyết định 19 từ URL Công báo đã xác minh.',
      'LOCALITY_SOURCE_UNAVAILABLE',
    );
  }
  if (!response.ok)
    throw sourceError(`Nguồn Quyết định 19 trả HTTP ${response.status}.`, 'LOCALITY_SOURCE_UNAVAILABLE');
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
  if (
    contentType &&
    !contentType.includes('application/pdf') &&
    !contentType.includes('application/octet-stream')
  ) {
    throw sourceError('Máy chủ nguồn không trả về định dạng PDF.');
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MAX_SOURCE_BYTES) throw sourceError('PDF vượt giới hạn kích thước cho phép.');
  if (new TextDecoder('ascii').decode(bytes.subarray(0, 5)) !== '%PDF-')
    throw sourceError('Tệp tải về không phải PDF.');
  return { bytes, downloadedAt: new Date() };
}

function parseActorId(actorId: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(actorId))
    throw sourceError('Cần tài khoản ADMIN hợp lệ để nhập danh mục.', 'LOCALITY_IMPORT_FORBIDDEN');
  return new Types.ObjectId(actorId);
}

function validateMigrationReview(
  review: LocalityMigrationReview | undefined,
  previousCodes: string[],
  nextCodes: Set<string>,
  previousCatalogVersionId: string,
  actorId: Types.ObjectId,
): LocalityMigrationReview & { reviewedAt: Date } {
  if (
    !review ||
    String(review.fromCatalogVersionId) !== previousCatalogVersionId ||
    String(review.reviewedBy) !== String(actorId) ||
    !Array.isArray(review.decisions) ||
    typeof review.evidenceUrl !== 'string' ||
    typeof review.evidenceDocumentId !== 'string' ||
    typeof review.evidenceEffectiveDate !== 'string'
  ) {
    throw sourceError(
      'Catalogue cũ cần mapping và rà soát phí được ADMIN xác nhận trước khi đổi phiên bản.',
      'LOCALITY_MIGRATION_REVIEW_REQUIRED',
    );
  }
  let evidenceUrl: URL;
  try {
    evidenceUrl = new URL(review.evidenceUrl);
  } catch {
    throw sourceError(
      'Migration phải trỏ tới văn bản mapping chính thức.',
      'LOCALITY_MIGRATION_REVIEW_REQUIRED',
    );
  }
  const officialHost =
    evidenceUrl.protocol === 'https:' &&
    (evidenceUrl.hostname === 'chinhphu.vn' ||
      evidenceUrl.hostname.endsWith('.chinhphu.vn') ||
      evidenceUrl.hostname.endsWith('.gov.vn'));
  if (
    !officialHost ||
    review.evidenceDocumentId.trim().length === 0 ||
    !/^\d{4}-\d{2}-\d{2}$/u.test(review.evidenceEffectiveDate)
  ) {
    throw sourceError(
      'Migration cần URL văn bản chính thức, số hiệu và ngày hiệu lực để rà soát riêng.',
      'LOCALITY_MIGRATION_REVIEW_REQUIRED',
    );
  }
  const byOldCode = new Map<string, LocalityMigrationDecision>();
  for (const decision of review.decisions) {
    if (
      !decision ||
      typeof decision.fromCode !== 'string' ||
      byOldCode.has(decision.fromCode) ||
      typeof decision.reason !== 'string' ||
      decision.reason.trim().length === 0 ||
      decision.reason.length > 500 ||
      !['RECONFIGURE', 'KEEP_RETIRED'].includes(decision.rateDisposition)
    ) {
      throw sourceError('Manifest mapping/rate review không hợp lệ.', 'LOCALITY_MIGRATION_REVIEW_REQUIRED');
    }
    if (
      decision.toCode !== null &&
      (typeof decision.toCode !== 'string' || !nextCodes.has(decision.toCode))
    ) {
      throw sourceError(
        `Mã đích mapping không có trong catalogue mới: ${String(decision.toCode)}`,
        'LOCALITY_MIGRATION_REVIEW_REQUIRED',
      );
    }
    if ((decision.toCode === null) !== (decision.rateDisposition === 'KEEP_RETIRED')) {
      throw sourceError(
        'Mỗi mapping phải nêu rõ cấu hình phí sẽ được tạo lại hay giữ ở locality đã nghỉ.',
        'LOCALITY_MIGRATION_REVIEW_REQUIRED',
      );
    }
    byOldCode.set(decision.fromCode, decision);
  }
  if (byOldCode.size !== previousCodes.length || previousCodes.some((code) => !byOldCode.has(code))) {
    throw sourceError(
      'Manifest phải nêu quyết định tường minh cho từng mã trong catalogue cũ.',
      'LOCALITY_MIGRATION_REVIEW_REQUIRED',
    );
  }
  return { ...review, reviewedAt: new Date() };
}

export interface LocalityImportResult {
  catalogVersionId: string;
  sourceDocumentId: string;
  sourceVersion: string;
  checksumSha256: string;
  downloadedAt: Date;
  localityCount: number;
  idempotent: boolean;
}

export async function importDecision19ProvinceCataloguePdf(
  bytes: Uint8Array,
  actorId: string,
  options: { migrationReview?: LocalityMigrationReview; downloadedAt?: Date } = {},
): Promise<LocalityImportResult> {
  const entries = await parseDecision19ProvinceCataloguePdf(bytes);
  const checksumSha256 = computeCatalogueSha256(bytes);
  const downloadedAt = options.downloadedAt ?? new Date();
  if (!(downloadedAt instanceof Date) || !Number.isFinite(downloadedAt.getTime()))
    throw sourceError('Thời điểm tải tệp nguồn không hợp lệ.');
  const actor = parseActorId(actorId);
  assertOrderTransactionReady();

  let result: LocalityImportResult | undefined;
  try {
    await mongoose.connection.transaction(async (session) => {
      const admin = await User.findOne({ _id: actor, role: 'ADMIN', isActive: true })
        .session(session)
        .lean()
        .exec();
      if (!admin)
        throw sourceError('Chỉ ADMIN đang hoạt động mới được nhập danh mục.', 'LOCALITY_IMPORT_FORBIDDEN');

      const sameRelease = await LocalityCatalogVersion.findOne({
        sourcePublisher: DECISION_19_PROVINCE_CATALOGUE.sourcePublisher,
        sourceDocumentId: DECISION_19_PROVINCE_CATALOGUE.sourceDocumentId,
        sourceVersion: DECISION_19_PROVINCE_CATALOGUE.sourceVersion,
      })
        .session(session)
        .exec();
      if (sameRelease) {
        if (sameRelease.checksumSha256 !== checksumSha256) {
          throw sourceError(
            'Nội dung PDF của cùng một phiên bản nguồn đã thay đổi; cần rà soát nguồn riêng.',
            'LOCALITY_SOURCE_VERSION_CHANGED',
          );
        }
        if (sameRelease.status !== 'CURRENT') {
          throw sourceError('Không tự kích hoạt lại catalogue đã nghỉ.', 'LOCALITY_SOURCE_VERSION_RETIRED');
        }
        result = {
          catalogVersionId: String(sameRelease._id),
          sourceDocumentId: sameRelease.sourceDocumentId,
          sourceVersion: sameRelease.sourceVersion,
          checksumSha256: sameRelease.checksumSha256,
          downloadedAt: sameRelease.downloadedAt,
          localityCount: await AdministrativeLocality.countDocuments({
            catalogVersionId: sameRelease._id,
          }).session(session),
          idempotent: true,
        };
        return;
      }

      const previous = await LocalityCatalogVersion.findOne({ status: 'CURRENT' }).session(session).exec();
      const nextCodes = new Set(entries.map((entry) => entry.sourceLocalityCode));
      let migrationReview: (LocalityMigrationReview & { reviewedAt: Date }) | undefined;
      if (previous) {
        const previousLocalities = await AdministrativeLocality.find({ catalogVersionId: previous._id })
          .select('sourceLocalityCode')
          .session(session)
          .lean()
          .exec();
        migrationReview = validateMigrationReview(
          options.migrationReview,
          previousLocalities.map((locality) => locality.sourceLocalityCode),
          nextCodes,
          String(previous._id),
          actor,
        );
      } else if (options.migrationReview) {
        throw sourceError(
          'Không có catalogue hiện hành để áp dụng manifest migration.',
          'LOCALITY_MIGRATION_REVIEW_REQUIRED',
        );
      }

      const [staged] = await LocalityCatalogVersion.create(
        [
          {
            sourceUrl: DECISION_19_PROVINCE_CATALOGUE.sourceUrl,
            sourcePublisher: DECISION_19_PROVINCE_CATALOGUE.sourcePublisher,
            sourceDocumentId: DECISION_19_PROVINCE_CATALOGUE.sourceDocumentId,
            sourceVersion: DECISION_19_PROVINCE_CATALOGUE.sourceVersion,
            effectiveDate: DECISION_19_PROVINCE_CATALOGUE.effectiveDate,
            format: DECISION_19_PROVINCE_CATALOGUE.format,
            checksumSha256,
            status: 'STAGED',
            downloadedAt,
            importedAt: new Date(),
            importedBy: actor,
            ...(migrationReview ? { migrationReview } : {}),
          },
        ],
        { session },
      );

      await AdministrativeLocality.insertMany(
        entries.map((entry) => ({
          catalogVersionId: staged!._id,
          sourceLocalityCode: entry.sourceLocalityCode,
          name: entry.name,
          level: entry.level,
        })),
        { session, ordered: true },
      );
      const stagedCount = await AdministrativeLocality.countDocuments({
        catalogVersionId: staged!._id,
      }).session(session);
      if (stagedCount !== DECISION_19_PROVINCE_CATALOGUE.expectedProvinceCount) {
        throw sourceError(`Catalogue staging thiếu locality: ${stagedCount}/34.`);
      }

      if (previous) {
        const retired = await LocalityCatalogVersion.updateOne(
          { _id: previous._id, status: 'CURRENT' },
          { $set: { status: 'RETIRED' } },
          { session },
        ).exec();
        if (retired.modifiedCount !== 1)
          throw sourceError('Catalogue hiện hành thay đổi trong lúc staging.', 'LOCALITY_CATALOG_CHANGED');
      }
      const activated = await LocalityCatalogVersion.updateOne(
        { _id: staged!._id, status: 'STAGED' },
        { $set: { status: 'CURRENT' } },
        { session },
      ).exec();
      if (activated.modifiedCount !== 1)
        throw sourceError('Không thể kích hoạt catalogue đã staging.', 'LOCALITY_CATALOG_ACTIVATION_FAILED');

      result = {
        catalogVersionId: String(staged!._id),
        sourceDocumentId: DECISION_19_PROVINCE_CATALOGUE.sourceDocumentId,
        sourceVersion: DECISION_19_PROVINCE_CATALOGUE.sourceVersion,
        checksumSha256,
        downloadedAt,
        localityCount: stagedCount,
        idempotent: false,
      };
    });
  } catch (error) {
    if (error instanceof LocalityImportError) throw error;
    if ((error as { code?: number })?.code === 11000) {
      const winner = await LocalityCatalogVersion.findOne({
        sourcePublisher: DECISION_19_PROVINCE_CATALOGUE.sourcePublisher,
        sourceDocumentId: DECISION_19_PROVINCE_CATALOGUE.sourceDocumentId,
        sourceVersion: DECISION_19_PROVINCE_CATALOGUE.sourceVersion,
        status: 'CURRENT',
      }).exec();
      if (winner?.checksumSha256 === checksumSha256) {
        return {
          catalogVersionId: String(winner._id),
          sourceDocumentId: winner.sourceDocumentId,
          sourceVersion: winner.sourceVersion,
          checksumSha256,
          downloadedAt: winner.downloadedAt,
          localityCount: await AdministrativeLocality.countDocuments({ catalogVersionId: winner._id }),
          idempotent: true,
        };
      }
    }
    throw error;
  }

  if (!result) throw sourceError('Catalogue import hoàn tất mà không có kết quả.');
  await initializeShippingReadiness();
  return result;
}
