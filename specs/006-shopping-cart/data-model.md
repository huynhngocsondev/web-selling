# Data Model: Giỏ hàng

**Feature**: `006-shopping-cart`\
**Source requirement**: R-01, R-02, R-03, R-04\
**Status**: Proposed design for implementation; schema/index details are technical decisions.

## Entities

### Cart

One document represents either one active guest cart or one durable CUSTOMER cart. Ownership is exclusive; exactly one owner identity is active at a time.

| Field | Type | Required | Rules / meaning |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Cart identity; never accepted as authorization by itself. |
| `ownerType` | enum `GUEST` / `CUSTOMER` | Yes | Determines which owner fields/state rules apply. |
| `userId` | ObjectId (`User`) | CUSTOMER only | Set from authenticated backend principal; never from request payload. |
| `guestTokenHash` | String | GUEST only | SHA-256 of high-entropy opaque cookie token; raw token never stored. |
| `state` | enum `ACTIVE` / `MERGED` / `EXPIRED` | Yes | CUSTOMER cart is ACTIVE; guest cart transitions ACTIVE → MERGED or EXPIRED. |
| `items` | array of CartItem, max 100 distinct variant IDs | Yes, `[]` | At most one item for each `variantId`; 100-line cap is a technical resource guard, not a business stock limit. |
| `version` | safe integer | Yes, `0` | Increment once for each committed state-changing write. Normal GET, failed writes, conflicts, no-op retries and merge replays do not increment it; first system transition `ACTIVE→EXPIRED` increments once. Used for compare-and-set concurrency. |
| `expiresAt` | Date | Guest only | Active guest: createdAt/last state-changing mutation + owner-confirmed 30-day inactivity duration; config default remains 30. MERGED tombstone: proposed 24-hour cleanup window (technical retention detail). Absent on CUSTOMER cart. App checks deadline; TTL only cleans. |
| `mergedToUserId` | ObjectId (`User`) | MERGED only | Idempotency/security audit field; never returned to another user. |
| `mergedAt` | Date | MERGED only | Transition time. |
| `createdAt`, `updatedAt` | Date | Yes | Standard timestamps. |

### CartItem

| Field | Type | Required | Rules / meaning |
|---|---|---:|---|
| `variantId` | ObjectId (`Variant`) | Yes | Stable identity; one item per variant per cart. |
| `quantity` | BSON int64 / Mongoose BigInt | Yes | Positive; request/DTO uses decimal string; addition/merge must not overflow signed int64. |
| `skuSnapshot` | String | Yes | Server-captured display and recovery data; not authority if current SKU changes. |
| `productNameSnapshot` | String | Yes | Display-safe name captured when item was added. |
| `productSlugSnapshot` | String | Yes | Link hint only; current public route still decides visibility. |
| `variantAttributesSnapshot` | map of strings | Yes | Display hint for existing line when variant/catalog becomes unavailable. |
| `priceAtAddVnd` | BSON int64 / Mongoose BigInt | Yes | Server current price at add, comparison-only; never used for current subtotal or checkout. |
| `addedAt`, `updatedAt` | Date | Yes | Item lifecycle timestamps. |

Status/reason and current price/availability are derived in the DTO on each read/mutation; they are not trusted client inputs or durable stock commitments. Per owner decision 2026-10-23, those same values gate only a new line or quantity increase: current final quantity must not exceed recorded `onHand - reserved`; unknown stock rejects. Decrease/removal of existing over-stock rows and merge-preserved quantities are not clamped/rejected. The check writes no inventory record and has no reservation guarantee after it returns.

### Derived CartLine DTO state

| State | Derivation | Current price / availability presentation |
|---|---|---|
| `AVAILABLE` | Variant active; product ACTIVE; category path active; inventory count recorded; requested quantity <= available | Current unit/line price and current available quantity. |
| `INSUFFICIENT_STOCK` | Product/variant/category active and count recorded, but quantity exceeds `onHand - reserved` | Current price; selected quantity unchanged; show selected and available quantities. |
| `STOCK_NOT_INITIALIZED` | Product/variant/category active but `openingStatus=OPENING_PENDING` or no balance | Current price; availability unknown, not zero. |
| `VARIANT_INACTIVE` | Variant no longer active | No current purchasable price; status reason and stored display snapshot. |
| `PRODUCT_DISCONTINUED` | Product business status is DISCONTINUED | No current purchasable price; status reason and stored display snapshot. |
| `CATEGORY_UNAVAILABLE` | Category or any ancestor is inactive/hidden | No current price/details beyond cart-owned display snapshot; generic hidden/unavailable reason. |
| `VARIANT_MISSING` | Referenced variant was removed or cannot be resolved | No current price/availability; stored display snapshot and repair/remove action. |

The owner has decided to preserve complete lines and quantities for these states, including after guest merge; never silently delete or reduce a line. Cart display subtotal includes only currently active/public items and clearly states that unavailable rows are excluded. It is an estimate, not checkout authority.

## Relationships

- CUSTOMER cart belongs to one `User` with role CUSTOMER; unique one active cart per user.
- Guest cart belongs to one opaque browser token digest; it has no User relation until merge.
- CartItem references one `Variant`, which references one `Product`, which references one leaf `Category`; category visibility derives from its ancestor path.
- Current availability is read from the existing unique `InventoryBalance` for the variant. No Cart→InventoryBalance write relationship exists.

## Indexes and invariants (proposed)

1. Partial unique `{ userId: 1 }` where `ownerType: 'CUSTOMER'` and `state: 'ACTIVE'` — at most one durable active cart per customer.
2. Partial unique `{ guestTokenHash: 1 }` for guest documents in `ACTIVE` or retained `MERGED` state — one cart per guest token while merge retries are possible.
3. Single-field TTL `{ expiresAt: 1 }`, `expireAfterSeconds: 0` — documents with `expiresAt` are cleanup candidates only after the server-enforced deadline; CUSTOMER docs omit this field.
4. At most one embedded item per `variantId`; enforce during input normalization and transaction merge. Do not rely on unique multikey behavior to prohibit duplicate array entries inside one cart document.
5. Only a successful state-changing cart mutation or first system transition `ACTIVE→EXPIRED` increments `version`; normal GET, failed mutation, conflict and same-value/no-op do not. Every mutation requires the exact expected current version before deciding whether the item operation is a no-op; a stale version on an otherwise active owner cart always conflicts, even if the target quantity happens to equal current state.
6. Merge transaction either changes the customer cart/version and guest state/version together or changes neither. Only an `ACTIVE` and unexpired guest cart is eligible. A merge replay for the same CUSTOMER does not add quantities or increment versions; another CUSTOMER never receives or merges that guest cart.
7. No cart operation updates `InventoryBalance.onHand`, `reserved`, movement history, order or payment records.
8. Guest mutation filter requires matching active guest digest/state/version and `expiresAt > now`; CUSTOMER mutation filter requires authenticated `userId`, active state and expected version. Merge writes both source guest and target CUSTOMER documents conditionally in one transaction. Write-conflict retry re-reads both latest states.
9. If customer edit/delete commits before merge, merge incorporates the committed CUSTOMER state and then applies guest lines. Thus a CUSTOMER deletion can be followed by a guest line of that same variant being added back. If guest delete commits before merge, that guest line is excluded unless it independently remains in CUSTOMER cart. If merge commits first, an old-version CUSTOMER edit/delete returns conflict; old-token guest edit/delete is rejected as stale and never overwrites the merge output or resurrects the source cart.
10. Only a committed, state-changing guest mutation renews `expiresAt` and cookie absolute expiry. GET, validation failure, conflict, same-value PUT, repeated already-absent DELETE and replayed merge do not renew expiry. At `now >= expiresAt`, application logic treats the cart as expired regardless of TTL cleanup lag.
11. Guest inactivity duration is read from validated `GUEST_CART_INACTIVITY_DAYS`; project owner confirms 30 days and configuration default remains `30`. A different value changes the confirmed policy and requires owner approval. At `now >= expiresAt`, atomically transition `ACTIVE → EXPIRED` at most once and increment version for that state transition without renewing expiry or changing items. Tests inject a clock and do not wait 30 real days.
12. A guest token with `MERGED`/`EXPIRED` state or no document is stale. It is never reused to create another cart with the same digest, even after TTL removes a tombstone. Guest GET rotates to a fresh independent token and returns an empty cart/reset reason; a stale mutation or merge is rejected and never returns account cart data.
13. Mutation DTO includes `expectedOwner` and `expectedCartId` only as context preconditions, not authority. Backend derives the cart from the current auth session/guest token, then compares both preconditions and `version`; never query/select a cart by client cart ID. If a login/account switch changes CUSTOMER A's current cart to CUSTOMER B's cart before an in-flight request executes, the cart ID mismatch returns context conflict before modifying either cart.
14. A cart `PUT` whose target is greater than the existing line quantity is an add/increase operation. The backend checks current catalog sellability and a recorded inventory balance, then rejects target > `onHand - reserved` with stock details; absent/OPENING_PENDING balance rejects as unknown (never 0). A target <= current quantity for an existing row is a decrease and is allowed even when still over available. New lines use the same add gate. Merge is not a PUT and preserves full quantities regardless of current stock. No inventory writes occur; a stock update may race after the check and checkout must revalidate.
15. `/cart` quantity drafts exist only in frontend memory and never enter Web Storage or the database before explicit Save. The batch endpoint accepts unique existing variant IDs only, validates every target before one version-CAS update of `Cart.items`, and increments version/guest expiry at most once for a changed batch. Any invalid row, stock failure, or version/context conflict aborts the whole batch without writing. An all-no-op batch leaves version/expiry unchanged. A row DELETE is a separate atomic mutation; the UI retains other line drafts and rebases the next batch on the returned current version.

## State transitions

```text
Guest Cart:   ACTIVE --successful CUSTOMER merge--> MERGED --TTL cleanup--> removed
              ACTIVE --now >= expiresAt----------> EXPIRED (version +1 once) --TTL cleanup--> removed

Guest token:  MERGED / EXPIRED / unknown digest --GET--> clear old cookie,
              issue a new independent token and return empty cart + reset reason
              MERGED / EXPIRED / unknown digest --mutation/merge--> reject stale;
              never recreate a cart using the old digest

Customer Cart: ACTIVE --state-changing mutation---> ACTIVE (version + 1)
               ACTIVE --successful merge----------> ACTIVE (version + 1 once)
```

Merge preserves all line quantities and status reasons and is one-time. A repeated request for a `MERGED` guest token does not repeat quantity addition; it may return only the currently authenticated caller's own cart. Guest inactivity expiry is checked on every API operation even while the TTL document remains physically present.

## Validation and atomicity

- Parse input quantities as positive decimal strings and check signed BSON int64 max before converting to BigInt.
- Ignore request-provided prices, subtotals, user IDs, role, availability, product state, or merge result.
- Resolve current catalog/inventory state on the server; snapshots only render retained unavailable lines.
- Prevalidate line shape/count before mutation; use version-guarded desired-state updates for direct item writes.
- Use `mongoose.connection.transaction()` for guest→CUSTOMER merge. Every participating read/write passes the same session, operations run sequentially, and callbacks have no external side effects because the transaction helper may retry.
- Calculate VND products and sums with BigInt. Reject an overflow before writing. `STOCK_NOT_INITIALIZED` must not be represented as zero stock.
