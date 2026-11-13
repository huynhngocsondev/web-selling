# Inventory API Contract — feature 005

This is the API contract for feature 005, including list query behavior. It reuses existing session, CSRF and JSON error conventions. ADMIN and STAFF have separate route prefixes; no order, checkout, reservation, payment or public-catalog endpoint is added by this feature.

## Shared conventions

- JSON errors use `{ "error": { "code": "...", "message": "..." } }`.
- IDs are string ObjectIds. Quantities are validated int64 decimal strings. Opening count accepts zero; normal receipt/issue and adjustment magnitudes are positive.
- Every voucher DTO includes an integer `version` revision. `PATCH` and draft-cancel requests MUST include the `version` from the currently loaded voucher; the server checks it with the DRAFT state inside the transaction, advances it on a successful mutation, and returns `409` when it is stale. A successful post also advances the version.
- The backend derives the actor from the session. Mutations require the existing CSRF header; client-sent `createdBy`, posted state or balance fields are ignored/rejected.
- Admin prefix `/api/admin/inventory/**` requires active ADMIN. Staff prefix `/api/staff/inventory/**` requires active STAFF. A Staff request to `/api/admin/**` remains 403. Staff draft reads/mutations require `createdBy` to match; ADMIN may access any draft.
- `401` unauthenticated; `403` role/ownership/CSRF; `400` invalid payload/filter; `404` unknown SKU/voucher; `409` stale state, insufficient available quantity, duplicate opening/reversal or concurrent conflict; `503` required inventory indexes/transaction topology unavailable.
- No stock is included in `/api/catalog/**` responses. No endpoint creates, expires, releases or consumes order reservations.
- Inventory list endpoints accept optional `limit=10|20|50`; an invalid value returns 400 and omitting it preserves the existing 12-row default. Filtering, counts, page clamping and ownership checks apply before pagination.

## Balance lookup and history

### `GET /api/{admin|staff}/inventory/balances`

Query: `q` (SKU, product name or product code; case- and Vietnamese-diacritic-insensitive), `openingStatus=OPENING_PENDING|OPENING_RECORDED`, `variantActive=true|false`, `page` (one-based, default 1), and optional `limit`. Results are filtered/count/paginated at the server, stably sorted by SKU then ID, and clamp a stale page to the last valid result or page 1 when empty.

```json
{
  "items": [
    {
      "variantId": "<variant-id>",
      "sku": "SOF-MIL-VAI-XAM",
      "productName": "Sofa Milano",
      "attributes": { "material": "Vải", "color": "Xám" },
      "variantActive": true,
      "openingStatus": "OPENING_RECORDED",
      "onHand": "10",
      "reserved": "2",
      "available": "8"
    }
  ],
  "page": 1,
  "pageSize": 12,
  "totalItems": 1,
  "totalPages": 1
}
```

For `OPENING_PENDING`, the DTO returns `openingStatus` and null/unavailable physical, held and sellable quantities; the internal zero seed is not displayed as a physical count. Once initialized, `available` is `onHand - reserved` and is not client-editable.

### `GET /api/{admin|staff}/inventory/movements`

Query: `sku` (SKU, product name or product code; case- and Vietnamese-diacritic-insensitive), `kind`, `from`, `to` (`YYYY-MM-DD`, inclusive calendar days), `page` (one-based, default 1), and optional `limit`. Only committed movements are returned. Staff can read all posted movements; drafts are not movements. Filtering/count/pagination are server-side with stable newest-first ordering and page clamping.

```json
{
  "items": [
    {
      "id": "<movement-id>",
      "sku": "SOF-MIL-VAI-XAM",
      "kind": "RECEIPT",
      "deltaOnHand": "5",
      "deltaReserved": "0",
      "onHandAfter": "15",
      "reservedAfter": "2",
      "voucherId": "<voucher-id>",
      "voucherLineId": "<line-id>",
      "actor": { "id": "<user-id>", "displayName": "Nhân viên kho" },
      "createdAt": "2026-10-20T10:00:00.000Z",
      "reason": null
    }
  ],
  "page": 1,
  "pageSize": 12,
  "totalItems": 1,
  "totalPages": 1
}
```

## Ordinary receipts

Equivalent routes exist under `/api/admin/inventory/receipts` and `/api/staff/inventory/receipts`.

- `GET /receipts`: filter by `q` (receipt code/SKU), `status`, inclusive `from`/`to` date range on `receivedAt`, `page`, and optional `limit`. ADMIN sees all; STAFF sees all posted vouchers plus their own drafts. Search/filter/count/pagination are server-side; results sort by date then ID and clamp stale pages.
- `GET /receipts/{receiptId}`: detail and line snapshots; a Staff user cannot read another Staff member’s draft.
- `POST /receipts`: create a `DRAFT` ordinary receipt with one or more `{variantId, quantity, note?}` lines. The backend resolves each SKU snapshot.
- `PATCH /receipts/{receiptId}`: edit a `DRAFT` only; Staff must own it, Admin may edit any draft. Include the loaded voucher `version`; stale state/version returns 409. No balance/movement changes.
- `POST /receipts/{receiptId}/post`: post once after opening initialization. Staff may post their own draft; Admin may post any. In one transaction, increase `onHand`, preserve `reserved` (`deltaReserved=0`) and write one movement per line.
- `POST /receipts/{receiptId}/cancel`: cancel a DRAFT only; Staff may cancel only their own draft, Admin may cancel any. Include the loaded voucher `version`; a posted receipt is immutable and stale state/version returns 409.

Sequential retry or concurrent duplicate `POST` requests for the same voucher return the same stored POSTED result; the concurrent loser re-reads the committed voucher and does not return a second stock effect or movement. Two distinct vouchers have distinct operation keys and, if each passes its own current balance/state guard, each commits its own movement and stock effect. A cancelled voucher cannot post (409).

## Opening-count vouchers — ADMIN only

- `GET /api/admin/inventory/opening-balances`: opening-count list and status; supports `q` (voucher code/SKU), inclusive `from`/`to` date range on count date, `page` and optional `limit`, server-paginated with stable order and stale-page clamping.
- `POST /api/admin/inventory/opening-balances`: create a DRAFT physical-count voucher with distinct SKU lines; each line allows quantity zero and carries count source/note. There is no supplier or unit-cost field.
- `PATCH /api/admin/inventory/opening-balances/{voucherId}`: edit a DRAFT only and include the loaded voucher `version`; stale state/version returns 409.
- `POST /api/admin/inventory/opening-balances/{voucherId}/post`: initialize each SKU exactly once, set `onHand` to the physical count and `reserved` to zero, mark opening state `OPENING_RECORDED` and write an opening movement in the same transaction. Reject any SKU with a prior opening or other posted movement; do not overwrite.
- `POST /api/admin/inventory/opening-balances/{voucherId}/cancel`: cancel a DRAFT only and include the loaded voucher `version`; stale state/version returns 409.

An opening count is not an ordinary supplier receipt. A duplicate opening key/index and a transaction state check protect both repeated and concurrent attempts. When distinct opening vouchers race on the same SKU, exactly one may become POSTED; the other remains DRAFT with a conflict, and only one opening movement is committed.

If opening initialization races an ordinary receipt while the balance is `OPENING_PENDING`, the ordinary receipt may post only after the opening baseline is recorded. A receipt that validates while the balance is pending remains DRAFT and returns the documented conflict; one that validates after the opening transaction commits may post as a separate later movement. Neither serialization outcome may overwrite the opening count, duplicate a movement or expose partial writes. The race does not change the one-opening-per-SKU rule.

## Ordinary issues

Equivalent routes exist under `/api/admin/inventory/issues` and `/api/staff/inventory/issues`.

- `GET /issues`, `GET /issues/{issueId}`: lists and detail; list supports issue code/SKU, status, inclusive `from`/`to` date range on `issuedAt`, page and optional `limit`. STAFF sees posted issues and its own drafts. Results are server-paginated with stable order and stale-page clamping.
- `POST /issues`: create a DRAFT with positive `{variantId, quantity, note?}` lines. Feature 005 supports independent issues only; it does not accept or select an order.
- `PATCH /issues/{issueId}`: edit a DRAFT only; Staff must own it. Include the loaded voucher `version`; stale state/version returns 409.
- `POST /issues/{issueId}/post`: post once if every SKU is initialized and has `onHand - reserved >= quantity`. Decrease `onHand`, leave `reserved` unchanged (`deltaReserved=0`), and write movements atomically.
- `POST /issues/{issueId}/cancel`: cancel a DRAFT only; Staff may cancel its own draft, Admin any draft. Include the loaded voucher `version`; stale state/version returns 409.

## Opening-stock corrections and reversals — ADMIN only

- `GET /api/admin/inventory/adjustments`: list with `q` (adjustment code/SKU), `kind=COUNT_ADJUSTMENT|REVERSAL`, `status`, inclusive `from`/`to` date range on creation date, `page` and optional `limit`; server-paginated newest first with ID tie-breaker and stale-page clamping.
- `POST /api/admin/inventory/adjustments`: create a DRAFT with reason, positive magnitude lines, direction `INCREASE|DECREASE`, and optional source voucher/line reference. A reversal line sourced from an ISSUE must include `physicalGoodsConfirmed=true`, an explicit ADMIN attestation that the goods are still physically present/returned.
- `PATCH /api/admin/inventory/adjustments/{adjustmentId}`: edit a DRAFT only and include the loaded voucher `version`; stale state/version returns 409.
- `POST /api/admin/inventory/adjustments/{adjustmentId}/post`: post once. Negative changes must fit current available stock and keep `reserved <= onHand`; positive changes require a reason. Ordinary adjustments and reversals preserve `reserved` (`deltaReserved=0`). A reversal references a posted source line and can be applied only once; reversing an ISSUE requires its per-line physical-goods confirmation, and reversing a RECEIPT must pass the current available-stock guard.
- `POST /api/admin/inventory/adjustments/{adjustmentId}/cancel`: cancel a DRAFT only and include the loaded voucher `version`; stale state/version returns 409.

If a reversal would cross the current available quantity or lacks its required physical-goods confirmation, return 409 without changing the source voucher, balance or movement. ADMIN may separately reconcile after physical count; the API never auto-releases an order reservation.

## Transaction and idempotency guarantees

Posting revalidates voucher state and role/ownership, applies all line balance changes, inserts all movement entries and changes the voucher to POSTED within one MongoDB transaction. Every operation receives the transaction session. Any line/state/stock failure aborts all writes. Stable operation keys derive from voucher ID and line ID; a unique index and posted-state check prevent a duplicate client request from applying stock twice. Conflict errors do not return a success-shaped DTO.
