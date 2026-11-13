# Historical implementation plan — trước COD/VNPAY/returns

Tài liệu lưu lịch sử và thay đổi trước đó; kế hoạch có hiệu lực tại `plan.md`.

**Branch**: `008-payment-integration` | **Date**: 2026-11-02 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification `specs/008-payment-integration/spec.md` (Ready for planning)

**Plan status**: Ready for task breakdown with provider-specific implementation gates G-MOMO-01 and G-BANK-01.

## Summary

Nối customer-confirmed full-cart quote với order/reservation transaction 007; trong cùng transaction tạo Payment summary/initial attempt intent, rồi thực hiện provider handoff sau commit và ngoài database transaction. Backend xác minh MoMo sandbox hoặc bank-feed receipts; không dùng browser return làm bằng chứng. Tách attempts, verified receipts, reconciliation và refund audit khỏi Order; dùng transaction/CAS để xác nhận/expiry/cancel và cập nhật reservations tối đa một lần. ADMIN xử lý bank exceptions/refunds; bank receipts có thể được ADMIN cộng thủ công theo PD-05, với surplus theo dõi hoàn một phần thủ công. Provider-neutral contracts được lập trước; chưa chọn bank-feed provider và chưa chốt MoMo adapter cụ thể vì tài liệu MoMo Developers hiện trả 403.

## Technical Context

**Language/Version**: TypeScript 6.0.x; Node.js 24.x (repo engine `>=24 <25`; local verification environment recorded as Node 24.14.1).

**Primary Dependencies**: Tái sử dụng React 19, React Router 8.4, Express 5, Mongoose 9, các shared client/auth/cart/order components hiện có. Chưa đề xuất payment SDK mới; dùng dependency/provider SDK chỉ sau khi tài liệu chính thức, Node compatibility, release/version và license được kiểm chứng.

**Storage**: MongoDB 8.3.x hiện hành theo repo status; yêu cầu writable `rs0` transaction cho mọi state transition order/payment/reservation/receipt. Test chỉ dùng guarded disposable `_test` database, không dùng `furniture_dev` hay production.

**Testing**: Node built-in test runner hiện có, checkout integration runner/guard `_test`, React client unit tests, isolated browser/API smoke. Provider mocks, SePay Test Mode (nếu được chọn/đăng ký) và MoMo sandbox phải được ghi nhận thành các mức bằng chứng riêng; không coi mock hoặc sandbox là production verification.

**Target Platform**: Web app hiện có: Node API, MongoDB replica set và React storefront/Admin UI.

**Project Type**: Monorepo web client + backend API.

**Performance Goals**: Chưa có SLO throughput/latency được owner chốt. Inbound feed/callback phải được xác thực, ghi receipt/event bền vững và phản hồi trong timeout chính thức của provider; phần xử lý nghiệp vụ chạy ngắn, không giữ MongoDB transaction trong lúc gọi provider. `paymentDueAt = createdAt + 15 phút`; `verificationEndsAt = paymentDueAt + 5 phút` chính xác. Persist cả hai deadline khi tạo order; không cấu hình grace theo order hoặc tính lại theo cấu hình mới. Provider retry window không làm đổi hai deadline.

**Constraints**:
- Giữ D-03–D-06, 008-PD-01–PD-05 và Q-05 checkout CUSTOMER/full-cart; áp dụng D-01/D-02 cập nhật ngày 2026-11-02. Điều kiện xác nhận gồm trustworthy `receivedAt < paymentDueAt`, `verifiedAt < verificationEndsAt`, matching/reconciliation, order/reservation còn hợp lệ và transaction nguyên tử. Từ paymentDueAt không charge/retry/đổi phương thức; tại/sau verificationEndsAt order chưa xác nhận bị hủy/release một lần. `deadlinePolicyVersion` thiếu nghĩa là legacy 007: dùng nguyên `paymentExpiresAt` và reservation deadline đã lưu, không backfill/recompute. Chỉ order mới tạo theo `008_V1` mới có hai deadline 15+5 và reservation hết hạn tại `verificationEndsAt`. Không dùng notification/verification time để giả lập receivedAt hoặc backdate evidence.
- Tái sử dụng `createInternalOrder`, quote/config fence, cart CAS, reservation/expiry/cancel services 007. Không tạo order/hold lifecycle thứ hai.
- Không gọi MoMo/bank feed trong transaction database; không tin redirect/frontend status; không retry charge khi attempt cũ chưa có failure xác định.
- Không lưu tiền bằng floating point; VND/quantities dùng BigInt/int64 ở domain và decimal strings trong JSON.
- MoMo provider contract chưa xác minh trực tiếp được: official documentation URLs trả HTTP 403. Không suy diễn chữ ký/field/status/request behavior; provider adapter bị gate đến khi có source access.
- Bank-feed vendor chưa được chọn. Không đăng ký tài khoản, liên kết ngân hàng, cam kết phí hoặc dùng credentials; lựa chọn vendor/account plan cần owner approval.
- Shipping rate hiện chưa cấu hình trong `furniture_dev`; live checkout nơi đó hiện phải fail closed. Integration tests dùng TEST_ONLY locality/rates trong `_test`.

**Scale/Scope**: Một storefront, CUSTOMER checkout và status, ADMIN payment reconciliation/refund workspaces; một order/payment method; multiple verified bank receipts được lưu riêng và chỉ ADMIN cộng thủ công; MoMo sandbox only. Không thêm COD, production MoMo, carrier integration, automatic refund, partial refund ngoài surplus của overpayment, hoặc nhiều warehouse.

## Constitution Check

### Before Phase 0

| Principle | Gate | Result |
|---|---|---|
| I. Source and decision integrity | Owner PD-01–PD-05 and D-01–D-06 traced separately from technical proposals; no provider chosen implicitly. | PASS |
| II. Backend authority | Quote, paid state, order ownership, amount and role decisions are server-authoritative; frontend redirect is display-only. | PASS |
| III. Inventory/payment consistency | Idempotent receipts/attempts; order, payment, reservation and movements use conditional transactional updates; late money never reopens/re-reserves. | PASS |
| IV. Feature traceability | Plan artifacts map to R-01/R-05–R-10, PD-01–PD-05, D-01–D-06 and 007 service boundaries. | PASS |
| V. Verification/reporting | Test-first baseline required for new code; all database tests guarded `_test`; provider mock/sandbox/production evidence distinguished. | PASS |

No implementation, credentials, provider registration, or database write is part of this plan. Bank-feed source and MoMo technical contract are explicit implementation gates, not unapproved business decisions.

### After Phase 1 design

| Principle | Result | Evidence in this plan |
|---|---|---|
| I. Source and decision integrity | PASS | Provider choice and exact provider payloads are not invented; PD/D decisions are quoted and traced. |
| II. Backend authority | PASS | Contracts reject client-supplied amount/status and treat provider/feed verification as authority. |
| III. Inventory/payment consistency | PASS | State model uses unique receipt claims, idempotency, expiry/cancel CAS, atomic reserve allocation/release and no provider call in transaction. |
| IV. Feature traceability | PASS | Requirements and scenarios map to R-xx, PD-xx and D-01–D-06. |
| V. Verification/reporting | PASS | Quickstart distinguishes `_test`, stubs, sandbox and production; no tests or live provider calls are claimed in the planning task. |

**Outstanding implementation gates**:
- **G-MOMO-01**: obtain provider-approved access to current official MoMo sandbox documentation and verify create-payment, signature, notify/IPN, query, transaction-ID scope, provider idempotency/query recovery, timeout/retry, terminal `CANCELLED`/failure semantics, and the authoritative actual-payment timestamp (`paidAt`/equivalent), timezone, precision and provenance before implementing the adapter. Confirm whether the verified contract can support trustworthy `receivedAt < paymentDueAt`; `notificationReceivedAt`/`verifiedAt` cannot substitute. If no trustworthy paid-time field exists, the provider result stays unconfirmed/reconciliation-only. The official documentation URLs attempted on 2026-11-02 returned 403; do not guess the contract.
- **G-BANK-01**: owner selects/approves the bank-feed provider and account plan after reviewing the candidate research. Verify transaction-ID scope across webhook/API, receiving-account identity, memo preservation, authoritative actual transaction-time field/meaning/timezone/precision/provenance, auth/replay/retry/order guarantees, reconciliation API, whether Test Mode supports signed events, sandbox equivalence, supported account/bank, onboarding and fees. A source without trustworthy actual receipt time cannot auto-settle D-02.
- **G-TEST-01**: sandbox credentials/accounts must be supplied/configured outside chat and source control before provider sandbox tests. If unavailable, provider adapter acceptance remains blocked; mocks do not close this gate.
- **G-SHIPPING-01**: missing locality base rate/service or payment configuration must remain unavailable with no successful order/hold fiction. Current dev rates are not configured; use `_test` fixtures for validation.

These gates allow `/speckit.tasks` to identify blocked external-integration tasks. They do not authorize provider signup, contract/fee acceptance, production configuration or live money movement.

## Owner-approved local simulator extension — 2026-11-03

This is a narrowly approved local demo/test extension under 008-PD-06. PD-07 explicitly allows the CUSTOMER simulator journey in local database `furniture_payment_demo` instead of restricting implementation to `_test`; it does not close or weaken PD-06's default-off, production/wrong-database guard, provider identity, no-network/no-money and demo-marker requirements or any G-MOMO-01/G-BANK-01/G-TEST-01/G-SHIPPING-01 gate.

### Design decisions

- Add the internal payment method/provider identity `LOCAL_SIMULATOR` as distinct from `MOMO` and `BANK_TRANSFER`. The Payment, PaymentAttempt, Order simulation marker and PaymentEvent/receipt provider/source fields persist this identity. A local-simulator event can only process a matching local-simulator payment/attempt; it cannot settle or retry another provider's order.
- Default off. Under PD-08, `LOCAL_PAYMENT_SIMULATOR_ENABLED=true` is accepted only for `NODE_ENV=development` with a loopback `rs0` MongoDB URI whose database is exactly `furniture_dev` or `furniture_payment_demo`, or for `NODE_ENV=test` with an exact guarded `webselling_auth_checkout_*_test` URI/database match. `NODE_ENV=production`, a remote MongoDB host or any other database must reject startup/configuration. No client payload may enable it.
- The simulator provider adapter returns only a local handoff reference/pending transport result. A CUSTOMER-owned, CSRF-protected simulator action accepts a fixed scenario enum, not client-authored amount/status/timestamps. The server writes an authenticated, deduplicated `LOCAL_SIMULATOR` event and reuses existing event recovery, settlement, expiry/cancel, reconciliation and refund services. No direct PAID/CONFIRMED/stock writes, provider calls, notifications or money movement are added.
- Scenario outcomes: `SUCCESS` and `DELAYED_CALLBACK` create a test-only verified receipt (delayed callback preserves separate simulated received and notification timestamps); `FAILURE` emits a definitive failure transition; `PENDING` leaves the same attempt pending; `TIMEOUT_UNKNOWN` moves the same attempt to UNKNOWN. `QUERY` resolves only the stored local-simulator result for that attempt and creates no new charge/order. `DUPLICATE_CALLBACK` reuses the exact event/transaction identity. `LATE_RECEIPT` uses a clearly marked simulated `receivedAt` at the payment cutoff and therefore cannot auto-settle. Local timeout/query outcomes never invoke a real provider.
- No refund payout simulator is included in this increment. Local late receipts remain waiting for the existing ADMIN reconciliation/refund review; any later simulated refund must be distinctly marked and never represented as an actual bank transfer.
- The dedicated `payment-demo:seed` command requires an explicit `PAYMENT_DEMO_MONGODB_URI`, exact loopback `furniture_payment_demo`/`rs0` guard and `--apply`; it never falls back to `MONGODB_URI` or runs on startup. It uses only synthetic demo users/products/stock/group data plus the existing official Decision 19 importer, writes sample fees clearly marked demo-only, and is idempotent. A separate demo server uses a dedicated port/config and does not replace the existing dev server.

### Test-first task additions

New tasks T056–T065 are appended to `tasks.md` after existing T055 without renumbering or rewriting prior evidence. New behavior requires current behavioral-red tests for configuration isolation, provider/receipt identity, event status/query handling, ownership/CSRF, UI journey and demo seed guards before implementation. Guarded integration tests use writable `rs0` `_test`; the separately allowed demo seed is verified with its own database-name guard.

## Project Structure

### Documentation (this feature)

```text
specs/008-payment-integration/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── payment-api.md
│   ├── provider-events.md
│   └── payment-ui.md
└── checklists/
    └── requirements.md
```

### Source Code (repository root)

```text
client/src/
├── App.tsx                         # existing role-protected route tree plus payment routes
├── cart/                           # existing cart plus quote/review entry
├── checkout/                       # quote, capability gate, reconfirmation and conditional handoff UI
├── orders/                          # customer order/payment/refund state views
├── payments/                        # Admin payment/reconciliation/refund workspaces
└── layouts/                         # Storefront/Admin navigation integration

server/src/
├── checkout/                       # quote service, validation and capability read
├── orders/                          # existing order/reservation/expiry services and guarded placement
├── payments/                        # provider-neutral orchestration, event recovery, matching, settlement, reconciliation/refund
├── models/                          # payment/attempt/event/reconciliation/refund persistence
└── routes/                          # customer placement and Admin payment/refund routes

server/test/
├── unit/                            # provider normalization, signature, amount/state rules
├── integration/                     # guarded `_test` transactions and race/idempotency
└── browser/                         # isolated UI/API or sandbox smokes; no dev/prod data
```

**Structure Decision**: Extend the existing client/server workspaces and role layouts. Payment orchestration belongs in a focused server payment domain, but order creation/expiry/reservation remain owned by feature 007. Provider-specific adapter filenames/contracts remain gated by official documentation and owner selection.

## Implementation Sequence and Dependency Gates

1. Foundation: guarded fixtures, money/transaction identifiers, state-transition and exact amount tests; capture test-first baselines for same-key response recovery, expired/cancelled order replay and `UNKNOWN` attempt; no real provider calls.
2. Receipt and attempt domain: one durable append-only PaymentEvent ledger for provider deliveries, verified receipt events and financial/admin audit; separate PaymentAttempt, reconciliation and refund-case state. Add a bounded startup/periodic recovery worker for unprocessed events and provider status queries; use conditional leases so restart/multiple discovery cannot process the same effect twice.
3. Customer order placement: preflight shipping/provider capability before transaction, extend/enlist the existing 007 transaction to create order+snapshots+reservations+cart CAS and Payment/READY_TO_SUBMIT intent atomically; correct the internal idempotent result to serialize persisted Order state rather than hard-code PENDING_PAYMENT, then recover the same persisted PaymentAttempt after it exists; CAS to SUBMITTING before the external call; initiate provider handoff outside the transaction. Recover/query the same attempt after response loss; unknown prevents resend; never recreate holds.
4. MoMo sandbox adapter only after G-MOMO-01; bank-feed adapter only after G-BANK-01. A provider response timeout produces unknown state and blocks charge retry.
5. Atomic settlement: extract the existing 007 private HELD-reservation release routine into a session-scoped transaction helper used by existing expiry/customer-cancel paths and payment-result/late-receipt path; do not nest transactions or copy stock-release logic. A receipt is eligible only with trustworthy `receivedAt < paymentDueAt` and decision `verifiedAt < verificationEndsAt`; eligible receipts confirmed during grace allocate existing HELD reservations and confirm order exactly once. At `now >= verificationEndsAt`, unconfirmed orders cancel/release once. Receipt at/after paymentDueAt or verification at/after verificationEndsAt remains for ADMIN reconciliation/refund; never reopen/re-reserve.
6. CUSTOMER and ADMIN journeys, full-form list search, status presentation, accessibility/responsive checks; run isolated browser/API tests and only separately authorized provider sandbox tests.

**Implementation checkpoint — 2026-11-03:** T014 now includes a 15-second lease-based event worker started after order readiness and stopped/drained before MongoDB shutdown. While provider gates are open, startup injects a receipt handler with no configured account scope; unsupported events enter bounded backoff/retry, no provider query is made, and `UNKNOWN` attempts remain unchanged. This is provider-neutral event recovery only, not MoMo/bank receipt verification.

No production rollout, provider signup, pricing acceptance, bank-account linking or production-secret configuration is planned by this feature plan.

## Complexity Tracking

No constitution violations or extra workspace are proposed. A single typed PaymentEvent ledger avoids duplicating one provider delivery as both an inbox record and a separate receipt row; distinct event kinds separate notifications, actual receipts and audit actions. Receipt/source evidence is immutable; processing state uses CAS and each financial/admin transition appends its audit event. Reconciliation and refund-case summaries remain separate because they have independent ADMIN review/settlement lifecycles. This supports PD-05 multi-receipt aggregation, replay protection and the invariant that one actual bank transaction cannot pay multiple orders. Provider-specific ID fields/index scopes remain gated until official documentation is verified.
