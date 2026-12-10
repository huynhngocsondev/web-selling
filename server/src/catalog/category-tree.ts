import { Types } from 'mongoose';
import { catalogNotFound, catalogWriteConflict, invalidCatalogInput } from './errors.js';

export interface CategoryNode {
  _id: Types.ObjectId | string;
  name: string;
  parentId: Types.ObjectId | string | null;
  isActive: boolean;
  isArchived?: boolean;
  lifecycleVersion?: number;
  childCount?: number;
  directProductCount?: number;
}

function idOf(value: Types.ObjectId | string | null | undefined): string | null {
  if (value == null) return null;
  return String(value);
}

export function validateCategoryTree(categories: CategoryNode[]): void {
  const byId = new Map(categories.map((category) => [idOf(category._id)!, category]));
  for (const category of categories) {
    const parentId = idOf(category.parentId);
    if (!parentId) continue;
    if (parentId === idOf(category._id)) throw invalidCatalogInput('Danh mục không thể là cha của chính nó.');
    const parent = byId.get(parentId);
    if (!parent) throw catalogNotFound();
    if (idOf(parent.parentId)) throw invalidCatalogInput('Cây danh mục chỉ được tối đa hai cấp.');
    if (idOf(parent._id) === idOf(category._id))
      throw invalidCatalogInput('Cây danh mục không được tạo vòng lặp.');
  }
}

export function isCategoryPathActive(
  categoryId: Types.ObjectId | string,
  categories: CategoryNode[],
): boolean {
  const byId = new Map(categories.map((category) => [idOf(category._id)!, category]));
  let current = byId.get(String(categoryId));
  let steps = 0;
  while (current && steps < 2) {
    if (!current.isActive || current.isArchived === true) return false;
    const parentId = idOf(current.parentId);
    if (!parentId) return true;
    current = byId.get(parentId);
    steps += 1;
  }
  return false;
}

export function isCategoryPathArchived(
  categoryId: Types.ObjectId | string,
  categories: CategoryNode[],
): boolean {
  const byId = new Map(categories.map((category) => [idOf(category._id)!, category]));
  let current = byId.get(String(categoryId));
  let steps = 0;
  while (current && steps < 2) {
    if (current.isArchived === true) return true;
    const parentId = idOf(current.parentId);
    if (!parentId) return false;
    current = byId.get(parentId);
    steps += 1;
  }
  return true;
}

export function eligibleLeafIds(categoryId: Types.ObjectId | string, categories: CategoryNode[]): string[] {
  const selectedId = String(categoryId);
  const selected = categories.find((category) => idOf(category._id) === selectedId);
  if (!selected || !isCategoryPathActive(selectedId, categories)) return [];
  if (idOf(selected.parentId)) return [selectedId];
  return categories
    .filter(
      (category) =>
        idOf(category.parentId) === selectedId && isCategoryPathActive(String(category._id), categories),
    )
    .map((category) => String(category._id));
}

export function assertCategoryCanReceiveProduct(
  category: CategoryNode | null | undefined,
): asserts category is CategoryNode {
  if (!category) throw catalogNotFound();
  if ((category.childCount ?? 0) > 0) throw invalidCatalogInput('Sản phẩm phải thuộc danh mục lá.');
}

export function assertCategoryCanReceiveChild(
  category: CategoryNode | null | undefined,
): asserts category is CategoryNode {
  if (!category) throw catalogNotFound();
  if (idOf(category.parentId)) throw invalidCatalogInput('Danh mục chỉ được tối đa hai cấp.');
  if ((category.directProductCount ?? 0) > 0) {
    throw invalidCatalogInput('Hãy chuyển sản phẩm sang danh mục lá khác trước khi thêm danh mục con.');
  }
}

export function assertNoCategoryCycle(
  categoryId: string,
  parentId: string | null,
  categories: CategoryNode[],
): void {
  if (parentId === categoryId) throw invalidCatalogInput('Danh mục không thể là cha của chính nó.');
  const byId = new Map(categories.map((category) => [String(category._id), category]));
  let current = parentId ? byId.get(parentId) : undefined;
  let steps = 0;
  while (current && steps < 3) {
    if (String(current._id) === categoryId)
      throw invalidCatalogInput('Không thể tạo vòng lặp trong cây danh mục.');
    current = current.parentId ? byId.get(String(current.parentId)) : undefined;
    steps += 1;
  }
  if (current) throw invalidCatalogInput('Cây danh mục chỉ được tối đa hai cấp.');
}

export function assertConcurrentGuard(result: { modifiedCount: number }, message?: string): void {
  if (result.modifiedCount !== 1) throw catalogWriteConflict(message);
}
