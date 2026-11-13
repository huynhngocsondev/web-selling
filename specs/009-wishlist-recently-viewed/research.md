# Research — Wishlist and Recently Viewed Products

## Owner decisions incorporated

- Recently Viewed retains up to **20 distinct products** per guest browser or CUSTOMER account.
- Each entry is retained through exactly 30 days from its latest view; it expires when `lastViewedAt < now - 30 days`. Reopening a product updates its time and moves it to the front.
- On CUSTOMER login, merge guest history into account history by product, retaining the later timestamp, then apply the 30-day window and 20-item cap. Clear guest storage only after the server confirms successful merge.
- On logout/account change, account history is not copied into or shown as guest history. Wishlist belongs to CUSTOMER account and has no 20-item/30-day expiry.

## Existing repository behavior reviewed

- `server/src/models/User.ts` stores role, account state and default address, but no Wishlist/recent history.
- `server/src/models/Product.ts` distinguishes `ACTIVE` and `DISCONTINUED`. `listPublicProducts` returns ACTIVE products in active category paths. `getPublicProduct` may return a discontinued product when its category remains public; `ProductDetailPage` already disables add-to-cart when it is discontinued.
- `ProductCard` is shared by `CustomerCatalogPage` and `StorefrontHomePage` and currently wraps its content in a product link. The future favorite control must remain a separate button, not nested inside that link.
- `App.tsx` routes live under `StorefrontLayout`/existing auth and role gates. The header currently provides product search, cart and account navigation; mobile menu separately renders navigation.
- `AuthProvider` owns session state, login/logout and cross-tab auth invalidation. Login currently merges only the guest cart; the Wishlist/history merge must be a distinct operation and must not alter cart behavior.
- `safeReturnTo.ts` has an explicit allow-list of safe routes. Wishlist/recently-viewed routes and guest login return must be integrated there when implemented.
- Existing product list/detail APIs provide current product information; the feature must not use stale stored price/status as authority for purchase actions.

## Design decisions for the plan

- Use separate account-owned Wishlist rows with a unique `(customerId, productId)` identity. Wishlist does not inherit the recent-history cap or expiry.
- Keep account recent history in a bounded per-CUSTOMER record (at most 20 embedded product/time entries) so update, merge, prune and cap can be committed as one conditional operation. A version/CAS or transaction protects concurrent views/merges.
- Guest history stores only product ID and last-view time in the browser. It is not sent on every page view; it is submitted to the account merge after CUSTOMER authentication.
- Guest timestamps are untrusted, non-financial ordering data. Merge validates shape/window, clamps future values to server time, and uses input order as a deterministic tie-breaker for equal timestamps. It never accepts a customer ID from the client.
- Before applying a merge, server persists a globally unique syncAttemptId→CUSTOMER binding and a server-computed snapshot fingerprint. The binding survives a subsequent merge error, preventing another account from claiming that pending snapshot.
- Merge must be idempotent. If the request times out after server commit, a retry of the same account-bound attempt and exact payload yields the same deduplicated account state; the client retains the pending snapshot until it receives success, then clears only that attempt's snapshot. New views remain in a separate active guest list.
- A failed merge does not block login. While signed in, display canonical account history and an accessible pending-sync message/retry; retain the target-bound snapshot across reload. A different CUSTOMER cannot view or submit it; when the target CUSTOMER returns, retry the same attempt. Logout clears account data from memory; it never copies it into the guest namespace.
- Hidden products follow the existing public catalog visibility policy. Discontinued products that remain public may be shown with an unavailable status and without a purchase action. Product data shown in cards is current catalog data, not a historical snapshot.

## Owner review boundary

The decisions requested in the first draft (20/30-day cap and guest-to-account merge) have been answered. This plan does not introduce a new retention rule for Wishlist, a recommendation feature, sharing, alerts, comparisons, or any checkout/inventory behavior.
