# Quickstart: Catalog Archive/Restore validation

This guide contains the guarded validation commands for the implemented lifecycle feature. The lifecycle unit/integration tests and browser smoke are present; integration tests use only disposable loopback `rs0` `_test` databases and fixture-owned records.

## Prerequisites

- Node.js version in repo range (`>=24 <25`) and dependencies installed from the lockfile.
- MongoDB replica set `rs0` available on loopback for integration tests. Supply an explicit disposable `_test` URI; never target/reset `furniture_dev`.
- Start with a test ADMIN plus STAFF, CUSTOMER, guest cart, products with multiple variants, active/inactive categories and an old order snapshot. Fixtures create/clean only their IDs; the shared guarded harness drops only the dedicated per-suite `_test` database.

Set the same guarded test URI/database in the PowerShell session before focused commands:

```powershell
$env:MONGODB_TEST_URI = 'mongodb://127.0.0.1:27017/webselling_auth_checkout_spec011_test?replicaSet=rs0'
$env:AUTH_TEST_DATABASE = 'webselling_auth_checkout_spec011_test'
```

## Focused tests

```powershell
node --import tsx --import ./test/helpers/setup-env.ts --import ./test/helpers/setup-inventory-env.ts --test test/unit/catalog-lifecycle-policy.test.ts
node --import tsx --import ./test/helpers/setup-env.ts --test test/unit/product-identifiers.test.ts
node --import tsx --import ./test/helpers/setup-checkout-env.ts --test test/integration/checkout-catalog-lifecycle.test.ts
node --import tsx --import ./test/helpers/setup-checkout-env.ts --test test/integration/checkout-catalog-lifecycle-commerce.test.ts
node --import tsx --import ./test/helpers/setup-env.ts --import ./test/helpers/setup-inventory-env.ts --test test/integration/catalog-products.test.ts
```

Use existing integration groups for regression:

```powershell
npm run test:integration:catalog --workspace=server
npm run test:integration:cart --workspace=server
npm run test:integration:checkout --workspace=server
npm test --workspace=client
```

Then run:

```powershell
npm test
npm run typecheck
npm run build
```

For the complete repository suite, provide both required guard values using a loopback test-only database:

```powershell
$env:MONGODB_TEST_URI = 'mongodb://127.0.0.1:27017/webselling_auth_checkout_spec011_test?replicaSet=rs0'
$env:AUTH_TEST_DATABASE = 'webselling_auth_checkout_spec011_test'
npm test
```

The new tests must run against the test replica set only and fail closed when database guards/index readiness are wrong. Do not call provider APIs or write inventory/payment/order state in catalog lifecycle tests.

## Required scenarios

1. ADMIN archive product with mixed active/inactive children: all child SKUs become effectively unavailable, each SKU's own flags stay unchanged, archive event actor/time matches the ADMIN session.
2. Archive/restore one SKU independently: siblings unchanged; restore affects only that SKU and returns it inactive. Restore product sets it discontinued and does not restore separately archived SKU.
3. Preview a root with multiple levels; confirm once and verify every unarchived node is archived with one audit event per node. Put a selling product on a child: preview and POST both identify product name/code and assigned category, link to Admin product list, and leave every category/event unchanged. Inject failure after an earlier branch write/event and verify whole-transaction rollback. Restore parent alone (children remain archived); restore a child under invalid parent fails; valid target-parent move+restore is atomic.
4. Product/SKU identifier conflicts on restore return the specific conflicting field, keep the record archived and add no restore event. Unique identifier remains reserved throughout archive.
5. Guest/CUSTOMER cart created before archive keeps the unavailable line and allows remove. Create a quote/fingerprint before archive, archive the product/SKU, then try order placement with that old fingerprint: placement recomputes effective status inside its transaction and rejects it. Add/increase/new quote/checkout cannot buy it; no partial order/reservation is created.
6. Restore/re-enable a product after one child SKU was archived separately: the separately archived SKU stays omitted/unsellable until that SKU is explicitly restored.
7. Existing order fixture opened after product/SKU/category archive retains the original item, amount, status, payment and fulfillment values.
8. STAFF/CUSTOMER/guest requests fail at backend even if they call mutations directly; no audit event is emitted.
9. Archived search filters do not affect results until Tìm kiếm; paging uses applied URL state and is repeatable after reload/Back.
10. Seed legacy category `isActive=false`, both eligible and blocked by an ACTIVE product/variant in a child. Throughout preview, archive, and individual restore, verify hidden data never enters public categories/products. Eligible branch becomes archived; blocked branch remains unchanged and hidden, with exact product/category move instructions. PATCHing category `isActive` is rejected for ADMIN too.
11. On `/admin/catalog/categories`, verify only “Danh sách” and “Đã lưu trữ” tabs; no hide/enable action, “Đang ẩn” badge, or hidden-status filter. Search applies only on submit; branch preview shows descendants/blockers and working product-list links.
12. On archived product, SKU and category lists, click “Khôi phục” and verify the named confirmation appears before any restore request. Cancel/Escape leaves the record archived; confirm performs one restore, shows pending/error state and returns focus to the trigger or page heading.
13. Create simultaneous products with the same Vietnamese name/base slug and client-supplied productCodes; verify generated productCodes are unique, all creates succeed with unique slugs, archived productCode/slug values remain reserved, and updating a legacy product name preserves both identifiers.
14. Search category picker by parent path with multiple pages; verify Enter/Search applies once, paging retains the applied query, search can find rows from later pages, selecting stores the full path and Hủy/Escape preserves the old selection and returns focus.
15. After opening the product form, archive the selected category or make it non-leaf; submit create/update and verify the backend rejects the whole write with no Product/image/category-counter partial changes. The trigger text remains “Chọn danh mục” before and after a selection.

## Browser smoke (API TEST_ONLY stub)

With the client running at `http://localhost:5174` with `VITE_API_BASE_URL=http://localhost:3001`, and an isolated Chrome remote-debugging session at port 9222:

```powershell
$env:CHECKOUT_APP_URL = 'http://localhost:5174'
npm run test:browser:catalog-lifecycle --workspace=server
```

This smoke uses the script's API TEST_ONLY stub to check Admin category/product entry points, productCode placeholder, Vietnamese/manual slug behavior, category picker search/pagination/select/cancel/Escape/focus, archived product and global archived SKU views, whole-branch category preview/blocker/restore, history dialog, submit-only search, CUSTOMER old-cart rendering/removal, keyboard focus and viewport overflow at 1280/768/360. It is browser UI evidence only, not backend integration or an automated axe/screen-reader audit. The guarded integration suite is authoritative for sequence/slug races, category transaction/revalidation, ADMIN authorization and legacy hidden data.
