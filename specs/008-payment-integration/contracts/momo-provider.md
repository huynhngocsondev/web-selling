# MoMo Sandbox captureWallet/IPN contract gate

> Bản ghi lịch sử: adapter này đã bị gỡ ngày 06/12/2026. Hợp đồng hiện hành: [VNPAY Sandbox PAY](vnpay-provider.md).

**Scope:** new checkout only. COD remains independent. VNPAY is legacy/history only; existing VNPAY payment/event/attempt records, admin lookup and manual refund flows are retained. No MoMo refund API is used.

## Official sources supplied by owner

- One-time wallet: https://developers.momo.vn/v3/vi/docs/payment/api/wallet/onetime/
- Notification/IPN: https://developers.momo.vn/v3/vi/docs/payment/api/result-handling/notification/
- Transaction query: https://developers.momo.vn/v3/vi/docs/payment/api/result-handling/query/
- Checked 2026-11-13 using webfetch; all three current pages returned HTTP 403. Exact current canonical signature ordering, notification acknowledgement and query request/response/idempotency semantics remain unverified in this environment. MoMo settlement timestamp policy is independently settled by owner decision 2026-11-13.

## Local implementation shape (fixture-level until source verification)

- Checkout method/provider identity is `MOMO`; `requestType=captureWallet`. Server derives amount from the committed Payment/order and uses a stable persisted `PaymentAttempt.attemptId` as create `requestId` and create/IPN `orderId`; IPN binds both back to that same attempt and internal Order. Status-query `requestId` is a separate unique ID for that query; query `orderId` remains the original payment attempt's provider order ID.
- Secrets are backend-only: `MOMO_PARTNER_CODE`, `MOMO_ACCESS_KEY`, `MOMO_SECRET_KEY`. Sandbox readiness is default-off and development/test-only; `MOMO_RETURN_URL` and public HTTPS `MOMO_IPN_URL` are backend configuration. Fixed sandbox create/query endpoints are not client-controlled.
- IPN fixture shape checks `signature`, `partnerCode`, `orderId`, `requestId`, `amount`, `transId`, `resultCode`, `orderInfo`, `extraData` and signed `responseTime`. It deduplicates by partner scope/transaction identity and commits receipt, Order/Payment/Reservation/Attempt changes atomically. Owner decision 2026-11-13 uses server ingress `receivedAt` for eligibility; provider `responseTime` is audit-only. The browser Return path only resolves owner-scoped Order status.
- Timeout remains UNKNOWN/PENDING and retains the original create requestId/orderId. Recovery uses a fresh query requestId and queries the same original orderId; query success is only an observation and cannot set PAID. A later eligible IPN for that transaction can settle using its own server ingress time. No new create/retry is sent for ambiguous outcomes.
- `responseTime` is retained as signed provider audit data, not a settlement cutoff. Only an IPN with server ingress `receivedAt < paymentDueAt`, completed binding/signature verification `verifiedAt < verificationEndsAt`, and eligible order/payment/reservations may settle. This is the owner-approved MoMo policy; it is independent of provider timestamp semantics.

## Follow-up review — 2026-11-13

- Owner-specified callback expectation: MoMo sends an `application/json` POST; an accepted or duplicate notification receives an empty HTTP 204. The route enforces a 14-second processing budget (inside the 15-second provider window); processing errors/timeouts return 503 so delivery can be retried, while invalid signatures/data return 400. This application behavior is covered by `_test`, not live provider evidence.
- Owner settlement decision 2026-11-13: capture server ingress `receivedAt` before session/body parsing; only a valid signed+matching IPN with `receivedAt < paymentDueAt` and `verifiedAt < verificationEndsAt` can auto-PAID. Exact/late ingress and exact/late verification do not settle; late IPN is reconciliation. Provider `responseTime` is audit-only. Query and Return status are never settlement evidence.
- IPN binding additionally requires `orderType=momo_wallet`, `orderInfo` equal to the stored order code, `extraData` equal to the persisted attempt ID, matching partner/order/request/amount, and a transaction ID. Event dedup and settlement remain atomic. Return stays status-only.
- On create timeout or HTTP 422/resultCode 7000, the attempt remains UNKNOWN; checkout replay does not submit another create. Recovery uses a distinct query requestId and the original create orderId; query-only observation cannot become PAID. Create is not retransmitted while outcome is unknown. If an official idempotency contract later authorizes retransmission, send the exact original create payload with its original create requestId.
- Source comparison: the current official Developer pages still return HTTP 403. The official organization repository [`momo-wallet/payment/nodejs`](https://github.com/momo-wallet/payment/tree/master/nodejs) contains examples, not a maintained payment SDK/package. `MoMo.js` is a captureWallet `/v2/gateway/api/create` example whose HMAC field order aligns with the create signer here. It sends `accessKey` in JSON (now included in this app's body) and serializes `amount` as a string (the app currently emits a number, still unverified against current docs). It does not verify the response signature or implement IPN/query/recovery. The old PHP query sample signs `accessKey,orderId,partnerCode,requestId` with separate query requestId/original orderId; its requestType variable is undefined and its response signature uses a different field list from this app's normalized query response. It is useful legacy evidence for the request ID distinction only, not current v3 wire proof. `QuickPay.js` uses `payWithMethod`, `CollectionLink.js` is a different product, and AES/RSA files are unrelated demos. The official docs gate remains open.
- D-01 deadline policy is already settled: `paymentDueAt = createdAt + 15 minutes`; `verificationEndsAt = paymentDueAt + 5 minutes`, exact and fixed per order. MoMo's server-receivedAt rule is separately owner-approved; VNPAY keeps its own history decision. Current contract gate remains open for exact canonical request/response/IPN/query fields, acknowledgement and query semantics, not for the MoMo timestamp policy.

## Acceptance boundary

- Fixture tests may establish application behavior for valid/invalid signatures, partner/order/attempt/amount/result mismatch, replay, exact cutoff, late/cancelled order, timeout, query recovery and COD independence.
- A real MoMo Sandbox PASS requires credentials outside Git, verified current official contract, public HTTPS IPN registered with MoMo, a sandbox payment, matching valid IPN, and the order observed PAID from the backend. Fixtures do not close this gate.
