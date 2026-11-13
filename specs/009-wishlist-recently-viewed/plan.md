# Implementation Plan: Wishlist and Recently Viewed Products

**Branch**: `feat/009-wishlist-recently-viewed` | **Date**: 2026-11-13 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/009-wishlist-recently-viewed/spec.md`

## Summary

Add account-owned Wishlist and Recently Viewed experiences to the existing storefront. CUSTOMER can save/unsave products from shared cards and detail pages; guest favorites prompt login. On shared product cards the favorite control is a single heart icon over the image, with no text action row; Recently Viewed adds a matching X control at the opposite image corner. `/account` becomes the CUSTOMER collection hub: sidebar links to profile, orders, Recently Viewed and Wishlist, plus compact count/image previews for the two saved-product lists. Recently Viewed records detail-page opens for guests in browser storage and for CUSTOMER accounts on the server, orders distinct products newest-first, retains at most 20 within an inclusive 30-day window, and merges guest data on login. Each merge freezes a snapshot and binds it to the account active at sync start plus a stable syncAttemptId. Failed/pending snapshots are private to that account; another account cannot view or merge them. A successful response clears only that attempt snapshot, preserving guest views added while it was in flight. Product visibility/availability always comes from the current public catalog; saved lists do not reserve stock, create orders, or snapshot current prices.

## Technical Context

**Language/Version**: TypeScript 6, Node.js 24, React 19.

**Primary Dependencies**: Existing Express 5, Mongoose 9, React Router 8, Tailwind CSS 4, shared shadcn/Radix components and Lucide icons. No new runtime dependency is planned.

**Storage**: MongoDB for CUSTOMER Wishlist and account Recently Viewed; browser local storage for guest Recently Viewed only. No Web Storage for addresses, authentication/session credentials, or account history.

**Testing**: Existing Node built-in test runner; client Node tests; guarded MongoDB replica-set `_test` integration tests; isolated browser/API checks if available. Do not use `furniture_dev` as a test target.

**Target Platform**: Existing responsive Storefront web experience for guest and CUSTOMER; STAFF/ADMIN do not receive these personal customer features.

**Project Type**: Existing React + Express/Mongoose web application.

**Performance Goals**: Recent history is bounded to 20 distinct products. Wishlist has no owner-approved count limit and should use bounded pages. No additional latency SLO has been specified.

**Constraints**: Enforce CUSTOMER ownership at the backend; product details/status must follow current public catalog visibility; exact 30-day boundary is inclusive; merge is idempotent and scoped to authenticated customer + stable syncAttemptId + immutable payload; failed/ambiguous merge must not erase its guest snapshot; another account cannot access it; only a confirmed successful attempt clears its own snapshot; account history must never be copied into guest storage on logout.

**Scale/Scope**: One storefront and three existing roles. No social sharing, public profiles, recommendation/ranking engine, product comparison, price alerts, order/cart changes, or inventory/payment side effects.

## Constitution Check

| Principle | Evaluation |
|---|---|
| I. Requirements and decisions | PASS: Implements the owner's 2026-11-13 scope; history retention, merge, attempt ownership and cleanup decisions are recorded. Trace to R-01/R-02. |
| II. Backend authority | PASS: Wishlist/account history are scoped to the signed-in CUSTOMER; merge identity is derived from session; browser-provided product IDs/times are validated. Public catalog remains the source for product display and availability. |
| III. Consistency | PASS: Unique customer/product Wishlist identity; deduplicated/reordered recent history; bounded merge; no changes to order, payment, reservation or stock ledgers. |
| IV. Traceability | PASS: Spec FR-001–FR-018 and SC-001–SC-010 link journeys to unit/integration/browser checks. |
| V. Evidence | PASS as a plan: test targets and TEST_ONLY boundaries are identified; no implementation or browser evidence is claimed yet. |

## Research Summary

- `User` has account identity/role but no Wishlist or browsing-history fields. Keep potentially unbounded Wishlist rows out of the User document.
- `Product` has `businessStatus`; public catalog listing filters to ACTIVE products and active category paths. Public detail resolves current catalog state and currently can render a public discontinued item with purchase actions disabled. Reuse these visibility rules; never present a hidden item as available.
- `ProductCard` is shared by the storefront home and catalog list. Its current card body is a single product link, so adding a heart action must keep the button as a sibling control rather than nesting a button inside a link.
- `ProductDetailPage` loads the current product before rendering and uses current business/variant status to gate cart actions. Record a view only after successful detail resolution.
- `AuthProvider` owns login/logout/session refresh and cross-tab auth invalidation. `safeReturnTo` validates known routes. Extend these existing boundaries for safe return and to clear account-only history from client memory on logout/account switch.
- Existing guest cart uses a separate server cookie and login-merge operation. Do not reuse its data, merge endpoint or clearing behavior for Recently Viewed.
- Guest timestamps are browser-provided, non-financial ordering metadata. On merge, validate finite timestamps, discard entries outside the 30-day window, clamp future timestamps to server time, and use the submitted order as a stable tie-breaker when timestamps are equal. The server never accepts owner IDs from the merge payload.
- Guest browser state separates active guest entries from immutable pending sync snapshots. A snapshot is bound at creation to the authenticated customer and has a stable attempt ID; pending snapshots are not shown to guests or other accounts. New guest views during a sync go to the active guest list, outside the snapshot.
- Before merge, persist a globally unique syncAttemptId→CUSTOMER owner binding and server-computed payload fingerprint. The binding survives a merge error/timeout, so B cannot view/rebind/submit A's snapshot. The merge write and durable success receipt commit atomically. Replaying the same customer/attempt/payload after a lost response returns success without duplicating or reordering data; reusing an attempt ID with a different payload or another customer is rejected. The client removes only the acknowledged snapshot ID, never the entire current local history.

## Phases and Dependencies

1. **Contracts and models**: define Wishlist item and account recent-list schemas/indexes; add idempotent owner-scoped services and current-catalog projection. Preserve separate guest local history.
2. **Wishlist flow**: add/unsave via an icon-only heart overlay on shared ProductCard and a labeled ProductDetail action; add CUSTOMER page, loading/empty/error states, route guard, login guidance, batch membership checks and Storefront navigation. Backend remains authority for the owner and product eligibility.
3. **Recently Viewed flow**: record successful detail opens; guest local list and CUSTOMER account list both deduplicate, sort newest-first, prune older-than-30-day entries and cap at 20.
4. **Login merge and account boundaries**: when CUSTOMER A starts a merge, create a durable browser snapshot bound to A and a stable syncAttemptId; the server first persists the globally unique attempt owner binding and payload fingerprint, then applies the merge. Keep new guest views in a separate active list. Server merges by product using newer timestamps, prunes/caps, and atomically records the success receipt with account history. The client clears only that snapshot after a success response matches its syncAttemptId, target CUSTOMER and the still-current in-memory login generation that started processing it. Logout, account change or session invalidation advances/invalidate that generation; a late response cannot clean up data even if the same CUSTOMER later signs in again. On failure/timeout, retain the A-bound snapshot across reload/logout; it is hidden and never submitted/displayed for B, and server rejects B attempts to reuse its ID. B can merge only currently unassigned guest entries. When A returns, retry the old attempt ID and exact snapshot payload first. After its matching success acknowledgement, if the same A login generation is still active, freeze any remaining eligible active guest entries as a new snapshot with a new syncAttemptId and process that separately. Never append these entries to, mutate or clear the old attempt. If server committed but response was lost, replay returns prior success; clear the snapshot only if attempt, target and login generation all match, while keeping newer guest views. Logout clears account view state from memory and shows only active guest history.
5. **Account and verification**: `/account` presents CUSTOMER sidebar navigation and Wishlist/Recently Viewed preview panels; STAFF sees no customer history entry. Test duplicate add/remove, owner isolation, direct/reload routes, guest prompt, heart-only card action and horizontally aligned X removal for Recently Viewed, order-page-style return-to-account navigation, view order/revisit, exact expiry boundary, cap eviction, merge collision, merge-attempt target binding, A-failure→B-login→A-retry, server-commit/response-lost reload recovery, snapshot-specific clear with post-snapshot views, logout/account switch and unavailable catalog states. Add responsive/keyboard checks for the new routes and account hub.

Tasks were generated at the owner's request and are included for review. Do not implement until the owner approves the plan/tasks.

## Project Structure

```text
client/src/
├── App.tsx                         # wishlist/recently-viewed routes and role gates
├── api.ts                          # validated client contracts
├── catalog/ProductCard.tsx         # shared favorite action for cards
├── catalog/ProductDetailPage.tsx   # favorite and successful-view triggers
├── layouts/StorefrontLayout.tsx    # customer/guest navigation entries
├── pages/                          # WishlistPage, RecentlyViewedPage and AccountSavedProductsPanel
├── recently-viewed/                # guest storage and account-sync state
└── ...                             # focused hooks/helpers as needed

server/src/
├── models/                         # WishlistItem and account recent-history model
├── catalog/catalog-service.ts      # current public visibility projection
├── customer-products/              # wishlist, recent-history and merge services/readiness
├── routes/                         # CUSTOMER-owned wishlist/history contracts
└── ...                             # existing auth/catalog services

server/test/{unit,integration,browser}/
specs/009-wishlist-recently-viewed/  # spec, plan and design artifacts only
```

**Structure Decision**: Extend the existing Storefront/Auth routes and catalog card source; keep CUSTOMER persistence and authorization in focused backend models/services, while anonymous browsing history remains isolated to browser storage.

## Complexity Tracking

No constitution violations or new platform dependencies are proposed.
