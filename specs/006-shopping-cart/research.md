# Research: Giỏ hàng

**Feature**: `006-shopping-cart`\
**Date**: 2026-10-22

## Decision 1 — Server-held guest cart and opaque identity

**Decision**: Keep guest cart contents in MongoDB and identify the active guest cart with a random 256-bit opaque cookie token. Store only its SHA-256 digest. Set a host-only, HttpOnly, SameSite=Strict cookie and Secure when HTTPS is enabled. Keep cart item data out of browser storage. The project owner confirms an inactivity duration of 30 days; keep `GUEST_CART_INACTIVITY_DAYS` default at 30. Inactivity begins at guest-cart creation and resets only after a committed state-changing mutation, not GET/failure/no-op/retry. Enforce expiry in the application and use MongoDB TTL only to clean expired records. Do not put expiry on CUSTOMER carts.

**Rationale**: A server-held cart supports server-authoritative catalog/price resolution and supports login merge on another request without trusting browser quantities/prices. An opaque token separates anonymous cart identity from the authenticated session; storing a digest reduces impact from read-only cart database disclosure. The owner has confirmed the 30-day inactivity rule; the setting remains configurable but its default is fixed at 30 for this project decision.

**Alternatives considered**:
- `localStorage`/`sessionStorage` cart contents: rejected for authoritative state and account isolation; same-origin JS can read/write them, and local storage persists across browsing sessions.
- Reuse authenticated session ID as guest owner: rejected because the existing auth session is regenerated at login and has a fixed absolute eight-hour lifetime; guest persistence and account-session policy are separate.
- No guest expiry: rejected as unbounded retention. The owner-confirmed inactivity duration for feature 006 is 30 days; config remains available but a different production value requires a new owner decision.

**Sources**: [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [MDN HTTP cookies](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Cookies), [MongoDB TTL indexes](https://www.mongodb.com/docs/manual/core/index-ttl/).

## Decision 2 — Guest retention and TTL behavior

**Decision**: Use an optional BSON Date `expiresAt` only on guest cart documents and a single-field TTL index `{ expiresAt: 1 }` with `expireAfterSeconds: 0`. Active guest carts expire after the owner-confirmed 30-day inactivity duration without a state-changing mutation. At `now >= expiresAt`, transition ACTIVE→EXPIRED at most once and increment version once without renewing expiry or changing items. Use a proposed 24-hour cleanup window for consumed merge tombstones; this is a technical retention detail, not an owner policy. Independently of tombstone retention, unknown/expired/merged token digests are never rebound; after TTL removes the tombstone, the token follows the same stale-token path. CUSTOMER documents omit `expiresAt` and are not TTL-cleaned.

**Rationale**: MongoDB TTL indexes are single-field and deletion is asynchronous. Application reads/mutations/merge must check `expiresAt`; TTL is garbage collection, not the authorization deadline. Documents without the indexed date are not expired, which allows durable CUSTOMER documents in the same collection.

**Alternatives considered**:
- TTL on `updatedAt`: rejected because CUSTOMER carts must persist and reads/other updates could unintentionally expire or refresh them.
- Treat TTL deletion as expiration enforcement: rejected because documents can remain after the deadline.
- Compound TTL for owner type: rejected because MongoDB TTL indexes are single-field.

**Sources**: [MongoDB TTL Indexes](https://www.mongodb.com/docs/manual/core/index-ttl/).

## Decision 3 — One-time atomic merge

**Decision**: Use a short Mongoose `Connection#transaction()` for the two-cart transition: read active guest cart and current versions, read/create CUSTOMER cart by verified user ID, combine by variant, update account cart, and mark/consume guest cart in the same transaction. The state transition `ACTIVE → MERGED` is the one-time merge gate. Retried/concurrent merge requests observe the consumed state and return an idempotent outcome without adding quantities or versions again. Writes to guest/customer carts use owner/state/version predicates; a concurrent edit/delete and merge serialize on document writes. If the mutation commits first, transaction retry re-reads and merges the updated items. If merge commits first, the stale CUSTOMER version returns conflict or the consumed guest token returns stale-context, with no write. For a CUSTOMER delete of variant V that commits before merge while guest still contains V, merge adds the guest V line to the resulting cart. If merge commits first, the stale delete conflicts and may be reissued only after reload. The transaction callback contains only repeatable database operations; every operation receives the same session and operations are sequential (no `Promise.all`).

**Rationale**: A successful commit with a lost HTTP response must not add quantities again. Database transaction atomicity combines customer-cart changes with the guest-cart claim. The existing inventory implementation already uses connection transactions, stable conditions and `_test` race tests. MongoDB callback transactions may retry, so relying only on client request count is not safe.

**Alternatives considered**:
- Merge client-side and upload merged items: rejected because the browser can forge quantities/ownership, concurrency is uncontrolled, and response-loss/reload may repeat the merge.
- Transaction without consumed-state transition: rejected because retrying the whole callback can apply a quantity addition again.
- Last-write-wins for a mutation racing merge: rejected because it could overwrite the merge result or silently lose an item update/delete.
- Separate merge receipt collection: unnecessary for this model because a transactional consumed state on the guest cart is a durable idempotency gate. Consider only if later business requires a long-lived externally queryable merge record.

**Sources**: [MongoDB Transactions in Applications](https://www.mongodb.com/docs/manual/core/transactions-in-applications/), [MongoDB Production Considerations](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/), [Mongoose Transactions v9.11.3 docs](https://mongoosejs.com/docs/transactions.html). Current locked project package is Mongoose 9.11.2; the current docs describe `Connection#transaction()`, callback retry, session propagation, and no parallel operations in transactions.

## Decision 4 — Safe owner uniqueness and concurrent cart creation

**Decision**: Use partial unique indexes: one `userId` among `ownerType=CUSTOMER`, and one guest digest among `ownerType=GUEST` active/retained states. Concurrent creation resolves a duplicate-key race by reading the already-created winner and continuing under the transaction/expected version. Keep one cart row per variant with application-level consolidation; do not assume a unique multikey index can enforce uniqueness among elements in one array document.

**Rationale**: A simple unique index over optional `userId` can collide for missing/null guest documents. Partial unique indexes apply uniqueness only to matching owner documents. Unique constraints protect separate documents, not duplicate values inside one array of the same document.

**Alternatives considered**:
- Index `{ userId: 1 }` uniquely without a partial filter: rejected because multiple guest documents with a missing `userId` may conflict.
- Rely on UI to avoid duplicate cart docs: rejected because simultaneous requests can create duplicates.
- Normalize every item into a separate collection: deferred; an embedded bounded cart document is simpler for the current feature and can be reconsidered if the chosen item bound/transaction behavior requires it.

**Sources**: [MongoDB Unique Indexes](https://www.mongodb.com/docs/manual/core/index-unique/), [MongoDB Partial Indexes](https://www.mongodb.com/docs/manual/core/index-partial/).

## Decision 5 — Preserve unavailable cart rows

**Decision**: Preserve full requested quantities and lines after merge, annotate them with server-derived state and reason, and never auto-delete/decrease. The owner explicitly chose this behavior for stock overage, inactive variant, discontinued product and hidden category. Re-read current inventory/catalog every load and mutation; an unavailable row is not a promise of sellability. For product/category-hidden rows, return a server-held display snapshot and generic unavailable status, not current hidden catalog details. For stock not initialized, distinguish unknown from zero. Only current active/public items contribute to the displayed current eligible subtotal; label that it excludes unavailable rows.

**Rationale**: This directly preserves the owner's choice and avoids data loss or false claim that the complete cart is payable. `InventoryBalance.openingStatus=OPENING_PENDING` means no verified stock count exists and must not be treated as zero. The public catalog API filters discontinued list entries and hides products whose category path is inactive; cart DTOs therefore require explicit per-line state handling.

**Alternatives considered**:
- Silently clip to available quantity or delete invalid items: explicitly rejected by owner.
- Reject the full merge: rejected by owner in favor of preserving all choices and flagging lines.
- Return hidden current product details: rejected to maintain catalog visibility policy.

## Decision 6 — Desired-state edits and quantity validation

**Decision**: Represent item set as `PUT` desired quantity plus expected cart ID and version context preconditions, rather than a blind `$inc`/“add delta” operation. The ID is only compared after server-side owner resolution; it is not authorization or a query selector. Require a positive decimal integer within BSON int64 range and cap a cart at 100 distinct variant lines as a technical resource guard. Any stale version returns `409 CART_CHANGED`, even if the requested target is already the current value; the client reloads to resolve a lost response and never automatically reapplies the stale write. Stale guest token returns `410 GUEST_CART_CONTEXT_STALE`. Availability shortfall is status information, not an automatic quantity rewrite. Product detail derives a desired target quantity from the latest cart ID and version. A successful state change increments version and renews guest expiry/cookie at the same server instant; a same-version no-op does neither.

**Rationale**: Desired-state replay does not repeat an increment after a lost response. Version compare-and-set detects concurrent edits across tabs/devices. BSON int64 and decimal-string DTOs align with existing VND quantity/data handling.

**Alternatives considered**:
- `$inc` with no idempotency receipt: rejected because an HTTP retry can increase quantity twice.
- Last-write-wins without cart version: rejected because one device may silently overwrite another device's selection.
- Treat available stock as a cart mutation limit: rejected for existing merged rows because the owner explicitly requires retaining over-available selected quantities; checkout remains responsible for final purchase validation.

## Decision 7 — Auth isolation and browser state

**Decision**: CUSTOMER cart data is fetched only after auth resolution and is keyed by current authenticated user ID in memory. Clear it on logout, 401/session invalidation, 403, role/account change, browser history restore and a non-sensitive cross-tab auth-change broadcast. The broadcast carries only an invalidation signal; each tab revalidates the server session. A STAFF/ADMIN login never merges the guest cart and clears/rotates the guest token. A direct account switch must clear previous in-memory cart state and must not treat an existing account's cart/token as guest input.

**Rationale**: Auth cookies are shared across tabs, while React state is tab-local. Server authorization prevents retrieval by the wrong account, but the client must also clear an already-rendered stale cart after a role/account transition. `expectedCartId` prevents an in-flight mutation created under CUSTOMER A from being reinterpreted as a write to CUSTOMER B when session cookie changes before dispatch; backend still derives and authorizes B's cart server-side. Existing AuthProvider already clears auth memory and revalidates on Back/Forward/pageshow; the plan extends the same lifecycle for cart memory.

**Alternatives considered**:
- Cache account cart in local/session storage: rejected due stale account leakage between shared browsers and cross-tab role changes.
- Trust route hiding only: rejected because direct API requests still require backend authorization.
- Automatically copy previous account's cart to guest on logout: rejected because it would expose prior account choices in the next browser identity.

**Sources**: [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [OWASP HTML5 Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html).

## Decision 10 — Stale guest-token behavior

**Decision**: Guest GET with a token whose cart is MERGED, EXPIRED, past its deadline, or missing after tombstone TTL cleanup replaces it with a newly generated independent token, returns an empty guest cart and a generic reset reason, and never returns CUSTOMER data. Mutation/merge with the same stale token while still in guest context is rejected with `410 GUEST_CART_CONTEXT_STALE`; it does not apply to a newly created context. If auth changed and the request's `expectedOwner`/`expectedCartId` no longer match, return `409 CART_CONTEXT_CHANGED` instead of applying to the new account. Mutations also carry `expectedOwner` only as a context precondition: server-resolved principal remains the authority. Concurrent PUT/DELETE versus merge follows commit order through conditional version/state writes; the successful earlier update is preserved, and the loser reloads/conflicts instead of overwriting or resurrecting a cart. After merge, retry for the same CUSTOMER is a no-op; another CUSTOMER is never given the merged guest cart or its destination identity.

**Rationale**: Cookie clearing can be lost with a response, and TTL deletion is asynchronous and removes state eventually. Stale tokens must remain non-reusable even when their tombstone is no longer stored. GET can safely recover the guest experience with a new token; a write cannot be silently replayed into that new cart.

**Alternatives considered**:
- Reusing the same digest when a cart document is missing: rejected because it could bind a stale cookie to a new guest cart.
- Returning the merged CUSTOMER cart to an unauthenticated guest request: rejected because guest tokens are not account credentials.
- Silently retrying a failed mutation in a fresh cart: rejected because it may apply an operation the user did not confirm in the new context.

## Decision 8 — Current pricing and no inventory writes

**Decision**: Cart service resolves current Variant/Product/Category and InventoryBalance records; computes unit and line prices/subtotal on the server as BSON int64/BigInt and serializes decimal strings. Price-at-add is a comparison snapshot only. Current active/public rows contribute to current eligible subtotal; unavailable rows have null current payable price and an explicit exclusion notice. Cart operations read InventoryBalance only and never update balance, reservation, movement, order or payment collections.

**Rationale**: R-04/R-05 say frontend values are not authoritative; cart price may change. Inventory API already exposes `onHand`, `reserved`, `available` only after opening count and leaves public catalog stock-free. Cart must not create an implicit stock hold.

**Alternatives considered**:
- Trust saved/client price for totals: rejected because prices change and the client is not authoritative.
- Store a frozen purchase price: rejected because cart does not create an order and must not lock price.
- Add inventory to public catalog DTO: rejected; this feature reads stock privately for cart state and does not change catalog public DTO.

## Decision 9 — UI and test strategy

**Decision**: Reuse StorefrontLayout, existing route protections, design tokens, shared Button/Alert/FormMessage/LoadingStatus, Lucide and current catalog detail view. Add a shared cart context/page/header link and browser/API flows. Real integration/browser tests use a new cart `_test` namespace guard requiring exact URI/database pairing and live writable `rs0` primary before fixtures/cleanup.

**Rationale**: This is an application feature, not a design-system redesign; shared shell and controls preserve current responsive/accessibility rules. Existing inventory guard is a proven local pattern but its namespace is intentionally inventory-specific.

**Alternatives considered**:
- Build an isolated cart page without Storefront navigation: rejected because it would not complete the customer journey.
- Mock cart API behavior in browser tests: rejected because merge, ownership, CSRF and stock/catalog reads are the central risks.
- Reuse `webselling_auth_inventory_*_test` name for new cart feature: rejected to keep test data ownership/cleanup scoped per feature.

## Research scope and verification limits

- Verified locked versions from `package-lock.json` and existing source: Mongoose 9.11.2, MongoDB driver 7.7.0, React Router 8.4.0; project runtime is Node 24.14.1, database service 8.3.11 replica set `rs0` PRIMARY per `docs/STATUS.md`.
- Consulted MongoDB Manual transactions, transaction production considerations, TTL indexes, unique indexes and partial indexes; Mongoose Transactions guide current at v9.11.3; OWASP Session Management/HTML5 security guidance. These sources informed design, not new owner requirements.
- This planning step did not connect to MongoDB, inspect or mutate `furniture_dev`, run tests, or verify production deployment topology. Implementation must run readiness and guarded `_test` checks.

## Decision 11 — Owner-approved stock gate for add/increase

**Owner decision**: On 2026-10-23, the project owner directed the backend to reject a cart add or quantity increase if the final per-variant line quantity exceeds current sellable stock. It must report backend-derived current availability, existing cart quantity, requested addition, and remaining amount that can currently be added. Stock that is not initialized is unknown and rejects add/increase; it must not be reported as numeric zero. Existing lines that become over-stock remain reducible/removable. Merge remains unchanged: sum duplicates and preserve complete selected quantity/status, even if unavailable.

**Technical implementation plan**: The existing `PUT` is desired-state. Resolve owner/context/version first; only if the requested target is greater than the existing line quantity (or it creates a new line), load current catalog visibility and inventory balance immediately before the cart write. For a recorded balance, compute `available = onHand - reserved`, `requestedAdditional = target - currentQuantity`, and `maximumAdditional = max(available - currentQuantity, 0)`. Reject without changing cart items/version/guest expiry or inventory when `target > available`. If inventory is missing/OPENING_PENDING, reject with null availability/addable values. If the line is being reduced or removed, do not apply the add gate, including when reduced target remains greater than available. Existing CAS version is retained, so two writes from the same version have one commit and one conflict; no `$inc` or retry is introduced. Merge path does not call this gate. The read is not a reservation; InventoryBalance may change after it, which is explicitly accepted and checkout revalidates later.

**Response shape proposal**: Add `details` to the established error envelope only for stock gate failures: `currentAvailableQuantity`, `quantityInCart`, `requestedAdditionalQuantity`, and `maximumAdditionalQuantity`; represent every integer as a decimal string and unknown as `null`. Use `409 CART_STOCK_LIMIT` for known insufficient available quantity and `409 CART_STOCK_UNAVAILABLE` for missing/pending inventory. Frontend parses the detail shape and renders it by the product add control; it does not calculate authoritative stock figures.

**Test-first plan**: First add guarded integration tests on the real API for within-stock success, new-line over-limit rejection, existing increase rejection, pending/missing stock, inactive catalog increase, reduction/removal after stock drops, unchanged cart/version/inventory on failures and same-version race. Run once before service implementation and record actual failing assertion; then implement until green. Browser tests add stock failure/success drawer behavior and the list/summary interactions. Never manufacture a historical failing result.

## Decision 12 — Shared cart drawer and refreshed cart surface

**Reference review**: The three user screenshots show (1) cart items and a separate right-side summary, (2) a narrow right drawer over a dimmed product page with line data and a persistent footer, and (3) an empty drawer with a bag icon and return-to-store action. `webfetch` retrieved public Nhà Xinh homepage markup containing the cart entry/empty text and product listing/add links. No Chrome DevTools MCP or Playwright browser tool was available, so interactive website behavior and product/detail/mobile states were not directly inspected. The supplied screenshots are the visual interaction source for those details.

**Design direction (uses existing project system)**: retain Be Vietnam Pro and tokens `Canvas #F3F6F3`, `Surface #FFFFFF`, `Ink #24332E`, `Forest #24594D`, `Line #D7E0DA`; use current SKU/product image or fallback, not reference brand/assets. `/cart` desktop is a quiet two-column workspace (item list left, backend summary right), with a single Surface summary panel and full-width row warning region; mobile stacks list then summary. Drawer is 380–440px desktop/viewport-width mobile, white Surface, Ink-token dim overlay, scrollable content and a fixed total/action footer. Avoid copying Nhà Xinh branding, wishlist, coupons, free-shipping/delivery promises, final order total or checkout actions.

**Interaction**: Header cart trigger is a button that opens a shared controlled Radix Sheet without URL change and refreshes the cart. Product add success opens the same drawer after state has been updated; any stock/API failure leaves it closed. Drawer has loading/empty/error/retry/content states; deleting the last row switches to empty. Only “Xem giỏ hàng” closes/navigates to `/cart`; direct/reload `/cart` stays supported. Radix modal handles focus trap, Escape and outside-close; verify focus return and body scroll lock, and disable slide/overlay motion for `prefers-reduced-motion`.

**Implementation boundary**: Reuse CartProvider and Cart DTO. Add no new collection, API read model, feature number or dependency. Read cart again when header opens to refresh price/availability; product-add mutation response already supplies fresh cart on success. This is UX refresh only, no guarantee of reserved stock.

**Official primitive documentation checked at implementation**: Radix Dialog docs (`https://www.radix-ui.com/primitives/docs/components/dialog`) describe modal focus trapping, controlled `open`/`onOpenChange`, accessible Title/Description, Escape-close and focus return; the existing lockfile resolves `radix-ui` 1.8.1. The shared Sheet wraps the already-installed Dialog primitive; no package was added.

## Decision 14 — Draft editing and one atomic batch save

**Owner instruction — 2026-10-23**: The `/cart` auto-save behavior previously recorded under T041 is superseded. Guest/CUSTOMER may edit several line quantities locally, but +/-/typing/Enter/blur send no API write. One visible “Cập nhật giỏ hàng” button submits changed lines together. Save is disabled when clean, any draft is invalid, or a request is pending. Dirty state is announced as “Có thay đổi chưa lưu”; subtotal remains the saved server subtotal until a successful response. Success synchronizes saved lines/subtotal/header/drawer from response. Failure/conflict retains all input drafts and reports row errors; conflict is never automatically retried. DELETE remains a separate action and removes only the deleted line draft, preserving other drafts.

**Backend design decision**: Add `PUT /api/cart/items` with `{expectedOwner, expectedCartId, expectedVersion, items:[{variantId, quantity}]}`. It is for updating existing lines only; product-detail Add stays on the existing single-line `PUT /items/:variantId`. Resolve owner/cart from the current session or guest token; compare context/version before processing. Validate the complete unique item list, target integer bounds, current catalog and add/increase stock rule before writing. Apply the resulting embedded `items` array with a single Cart document `$set` plus owner/state/version CAS filter. MongoDB's single-document atomicity guarantees all changed lines or none, so no per-line mutation loop and no multi-document transaction are needed. A changed batch increments `version` once and guest expiry/cookie once; an all-no-op batch changes neither. Failed row validation, stock, context or version conflict never writes a partial cart or inventory. Include the offending `variantId` in row errors. Stock remains an unreserved read and checkout must revalidate.

**Client draft model**: `/cart` maintains per-variant strings in React state, keyed to the saved Cart identity. Inputs display `draft[variantId] ?? savedQuantity`; valid values equal to saved quantity are removed from the dirty map. Any identity/cart ID change clears incompatible drafts. Batch pending disables quantity/remove/save controls so the payload cannot change in flight. After DELETE success, drop only that variant draft and retain others while adopting the response version. On batch failure, preserve every draft. Use existing `useUnsavedNavigationGuard` + `UnsavedNavigationDialog`; do not add another router blocker. Save success clearing dirty state lets the common guard proceed through the user's pending destination if applicable.

**Observed test-first evidence**: The guarded T048 API baseline returned HTTP 404 before the batch route existed; the post-implementation batch API suite passes 2/2. T049's pre-UI browser run stopped at the absent “Có thay đổi chưa lưu” assertion before Save-button/payload checks. Its listener observed responses rather than request starts, so it did not establish the no-autosave claim. Do not backfill or claim those skipped historical assertions; the final browser script now tracks `Network.requestWillBeSent` and verifies draft-only edits plus one multi-line batch.

## Decision 13 — Manual atomic save of multiple cart quantity drafts

**Owner decision — 2026-10-23**: On `/cart`, +/- and direct entry change local drafts only. Enter/blur do not call cart API. A visible “Cập nhật giỏ hàng” below the item list sends one batch request. If any row fails validation/stock/context/version, none of the batch is persisted; show row-specific errors and retain all draft values. Success replaces drafts, totals, header and drawer from the server response. The save button is disabled when there are no changes, any invalid draft, or while submitting. Display “Có thay đổi chưa lưu”; summary continues showing saved quantities, not drafts. Deleting one line must discard only that line's draft and preserve the other unsaved drafts. Use the shared unsaved-navigation guard/dialog for internal links/history and shared beforeunload handling for reload/close.

**Backend design**: Add `PUT /api/cart/items` with `{expectedOwner, expectedCartId, expectedVersion, items:[{variantId, quantity}]}`. Items contain unique IDs already present in the resolved cart; product-detail add stays on existing single-line `PUT /items/:variantId`, delete stays on existing DELETE. Resolve actual cart by session/guest token, validate the entire batch and all current stock/catalog changes before writes, then perform one conditional update to the single embedded Cart document keyed by owner, cart ID, ACTIVE state, and version. A single-document Mongo update is atomic: no multi-document transaction is needed. Increment cart version once and renew guest expiry/cookie once for the whole changed batch; all-no-op returns current DTO without version/expiry change. Error/conflict does not modify any row, version or inventory and does not auto-retry. Stock still is not reserved; inventory may change after validation.

**UI implementation direction (calibrated with shared design system)**:

```text
Desktop 1280px                    Mobile 360px
┌ Product list ───────────┐ ┌ Summary ┐   ┌ Product rows ─┐
│ saved row + draft input │ │ saved   │   │ draft stepper │
│ full-row warnings       │ │ subtotal│   │ row warning   │
│ ...                     │ │ stale-  │   │ ...           │
│ Update cart button      │ │ total   │   │ Update cart   │
└─────────────────────────┘ └─────────┘   ├ Summary       ┤
                                             └───────────────┘
```

Retain existing `Forest #24594D`, Surface/Line tokens and Be Vietnam Pro; align the editable number width with the +/- controls. The one memorable interaction is the explicit batch-save bar; keep the saved-summary panel visually distinct and show saved-vs-draft status in plain language. No duplicate card system, new palette, delivery claims or checkout controls.

**Owner UI refinement — 2026-10-23**: Above the product list, keep only the item count. Place common pending/success/error feedback, dirty notice, saved-total explanation and Save under the final item in the list column; dirty notice and saved-total explanation immediately precede Save. Keep row-level errors under the corresponding row. Save is left-aligned on desktop and full-width on mobile. The shared stepper's three cells are contiguous, equal 44×44px with outer-only rounding; direct text input remains centered/labeled/focusable without number spinners and must show a five-digit quantity without clipping. This changes presentation only; draft/manual-save API behavior is unchanged.

**Final verification summary**: guarded stock test passes 2/2; full server suite passes 80/80; client passes 25/25; server/client typecheck/build pass. Chrome batch smoke measures the three 44×44 controls, checks a five-digit value and draft-only/multi-line-save behavior. T056 exercises Chrome's native `beforeunload` dialog: cancel retains draft/route, accept reloads saved data, clean reload raises no dialog. On 2026-10-27, the owner approved a bounded exception for T044's missing and T049's incomplete historical pre-UI baselines. The exact limitations remain disclosed; no full test-first compliance is claimed and no functional/current-test gap is waived. See `tasks.md`/`docs/STATUS.md`.
