/**
 * Pure SEO plan for the product detail page. No component or network code here:
 * the page builds a plan from API data and applies it in a documented effect.
 */

export interface ProductSeoVariantInput {
  sku: string;
  priceVnd: string;
}

export interface ProductSeoInput {
  name: string;
  slug: string;
  description: string;
  shortDescription?: string;
  imageUrl?: string | null;
  startingPriceVnd?: string | null;
  hasPriceRange?: boolean;
  selectedVariant?: ProductSeoVariantInput | null;
  reviewSummary?: { count: number; average: number | null } | null;
}

export interface ProductSeoPlan {
  title: string;
  description: string;
  canonical: string;
  openGraph: {
    title: string;
    description: string;
    image: string | null;
    url: string;
    type: 'product';
  };
  structuredData: string[];
}

const MANAGED_ATTRIBUTE = 'data-webselling-product-seo';
const integerMoney = /^(0|[1-9]\d*)$/;

export function sanitizeSeoText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  const cleaned = value
    .replace(/<[^>]*>/g, ' ')
    .replace(/[^\u0020-\u007e\u0080-\uffff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > maxLength ? cleaned.slice(0, maxLength).trimEnd() : cleaned;
}

function absoluteUrl(value: unknown, base: string): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  try {
    const url = new URL(value, base);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

function serializeJsonLd(value: Record<string, unknown>): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

function priceValue(value: unknown): string | null {
  return typeof value === 'string' && integerMoney.test(value) ? value : null;
}

export function buildProductSeoPlan(input: ProductSeoInput, siteUrl: string): ProductSeoPlan {
  const origin = absoluteUrl(siteUrl, siteUrl) ? new URL(siteUrl).origin : 'http://localhost';
  const name = sanitizeSeoText(input.name, 90) || 'Chi tiết sản phẩm';
  const slug = sanitizeSeoText(input.slug, 200);
  const canonical = slug ? `${origin}/products/${encodeURIComponent(slug)}` : `${origin}/products`;
  const description =
    sanitizeSeoText(input.shortDescription, 160) ||
    sanitizeSeoText(input.description, 160) ||
    `Xem thông tin chi tiết của ${name} tại cửa hàng.`;
  const image = absoluteUrl(input.imageUrl, siteUrl);

  const product: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name,
    description: sanitizeSeoText(description, 300),
    url: canonical,
  };
  if (image) product.image = [image];

  const selectedPrice = priceValue(input.selectedVariant?.priceVnd);
  if (selectedPrice !== null) {
    const sku = sanitizeSeoText(input.selectedVariant?.sku, 80);
    product.offers = {
      '@type': 'Offer',
      priceCurrency: 'VND',
      price: selectedPrice,
      ...(sku ? { sku } : {}),
      url: canonical,
    };
  } else {
    const startingPrice = priceValue(input.startingPriceVnd);
    if (startingPrice !== null) {
      product.offers = input.hasPriceRange
        ? { '@type': 'AggregateOffer', priceCurrency: 'VND', lowPrice: startingPrice, url: canonical }
        : { '@type': 'Offer', priceCurrency: 'VND', price: startingPrice, url: canonical };
    }
  }

  const summary = input.reviewSummary;
  const realReviewCount =
    summary && Number.isSafeInteger(summary.count) && summary.count > 0 ? summary.count : 0;
  const realAverage =
    summary &&
    typeof summary.average === 'number' &&
    Number.isFinite(summary.average) &&
    summary.average >= 1 &&
    summary.average <= 5
      ? summary.average
      : null;
  if (realReviewCount > 0 && realAverage !== null) {
    product.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: realAverage,
      reviewCount: realReviewCount,
    };
  }

  const breadcrumb: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Trang chủ', item: `${origin}/` },
      { '@type': 'ListItem', position: 2, name: 'Sản phẩm', item: `${origin}/products` },
      { '@type': 'ListItem', position: 3, name, item: canonical },
    ],
  };

  return {
    title: `${name} | Nội thất`,
    description,
    canonical,
    openGraph: {
      title: name,
      description,
      image,
      url: canonical,
      type: 'product',
    },
    structuredData: [serializeJsonLd(breadcrumb), serializeJsonLd(product)],
  };
}

interface ManagedHeadNode {
  element: Element;
  created: boolean;
  previous: Record<string, string | null>;
}

/**
 * Replaces only our own (or the default) head tags and restores them on cleanup.
 */
export function applyProductSeo(plan: ProductSeoPlan, doc: Document): () => void {
  const previousTitle = doc.title;
  const managed: ManagedHeadNode[] = [];

  function findMeta(attribute: 'name' | 'property', key: string): Element | null {
    for (const element of Array.from(doc.head.querySelectorAll('meta'))) {
      if (element.getAttribute(attribute) === key) return element;
    }
    return null;
  }

  function setMeta(attribute: 'name' | 'property', key: string, content: string): void {
    let element = findMeta(attribute, key);
    let created = false;
    if (!element) {
      element = doc.createElement('meta');
      element.setAttribute(attribute, key);
      doc.head.appendChild(element);
      created = true;
    }
    const previous: Record<string, string | null> = {
      content: element.getAttribute('content'),
      managed: element.getAttribute(MANAGED_ATTRIBUTE),
    };
    element.setAttribute(MANAGED_ATTRIBUTE, 'active');
    element.setAttribute('content', content);
    managed.push({ element, created, previous });
  }

  doc.title = plan.title;
  setMeta('name', 'description', plan.description);
  setMeta('property', 'og:title', plan.openGraph.title);
  setMeta('property', 'og:description', plan.openGraph.description);
  setMeta('property', 'og:type', plan.openGraph.type);
  setMeta('property', 'og:url', plan.openGraph.url);
  if (plan.openGraph.image) setMeta('property', 'og:image', plan.openGraph.image);

  let canonical = doc.head.querySelector('link[rel="canonical"]');
  let canonicalCreated = false;
  if (!canonical) {
    canonical = doc.createElement('link');
    canonical.setAttribute('rel', 'canonical');
    doc.head.appendChild(canonical);
    canonicalCreated = true;
  }
  const canonicalPrevious: Record<string, string | null> = {
    href: canonical.getAttribute('href'),
    managed: canonical.getAttribute(MANAGED_ATTRIBUTE),
  };
  canonical.setAttribute(MANAGED_ATTRIBUTE, 'active');
  canonical.setAttribute('href', plan.canonical);
  managed.push({ element: canonical, created: canonicalCreated, previous: canonicalPrevious });

  const scripts: Element[] = [];
  for (const json of plan.structuredData) {
    const script = doc.createElement('script');
    script.setAttribute('type', 'application/ld+json');
    script.setAttribute(MANAGED_ATTRIBUTE, 'active');
    script.textContent = json;
    doc.head.appendChild(script);
    scripts.push(script);
  }

  return () => {
    doc.title = previousTitle;
    for (const node of managed) {
      if (node.created) {
        node.element.remove();
        continue;
      }
      for (const [attribute, value] of Object.entries(node.previous)) {
        if (value === null) node.element.removeAttribute(attribute);
        else node.element.setAttribute(attribute, value);
      }
    }
    for (const script of scripts) script.remove();
  };
}
