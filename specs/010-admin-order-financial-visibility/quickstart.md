# Quickstart: Admin Order Financial Visibility

## Prerequisites

- Node.js version matching repository engine (`>=24 <25`), npm workspace dependencies installed.
- MongoDB local replica set `rs0` for guarded server integration tests; tests must use disposable `_test` DB only.
- Test fixtures for: COD UNPAID, COD PAID, partial and complete refunds, both refund-source types, shared/duplicate event identity, missing historical fields, and an unavailable/unauthorized role.
- Do not seed, reset, or mutate `furniture_dev`; do not use a real payment/refund provider.

## Validation scenarios

1. **Known empty**: seed valid Order + Payment and no RefundCase/ReturnRefundObligation. Admin detail returns all refund totals as zero and UI may say “Chưa có hồ sơ hoàn tiền”.
2. **COD unpaid / paid**: verify UNPAID shows “Chưa thu” and `0 ₫ đã nhận`; PAID shows the recorded receipt total and its allocated amount separately.
3. **Refund partial / complete**: use each source type and verify target/refunded/remaining totals, links and pending-attempt exclusion.
4. **Deduplication**: make two records point to the same confirmed refund event/reference; verify one real transfer is counted once. Test equal amounts with distinct event identities and ensure they remain distinct. Create ambiguous dual-source records with no shared identity and verify affected totals are “Chưa có dữ liệu”, not a double sum.
5. **Historical incomplete**: remove a required amount/event or insert inconsistent cumulative refund fields in fixture data. Verify only dependent metric(s) show “Chưa có dữ liệu”; no current catalog/fee fallback and no zero substitution.
6. **Responsive detail totals**: open Admin order detail at desktop and 360px. Verify each receivable/refund total is a label/value row, every VND amount stays on one line, total due/remaining refund remain emphasized, and the document has no horizontal overflow.
6. **Read failure**: fail a required query in a controlled test. Verify non-success response, UI error + retry, no empty/zero summary, and no stale prior financial values shown as a successful reload.
7. **Refund record list**: seed multiple CASE and RETURN obligations, including both kinds on the same order. Call `/api/admin/refunds/records` with `limit=10/20/50`, kind/status/name/date filters and multiple pages. Verify distinct `kind:id` records appear once in stable order; missing historical amounts return null rather than zero.
8. **Two tabs and query history**: open `/admin/refunds` and `/admin/refunds/returns` directly; edit draft without applying, submit, clear, change page-size/page, switch tabs, reload and use Back/Forward. Verify each tab restores its own applied filters/page and detail back links return to the correct tab.
9. **Detail workflow**: open CASE and RETURN detail destinations. Verify breakdown only uses saved line/shipping values; status-gated review/receive/inspection/refund/stock actions remain distinct. No sellable receipt before inspection, no refund above remaining balance, duplicate replay is idempotent, and no provider refund API is called.
10. **Authorization**: ADMIN succeeds; STAFF, CUSTOMER, guest, inactive account, and expired session cannot read financial DTO through direct route or API. Compare source records before/after GET to prove no mutation.
11. **Navigation/responsive**: open CASE and RETURN detail, reload/back, test keyboard tab movement and 1280/768/360px. Confirm no full-page horizontal overflow.

## Commands

From repository root:

```powershell
npm test --workspace=client
npm test --workspace=server
npm run typecheck
npm run build
npm run test:browser:admin-order-financial --workspace=server
node test/browser/payment-route-access-smoke.mjs
git diff --check
```

The server test suite uses the repository's guarded integration helpers and must be configured for local loopback `rs0` `_test`; never direct integration tests to the development or demo database. Browser smoke API responses are TEST_ONLY stubs; they validate rendered states/navigation/responsive behavior but are not backend integration evidence. Report separately from guarded data-backed API tests.

## Expected outcomes

- All six owner-requested business cases and the three refund-source states (successful empty, incomplete history, query failure) match the specification.
- Unauthorized roles get 401/403 without financial data.
- Order snapshot, Payment, refund documents, PaymentEvent, and inventory are unchanged by the detail read.
- No actual provider transfer or refund is claimed as tested.
