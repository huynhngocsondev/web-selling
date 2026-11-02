# Data Model — feature 007 checkout/orders

This is the feature's data contract for existing `server/` Mongoose models. The core models are implemented; this document describes schemas and is not itself import evidence. Current locality-import state is recorded in `docs/STATUS.md`. All money and quantities use non-negative/positive BSON int64 (`bigint` in services, decimal strings in JSON); validate int64 bounds before persistence. Database references use ObjectIds; immutable order/movement references retain their own stable IDs.

## 1. Verified locality reference and operational versions

### `LocalityCatalogVersion`

| Field | Type | Rule |
|---|---|---|
| `sourceUrl`, `sourcePublisher`, `sourceDocumentId` | String | Exact official provenance after a qualifying source is verified. No source record is fabricated before then. |
| `sourceVersion` | String | Publisher's release/version as published. If no release label exists, record the official document/effective date plus locally computed imported-file SHA-256 as a byte fingerprint; do not invent a version number or claim the digest authenticates the publisher. |
| `effectiveDate` | Date/String | Source-published date/effective date, with its source precision preserved. |
| `format`, `checksumSha256`, `downloadedAt` | String/String/Date | Actual format, locally computed SHA-256 of exact imported bytes, and time the file was fetched. Verify publisher-issued checksum/signature separately if provided/required; the local hash is not publisher authentication. |
| `status` | Enum | `STAGED`, `CURRENT`, `RETIRED`; only a fully validated release can become current. |
| `migrationReview` | Object/nullable | For non-initial imports only: previous catalogue ID, official mapping-source URL/document/effective date, active ADMIN reviewer/time, and one explicit old-code disposition plus rate-review decision per prior locality. Never derive this map from names or retained code. |
| `importedAt`, `importedBy` | Date/ObjectId | Actual ADMIN/system import audit. |
| `createdAt`, `updatedAt` | Date | Standard timestamps. |

Decision 19/2025/QĐ-TTg is the verified official source; the parser/importer passes current tests and an actual source import trial passed in a guarded `_test` database, which was cleaned. Separately, the operator imported the official 34-row catalogue into dev `furniture_dev` on 2026-11-02. That dev release has no configured rates/service states; production has no locality/rate rows. T048/T049 are checked under the separately approved narrow baseline exception; no historical behavioral-red result is claimed. A guarded `_test` database may also directly seed clearly `TEST_ONLY` records for downstream tests; that path is not official import. Invalid/unreachable source imports do not replace the active version; a database without an active catalogue remains unavailable for locality selection.

### `AdministrativeLocality`

| Field | Type | Rule |
|---|---|---|
| `catalogVersionId` | ObjectId → `LocalityCatalogVersion` | Required immutable source release reference. |
| `sourceLocalityCode` | String | Exact stable code copied from the verified official dataset, preserving leading zeros/format. Never generated from name. |
| `name` | String | Display name from the same source release. |
| `level` | String/enum | Only the level represented by the verified catalogue; do not infer lower administrative levels from text. |
| `createdAt` | Date | Immutable import time. |

Unique index: `{catalogVersionId: 1, sourceLocalityCode: 1}`. Checkout selects a current verified locality by source code/ID, never free-text name. A source update creates a new immutable version and explicit reviewed identity mappings; it never rewrites order/address snapshots or silently carries rates.

**Source evidence:** Decision 19/2025/QĐ-TTg, effective 2025-07-01, supplies the adopted machine-readable 34-province catalogue and official code-change rules. The Gazette PDF, download timestamp, local byte fingerprint and extraction evidence are recorded in `research.md`; parser/import code and guarded tests pass. T048/T049 are checked under the separate owner-approved baseline exception; their baseline limitation is disclosed and no historical behavioral-red result is claimed. The active 34-row catalogue currently exists in dev `furniture_dev`; no rates/service states are configured there, and production has no locality/rate rows. Production must not populate this model with placeholder/locality IDs or guessed records. Test-only synthetic records are confined to guarded `_test` and cannot be promoted as official source evidence.

## 2. Shipping rates, groups, revisions and SKU assignment

### `ShippingRate`

| Field | Type | Rule |
|---|---|---|
| `localityId` | ObjectId → `AdministrativeLocality` | One current operational rate per stable locality. |
| `baseFeeVnd` | BSON int64 | Required non-negative VND; `0` is free only when explicitly configured. |
| `isServed` | Boolean | Required explicit ADMIN decision. Missing/false means unavailable. |
| `revision` | Safe integer | Increment on every rate/service mutation; quote snapshots this revision. |
| `createdBy`, `updatedBy` | ObjectId → ADMIN User | Server-derived actor audit. |
| `createdAt`, `updatedAt` | Date | Audit timestamps. |

Unique index `{localityId: 1}`. No hard delete; turn off service. No rate constants, auto-free fallback, or fake locality fixtures in application configuration.

### `ShippingGroup`

| Field | Type | Rule |
|---|---|---|
| `code` | String | Required normalized unique code. |
| `name` | String | Required display name. |
| `description` | String | Optional description. |
| `perUnitSurchargeVnd` | BSON int64 | Required non-negative VND; explicitly configured `0` is allowed. |
| `isActive` | Boolean | Required explicit state; inactive group cannot qualify SKU for checkout. |
| `revision`, `createdBy`, `updatedBy`, timestamps | Integer/ObjectId/Date | Quote version and ADMIN audit. |

Unique index `{code: 1}`. Never hard-delete a referenced group; ADMIN may deactivate it.

### `Variant.shippingGroupId`

Optional ObjectId reference to `ShippingGroup` on the existing catalog Variant. `null`/missing means unassigned and is not checkout-eligible. ADMIN explicitly assigns a group in the existing SKU dialog. Existing SKUs remain unassigned until an ADMIN saves a selection; no migration guesses/backfills values. Public catalog DTOs do not expose the group.

Add an index usable for group-reference checks, such as `{shippingGroupId: 1, isActive: 1}`. A separate assignment revision/fence is keyed by Variant ID so changing assignment cannot silently validate against a quote made for the old group.

### `ShippingConfigFence` — proposed concurrency guard

| Field | Type | Rule |
|---|---|---|
| `_id` | String | Stable scope key for locality rate, group fee/activity, or one Variant group assignment. Scope key uses DB identity, not a guessed locality code. |
| `revision` | Safe integer | Incremented in the same transaction as the corresponding ADMIN configuration/assignment mutation. |
| `lastCheckoutOrderId` | ObjectId/nullable | Last checkout to acquire a write fence for this scope; internal concurrency field, never returned to clients. |
| `updatedAt` | Date | Mutation/fence audit time, not a fee-change signal by itself. |

ADMIN edits and checkout transactions write the same relevant fence records transactionally. Checkout checks the quote's revisions and writes a fence token; an overlapping edit is serialized/conflicted and retried against current revisions. Fence writes introduce contention for overlapping scopes and must be measured in integration tests. This is a technical proposal, not new pricing behavior.

## 3. Quote input/result (ephemeral; no order/hold)

`CheckoutQuote` is a request/response value, not an order or persisted reservation. The server resolves the current CUSTOMER cart. Input contains expected cart ID/version, recipient/contact/address and selected locality ID. Client never submits authoritative price, stock, fee, group code/surcharge, order total, role or owner ID.

Server response includes `cartVersion`, current item/price/quantity lines, D-05 fee breakdown, total, locality catalogue/rate revision, each SKU's current group ID/revision, and a canonical request/breakdown fingerprint. The quote endpoint writes no order, reservation, balance, movement or cart state. Final internal confirmation re-reads and compares all components and requires explicit review again if any component changed, even if the grand total is unchanged.

Shipping formula: `shippingFeeVnd = baseFeeVnd + Σ(line.quantity × assignedGroup.perUnitSurchargeVnd)`. Base fee is included exactly once; all group quantities contribute, including repeated/same-group lines. Compute with `bigint`, check int64 bounds, and snapshot total fee and total payable.

## 4. `Order` and immutable order-line snapshots

### `Order`

| Field | Type | Rule |
|---|---|---|
| `orderCode` | String | Server-generated unique reference. |
| `customerId` | ObjectId → User | Authenticated CUSTOMER owner; never supplied by client. |
| `idempotencyKey` | String | Required stable client request key, scoped by customer; same key binds to one request fingerprint. |
| `requestFingerprint` | String | Server-computed canonical hash of owner/cart/address/lines/confirmed quote. Same key + different fingerprint conflicts. |
| `items` | Embedded array | At least one immutable line; each has stable `_id`, `variantId`, product name, SKU, attributes, unit price, quantity, line total and frozen shipping-group snapshot `{groupCode, groupName, perUnitSurchargeVnd, quantityCharged, surchargeTotalVnd}`. |
| `shippingAddress` | Embedded object | Recipient/contact/street fields and verified source locality ID/code/name/catalog version as copied at order creation. No mutable reference is used to render history. |
| `subtotalVnd`, `shippingFeeVnd`, `totalVnd` | BSON int64 | Backend-computed snapshots; `totalVnd = subtotalVnd + shippingFeeVnd`. |
| `shippingRateSnapshot` | Embedded object | Locality identity/catalog version, base fee, summed group fee, full fee and rate/group/assignment revisions. |
| `status` | Enum | `PENDING_PAYMENT`, `CONFIRMED`, `PROCESSING`, `SHIPPING`, `COMPLETED`, `CANCELLED`; only transitions defined by the spec are allowed. |
| `createdAt`, `paymentExpiresAt` | Date | Server-created order time and exactly `createdAt + 5 minutes`; retries do not change deadline. |
| `cancelReason`, `cancelledAt` | Enum/Date | Set only on an allowed cancellation/expiry transition. |
| `statusHistory` | Embedded append-only values | Status, server time, actor/null, reason. |
| `version` | Safe integer | Compare-and-set for ADMIN transition races. |
| `createdAt`, `updatedAt` | Date | Standard timestamps. |

Indexes: unique `orderCode`; unique `{customerId: 1, idempotencyKey: 1}`; `{customerId: 1, createdAt: -1}`; `{status: 1, paymentExpiresAt: 1}` for expiry scans. No TTL on orders.

Order/payment/refund states remain separate. 007 does not implement a payment-success model/API or `PAID` mutation. A later payment feature provides the trusted transition into `CONFIRMED`; integration fixtures may construct a matching payment/order state in `_test` only.

## 5. `InventoryReservation`, `InventoryIssue`, `InventoryMovement`

### `InventoryReservation`

One reservation per order line with `{orderId, orderItemId, variantId, quantity, status, expiresAt, createdAt, updatedAt}`. Unique `{orderId: 1, orderItemId: 1}`. States: `HELD` on internal order creation; `ALLOCATED` only after the later payment feature confirms valid in-time payment; `RELEASED` on eligible cancellation/expiry; `CONSUMED` on D-06 SHIPPING issue. No TTL: expiry worker enforces business state and keeps history.

`HELD → RELEASED` decrements balance `reserved` exactly once; `ALLOCATED → CONSUMED` at SHIPPING decrements both `onHand` and `reserved` exactly once. `onHand` is unchanged by hold/release. Reservation and balance writes share a transaction with order transition and movement ledger.

### `InventoryIssue` extension

Existing independent issue draft/post flow remains unchanged. Extend issue with optional `orderId` and per-line optional `orderItemId`; a posted order-linked issue references the full order and has exactly one line per order line. Unique partial index on `orderId` prevents more than one issue for an order. D-06 creates and posts it as one transaction at ADMIN `PROCESSING → SHIPPING`; it does not open a separate draft/picker workflow. No partial order issue is allowed.

### `InventoryMovement`

Append-only movement rows include `operationKey`, variant/SKU snapshot, kind, signed `deltaOnHand`/`deltaReserved`, after-balances, `referenceType/referenceId/referenceLineId`, actor and server timestamp. For reservation: deltaOnHand `0`, deltaReserved `+q`; release: `0`, `-q`; order issue: `-q`, `-q`. Stable unique keys derive from order + immutable order-line ID for reserve/release/issue; retries never generate new keys. Per-movement and order-linked issue/stock transitions commit atomically.

## 6. Cart, ownership and transitions

The existing CUSTOMER cart remains one active document with a safe-integer `version` and one distinct line per variant, max 100. Cart add/increase checks sellable stock at that moment only; it is not a hold. Checkout revalidates all data and creates reservations in one order transaction. On success, CAS the CUSTOMER cart at the quoted version and clear all submitted lines in the same transaction. If a separate tab wins first, do not create order/hold or clear new cart changes; return a conflict and current quote.

| Entity | Transition | Atomic side effect |
|---|---|---|
| Order | `PENDING_PAYMENT → CONFIRMED` | Later payment feature only; valid verified payment before deadline. |
| Order | `PENDING_PAYMENT → CANCELLED` | Customer eligible cancel or expiry; release every `HELD` reservation once. |
| Order | `CONFIRMED → PROCESSING` | ADMIN order action; no stock delta. |
| Order | `PROCESSING → SHIPPING` | Only after trusted payment confirmation and when every line has a matching `ALLOCATED` reservation. One transaction changes status/version, posts one full-order issue, consumes every reservation, decrements both balances and writes movements. Invalid states/reservations fail without writes. |
| Order | `SHIPPING → COMPLETED` | ADMIN confirms completion; no stock delta. |
| Reservation | `HELD → ALLOCATED` | Later payment feature on verified in-time payment. |
| Reservation | `HELD → RELEASED` | Cancel/expiry; `reserved -= quantity`. |
| Reservation | `ALLOCATED → CONSUMED` | D-06 SHIPPING issue; `onHand -= quantity`, `reserved -= quantity`. |

No automatic return/restock transition is inferred after failed delivery; the order remains SHIPPING and stock is not silently reversed. A repeated request for an already-SHIPPING order is idempotent only when the single linked issue is POSTED; it never posts or consumes again. Payment expiry applies to an unpaid PENDING_PAYMENT order, not a payment-confirmed order.
