import { invalidCatalogInput } from './errors.js';

export function slugifyProductName(value: string): string {
  const slug = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  if (!slug)
    throw invalidCatalogInput(
      'Tên sản phẩm chưa tạo được slug hợp lệ. Hãy nhập slug bằng chữ thường, số và dấu gạch ngang.',
    );
  return slug.slice(0, 160).replace(/-+$/g, '');
}

export function normalizeProductSlug(value: unknown): string {
  if (typeof value !== 'string') throw invalidCatalogInput('Slug phải là văn bản.');
  const slug = value.trim().toLowerCase();
  if (slug.length > 160 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw invalidCatalogInput('Slug chỉ được gồm chữ thường không dấu, số và dấu gạch ngang giữa các từ.');
  }
  return slug;
}

export function productSlugCandidate(baseSlug: string, suffix: number): string {
  if (suffix < 2) return baseSlug;
  const suffixText = `-${suffix}`;
  const base = baseSlug.slice(0, 160 - suffixText.length).replace(/-+$/g, '');
  return `${base}${suffixText}`;
}

export function formatProductCode(sequence: number): string {
  if (!Number.isSafeInteger(sequence) || sequence < 1)
    throw invalidCatalogInput('Không thể cấp thêm mã sản phẩm.');
  return `SP${String(sequence).padStart(6, '0')}`;
}
