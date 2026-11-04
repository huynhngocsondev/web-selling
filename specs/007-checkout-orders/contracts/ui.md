# UI Contract — feature 007 checkout/orders

Design and implementation contract for feature 007. Routes/pages below are present in the client, but availability is limited: no public order placement/payment handoff. The verified Decision 19 catalogue is active in the dev `furniture_dev` database; other databases without an imported current release remain unavailable. Follow `docs/UI_GUIDELINES.md`, existing token source `client/src/styles/tokens.css`, shared shadcn/Radix primitives, shared auth/cart/feedback patterns, and Lucide React. This contract does not authorize a fake payment/order action.

## Route, role and navigation map

| Route | Layout | Access / entry |
|---|---|---|
| `/checkout` | Existing StorefrontLayout | CUSTOMER only; direct/reload requires active session. Guest is sent through existing login safe-return. STAFF is forbidden/role-redirected; ADMIN remains in AdminLayout. Cart navigation to checkout is shown only when real payment handoff and customer order placement are available. |
| `/orders` | StorefrontLayout | CUSTOMER order history only; add a persistent CUSTOMER header/account entry when order capability is enabled. Guest signs in and returns safely. Empty state is valid before the first real order. |
| `/orders/:orderId` | StorefrontLayout | CUSTOMER owner only; direct URL/reload repeats API authorization. Link back to order history/cart. |
| `/admin/orders` | AdminLayout | ADMIN only; add sidebar item and breadcrumb. List opens Admin detail. |
| `/admin/orders/:orderId` | AdminLayout | ADMIN only; order lifecycle and fulfillment actions. D-06 SHIPPING action is distinct from status badge. |
| `/admin/shipping` | AdminLayout | ADMIN only; add sidebar item and breadcrumb. Two separately managed sections for locality/base rates and transport groups. |
| Existing SKU editor | AdminLayout/catalog | Add explicit shipping-group selector to `VariantEditor.tsx` dialog. Existing unassigned SKU remains visible as “Chưa chọn nhóm vận chuyển”. |

Connect all route entry/exit paths; test direct URL, reload, Back/Forward, expired session/logout, login safe return and responsive navigation. Frontend guards improve UX only; backend remains authoritative. STAFF gets no order/order-linked issue navigation or endpoint.

## Checkout and quote/review page

- Use full page `/checkout`, not a dialog. Show all cart lines, recipient/contact/address fields, verified locality choice, merchandise subtotal, locality base fee exactly once, per-line group surcharge × quantity, total shipping fee and total payable. Do not ask for a payment method in 007; payment choice/handoff belongs to its later feature.
- Address is entered for the checkout quote. Do not add saved-address CRUD/default-address behavior unless separately owner-approved.
- Quote is server-rendered from the full current CUSTOMER cart. Show loading, unavailable/empty cart, locality/rate/group unavailable, catalog/stock conflict, stale-quote and network retry as distinct states. A quote conflict retains address/form/cart draft and explains that the buyer must review the new breakdown before proceeding.
- When price, fee component, locality, group assignment, active state or cart version changes, render the complete new breakdown and require explicit re-review; do not compare only the grand total. Associate each issue with its field/line and use shared alert/live-status patterns.
- Before real payment handoff is available, the route may support quote/review but MUST NOT render an inert/disabled “Place order”, payment action, success toast or fake `PENDING_PAYMENT` result. Do not create a button that claims to order. The cart has no checkout entry until the later handoff can complete the journey.
- Preserve typed address and review context across in-app conflict/retry. Use shared unsaved-navigation protection for dirty address/quote form; Back/Forward and navigation cannot silently discard it. Reload/close-tab uses the existing beforeunload warning where appropriate; do not place PII in Web Storage.

## CUSTOMER order list/detail

- `/orders` has explicit loading, empty, error/retry and populated states. Order code, actual status and creation date range share one form draft; only “Tìm kiếm” or Enter from the text input submits all values. Draft edits and Enter on date/select leave URL/list/request unchanged. Pagination uses applied filters. URL direct/reload/Back/Forward syncs all fields; clear resets draft/applied and page. List only the signed-in CUSTOMER's server-authorized orders; no client-side customer ID selector. Server filtering/pagination returns result count/range, stable order and a valid page after result shrink. Payment-status filtering is omitted while payment summary remains unavailable.
- `/orders/:orderId` is a full page with immutable line/price/address/shipping snapshot, order state/history, payment status and refund progress as distinct information sources. Do not infer `PAID` from order state or show “refunded” based on a refund request.
- Cancel action appears only when backend says order is eligible and unpaid. Confirm dialog names the order and explains that the order will be canceled; conflict/retry updates server state without false success. No customer action resumes an expired/cancelled order.
- If no trusted payment status is available, show an honest unavailable/pending state defined by the API; do not invent payment success or a provider interaction.

## ADMIN order workspace

- List desktop uses aligned columns for order/recipient, total, creation date, **order status**, **payment status**, and action; order and payment statuses are separate read-only badges. The current order DTO supplies the shipping recipient, not a distinct customer-account display name. Mobile uses labeled blocks/cards with separate fields/actions. If no payment summary exists, show “Chưa có thông tin” rather than inferring UNPAID. Search/filter/pagination are server-backed.
- Detail page places the order code, separate order/payment statuses, and the next eligible ADMIN action at the top. It groups order lines, delivery, payment summary and status history into distinct sections. History shows recorded time and actor ID only when present; do not fabricate a display name or actor.
- The 007 DTO can be extended by 008 payment data: when `paymentSummary`/`refundSummary` are present, show received/allocated amounts and refund progress separately, with links to `/admin/payments/:paymentId` and each `/admin/refunds/:refundCaseId`. A missing summary is described as missing data, not as a feature-007 limitation. `LOCAL_SIMULATOR` remains clearly demo-only.
- Orders marked `demoOnly` are Admin display fixtures, not checkout orders. Keep a “Dữ liệu mẫu — mô phỏng” marker and do not offer cancellation, status transitions, shipping/issue actions or inventory changes; backend must reject these actions even if called directly.
- Status actions stay ADMIN-only and are offered only when server eligibility allows. Use explicit actions (“Bắt đầu xử lý”, “Xác nhận giao hàng”, “Xác nhận đã giao”) and a confirmation that explains the D-06 full-order stock effect. Status badges are read-only, never hover/focus controls.
- Status action uses a confirm dialog with explicit target state and stock consequence. Offer `PROCESSING → SHIPPING` only when the server says the order is eligible; the backend rechecks payment-confirmed state and every matching ALLOCATED reservation. Explain ineligible PENDING_PAYMENT/CANCELLED/expired-unpaid or reservation conflicts without implying a stock change. SHIPPING says the full order will be issued; report success only after the order status, linked issue, reservations, both balance fields and movements commit together. A retry of an already-committed SHIPPING action shows the existing result, not a new stock effect. Failed delivery stays SHIPPING with Admin follow-up; no automatic return or restock action is invented.
- There is no STAFF workspace/action. CUSTOMER cannot access Admin routes; backend 401/403 remains authoritative.
- `/admin/orders` uses order-code/status/date filters and server-side paging, with the ADMIN applied query kept in the URL. The whole form is draft until submit; paging does not apply pending filters. Clear resets every field and page. The feature-007 endpoint does not filter by payment status; the merged 008 DTO may display payment status but does not add a payment-status filter to the order list.

## ADMIN shipping configuration

- `/admin/shipping` contains two distinct panels/lists: **Khu vực giao hàng** (official locality/name, base fee, service status) and **Nhóm vận chuyển** (code/name, per-unit surcharge, active status). Source/version metadata remains separate from rate/service status. If no verified catalogue is active, show an explicit unavailable/empty state; do not populate guessed names/codes.
- Locality/rate/group short add/edit uses shared Dialog, labels, field-linked errors, loading/save state, dirty-close protection and shared success/error alert. Do not hard-delete rates or referenced groups. Configured zero must be distinguishable from missing configuration. ADMIN actions show actor/audit outcomes without exposing internal storage names.
- SKU assignment uses the existing VariantEditor dialog and shared selection control. Show “Chưa chọn nhóm vận chuyển” for old/unassigned variants; selection is explicit and saving a different SKU never silently assigns another SKU.
- Desktop tables preserve aligned columns, name/status/action separation and row dividers. Mobile switches to labeled cards with independent action groups at 360px; no narrow horizontal table. Use Surface/border/padding tokens only where the panel contains independent work.
- Filter/list changes, toggle state and action use ordinary persistent Button/link affordances, keyboard-visible focus, accessible names, live messages and target sizes consistent with UI guidelines.
- Locality and group lists have independent forms, draft/applied state, query names, filters, pages and page sizes. Locality search/status/configured-rate filters run over the full 34-row catalogue in the client; group search/active filter and paging are server-backed. Every form field stays draft until “Tìm kiếm” or Enter on its text field; Enter on select controls must not submit. Draft edits leave each list/URL/request/page unchanged; pagination uses applied state. Each submit updates only its own form/query and page; clear resets all fields. Both forms show result range/count and clear/no-result states and clamp a page after list mutations.

## Responsive/accessibility verification targets

- Viewports: 1280×800, 768×900 and 360×800; no horizontal overflow.
- Keyboard: direct route tab order, list filters/actions, dialogs, Escape/focus-return, unsaved prompt, status confirmation, error association and focus-visible.
- Reduced motion: no required animation for state/error/loading; respect `prefers-reduced-motion`.
- Loading, empty, retryable error, forbidden, stale quote/cart conflict, no-locality-catalogue, no-rate, missing/inactive-group, expired-order, order transition conflict and success each have distinct truthful accessible states.
- Browser fixture uses the dedicated isolated `_test` API only. Do not use a current user's browser/session or `furniture_dev` for write actions.
