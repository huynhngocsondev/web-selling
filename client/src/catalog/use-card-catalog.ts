import { useEffect, useRef, useState } from 'react';
import {
  getCatalogCategories,
  getCatalogProduct,
  type CatalogCategory,
  type CatalogProductDetail,
} from '../api';

function categoryName(categories: CatalogCategory[], id: string): string | undefined {
  for (const category of categories) {
    if (category.id === id) return category.name;
    const match = categoryName(category.children, id);
    if (match) return match;
  }
}

// Related items and best sellers can reference the same product on one page.
const requests = new Map<string, Promise<CatalogProductDetail>>();
function requestDetail(slug: string) {
  const pending = requests.get(slug);
  if (pending) return pending;
  const request = getCatalogProduct(slug).finally(() => requests.delete(slug));
  requests.set(slug, request);
  return request;
}

let taxonomy: Promise<CatalogCategory[]> | undefined;
export function useCardCatalog(slug: string, categoryId?: string, categories?: CatalogCategory[]) {
  const cardRef = useRef<HTMLLIElement>(null);
  const [visible, setVisible] = useState(false);
  const [detail, setDetail] = useState<CatalogProductDetail>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [tree, setTree] = useState<CatalogCategory[]>([]);
  useEffect(() => {
    if (!cardRef.current || visible) return;
    if (!('IntersectionObserver' in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setVisible(true);
    });
    observer.observe(cardRef.current);
    return () => observer.disconnect();
  }, [visible]);
  useEffect(() => {
    if (!visible) return;
    let active = true;
    setError(false);
    requestDetail(slug)
      .then((data) => {
        if (active) setDetail(data);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [visible, slug, attempt]);
  useEffect(() => {
    if (!visible || categories) return;
    let active = true;
    taxonomy ??= getCatalogCategories().catch((reason) => {
      taxonomy = undefined;
      throw reason;
    });
    taxonomy
      .then((data) => {
        if (active) setTree(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [categories, visible]);
  return {
    cardRef,
    detail,
    error,
    category: categoryName(categories ?? tree, detail?.categoryId ?? categoryId ?? ''),
    load: () => setVisible(true),
    retry: () => setAttempt((n) => n + 1),
  };
}
