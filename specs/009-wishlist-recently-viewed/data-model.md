# Data Model — Wishlist and Recently Viewed Products

## Wishlist item

One account-owned record per CUSTOMER and product.

| Field | Meaning |
|---|---|
| `customerId` | Owner derived from authenticated CUSTOMER session. |
| `productId` | Product identity; card details are resolved from current public catalog. |
| `createdAt` | Time the product was added to the Wishlist; remove/re-add creates a new saved time. |

- Unique key: `(customerId, productId)`; duplicate add is idempotent.
- Wishlist rows do not expire and are not evicted by Recently Viewed limits.
- Removal by product identity is idempotent. A request cannot name another customer's owner ID.

## CUSTOMER recently viewed list

One record per CUSTOMER containing at most 20 distinct items.

| Field | Meaning |
|---|---|
| `customerId` | Unique owner from authenticated session. |
| `items[].productId` | Product opened in its detail page. |
| `items[].lastViewedAt` | Latest view time for that product. |
| `version` | Conditional update/merge concurrency token. |
| timestamps | Server audit for updates. |

- List order is descending `lastViewedAt`; a new view replaces the old timestamp for the same product and moves it to the front.
- Expiration condition is strict: keep when `lastViewedAt >= now - 30 days`; prune when older. Then cap to 20 newest distinct products.
- Use an atomic conditional update/transaction so concurrent view events and login merges cannot create duplicates or exceed the cap.
- Clearing history removes all items for that CUSTOMER only. It does not touch Wishlist, orders or cart.

## Guest recently viewed history

- Browser storage separates an active guest list from pending merge snapshots. Active guest list holds `{ productId, lastViewedAt }` entries, unique by product and subject to the same 20-item/30-day rule.
- A pending snapshot stores `{ syncAttemptId, targetCustomerId, entries, createdAt }`. `targetCustomerId` is captured from the authenticated account that began sync. Pending snapshots persist across reload/failure but are not rendered or submitted while a different account is active. Guest entries created after snapshot creation stay in the active guest list, outside the snapshot.
- On login, the client sends the matching account-bound snapshot. Server derives CUSTOMER identity from session and rejects a snapshot targeted at another account. It validates product IDs/timestamps, merges by product keeping the newer `lastViewedAt`, prunes expired entries, sorts newest-first and applies the 20-item cap.
- Server first persists a globally unique `syncAttemptId` binding to the session-derived CUSTOMER and a server-computed canonical payload fingerprint. Then account history and the attempt's `COMPLETED` result commit atomically. A replay with the same owner/attempt/fingerprint returns success and canonical account state without duplicating history; the same attempt ID with a changed payload or owner is rejected.
- The client deletes only the pending snapshot with the acknowledged syncAttemptId after a successful response whose attempt ID, target CUSTOMER and in-memory login generation match the request being processed. Logout, account change or session invalidation advances/invalidates that generation; a late response cannot delete data even if the same CUSTOMER signs in again. Failure, timeout or uncertain response retains the snapshot for that target account. New active guest entries are untouched by completion of an older attempt.
- When the bound CUSTOMER returns, process the already-pending immutable snapshot first with the same ID/target/payload. Once its matching acknowledgement arrives, if that CUSTOMER's login generation remains current, freeze remaining eligible active guest entries into a separate snapshot with a new syncAttemptId. Never combine new entries into an existing retry payload.
- If timestamp ties occur, merge preserves deterministic order: account entry first, then submitted guest list order. Owner decisions require the newer time to win; ties have no separately specified business priority.
- Logout clears account history from client memory and changes the displayed source to active guest-local history. It never copies account rows to browser storage. If CUSTOMER B logs in while an A snapshot is pending, B cannot see/merge A's snapshot; when A returns, the same attempt can be retried.

## Recently-viewed merge receipt

Durable idempotency record for login merges, separate from the product history itself.

| Field | Meaning |
|---|---|
| `customerId` | Account that began/owns the synchronization attempt, taken from the authenticated session and immutable after binding; a client owner assertion must match it. |
| `syncAttemptId` | Stable client-generated identity for one frozen guest snapshot; globally unique and never re-bound to another account. |
| `payloadFingerprint` | Canonical digest computed by the server from the validated snapshot; never accepted as client authority. |
| `status` / `committedAt` | Whether the account merge committed and when. |
| `resultVersion` | Account recent-history version returned by the successful merge. |

- Unique key: `syncAttemptId`; the record stores the owner account and server-computed payload fingerprint.
- Persist the owner binding as a pending receipt before applying the history merge. A merge error keeps the attempt pending and bound; another account cannot view, submit or rebind it. The merge request's captured targetCustomerId is only a compare-value against the session, never a source of authorization.
- A repeated attempt with the same owner/fingerprint returns recorded success and canonical account history; a changed payload/account is rejected. Keep the binding/receipt long enough to safely retry the guest snapshot during its valid 30-day window; do not store a second full copy of product history in this record.

## Product visibility

- Product cards resolve name, image and current business status from the existing catalog source; they are not price/status snapshots.
- A hidden item follows the existing public visibility policy and must not leak product details. A discontinued item that remains public may be represented as unavailable, without add-to-cart.
- A saved item never constitutes stock reservation or purchase authorization; cart/checkout revalidate current product, variant and stock rules.
