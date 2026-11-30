# Cart UI Contract

**Feature**: `006-shopping-cart`\
**Status**: Cart drawer, stock gate, two-column page and draft + one atomic batch save are implemented. T053–T056 are verified. The owner approved bounded exceptions to T044/T049 historical baseline evidence on 2026-10-27; the limitations remain explicit and do not waive functional/current-test requirements or apply to new work. Full test-first compliance is not claimed.

## Route and role behavior

| Context | `/cart` | Header cart link | Product add-to-cart |
|---|---|---|---|
| Guest | Allowed; direct/reload loads guest cart | Visible; button opens shared drawer without URL change | Visible only for currently active/public product and active variant |
| CUSTOMER | Allowed; direct/reload loads own account cart | Visible; button opens shared drawer without URL change | Visible only for currently active/public product and active variant |
| STAFF | Forbidden UI state under existing Storefront shell; API 403 | Hidden | Hidden |
| ADMIN | Existing `RequireStorefront` redirects to `/admin` before cart shell renders; API 403 | Not rendered because Admin has no Storefront | Not rendered |

Direct URL, reload, Back/Forward, auth loading, expired session and account changes must follow existing `RequireStorefront`/`AuthProvider` behavior. Cart data is not shown while authenticated identity is unresolved or after identity/role changed.

## Product detail entry

- Add an explicitly labeled quantity selector and shared primary “Thêm vào giỏ” button for eligible selected variants.
- Hide/disable purchase action for inactive variants, discontinued products or category paths that are no longer public. Do not show stock numbers in public catalog/detail beyond cart-specific API state.
- Loading/pressed/disabled state is visible and announced. On success show a live-region message and update shared cart count; on network/conflict failure retain selected input and show retry/reload guidance without success styling.
- The UI submits variant ID, intended final quantity, `cartId`/version and `expectedOwner` as stale-context preconditions only; it never submits price, line total, product status, stock authority or account identity. If auth changes before request execution, the server rejects the stale context and the UI reloads rather than applying the write to the newly active cart.
- The product-detail quantity stepper changes a local “quantity to add” value only. An authoritative insufficient/unknown-stock response is shown adjacent to the add action with server-supplied current available quantity, in-cart quantity and maximum addable quantity; failure retains the current cart, does not open the drawer, and is not styled as success. Only a successful add opens the shared drawer with the mutation response data.

## `/cart` content and line states

Header: page title “Giỏ hàng”, item count and a clear continue-shopping link to `/products`.

Desktop `/cart` uses a two-column product list and “Tóm tắt giỏ hàng” summary. Mobile stacks list first and summary after. Subtotal is a backend-calculated estimate for currently priced active/public lines only. If lines have missing price, explicitly state the subtotal is incomplete and excludes them; do not treat missing price as zero or label shipping free. There is no shipping amount, final payment total or checkout action in this feature. Note (2026-11-30): feature 007 later adds an explicit sign-in handoff for guests and the existing “Tiến hành đặt hàng” action for CUSTOMER; that handoff is not a checkout action in this contract and never creates an order or hold. The guest action opens a login-required dialog first and only navigates to `/login?returnTo=/checkout` after confirmation.

Each `/cart` quantity field is a local draft. Clicking +/−, typing, pressing Enter or blurring the field MUST NOT call a cart mutation API. Above the product list, retain only its item count. In the product-list column, below the final row, show the common pending/success/error batch feedback, “Có thay đổi chưa lưu”, saved-total explanation and then one visible “Cập nhật giỏ hàng” button. The dirty notice and saved-total explanation sit directly above that button. Left-align Save on desktop and make it full-width on mobile; disable it for no changes, any invalid draft, or while submitting. Row-specific errors stay under their product row.

On batch success, use the returned Cart DTO as the saved source for all rows, summary, header count and drawer, then clear drafts. During an error/conflict keep every draft and show row-specific feedback; a stock rejection identifies the offending row. A `CART_CHANGED`/context conflict must not retry, reset the drafts or optimistically overwrite the current cart; offer explicit reload. Deleting one line uses its existing DELETE action, discards only that line’s draft, and retains drafts for the other lines with the latest server cart/version as the next batch precondition.

When any changed draft remains, use shared `useUnsavedNavigationGuard` and `UnsavedNavigationDialog` to protect internal links and Back/Forward; “Bỏ thay đổi và rời trang” follows the actual requested target and “Ở lại” preserves all drafts. Keep the existing browser beforeunload warning for reload/close. Do not implement a cart-specific navigation blocker.

The Storefront header cart action opens a shared right-side modal Sheet and does not navigate. The drawer refreshes `/api/cart` when opened and has separate loading, empty, error/retry and content states. Its header includes “Giỏ hàng” and close; content lists image, name, SKU/attributes, quantity × current unit price, remove action and line warnings; the footer shows backend eligible subtotal and “Xem giỏ hàng”. On empty state show shopping-bag icon, “Không có sản phẩm nào trong giỏ hàng” and “Quay lại cửa hàng”; omit subtotal and “Xem giỏ hàng”. Deleting the final line switches to empty without closing the drawer. “Xem giỏ hàng” alone closes and navigates to `/cart`.

Each line includes product image/fallback, product name, SKU/variant attributes, quantity control, current unit price when sellable, current line amount and a separate remove button. Status, price-change and mutation warnings occupy a full-width region beneath their own row, not one of its aligned data columns. Use server cart snapshot only for retained unavailable lines; do not expose current hidden category/product details.

| State | Visible treatment and action |
|---|---|
| Loading | Stable skeleton or `LoadingStatus`; do not flash an empty cart. |
| Empty | Plain-language empty state and a visible link to browse products; no checkout CTA. |
| Guest context reset | After GET detects a merged, expired or unknown old token, show an alert that the previous guest cart is no longer available and a new empty cart has been created; do not show old lines or CUSTOMER data. |
| Available | Current server price, quantity, line total; selected quantity and current availability are distinct. |
| Price changed | Current price remains prominent; alert “Giá hiện tại đã thay đổi so với lúc thêm vào giỏ.” Old observed price is comparison-only and visually secondary. |
| Existing line insufficient stock | Preserve selected quantity; show available quantity and “Vượt lượng hiện có”; allow reduction or removal, even if the reduced quantity remains over available. Reject increases. |
| New/increased line exceeds stock | Reject mutation without changing cart/version; show current available quantity, existing cart quantity, requested addition and maximum additional amount from the backend. Do not open the drawer after a failed product add. |
| Stock not initialized | Existing lines say stock is not confirmed, not zero. Reject a new line/increase with a distinct error and unknown (`null`) current/addable values. |
| Variant inactive / discontinued product | Preserve line; show specific reason, current sellable price as unavailable, action to remove or return to product list where valid. |
| Hidden category / missing variant | Preserve line and quantity, show generic “Sản phẩm hiện không khả dụng” without hidden current catalog details; offer remove. |
| Cart update conflict | Keep entered quantity/draft, explain cart changed elsewhere, offer reload latest state; do not overwrite. |
| Batch validation/stock error | Apply no rows from the batch; keep every draft; attach feedback to the offending row and make “Cập nhật giỏ hàng” available again only when drafts are valid and no request is pending. |
| Unsaved drafts | Show “Có thay đổi chưa lưu”; displayed subtotal remains saved/server-derived. Guard route/link and history navigation using the shared unsaved-navigation flow. |
| Cart identity/context changed | If a request was prepared under GUEST but auth changes to CUSTOMER (or vice versa) before it is applied, clear the old draft/cart view, explain the account/cart context changed, and GET the current context before another write. |
| Stale guest token on mutation | Explain that the guest cart context expired or was transferred; do not retry the mutation automatically. Clear old lines and offer “Tải giỏ hàng mới” to GET the fresh context before another user action. |
| API/network error | Shared `FormMessage`/Alert block with retry; do not show mutation success. |

If unavailable rows exist, label subtotal exclusions and do not imply it is the final amount.

## Shared header component

- Use a shared cart trigger in StorefrontLayout. Use an existing Lucide shopping-bag icon, accessible “Giỏ hàng” label (text at desktop, `aria-label` + `title` on icon-only mobile), and read-only count badge. The trigger is a button, not navigation; clicking it never changes URL.
- Cart count and drawer content update from the same CartProvider as ProductDetailPage and CartPage. Successful add opens the drawer; failed add never does.
- Only guest/CUSTOMER sees it. Staff storefront should not accidentally expose it; Admin shell remains separate.

## Shared cart drawer

- Implement as a shared Radix Dialog/Sheet primitive. Width is 380–440px on desktop and viewport width on mobile; right edge, full-height panel, dimmed overlay, independently scrollable item list and sticky footer.
- Escape, close button and overlay close the drawer; focus is trapped and returned to the opening control; body scrolling is locked while open. Honor `prefers-reduced-motion` with no slide/overlay transitions when reduced motion is requested.
- Opening by the header first exposes loading while refreshing current server cart. API failure has a retry action and must not render the empty state. Drawer item removal updates provider, header badge and `/cart`; last-item removal renders the empty state immediately.
- After identity/logout/session invalidation, drawer immediately clears old content. Re-opening reloads only after current auth/role is known.

## Responsive and accessibility requirements

- Use StorefrontLayout, existing tokens, shared Button/Alert/FormField/FormMessage/LoadingStatus and Lucide primitives; no new hardcoded design tokens or duplicate design system.
- Desktop 1280px: keep image/product identity, quantity, current price, line total and remove action aligned as separate fields; use row separators; full-width warning region below each row. Mobile 360px: rows become labeled product blocks; list precedes summary; do not force a narrow desktop table or horizontal overflow.
- Labels are persistent and associated with quantity fields; errors linked to fields. Alerts/statuses use semantic live-region behavior. Buttons and links have distinct semantics and ordinary-state affordance, keyboard operation, focus-visible and target sizes per `docs/UI_GUIDELINES.md`.
- Cart and product detail use one shared stepper with three contiguous equal 44×44px minus/input/plus cells and outer-only rounding. Use a centered editable text input (no native number spinner); preserve labels, focus/keyboard, invalid and disabled states, and verify a five-digit value is readable. `/cart` edits only drafts and sends no API request on +/-/Enter/blur; one “Cập nhật giỏ hàng” button sends one batch. The product-detail stepper remains local until the user presses “Thêm vào giỏ”. Loading/pressed/disabled save state is visible; errors/conflicts keep all draft fields and never produce a false success.
- For draft inputs, width matches the minus/plus controls as one aligned stepper group. The save button is visibly disabled when clean, invalid or pending. The unsaved-change alert remains visible until successful batch save or explicit discard; delete preserves drafts on other rows.
- Honor `prefers-reduced-motion`; keep the page useful with images unavailable and no image supplied.
- On auth invalidation, role/account transition, logout, cross-tab auth signal and page restore, immediately clear old CUSTOMER cart state. Re-fetch only after current auth/role is known. Never persist account cart in Web Storage.
- Any unsaved quantity draft marks the cart dirty and activates shared `useUnsavedNavigationGuard` + `UnsavedNavigationDialog`. Keep uses the draft; Discard navigates to the requested destination; reload/close uses the shared beforeunload warning. Do not create a second page-specific guard.
- Xóa remains a separate action. Successful DELETE removes only that variant’s draft; every other dirty line stays visible and can be saved using the latest server version.
