# API Contract: Catalog, products and SKU variants

This contract implements `spec.md`. Public endpoints return only data allowed by the status policy. ADMIN management routes require the existing active ADMIN session and CSRF on mutations. DTOs are allowlists and never include inventory quantities or internal guard counters.

## Shared conventions

- JSON errors use `{ "error": { "code": "...", "message": "..." } }`.
- VND money is a decimal string to preserve int64 precision; `"0"` is valid.
- Images are ordered `{url, altText}` references to legacy HTTP(S) assets or locally uploaded product assets.
- Admin-only errors: `401` unauthenticated, `403` insufficient role/CSRF, `400` invalid fields/query, `404` missing or not-publicly-visible resource, `409` unique/tree/concurrency conflict, `503` required catalog indexes/transaction topology unavailable.
- A write error/transaction abort never returns a success-shaped DTO.

## Public catalog

### `GET /api/catalog/categories`

Return only effectively active categories: a category is public if it and every ancestor are active. Disabled ancestors remove the full subtree from this response.

```json
{
  "categories": [
    {
      "id": "<root-id>",
      "name": "Sofa",
      "children": [{ "id": "<leaf-id>", "name": "Sofa vải", "children": [] }]
    }
  ]
}
```

### `GET /api/catalog/products`

Query: `q` (product name/productCode/variant SKU; case- and Vietnamese-diacritic-insensitive literal substring), `categoryId`, `sort=name|price`, `direction=asc|desc`, `page` (1-based, default 1). Page size is fixed at 12. Selecting a root includes eligible products from descendant leaves; selecting a child is exact. No status query is defined on public endpoints; `status`, `businessStatus` or `variantActive` returns `400` because status filters are Admin-only.

List API includes only `businessStatus=ACTIVE` products whose category path is active. `startingPriceVnd` is the minimum price among variants permitted for public display, including inactive variants exposed disabled by policy. Price sort uses that value. For a product with no variant, return `null`; never synthesize price/stock.

```json
{
  "items": [
    {
      "id": "<product-id>",
      "name": "Sofa Milano",
      "productCode": "SOF-MIL",
      "slug": "sofa-milano",
      "categoryId": "<leaf-id>",
      "businessStatus": "ACTIVE",
      "images": [{ "url": "https://approved.example/sofa.webp", "altText": "Sofa vải màu xám" }],
      "startingPriceVnd": "8000000",
      "hasPriceRange": true
    }
  ],
  "page": 1,
  "pageSize": 12,
  "totalItems": 1,
  "totalPages": 1
}
```

### `GET /api/catalog/products/{slug}`

Return product detail and displayable variants. If any category in the path is inactive, return `404` without product data, including for direct URLs. If the category path is active but the product is discontinued, direct detail may return the product with an unavailable state and no purchase action. Inactive variants are included with `isActive:false` for disabled display. No inventory data is returned.

```json
{
  "product": {
    "id": "<product-id>",
    "name": "Sofa Milano",
    "productCode": "SOF-MIL",
    "slug": "sofa-milano",
    "businessStatus": "ACTIVE",
    "description": "Mô tả sản phẩm",
    "images": [{ "url": "https://approved.example/sofa.webp", "altText": "Sofa vải màu xám" }],
    "startingPriceVnd": "8000000",
    "hasPriceRange": true,
    "variants": [
      { "id": "<variant-id>", "sku": "SOF-MIL-VAI-XAM", "attributes": { "material": "Vải", "color": "Xám" }, "priceVnd": "8000000", "isActive": true, "image": null }
    ]
  }
}
```

## ADMIN catalog management

All Admin routes require active `ADMIN`; no catalog-write endpoints are available to STAFF or CUSTOMER.

### Categories

- `GET /api/admin/catalog/categories` returns the full two-level tree and each node's own `isActive` state, including hidden branches. Root nodes include derived `canReceiveChild` (no direct products); it does not expose internal counters, and multiple children remain allowed.
- `POST /api/admin/catalog/categories` creates a root if `parentId` is null/omitted, otherwise a child under an eligible root.
- `PATCH /api/admin/catalog/categories/{categoryId}` updates the node's name, parent or its own active status. There is no hard-delete endpoint.
- Reject a third level, self-parent/cycle, adding a child to a category with direct products, or a reparent that violates depth/leaf rules. Toggle only the targeted category's stored status; do not mutate descendants/products.

Example child create:

```json
{ "name": "Sofa vải", "parentId": "<root-category-id>" }
```

### Products

- `GET /api/admin/catalog/products` supports `q` (product name/productCode/variant SKU, case- and Vietnamese-diacritic-insensitive), `categoryId`, `businessStatus=ACTIVE|DISCONTINUED`, variant active-status filter, `page`, and optional `limit=10|20|50` (default 12 when omitted). Invalid limits return 400. Parent category selection includes descendant products. Filtering/counting and fetching the requested stable page are server-side; an out-of-range page clamps after filtering.
- `POST /api/admin/catalog/products` requires a leaf `categoryId`; fields include `name`, unique `productCode`, unique `slug`, description, business status and image references.
- `GET /api/admin/catalog/products/{productId}` returns Admin-safe details independent of storefront visibility.
- `PATCH /api/admin/catalog/products/{productId}` updates product fields or moves it to a leaf. Reassignment participates in the category/product transaction and counter updates.
- Duplicate productCode/slug returns `409`; the old product and all category counters remain unchanged.

### Product image files

- `POST /api/admin/catalog/images` requires active `ADMIN` and CSRF; accepts one multipart `file`, JPEG/PNG/WebP only, maximum 5 MiB. The server decodes and normalizes image bytes before saving them under `PRODUCT_IMAGE_UPLOAD_DIR`, an existing absolute directory outside the repository. Invalid/mismatched content returns `400`, oversized input returns `413`, and an unavailable directory returns `503`.
- The response is `{url, contentType, sizeBytes}` where `url` is `/api/catalog/images/{assetId}`; storage paths/keys are never returned.
- `GET /api/catalog/images/{assetId}` is public only after the asset is attached to a saved product or variant; it returns the verified image with `nosniff` and immutable caching headers.
- `DELETE /api/admin/catalog/images/{assetId}` requires active `ADMIN` and CSRF, and only removes an unattached upload. Product and variant image references are attached atomically with catalog writes. Unattached files are cleaned after 24 hours, including uploads abandoned by a closed browser.

### Variants and images

- `POST /api/admin/catalog/products/{productId}/variants` creates a variant.
- `PATCH /api/admin/catalog/variants/{variantId}` updates attributes, nonnegative VND price (zero accepted), `isActive`, shipping-group assignment, or optional `image: {url, altText} | null`; SKU remains immutable and the write does not change inventory.
- Duplicate SKU returns `409` even under concurrent requests; the unique index is authoritative.
- Product image references are added/reordered/removed within product updates. Every reference has alt text. New images use the file upload route above; legacy HTTP(S) references remain valid. Removing a reference does not delete its source file.
- A variant may have one optional image reference. It is returned in public detail and Admin variant DTOs. The detail gallery uses the selected variant image when present, otherwise the ordered product gallery; product cards/lists always use product images. Clearing an image sets `image: null` and does not delete the immutable source asset.

## Atomicity and transaction boundaries

Category child/reparent operations and product create/move operations update related Category/Product documents and guard counters in a single multi-document MongoDB transaction. Every read/write in the transaction receives the same Mongoose session and executes sequentially. Tree/leaf/counter validation failure aborts all writes. Unique productCode/slug/SKU indexes enforce uniqueness independently; duplicate-key and transaction conflicts map to safe `409` errors.
