# Catalog Lifecycle UI Contract

**Status**: Implemented within current Admin and Storefront shells; no new role or top-level navigation area.

## Admin entry points

- Keep category management at `/admin/catalog/categories` and product/SKU management under `/admin/catalog/products` and `/admin/catalog/products/:productId`.
- Add persistent `Danh sách` / `Đã lưu trữ` tab navigation to the category and product management workspaces. Product workspace's archived view offers separate product and SKU lists so a SKU archived independently can be found/restored without opening a guessed parent route.
- Tabs and all search/filter/page state are represented in the URL; direct URL/reload/Back/Forward restore the selected view and applied query. Editor return links preserve safe current list context.
- Normal lists omit archived records. Archived tables show name/code/SKU, parent/category context, archive actor/time, latest restore time when available, and a standalone “Khôi phục” action.
- Product row/editor exposes “Lưu trữ”; each SKU row has its own independent action. Product archive confirmation explains all child SKUs become unavailable while their own active/archive states are retained. Individual SKU archive confirmation identifies that only one SKU is affected.
- Product create shows productCode as read-only text “Tự tạo khi lưu”; after successful save the assigned `SP...` code is displayed. Product edit shows its existing code read-only. Label productCode separately from SKU controls in the Variants section.
- New-product slug is a name-derived editable suggestion. Name edits refresh suggestion only until ADMIN manually edits slug; editing an existing product name never changes its slug automatically. Server response is authoritative for any duplicate slug suffix.
- Product category field is labelled “Danh mục”, shows the current full path and always uses the “Chọn danh mục” button instead of a long `<select>`, whether empty or already selected. The dialog loads paged API rows, shows category name/path and “Chọn”, and searches across all eligible categories, not just the current page.
- Category picker query is draft until Search/Enter; paging uses applied query and keeps the product's selected category. Hủy/Escape does not alter form selection and focus returns to the opener. After selection, close dialog and display the chosen full path.
- When a selected category is no longer selectable (archived, parent unavailable, or it has gained a child), keep the form draft and show the backend error; require Admin to select a valid category before retry.
- Variant create form shows the SKU output as “Tự tạo khi lưu”; editing displays the old SKU read-only. Do not send SKU in a create request or allow an edit request to change it. The displayed SKU after save is the server response.
- Attribute form rows have separate user-facing “Tên thuộc tính” and “Giá trị” labels; offer datalist suggestions Màu sắc, Chất liệu, Kích thước. Rows can be added or removed down to zero; a fully blank row is ignored and zero rows creates the single default SKU. Preserve stable keys while displaying stored labels; map old `material/color/size` keys to Vietnamese labels.
- Variant summary rows use friendly `attributeLabels` and values, not raw storage keys. On duplicate normalized label/bundle, retain the dialog and form draft. If the duplicate belongs to an archived SKU, say which SKU and provide a link to the archived SKU list/search so Admin can restore it.
- Category workspace has only the main list and “Đã lưu trữ” tab. It has no hide/enable button, “Đang ẩn” badge or hidden-status filter. Category name/parent editing and creation remain available.
- When legacy-hidden categories exist in the main list, show a shared alert with the count, explain that they remain outside storefront, and point Admin to preview/archive the root branch. Do not silently rewrite records during page load.
- Choosing “Lưu trữ” opens an ADMIN preview listing the target and all descendant categories that would be affected. The dialog also lists any selling products with name/code and assigned blocking category; each product has a visible link to `/admin/catalog/products` with its category filter so Admin can move it. Confirm is disabled while blockers exist or preview is unresolved.
- Confirmation calls one branch archive endpoint. Backend rechecks current tree/product state; if a product has become sellable since preview, the whole branch remains unchanged and the error repopulates blocker details. On success, every not-yet-archived category in the branch moves to Archived together.
- Category archived list preserves tree relationship with parent label/child indentation. Parent restore action does not imply child restore. Restore one category at a time; child requires a valid active parent or an explicit move to a valid parent.
- Active category tree shows a 16px ChevronRight when a parent is closed and ChevronDown when open. The transparent, borderless toggle is a labelled button with `aria-expanded` and visible focus. Multiple parent branches may remain open; leaf rows retain the matching indentation/chevron slot. Keep expanded category IDs across same-screen data refresh; submitted search automatically opens a matching parent and clear restores the prior expansion state.
- Category and product lifecycle view selectors use shared underline text tabs, not filled buttons. Selected view is bold Forest with a 2px underline; inactive tabs use secondary text; a thin line spans the tab bar. On archived product view, Sản phẩm/SKU use the same tab style. Tab state remains URL-driven across direct load, reload, Back/Forward and applied filters/page rules.
- Restore preserves category `isActive`. In particular, a legacy hidden category remains hidden from storefront throughout review/archive/restore; do not present a hide/enable action as a workaround. If the legacy branch is blocked by selling products, keep it hidden and tell Admin to move the listed products, then retry branch archive.
- Product restore produces “Ngừng kinh doanh”; SKU restore produces “Không hoạt động”. Category restore success says only the selected category was restored and descendants remain archived; it does not claim the category is publicly visible.
- Every product/SKU/category “Khôi phục” button opens a confirmation dialog with the target identity and resulting state. The API is called only by the dialog's explicit confirm button; Hủy, Escape, or close leaves the record archived. Keep the dialog open on API error and show the failure there.
- Category/product/SKU table rows use the shared `AdminTableActions` pattern. Active category rows show Sửa + `⋯` (permitted child creation, history, destructive archive at the end); product and active SKU rows show Sửa + `⋯`; archived product/category/SKU rows show Khôi phục + `⋯` when history is also available. A single valid action stays direct; no valid action displays `—`.
- The shared menu is Radix DropdownMenu in a Portal with collision handling, keyboard navigation and focus return. Archive is the final separated destructive item. Selecting history/archive/restore retains the existing dialog, confirmation, error and paging/filter behavior.
- Identifier collision error names the conflicting field and preserves the archived row/state, with a link/action to edit the record if the existing Admin workflow can do so safely.

## Search and pagination

- Search/filter fields are draft. Typing or selecting does not change URL/results or send a new list query until “Tìm kiếm”.
- Submit applies the complete draft atomically and resets to page 1. Paging/page-size changes use only applied filters. Clear resets draft/applied filters/page using current ListSearchForm behavior.
- Use server-side pagination for every archived collection. Preserve stable sort, page-size guard, loading/empty/error/retry states and result counts.

## Public/cart/order behavior

- Archived product direct links resolve to the existing “not found/unavailable” public state, never a buyable detail. Individually archived SKU is omitted from the customer variant chooser; remaining eligible SKUs may remain visible.
- Product archive and category archive make the effective path unavailable; public category navigation/list/detail all use backend result.
- Existing cart line keeps its saved identity snapshot and quantity, shows an unavailable status and a separate remove action. No current product image/detail is fetched for a hidden archived record; no buy/update/increase action implies success.
- Checkout/quote error says that at least one saved cart item is no longer available, identifies affected line(s), and gives a clear return-to-cart action. No order/reservation is created.
- Old order details continue to display immutable order values with no archive badge overwriting order/payment status.

## Accessibility and responsive layout

- Use existing `Button`, `FormMessage`, `ListSearchForm`, `ListPagination`, `SectionHeading`, Surface tokens and Lucide icons. Use controls with persistent labels and visible focus; icon-only actions require accessible name/title and adequate target size.
- Category branch preview/archive confirmation is a labelled dialog with affected-category list, blocker products/links, keyboard close/focus return, and loading/disabled feedback. Success/error uses live status and never implies success on a failed request.
- Restore confirmation is a labelled dialog with the exact product name/code, SKU, or category name, the post-restore state, keyboard cancel/focus return, and pending/error feedback. Do not issue a restore request on opening the dialog.
- On desktop, admin tables align fields/actions with headers and row separators. On mobile, render labelled blocks/cards and distinct action groups rather than compressing the table.
- Preserve existing ADMIN-only route layout, session-expiry and direct-route role guard behavior; backend remains authoritative.
- Implementation browser checks: 1280×800 and 360×800, keyboard-only archive/restore, focus return after dialog/list row disappears, filter draft vs applied, direct URL/reload/Back, and loading/error/conflict states.
