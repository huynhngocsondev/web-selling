# Research — feature 005 inventory by SKU

## Scope and authority

- **Owner-confirmed:** R-01/R-03 inventory operations by SKU; physical/held/sellable quantities remain distinct; no negative stock; every posted receipt/issue has a history; ADMIN has full warehouse access at `/admin/inventory`; STAFF uses role-level ordinary inventory operations at `/staff/inventory`, never `/admin`; Staff normal login stays `/account`; opening count is a separate physical-count voucher confirmed by ADMIN; drafts may be cancelled, posted vouchers are immutable, corrections use a linked Admin adjustment/reversal; STAFF cancels only drafts they created. There is one warehouse, no checkout reservation lifecycle in this feature, and D-01–D-04 remain unchanged.
- **Technical proposals already in project docs:** `DATABASE.md` proposes per-variant balances, int64 quantities, movement history, unique operation keys and transaction boundaries. `WORKFLOWS.md` proposes `available = onHand - reserved`, atomic posting and full-order issue once. These technical/workflow proposals do not override owner-confirmed scope; the full-order issue proposal belongs to the future order feature.
- **Current implementation evidence:** Catalog `Variant` stores unique SKU, attributes, price and `isActive`, but no inventory quantity. Public product DTOs intentionally omit stock. Server route registration has ADMIN catalog/auth endpoints but no inventory endpoint/model. Feature 004 keeps `/admin` ADMIN-only and STAFF's normal landing at `/account`.

## Decisions

### 1. Separate inventory balance from catalog Variant

**Decision:** Use one `InventoryBalance` per `variantId`; keep stock out of the catalog Variant and public catalog DTO. Store physical and held quantities; derive sellable quantity rather than persisting a second editable total.

**Rationale:** Inventory changes independently of SKU attributes, price and active status. A separate balance allows the movement ledger to preserve warehouse history while Variant remains the catalog identity.

**Alternatives considered:** Store stock directly on Variant (rejected: couples catalog edits to stock accounting and does not provide a ledger); calculate every current balance by summing all movements at read time (rejected: history scans are not suitable for routine balance lists or race-safe availability checks).

### 2. Require an explicit opening count before ordinary movements

**Decision:** Existing and newly created variants receive an `OPENING_PENDING` balance state. The UI labels pending SKUs as “Chưa ghi nhận tồn đầu kỳ” and does not present internal zero seeds as known stock. An ADMIN opening-count voucher, one per SKU, records physical count/source/date/actor; zero is a valid count. Posting establishes `onHand`, sets `reserved=0`, and changes the SKU to `OPENING_RECORDED`. Ordinary receipt/issue posting is blocked while the SKU is pending.

Opening posting is allowed only when there is no existing opening record and no prior posted movement for that SKU. It cannot overwrite a receipt, issue or adjustment. After a SKU has posted activity, stock correction uses the Admin adjustment flow instead.

**Rationale:** The current catalog contains no physical stock. This prevents a missing inventory record from being silently interpreted as actual zero and prevents a later “opening” from replacing a history that has already started.

**Alternatives considered:** Auto-fill opening quantities from catalog or sample data (rejected: no stock source exists); allow repeated opening records/reset balance (rejected: overwrites historical stock); let ordinary vouchers post before baseline (rejected: makes the first stock history ambiguous for existing products).

### 3. Treat draft, posting and cancellation as distinct business states

**Decision:** Receipts, issues, opening vouchers and adjustments use `DRAFT`, `POSTED`, `CANCELLED`. Only `POSTED` affects balances/movements. Drafts are editable/cancellable under the owner/draft role matrix; posted documents and movement records are immutable. Corrections are separate adjustments/reversals with actor, time, reason and source voucher/line. STAFF may cancel only their own draft; ADMIN may cancel any draft.

**Rationale:** This follows owner choices for draft-to-post, posted immutability and audit-preserving correction. Keeping the posted record intact makes the physical stock effect reconstructable.

**Alternatives considered:** Update/delete a posted voucher (rejected: destroys audit history); change stock at draft creation (rejected: a draft cancellation would require inventing a reversal); report cancellation without a compensating balance effect (rejected: leaves history and balance inconsistent).

### 4. Require transaction-level posting with conditional balance changes

**Decision:** One Mongoose transaction re-reads voucher state/ownership, validates every line, conditionally updates all affected balances, writes movements and changes the voucher state. Use the same session for every operation and execute operations sequentially. Any invalid line or unavailable quantity aborts the entire posting.

**Rationale:** A multi-line voucher cannot leave a balance or movement partially written. Conditional updates test current balance/state at commit time and prevent concurrent issue requests from using the same last unit.

**Alternatives considered:** Independent updates followed by best-effort compensation (rejected: process interruption can preserve partial stock); blind read-then-set (rejected: concurrent requests can overwrite a newer balance); parallel operations on one transaction session (rejected by Mongoose's transaction guidance).

### 5. Use stable line operation keys and unique opening/reversal constraints

**Decision:** Each posted line uses a stable `operationKey` derived from voucher ID and line ID; repeated post of an already-POSTED voucher returns its saved outcome without reapplying effects. Unique indexes enforce voucher code, movement key, one opening movement per SKU, and at most one full reversal per source line. Index collision handling distinguishes idempotent retry from a true duplicate/conflict.

**Rationale:** MongoDB unique indexes enforce cross-document uniqueness; application state checks are still required for permissions, voucher transition and the full balance invariant. Transaction callback retry and HTTP/client retry are separate cases.

**Alternatives considered:** Generate a new operation ID per retry (rejected: does not dedupe); use only a disabled UI button (rejected: direct or concurrent API calls bypass it); blanket-convert all duplicate-key errors to success (rejected: hides unrelated uniqueness violations).

### 6. Validate reversal against current physical and held quantity

**Decision:** A reversal is a full inverse of one source line, linked to that source, and can be posted only once. The transaction checks the current balance, not the balance at the time of the original voucher. A negative inverse must leave `onHand >= reserved`; if goods have been issued/held such that the inverse cannot be applied, reject the complete reversal. Reversing an issue increases `onHand` only after ADMIN confirms and records that the required goods are physically present/returned; otherwise reject it and use a physical-count adjustment if appropriate. Never release a hold automatically. Partial count differences are adjustments, not partial cancellation.

**Rationale:** This implements the owner instruction not to assume a posted voucher is always reversible. The owner-approved Admin adjustment path remains available without changing the original voucher.

**Alternatives considered:** Force a reversal based on original lines regardless of current stock (rejected: can create negative/overcommitted inventory); silently reverse only the remaining quantity (rejected: hides a discrepancy); restore order holds from inventory UI (rejected: Orders owns that lifecycle).

### 7. Preserve Staff account landing and isolate Staff inventory surface

**Decision:** Admin workspace routes are `/admin/inventory/**`. STAFF inventory routes are `/staff/inventory/**` in a narrow StaffInventoryLayout, with no AdminLayout/sidebar. Normal Staff login stays `/account`; a STAFF-only “Quản lý kho” entry links from AccountPage, and the Staff inventory shell links back to `/account`. `safeReturnTo` allows the Staff inventory path only for STAFF. Admin visiting a Staff path redirects to `/admin/inventory`; CUSTOMER is forbidden.

**Rationale:** Owner selected role-level warehouse permission and a separate Staff route while preserving feature 004's `/account` normal landing. Existing authorization allows only three roles and has no per-user permission-grant model; assignment remains operational/off-app.

**Alternatives considered:** Allow STAFF into `/admin` (rejected); change normal Staff login landing to the new work area (rejected: changes confirmed feature 004 policy); create a general Staff admin/workbench (rejected: out of scope).

### 8. Keep Orders/Checkout reservation behavior outside feature 005

**Decision:** `reserved` starts at zero after opening count; feature 005 does not create, extend, expire, release or consume checkout reservations and does not add an order picker. A future order feature must atomically update the same SKU balance when it holds/releases stock. Future order-linked issue must consume only that order line's hold and decrement `onHand` and `reserved` together.

**Rationale:** `REQUIREMENTS.md` defines order holds at order creation, but no order/checkout feature or API exists. This keeps the stock feature from inventing an order lifecycle.

**Alternatives considered:** Add a temporary hold/release flow here (rejected: there is no order state that owns the hold); let an independent issue consume held units (rejected: can deprive an existing order of its reserved stock).

## Verified technical references

- Local project evidence in `docs/STATUS.md`/`README.md`: MongoDB Server 8.3.11, replica set `rs0`, single node, PRIMARY verified. Tests must still use a separate `_test` database; this development topology is not high availability.
- `package-lock.json`: Mongoose 9.11.2 and MongoDB Node.js driver 7.7.0 are already locked. No dependency update is planned.
- MongoDB 8.3 Manual: [Transactions](https://www.mongodb.com/docs/v8.3/core/transactions/), [Atomicity and Transactions](https://www.mongodb.com/docs/v8.3/core/write-operations-atomicity/), [Production Considerations](https://www.mongodb.com/docs/v8.3/core/transactions-production-consideration/), [Unique Indexes](https://www.mongodb.com/docs/v8.3/core/index-unique/), [Partial Indexes](https://www.mongodb.com/docs/v8.3/core/index-partial/) and [8.3 Release Notes](https://www.mongodb.com/docs/v8.3/release-notes/8.3/). Multi-document consistency requires a transaction; conditional filters/$inc protect concurrent single-document updates; standalone servers do not support transactions; production guidance notes transaction duration/write-conflict constraints.
- Mongoose 9.11.2 official [Transactions guide](https://mongoosejs.com/docs/transactions.html): `Connection#transaction()` wraps driver transactions and Mongoose rollback tracking; each operation must share the session; parallel operations in one transaction are unsupported.
- Frontend design skill was loaded. Reuse current tokens, shared shadcn controls and Lucide; no UI dependency is planned.
