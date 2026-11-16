# Contract: Admin Order Financial Read

## Existing endpoint

`GET /api/admin/orders/:orderId`

The endpoint remains the existing Admin order-detail read. It gains a detail-only financial projection; `GET /api/admin/orders` list behavior is unchanged.

## Authorization and cache

- Requires an active authenticated session with role `ADMIN`.
- Backend router remains protected by `requireAuth` + `requireRole('ADMIN')`; client route remains under `RequireAuth` + `RequireRole(ADMIN)` and `AdminLayout`.
- No `CUSTOMER` or `STAFF` financial read is introduced. Direct URL/API access gets existing 401/403 semantics and no order/financial payload.
- Preserve `Cache-Control: no-store` for Admin order reads.
- GET only; no CSRF-protected mutation is added.

## Successful response

Existing order fields remain. A detail-only projection can be represented as:

```json
{
  "order": {
    "id": "<order-id>",
    "subtotalVnd": "1200000",
    "shippingFeeVnd": "100000",
    "totalVnd": "1300000",
    "paymentSummary": {
      "id": "<payment-id>",
      "method": "COD",
      "status": "UNPAID",
      "amountDueVnd": "1300000",
      "verifiedReceivedAmountVnd": "0",
      "receipts": []
    },
    "refundSummary": {
      "dataState": "NONE",
      "targetAmountVnd": "0",
      "refundedAmountVnd": "0",
      "remainingAmountVnd": "0",
      "records": []
    }
  }
}
```

The example demonstrates the known COD-unpaid and refund-empty states only. VND values are decimal integer strings. Optional historical values are represented as null/missing per the existing DTO compatibility policy and render “Chưa có dữ liệu”; clients must not coerce null to zero.

Refund records include a discriminator and stable source ID so the client links `CASE` to `/admin/refunds/:refundCaseId` and `RETURN` to `/admin/refunds/returns/:returnRequestId`. Existing Payment detail link remains `/admin/payments/:paymentId`.

## Read states

| Backend/source condition | Response | UI behavior |
|---|---|---|
| Both refund source queries succeed and no related records | `refundSummary.dataState=NONE`, totals all `"0"`, empty records | Show three `0 ₫` totals and optional “Chưa có hồ sơ hoàn tiền”. |
| A financial source field/record is incomplete or cross-source overlap is ambiguous | Successful response with affected metric(s) null / `dataState=INCOMPLETE`; retain valid independent fields and record links | Show “Chưa có dữ liệu” only for metrics that cannot be computed. |
| Required Mongo read fails | Non-2xx existing API error envelope; no fabricated successful empty financial DTO | Detail displays error alert and retry. Do not show a previous response as current successful data. |
| No Payment record | Payment summary unavailable; do not infer COD from Order status | Display “Chưa có dữ liệu” for method/status/received; snapshot receivable can remain available. |
| COD Payment `UNPAID` and no collection | Existing method/status + received amount `"0"` | Display COD, “Chưa thu”, and `0 ₫ đã nhận`. |

## Mutation and privacy constraints

- The GET must not create, update, reconcile, settle, refund, release stock, or alter the Order/Payment/refund records.
- Do not return unrelated customer records; all refund/payment queries are scoped by order/payment and their explicit references.
- Demo/simulator markers are retained in the DTO and rendered with existing “Dữ liệu mẫu — mô phỏng” / “Thanh toán mô phỏng — không dùng tiền thật” labels.
- Error details must not expose raw provider payloads, secrets, or database internals.
