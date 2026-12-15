// Creates a reviewed, source-linked data manifest only after manual visual inspection.
// No database writes; the importer additionally requires the manifest SHA and a fresh backup.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const folder = join(repo, 'docs', 'catalog-refresh-2026-12');
const source = JSON.parse(await readFile(join(folder, 'source-candidates.json'), 'utf8'));
const notes = JSON.parse(await readFile(join(folder, 'editorial-notes.json'), 'utf8')).notes;
const reviewedSpecs = JSON.parse(await readFile(join(folder, 'reviewed-specifications.json'), 'utf8')).bySlug;
const excluded = {
  'sofa-3-cho-vintage-mansion-xam':
    'The first gallery URL is named sofa-fern and the visible grey sofa does not match the floral Vintage Mansion image/details.',
  'sofa-may-ii-2-cho-mau-xam':
    'The source calls this two seats, but the picture filename and description describe three/2.5 seats; the exact size is uncertain.',
};
const categories = {
  'tu-ruou-maxine': {
    category: 'Tủ rượu',
    reason: 'The product title and its own page say Tủ rượu; its Tủ ly listing is imprecise.',
  },
  'ke-tu-ly-louis': {
    category: 'Tủ ly',
    reason:
      'The source product title and image show a tall glass-front tủ ly rather than an open display shelf.',
  },
};
if (source.items.length !== 72) throw new Error(`Expected 72 research rows, found ${source.items.length}.`);
const selected = source.items.filter((item) => !excluded[item.slug]);
if (selected.length !== 70) throw new Error(`Expected 70 selected products, got ${selected.length}.`);
const seenImages = new Set();
const items = [];
for (const candidate of selected) {
  const editorialNote = notes[candidate.slug];
  const specifications = [...candidate.specifications, ...(reviewedSpecs[candidate.slug] ?? [])];
  if (!editorialNote || !specifications.length || seenImages.has(candidate.images[0])) {
    throw new Error(`Missing reviewed content or image collision for ${candidate.slug}.`);
  }
  await readFile(join(folder, 'review-thumbnails', `${candidate.slug}.webp`));
  seenImages.add(candidate.images[0]);
  items.push({
    slug: candidate.slug,
    name: candidate.name,
    category: categories[candidate.slug]?.category ?? candidate.category,
    ...(categories[candidate.slug] ? { categoryReason: categories[candidate.slug].reason } : {}),
    sourceCode: candidate.sourceCode,
    sourceUrl: candidate.sourceUrl,
    imageUrl: candidate.images[0],
    imageReviewed: true,
    editorialNote,
    specifications,
    care: candidate.care,
  });
}
const manifest = {
  source: 'https://nhaxinh.com',
  scope: 'LOCAL_FURNITURE_DEV_ONLY',
  reviewedAt: new Date().toISOString(),
  reviewMethod:
    'First gallery image and product title/source page compared in local 72-item contact sheet; two conflicting sofas excluded. Facts paraphrased from product source, never seller policy.',
  excluded,
  items,
};
const bytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
const digest = createHash('sha256').update(bytes).digest('hex');
if (process.argv.includes('--write')) {
  const path = join(folder, 'approved-products.json');
  try {
    await readFile(path);
    throw new Error('Approved manifest already exists; do not overwrite a reviewed version.');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await writeFile(path, bytes, { flag: 'wx' });
}
console.log(
  JSON.stringify({
    mode: process.argv.includes('--write') ? 'wrote-approved-manifest' : 'preview-only',
    candidates: source.items.length,
    excluded,
    reviewed: items.length,
    distinctImages: seenImages.size,
    sha256: digest,
  }),
);
