# Data Model: Catalog Archive/Restore

## Lifecycle model

All archive transitions preserve the catalog record and its globally unique identifiers. “Archived” is independent from the existing sale/display status fields.

### Product

| Field | Type | Rule |
|---|---|---|
| `isArchived` | Boolean, default false | `true` removes the product from public catalog and makes every child SKU unsellable through parent eligibility. Missing legacy field means false. |
| `lastArchivedAt` | Date or null | Server timestamp of the most recent successful archive; retained after restore for Admin audit summary. |
| `lastArchivedBy` | User reference or null | ADMIN actor of the most recent successful archive. |
| `lastRestoredAt` | Date or null | Server timestamp of the most recent successful restore; event history remains canonical. |
| `lastRestoredBy` | User reference or null | ADMIN actor of the most recent successful restore. |
| `lifecycleVersion` | non-negative integer | Compare-and-set/write-fence for parent/product lifecycle transitions; incremented only by committed lifecycle or effective-sale mutations that need serialization. |
| `businessStatus` | Existing enum | Product restore sets `DISCONTINUED`; explicit existing Admin sale-status action is required to return to `ACTIVE`. Archive itself does not mutate child SKU flags. |

Existing unique `productCode` and `slug` indexes remain global and unchanged. No archive-specific partial uniqueness.

### CatalogIdentifierSequence (new atomic counters)

| Field | Type | Rule |
|---|---|---|
| `_id` | String `catalog-product-code` or `variant:<productId>` | Singleton identity for the global product-code counter or one product's SKU counter; MongoDB `_id` uniqueness prevents duplicate counters. |
| `value` | Safe non-negative integer | Atomically incremented with `findOneAndUpdate` for productCode or SKU creation. Product code format is `SP` + decimal padded to at least six digits; SKU format is `<productCode>-V` + at least three digits. Failed product-code creates may leave gaps; values are never decremented or reused. |

Before returning a candidate, the allocator checks Product by `productCode` and Variant by `sku` without excluding archived records. Existing global unique indexes remain the final write guards. Client request productCode/SKU are ignored by create APIs; updates cannot change existing identifiers.

### Variant / SKU

| Field | Type | Rule |
|---|---|---|
| `isArchived` | Boolean, default false | `true` hides the SKU from public product variant data and blocks cart/quote purchase. Parent product archive also blocks it without mutating this flag. Missing legacy field means false. |
| `lastArchivedAt` | Date or null | Server timestamp of most recent individual SKU archive. |
| `lastArchivedBy` | User reference or null | ADMIN actor of most recent individual SKU archive. |
| `lastRestoredAt` | Date or null | Server timestamp of most recent successful individual SKU restore. |
| `lastRestoredBy` | User reference or null | ADMIN actor of most recent successful individual SKU restore. |
| `lifecycleVersion` | non-negative integer | Conditional write fence for archive/restore and parent eligibility races. |
| `isActive` | Existing Boolean | Product archive leaves it unchanged. Individual SKU restore sets false; a separate ADMIN activation is required to sell it. |
| `sku` | Existing globally unique string | New API-created SKU is server-assigned as `<productCode>-V` plus a three-digit-minimum sequence from `CatalogIdentifierSequence` id `variant:<productId>`. Existing SKU is immutable on attribute/price/status/archive/restore changes and remains reserved while archived. |
| `attributes` | Map stable attribute key → value | New/updated values use stable normalized keys; standard keys remain `material`, `color`, `size`. Empty map represents a default SKU. |
| `attributeLabels` | Map stable attribute key → display label | New friendly labels are stored separately from keys. Missing legacy label entries fall back to known material/color/size labels or a humanized key; no destructive data rewrite is required. |
Existing unique `sku` index remains global whether archived or not.

### Variant attribute combination guard

- Attribute name label is normalized (Vietnamese diacritics/case/separators) before duplicate-name validation. One request with a label-only or value-only row is rejected; fully blank rows are ignored.
- One product can have only one default empty-attribute SKU and only one SKU per normalized label/value bundle. Compare all sibling variants including archived records. If the matching bundle belongs to an archived SKU, return its SKU and tell Admin to restore it instead of creating another.
- No new global DB unique index is added for attribute bundles. Product lifecycleVersion is the shared transaction fence that serializes SKU create/attribute edits; the service reads all siblings including archived and enforces bundle uniqueness for new/changed values atomically. Existing legacy keys/maps remain readable; old records are not renamed or merged during schema startup. Restore is rejected if an active sibling already uses that bundle.
- Default SKU identity is the empty normalized bundle (`[]`); at most one is allowed per product, including archived siblings.

### Slug creation/update rules

- For a new product, the base slug comes from an Admin-edited suggestion or the product name. Normalize to ASCII lowercase kebab-case (Vietnamese accents removed, `đ` → `d`, repeated/non-alphanumeric separators collapsed).
- Create tries the base slug, then `-2`, `-3`, etc. using length-bounded candidates; collision lookup includes archived products. Slug unique index remains final guard. A concurrent unique-index race retries candidate allocation inside a new transaction; no Product/image/category count partial write survives an abort.
- Update with omitted slug preserves the existing value. Explicit slug change uses normalized valid lowercase kebab-case and checks global uniqueness excluding only the current Product; a collision returns field `slug`, never auto-renames the existing Product.

### Category

| Field | Type | Rule |
|---|---|---|
| `isArchived` | Boolean, default false | Archived category is excluded from Admin normal list/public tree and makes its product path unavailable. Missing legacy field means false. |
| `lastArchivedAt` | Date or null | Server timestamp of the most recent category archive. |
| `lastArchivedBy` | User reference or null | ADMIN actor of most recent archive. |
| `lastRestoredAt` | Date or null | Server timestamp of most recent successful category restore. |
| `lastRestoredBy` | User reference or null | ADMIN actor of most recent category restore. |
| `lifecycleVersion` | non-negative integer | Shared write fence for category archive eligibility, child restore/move and product sale eligibility in the branch. |
| `parentId`, `isActive` | Existing values | Category archive leaves visibility unchanged. Restore changes only the target archive state and preserves `isActive`; `isActive=false` legacy-hidden data therefore remains non-public. Category admin edit API does not accept visibility writes. |

Category branch archive in one guarded transition:

1. The target exists and is not already archived.
2. Expand target plus all descendants (maximum two levels); already archived descendants are retained and do not get duplicate events.
3. No product in the complete subtree is for sale: product not archived, `businessStatus=ACTIVE`, and at least one variant not archived and `isActive=true`. A blocker aborts the entire branch and includes product name/code and assigned category ID/name.
4. No concurrent product/variant activation, product move, child restore, or child creation can pass the same category lifecycle fence before archive commits.
5. Every currently unarchived category in the branch and one `ARCHIVE` event per changed category are written in the same transaction. Failure at any write/event rolls back the whole branch.

An ADMIN-only read preview returns every category in the branch plus the current selling-product blockers. It is informational only; archive confirmation reruns all checks inside its transaction.

Category child restore requires an existing, non-archived parent which remains a valid root under current two-level/no-cycle rules. An optional valid `targetParentId` can move the child and restore in one transaction. It does not restore any sibling/descendant.

### CatalogLifecycleEvent (new append-only collection)

| Field | Type | Rule |
|---|---|---|
| `_id` | ObjectId | Event identity. |
| `targetType` | enum `PRODUCT`, `VARIANT`, `CATEGORY` | Which catalog record transitioned. |
| `targetId` | ObjectId | Stable record reference; event history remains even when record is archived/restored repeatedly. |
| `action` | enum `ARCHIVE`, `RESTORE` | Successful lifecycle transition only. |
| `actorId` | ObjectId → User | Authenticated ADMIN taken from server session. |
| `occurredAt` | Date | Server-generated UTC time, not client-provided. |

Every state transition and corresponding event insert run in the same transaction. Failed authorization, eligibility, identifier conflict, stale-state CAS or transaction abort writes no success event. Index `{targetType: 1, targetId: 1, occurredAt: -1}` supports entity history; `{actorId: 1, occurredAt: -1}` supports actor lookup. This is feature-specific audit, not a general audit framework.

## State transitions

| Target | Transition | Result |
|---|---|---|
| Product | active/not archived → archived | Set archive metadata; product and all child SKUs become effectively unavailable; leave each variant `isActive`/`isArchived` unchanged. |
| Product | archived → restored | Clear effective archive; set product `businessStatus=DISCONTINUED`; child SKU archive states unchanged; product remains not for sale until separate activation. |
| Variant | not archived → archived | Set archive metadata; only that SKU becomes unavailable; sibling variants unaffected. |
| Variant | individually archived → restored | Clear its archive flag; set `isActive=false`; require separate activation. Product parent archive still blocks it. |
| Category | eligible/not archived → archived | Set archive metadata only after child and sellability checks; no child state changes. |
| Category | archived → restored | Clear target archive state; preserve target `isActive`; no child restore. Child restore remains guarded by valid parent. |

## Read projections

- Normal Admin product/category/SKU queries use `isArchived != true` and retain existing non-archive status filters.
- Archived Admin lists use `isArchived=true`, query-backed search and bounded paging.
- The Admin product category picker searches/paginates across eligible leaf categories server-side; each item includes the stable category ID and full parent/category path. Only active, non-archived child leaves under an active, non-archived root are selectable for new assignments.
- Public category/product/SKU projections and product direct/by-id reads include effective category path, product and variant archive checks. Archived products are not returned publicly; individually archived variants are omitted from customer variant lists.
- Cart resolves archived references to explicit unavailable status using line snapshots; row remains removable.
- Quote/checkout rejects the complete cart if any referenced record is unavailable; it creates no order/reservation partial result.
- Order query reads its stored snapshot only; lifecycle state is not joined into an old order.

## Legacy and identifier conflict behavior

- Existing documents without `isArchived`/lifecycle metadata behave as unarchived. Legacy category `isActive=false` remains hidden during review, preview, archive and restore. ADMIN archives eligible legacy-hidden branches through the branch action; if a product blocker remains, no category is changed and the response provides the moves needed. No migration path sets `isActive=true` or republishes old data.
- Existing unique indexes on productCode/slug/SKU remain unconditional. Archive never releases these identifiers.
- Before restore, detect another record with the same productCode, slug or SKU. On conflict, keep target archived and return a field-specific 409. Map duplicate-key race using Mongo key details to the same user-facing field. Do not auto-rename.
- Initialize/readiness-check the lifecycle event model/indexes before writes. If transactional/index readiness is unavailable, fail closed for archive/restore.
