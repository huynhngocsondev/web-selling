// Local-only visual contact sheet. Fetches just the first gallery image, 10s apart.
// Inspect every tile against its name/source URL before setting imageReviewed on an approved manifest.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const repo = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const folder = join(repo, 'docs', 'catalog-refresh-2026-12');
const thumbs = join(folder, 'review-thumbnails');
const items = JSON.parse(await readFile(join(folder, 'source-candidates.json'), 'utf8')).items;
if (items.length < 70)
  throw new Error(`Expected at least 70 candidates before visual review, got ${items.length}.`);
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character],
  );
let lastRequest = 0;
await mkdir(thumbs, { recursive: true });
for (const [index, item] of items.entries()) {
  const path = join(thumbs, `${item.slug}.webp`);
  try {
    await readFile(path);
    continue;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const wait = 10_000 - (Date.now() - lastRequest);
  if (wait > 0) await new Promise((done) => setTimeout(done, wait));
  lastRequest = Date.now();
  const url = item.images[0];
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) {
    throw new Error(`Image unavailable for ${item.slug}: ${response.status}`);
  }
  if (Number(response.headers.get('content-length') ?? 0) > 5 * 1024 * 1024) {
    throw new Error(`Image too large for ${item.slug}.`);
  }
  const raw = Buffer.from(await response.arrayBuffer());
  if (!raw.length || raw.length > 5 * 1024 * 1024) throw new Error(`Unexpected image size for ${item.slug}.`);
  const metadata = await sharp(raw, { limitInputPixels: 40_000_000 }).metadata();
  if (!['jpeg', 'png', 'webp'].includes(metadata.format ?? '')) {
    throw new Error(`Unexpected image format for ${item.slug}.`);
  }
  await writeFile(path, await sharp(raw).rotate().resize(320, 260, { fit: 'contain' }).webp().toBuffer());
  console.log(JSON.stringify({ prepared: index + 1, slug: item.slug }));
}
const figures = items
  .map(
    (item, index) => `
<figure>
  <img src="review-thumbnails/${escape(item.slug)}.webp" alt="Ảnh chính của ${escape(item.name)}">
  <figcaption><strong>${index + 1}. ${escape(item.name)}</strong>
    <small>${escape(item.sourceCode)} · ${escape(item.category)} · ${item.specifications.length} thông số</small>
    <a href="${escape(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">Trang nguồn ↗</a>
    <code>${escape(new URL(item.images[0]).pathname.split('/').at(-1))}</code>
  </figcaption>
</figure>`,
  )
  .join('\n');
const html = `<!doctype html><html lang="vi"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Đối chiếu ảnh chính — ứng viên local ${items.length} mẫu</title>
<style>
body{margin:0;padding:24px;background:#f2f3ed;color:#18251e;font:15px/1.5 system-ui,sans-serif}
h1{font-size:24px;margin:0 0 12px}p{max-width:900px}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px}
figure{margin:0;background:#fff;border:1px solid #bacbbd;border-radius:10px;overflow:hidden}
img{display:block;width:100%;height:250px;object-fit:contain;background:#fff}
figcaption{padding:10px;display:grid;gap:5px}small,code{color:#48584b;overflow-wrap:anywhere}
code{font-size:11px}a{color:#145d4a;text-decoration:underline}
</style><h1>Đối chiếu ảnh chính — ${items.length} ứng viên local</h1>
<p>Ảnh lấy từ gallery trang sản phẩm nguồn nhưng <strong>chưa được xác nhận đúng mẫu</strong>.
 So từng tên, hướng ghế, kích thước, màu và đường dẫn ảnh; loại ảnh phụ/ảnh mẫu khác.
 Bản xem này chỉ dùng local, không xác nhận quyền Production hay độ chính xác thông số.</p>
<main>${figures}</main></html>`;
await writeFile(join(folder, 'review.html'), html);
console.log(JSON.stringify({ complete: true, count: items.length, file: join(folder, 'review.html') }));
