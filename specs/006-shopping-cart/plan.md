# Implementation Plan: Giỏ hàng

**Branch**: `006-shopping-cart` | **Date**: 2026-10-22 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/006-shopping-cart/spec.md` and owner follow-up for feature 006.

## Summary

Implement guest and CUSTOMER cart operations at `/cart`, with a persistent CUSTOMER cart scoped to the authenticated account and a server-held guest cart identified by a high-entropy opaque cookie. A successful transition from guest to CUSTOMER atomically merges item quantities and consumes the guest cart exactly once. Preserve full selected quantities and lines on merge when stock/catalog makes them unavailable. Under the additional owner decision dated 2026-10-23, reject new/increased quantities that exceed current recorded sellable availability; allow reductions/removal on pre-existing over-stock rows. This read-only check does not hold/decrement stock. Compute current prices/totals on the backend. Integrate a shared right-side cart drawer, two-column `/cart` summary and product-detail add flow into StorefrontLayout. STAFF/ADMIN remain denied. No checkout, order, payment, shipping, or D-01–D-04 behavior is included.

## Technical Context

**Language/Version**: TypeScript 6.0.2; React 19.3; Node.js 24.x (runtime recorded as 24.14.1).

**Primary Dependencies**: Express 5.3; Mongoose 9.11.2; MongoDB Node.js driver 7.7.0; React Router 8.4.0; Tailwind CSS 4.3.3; `radix-ui` 1.8.1; Lucide React 1.57.0. Versions are resolved in the existing lockfile; no new package is planned.

**Storage**: MongoDB 8.3.11, local `rs0` replica set observed PRIMARY in `docs/STATUS.md`. Proposed `carts` collection stores account/guest owner, state, item variant IDs and server-captured display snapshots; CUSTOMER and guest carts have separate ownership indexes. Quantity and VND values use BSON int64/Mongoose BigInt and decimal-string DTOs. Guest cart expiry uses a guest-only `expiresAt` date; CUSTOMER carts do not expire automatically.

**Testing**: Existing Node built-in test runner, Mongoose integration patterns and Chrome CDP smoke style. Add a cart-specific Mongo guard for exact `webselling_auth_cart_*_test` database matching, validate connected DB name and live `hello.setName=rs0` plus writable primary before seed/write/drop, and refuse non-empty databases. Test login/role ownership, stock/catalog state, concurrent/idempotent merge, rollback and browser journeys against the real API and guarded `_test` database.

**Target Platform**: Existing React/Vite SPA and Express API; direct `/cart` URL/reload, browser session lifecycle, desktop 1280×800 and mobile 360×800 with existing intermediate breakpoints.

**Project Type**: npm workspaces web application — `client/` React/Vite and `server/` Express/Mongoose.

**Performance Goals**: No numeric SLA is approved. Cart reads are bounded to at most 100 distinct variant lines; price/catalog/inventory lookups are restricted to variant IDs in the current cart. The 100-line bound is an implementation/resource guard, not a catalog or sales limit.

**Constraints**: Guest cart inactivity duration is owner-confirmed at 30 days: `GUEST_CART_INACTIVITY_DAYS` default MUST remain 30. Inactivity is measured since cart creation or the most recent state-changing successful mutation; GET, failed mutation and no-op retry do not renew it. A deployment override is not a policy change authorized by this task and requires a new owner decision. Enforce expiry in application logic; MongoDB TTL is eventual cleanup only. CUSTOMER cart is retained until its owner changes/removes items or account retention policy is addressed elsewhere. Merge and item writes must be serializable/idempotent under concurrent requests, preserving whichever mutation commits before the merge and rejecting stale operations after it. Displayed price/total are derived from current server data; client-supplied price/total are ignored. Owner decision dated 2026-10-23 requires backend to check requested final line quantity on add/increase against current recorded `onHand - reserved`; unknown inventory rejects new/increased quantity with unknown (`null`) values. Decrease/remove remains available for existing over-stock rows; merge still preserves full quantities and unavailable rows. This is a read-only availability check, not a reservation; inventory may change after validation and mutations do not write InventoryBalance. Guest login merges only when transitioning from unauthenticated guest context to CUSTOMER. ADMIN is routed away from Storefront; STAFF receives forbidden cart access. Owner decision 2026-10-27: checkout is CUSTOMER-only and uses the full cart; guest/partial-cart checkout remains outside feature 006. Preserve existing auth absolute 8-hour session and role landing policy. Do not alter D-01–D-04.

**Scale/Scope**: One cart per CUSTOMER and one active cart per guest token. Product detail add-to-cart, `/cart`, shared storefront header badge/link, cart API/service/model, login/logout/auth-state integration, guarded unit/integration/browser test paths. No checkout or sales documents.

## Constitution Check

*GATE before Phase 0: PASS. Re-checked after Phase 1 design: PASS.*

| Principle | Application in feature 006 | Result |
|---|---|---|
| I. Nguồn yêu cầu và minh bạch quyết định | Trace customer/guest and cart behavior to R-01/R-04 and recorded owner decisions. Mark server cookie, TTL duration, indexes, transaction and status representation as technical design. Keep Q-05 guest checkout separate. | PASS |
| II. Backend là nguồn thẩm quyền | Authenticate cart ownership/role on every endpoint; derive current price, total, product/variant/category state and availability from server data. Client never submits authoritative account ID, price, total or availability. | PASS |
| III. Nhất quán kho và thanh toán | No cart path changes stock/reservation. Merge uses one atomic guarded state transition and transaction; future checkout owns stock revalidation/reservation. D-01–D-04 remain unchanged. | PASS |
| IV. Triển khai theo tính năng có truy vết | Feature maps to R-01/R-02/R-03/R-04 and acceptance scenarios AC-36–AC-40; scope excludes checkout/orders/payments. | PASS |
| V. Kiểm chứng và báo cáo trung thực | Plan includes owner isolation, race/retry, catalog changes, stock status, login/logout/expiry/account-switch and real-browser tests on guarded `_test`; no application tests were run during planning. | PASS |

No constitution violation, new dependency, service or extra project layer requires Complexity Tracking.

## Design Decisions and Implementation Approach

### Cart ownership, guest token, and expiry

- Store cart contents only on the server. For guest access, issue an independent 256-bit CSPRNG opaque token in a host-only, `HttpOnly`, `SameSite=Strict`, `Path=/` cookie; set `Secure` when running HTTPS. Do not put cart contents or customer cart identifiers in browser storage. Store only a SHA-256 digest of the guest token in the cart document; compare token digests server-side. The guest cookie is not an authentication credential and cannot identify a CUSTOMER.
- Guest cart state is `ACTIVE`, `MERGED`, or `EXPIRED`. Active guest carts use owner-confirmed `GUEST_CART_INACTIVITY_DAYS=30` by default. Inactivity begins when the empty guest cart is created and is reset only by a successfully committed state-changing add/update/remove. GET, failed writes, version conflicts, idempotent no-op retries and replayed merge do not renew it. On each successful state change, set the cookie `Expires`/`Max-Age` and Cart `expiresAt` to the same server-derived absolute instant in the same logical operation. Enforce `now >= expiresAt` as expired before all reads/mutations/merges; atomically mark ACTIVE as EXPIRED at most once and increment version once, without changing items or deadline. TTL only performs eventual cleanup. A single-field TTL index on `expiresAt` cleans expired guest documents and merged tombstones after a proposed 24-hour cleanup window. CUSTOMER documents omit `expiresAt`, so the TTL index does not delete them.
- A guest cart has one partial unique guest digest; an active CUSTOMER cart has one partial unique `userId`. CUSTOMER API queries use only the ID from the freshly authenticated backend principal. Never accept `userId`/role in request bodies or query parameters.
- Guest cart item snapshots (display-safe product name, SKU, variant attributes, product slug, and price observed at add) are server-captured. They preserve a readable line if catalog visibility later changes; they do not override current catalog data or current price. Responses are `Cache-Control: no-store`.
- The 30-day inactivity duration is owner-confirmed for feature 006. `server/.env.example` keeps the configured default at 30. Any deployment override would differ from the confirmed project policy and requires an explicit new owner decision.

### Login, logout, expiry, and account transitions

- Merge is invoked only after authentication has resolved a user with role CUSTOMER and only when the incoming request represents an unauthenticated guest-to-CUSTOMER transition. Capture whether the login request began with an authenticated session before session regeneration; if it did, do not merge any guest token in that request. A direct account switch may complete through the existing credential flow, but the newly resolved account always resets client cart state and loads only its own cart. The target account ID comes from the verified user, never from client input.
- Successful unauthenticated guest→CUSTOMER login performs merge; the guest token cookie is cleared/rotated after the merge outcome is committed. A no-item/missing/expired guest token is a no-op. Failed login leaves guest cart context unchanged.
- Successful STAFF/ADMIN login never merges guest cart. Clear/rotate the guest cookie and client cart state; do not turn guest data into an account cart. Their direct cart requests get 403. ADMIN is redirected to `/admin` by existing storefront policy; STAFF may use storefront pages but receives no cart link/action and `/cart` shows the existing forbidden treatment.
- Logout clears authenticated cart state in memory and expires the guest token cookie rather than copying the last CUSTOMER cart into guest state. The next guest cart access receives a new empty guest cart. On auth 401/session expiry/account invalidation, clear customer cart memory before returning to a guest state; reload cart only after role/session resolution. Use a small non-sensitive `BroadcastChannel` auth-change signal (no user/cart payload) so other open tabs clear cart memory and revalidate `/api/auth/me` on account/login/logout changes. Never cache CUSTOMER cart state in localStorage/sessionStorage or service-worker/shared HTTP caches.
- Guest cookie resolution is explicit: absent cookie creates a new random token/cart; an ACTIVE unexpired digest loads its cart; an EXPIRED/MERGED digest or unknown digest (including after TTL deletes a tombstone) is never reused. Guest GET clears the old cookie, issues a cryptographically independent new token, creates an empty cart, and returns a generic reset reason. A mutation whose resolved owner remains guest but token is stale returns `410 GUEST_CART_CONTEXT_STALE`, expires the old cookie and does not auto-retry against a new cart; if auth changed so `expectedOwner`/`expectedCartId` mismatch, return `409 CART_CONTEXT_CHANGED` instead. The client GETs a new context and explains that the previous guest cart is unavailable without revealing a merge target.
- Configure `GUEST_CART_INACTIVITY_DAYS` as a validated positive integer in `server/src/config.ts`; keep default `30` in `server/.env.example` per owner confirmation. Inactivity starts at guest-cart creation and is renewed only by an actual committed add/change/remove; reads, failed writes and no-op retries do not renew. Expiration is enforced at `now >= expiresAt` and by a controllable clock in tests.
- Login route currently regenerates sessions in `establishAuthenticatedSession()` and storefront route policy already prevents signed-in users from rendering guest login forms. Add/adjust backend auth integration to distinguish guest transition from direct account switch despite API calls; retain the existing absolute 8-hour auth session and CSRF/origin behavior.

### Merge protocol, idempotency, and concurrency

- Run merge in a short MongoDB transaction because the operation updates the CUSTOMER cart and guest cart state together. The transaction rechecks the active/unexpired guest token digest and CUSTOMER principal, reads both carts and current product/variant/category/inventory state, consolidates by `variantId`, preserves all requested quantities, writes the new CUSTOMER cart version and marks the guest cart `MERGED` with `mergedToUserId` and timestamp. Invalid/unavailable lines are not dropped or decremented; they receive a reason/status in the merged cart. Only one transaction may transition `ACTIVE → MERGED`; the CUSTOMER cart version and guest state/version each advance once for this transition.
- A retry or second concurrent login using the same guest token sees `MERGED` and performs a no-op without adding quantities or incrementing versions again. If the guest cart is already consumed for a different CUSTOMER, authentication may complete, but merge is skipped, the old guest cookie is cleared, and only the requested CUSTOMER's own cart is loaded; do not reveal the previous merge target or data. A guest tombstone's 24-hour TTL cleanup interval is also a technical proposal; after its document is deleted, an unknown digest is still a no-op and never creates a cart using that digest. A duplicate-key race creating a CUSTOMER cart resolves by reading the unique-index winner and applying a guarded retry; transaction callback side effects are DB-only and repeatable.
- Item edits use desired-state `PUT`/`DELETE` semantics with `expectedOwner`, opaque `expectedCartId`, and `version` as context/CAS preconditions. The server resolves actual cart only by current principal/token, then compares the IDs/state/version; it never uses client cart ID to select or authorize data. This rejects an in-flight CUSTOMER A request if session changes to CUSTOMER B even when both cart versions happen to match. A version mismatch on any still-active owner cart returns `409 CART_CHANGED`, even if requested quantity matches current state; a context/ID mismatch returns `409 CART_CONTEXT_CHANGED`; a guest context that is missing, expired or MERGED returns `410 GUEST_CART_CONTEXT_STALE`. No conflict writes or renews expiry. After a lost response, the client GETs current state and resolves whether the requested result is already present before offering another action. Product-detail “Thêm vào giỏ” calculates a desired line quantity from the latest cart ID/version.
- Merge and mutations against the same cart document have a serial commit order enforced with conditional version/state updates and MongoDB write-conflict retry. If CUSTOMER or guest item mutation commits first, merge retries/re-reads and includes its updated cart state. If merge commits first, an old CUSTOMER version receives `409 CART_CHANGED`; a guest mutation with the consumed token receives `410 GUEST_CART_CONTEXT_STALE`. Neither operation may overwrite a newer version or reactivate a `MERGED` guest cart. For the same variant deleted from CUSTOMER before merge but retained in guest, merge adds the guest quantity to the resulting CUSTOMER cart; a guest delete committed before merge removes that guest line from the merge input (but does not delete an independent CUSTOMER line). If merge commits first, either DELETE with the old version/token is rejected and requires reload before explicit retry against CUSTOMER context.
- If a stale guest digest is `MERGED` for the same authenticated CUSTOMER, merge is a no-op; if it belongs to a different CUSTOMER, or is `EXPIRED`/unknown (including after tombstone TTL cleanup), login succeeds without merging it into this account. The guest cookie is cleared and only the authenticated user's own cart is loaded. Guest GET with an expired/merged/unknown cookie resets to empty using a new independent token and generic status; stale mutation returns `410` and must not be silently applied to the new context.
- Add/remove/update and merge validate the whole request before writes. Positive quantity is an integer encoded as a decimal string, bounded to signed BSON int64; all totals use BigInt on the server. For add/increase only, reject if final requested line quantity exceeds recorded sellable quantity; error details are computed from current inventory plus existing cart line. Missing/pending inventory rejects add/increase without coercing unknown to zero. A decrease or remove of an existing line is allowed even if it remains over available. Merge is separate and continues to preserve quantities, not run the add/increase gate. Inventory can change immediately after validation; no guarantee extends to checkout. A technical limit of 100 distinct variant lines per cart bounds document/payload size; this is a resource guard, not a per-customer or sales quota.
- No `Promise.all` inside a Mongoose transaction. Pass the same session to every read/write. Pre-create indexes/readiness before cart routes accept writes. Do not call mail, mutate client state, or perform other non-DB side effects inside retryable transaction callbacks.

### Current catalog, stock and price state

- Resolve variant IDs directly from current `Variant`/`Product`/`Category`/`InventoryBalance`; do not use client-supplied snapshots to authorize or price a line. Match catalog policy: variant `isActive`, product `businessStatus`, and `isCategoryPathActive()` across category ancestors determine public purchasability/visibility.
- Preserve and annotate lines using statuses: `AVAILABLE`, `INSUFFICIENT_STOCK`, `STOCK_NOT_INITIALIZED`, `VARIANT_INACTIVE`, `PRODUCT_DISCONTINUED`, `CATEGORY_UNAVAILABLE`, or `VARIANT_MISSING`. Do not mark `OPENING_PENDING` inventory as zero; show stock unknown/not initialized. For hidden/unavailable entities, use the server-held display snapshot and a generic unavailable label without returning hidden current catalog details.
- For active/public product lines, calculate current unit price and line total from current `Variant.priceVnd`. Return current availability where inventory opening status is recorded; no availability value means unknown, not zero. A stock shortfall leaves the selected quantity unchanged and shows selected vs available. A missing/inactive/discontinued/hidden line has no current payable price; exclude it from the displayed eligible subtotal and explicitly label that subtotal excludes unavailable lines. When a current price differs from server-captured `priceAtAddVnd`, show “Giá đã thay đổi” with current price prominent; the old price is comparison-only. The cart total is an estimate for currently eligible lines, not a checkout quote.
- A product/variant status or stock update after cart read is inherently a race; checkout is out of scope and must re-read all values later. Cart reads/writes must not update InventoryBalance, `reserved`, movements or any order state.

### Routes, API and UI integration

#### Manual atomic batch save — owner decision 2026-10-23

- `/cart` quantity controls only edit local drafts; +/-/input/Enter/blur send no mutation. One “Cập nhật giỏ hàng” sends only changed existing lines with a single owner/cart/version precondition.
- Backend resolves the owner cart, validates the entire batch (shape, duplicate/missing IDs, positive int64 quantities, current catalog and add/increase stock rules), then performs one compare-and-set update of the single Cart document. Single-document MongoDB atomicity provides all-or-nothing behavior; no per-line update loop or multi-document transaction is used.
- A changed batch increments version once and guest expiry/cookie once; no-op batch leaves both unchanged. Any row error/conflict writes none and returns a safe row identifier/detail; stale version/context does not retry or overwrite. This is separate from immediate one-line DELETE and ProductDetail add; remove-success drops only that row's draft while retaining other drafts against the returned cart version.
- Cart summary/header/drawer remain on the last saved DTO until the server returns successful batch DTO. Pending save disables edits and submit; invalid/clean drafts disable submit. Failed batch retains all drafts and shows row-specific errors.
- Draft dirty state connects to shared `useUnsavedNavigationGuard` and `UnsavedNavigationDialog`; internal link and POP navigation preserve the actual destination, while reload/close uses existing beforeunload warning.

- Add guest/CUSTOMER-aware `GET /api/cart`, `PUT /api/cart/items/:variantId`, and `DELETE /api/cart/items/:variantId`; mutations use existing CSRF and exact Origin checks, and CORS preflight must allow PUT/DELETE for the configured client origin. The cart router resolves either an unauthenticated guest context or a valid CUSTOMER session, rejects STAFF/ADMIN, and returns `no-store`. Login success initiates merge within the auth transition; contracts define outcomes and error codes.
- Cart DTOs return the opaque `cartId` solely for optimistic context comparison. Mutation payloads include `expectedOwner`, `expectedCartId`, and `expectedVersion` as stale-context/CAS preconditions; backend still derives the actual principal/cart from session/guest cookie and compares the supplied values. If the authenticated account changes before request dispatch, `expectedCartId` mismatch returns `409 CART_CONTEXT_CHANGED` before any cart write or cart DTO return. Never use client-supplied owner/cart ID to authorize or select a cart.
- Add `CartPage` at `/cart` as a child of existing `RequireStorefront` + `StorefrontLayout`, with a cart-access gate allowing guests and CUSTOMER only. ADMIN remains redirected by `RequireStorefront`; STAFF sees forbidden. Link/badge component in shared `StorefrontLayout` is visible only to guests and CUSTOMER. Add a variant quantity control and “Thêm vào giỏ” action to `ProductDetailPage` only for active variants/products/category path; no inventory reservation or checkout CTA.
- Keep page and header state in a shared cart context keyed by principal state and cart version. Clear it on login role/account change, logout, session invalidation, forbidden response and tab broadcast. On visibility/focus or back/forward restoration, revalidate auth and reload current cart before showing account-bound data.
- Use existing design tokens and shared components (`Button`, `FormMessage`, `LoadingStatus`) and add the shared Radix Sheet primitive for the cart drawer; use Lucide icons and StorefrontLayout. `/cart` must handle loading, empty, retryable API error, current-price change, stock shortfall/unknown, unavailable catalog rows, update conflict, and success feedback with associated live status. Keep row labels, keyboard/focus, target sizing, responsive desktop/mobile and reduced motion per `docs/UI_GUIDELINES.md`.
- Header cart trigger is a button opening a right-side modal without URL navigation; it refreshes the server cart. The drawer has distinct loading/empty/error/content, scrollable lines, fixed footer summary and “Xem giỏ hàng” navigation. Successful product add opens it only after the API response updates shared provider state. `/cart` keeps direct/reload behavior and becomes a list + summary two-column layout on desktop, stacked on mobile.
- Update `docs/UI_GUIDELINES.md` during implementation only if a reusable cart/header interaction rule is added to the shared system; this plan reuses rather than changes its primitives.

### Real database test guard and verification

- Add `server/test/helpers/cart-mongo.ts`, patterned after `server/test/helpers/inventory-mongo.ts`, for exact `webselling_auth_cart_*_test` URI/name pairing and live `hello.setName === 'rs0'` / `isWritablePrimary === true` checks. Verify database is empty before fixtures; reject before seed/write/drop/cleanup if config, DB name, topology or primary is wrong. All cleanup verifies the exact cart `_test` database after the API listener is closed. Never touch `furniture_dev`.
- Add API fixtures for CUSTOMER A/B, STAFF, ADMIN, guest cookie/CSRF, active/inactive variants, discontinued products, hidden category paths and inventory states. Integration tests call Express routes on the real API and local writable rs0 test database; browser tests use real Vite/API/Chrome with only guarded test data, not DevTools response mocks for cart behavior.
- Inject a controllable clock into guest-cart service tests. Test `now < expiresAt`, `now === expiresAt`, and `now > expiresAt`; prove GET/failure/conflict/no-op/retry do not extend `expiresAt`, state-changing mutation updates server expiry and cookie absolute expiry identically, and TTL cleanup delay never permits access.
- Race tests coordinate CUSTOMER PUT/DELETE and guest PUT/DELETE against merge in both commit orders. If mutation commits first, merge re-reads and preserves the mutation; if merge commits first, stale CUSTOMER version conflicts and consumed guest token returns stale-context without changing either cart. Assert exact final line quantities, each version, one merge state transition/effect, and unchanged inventory documents. Also retry same merge, target a different CUSTOMER, and replay a token after simulating tombstone removal; check transaction rollback leaves both carts unchanged on injected failure.
- Browser paths cover guest add → drawer → `/cart`/reload → CUSTOMER login/merge → account cart; STAFF/ADMIN login denial; logout/session expiry/account switch/tab change; stock rejection and quantities in error; last-line removal; direct `/cart`; drawer header opens without URL change; loading/empty/error/retry; Escape/overlay/focus-return/scroll lock; page summary; price change, shortage/unknown stock and unavailable catalog line at 1280×800/360×800; keyboard and reduced motion, no horizontal overflow.

### Implementation sequence

1. Add cart model, validators, index readiness, validated configurable guest inactivity setting and guarded test DB helper; verify guest and CUSTOMER owner indexes plus TTL semantics before exposing writes.
2. Implement current catalog/inventory line resolution, read DTO, validation, desired-state mutation/version behavior and role-aware cart router; test no inventory writes.
3. Implement one-time transactional guest→CUSTOMER merge and auth transition integration; add retry, tombstone-after-TTL, both edit/delete-vs-merge commit-order, stale-context, rollback and idempotency tests before UI.
4. Add client cart API/runtime validation, cart context lifecycle, `/cart` route/page, product-detail add action and shared Storefront header cart drawer with all status/error states.
5. Apply the 2026-10-23 stock gate only to add/increase: create failing guarded API baseline first; then implement server-derived stock details while preserving reduce/remove and merge behavior.
6. For the 2026-10-23 manual-save change, write and run guarded API and browser failing baselines before batch-save implementation. Prove no write on +/-/Enter/blur and current endpoint’s missing batch capability; record actual failures.
7. Implement one batch API CAS write, then controlled UI drafts/save control and existing shared navigation guard. Verify atomic rollback, version conflicts, mixed valid/invalid batch, delete-preserves-other-drafts, summary remains saved, and exact one-request behavior.
8. Run real API/browser flows, regressions, typecheck/build, capture/review screenshots, and record actual evidence/limitations in `docs/STATUS.md`. Do not implement checkout or payment.

## Project Structure

### Documentation (this feature)

```text
specs/006-shopping-cart/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── contracts/
    ├── cart-api.md
    └── cart-ui.md
```

### Source Code (repository root)

```text
client/src/
├── App.tsx
├── api.ts                         # cart DTO validation and API functions
├── auth/AuthProvider.tsx          # cart invalidation on identity/session change
├── layouts/StorefrontLayout.tsx   # shared guest/CUSTOMER cart link/count
├── catalog/ProductDetailPage.tsx  # add active variant to cart
└── cart/
    ├── CartProvider.tsx           # identity-keyed state, reload and cross-tab invalidation
    ├── CartPage.tsx
    ├── CartLine.tsx
    └── cart-state.ts              # client DTO/state helpers

server/src/
├── config.ts                       # validated guest cart inactivity setting
├── auth/session.ts                # existing session policy, no lifetime change
├── routes/auth.ts                 # customer login merge transition, role-safe cleanup
├── routes/index.ts
├── routes/cart.ts
├── models/Cart.ts
├── cart/
│   ├── cart-service.ts            # owner reads, mutations, merge, current totals
│   ├── cart-validation.ts
│   ├── cart-dto.ts
│   ├── cart-errors.ts
│   └── readiness.ts               # cart indexes/transaction capability
└── index.ts                       # initialize cart indexes/readiness

server/.env.example                # GUEST_CART_INACTIVITY_DAYS=30 (owner-confirmed default)

server/test/
├── unit/cart-validation.test.ts
├── unit/cart-config.test.ts
├── unit/cart-mongo.test.ts
├── integration/cart-guest.test.ts
├── integration/cart-ownership.test.ts
├── integration/cart-merge.test.ts
├── integration/cart-pricing-status.test.ts
├── integration/cart-inventory-immutability.test.ts
├── helpers/cart-mongo.ts          # exact _test + rs0 writable-primary guard
├── helpers/cart-api.ts            # real API/session/catalog/inventory test fixtures
├── browser/cart-fixtures.mjs
└── browser/cart-smoke.mjs
```

**Structure Decision**: Keep the feature in existing `client/` and `server/` workspaces. Add a cart domain module and its route/model without introducing a new app layer or dependency. Reuse AuthProvider, StorefrontLayout, product detail, catalog and inventory read models; no cart behavior is implemented in Admin/Staff workspaces.

## Complexity Tracking

No constitution violations, new package dependency, external service or extra project layer is planned.

## Owner UI refinements — 2026-10-23

- `/cart` keeps only the product count above the list. Batch pending/success/error, unsaved notice and saved-total explanation sit below the final row in the list column; the unsaved notice and saved-total explanation sit directly above the Save action. Row-specific failures stay below their own row. Save is left-aligned on desktop and full-width on mobile.
- The existing shared `QuantityStepper` remains the single source for product detail and cart. Render the minus, text input and plus as three joined equal 44×44px cells, outer-only rounding, centered digits, no number-input spinner, and preserve input labels, focus/disabled states. Verify a multi-digit value visually.
- This follow-up is presentation only: do not change draft-only editing, manual batch API, cart ownership, stock policy, prices, roles or inventory behavior. Browser checks must cover a multi-line dirty cart at desktop/mobile and measure the shared control geometry.
