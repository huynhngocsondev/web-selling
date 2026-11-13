# Data Model: Danh mục, sản phẩm và biến thể SKU

Business constraints in this document are from `spec.md`. Fields/counters/indexes marked **[Technical proposal]** are proposed representations, not new owner decisions.

## 1. Category (`categories`)

Each document is a category node. A root has `parentId = null`; a child points to one root. A child cannot have children. A root without children is a leaf.

| Field | Type | Required/default | Meaning/validation |
|---|---|---|---|
| `_id` | ObjectId | generated | Stable category identifier for routes/references. |
| `name` | String | required | Display name; trim and validate non-empty/length. |
| `parentId` | ObjectId reference to Category or null | `null` | **[Technical proposal]** Root/child reference. Validate root-only parent, max depth two, no self-parent/cycle. |
| `isActive` | Boolean | `true` | Category's own state; public visibility is derived from this node plus every ancestor. Do not mutate descendants when toggled. |
| `childCount` | Integer | `0` | **[Technical proposal]** Direct-child concurrency guard; internal only, not in API. |
| `directProductCount` | Integer | `0` | **[Technical proposal]** Product-count concurrency guard; internal only, not in API. |
| `createdAt`, `updatedAt` | UTC Date | timestamps | Document lifecycle timestamps. |

Category slug/URL uniqueness is not an owner-confirmed requirement. Use stable IDs in category routes; a presentation slug is optional technical work, not a required unique category key.

## 2. Product (`products`)

| Field | Type | Required/default | Meaning/validation |
|---|---|---|---|
| `_id` | ObjectId | generated | Stable product ID. |
| `productCode` | String | required | Unique across products; trim before storing as a validation proposal. |
| `slug` | String | required | Unique across products; canonical lower-case slug is a technical convention. |
| `categoryId` | ObjectId reference to Category | required | Exactly one leaf category. A product cannot reference a root with children. |
| `name` | String | required | Product display name; trim/validate. |
| `description` | String | optional | Product description; treat as text, not trusted markup. |
| `images` | Array of `{url, altText}` | `[]` | Ordered references to legacy HTTP(S) assets or locally stored product images; alt text is required. Removing a reference does not delete the source file. New uploads use the separate `productImageAssets` metadata collection and filesystem configured outside Git. |
| `businessStatus` | enum-like string | `ACTIVE` | Own product status (`ACTIVE`/`DISCONTINUED` are representation values); discontinued products are omitted from lists but may appear on direct detail with unavailable status if category path is active. |
| `createdAt`, `updatedAt` | UTC Date | timestamps | Document timestamps. |

ProductCode and slug uniqueness use separate unique indexes. Product category moves and create operations update category guard counters in the same transaction.

## 2.1 Product image asset (`productImageAssets`)

| Field | Type | Constraints | Meaning |
|---|---|---|---|
| `storageKey` | String | Unique random key; never returned to clients | File name under the configured upload directory. |
| `storageState` | Enum | `WRITING`, `READY`, `ATTACHED`, `DELETING` | Controls publication, transactional product attachment and orphan cleanup. |
| `contentType` | Enum | JPEG, PNG or WebP | Determined from decoded image content, not the filename. |
| `sizeBytes` | Number | Positive safe integer, at most 5 MiB | Size of normalized stored image bytes. |

The public image URL contains only the asset ObjectId. Upload authorization is ADMIN-only; public reads return normalized image bytes. Unattached uploads older than 24 hours are cleaned up, and attached source files are not removed when a product reference is deleted.

## 3. Variant (`variants`)

| Field | Type | Required/default | Meaning/validation |
|---|---|---|---|
| `_id` | ObjectId | generated | Stable variant ID. |
| `productId` | ObjectId reference to Product | required | Owning product. |
| `sku` | String | required | Unique across all variants. Enforced by a MongoDB unique index; never trust a pre-check alone. |
| `attributes` | Map/object of string values | `{}` | Product choices such as material, color and size. Exact allowable keys are a technical validation rule for implementation. |
| `priceVnd` | BSON int64 / Mongoose BigInt | required | Nonnegative VND integer; zero is valid. JSON API values are decimal strings. |
| `isActive` | Boolean | `true` | Inactive variant remains in customer detail as a disabled option; it is not a purchase action. |
| `createdAt`, `updatedAt` | UTC Date | timestamps | Document timestamps. |

No inventory fields or stock snapshot belong to this feature.

## 4. Relationships, indexes and derived data

```text
Category(root) 1 ─── 0..N Category(child)
Category(leaf) 1 ─── 0..N Product
Product        1 ─── 0..N Variant
```

**Required uniqueness**:

| Collection | Unique index | Source |
|---|---|---|
| `products` | `{productCode: 1}` | Owner-confirmed. |
| `products` | `{slug: 1}` | Owner-confirmed, unique among products. |
| `variants` | `{sku: 1}` | Owner-confirmed, global across variants. |

**Query indexes (technical proposals)**: `categories {parentId:1,isActive:1}`; `products {categoryId:1,businessStatus:1}`; `variants {productId:1,isActive:1}`. Do not add a unique category-slug index from the old DATABASE proposal because category slug uniqueness was not approved.

`effectiveCategoryVisibility` is derived at read time by walking the maximum two-level path; it is never written over `Category.isActive` or `Product.businessStatus`. Category-parent storefront selection expands to eligible child leaf IDs; selecting a child uses that leaf only. Public queries omit a product if any category path node is inactive; direct details for such products return no catalog data. Discontinued products are omitted from list APIs; a direct detail with an active category path may show its own discontinued status. Public API exposes no status filter; Admin list filters category/product/variant status.

`startingPriceVnd` is derived from the lowest price among variants permitted by the public display policy. Because inactive variants are displayed disabled, their prices are in the displayed set. The same derived value drives ascending/descending price sorting. Do not persist a cached product minimum in the first implementation. Return no price (`null`) when there are no variants; never substitute stock or a fabricated price.

## 5. Category/product state constraints

- A root may have multiple children if it has no direct products. The presence of any child makes the root a non-leaf.
- A category with direct products cannot receive a child; the Admin moves its products to other eligible leaves first.
- A category with children cannot be moved beneath another root because that would create level three. A child may be reparented to another root or promoted to a root only if the resulting tree stays valid.
- Create/move Product requires target `childCount = 0`. Create child requires target root and `directProductCount = 0`. Counter updates and record writes must commit/rollback together.
- Category deactivation hides its subtree and direct product URLs without updating child/product state. Re-enable exposes only items eligible by their own stored state.
- There is no hard-delete category operation. Products/variants retain their own business/active status rather than inheriting writes from a parent.

## 6. Transaction boundary and concurrency requirements

**Multi-document transactions are required** for category-tree/product-leaf mutations. The invariants span `categories` and `products`; transactions only around snapshot reads are insufficient.

**[Technical proposal: guard counters]** Maintain `childCount` and `directProductCount` on category documents. Every operation touching these counters must also update the associated Category/Product documents in the same transaction:

1. Create child: conditionally update the root only if `directProductCount=0`, increment `childCount`, insert child.
2. Create/move product: conditionally update source/target leaf counters, update `categoryId` or insert Product.
3. Reparent child: conditionally update old/new root counters and `parentId`, validating target/root/depth and subtree shape.
4. Same-category category/product race: both operations write the same category document in a transaction. A write conflict or failed guard aborts/retries one request; never permit a parent to commit with both direct products and child categories.
5. Counters remain internal and are reconciled/checked against actual documents in integration tests. If another write-guard representation is chosen, it must provide the same concurrent guarantees.

Variant and Product unique constraints are still enforced by unique indexes; transaction retries must map duplicate-key/conflict outcomes to safe API errors. Operations inside one transaction are sequential and receive the same Mongoose session. Category status toggles are single-document updates and do not rewrite descendants; subsequent public reads compute the path again.
