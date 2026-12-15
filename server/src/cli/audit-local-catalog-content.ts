import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLocalCatalogContent } from './local-catalog-content.js';

const repo = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const folder = join(repo, 'docs', 'catalog-refresh-2026-12');
type Candidate = {
  slug: string;
  name: string;
  category: string;
  sourceCode: string;
  specifications: Array<{ label: string; value: string }>;
  care: string;
};
const candidates = JSON.parse(await readFile(join(folder, 'source-candidates.json'), 'utf8')) as {
  items: Candidate[];
};
const notes = JSON.parse(await readFile(join(folder, 'editorial-notes.json'), 'utf8')) as {
  notes: Record<string, string>;
};
const additions = JSON.parse(await readFile(join(folder, 'reviewed-specifications.json'), 'utf8')) as {
  bySlug: Record<string, Array<{ label: string; value: string }>>;
};
const lengths: number[] = [];
const invalid: string[] = [];
for (const candidate of candidates.items) {
  const note = notes.notes[candidate.slug];
  const specs = [...candidate.specifications, ...(additions.bySlug[candidate.slug] ?? [])];
  if (!note || !specs.length) {
    invalid.push(candidate.slug);
    continue;
  }
  const result = buildLocalCatalogContent(
    {
      name: candidate.name,
      category:
        candidate.category === 'Tủ ly' && candidate.slug === 'tu-ruou-maxine'
          ? 'Tủ rượu'
          : candidate.category,
      sourceCode: candidate.sourceCode,
      specifications: specs,
      care: candidate.care,
      editorialNote: note,
    },
    { url: '/api/catalog/images/000000000000000000000000', altText: `${candidate.name} — ảnh mẫu` },
  );
  lengths.push(result.description.length);
  if (!result.specifications.length || !result.highlights.length || result.shortDescription.length > 500) {
    invalid.push(candidate.slug);
  }
}
console.log(
  JSON.stringify({
    candidates: candidates.items.length,
    withEditorialNotes: lengths.length,
    minDescriptionLength: lengths.length ? Math.min(...lengths) : null,
    maxDescriptionLength: lengths.length ? Math.max(...lengths) : null,
    invalid,
    note: 'Read-only content preview; image subjects are not yet confirmed.',
  }),
);
if (invalid.length) process.exitCode = 1;
