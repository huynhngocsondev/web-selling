# Implementation Plan: Danh mục, sản phẩm và biến thể SKU

**Bổ sung 11/12/2026 — R-02 mô tả chi tiết:** dùng Tiptap 3.35.2 (React/StarterKit/Image/pm) cho ADMIN, nạp văn bản cũ thành paragraph khi mở editor; dữ liệu mới là JSON giới hạn node/mark, ảnh URL nội bộ MongoDB và `alt`, server tự dẫn xuất `description` chữ cho API/SEO cũ. Upload ảnh dạng READY khi lưu form; cùng transaction Product attach tất cả ảnh đã chèn, lỗi lưu dọn ảnh READY, ảnh chưa gắn vẫn 404. React chỉ render các node đã kiểm bằng JSX, không dùng `dangerouslySetInnerHTML`; không migration/đổi thông số kỹ thuật. Editor tải theo chunk riêng để không đẩy Tiptap vào trang storefront. Hướng dẫn chính thức Tiptap React/Image đã đối chiếu ngày 11/12.

**Branch**: `003-catalog-product-variants` | **Date**: 2026-10-18 | **Spec**: [spec.md](spec.md)

**Input**: Owner-confirmed requirements in `specs/003-catalog-product-variants/spec.md`.

## Summary

Add Admin-managed categories/products/variants and public catalog browsing to the existing client/server workspaces. Use multi-document MongoDB transactions and category guard counters to preserve the two-level tree, product-leaf, no-parent-with-products and concurrent reparent/move invariants. Public visibility is derived from the category ancestor path and each document's own status; disabling a parent never rewrites child/product status. Store prices as int64 VND and serialize money as decimal strings. Do not implement cart, checkout, payment or inventory workflows.

The current local MongoDB is a standalone deployment, which cannot run the required multi-document transaction tests. A local single-node replica set or another replica-set/sharded test deployment is a prerequisite; this plan does not modify MongoDB or project environment settings.

## Technical Context

**Language/Version**: TypeScript 6.0.x, Node.js 24.14.1 (`>=24 <25` in the root package engines).

**Primary Dependencies**: Existing React 19.3.0, Vite 8.3.4, Express 5.3.0, Mongoose 9.11.2 and npm workspaces. Reuse Tailwind CSS 4.3.3, shadcn/ui primitives, Radix UI 1.8.1, Lucide React 1.57.0 and Be Vietnam Pro 5.3.0. Add `react-router` 8.4.0 for deep links/history navigation; npm registry metadata reports Node `>=22.22.0` and React `>=19.2.7`, compatible with current runtime/dependency. It is not installed in this planning phase.

**Storage**: Existing local MongoDB 8.3.11 through Mongoose 9.11.2 at `127.0.0.1:27017`; read-only `hello` reports `standalone`, `replicaSet=false`. Windows service `MongoDB` uses `D:\MongoDB\bin\mongod.cfg` and `D:\MongoDB\data`; `mongosh` is not currently in PATH. Catalog CRUD involving category/product documents requires a multi-document transaction; development/integration needs a replica set. Preserve the existing data path and back up before an operator enables replica-set configuration.

**Testing**: Existing Node `node:test` unit/integration scripts and isolated `webselling_auth_*_test` database helper. Add model/index/contract tests, real MongoDB replica-set transaction and concurrency tests, plus Chrome CDP catalog/admin UI smoke at 1280×800 and 360×800. Typecheck/build/audit remain root checks. Transactions use one session and sequential operations; no `Promise.all` inside a transaction.

**Target Platform**: Windows local development, PowerShell and modern browser. Existing user services already listen on API 3000 and Vite 5173; do not stop them to prepare MongoDB. MongoDB is bound to localhost. Transaction setup is an operator prerequisite, not an action performed by this plan.

**Project Type**: Existing React/Vite client and Express/Mongoose server in npm workspaces; no new workspace or separate service.

**Performance Goals**: No owner-set latency SLO. Customer page size is 12; query/index design supports confirmed search/filter/sort behavior without inventing a production-scale target.

**Constraints**: Admin-only catalog writes, backend authorization, 2-level category maximum, products assigned to leaf categories, no cycles/self-parent, no child under a category with direct products, no hard-delete categories, category-path visibility without status propagation, unique productCode/product slug/SKU, nonnegative int64 VND (zero valid), validated local product-image uploads outside Git with public read and legacy HTTP(S) reference compatibility. No stock fields/values in catalog DTOs. Preserve D-01–D-04.

**Scale/Scope**: Single-store catalog. Categories, products, variants, Admin management, public browse/detail, search/filter/sort/pagination, image references and local product image assets. No cart, checkout, payment, stock, reservations, receipts or issues.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

### Before Phase 0

- **I. Source/decision transparency — PASS**: R-02 is direct scope; catalog writes are Admin-only per owner clarification. `docs/DATABASE.md` schema/index mechanics remain proposals unless explicitly owner-confirmed. No D-01–D-04 changes.
- **II. Backend authority — PASS**: Every catalog mutation is Admin-authorized on the server. Public APIs apply effective category/product/variant display status and expose no stock claims.
- **III. Inventory/payment consistency — PASS**: Catalog never reads or mutates balances, reservations, receipts, issues, orders or payments; no stock UI or purchase operation is added.
- **IV. Feature traceability — PASS**: Direct work maps to R-01/R-02; R-03–R-07 workflows remain explicitly out of scope.
- **V. Verification/reporting — PASS WITH REPLICA-SET PREREQUISITE**: Concurrency and transaction tests require a replica set; the current standalone must not be treated as transaction-capable. The plan records setup and verification before those tests.
- **Secrets/data protection — PASS**: Existing auth secret handling remains unchanged; catalog DTOs exclude internal guard counters.

### After Phase 1 design

- **I. Scope/decisions — PASS**: Category inheritance, Admin-only changes, search/display rules, price-from and image behavior match the latest spec; unselected database proposals are not silently promoted.
- **II. Authorization — PASS**: Admin routes require backend `ADMIN`; public endpoints omit Admin-only status filters and filter by effective state.
- **III. Inventory/payment — PASS**: No catalog operation mutates or reports stock/payment/order information.
- **IV. Traceability — PASS**: Models, routes, UI and tests map to R-01/R-02; there are no unimplemented prerequisite workflows claimed as complete.
- **V. Verification — PASS WITH ENVIRONMENT GATE**: Transaction and race tests are specified but must wait until a replica-set test topology is configured and verified. Standalone smoke alone is not transaction evidence.
- **D-01–D-04 — PASS**: Preserved unchanged.

## Project Structure

### Documentation (this feature)

```text
specs/003-catalog-product-variants/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── catalog-api.md
│   └── catalog-ui.md
└── tasks.md                  # Generated by /speckit.tasks; implementation progress tracked here
```

### Source Code (repository root)

```text
client/src/
├── main.tsx                   # BrowserRouter boundary
├── App.tsx                    # Existing auth experience plus catalog routes
├── api.ts                     # Catalog DTOs/requests, CSRF and auth memory reuse
└── catalog/
    ├── CatalogLayout.tsx      # Shared storefront shell, reusing existing tokens/primitives
    ├── CustomerCatalogPage.tsx
    ├── ProductDetailPage.tsx
    └── admin/
        ├── CategoryManagementPage.tsx
        ├── ProductManagementPage.tsx
        ├── ProductEditorPage.tsx
        └── VariantEditor.tsx

server/src/
├── models/
│   ├── Category.ts
│   ├── Product.ts
│   └── Variant.ts
├── catalog/
│   ├── readiness.ts           # Index/topology write gate
│   ├── category-tree.ts       # Leaf/depth/path validation
│   └── catalog-service.ts     # Session-bound mutations and public visibility queries
└── routes/
    ├── catalog.ts             # Public status-filtered reads
    ├── admin-catalog.ts       # Admin-only tree/product/variant management
    └── index.ts                # Mount alongside existing auth/health routes

server/test/
├── unit/                       # validators, tree helpers, DTO/price derivation
├── integration/                # indexes, role matrix, transactions and concurrency
└── browser/catalog-flow-smoke.mjs
```

**Structure Decision**: Retain the two existing workspaces. Use `react-router` because category/detail/Admin URLs require deep links and history navigation. Keep current auth experience/AuthProvider and add public `/products`, `/products/:slug`, and Admin `/admin/catalog/...` routes. Reuse current AuthProvider, form/status components and shadcn primitives. AuthLayout is auth-specific; the planned `CatalogLayout` is shared by storefront and Admin rather than reusing the split auth shell.

## Implementation Phases

1. **Replica-set prerequisite and readiness**: an operator backs up the existing dev data, configures a single-node local replica set, verifies `hello.setName`, updates the local URI with the replica set option and confirms the isolated `_test` database works. Add catalog index/topology readiness; writes requiring transactions fail closed if topology is standalone.
2. **Models, indexes and validation**: add Category/Product/Variant; unique productCode/slug/SKU indexes; int64 VND; category counters for direct products/children as internal concurrency guards; leaf/status/image validation. Initialize indexes before enabling writes.
3. **Atomic services and API**: use Mongoose `Connection#transaction()` for category creation/reparent, product creation/category moves and counter updates. Lock invariants by conditional writes to the same category documents inside the transaction; retry transient write conflicts; abort the whole operation on any failed condition. Category status changes remain single-document writes; storefront computes effective ancestor status at read time and never propagates it into children/products.
4. **Client routing and UI**: add routes; Admin category tree/product/variant editors; customer listing/category selection/product detail/variant price UI. Public price-from and price sorting derive from the same display-eligible variant set. Reuse existing color/type/spacing tokens; no stock, cart, upload or payment UI.
5. **Verification**: unit/contract checks, MongoDB replica-set transaction/concurrency/API tests, Admin/customer browser flows, image fallback/alt, inherited visibility, hierarchy navigation, exact prices and 1280×800/360×800 responsive/accessibility checks. Record which checks used real local MongoDB versus simulation; do not claim transaction success on standalone.

## Complexity Tracking

No constitution exception is required. A replica set is required because the confirmed parent/product/leaf invariants span category and product documents and must survive concurrent requests. The current local MongoDB is a standalone; development setup will be explicitly changed and verified before transaction tests, not assumed capable.
