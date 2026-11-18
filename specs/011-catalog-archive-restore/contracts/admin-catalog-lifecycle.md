# Admin Catalog Lifecycle API Contract

**Status**: Implemented on local branch; revised for category branch archive/restore and product identity/category picker on 2026-11-18. Existing product/SKU lifecycle endpoints remain compatible.

All paths below are relative to `/api/admin/catalog`. Router-level session authentication + `ADMIN` role checks remain mandatory. Every mutation additionally requires CSRF. Actor identity is taken from the authenticated session; request bodies cannot set actor/time or archive flags directly.

## Lists

### Products

`GET /products?view=active|archived&q=&categoryId=&businessStatus=&variantActive=&page=&limit=`

- Omitted `view` means `active`; active list excludes archived products and includes existing product/variant status filters.
- `view=archived` returns only archived products. Search remains over product name/code and related SKU; category and other compatible filters apply to the archived result set.
- `page` and `limit` are bounded; sort is stable by product name then ID.
- Response retains current page envelope and adds lifecycle audit summary fields from the latest event where available.

### Variants / SKUs

`GET /variants?view=active|archived&q=&productId=&page=&limit=`

- Omitted `view` means active/non-archived SKU list. `view=archived` yields archived SKU across products.
- Search supports SKU/product name/code; optional product filter keeps ProductEditor context.
- Response includes parent identity/status, SKU own active status, effective parent availability and last archive/restore actor/time summary.
- Results are stable-sorted by SKU then ID and paginated server-side.

### Categories

- `GET /categories` keeps the Admin category-tree response but omits archived nodes from the normal management tree. It includes legacy `isActive=false` records with their visibility value so they remain outside storefront while Admin reviews/converts them. Product-editor selectable leaves exclude archived/invalid path.
- `GET /categories/archived?q=&page=&limit=` returns a paginated flat archived list with parent/child marker and last lifecycle actor/time; search applies only to this archived query.
- `GET /categories/:categoryId/archive-preview` (ADMIN-only) returns root identity, all branch categories (including already archived descendants), categories that would transition, and selling-product blockers with product ID/name/code plus assigned category ID/name. Read-only; no status/event mutation.
- `GET /categories/selectable?q=&page=&limit=` returns only active, non-archived leaf child categories whose root parent is active and non-archived. Search matches category name or full `parent / child` path across the entire eligible set, before server paging; sort is stable by path then ID.

### Product identifiers and category assignment

- `POST /products` does not accept client authority over `productCode`; the service allocates `SP` + at least six digits from an atomic singleton sequence and the existing global unique index guards persistence. Gaps are allowed. Allocation checks every Product record, including archived records.
- Create slug is optional; absent slug derives from name. Supplied/derived slug is normalized to lowercase ASCII kebab-case and if occupied (including archived Product) the server appends `-2`, `-3`, etc. A unique-index race retries suffix resolution before returning.
- `PATCH /products/:productId` never changes `productCode`; a different client value is rejected. Omitted slug means preserve the old slug even when name changes. Explicit slug updates are normalized/validated and reject a collision rather than suffixing.
- Product create and category-changing update use only a selectable leaf category. Product update revalidates its current category too: it must still exist, be non-archived, be a leaf and have an available root parent. If the category changed between form load and submit, no product/category/image state is partially committed.
- `POST /products/:productId/variants` ignores any client `sku`; it atomically increments `CatalogIdentifierSequence` `_id=variant:<productId>` and assigns `<productCode>-V` + three-digit-minimum suffix. Global unique `variants.sku` remains final guard; archived SKU candidates are never reused.
- Variant create/update accepts `attributeRows: [{ key?, label, value }]` from the editor, while retaining `attributes` map compatibility for older internal/API clients. Stored `attributes` are stable key → value; `attributeLabels` is the separate key → UI label map. Missing label maps on legacy documents are read using material/color/size mappings and humanized-key fallback.
- Fully blank attribute rows are omitted. A row with only label or value and duplicate labels after Vietnamese/case/separator normalization are 400 errors. One empty default SKU is allowed per product. A transaction holding the Product lifecycleVersion fence reads all sibling variants including archived and blocks a duplicate normalized label/value bundle; an archived match returns `VARIANT_ATTRIBUTES_ARCHIVED` with SKU/id and restore guidance. No new unique index or automatic data rewrite is introduced for legacy bundles.
- `PATCH /variants/:variantId` preserves immutable SKU; changed `sku` is rejected. Attribute/price/status updates serialize through the parent Product fence; changing attributes rechecks bundle uniqueness before write.

### Lifecycle history

`GET /lifecycle-events?targetType=&targetId=&page=&limit=` (optional target filters; Admin-only) returns append-only `action`, `actorId`/display DTO and `occurredAt`, newest first. Never exposes session/token data.

## Mutations

| Method/path | Request | Success | Key rejection |
|---|---|---|---|
| `POST /products/:productId/archive` | Empty JSON | `200 { product, lifecycleEvent }`; product archive + event commit together; child SKU flags are unchanged. | `404` missing; `409 CATALOG_CONFLICT` if already archived/stale; authorization/CSRF errors; `503` transaction/index readiness. |
| `POST /products/:productId/restore` | Empty JSON | `200 { product, lifecycleEvent }`; clear product archive and set `businessStatus=DISCONTINUED`; no child SKU restore. | `409 CATALOG_IDENTIFIER_CONFLICT` with `field: productCode|slug`; record remains archived. |
| `POST /products` | `{ name, categoryId, ...; productCode?; slug? }` (`productCode` ignored; slug optional) | `201 { product }`; backend allocates immutable code, normalizes/suffixes new slug and writes only for a currently selectable category. | `400/409` invalid/stale category or invalid slug; duplicate index races retry slug/code candidate; no Product/asset reference partial write. |
| `PATCH /products/:productId` | Product fields; `categoryId?`, `slug?`, `productCode?` (only identical legacy value tolerated) | `200 { product }`; productCode remains unchanged; omitted slug remains unchanged; current category is revalidated at commit. | `400 PRODUCT_CODE_IMMUTABLE` for attempted change; `409 CATALOG_IDENTIFIER_CONFLICT` field `slug`; stale/non-leaf/unavailable category aborts all fields. |
| `POST /variants/:variantId/archive` | Empty JSON | `200 { variant, lifecycleEvent }`; only target variant archived. | `404`, stale state `409`, authorization/CSRF/readiness errors. |
| `POST /variants/:variantId/restore` | Empty JSON | `200 { variant, lifecycleEvent }`; clear archive, set `isActive=false`. | `409 CATALOG_IDENTIFIER_CONFLICT` with `field: sku`; parent product archive still blocks purchase. |
| `POST /categories/:categoryId/archive` | Empty JSON | `200 { categories: [...], lifecycleEvents: [...] }`; re-evaluates the branch and blockers inside the transaction, archives every unarchived category in the branch, and appends one event per transition. `isActive` is unchanged. | `409 CATEGORY_HAS_SELLABLE_PRODUCTS` with blockers `{ productId, name, productCode, categoryId, categoryName }`; no category/event write. Stale tree/readiness/transaction conflict also writes nothing. |
| `POST /categories/:categoryId/restore` | `{ "targetParentId"?: string }` | `200 { category, lifecycleEvent }`; restores target only and preserves `isActive`; optional move and restore are atomic. | `409 CATEGORY_PARENT_INVALID` with instruction to restore parent or move child; cycle/depth or stale state conflict. |

## Identifier conflict response

```json
{
  "error": {
    "code": "CATALOG_IDENTIFIER_CONFLICT",
    "message": "Không thể khôi phục vì SKU đã được sử dụng.",
    "field": "sku"
  }
}
```

`field` is one of `sku`, `productCode`, or `slug`. The archived record stays archived and no lifecycle event is inserted. Existing unique indexes remain unconditional. A genuine stale-write/transaction conflict is a distinct generic `CATALOG_CONFLICT`; it must not be mislabeled as an identifier conflict.

## Atomicity and compatibility

- Archive marker/state, conditional status changes (for restores), category parent/count adjustments where applicable, and event insert share one transaction.
- Every read/write participating in a transaction receives the same session; do not parallelize operations in one transaction.
- Existing create/edit endpoints reject or ignore user-supplied lifecycle fields; only explicit lifecycle actions transition archive state.
- Category create/edit does not expose a visibility toggle. Category PATCH containing `isActive` is rejected; branch archive and category restore preserve the existing visibility bit. Legacy `isActive=false` stays excluded from storefront and is never auto-enabled.
- Atomic product-code sequence increments may leave gaps on failed requests, but productCode is never recycled. Product slug conflict retry changes only the new record candidate; existing/archived slugs remain reserved.
- Branch archive's state writes and all category `ARCHIVE` events are atomic in one transaction. Branch preview is not a lock or authorization to archive; POST always rechecks.
- Public catalog routes are not extended with archive query filters; their existing public contract automatically excludes archived product/category/SKU data.
- Cart and quote routes keep their shape except for an explicit unavailable reason/state for archived product/SKU. Order DTO snapshots do not change.
- `POST /api/orders` continues to recompute the current quote inside the order transaction. `quoteFingerprint` alone never authorizes purchase: if archive occurs after quote issuance but before order placement, current effective availability fails and no order/reservation is written.
