// Read-only research helper. Respect the source site's robots.txt Crawl-delay: 10.
// Output is an audit manifest, never a database import or a substitute for image review.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const output = join(repo, 'docs', 'catalog-refresh-2026-12', 'source-candidates.json');
const existing = JSON.parse(
  await readFile(join(repo, 'docs', 'catalog-refresh-2026-11', 'products.json'), 'utf8'),
);
const usedSlugs = new Set(existing.items.map((item) => item.slug));
const categories = [
  ['Sofa băng', 'https://nhaxinh.com/danh-muc/phong-khach/sofa/sofa-bang/', 8],
  ['Sofa góc', 'https://nhaxinh.com/danh-muc/phong-khach/sofa/sofa-goc/', 5],
  ['Armchair', 'https://nhaxinh.com/danh-muc/ghe/armchair/', 8],
  ['Ghế ăn', 'https://nhaxinh.com/danh-muc/ghe/ghe-an/', 8],
  ['Bàn ăn', 'https://nhaxinh.com/danh-muc/ban/ban-an/', 8],
  ['Bàn nước', 'https://nhaxinh.com/danh-muc/ban/ban-nuoc/', 7],
  ['Giường', 'https://nhaxinh.com/danh-muc/giuong-va-nem/giuong/', 8],
  ['Tủ tivi', 'https://nhaxinh.com/danh-muc/phong-khach/tu-tivi/', 5],
  ['Tủ đầu giường', 'https://nhaxinh.com/danh-muc/tu-dau-giuong/', 4],
  ['Bàn làm việc', 'https://nhaxinh.com/danh-muc/ban/ban-lam-viec/', 4],
  ['Kệ trưng bày', 'https://nhaxinh.com/danh-muc/tu-va-ke/ke-trung-bay/', 3],
  ['Tủ ly', 'https://nhaxinh.com/danh-muc/phong-an/tu-ly/', 2],
  ['Tủ rượu', 'https://nhaxinh.com/danh-muc/phong-an/tu-ruou/', 2],
];
if (categories.reduce((sum, [, , count]) => sum + count, 0) !== 72)
  throw new Error('Expected 72 candidates for 70 reviewed slots and 2 replacements.');

let lastRequest = 0;
async function sourcePage(url) {
  const wait = 10_000 - (Date.now() - lastRequest);
  if (wait > 0) await new Promise((done) => setTimeout(done, wait));
  lastRequest = Date.now();
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Source returned ${response.status} at ${url}`);
  return response.text();
}
function text(value) {
  return value
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(
      /&(?:nbsp|amp|quot|apos|lt|gt|ndash|mdash);/g,
      (entity) =>
        ({
          '&nbsp;': ' ',
          '&amp;': '&',
          '&quot;': '"',
          '&apos;': "'",
          '&lt;': '<',
          '&gt;': '>',
          '&ndash;': '–',
          '&mdash;': '—',
        })[entity],
    )
    .replace(/\s+/g, ' ')
    .trim();
}
function categoryLinks(html) {
  const found = [];
  const chunks = html.split(/<div class="product-small col /).slice(1);
  for (const chunk of chunks) {
    if (!chunk.slice(0, 250).includes('product-type-simple')) continue;
    const entry = /href="https:\/\/nhaxinh\.com\/san-pham\/([a-z0-9-]+)\/" aria-label="([^"]+)"/.exec(chunk);
    if (entry && !usedSlugs.has(entry[1])) {
      found.push({ slug: entry[1], name: text(entry[2]) });
      usedSlugs.add(entry[1]);
    }
  }
  return found;
}
function details(html) {
  const block = /<div class="nx-product-info">\s*([\s\S]*?)<\/div>/.exec(html)?.[1] ?? '';
  const specs = [];
  const care = [];
  for (const match of block.matchAll(/<strong>([^<]+):<\/strong>\s*([\s\S]*?)(?=<br\s*\/?>|<\/p>|$)/g)) {
    const label = text(match[1]);
    const value = text(match[2]);
    if (!value) continue;
    if (/bảo quản|vệ sinh/i.test(label)) care.push(value);
    else if (label.length <= 120 && value.length <= 120) specs.push({ label, value });
  }
  for (const match of html.matchAll(
    /<span class="nx-dims-label">([^<]+)<\/span>\s*<span class="nx-dims-value">([^<]+)<\/span>/g,
  )) {
    const label = text(match[1]).replace(/:$/, '');
    const value = text(match[2]);
    if (label && value && label.length <= 120 && value.length <= 120) specs.push({ label, value });
  }
  const accordion = html.slice(html.indexOf('<div class="product-page-accordian">'));
  const intro =
    /Mô tả\s*<\/a>\s*<div class="accordion-inner"[^>]*>([\s\S]*?)(?=<div class="accordion-item">)/.exec(
      accordion,
    )?.[1] ?? '';
  return {
    specifications: [...new Map(specs.map((spec) => [spec.label.toLowerCase(), spec])).values()].slice(0, 20),
    care: care[0] ?? '',
    sourceDescriptionExcerpt: text(intro).slice(0, 650),
  };
}
function productFromPage(html, expected, category) {
  const title = text(
    /<h1 class="product-title product_title entry-title">([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? '',
  );
  const sourceCode = text(/class="sku_wrapper">Mã: <span class="sku">([^<]+)<\/span>/.exec(html)?.[1] ?? '');
  const images = [
    ...new Set(
      [
        ...html.matchAll(
          /data-large_image="(https:\/\/nhaxinh\.com\/wp-content\/uploads\/[^"]+\.(?:webp|jpe?g|png))"/gi,
        ),
      ].map((match) => match[1].replace(/&amp;/g, '&')),
    ),
  ].slice(0, 2);
  const detailsFromPage = details(html);
  if (
    !title ||
    !/^3\*\d+$/.test(sourceCode) ||
    !images.length ||
    !title.toLocaleLowerCase('vi').includes(expected.name.toLocaleLowerCase('vi').slice(0, 8))
  )
    throw new Error(`Product page did not match card: ${expected.slug}`);
  return {
    category,
    slug: expected.slug,
    name: title,
    sourceCode,
    sourceUrl: `https://nhaxinh.com/san-pham/${expected.slug}/`,
    images,
    ...detailsFromPage,
  };
}

let manifest;
try {
  manifest = JSON.parse(await readFile(output, 'utf8'));
  if (manifest.source !== 'https://nhaxinh.com' || manifest.rights !== 'OWNER_LOCAL_ONLY_2026-12-11') {
    throw new Error('Unexpected partial manifest.');
  }
  // The initial read-only pass included cards with no usable facts. Reconsider those, not as products.
  const uniqueNames = new Set();
  manifest.items = manifest.items.filter((item) => {
    const name = item.name.toLocaleLowerCase('vi');
    const useful = item.specifications.length >= 2 || item.sourceDescriptionExcerpt.length >= 160;
    if (!useful || uniqueNames.has(name)) return false;
    uniqueNames.add(name);
    usedSlugs.add(item.slug);
    return true;
  });
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  manifest = {
    source: 'https://nhaxinh.com',
    checkedAt: new Date().toISOString(),
    rights: 'OWNER_LOCAL_ONLY_2026-12-11',
    items: [],
  };
}
await mkdir(join(repo, 'docs', 'catalog-refresh-2026-12'), { recursive: true });
for (const [category, url, count] of categories) {
  let current = manifest.items.filter((item) => item.category === category).length;
  if (current >= count) continue;
  for (let page = 1; page <= 3 && current < count; page++) {
    let html;
    try {
      html = await sourcePage(page === 1 ? url : `${url}page/${page}/`);
    } catch (error) {
      console.log(JSON.stringify({ skippedPage: url, page, reason: String(error) }));
      break;
    }
    const cards = categoryLinks(html);
    if (!cards.length) break;
    for (const card of cards) {
      if (current >= count) break;
      try {
        const productHtml = await sourcePage(`https://nhaxinh.com/san-pham/${card.slug}/`);
        const candidate = productFromPage(productHtml, card, category);
        if (
          (candidate.specifications.length < 2 && candidate.sourceDescriptionExcerpt.length < 160) ||
          manifest.items.some(
            (item) => item.name.toLocaleLowerCase('vi') === candidate.name.toLocaleLowerCase('vi'),
          )
        ) {
          console.log(JSON.stringify({ skipped: card.slug, reason: 'facts-or-name' }));
          continue;
        }
        manifest.items.push(candidate);
        current++;
        await writeFile(output, `${JSON.stringify(manifest, null, 2)}\n`);
        console.log(JSON.stringify({ collected: manifest.items.length, category, slug: card.slug }));
      } catch (error) {
        console.log(JSON.stringify({ skipped: card.slug, reason: String(error) }));
      }
    }
  }
  if (current < count) console.log(JSON.stringify({ incomplete: category, current, target: count }));
}
if (manifest.items.length !== 72) throw new Error(`Incomplete manifest: ${manifest.items.length}/72`);
console.log(JSON.stringify({ complete: true, items: manifest.items.length, output }));
