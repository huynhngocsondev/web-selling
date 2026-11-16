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
6. **Read failure**: fail a required query in a controlled test. Verify non-success response, UI error + retry, no empty/zero summary, and no stale prior financial values shown as a successful reload.
7. **Authorization**: ADMIN succeeds; STAFF, CUSTOMER, guest, inactive account, and expired session cannot read financial DTO through direct route or API. Compare source records before/after GET to prove no mutation.
8. **Navigation**: open CASE and RETURN links to their existing detail pages, reload/back to Admin order detail, and preserve existing ADMIN route/session behavior at desktop/mobile viewports.

## Commands

From repository root:

```powershell
npm test --workspace=client
npm test --workspace=server
npm run typecheck
npm run build
npm run test:browser:admin-order-financial --workspace=server
git diff --check
```

The server test suite uses the repository's guarded integration helpers and must be configured for local loopback `rs0` `_test`; never direct integration tests to the development or demo database. The Admin browser smoke uses an isolated TEST_ONLY API stub; it validates rendered states/navigation/responsive behavior but is not backend integration evidence. Report it separately from guarded data-backed API tests.

## Expected outcomes

- All six owner-requested business cases and the three refund-source states (successful empty, incomplete history, query failure) match the specification.
- Unauthorized roles get 401/403 without financial data.
- Order snapshot, Payment, refund documents, PaymentEvent, and inventory are unchanged by the detail read.
- No actual provider transfer or refund is claimed as tested.
