# Quickstart — Wishlist and Recently Viewed (planned verification)

**State**: Planning-stage validation scenarios; implementation/tests have not run. Use only disposable MongoDB loopback replica-set databases ending in `_test`; never reset or seed `furniture_dev` for these tests.

## Acceptance runbook after implementation

1. CUSTOMER opens `/account`; confirm sidebar entries for profile/orders/Recently Viewed/Wishlist and count/image previews for both saved-product lists. STAFF must not see customer collection links.
2. CUSTOMER adds a product to Wishlist from `/products` and `/products/:slug`; confirm each shared card has only a heart icon over its image (no favorite text row), membership/pressed/loading/error states are accessible, and the item remains after reload; then remove it from card/detail/Wishlist page.
3. Repeat add requests and concurrent same-product adds; confirm one CUSTOMER/product entry. Use a second CUSTOMER and verify neither can read, remove or see the other's entries.
4. Guest opens product details in order A, B, A; confirm A is first, only once, and remains after reload. Confirm a separate browser has independent guest history.
5. For both guest and account histories, verify exact 30-day retention, one unit older expiration, 20-item cap and oldest-item eviction.
6. Sign in with overlapping guest/account product IDs; verify newer timestamp wins, unique newest-first output, expiry/cap reapplication and that only the acknowledged snapshot is cleared.
7. CUSTOMER A starts merge and sync fails after server owner-binding; reload, sign in as B, verify A's pending snapshot is hidden and never sent to B and direct reuse by B is rejected; sign back in as A and retry the same attempt/payload successfully. After acknowledgement, verify eligible active guest views are sent in a new snapshot with a new attempt ID, not appended to the old payload.
8. Simulate server commit followed by a lost response; reload and replay the same account-bound syncAttemptId and exact snapshot payload. Verify the durable merge receipt returns idempotent success, no duplicate rows are written and only the completed snapshot is removed while guest views created after snapshot remain.
9. Deliver successful-looking responses with a wrong attempt ID, wrong target CUSTOMER, and after logout/account switch (including switching back to the same CUSTOMER). Verify none clears a snapshot; verify matching response in the original login generation clears only its snapshot and preserves new guest views.
10. Simulate merge rejection, network failure and response timeout; confirm pending data stays bound to its account across reload, account history stays canonical while signed in and logout exposes only unassigned guest history.
11. On one browser use CUSTOMER A → logout → CUSTOMER B; verify B sees B account history and eligible active guest history, never A's account history or A-bound pending sync. A can later resume A's pending sync and only starts a new-attempt merge for remaining active guest entries after the old acknowledgement.
12. Hide/discontinue/delete a saved product; verify hidden information follows public catalog visibility and no unavailable item is shown as purchasable. A public discontinued card has no purchase action; adding/removing Wishlist does not modify stock, cart, orders or payments.
13. Check direct route/reload, login safe-return, logout/session expiry, mobile and keyboard/focus behavior for the account hub and both saved-product pages; confirm Wishlist and Recently Viewed return to `/account` without cross-switch links, and Recently Viewed X aligns opposite the heart.
14. Check CUSTOMER `/orders` and `/orders/:orderId` direct/reload at desktop/mobile; confirm Admin-like heading/status/data hierarchy with the same CUSTOMER fields, `/orders` returns to account and detail returns to order list.

## Commands

```powershell
# Both values must identify the same disposable loopback rs0 database ending in _test.
$env:MONGODB_TEST_URI = 'mongodb://127.0.0.1:27017/webselling_auth_checkout_feature009_test?replicaSet=rs0'
$env:AUTH_TEST_DATABASE = 'webselling_auth_checkout_feature009_test'
npm test
npm run typecheck
npm run build
git diff --check
```

MongoDB integration commands must set an explicit guarded `MONGODB_TEST_URI` and `AUTH_TEST_DATABASE` to the same disposable loopback `rs0` database ending in `_test`, per existing checkout test-runner rules. These commands are future verification instructions, not evidence that the feature has been implemented or tested.
