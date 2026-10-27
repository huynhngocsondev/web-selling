# Quickstart / Validation Guide: Giỏ hàng

**Feature**: `006-shopping-cart`\
**Status**: Cart API/lifecycle, stock gate, quantity stepper, shared drawer, two-column cart UI and manual atomic batch-save flow have passing guarded/API/browser evidence. T056 exercises Chrome's real beforeunload prompt. The owner approved bounded exceptions for T044's missing and T049's incomplete historical pre-UI baselines on 2026-10-27; their evidence limitations remain explicit, and no full test-first compliance is claimed. Final functional behavior and current test requirements are not waived. See `docs/STATUS.md`.

## Safety prerequisites

1. Use a dedicated MongoDB test URI whose database name exactly matches `AUTH_TEST_DATABASE` and `webselling_auth_cart_<unique-run>_test`.
2. `server/test/helpers/cart-mongo.ts` verifies URI database equals the configured name, connected database name equals it, and `hello` reports `setName=rs0` and `isWritablePrimary=true` before integration operations/cleanup.
3. Refuse to seed a non-empty test database. Cleanup only after the API listener is closed and re-verify exact `_test` name/rs0 primary before dropping it.
4. Never point test setup to `furniture_dev`, `MONGODB_URI`, or an inventory/auth test database. Do not print test URI or cookies.
5. Tests use generated `@example.test` accounts/product/SKU fixtures and the real Express API. Do not use real customer data.

## Commands

From repository root:

```powershell
npm run test:unit --workspace=server
npm test --workspace=server
npm run test --workspace=client
npm run typecheck
npm run build
node --check server/test/browser/cart-loading-smoke.mjs
node --import tsx --import ./test/helpers/setup-env.ts --import ./test/helpers/setup-cart-env.ts --test test/integration/cart-add-stock.test.ts
node --check server/test/browser/cart-experience-smoke.mjs
node --check server/test/browser/cart-batch-save-smoke.mjs
node --import tsx --import ./test/helpers/setup-env.ts --import ./test/helpers/setup-cart-env.ts --test test/integration/cart-batch-update.test.ts
```

The cart integration and browser fixture scripts fail closed if the cart database guard cannot validate the exact `_test` database and writable `rs0` primary. `cart-experience-smoke.mjs` runs against real Vite/Express API/Chrome with guarded fixture data and covers drawer, stock and manual-save behavior; `cart-batch-save-smoke.mjs` checks one explicit multi-line request, failure retention, delete/draft preservation and navigation protection. `cart-loading-smoke.mjs` holds a real GET `/api/cart` response to assert loading before release. `cart-smoke.mjs` retains the earlier broader lifecycle/merge journeys, but its legacy header-link assertions predate the drawer behavior; use the experience smoke for drawer interaction evidence.

## API integration scenarios

| Scenario | Actions | Expected result |
|---|---|---|
| Guest persistence | GET cart, add variant via PUT, GET again/reload client | Guest cookie is HttpOnly; same guest cart and quantity returned; no inventory balance change. |
| Account ownership | Login CUSTOMER A, add item, get cart; login CUSTOMER B in separate isolated client | B sees only B cart; direct attempt to reference A never returns A data. |
| Guest→CUSTOMER merge | Guest and CUSTOMER cart share variant and have distinct variants; successful CUSTOMER login | Shared variant qty is sum once; unique rows preserved; guest state consumed. |
| Lost response retry | Commit merge, simulate loss of response, repeat login/merge with same guest token | No second quantity addition; caller sees own current account cart. |
| Concurrent merge | Fire two concurrent merge requests for same guest token; repeat with different authenticated targets | Exactly one owner receives the merge; no duplicate addition or foreign cart disclosure. |
| Edit/delete races with merge | Use coordinated gates to force mutation-first and merge-first schedules for CUSTOMER PUT, CUSTOMER DELETE, guest PUT and guest DELETE | Earlier mutation is included; later CUSTOMER mutation gets `409 CART_CHANGED`, later guest mutation gets `410 GUEST_CART_CONTEXT_STALE`; final quantity/version/merge state match one serial order. A CUSTOMER delete before merge does not suppress the same variant still present in guest cart; guest delete before merge excludes that guest line unless it independently exists in CUSTOMER cart. |
| Guest inactivity | Set `GUEST_CART_INACTIVITY_DAYS=30` and advance injected clock to just before, exactly at, and after `expiresAt` | Before deadline cart works; at/after it transitions to EXPIRED once (version increments once) even while document remains; GET rotates to a new independent token and empty context. |
| Inactivity configuration validation | Start with missing/default, positive custom, zero, negative, non-integer and malformed `GUEST_CART_INACTIVITY_DAYS` | Missing uses owner-confirmed 30-day default; valid positive integer parses; invalid values fail configuration/readiness before cart mutation. Any production override from 30 requires a new owner decision. |
| Expiry renewal | Advance clock, perform GET, failed mutation, same-value PUT/no-op retry, then a state-changing mutation | GET/failure/no-op/retry preserve `expiresAt` and cookie expiry; only committed state-changing mutation sets both to the same new absolute expiry. |
| Old guest token after merge/TTL | Replay old token while MERGED/EXPIRED, then remove test tombstone after its 24-hour cleanup window and replay again | GET replaces old cookie with a random independent token and empty cart/reset reason; mutation returns `410 GUEST_CART_CONTEXT_STALE`; login retry for a different CUSTOMER never merges old lines or returns another account's cart. |
| Full quantity, insufficient stock | Ensure total selected qty exceeds `available` before merge | Merge commits once; exact selected quantity remains; line state/status says insufficient stock and available count; balance/reservations unchanged. |
| Catalog state changes | Create cart line, then deactivate variant/discontinue product/disable category ancestor/delete variant | Retain full line from server snapshot and return distinct reason; no current hidden catalog values leak. |
| Stock pending | Use InventoryBalance `OPENING_PENDING` | Show unknown/not initialized, not zero; no stock mutation. |
| Current price | Change variant price after adding | GET returns current price/line sum; marks price changed compared with price-at-add; client-supplied prices ignored. |
| Quantity validation | Try zero/negative/fraction/malformed/overflow quantity | 400; no cart or stock partial mutation. |
| Cart version conflict | Two CUSTOMER or active guest writers use the same version for different target quantities, then retry a stale desired value that happens to match | One write wins; all stale-version writes get 409 even if target equals current quantity; GET resolves whether the previous request committed; no second mutation/version/expiry renewal occurs. A guest token already consumed/expired returns 410 instead. |
| Explicit multi-line batch update | Change quantities on two existing lines and submit one `PUT /api/cart/items` with owner/cart/version preconditions | All changed lines validate together and commit in one Cart CAS/version transition; invalid quantity/stock or stale context/version changes none; inventory balances/reservations/movements remain unchanged. |
| Auth context changes before queued mutation | Send guest mutation with `expectedOwner=GUEST`, switch session to CUSTOMER; separately send CUSTOMER A mutation with A `cartId`, switch session to CUSTOMER B with same numeric cart version | Both return `409 CART_CONTEXT_CHANGED` before any write/DTO return; neither guest nor either CUSTOMER cart changes. Client reloads current context before retry. |
| Role/access | Guest, CUSTOMER, STAFF and ADMIN call cart APIs directly | Guest/CUSTOMER receive only own cart; STAFF/ADMIN 403 and no cart body. |
| Auth lifecycle | Guest login success/failure, STAFF/ADMIN login, CUSTOMER logout/expiry/account switch | Only guest→CUSTOMER merges; failed login retains guest context; prohibited roles do not merge; old CUSTOMER data is cleared and never displayed for next identity. |
| Transaction rollback | Inject exception after account cart write but before guest state transition | Both carts remain unchanged; no stock or reservation changes. |

## Browser scenarios

1. Guest `/products/:slug` → choose active variant/quantity → “Thêm vào giỏ” → header count → `/cart` → reload; verify guest cart is restored.
2. Guest with guest lines + CUSTOMER login → cart displays one-time merged account cart including combined duplicate SKU quantity and preserved unavailable rows.
3. Replay the old guest token after merge with CUSTOMER A, then CUSTOMER B, and after the tombstone document is removed; no cart is resurrected, reused or shown to B; invalid guest GET reports reset and issues a distinct token.
4. STAFF login with a guest cart → no merge, no cart link, `/cart` forbidden; ADMIN login → replace to `/admin` with no Storefront cart.
5. CUSTOMER A cart → logout/session expiry/account switch to CUSTOMER B → Back/Forward, reload and second browser tab; no A cart content remains visible and B gets only B cart.
6. Change price, stock, variant/product/category state during cart session; current price and each unavailable reason are clear, selected quantity preserved, no false success.
7. API offline/503, CSRF renewal, stale customer version/stale guest token, loading, empty, remove, retry and keyboard/focus actions.
8. Run at 1280×800 and 360×800; assert no horizontal overflow, accessible field names/status, visible focus, appropriate link/button semantics and reduced-motion behavior.
9. On `/cart`, adjust several lines by stepper/input and use Enter/blur; verify no write until “Cập nhật giỏ hàng”, one batch after Save, saved subtotal until success, failed-stock drafts retained, deletion of another line preserves the remaining draft, and internal link/Back offer Stay or discard.

## Verified so far

- T042 baseline was run before stock service changes: over-limit target 6 with current available 5 returned 200 instead of expected 409. After implementation `cart-add-stock.test.ts` passes 2/2; the latest complete server suite passes 80/80 and client 25/25 passes; typecheck/build pass. Bundle advisory is 670.04 kB (>500 kB), not a build failure.
- `cart-experience-smoke.mjs` passes with real Chrome + Vite + Express API and exact `webselling_auth_cart_*_test` rs0 fixture. It covers product add success/failure (known and unknown stock), header drawer without route change, drawer loading/error/retry/empty/content/remove-last, direct cart reload, two-column/mobile layout, CUSTOMER merge, STAFF/ADMIN visibility, stale version, increase rejection/reduction, enter/blur deduplication, incomplete-price summary, reduced motion and modal focus/overlay/Escape. Eight desktop/mobile screenshots are saved outside the repo at `C:\Users\Acer\AppData\Local\Temp\opencode\cart-t047-final` and were opened/reviewed.
- The owner-requested pre-implementation browser failing baseline for drawer/UI was not captured before UI code was written; no red result is claimed or reconstructed. The owner accepted this bounded T044 historical-evidence exception on 2026-10-27; final behavior is covered by the guarded browser flow. The backend stock-gate baseline was captured honestly as above.
- Previous `cart-loading-smoke.mjs`/`cart-smoke.mjs` evidence covers pre-drawer guest/CUSTOMER lifecycle and merge. The current drawer/stock UI is verified by `cart-experience-smoke.mjs`; its isolated database was dropped by guard after API shutdown.
- Batch-save extension: guarded API suite passes 2/2 (guest/CUSTOMER, atomic stock/input failure, concurrency, one version transition, inventory unchanged); real Chrome `cart-batch-save-smoke.mjs` and updated `cart-experience-smoke.mjs` pass draft-only stepper/Enter/blur, one batch after Save, stock-failure retention, delete-preserves-other-drafts, internal link/Back guard, CUSTOMER merge/STAFF/ADMIN access and 1280×800/360×800 layouts. T056 additionally verifies Chrome's native `beforeunload` dialog using CDP: cancel retains draft/route, accept discards the draft after reload, and a clean reload shows no dialog. Screenshots were reviewed under `C:\Users\Acer\AppData\Local\Temp\opencode\cart-t052-final` and `cart-t052-experience-final`.
- T048's guarded pre-implementation API baseline returned 404 as expected; its focused suite passes after implementation. T049's pre-UI run stopped at the absent “Có thay đổi chưa lưu” message; its assertion used response observation before request-start tracking was fixed, and it did not reach Save-button/payload checks. The final browser script tracks request starts; no additional historical red baseline is claimed. The owner accepted the bounded T049 historical-evidence exception on 2026-10-27; T044 is a separate missing-baseline exception.
- Chrome DevTools emulation of `prefers-reduced-motion: reduce` confirms shared Button/Input transitions are at most 0.02 ms; this is a CSS behavior check, not a full assistive-technology walkthrough.
- Owner-confirmed guest inactivity is 30 days. Do not override the default without a new owner decision. Tests cover GET/no-op/failure non-renewal, same-time cookie expiry and server `expiresAt`, expiry transition/reset, stale token rejection and inventory immutability.
- The owner explicitly accepted a process exception for T010, T021, T027, T028, T032 and T033 on 2026-10-23. Their final runtime tests pass and their checkboxes are marked complete, while the missing pre-implementation baselines remain disclosed; this is not a claim of test-first compliance. Test-first failing baselines remain required for future tasks.

## Expected outcomes

- Test logs identify environment and pass/fail counts without printing DB URI, cookie token, passwords or real account details.
- Customer carts and merge outcomes are isolated per authenticated user. Same guest token merges at most once; expired, merged or unknown token cannot be rebound.
- Current cart totals are server-derived; inventory balance and reservation collections are byte-for-byte/field-for-field unchanged across cart actions.
- Browser tests use real API/DB fixture data; no cart API responses are mocked for the end-to-end cart path.
- Guest inactivity duration of 30 days is owner-confirmed. `GUEST_CART_INACTIVITY_DAYS` defaults to 30; production overrides require a new owner decision. The 24-hour merge tombstone cleanup remains a technical proposal and does not define the security boundary.
- `docs/STATUS.md` records actual test counts and remaining implementation/evidence limits. Screen-reader and production/multi-node verification have not been performed.
