# API Contract — feature 007 checkout/orders

This contract records the feature API boundary. Quote, order-read/cancel, Admin shipping and Admin order routes are implemented; internal order/reservation/fulfillment services exist without a public customer order-create route. Decision 19 parser/importer has implementation and guarded tests; the official 34-locality catalogue was operator-imported into dev `furniture_dev` on 2026-11-02, with no rates or production data imported. Application databases without a current release still return unavailable. Real payment handoff is deferred. All mutation actors are resolved from the active server session. Use existing JSON error envelope `{ error: { code, message, details? } }`, exact-Origin/CSRF conventions, and `Cache-Control: no-store` for cart/quote/order responses.

**Later local-data update (2026-11-24, not a change to the feature 007 API contract):** the rebuilt dev database now has a fresh 34-row Decision 19 release and 34 served `demoOnly` base rates at 10k/20k/30k VND. Feature 008 subsequently defined public order/payment behavior. This contract's completion-era statements above are historical; consult `docs/STATUS.md` for current dev data and payment gates.

## Shared rules

- Active authenticated CUSTOMER may quote their own full cart, read only their own orders, and request cancellation only before verified payment. ADMIN may read/manage all orders and shipping configuration. STAFF and guests cannot use order APIs; STAFF has no order access in 007.
- Every read/mutation rechecks session active state, role, cart/order ownership and order state at the backend. Object IDs and client-supplied owner/role do not grant access.
- Price, stock, availability, locality, base fee, SKU group, group surcharge, fee and total are loaded/calculated server-side. Accept VND/quantity as validated decimal strings if sent; never accept client totals or authoritative fee values.
- All VND and quantity JSON values are decimal strings representing exact integers. `number` is not used for currency or int64 quantities.
- API errors distinguish invalid payload, unauthenticated, forbidden, not found, stale cart/quote/order state, unavailable inventory/catalogue, idempotency conflict and infrastructure/transaction unavailable. Conflict responses may include a safe current quote for the authenticated owner, never another account's order/cart.

## CUSTOMER default shipping address

### `GET /api/auth/customer/default-shipping-address`

Authenticated CUSTOMER only. Returns `Cache-Control: no-store` and `{ "address": null }` when none has been saved, otherwise the address fields `recipientName`, `phone`, `streetAddress`, stable `localityId`, and `wardCode` when present. `wardCode` may be absent only on legacy saved addresses. STAFF, ADMIN and guests are forbidden. The account-default field is excluded from account DTOs; order creation separately snapshots the address selected for that order rather than retaining a live reference to this account field.

### `PUT /api/auth/customer/default-shipping-address`

Authenticated CUSTOMER only; same-origin and CSRF checks are required. Accepts exactly `recipientName`, `phone`, `streetAddress`, `localityId`, and a five-digit `wardCode`. The backend trims and validates bounded text and verifies the ward belongs to the selected current province locality before storing it on the authenticated user's account. The account page may save the address directly; checkout only calls this after successful order placement when the CUSTOMER explicitly opted in. Failure to save from checkout must not undo or misreport an already-created order.

### `GET /api/checkout/wards?provinceCode=:code`

Authenticated CUSTOMER only; returns `{ "provinceCode": "01", "wards": [{ "code": "00004", "name": "Phường Ba Đình" }] }` with `Cache-Control: no-store`. The two-digit province code must exist in the pinned community ward catalogue; missing/unknown codes are rejected. STAFF, ADMIN and guests are forbidden. Province display names/IDs and shipping availability remain sourced from the active application locality catalogue.

## Checkout quote — no order or hold

### `POST /api/checkout/quote`

Requires authenticated CUSTOMER, same-origin/CSRF checks and an active customer cart. Payload contains expected cart ID/version, recipient/contact/address/locality selection and a five-digit `wardCode`. The backend resolves the cart and selected locality by verified source identity and verifies the ward belongs to its province code. It does not contain unit prices, stock, group surcharge, shipping fee, order total, user ID or role.

Response is a `no-store` quote with:

- the expected cart ID/version and line IDs/variant IDs, quantities and current sellable state;
- server product/SKU/attribute snapshots and current unit/line prices;
- per line: assigned active group display code/name, per-unit surcharge, charged quantity and line surcharge;
- locality and ward display/version, base fee exactly once, group surcharge total, total shipping fee, merchandise subtotal and total payable;
- quote fingerprint/revision tuple for cart, variant price, locality catalogue/rate, group and assignment revisions.

The quote route never creates an order, payment, reservation, inventory movement, checkout record or cart mutation. Missing/unverified locality catalogue, missing/unserved base rate, unassigned/inactive group, unavailable catalog, unknown inventory or insufficient availability returns a field/line-aware conflict/unavailable response and no partial quote treated as orderable.

If data changes after a quote was displayed, return the latest complete quote and require the CUSTOMER to review/confirm that full breakdown again. A changed component requires reconfirmation even if total payable happens to remain the same.

## Order create boundary — deliberately not a public endpoint in 007

There is **no** `POST /api/orders` customer-create endpoint in 007 and no endpoint/button to mark payment `PAID`. The internal order-creation application service accepts only a validated customer/cart context, current complete quote fingerprint and idempotency key, and is reserved for the later payment-handoff orchestration. Do not register/expose that write route until a real provider/bank handoff exists. Integration tests may call the service directly with isolated `_test` fixtures; this is not a user-facing payment simulation.

The internal service uses one MongoDB transaction to revalidate cart/config/catalog/price/stock, acquire per-scope configuration fences, compare quote revisions, write order and immutable snapshots (including ward code/name), create reservations, increment `reserved` conditionally, write reservation movement rows, and CAS-clear the full cart. Any stale quote/cart or invalid line aborts the complete operation. Stable order ID/code and request fingerprint are generated before transaction callback retries.

## CUSTOMER order reads and cancellation

### `GET /api/orders`

Authenticated CUSTOMER only. Supports `q` (order code), `status`, inclusive `from`/`to` creation-date range, `page` and bounded `limit` (maximum 100). Results are filtered, counted and paginated server-side inside the current owner scope; sorting is newest first with `_id` tie-breaker. Out-of-range pages clamp to the last result or page 1 when empty. Payment-status filtering is not available in 007 because payment summaries are not implemented. It never accepts another `customerId` filter. ADMIN reads use the Admin route below; STAFF is forbidden.

### `GET /api/orders/:orderId`

Authenticated CUSTOMER may read only an order they own; ADMIN may read through the admin detail route. Unknown and not-owned IDs do not disclose order existence/data. The DTO presents order status separately from payment/refund summary; 007 does not invent payment state if no trusted payment record exists.

### `POST /api/orders/:orderId/cancel`

Authenticated owner CUSTOMER only. Backend transaction checks order `PENDING_PAYMENT`, payment not confirmed, and server time strictly before `paymentExpiresAt`; conditional transition to `CANCELLED` and release of all `HELD` reservations are all-or-none. If payment/expiry wins, return conflict; do not release twice or change `onHand`. Retrying after successful cancel returns a stable result without another movement.

## ADMIN order workspace and fulfillment

### `GET /api/admin/orders`, `GET /api/admin/orders/:orderId`

ADMIN only. Supports `q` (order code), `status`, inclusive `from`/`to` creation-date range, `page` and bounded `limit` (maximum 100). Filtering/counting/pagination are server-side and stable. Payment-status filtering is not available in 007 because payment summaries are not implemented. No STAFF-prefixed order endpoint is added.

### `PATCH /api/admin/orders/:orderId/status`

ADMIN only; requires expected order version and requested transition. Allowed transitions follow R-10 and D-06: `CONFIRMED → PROCESSING`; `PROCESSING → SHIPPING` requires current order status PROCESSING reached through a trusted payment-confirmed path, plus a matching `ALLOCATED` reservation for every order line; `SHIPPING → COMPLETED` is an ADMIN confirmation. `PENDING_PAYMENT`, `CANCELLED`, expired-unpaid, any other order status, or missing/mismatched/non-ALLOCATED reservation is rejected with no issue/movement/balance/reservation write. A previously payment-confirmed order is not expired again just because its original five-minute deadline is in the past.

`PROCESSING → SHIPPING` calls one fulfillment transaction that owns both the order status/version write and every full-order linked issue, reservation, balance and movement write. Any invalid line/conflict rolls all writes back and leaves status PROCESSING. A retry of an already-SHIPPING order is idempotent only if its linked issue is POSTED; return the stored result without another effect. SHIPPING without its matching issue and other invalid states return conflict. Failed delivery is not a state mutation to CANCELLED and causes no automatic stock adjustment/reversal/refund. The order-admin route must not update status outside the D-06 transaction.

No API accepts client-supplied `PAID`, `paymentStatus`, `onHand`, `reserved`, issue posting result or movement fields.

## ADMIN shipping and SKU group configuration

### `GET /api/admin/shipping/localities`

ADMIN reads only localities from the active verified catalogue release, joined to their configured base fee/service state. Before a qualifying source has been imported, return an explicit unavailable/empty catalogue state; do not use fabricated sample records.

The isolated integration/browser harness may insert a clearly `TEST_ONLY` catalogue version/locality directly into its guarded `_test` database to exercise list/rate/quote/snapshot behavior without invoking the importer. That path is test code only, is never registered in application routes or seeds, and does not verify publisher authority or satisfy T002.

The ADMIN page reads the active locality release in full (currently 34 rows), then filters by locality name/code, service state and rate configured/missing, and paginates client-side at 10/20/50. This client paging is limited to the fixed-size locality catalogue. The lists have separate URL query keys.

### Locality base-fee configuration

- `POST /api/admin/shipping/rates` creates the only current base-rate record for a verified locality.
- `PATCH /api/admin/shipping/rates/:rateId` updates non-negative integer `baseFeeVnd` and explicit `isServed` state with expected revision.
- No hard-delete endpoint. A not-served locality or absent rate is unavailable; explicit zero is a configured zero, not absence.

### Transport-group configuration

- `GET /api/admin/shipping/groups` with no query returns all groups for the existing SKU assignment selector. For the management list, optional `q` (code/name), `isActive=true|false`, `page` and `limit` return a server-paginated result; limit is restricted to 10/20/50, default 10, with stable code/ID sorting and out-of-range clamping. `POST /api/admin/shipping/groups`, `PATCH /api/admin/shipping/groups/:groupId` manage unique code, name, description, per-unit surcharge and active state. No hard delete; deactivation is explicit.
- `POST /api/admin/catalog/products/:productId/variants` and existing `PATCH /api/admin/catalog/variants/:variantId` accept optional `shippingGroupId` for ADMIN SKU dialog use. Do not auto-assign old SKU. Missing/inactive assignment remains catalog-manageable but blocks the full checkout cart.
- ADMIN mutations require the current configuration revision/version; each writes domain data, actor/time audit and relevant quote-fence revision in one transaction.

## Expiration worker contract

An internal worker scans `PENDING_PAYMENT` orders whose `paymentExpiresAt <= serverNow` at startup and on a bounded interval. Every candidate is rechecked transactionally. Multiple workers and request-triggered expiry may discover the same order; one conditional `PENDING_PAYMENT → CANCELLED` transition and `HELD → RELEASED` set commits, with one stable release movement per order line. Other workers re-read and no-op/conflict. No TTL deletion or frontend countdown performs business expiry. The five-minute deadline is never extended on retry.

## Error codes used by UI

| HTTP | Code | Meaning / action |
|---:|---|---|
| 400 | `CHECKOUT_INVALID_INPUT` | Correct address, quantity, ID or request shape. |
| 401 | Existing auth/session code | Sign in again; don't carry an old quote across identity change. |
| 403 | `FORBIDDEN` | Role/ownership denied; no protected data returned. |
| 404 | `ORDER_NOT_FOUND` | No authorized resource; avoid foreign-order disclosure. |
| 409 | `CART_CHANGED`, `QUOTE_STALE`, `INVENTORY_CHANGED`, `ORDER_STATE_CHANGED` | Preserve form/draft, refresh current quote/order, require explicit retry/confirmation. |
| 409 | `IDEMPOTENCY_KEY_REUSED` | Same key has a different canonical request; generate a new confirmation after review. |
| 409 | `SHIPPING_CONFIGURATION_UNAVAILABLE` | Verified locality/rate/group is absent or inactive; never interpret as free. |
| 503 | `ORDERING_UNAVAILABLE`, `TRANSACTION_UNAVAILABLE`, `LOCALITY_CATALOG_UNAVAILABLE` | No success-shaped response; keep cart and tell the user what can be retried or configured. |
