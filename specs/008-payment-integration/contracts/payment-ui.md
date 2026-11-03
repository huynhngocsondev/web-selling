# Proposed UI Contract — feature 008 payment integration

**Status**: Partially implemented through UI tasks T021/T022 and T043/T044; Admin routes/workspaces T047/T048 are implemented locally. Follow `docs/WEBSITE_BLUEPRINT.md`, `docs/UI_GUIDELINES.md`, existing Storefront/Auth/Admin layouts, shared controls/status components and Lucide icons. Backend authorization remains authoritative. Real provider handoff and payment capability remain disabled behind external gates; the local simulator is a separate explicit demo-only path.

## Customer journey and access

| Route/entry | Role | Required journey behavior |
|---|---|---|
| `/cart` → `/checkout` | Guest/CUSTOMER cart; checkout requires signed-in CUSTOMER | A nonempty cart has the “Tiến hành đặt hàng” review entry. Guests use the existing safe login return to `/checkout`; STAFF/ADMIN remain denied. Direct checkout route and reload work under the current route guards. |
| `/checkout` | CUSTOMER | Review full cart/address/fee quote; explicitly select a genuinely ready method and confirm the current quote before placing. `LOCAL_SIMULATOR` may appear only in an explicitly enabled local demo/test environment; missing shipping/provider configuration remains an informative unavailable state. |
| `/payments/simulator/:orderId` | CUSTOMER owning LOCAL_SIMULATOR Order | Local demo/test only; display the persistent `LOCAL_SIMULATOR` identity and “Thanh toán mô phỏng — không dùng tiền thật”. Choose only the fixed simulation scenarios; every result returns to the same order/attempt through backend state. |
| Provider return/status | CUSTOMER owning order | MoMo browser return is a status-view entry only. Show “Đang xác minh” until backend status changes. Bank transfer page shows backend amount/order memo/instructions; customer statement or screenshot is not a control that confirms payment. |
| `/orders`, `/orders/:orderId` | CUSTOMER owner | Show order, payment/attempt/receipt and refund as separate sections/states. Preserve query when returning to the order list. CUSTOMER may cancel before PAID commit, including while attempt is `PENDING`/`UNKNOWN`; the confirmation warns that money may still arrive and require ADMIN reconciliation/refund. Never reopen cancelled/expired order. |
| `/admin/payments`, `/admin/refunds` (proposed) | ADMIN only | Queue payment attempts, trusted receipts needing reconciliation, surplus/late refund cases and actual refund events. STAFF/Customer/guest cannot access routes or APIs. |

Integrate entry/exit links into existing Storefront/Admin navigation, including direct URLs, login safe-return, Back/Forward, reload, logout/session-expiry and forbidden states. Do not add a navigation item for an endpoint/action that is unavailable.

## Checkout, handoff and feedback states

- `/checkout` shows full-cart order lines, backend quote breakdown, recipient/address and the current shipping/payment configuration state. No client amount is authoritative. When local simulator capability is explicitly available, show the no-real-money banner and mark the sample shipping values as demo-only.
- Quote fingerprint changes require a separate “Xác nhận báo giá mới” action before order placement. The refreshed line prices, fee breakdown and total remain visible for review; placement is blocked until the customer confirms. A stale cart/quote or insufficient stock retains the cart and shows a clear correction/review path.
- Handoff preflight failure before order commit shows the missing shipping/provider configuration and creates no order/hold. If the 007 order commits but the external handoff result is definitive failure or unknown, show the same existing order/attempt and its status; never instruct the customer to create a second order.
- While current capabilities are unavailable, `/checkout` shows a clear unavailable panel with no payment method controls and no order submit action. The API returns server-owned capability state; client configuration or TEST_ONLY fixtures cannot enable public methods.
- The simulator capability is absent by default and in production. When enabled only on the guarded local demo/test target, it is listed as `LOCAL_SIMULATOR` (never “MoMo”) and creates an order only through the existing quote/order/intent transaction.
- Simulator page actions may be success, definitive failure, pending, timeout/unknown, duplicate delivery, delayed callback or late receipt. These are choices to create local test events, not editable payment/order statuses. Show the event/result as simulated; stale, unauthorized, cross-provider or post-cancel actions remain subject to backend checks.
- `UNKNOWN` offers only a simulated query for the same attempt and clearly shows the query result. It must not offer a new charge, order or method switch.
- MoMo sandbox handoff can navigate to the provider, but the return route displays pending verification until backend evidence is confirmed. No button or query-string value can set PAID.
- Bank transfer shows exact backend amount due, order memo and configured receiving instructions. A bank-feed exact single match may advance automatically; short/excess/wrong memo/multiple receipts show “Cần đối soát” or “Chưa xác minh”, not PAID. Only ADMIN actions in Admin workspace resolve exceptions.
- Show two distinct times: time remaining to `paymentDueAt` (15 minutes from order creation; charge/retry closes at this point) and the fixed 5-minute verification grace ending at `verificationEndsAt`, while stock remains held. During grace, show “Đang xác minh”, not a new-charge action. Retry is visible only for a definitively failed attempt strictly before paymentDueAt and always uses the same method. Both countdowns are informational; backend state controls eligibility.
- Feedback must distinguish loading, created/handoff, attempt `PENDING` (shown as “Lần thử thanh toán đang chờ xác minh”), verified-paid, definitive failure, unknown outcome, expired, cancelled, unavailable configuration, mismatch/reconciliation required, partial refund and fully refunded. `HANDOFF_CREATED` means only that the order was created and the request handed off; it is not a paid confirmation. Use an informational status block, not payment-success styling. Refund is not complete until ADMIN records actual full target amount transferred.
- When CUSTOMER cancels during `PENDING`/`UNKNOWN`, keep the Order visibly `CANCELLED`; a later receipt is a separate “Cần đối soát/hoàn tiền” state, not PAID, reopened or refunded. The cancel warning must precede confirmation and clarify this possibility in plain Vietnamese.

Current CUSTOMER screens implement order/payment/refund state serialization and cancellation warning. Admin payment/refund list/detail routes and pages use applied-query filters, receipt selection, exact/short/surplus preview, and actual-transfer confirmation. Browser fixtures are TEST_ONLY and do not establish payment evidence. Payment/refund Admin queue/detail URLs are safe ADMIN return targets; direct routes, reload and Back/Forward are covered by browser fixtures. Local simulator browser/API evidence is demo-only and never closes provider sandbox gates.

## ADMIN payment, reconciliation and refund workspace

- Payment/receipt details show amount due, each actual receipt amount/reference, receiving account scope, provider-reported received time (if available), notification arrival and verification times, both fixed deadlines, source trust/reconciliation state and order status separately.
- ADMIN manual reconciliation can select distinct already-verified receipt records, review them and submit one decision with the current expected order/payment version. The UI must show the computed total and difference, while the server rechecks all figures and eligibility.
- Reconciliation outcomes: only receipts received before paymentDueAt count; exact/over due may be manually confirmed before verificationEndsAt; short total remains pending during the window; overage may create a manual refund target for exactly the surplus. Receipt at/after paymentDueAt is ineligible and queued for review, but the unpaid order remains pending with its hold until verificationEndsAt. Verification at/after that end or post-cancel receipt leaves the order CANCELLED and goes to D-02/R-09 handling. The UI does not offer a “reopen order” or “restore stock” action.
- Refund workspace distinguishes target amount, actual amount refunded, remaining balance, each manually recorded transfer, actor/time/reference and case status. ADMIN records each actual transfer; an amount over the remaining target is rejected; a partial refund is not shown as complete.
- Every write action is ADMIN-only in the backend, CSRF-protected, versioned/idempotent and has clear loading/success/conflict/error feedback. Confirm dialogs identify order/refund and the amount/financial consequence.

## Search, filters and pagination for new lists

- Every payment/reconciliation/refund list uses a single full-form search/filter submission per independent list. Text, method/status/date and other filters stay draft until “Tìm kiếm” or Enter from an eligible text field.
- Draft edits do not change URL/results/page or send a request. One submit applies all fields together and resets the appropriate list to page 1. Clear resets the whole form and applied query. Pagination/page size always use the applied query, not pending draft fields.
- Query state is URL-backed for direct load/reload/Back/Forward. Separate tables keep separate query keys; list-to-detail-to-list retains the applied query. Large history/receipt lists are server-filtered/count-paginated; do not load the full ledger to filter in the browser.
- Fields/labels/errors, submit/clear affordances, loading/retry/empty/unavailable/no-match states and page controls follow the current UI guidelines. Do not add a payment-status filter to an endpoint until its response contract exposes that status.

## Accessibility and responsive behavior

- Keep labels and field-associated errors, accessible names, live status announcements, keyboard operation, visible focus, adequate targets, reduced-motion behavior and shared alert/button/dialog patterns.
- ADMIN multi-column lists align headers/columns on desktop and become labeled cards with separate actions on mobile; status badges are informational, never interactive.
- Validate at 1280×800, 768×900 and 360×800 with no horizontal overflow. Browser tests use isolated APIs and guarded `_test` fixtures; real MoMo/bank evidence is not mocked as a production success.
