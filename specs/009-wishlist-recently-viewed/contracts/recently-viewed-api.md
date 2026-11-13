# Recently Viewed Contract (planned)

## Guest browser behavior

- A successful public product-detail load records `{ productId, lastViewedAt }` in the guest browser history.
- Reopening a product updates its timestamp and moves it to the front without a duplicate.
- Prune entries older than 30 days, then retain the 20 newest distinct products.
- Clear-history removes only guest history. Browser-storage failure must not report that history was durably saved.

## CUSTOMER account behavior

- Authenticated CUSTOMER reads account history, records a successful product-detail view, removes an entry or clears the account list. The server derives the account owner from session.
- Account list is newest-first, unique by product and limited to 20 entries within the inclusive 30-day window.
- `POST /api/customer/recently-viewed/merge` accepts `{ syncAttemptId, targetCustomerId, items }`; `targetCustomerId` is only a compare-value, not an authorization input, and there is no client-authored payload fingerprint. Server derives CUSTOMER from the session and requires the assertion to match, preventing a request created for A but arriving under B's session from being rebound. On first receipt, server durably binds the globally unique `syncAttemptId` to that account and a canonical server-computed payload fingerprint before applying the merge. The server validates items, merges by product using the newer timestamp, prunes the 30-day window, applies the 20-entry cap and returns canonical account history plus server-derived `syncAttemptId` and `targetCustomerId` as acknowledgement identity.
- A pending owner binding remains after merge failure/timeout. A replay is idempotent for the same authenticated account, attempt ID and payload; after server commit/lost response it returns success without another merge effect. Reusing the ID with a different payload or another account is rejected without writes.
- The browser partitions guest state into active unassigned entries and account-bound pending snapshots. Beginning a sync freezes a snapshot and tags it with the authenticated target account. New guest views remain active and outside it. On success the client clears only when response `syncAttemptId` and server-derived response `targetCustomerId` match the snapshot, and the in-memory login generation that started processing is still current. Logout, account change or session invalidation invalidates the generation, so a late response cannot clear data even if the original CUSTOMER has logged in again. Ordinary refresh of the same authenticated identity does not itself create a new login generation. Failure/timeout retains that snapshot for retry by the same account across reloads.
- On return, retry the older pending snapshot first with its exact ID, target and payload. After matching success, if the same target CUSTOMER login generation remains active, create a distinct snapshot/new attempt for remaining eligible active guest entries. Do not append them to the old payload; if the account changes before acknowledgement, retain the snapshot for its owner and do not start a follow-up attempt.
- When B logs in while A has a pending attempt, B must neither see nor submit A's snapshot; the server rejects the attempt if B calls it. B may merge only active unassigned guest entries. When A returns, A retries the original syncAttemptId and exact payload. Account history is never cached into guest state and is cleared from client memory on logout.
- Querying/removing/clearing account history cannot access or modify another account's data. Return from logout/account switch must not show the previous account's history as guest history.
- Query fields and response envelopes follow existing server/client contracts; timestamps are UTC instants. Client-supplied guest times are validated and clamped if in the future because they are ordering metadata, not business/financial evidence.

Recently Viewed reads and writes never settle payment, alter cart, reserve stock or create an order.
