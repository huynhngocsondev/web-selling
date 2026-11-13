# UI Contract: Danh mục, sản phẩm và biến thể SKU

Copy is Vietnamese. Reuse the approved tokens, typography, shared form/status components and shadcn primitives in `docs/UI_GUIDELINES.md`. Suggested route shapes: `/products`, `/products/:slug`, `/admin/catalog/categories`, `/admin/catalog/products`, `/admin/catalog/products/:id`.

## Entry from the account screen

- The existing account/auth screen exposes a visible “Sản phẩm công khai” link to `/products`, including while signed out.
- An active signed-in ADMIN also sees visible links to `/admin/catalog/categories` and `/admin/catalog/products`. CUSTOMER/STAFF do not see Admin navigation; backend authorization remains authoritative.
- Use client-side navigation and keyboard-visible focus. The links wrap at narrow widths without horizontal overflow.

## Storefront

- Show a two-level category tree. Choosing a root includes eligible products from its leaf descendants; choosing a child returns only its products. Products belong to exactly one leaf.
- On `/products`, each parent with children has its own accessible expand/collapse button separate from the category filter link; multiple groups may remain open. Loading or navigating Back/Forward to a selected category opens its parent. On narrow screens a separate button shows/hides the category region. Expanding/collapsing alone does not navigate or fetch.
- `/products` uses bordered, rounded product cards with consistent 4:3 image regions, a missing/broken image fallback, readable name/price and visible hover/focus states. Cards in a row stretch equally; the product and category links in this area do not use underlines. The product card remains a link to the existing detail route.
- A disabled category hides its whole public subtree. Do not alter child category or product statuses. Re-enabling an ancestor reveals only items that are still eligible by their own status.
- Product `DISCONTINUED` is omitted from list/search/filter results; a direct detail remains viewable if its category path is active and is clearly labeled unavailable, with no purchase action. A variant with `isActive=false` remains visible in detail but disabled in the selector.
- Public search covers product name/productCode/variant SKU. Search input is draft and applies only by the visible “Tìm kiếm” button or Enter; typing alone does not change the URL, list or issue a search request. Applied query is kept in the URL and initializes the draft on direct navigation/reload/Back/Forward. Category navigation and sort remain separate applied navigation controls; changing sort uses the applied query and never applies pending text. Submitting an empty or whitespace-only search restores `/products` with default category, sort and page. Customer filters by category, not status. Sort by name or derived minimum displayed-variant price. Category parent query uses descendants. Show 12 products/page and an empty state.
- If public-display variants have different prices, product card/detail shows “Từ {minimum}”; selecting an active variant displays its exact current price. The minimum and price-sort key use the same returned/displayable variant set, including inactive variants shown disabled.
- Approved product image URLs include descriptive alt text. On a missing/broken image show a neutral fallback with useful alternate description; never substitute an unrelated/fake product photo.
- Do not render stock quantities, stock-derived “Còn hàng”, cart, checkout or payment actions.

## ADMIN catalog workspace

- Only active ADMIN sees management controls. STAFF/CUSTOMER have no catalog write controls; backend authorization remains authoritative.
- Category tree shows roots and children up to two levels. Admin can search category names across the complete loaded tree; a matching child keeps its parent context. Filter the complete tree before client-side pagination. Admin can create/update/reparent and toggle a category's own status, but cannot hard-delete. Allow multiple children for an eligible root; block level 3, self-parent/cycles, moving a subtree below a root, or adding a child to a category with direct products. Hide/disable the child action using the Admin-only eligibility flag and explain that products must first be moved to another leaf.
- Toggling a category shows that branch is hidden from the storefront without implying descendants/products were changed. A transaction conflict or stale leaf/parent condition refreshes current state and offers retry; do not optimistically show success.
- Product editor assigns one leaf and manages productCode, slug, name, description, business status and image references. New images are selected from the device, previewed, described and uploaded only when the product is saved; accept JPEG/PNG/WebP up to 5 MiB. Product slug/productCode duplicate errors attach to the relevant field.
- Product editor remains a dedicated page and groups core product details, image references and variants. Keep the multi-field product form out of lists. While dirty, Back/Forward and internal links share an unsaved-navigation dialog; continue keeps the route/draft, discard follows the requested destination once. Successful save clears the guard; clean forms traverse history without prompting.
- Short add/edit forms for image references and variants use dialogs launched from their section/action group. Back/Forward while a dialog has a draft must keep the dialog and its values when continuing, or close it while following the requested destination when discarding. Image editor selects a file + alt text, supports ordering/removing references and explains that removing a reference does not delete its source file. File selection and alt text are preserved after validation/API errors. Logout and auth/role redirects are not blocked by the dirty-form guard.
- Variant editor manages globally unique SKU, material/color/size attributes, price (zero allowed) and active state in an add/edit dialog. Preserve the entered values on duplicate-SKU/API failure. No inventory fields or controls.
- Admin list may filter category, product business status and variant active status; it may search by name/productCode/SKU without case or Vietnamese-diacritic sensitivity and server-paginates with 10/20/50 selectable rows, default 10. Category uses the same page sizes client-side. Changing size retains applied filters and resets the page. Text, category, product status and variant status are one form draft; only “Tìm kiếm” or Enter on text applies them together. Draft changes leave URL/list/request/page unchanged. Pagination uses applied filters. URL direct/reload/Back/Forward initializes the entire form; clear resets all fields and page. Stale responses do not overwrite newer results, and result range/count plus no-result controls are shown.

## States, accessibility and responsive behavior

- Each data load has loading, empty and error states. Forms show labels, validation errors, submitting state and server/network/forbidden/conflict feedback in Vietnamese.
- Keep errors associated to inputs, status updates announced, buttons and nested category controls keyboard-operable, visible focus and reduced-motion behavior.
- Desktop 1280×800: align a compact category navigation/tree beside the main catalog content; Admin uses tree navigation and a structured product list/editor rather than repeated generic cards. Detail emphasizes the approved image gallery beside variant and price information.
- Mobile 360×800: collapse category/filter navigation into a labeled vertical interaction, present image-led product blocks without horizontal scrolling, and stack detail content. Admin tree and product/variant rows become readable vertical blocks.
- Text/status is never conveyed by color alone. Broken/missing images use neutral fallback; no fake stock indicators.
