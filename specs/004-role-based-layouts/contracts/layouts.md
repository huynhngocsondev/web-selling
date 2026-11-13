# Layout and Responsive UI Contract — feature 004

Copy is Vietnamese. Reuse `docs/UI_GUIDELINES.md`, `client/src/styles/tokens.css`, Tailwind utilities, existing shadcn source components and Lucide. Keep the furniture showroom character from the existing guidelines; real product assets/content are the visual subject, not generic dashboard decoration.

## StorefrontLayout

**Desktop (≥1024px)**

```text
┌ brand             bounded search field         account ┐
├──────────── real category links / navigation ──────────────┤
│ max 1280px content: intro → real products / route content   │
└──────────────────────── truthful footer ────────────────────┘
```

- `/` uses actual public category/product API data. It may present the first real result page and link to `/products`; do not claim “featured”, sales volume or popularity without an API/source.
- A single shared header search submits to `/products?q=...`; `/products` hydrates the search from the URL and synchronizes query changes so direct loads and Back/Forward preserve it. Category, sort and pagination remain in the list content; do not duplicate the search field there. The existing catalog API search semantics remain unchanged. `/products/:slug` retains current image, availability and variant display policy.
- Account action is `/login` while signed out and `/account` for signed-in CUSTOMER/STAFF. ADMIN never renders Storefront and never receives a Storefront/Auth navigation link.
- After `GET /api/auth/me` confirms an ADMIN session, opening `/`, `/products`, `/products/:slug` or `/account` redirects with replace to `/admin` before the Storefront shell/content is rendered.
- Main content aligns left in a readable max-width area; use existing token spacing/surfaces and current catalog empty/loading/error components.

**Mobile (≤768px)**

- Header: brand, search action and an icon button with accessible name and `aria-expanded` for the navigation dialog. On `/products`, search action focuses the shared search field rather than opening a duplicate.
- Drawer content: close control/title, real parent/child category groups, “Sản phẩm” and account route for guest/CUSTOMER/STAFF. ADMIN cannot enter Storefront and has no Storefront menu entry. Trigger has an accessible name and `aria-expanded`; links expose their accessible name and active route state. Enter/Space opens, Tab/Shift+Tab follows reading order (and stays inside while modal), Escape/close/route selection closes the drawer, and focus returns to the trigger.
- Home/list content stacks into one-column or existing responsive product grid; product detail stacks gallery before variant/price details. No horizontal page overflow at 360px.

## AuthLayout

- Only `/login` and `/register`; preserve the existing art/form split, brand and form width, field labels, error/status semantics and reduced-motion behavior. Owner-approved site-wide typography uses the existing Admin system-font stack and type roles described in `docs/UI_GUIDELINES.md`.
- Desktop: existing approximately 52% art / 48% form split, form max-width 440px. Mobile: form first, art hidden or short decorative crop below; no side-by-side narrow form.
- Guest route links are real `/login` and `/register` links, and a visible link returns to `/`. Authenticated CUSTOMER/STAFF are replaced to their role landing; authenticated ADMIN is replaced to `/admin` before AuthLayout/form render. The auth form behavior, error copy and registration-not-login behavior remain as feature 002.

## AdminLayout

**Desktop (≥1024px)**

```text
┌ 256px sidebar ┬ 64px topbar: breadcrumb / Admin identity / Đăng xuất ┐
│ Dashboard     ├────────────────────────────────────────────────────────┤
│ Catalog       │ route heading + page actions                            │
│  Categories   │ wide workspace: category tree / product table / forms   │
│  Products     │ existing data states; no fake cards or aggregate stats  │
│ Accounts      │                                                         │
└───────────────┴─────────────────────────────────────────────────────────┘
```

- Sidebar items are only `/admin`, current category/product management routes, and `/admin/accounts` because these functions exist.
- AdminLayout brand always returns to `/admin`. Topbar shows current ADMIN identity and a real “Đăng xuất” action; it contains no Storefront/Auth link. Breadcrumbs are derived from the matched route and use Vietnamese labels.
- Successful logout waits for `POST /api/auth/logout`, clears auth identity/CSRF memory and replaces the route to `/login`. Failure displays a retryable message and keeps the session/UI; it is never reported as successful.
- Dashboard is a concise workbench index with actionable links and guidance. No metric cards, fake counts, charts, mock data, or inactive future-function links.
- Account management presents STAFF creation and CUSTOMER/STAFF list/status controls in their own `/admin/accounts` route; `/account` contains only the current user's profile and logout.

**Tablet and mobile (≤1023px)**

- Topbar has a labeled menu trigger, current route title/breadcrumb, current ADMIN identity and a “Đăng xuất” action. A modal drawer contains the same Admin sidebar tree and close control; it has no link to Storefront.
- Drawer is scrollable when needed; Escape, close control and route selection close it; focus is trapped while modal, title is announced, focus returns to trigger. Its trigger exposes accessible name and expanded/collapsed state; each sidebar link exposes active/current state. Use the installed Radix Dialog primitive through a shared wrapper, not a hand-built trap.
- Content uses full width with 16–20px gutters. Existing account/catalog tables retain the already implemented vertical mobile block form; forms stack, headings/actions remain visible, and no horizontal overflow is introduced.

## Shared state and accessibility

- While authentication loads, show a neutral pending state instead of the wrong shell; do not flash protected children or role-only navigation. Once signed out, guest Storefront remains usable and public catalog API behavior is unchanged.
- Loading/empty/error/forbidden and success are distinct. Preserve `FormField`, `FormMessage`, `LoadingStatus`, accessible labels, live status, keyboard order, focus-visible, non-color-only status and existing API feedback.
- Navigation links remain links; menu open/close remains buttons with accessible name and expanded state; active route has an accessible current-page indication. Keyboard-only users can traverse menus, open/close drawers, see focus, and return to the trigger after closing. Respect reduced motion and minimum 44×44px target guidance.
- Responsive browser checks: 1280×800 and 360×800; intermediate/tablet behavior is checked at 768px/900px as an additional breakpoint boundary.
