# Inventory UI Contract — feature 005

All copy is Vietnamese. Reuse `docs/UI_GUIDELINES.md`, `client/src/styles/tokens.css`, Tailwind utilities, existing shadcn components in `client/src/components/ui/`, shared FormField/FormMessage/LoadingStatus and Lucide. This contract defines the UI behavior; implementation status and verification evidence are recorded in `docs/STATUS.md`.

## Route and role map

| Route | Layout | Role/result |
|---|---|---|
| `/admin/inventory` | Existing AdminLayout | ADMIN overview, balance list and inventory navigation. |
| `/admin/inventory/receipts/**` | Existing AdminLayout | ADMIN lists/creates/edits/posts/cancels drafts, opening counts and receipt history. |
| `/admin/inventory/issues/**` | Existing AdminLayout | ADMIN lists/manages ordinary issue drafts and history. |
| `/admin/inventory/movements` | Existing AdminLayout | ADMIN read-only movement search/filter. |
| `/admin/inventory/adjustments/**` | Existing AdminLayout | ADMIN-only physical-count adjustments and reversals. |
| `/staff/inventory` | Narrow StaffInventoryLayout | STAFF-only overview; this is not `/admin` and does not use AdminLayout. |
| `/staff/inventory/receipts/**`, `/issues/**`, `/movements` | StaffInventoryLayout | STAFF views balances/posted history and operates ordinary vouchers; draft access/mutations are owner-checked. No opening/adjustment/reversal controls. |
| `/account` | Existing StorefrontLayout | Remains the normal STAFF login landing; include a STAFF-only “Quản lý kho” link. |

## Implemented client integration points

These are the current source locations implementing the inventory routes and screens.

| Concern | Existing source to extend/reuse |
|---|---|
| Route tree and role gates | `client/src/App.tsx`, `client/src/routes/RequireAuth.tsx`, `RequireRole.tsx`, `RequireStorefront.tsx`; inventory branches are registered under the specified role gates. |
| Staff safe-return policy | `client/src/routes/safeReturnTo.ts` and `client/test/navigation-policy.test.ts`; STAFF landing remains `/account`, with `/staff/inventory/**` accepted only for STAFF. |
| Admin sidebar and breadcrumbs | `client/src/layouts/AdminLayout.tsx`; implemented Admin inventory navigation and route breadcrumbs. |
| Admin dashboard entry | `client/src/pages/AdminDashboardPage.tsx`; implemented shortcut to the inventory workspace. |
| Staff account entry | `client/src/pages/AccountPage.tsx` / `client/src/auth/AccountPanel.tsx`; implemented STAFF-only entry when `user.role === 'STAFF'`. |
| API runtime validation and CSRF | `client/src/api.ts`; inventory DTOs use runtime validation and the shared credentialed request/CSRF helpers. |
| Shared presentation | `client/src/styles/tokens.css`, `client/src/components/ui/`, `FormField`, `FormMessage`, `LoadingStatus`, `SectionHeading`, and Lucide icons. |
| Inventory surfaces | `client/src/layouts/StaffInventoryLayout.tsx` and `client/src/inventory/Inventory*Page.tsx`; use the exact role/route matrix above. |

- STAFF can open `/staff/inventory` directly or from `/account`; normal login without a safe return remains `/account`. Safe `returnTo` for this route is accepted only for STAFF.
- ADMIN entering `/staff/inventory` is replaced to `/admin/inventory`; CUSTOMER is forbidden; guest goes through login/role validation. STAFF never receives an Admin navigation item or `/admin` access.
- StaffInventoryLayout has warehouse-only navigation, identity/logout affordance, and a link back to `/account`; it is not a general Staff dashboard/workbench.
- Public Storefront/catalog does not show internal inventory quantities or stock availability from this feature.

## Overview and balance table

The inventory overview searches by SKU and can match product name/code without case or Vietnamese-diacritic sensitivity. Search text and every form filter (opening state, variant active status, voucher/movement type/status and date range) are draft until the whole form is submitted with “Tìm kiếm” or Enter on the text input. Editing a draft leaves the URL, list, page and API untouched; pagination uses applied filters. Enter on a select/date control must not submit. Applied URL initializes the full form on direct navigation/reload/Back/Forward; clear resets all fields and page. Receipt/issue lists filter voucher code/SKU, status and inclusive date range; movements filter SKU/name/code, movement type and date range. Opening-count and adjustment sublists remain server-paginated and searchable. Do not introduce low-stock warnings without an approved threshold.

Desktop table columns align SKU, product/attributes, opening state, physical quantity, held quantity, sellable quantity and actions. On mobile ADMIN tables scroll horizontally; STAFF rows remain labeled cards. Large inventory lists use server-side filtering/pagination and stable sorting. ADMIN lists reuse `ListPagination` with 10/20/50 rows, default 10; opening-count tables have independent size and page parameters. Changing size retains applied filters and resets only that list's page. Search and filters are submitted together; applied list state uses URL query where appropriate, stale responses are ignored, submit resets the affected list to page 1, and lists show result range/count, clear/no-result states and accessible previous/next controls. Place submit/clear actions after all fields.

For `OPENING_PENDING`, show “Chưa ghi nhận tồn đầu kỳ” and an authorized opening action; do not present seeded zeros as actual physical/sellable stock. Once initialized, show “Tồn thực tế”, “Đang giữ”, “Có thể bán” separately. `Có thể bán` is derived, not editable.

## Receipt and opening-count workflows

- Receipt form captures date, one or more SKU lines, positive integer quantities, optional note. SKU search/selection must distinguish similar variants and show the exact SKU before adding a line.
- Opening-count form is visible only to ADMIN. Record physical count by SKU (zero allowed), count date and source/note. The UI labels it as a starting physical count, not a supplier receipt. A SKU with posted movement or an opening record cannot be reset.
- Receipt and issue drafts stay on dedicated detail routes with grouped voucher information and a separate multi-line summary; do not put their multi-line forms between list rows. Opening count is a compact single-SKU action and opens in a dialog from the pending-SKU list.
- Draft create/edit/cancel does not change balances. Posting and draft cancellation use a confirmation dialog that names the voucher and summarizes affected SKU/quantities and stock effects. Loading disables duplicate action; success shows posted state and resulting quantities. Validation/409 conflict keeps the draft visible and directs the user to review current stock.
- Staff sees only their own DRAFT receipts/issues and may edit/post/cancel those drafts. ADMIN sees and manages all drafts. Posted vouchers have no edit/delete/cancel controls.

## Issue and adjustment workflows

- Issue form captures date, SKU lines with positive quantities and optional note. Show current sellable quantity and refuse a requested quantity above it; the server remains authoritative. No order selector or checkout-hold button appears in this feature.
- ADMIN-only adjustment/reversal forms require a reason and show source voucher/line for a reversal. Reversing an issue also requires explicit confirmation that the goods are physically present/returned. A reversal that fails current balance constraints or lacks physical confirmation is rejected with an actionable message; it is never presented as completed.
- Movement history is read-only and filterable by SKU/type/date. Rows show actor, server time, source voucher, quantity delta and post-movement quantities. Historical rows have no edit/delete action.

## Loading, errors and accessibility

- Lists distinguish loading, empty, error/retry, forbidden, pending opening count, draft, posted, cancelled and conflict states. Never display sample/test balances as live data.
- Forms use visible labels; field errors are associated with fields; status changes use shared live feedback. All navigation/actions are keyboard accessible, focus-visible and minimum 44×44px.
- Compact Admin adjustment/reversal forms use dialogs; preserve drafts on error and confirm close when changed. Back/Forward or internal-link navigation with an unsaved form/dialog is blocked; staying preserves the route and current modal/lines, discarding follows the requested history/link destination once without synthetic history entries. A successful save clears the guard. Logout/session/role redirects are not blocked; reload/tab-close uses the browser warning.
- Responsive checks target 1280×800, 360×800 and the 768/900 breakpoint boundaries. No horizontal overflow. Respect `prefers-reduced-motion`; no auto-running decoration.
