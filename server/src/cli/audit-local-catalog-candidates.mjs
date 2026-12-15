// Read-only candidate audit. This cannot confirm the visual subject or grant publication rights.
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const old = JSON.parse(
  await readFile(join(repo, 'docs/catalog-refresh-2026-11/products.json'), 'utf8'),
).items;
const candidate = JSON.parse(
  await readFile(join(repo, 'docs/catalog-refresh-2026-12/source-candidates.json'), 'utf8'),
).items;
const taxonomy = JSON.parse(
  await readFile(join(repo, 'docs/catalog-refresh-2026-11/category-taxonomy.json'), 'utf8'),
);
const allowed = new Set(taxonomy.categories.flatMap((category) => category.children));
const oldSlugs = new Set(old.map((item) => item.slug));
const slugs = new Set();
const codes = new Set(old.map((item) => item.sourceCode));
const images = new Set(old.flatMap((item) => item.images));
const warnings = [];
const categories = {};
const generic = new Set([
  'sofa',
  'ghe',
  'chair',
  'armchair',
  'ban',
  'tu',
  'ke',
  'giuong',
  'an',
  'nuoc',
  'dau',
  'tivi',
  'tv',
  'lam',
  'viec',
  'mo',
  'rong',
  'cho',
  'goc',
  'trai',
  'phai',
  'dien',
  'mau',
  'vai',
  'da',
  'go',
  'trang',
  'den',
  'nau',
  'xam',
  'beige',
  'cream',
  'xanh',
  'do',
  'mat',
  'tron',
  'kinh',
  'ii',
  'iii',
  'vct',
  'vact',
]);
function significantTokens(value) {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2 && !generic.has(word) && !/^\d+$/.test(word));
}
for (const item of candidate) {
  categories[item.category] = (categories[item.category] ?? 0) + 1;
  if (!allowed.has(item.category)) warnings.push(`${item.slug}: category not in the local taxonomy`);
  if (oldSlugs.has(item.slug) || slugs.has(item.slug)) warnings.push(`${item.slug}: duplicate slug`);
  if (codes.has(item.sourceCode)) warnings.push(`${item.slug}: duplicate source code ${item.sourceCode}`);
  if (!/^3\*\d+$/.test(item.sourceCode)) warnings.push(`${item.slug}: invalid source code`);
  if (item.sourceUrl !== `https://nhaxinh.com/san-pham/${item.slug}/`)
    warnings.push(`${item.slug}: mismatched source URL`);
  if (item.specifications.length < 2) warnings.push(`${item.slug}: fewer than two labeled facts`);
  if (!item.images.length || item.images.length > 2)
    warnings.push(`${item.slug}: expected 1–2 gallery images`);
  const model = significantTokens(item.slug);
  const primary = significantTokens(item.images[0] ?? '');
  if (model.length && !model.some((token) => primary.includes(token))) {
    warnings.push(`${item.slug}: first image filename does not mention model (${item.images[0]})`);
  }
  for (const image of item.images) {
    if (!/^https:\/\/nhaxinh\.com\/wp-content\/uploads\/.+\.(?:webp|png|jpe?g)$/i.test(image))
      warnings.push(`${item.slug}: unexpected image URL ${image}`);
    if (images.has(image)) warnings.push(`${item.slug}: reused image ${image}`);
    images.add(image);
  }
  slugs.add(item.slug);
  codes.add(item.sourceCode);
}
console.log(
  JSON.stringify(
    {
      oldProducts: old.length,
      candidates: candidate.length,
      potentialTotal: old.length + candidate.length,
      sourceImageUrls: images.size - old.flatMap((item) => item.images).length,
      categories,
      warnings,
      manualReviewNeeded:
        'Each gallery photo must visibly match its exact product, not a recommendation or room scene.',
    },
    null,
    2,
  ),
);
