# Implementation Plan: Tách layout cửa hàng, xác thực và quản trị; điều hướng theo vai trò

**Branch**: `004-role-based-layouts` | **Date**: 2026-10-19 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/004-role-based-layouts/spec.md`

## Summary

Tổ chức lại SPA hiện có thành StorefrontLayout, AuthLayout và AdminLayout; giữ nguyên catalog/auth API, backend authorization và dữ liệu. CUSTOMER/STAFF/guest dùng storefront; ADMIN chỉ dùng AdminLayout. `/admin` là landing cố định của ADMIN; Admin không được render/điều hướng sang Storefront, `/account` hoặc auth forms. Identity/logout được đặt trong AdminLayout và logout thật hủy session phía server trước khi replace tới `/login`. Guard chờ `/api/auth/me`, kiểm tra role và xử lý `returnTo` an toàn theo role. CUSTOMER `/`, STAFF `/account`; dashboard feature 004 chỉ có shortcuts/hướng dẫn, không metric.

## Technical Context

**Language/Version**: TypeScript 6.0.2, React 19.3, Node.js 24.x (repo engine `>=24 <25`; runtime đã ghi nhận 24.14.1).

**Primary Dependencies**: `react-router` 8.4.0, Tailwind CSS 4.3.3, `radix-ui` 1.8.1, Lucide React 1.57.0, Be Vietnam Pro và các shadcn source primitives hiện có. Không thêm dependency cho feature này.

**Storage**: Không đổi persistence hoặc schema. Dùng `/api/auth/me`, session server-side hiện có và catalog/auth endpoints hiện có.

**Testing**: `node:test` của client; `npm test`, `npm run typecheck`, `npm run build`; browser smoke qua Chrome DevTools Protocol theo patterns hiện có trong `server/test/browser/`. Test auth dùng database riêng hậu tố `_test`, không dùng fixture trên `furniture_dev`.

**Target Platform**: SPA React/Vite trên browser desktop/mobile; kiểm tra 1280×800 và 360×800. Các route public/protected phải hoạt động qua direct URL và Vite SPA fallback.

**Project Type**: npm workspaces web application — `client/` React/Vite, `server/` Express/Mongoose.

**Performance Goals**: Không đặt ngưỡng số liệu mới. Route guard không được render nội dung protected trước khi auth state hoàn tất; chuyển layout không thêm request nghiệp vụ hoặc làm chậm public catalog bằng cách chờ session.

**Constraints**: Không đổi auth/catalog business behavior, endpoint, role matrix hoặc schema. Backend tiếp tục quyết định quyền; frontend guard chỉ kiểm soát trình bày/điều hướng. An toàn `returnTo`, không redirect loop, không lộ nội dung từ history sau logout/401. Giữ D-01–D-04; không thêm cart, checkout, kho, đơn hàng, payment/refund hoặc metric dashboard. Tái sử dụng design tokens, shared components và UI stack hiện có.

**Scale/Scope**: Ba layout; home, product list/detail, login/register, account, dashboard, account management, category management và product/SKU management routes hiện có. Không phát triển workflow mới.

## Constitution Check

*Gate before Phase 0: PASS.*

| Nguyên tắc | Kiểm tra cho feature 004 | Kết quả |
|---|---|---|
| I. Nguồn yêu cầu và minh bạch quyết định | Truy vết spec tới R-01/R-02; role landing, safe internal return, scope dashboard và D-01–D-04 đã được chủ dự án xác nhận. Không còn câu hỏi nghiệp vụ chặn plan. | PASS |
| II. Backend là nguồn thẩm quyền | UI lấy role từ `/api/auth/me`; direct API vẫn giữ `requireAuth`/`requireRole`; guard/menu không được xem là security boundary. | PASS |
| III. Nhất quán kho và thanh toán | Feature không đổi payment, reservation, inventory hoặc transaction; D-01–D-04 được giữ nguyên. | PASS |
| IV. Triển khai theo tính năng có truy vết | Branch hiện tại và setup resolver cùng là `004-role-based-layouts`; artifacts nằm dưới spec 004 và truy vết R-01/R-02. | PASS |
| V. Kiểm chứng và báo cáo trung thực | Plan định nghĩa route/role matrix, auth lifecycle, browser scenarios và responsive checks; không ghi test chạy trước implementation. | PASS |

*Post-design gate: PASS.* Phase 1 không thêm entity/schema/API, không có clarification chưa giải quyết; contracts và quickstart phản ánh hành vi đã xác nhận, còn UI Guidelines update được lập thành deliverable implementation.

## Design Decisions and Implementation Approach

### Route and access map

| Route | Layout | Access / result |
|---|---|---|
| `/` | StorefrontLayout sau khi xác nhận phiên | Guest/CUSTOMER/STAFF; ADMIN replace tới `/admin` trước khi Storefront render. Dữ liệu từ catalog API công khai. |
| `/products`, `/products/:slug` | StorefrontLayout sau khi xác nhận phiên | Guest/CUSTOMER/STAFF; ADMIN replace tới `/admin`. Catalog policy 003 giữ nguyên. |
| `/login`, `/register` | AuthLayout sau khi xác nhận phiên | Guest form; signed-in CUSTOMER/STAFF tới landing/safe return; ADMIN luôn `/admin`, form không render. Register vẫn tạo CUSTOMER và không session. |
| `/account` | StorefrontLayout sau khi xác nhận phiên | CUSTOMER/STAFF own profile/logout; guest chuyển login với `returnTo=/account`; ADMIN replace tới `/admin`. |
| `/admin` | AdminLayout | ADMIN only; dashboard links tới chức năng thật, không có card metric giả. |
| `/admin/catalog/categories`, `/admin/catalog/products`, `/admin/catalog/products/new`, `/admin/catalog/products/:id` | AdminLayout | ADMIN only; giữ nguyên path và gọi API catalog hiện có. |
| `/admin/accounts` | AdminLayout | ADMIN only; compose `AdminStaffForm` và `AdminAccountsPanel`, dùng auth endpoints hiện có. |
| Unknown path | Storefront not-found after role resolution | Guest/CUSTOMER/STAFF see a Storefront 404; ADMIN replace tới `/admin`, không render Storefront. |

Use nested `<Routes>`/`<Route>` and `<Outlet>` in the existing `<BrowserRouter>`; do not migrate to a Data Router in this feature. Storefront/Auth shell selection waits for `AuthProvider.status` so ADMIN does not briefly see the wrong layout. Confirmed signed-out users use public storefront; auth `error` shows retryable pending/service UI rather than assuming signed-out; Admin protected content waits for confirmed ADMIN. Public catalog API remains usable to guests and is not secured behind a frontend session. Backend authorization remains unchanged.

### Post-login routing

Ordinary login defaults are ADMIN → `/admin`, CUSTOMER → `/`, STAFF → `/account`. Validate `returnTo` against known internal routes and the server-confirmed role; ADMIN can return only to `/admin/...` routes, never Storefront, product, account or auth routes. CUSTOMER/STAFF retain their already confirmed permitted Storefront/account paths. Reject external/protocol-relative/malformed paths and auth/guard loops; invalid/forbidden targets use the role's landing. Automatic login/guard redirects use replace. Registration success remains its existing CUSTOMER/no-auto-login flow.

ADMIN cannot access `/`, `/products`, product detail, `/account`, `/login` or `/register`; direct/reload navigation to those paths waits for `/api/auth/me` then replaces to `/admin`. AdminLayout identity/logout replaces the former Storefront return action. Logout success calls the existing auth API, clears user/CSRF memory and replaces to `/login`; failure preserves the Admin session UI with retry.

### Desktop composition

**Storefront (≥1024px)**: two quiet header rows on Canvas/Surface. First row aligns the brand left, a single shared search field in the central flexible region and account/role actions right. Second row is a horizontal category navigation based on real category data. Main content is left-aligned in a max-width 1280px column: a concise storefront introduction, actual categories, and a product grid sourced from catalog API. Home may show the first page of real products with a “Xem tất cả sản phẩm” route to `/products`; no fabricated featured/sales claims. The shared search submits to `/products?q=...`; the list initializes from and synchronizes to this query instead of rendering a duplicate search field, while retaining category/sort/pagination controls. Detail keeps approved image gallery beside product/variant/price information. Footer has only truthful store/product information.

**Auth (≥769px)**: retain the existing AuthLayout split and art decision: art panel about 52%, form panel about 48% with form max-width 440px, header brand/link to store, route-specific heading/form, and explicit success/error/loading feedback. Move route switching from component state to `/login` and `/register`; preserve current form components and semantics.

**Admin (≥1024px)**: full-width workspace, not the centered auth shell. A 256px persistent left sidebar contains dashboard, Catalog (categories/products) and Accounts. Topbar contains current ADMIN identity, breadcrumb context and a real “Đăng xuất” action; brand returns only to `/admin`. No link/action leads to Storefront or `/account`. Main content uses available width up to about 1520px; existing category tree, product list/editor and account forms occupy their own routes. Dashboard shows shortcuts/guidance only; no aggregate metric.

### Mobile navigation and responsive composition

At ≤768px the Storefront header has a compact brand, search action and a labeled menu trigger. A modal Radix Dialog drawer (from already installed `radix-ui`; no new package) holds category links, “Sản phẩm”, role-appropriate account link and, for ADMIN only, “Quản trị”. It closes on route selection, close button or Escape, returns focus to its trigger, has an announced title, scrollable content and no horizontal overflow. At 769–1023px keep the same drawer navigation while allowing wider search/content.

On `/products`, the mobile search action focuses the shared search field rather than opening a second search form. Keep search query in the URL so direct loads and Back/Forward restore the same query; do not alter the catalog API's current search semantics.

Admin mobile uses a 56–64px topbar with labeled menu trigger, current section title/breadcrumb, ADMIN identity where it fits and a visible “Đăng xuất” action. The same Admin sidebar entries open in a modal drawer with no Storefront link; content becomes full width with 16–20px gutters. Existing table/list views retain their mobile block presentation; editor fields stack; account create/list remain separate page sections with visible headings. Logout failure stays in Admin with an actionable retry; success clears client auth memory and uses replace to `/login`. All interactive targets remain ≥44px and focus-visible; reduced-motion is respected.

```text
DESKTOP STORE                 DESKTOP ADMIN
┌ brand ───── search ─ account ┐ ┌ sidebar ┬ topbar / breadcrumb ──────┐
├────── real category links ────┤ │ Home    │ Page title + actions      │
│ introduction / real products  │ │ Catalog │ Wide route content        │
│ image + name + current price  │ │ Accounts│ tables/forms, no fake stats│
└──────────── footer ────────────┘ └─────────┴───────────────────────────┘

MOBILE STORE                  MOBILE ADMIN
┌ brand       search   menu ┐ ┌ section / breadcrumb   menu  store ┐
│ real category/product     │ │ route content, stacked and labeled │
│ one-column detail/list    │ └─────────────────────────────────────┘
└───────────────────────────┘  menu opens labeled, keyboard dialog drawer
```

### Existing-code integration

- `client/src/main.tsx` already owns `BrowserRouter`; `client/src/App.tsx` currently routes catalog and otherwise renders the combined `AuthExperience`. Replace route composition with layout outlet trees, retaining existing public/admin catalog pages and their endpoint paths.
- Rename/generalize `client/src/catalog/CatalogLayout.tsx` into one shared Outlet-based StorefrontLayout and update its existing consumers; do not retain duplicate shells. Keep `client/src/components/AuthLayout.tsx` as the auth shell, adapt it to render nested route content through an Outlet, and isolate it to the two auth routes.
- Add AdminLayout, dashboard, account-management route/page and shared route guards/navigation utilities under `client/src/`; move the existing STAFF form/list composition from root AuthExperience to `/admin/accounts` without changing API functions or server permissions.
- Reuse `AuthProvider`, `AccountPanel`, `LoginForm`, `RegisterForm`, `AdminStaffForm`, `AdminAccountsPanel`, catalog pages/states, `client/src/components/ui/`, Tailwind tokens and Lucide. If the existing component set lacks Dialog wrappers, add one shared wrapper around the already-installed Radix Dialog primitive rather than custom focus-trap code.
- Keep changes client/UI only, plus `docs/UI_GUIDELINES.md`, feature docs and `docs/STATUS.md`. No server endpoint, model, auth session, role, category/product behavior or database change is planned.

## Validation Plan

1. Pure route policy tests cover role defaults, `returnTo` allowlist parsing, external/protocol-relative/malformed/forbidden/auth-loop rejection and query/hash preservation after acceptance.
2. Browser flow matrix covers guest → home/list/detail; customer register/login/account/logout; ADMIN login/dashboard/catalog/accounts/store; STAFF default account/forbidden Admin. Repeat direct route and reload for every implemented route.
3. History/session matrix covers login from a protected URL, Back/Forward around login and logout, `401`/session expiry/account disable while on `/account` and Admin routes, transient `/api/auth/me` failure/retry, reloading after expiry, and no protected content flash or redirect loop. For both signed-in CUSTOMER and STAFF, open `/admin`, `/admin/accounts`, `/admin/catalog/...` directly and call `GET /api/auth/admin/accounts`, `POST /api/auth/admin/staff`, `PATCH /api/auth/admin/accounts/:userId/status`, `GET /api/admin/catalog/categories`, `GET /api/admin/catalog/products`, and `POST /api/admin/catalog/categories`; UI is forbidden and each authenticated non-admin API request returns 403. Verify role is re-read from `/api/auth/me`; 401/403 remain backend-authoritative.
4. Responsive/accessibility walkthrough at 1280×800 and 360×800: keyboard-only open and traverse Storefront/Admin menus; verify accessible name and expanded state, active link, visible focus, modal focus trap if used, Escape/close/route selection, focus restoration, breadcrumb, labels/live status, no horizontal overflow and reduced-motion behavior.
5. Dashboard audit: only working links to catalog and account management; no aggregate metrics even when real, placeholder stats, charts, fake counts or unimplemented CTA.
6. Run `npm test`, `npm run typecheck`, `npm run build`, `npm audit`, existing auth/catalog regression browser scripts and the new feature 004 browser smoke. Any state-changing browser test uses isolated `_test` data and test-only credentials; never write fixtures into `furniture_dev`.

## Project Structure

### Documentation (this feature)

```text
specs/004-role-based-layouts/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── route-navigation.md
│   └── layouts.md
└── tasks.md                 # created by speckit.tasks, not by this plan
```

### Source Code (repository root)

```text
client/src/
├── App.tsx                          # nested route tree and layout outlets
├── layouts/
│   ├── StorefrontLayout.tsx         # replaces/generalizes catalog shell
│   └── AdminLayout.tsx              # sidebar, topbar, breadcrumb, mobile drawer
├── routes/
│   ├── RequireAuth.tsx              # auth-loading/signed-out route state
│   ├── RequireRole.tsx              # role-aware UI guard, not API security
│   ├── ForbiddenPage.tsx            # permitted landing link, no protected payload
│   └── safeReturnTo.ts              # pure internal-path and role validation
├── pages/
│   ├── StorefrontHomePage.tsx
│   ├── AccountPage.tsx
│   ├── AdminDashboardPage.tsx
│   └── AdminAccountsPage.tsx
├── auth/                            # existing forms/provider plus route wrappers
│   ├── LoginRoute.tsx
│   └── RegisterRoute.tsx
├── catalog/                         # existing public and admin catalog pages
└── components/                      # AuthLayout, shared forms and UI primitives

client/test/
└── navigation-policy.test.ts        # pure policy tests; existing test runner

server/src/                           # unchanged by feature 004
└── routes/                           # existing auth/catalog authorization

server/test/browser/
├── role-layouts-fixtures.mjs         # isolated _test ADMIN seed / guarded cleanup
└── role-layouts-smoke.mjs            # CDP route/layout journey smoke
```

Implementation must extend the existing `client` test script to run the new policy test alongside `test/api-response.test.ts`; keep Node's built-in test runner and add no DOM/test dependency.

**Structure Decision**: Keep routing and UI composition in the existing client workspace. Extract shared layout and guard modules only where they represent repeated route-shell/access behavior. Reuse all existing auth/catalog components and APIs; add no server code or data model.

## Complexity Tracking

No constitution violations or new project/dependency layer are planned.
