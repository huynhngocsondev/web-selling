# Data Model — feature 005 inventory by SKU

## Scope and persistence conventions

Feature 005 adds inventory persistence around the existing catalog `Variant`. It does not add an Order, Payment, Checkout, reservation lifecycle, warehouse location, supplier, purchase-order or cost-accounting entity. This feature uses integer quantities stored as BSON int64/Mongoose BigInt and exposes decimal strings in JSON. All timestamps are UTC. Posted voucher/movement records are immutable; drafts use update timestamps.

## Existing entity

### `Variant` (existing feature 003)

Existing catalog source of identity: `_id`, unique `sku`, `productId`, `attributes`, `priceVnd`, `isActive`. Inventory references `variantId`, not mutable product text. Voucher/movement documents keep `skuSnapshot` for history if the catalog SKU changes. Do not add stock to the public catalog DTO.

## Proposed inventory entities

### `InventoryBalance` — one per variant

| Field | Type | Required / rule | Meaning |
|---|---|---|---|
| `variantId` | ObjectId → Variant | required, unique | SKU whose stock is tracked. |
| `onHand` | BSON Long | required, nonnegative; internal seed `0` | Physical quantity. Pending seed is not presented as a verified count. |
| `reserved` | BSON Long | required, nonnegative, `<= onHand` | Quantity held for orders; starts at 0 and is not mutated by feature 005. |
| `openingStatus` | enum | required: `OPENING_PENDING` or `OPENING_RECORDED` | Whether an ADMIN opening-count voucher has established the baseline. |
| `createdAt`, `updatedAt` | UTC Date | required | Balance timestamps. |

`available = onHand - reserved` is derived, never stored as a second writable number. While `openingStatus=OPENING_PENDING`, the API returns an opening-pending state rather than presenting internal zeros as physical/sellable stock. Existing Variants are backfilled as OPENING_PENDING; new Variants receive an OPENING_PENDING balance in the same transaction as Variant creation. Ordinary receipt/issue postings require an OPENING_RECORDED baseline.

### `InventoryReceipt` — ordinary or opening-count voucher

| Field | Type | Required / rule | Meaning |
|---|---|---|---|
| `receiptCode` | String | required, unique | Server-generated reference. |
| `kind` | enum | required: `RECEIPT` or `OPENING_BALANCE` | Separates inbound stock from the baseline count. |
| `status` | enum | required: `DRAFT`, `POSTED`, `CANCELLED` | Only POSTED changes a balance. |
| `receivedAt` | UTC Date | required | Business date; for opening, count date. |
| `createdBy` | ObjectId → User | required | Draft owner. |
| `postedBy`, `postedAt` | ObjectId/UTC Date | required when POSTED | Server-confirmed posting actor and time. |
| `cancelledBy`, `cancelledAt`, `cancelReason` | ObjectId/UTC Date/String | required when CANCELLED | Draft-cancellation audit. |
| `lines` | Array | non-empty | Each line `{_id, variantId, skuSnapshot, quantity, note?}`. Ordinary receipt quantity > 0; opening count quantity >= 0. |
| `createdAt`, `updatedAt` | UTC Date | required | Mutable-draft timestamps; no update after posting. |

Opening count lines record physical count source/note, count date and actor through voucher/line metadata. One opening movement per SKU is allowed. If the SKU has any previously posted movement, an opening voucher is rejected rather than resetting `onHand`. A multi-line opening voucher posts atomically and cannot repeat a SKU within the same voucher.

### `InventoryIssue` — independent issue voucher

Fields parallel to `InventoryReceipt`: unique `issueCode`, `status`, `issuedAt`, `createdBy`, posting/cancel actor and timestamps, note, and non-empty lines `{_id, variantId, skuSnapshot, quantity}` where quantity > 0. There is no `orderId` or order selector in feature 005 because order records do not exist. A future order feature may extend the reference after defining its order-line/hold contract.

### `InventoryAdjustment` — count correction or reversal

| Field | Type | Required / rule | Meaning |
|---|---|---|---|
| `adjustmentCode` | String | required, unique | Server-generated identifier. |
| `kind` | enum | required: `COUNT_ADJUSTMENT` or `REVERSAL` | Physical-count correction or exact inverse of a source line. |
| `status` | enum | required: `DRAFT`, `POSTED`, `CANCELLED` | Only POSTED changes balance. |
| `reason` | String | required | Admin explanation. |
| `sourceVoucherId`, `sourceLineId` | ObjectId | required for REVERSAL | Exact posted voucher line being reversed. |
| `createdBy`, `postedBy`, `postedAt` | ObjectId/UTC Date | required by lifecycle | ADMIN actor and time. |
| `lines` | Array | non-empty | Stable line ID, variant ID/SKU snapshot, positive magnitude, direction `INCREASE`/`DECREASE`, and `physicalGoodsConfirmed` for an issue reversal. |
| `createdAt`, `updatedAt` | UTC Date | required | Draft timestamps; immutable after posting. |

Only ADMIN creates/posts adjustments and reversals. A reversal is full and unique per source line. Its inverse delta is checked against the current balance; negative change requires `onHand - reserved >= quantity`. Reversing an issue requires the Admin to attest the goods are physically present/returned using `physicalGoodsConfirmed=true`. If either condition fails, reject the full reversal and require a separate Admin count adjustment rather than forcing stock or releasing a hold.

### `InventoryMovement` — append-only ledger

| Field | Type | Required / rule | Meaning |
|---|---|---|---|
| `operationKey` | String | required, unique | Stable key derived from voucher ID and immutable line ID; opening key is unique per SKU. |
| `variantId` | ObjectId → Variant | required | SKU affected. |
| `skuSnapshot` | String | required | SKU at posting time. |
| `kind` | enum | required | `OPENING_BALANCE`, `RECEIPT`, `ISSUE`, `ADJUSTMENT`, `REVERSAL`. |
| `deltaOnHand`, `deltaReserved` | BSON Long | required | Signed deltas; feature 005 writes `deltaReserved=0`. |
| `onHandAfter`, `reservedAfter` | BSON Long | required | Balance after the movement. |
| `referenceType`, `referenceId`, `referenceLineId` | enum/ObjectId | required | Voucher and exact source line. |
| `actorId` | ObjectId → User | required | Authenticated posting actor. |
| `reason` | String | conditional | Required for adjustment/reversal; normal receipt/issue uses optional note. |
| `createdAt` | UTC Date | required | Server posting time; immutable. |

## Relationships and index proposals

- `Variant 1 — 1 InventoryBalance`; `Variant 1 — many InventoryMovement`.
- Receipt, issue and adjustment vouchers embed lines. Each posted line creates one movement referencing the voucher and line IDs.
- No `InventoryReservation` collection, reservation APIs or checkout job is created in feature 005. The `reserved` balance is a future integration point, not a new warehouse action.
- Proposed indexes: unique `InventoryBalance.variantId`; unique receipt/issue/adjustment code; unique movement `operationKey`; partial unique movement `{variantId, kind}` where `kind=OPENING_BALANCE`; unique reversal source voucher/line; query indexes by variant/date, voucher status/date, and movement type/date.
- Opening-once enforcement combines the partial unique index with an in-transaction check for any prior posted movement. New/legacy balances are initialized idempotently to `OPENING_PENDING`; migrations do not infer physical stock. Ordinary receipt, issue, adjustment and reversal movements use `deltaReserved=0`; only opening initialization sets the starting `reserved=0`.

## State transitions and invariants

| Entity | Allowed transition | Effect |
|---|---|---|
| Receipt / issue / adjustment | `DRAFT → POSTED` or `DRAFT → CANCELLED` | Draft and cancelled states have no stock effect. |
| Posted voucher / movement | No edit/delete/cancel | Correction creates a new linked adjustment/reversal. |
| Balance opening state | `OPENING_PENDING → OPENING_RECORDED` only via opening post | Opening sets physical count and `reserved=0` exactly once. |

In every committed state, `onHand >= 0`, `reserved >= 0`, `reserved <= onHand`, and available quantity is derived. Receipt increases `onHand`; independent issue decreases it only from available stock; normal inventory mutations never change `reserved`. Balance, voucher state and movement rows commit or roll back together.
