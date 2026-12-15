# Tasks: Tách layout cửa hàng, xác thực và quản trị; điều hướng theo vai trò

**Bổ sung 11/12/2026 (mở rộng footer):** [x] Thêm nhóm danh mục lấy từ cây công khai dùng chung, lịch sử vừa xem cho CUSTOMER và ghi chú mua hàng song ngữ. [x] Chrome fixture kiểm mở bộ lọc và active link, giới hạn bốn nhóm, vai trò, trạng thái rỗng, mobile 360px, tiếng Anh và giao diện Tối.

**Bổ sung 11/12/2026 (header):** [x] Theo chỉ dẫn mới nhất, bỏ sticky header Storefront và khoảng đệm theo chiều cao của nó; giữ hành vi ban đầu của panel tóm tắt.

**Bổ sung 11/12/2026 (footer):** [x] Thay ghi chú chân trang bằng footer dùng chung, có link theo vai trò và nhãn Việt/Anh. [x] Chrome fixture: guest/CUSTOMER/STAFF và chuyển hướng ADMIN; từ footer mở danh mục bằng Enter, kiểm trạng thái link và `returnTo`, tải lại ở 360px với tiếng Anh và giao diện Tối.

**Bổ sung 11/12/2026 (R-02):** [x] Dùng API phân trang và lấy một thẻ/danh mục trên `/`, tối đa 8 thẻ/lượt. [x] Chrome với fixture HTTP: danh mục lặp ở dữ liệu đầu, đại diện từ trang API sau, 11 danh mục chia 8 + 3, đúng 8 không có mũi tên, rỗng, phím Enter giữ focus và chiều rộng 360px.

**Input**: Design documents from `specs/004-role-based-layouts/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, and `quickstart.md`.

**Tests**: User explicitly requests real-API end-to-end verification. Add tests before each story's implementation, use the existing Node test runner/CDP patterns, and run test API/browser against a dedicated `_test` database only. Do not use `furniture_dev` for fixtures or cleanup.

**Organization**: Tasks are grouped by the four P1 user stories in `spec.md`. Each task has a path, dependencies, and a completion condition. Browser smoke scenarios must use real Express APIs; do not intercept/mock `/api` responses.

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: Can be performed in parallel with other marked tasks because it edits different files and has no dependency on unfinished work.
- **[Story]**: Maps to a user story from `spec.md`.
- Each task names the exact file path(s) it creates or updates and lists dependencies/DoD in its description.
- Before implementing any UI task, load `.opencode/skills/frontend-design/SKILL.md` and read `docs/UI_GUIDELINES.md`; reuse `client/src/styles/tokens.css`, `client/src/components/ui/`, shared auth components and Lucide. Do not add a UI dependency without revising the plan.

## Phase 1: Setup — test isolation and runners

**Purpose**: Prepare safe, repeatable test support without touching development users/data.

- [X] T001 [P] Add test-only ADMIN seed and guarded cleanup modes in `server/test/browser/role-layouts-fixtures.mjs`; require a `MONGODB_TEST_URI` ending in `_test` and an `AUTH_TEST_DATABASE` matching `webselling_auth_role_layouts_*_test`, load the existing `server/test/helpers/setup-env.ts`, and verify its resolved `config.mongoUri` database equals `AUTH_TEST_DATABASE` before calling `initializeAuthIndexes`/`bootstrapInitialAdmin` (depends on none; done when seed/cleanup refuse mismatched or non-test database names, cleanup drops only that exact database after API shutdown, and temporary credentials/URIs are never logged).
- [X] T002 [P] Extend the client `test` script in `client/package.json` to run both `test/api-response.test.ts` and `test/navigation-policy.test.ts` with the existing Node test runner (depends on none; done when the client test command invokes both files without adding a test dependency).

---

## Phase 2: Foundational — shared navigation, guards and mobile primitive

**Purpose**: Provide route-policy and shell prerequisites required by all user stories. No user-story page is complete until this phase is done.

- [X] T003 Add failing route-policy tests in `client/test/navigation-policy.test.ts` for ADMIN `/admin`, CUSTOMER `/`, STAFF `/account`, authorized internal destinations, and rejection of absolute/external, `//`, malformed, unknown, forbidden, `/login` and `/register` loop targets (depends on T002; done when tests clearly assert each case and fail before T004 implements the policy).
- [X] T004 Implement shared route defaults and safe `returnTo` validation in `client/src/routes/safeReturnTo.ts`, using the authenticated role and the known route allowlist from `specs/004-role-based-layouts/contracts/route-navigation.md` (depends on T003; done when the unit tests pass, pathname/search/hash are retained only for allowed routes, and no untrusted target is navigated).
- [X] T005 Add `RequireAuth` and `RequireRole` route guards in `client/src/routes/RequireAuth.tsx` and `client/src/routes/RequireRole.tsx`, deriving role only from `AuthProvider`/`GET /api/auth/me` and handling loading, confirmed signed-out, service error and forbidden states (depends on T004; done when protected children never render before authorization, service errors offer retry without guessing signed-out, and guards do not replace backend authorization).
- [X] T006 [P] Load the frontend-design skill and audit existing tokens/shared primitives in `.opencode/skills/frontend-design/SKILL.md`, `docs/UI_GUIDELINES.md`, `client/src/styles/tokens.css` and `client/src/components/ui/`; record the palette/type/primitive mapping in `specs/004-role-based-layouts/contracts/layouts.md` before UI work (depends on none; done when the contract points to existing sources and no new UI library is proposed).
- [X] T007 Add shared Radix Dialog wrappers in `client/src/components/ui/dialog.tsx` for modal nav drawers using the installed `radix-ui` package (depends on T006; done when the wrapper exposes trigger/content/title/description/close primitives, accessible trigger name and expanded state, visible focus, modal focus trap when modal, Escape dismissal and focus return without a new dependency).

**Checkpoint**: Route policy tests pass, shared guards block protected content during unresolved auth, and reusable mobile dialog primitives are ready.

---

## Phase 3: User Story 1 — Khách duyệt cửa hàng và sản phẩm (Priority: P1)

**Goal**: Guest `/` is the real-data storefront; `/products` and `/products/:slug` remain public and share one storefront shell.

**Independent Test**: With the isolated API/database running, browse the real seeded category/product data as a guest from `/` to list/detail, search, reload the detail, and use Back/Forward. Empty/error states show no fake products or disabled future cart/checkout actions.

### Tests for User Story 1 (requested; write before implementation)

- [X] T008 [US1] Add the `storefront` scenario to `server/test/browser/role-layouts-smoke.mjs`, asserting real `/api/catalog/categories` and `/api/catalog/products` responses, guest home/list/detail, URL search `q`, direct detail reload, Back/Forward, empty/error feedback and no mock API interception (depends on T001 and T007; done when the scenario runs against the isolated test API and fails on the current combined AuthExperience root).

### Implementation for User Story 1

- [X] T009 [US1] Create `client/src/layouts/StorefrontLayout.tsx` as an Outlet-based shared shell with brand, real category navigation, one search control, role-aware account/Admin actions and truthful footer, reusing current tokens/components (depends on T006-T008; done when public pages can render through one shell and no fake cart/checkout links or duplicate search field appear).
- [X] T010 [P] [US1] Build `client/src/pages/StorefrontHomePage.tsx` from existing public category/product APIs with loading, empty, retry/error and real-product states (depends on T008; done when `/` uses only API-returned content, links to `/products`, and renders no mock product, count or sales claim).
- [X] T011 [US1] Move public listing/detail to `StorefrontLayout` in `client/src/catalog/CustomerCatalogPage.tsx` and `client/src/catalog/ProductDetailPage.tsx`; synchronize search `q` with URL and preserve feature 003 filters, prices, discontinued/ancestor-disabled and inactive-variant behavior (depends on T009; done when direct URL/reload/query Back/Forward work without catalog API/business-rule changes).
- [X] T012 [US1] Wire `/`, `/products`, and `/products/:slug` under the StorefrontLayout in `client/src/App.tsx`, retaining other existing route branches until their story phases migrate them (depends on T009-T011; done when guest direct routes and unknown-route fallback no longer render the old AuthExperience at `/`).
- [X] T013 [US1] Run and fix the `storefront` scenario from `server/test/browser/role-layouts-smoke.mjs` against real API responses at 1280×800 and 360×800 (depends on T012; done when guest browse/search/detail/reload/history passes, keyboard-only Storefront navigation verifies trigger accessible name/expanded state, active link, Enter/Space, Tab order, visible focus, Escape/close, focus return and focus trap if modal, with no horizontal overflow or fake CTA).

**Checkpoint**: User Story 1 works independently for a signed-out guest.

---

## Phase 4: User Story 2 — CUSTOMER auth và account cá nhân (Priority: P1)

**Goal**: Auth routes are separate; CUSTOMER registration/login/session/account/logout retain feature 002 behavior.

**Independent Test**: On an isolated real API, register a CUSTOMER, confirm registration does not establish a session, login to `/`, open/reload `/account`, logout, and verify Back/Forward never restores protected account data.

### Tests for User Story 2 (requested; write before implementation)

- [X] T014 [US2] Add the `customer` scenario in `server/test/browser/role-layouts-smoke.mjs` for real register/login/me/logout APIs, no auto-login after registration, default `/`, account ownership display, direct reload and protected-history denial (depends on T001 and T013; done when assertions fail before route/auth-shell implementation and use only a `_test` identity).

### Implementation for User Story 2

- [X] T015 [P] [US2] Adapt `client/src/components/AuthLayout.tsx` to an Outlet-based auth-only shell and add `client/src/auth/LoginRoute.tsx` plus `client/src/auth/RegisterRoute.tsx` that reuse `LoginForm`/`RegisterForm` and Router links (depends on T014; done when the shell renders nested route content and each route component contains only its existing auth form/navigation, preserving registration's no-auto-login behavior; route wiring is T017).
- [X] T016 [P] [US2] Add `client/src/pages/AccountPage.tsx` around the existing `AccountPanel` for the signed-in user's profile/logout only (depends on T014 and T009; done when the page component contains only personal profile/logout content and no STAFF form, managed-account list, dashboard or catalog admin; route wiring is T017).
- [X] T017 [US2] Wire `/login`, `/register`, and guarded `/account` to their layouts in `client/src/App.tsx`, and change existing auth navigation to real route links in `client/src/auth/LoginRoute.tsx` and `client/src/auth/RegisterRoute.tsx` (depends on T015-T016; done when direct/reload routes work and auth API/session behavior is unchanged).
- [X] T018 [US2] Run and fix the `customer` browser scenario in `server/test/browser/role-layouts-smoke.mjs` using the real isolated API at 1280×800 and 360×800 (depends on T017; done when registration/login/account/logout, expired-session UI and Back/Forward checks pass without touching `furniture_dev`).

**Checkpoint**: User Story 2 can be demonstrated independently after the public storefront is available.

---

## Phase 5: User Story 3 — ADMIN dashboard và quản trị hiện có (Priority: P1)

**Goal**: ADMIN uses a distinct workbench, existing catalog routes and current account controls under AdminLayout.

**Independent Test**: Login with the isolated ADMIN fixture; open/reload `/admin`, categories, product list/editor and `/admin/accounts`; use current account/catalog APIs; verify Storefront/Auth direct/reload redirects to `/admin`, then logout to `/login` and verify Back/Forward does not restore Admin data. Dashboard contains only working shortcuts and guidance.

### Tests for User Story 3 (requested; write before implementation)

- [X] T019 [US3] Add the `admin` scenario in `server/test/browser/role-layouts-smoke.mjs` for real ADMIN login, current catalog/account endpoints, direct/reload paths, Admin navigation/breadcrumb and absence of fake metrics (depends on T001 and T018; original Storefront-return assertion is superseded by the latest owner decision in T040–T045).

### Implementation for User Story 3

- [X] T020 [P] [US3] Create `client/src/layouts/AdminLayout.tsx` with persistent desktop sidebar, topbar, route-derived breadcrumb, active links, wide Outlet content and Radix mobile drawer from `client/src/components/ui/dialog.tsx` (depends on T007 and T019; latest owner decision supersedes the former “Xem cửa hàng” destination; T040–T045 close Admin-only navigation/logout).
- [X] T021 [P] [US3] Create `client/src/pages/AdminDashboardPage.tsx` with working shortcuts to categories, products/SKU and accounts plus brief guidance (depends on T019; done when no aggregate metric is rendered, even if real data is available, and no chart, count or unimplemented CTA appears).
- [X] T022 [P] [US3] Create `client/src/pages/AdminAccountsPage.tsx` composing existing `AdminStaffForm` and `AdminAccountsPanel` without changing their API calls or permissions (depends on T019; done when `/admin/accounts` supports current STAFF creation, CUSTOMER/STAFF list/filter/status flows and exposes no ADMIN target controls).
- [X] T023 [US3] Move existing catalog management views under AdminLayout in `client/src/catalog/admin/AdminCatalogGate.tsx`, `client/src/catalog/admin/CategoryManagementPage.tsx`, `client/src/catalog/admin/ProductManagementPage.tsx` and `client/src/catalog/admin/ProductEditorPage.tsx`; remove `client/src/catalog/CatalogLayout.tsx` only after its last import is gone (depends on T020; done when all current catalog URLs and API behaviors remain intact and no duplicate admin shell remains).
- [X] T024 [US3] Wire `/admin`, `/admin/accounts` and existing `/admin/catalog/...` routes under AdminLayout in `client/src/App.tsx`, removing STAFF/account-management controls from the old root `AuthExperience` in `client/src/App.tsx` (depends on T020-T023; done when admin direct/reload routes work and `/account` remains personal-only).
- [X] T025 [US3] Run and fix the `admin` scenario in `server/test/browser/role-layouts-smoke.mjs` against real API and `_test` fixtures at desktop/mobile widths (depends on T024; dashboard, catalog, accounts, breadcrumbs, management responses, menu keyboard checks and no aggregate metrics passed; T040–T045 subsequently replace the former Storefront-return path with exclusive Admin navigation and logout).

**Checkpoint**: User Story 3 is independently usable by ADMIN without changing any backend permission/API contract.

---

## Phase 6: User Story 4 — STAFF boundary, safe return and protected history (Priority: P1)

**Goal**: STAFF lands at `/account`; all role defaults, return paths, forbidden routes, expiry and history states remain safe and loop-free.

**Independent Test**: Login as isolated STAFF and confirm `/account`; open `/admin`, `/admin/accounts`, and `/admin/catalog/...` directly/reload; assert forbidden UI and actual API 403; test CUSTOMER/ADMIN returns, invalid targets, expiry, logout and Back/Forward.

### Tests for User Story 4 (requested; write before implementation)

- [X] T026 [US4] Add the `role-access` scenario in `server/test/browser/role-layouts-smoke.mjs` for both CUSTOMER and STAFF: create CUSTOMER through registration and STAFF through the test ADMIN's existing `/admin/accounts` flow, capture the target `userId` from the real Admin accounts API while ADMIN is signed in, verify STAFF `/account` landing, then open/reload `/admin`, `/admin/accounts`, and `/admin/catalog/...` and call `GET /api/auth/admin/accounts`, `POST /api/auth/admin/staff`, `PATCH /api/auth/admin/accounts/:userId/status` with that fixture ID, `GET /api/admin/catalog/categories`, `GET /api/admin/catalog/products`, and `POST /api/admin/catalog/categories` using each authenticated role (depends on T001 and T025; done when every listed API returns 403 for CUSTOMER/STAFF, guests receive 401, no response is mocked, and fixtures remain in `_test`).

### Implementation for User Story 4

- [X] T027 [US4] Connect `safeReturnTo` and role defaults to `client/src/routes/RequireAuth.tsx`, `client/src/routes/RequireRole.tsx`, `client/src/auth/LoginRoute.tsx` and `client/src/App.tsx` (depends on T026; done when valid permitted internal paths return after login, invalid/external/forbidden/auth-loop targets fall back to ADMIN `/admin`, CUSTOMER `/`, STAFF `/account`, and signed-in users are redirected away from auth forms with replace semantics).
- [X] T028 [US4] Add a shared forbidden route state in `client/src/routes/ForbiddenPage.tsx` and apply it to `client/src/routes/RequireRole.tsx` (depends on T027; done when CUSTOMER/STAFF receive a clear allowed-return link without protected DTOs, and backend authorization remains unchanged).
- [X] T029 [US4] Finalize role-aware nav, active state and session/error/history behavior in `client/src/layouts/StorefrontLayout.tsx`, `client/src/layouts/AdminLayout.tsx`, `client/src/routes/RequireAuth.tsx` and `client/src/routes/RequireRole.tsx` (depends on T027-T028; done when STAFF has no Admin entry, auth loading never flashes protected controls, transient auth error offers retry, and logout/401/account-disable followed by Back/Forward cannot reveal protected content or loop redirects).
- [X] T030 [US4] Run and fix the `role-access` scenario in `server/test/browser/role-layouts-smoke.mjs` with API-backed CUSTOMER/STAFF/ADMIN test identities (depends on T029; done when role defaults, both non-admin forbidden UIs, every listed server 403, return-target cases and session/history assertions pass).

**Checkpoint**: User Story 4 proves role-specific navigation does not widen permissions.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Document the finalized three-shell design and validate complete journeys/accessibility/regressions.

- [X] T031 Update `docs/UI_GUIDELINES.md` after the implemented structures are final, documenting StorefrontLayout/AuthLayout/AdminLayout usage, desktop/mobile menus, active links, breadcrumb, spacing/tokens and keyboard/focus behavior (depends on T013, T018, T025 and T030; done when the guide describes the real implementation, not future proposals, and no token values are duplicated in page CSS).
- [X] T032 Complete the `full` scenario in `server/test/browser/role-layouts-smoke.mjs` as one cross-screen real-API journey: guest browse → CUSTOMER register/login/account/logout → ADMIN login/dashboard/catalog/accounts and create a test STAFF through `/admin/accounts` → STAFF login `/account`; for both CUSTOMER and STAFF also visit Admin routes and call the Admin endpoints listed in T026; include direct URL, reload, Back/Forward, expiry/403, keyboard-only Storefront/Admin drawer interactions, trigger accessible name/expanded state, active links, Enter/Space, Tab order, focus-visible, Escape, focus return and modal focus trap, at 1280×800 and 360×800 (depends on T013, T018, T025 and T030; the full journey and this earlier layout map passed before the updated ADMIN isolation decision; rerun that decision in T040–T045).
- [X] T033 Run `npm test`, `npm run typecheck`, `npm run build`, `npm audit`, auth/catalog browser regressions and `node server/test/browser/role-layouts-smoke.mjs --scenario full`; document fixture setup/scenario invocation in `specs/004-role-based-layouts/quickstart.md`, record actual results/limits and update the feature 004 section of `docs/STATUS.md` (depends on T031-T032; done when tests/build/browser checks are reported accurately, test DB is cleaned without touching development records, and D-01–D-04/auth/catalog behavior remain unchanged).

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: no dependencies; T001 and T002 can run in parallel.
- **Foundational (Phase 2)**: follows setup. Route-policy tests must precede policy implementation; the frontend-design audit precedes all UI implementation; shared guards/dialog are prerequisites for story layouts.
- **User Stories (Phases 3–6)**: depend on Foundation. The implementation order is US1 → US2 → US3 → US4 because account uses StorefrontLayout, ADMIN routes reuse auth login and current catalog/account surfaces, and Staff/forbidden/history validation spans those routes. Story components can still be developed in parallel where marked `[P]`.
- **Polish (Phase 7)**: depends on all four story checkpoints; updates UI_GUIDELINES and runs the full real-API journey/regression suite.

### User Story Dependencies

- **US1 (P1)**: after Foundation; no dependency on a signed-in role. Delivers guest Storefront and current public catalog routes as the MVP.
- **US2 (P1)**: after US1 because `/account` uses StorefrontLayout; reuses feature 002 AuthProvider/forms/API.
- **US3 (P1)**: after US2 because Admin login uses the separate auth route; catalog/account APIs already exist. Latest owner decision keeps Admin navigation exclusive from Storefront.
- **US4 (P1)**: after US2 and US3 because staff/forbidden/return/history behavior spans login, account, dashboard, catalog and account-management routes.

### Within Each User Story

- Write the requested story-specific browser scenario first and confirm it fails for the missing behavior before implementing that story.
- Reuse the fixture helper and real server APIs; never intercept `/api` responses in role-layouts smoke tests.
- Complete page/layout components before wiring their routes into `client/src/App.tsx`; verify all existing paths still resolve.
- Run the independent scenario for the story before moving to the next phase.

### Parallel Opportunities

- Setup T001 and T002 edit separate test-support/package files.
- Foundation T003 route-policy tests and T006 frontend design/token audit are independent; T007 dialog wrapper follows the audit while policy implementation follows T003.
- After the US1 failing test, T009 StorefrontLayout and T010 home page are separate files; T011 depends on the layout and T012 wires the completed pages.
- After the US2 failing test, T015 AuthLayout/auth routes and T016 AccountPage are separate files; T017 performs the shared App route integration afterward.
- After the US3 failing test and AdminLayout, T021 DashboardPage, T022 AdminAccountsPage and T023 catalog page migration can be worked on in separate component files; T024 integrates them in App.
- Do not parallelize tasks editing `client/src/App.tsx`, `server/test/browser/role-layouts-smoke.mjs`, or `docs/STATUS.md`.

---

## Parallel Example: User Story 3

```text
After T019 (the admin scenario exists and fails):

Task: T021 — AdminDashboardPage.tsx, real shortcuts/guidance only
Task: T022 — AdminAccountsPage.tsx, compose existing account components
Task: T020 — AdminLayout.tsx, desktop shell and mobile drawer

After T020 completes, run T023 to migrate current catalog management pages. Then run T024 to wire all admin routes once in App.tsx, followed by T025 browser validation.
```

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Setup and Foundation: isolated test DB fixture, client route-policy test runner, safe route helpers, guards and shared Dialog primitive.
2. Complete US1: real-data Storefront home, product list/detail under one layout, direct/reload/query/history behavior.
3. **Stop and validate** the guest journey with the real API and test-only catalog fixtures before implementing authentication/admin shells.

### Incremental Delivery

1. Add US1 guest storefront and validate it independently.
2. Add US2 login/register/account and CUSTOMER lifecycle without changing feature 002 APIs.
3. Add US3 Admin workbench, existing catalog routes and account management; keep dashboard free of fake metrics. The later owner decision makes the Admin workbench exclusive to ADMIN and removes Storefront navigation from AdminLayout.
4. Add US4 role guards/safe return/STAFF boundary and history/session validation.
5. Update UI_GUIDELINES, run complete API-backed cross-screen smoke and regression checks, then update STATUS with evidence.

## Notes

- [P] means different files and no dependency on an unfinished task; shared `App.tsx`, `role-layouts-smoke.mjs` and STATUS edits remain sequential.
- Test fixtures use a uniquely named `webselling_auth_role_layouts_*_test` database and temporary credentials from environment variables; fixture cleanup refuses any database outside that exact pattern.
- No task adds cart, checkout, inventory, orders, payment/refund, dashboard metrics, a new Staff workbench, auth/catalog API changes, role permissions or schema changes. D-01–D-04 remain unchanged.

## Phase 8: Storefront visual refinement — owner reference `nhaxinh.com`

**Scope**: visual refinement of Storefront only on the current feature branch. Nhà Xinh is a composition reference, not an asset/content source. Retain the forest/walnut palette, Be Vietnam Pro, real catalog/auth APIs and all role/business boundaries. ADMIN dashboard is outside this visual pass.

- [X] T034 Review the current homepage at `https://nhaxinh.com/`, capture baseline project Storefront screenshots at desktop/mobile using the real isolated catalog API, and inspect the existing `client/public/interior-room.svg`/OFL and asset policy (no source assets copied; done when reference structure, current UI baseline, and available versus missing permitted photography are recorded in `docs/STATUS.md`).
- [X] T035 Update `docs/UI_GUIDELINES.md` with the reference-derived but project-specific visual direction: centered container, compact bounded-search header, role-aware hierarchical category menus, original interior-room hero illustration, real-API category/product sections, unified list/detail composition and asset/contrast/accessibility constraints (depends on T034; done before component styling starts and explicitly records that no licensed product photography was supplied).
- [X] T036 Refine `client/src/layouts/StorefrontLayout.tsx` into a compact centered header with bounded search and desktop hierarchical category navigation plus equivalent nested mobile drawer navigation (depends on T035; done when parent/leaf relationships remain clear and account/Admin actions, active state, keyboard, search query and auth behavior are preserved).
- [X] T037 Rework `client/src/pages/StorefrontHomePage.tsx` into an image-led hero using the existing project-owned `client/public/interior-room.svg`, CTA “Khám phá sản phẩm”, grouped categories/children and API-backed product selection (depends on T034-T036; done when no fixture-specific text, fake metric/offer/review or unauthorized photo is added, the CTA opens `/products`, and real loading/empty/error behavior remains).
- [X] T038 Align `client/src/catalog/CustomerCatalogPage.tsx` and `client/src/catalog/ProductDetailPage.tsx` with the Storefront visual language; display category parent/child hierarchy accurately and use a shared real-data product card if it reduces duplication (depends on T036-T037; done when filters, search, pagination, price/variant/image fallback, direct routes and catalog rules remain unchanged).
- [X] T039 Capture and visually inspect screenshots of home, listing and detail at desktop/mobile; run real-API storefront smoke, feature 004 role/access smoke, auth/catalog regressions and relevant typecheck/build; update `docs/STATUS.md` with evidence, actual allowed assets and any missing-photography limitation (depends on T036-T038; done when visual review is recorded and screenshots are stored outside the repository).

## Phase 9: ADMIN/storefront separation and server-backed logout — latest owner decision

**Scope**: supersedes the previous feature 004 decision that ADMIN could use an “Xem cửa hàng” action. CUSTOMER, STAFF, public catalog APIs and backend permission rules remain unchanged.

- [X] T040 Update `specs/004-role-based-layouts/spec.md`, `plan.md`, both `contracts/`, `quickstart.md`, `docs/WEBSITE_BLUEPRINT.md`, `docs/UI_GUIDELINES.md` and this task list for the latest ADMIN-only workspace/logout decision (depends on no code; done when ADMIN cannot return to Storefront or `/account`/auth forms, safe return excludes Storefront for ADMIN, the Admin brand points to `/admin`, identity/logout live in AdminLayout, and STAFF/CUSTOMER/guest behavior remains as confirmed).
- [X] T041 Add/update unit and real-API browser assertions in `client/test/navigation-policy.test.ts`, `server/test/browser/role-layouts-smoke.mjs` and affected regression smoke scripts for ADMIN Storefront/auth-route redirects, rejected Admin `returnTo`, logo/menu boundary, server logout success/failure, post-logout Back/Forward denial, CUSTOMER/STAFF unchanged and guest public catalog (depends on T040; done when assertions fail against the previous cross-layout navigation/logout flow and touch only isolated `_test` fixtures).
- [X] T042 Enforce role-exclusive navigation in `client/src/routes/safeReturnTo.ts`, add auth-restoration gates as needed in `client/src/routes/RequireAuth.tsx`/new guest/storefront guard, and update route nesting in `client/src/App.tsx` so ADMIN cannot render Storefront/Auth routes while CUSTOMER/STAFF/guest continue to use their confirmed paths (depends on T041; done when unresolved session state shows a neutral pending state, transient auth failure offers retry without guessing signed-out, and redirects replace history without loops).
- [X] T043 Update `client/src/layouts/AdminLayout.tsx` to remove all Storefront links, keep brand navigation at `/admin`, expose current ADMIN identity plus desktop/mobile “Đăng xuất”, call the real logout API and show retryable failure without false success (depends on T041-T042; done when successful logout clears user/CSRF memory then replaces to `/login`, logout failure retains Admin session, and ADMIN can authenticate again to `/admin`).
- [X] T044 Update feature 004 and existing auth/catalog browser regressions for the changed ADMIN route journey; ensure no Storefront link remains in Admin components, role defaults/permissions and public catalog API availability remain unchanged (depends on T042-T043; done when UI navigation, direct route/reload, CUSTOMER/STAFF forbidden and public guest API checks pass).
- [X] T045 Run isolated real-API ADMIN logout/redirect/history tests, `npm test`, `npm run typecheck`, `npm run build`, `npm audit`, full role-layout and auth/catalog browser regressions; inspect final desktop/mobile screenshots, update quickstart/STATUS and record any asset/test limits (depends on T044; done when all tasks in this owner-decision refinement are verified, fixture DB is cleaned and no development DB/process is altered).

## Phase 11: Owner-supplied home hero slideshow

- [X] T046 Replace the homepage hero illustration with the three owner-supplied room photos, rotate every five seconds, add keyboard-accessible manual controls, respect reduced motion and document desktop/mobile verification. Client tests 35/35 and build pass. Browser verified all three optimized images load, automatic transition occurs after 4,991ms, navigation works, reduced motion stays on one image for 5.1s, and the 360px mobile layout has no horizontal overflow.
- [X] T047 Refine the hero carousel controls to the owner's reference: remove pause/play, overlay compact previous/next and slide indicators, expand the active indicator and fill its progress over five seconds before advancing. Preserve manual keyboard navigation and reduced-motion behavior. Client tests 35/35 and build pass. Browser verified only five controls remain, the active indicator is 32px versus 8px inactive, its animation duration is 5s, autoplay advances after 4,988ms, mobile remains overflow-free and reduced-motion keeps the image unchanged for 5.1s.
- [X] T048 Refine the carousel to one transparent-background image-selection button per slide, with no previous/next arrows; retain the expanding active progress bar, five-second automatic rotation, keyboard selection and reduced-motion behavior. Client tests 35/35 and build pass. Browser verified exactly three image buttons, transparent button background, no arrows, 32px active versus 8px inactive indicator, five-second progress, keyboard selection, automatic rotation, reduced-motion behavior and no horizontal overflow at 360px.

## Phase 10: Shared interaction affordance and structured management panels

**Scope**: project-wide visual interaction clarity without business/API/permission changes; the strongest table/panel work is applied to existing catalog/account/admin controls.

- [X] T046 Update `client/src/components/ui/button.tsx`, `client/src/components/ui/select.tsx`, `client/src/components/FormMessage.tsx`, icon-only controls and `docs/UI_GUIDELINES.md`/`AGENTS.md` with persistent normal-state Button borders/variants, hover/focus/pressed/loading/disabled feedback, accessible title for icon-only controls, non-interactive status badges and block alerts (depends on current UI audit; done when shared primitives provide the visual rule, not per-page overrides; shared Button/Select states and alert action slot implemented and verified by typecheck/build/browser).
- [X] T047 Restructure `client/src/catalog/admin/CategoryManagementPage.tsx` into bordered white list/form panels, aligned desktop Name/Status/Actions columns, separated row actions, selected edit state, visibly hierarchical child rows and labeled mobile blocks; replace the technical save helper (preserve current category flows/API; desktop screenshot confirms all columns/actions visible at 1280px, mobile cards are labeled).
- [X] T048 Apply shared action/panel conventions to `client/src/catalog/admin/ProductManagementPage.tsx`, `ProductEditorPage.tsx`, `VariantEditor.tsx`, `client/src/auth/AdminAccountsPanel.tsx`, `AdminStaffForm.tsx` and `client/src/pages/AdminDashboardPage.tsx`; keep navigation as links, actions as buttons, badges informational and rows/groups aligned (real-API browser smoke and screenshots pass; account panels stack at 1280px to retain table width).
- [X] T049 Audit existing Storefront/Auth and remaining shared actions for hover-only or text-like controls, add visible baseline link/button distinction and user-facing helper text without adding fake features or changing route/auth/catalog behavior (shared links, search/menu/password controls and helper copy reviewed; existing route/API behavior retained).
- [X] T050 Capture/inspect desktop and mobile screenshots of category/product/account/admin/storefront surfaces; run existing real-API UI/API flows, keyboard/focus checks, `npm test`, typecheck/build/audit, update `docs/STATUS.md`, and verify no API/permission/D-01–D-04 changes (depends on T046-T049; Chrome screenshots reviewed, auth/admin/catalog/storefront browser smokes pass, 20 client + 11 server unit + 10 integration tests pass, typecheck/build pass, audit has 0 vulnerabilities, isolated `_test` fixtures cleaned).

## Phase 11: Convergence

- [X] T051 Disable the Select popup’s zoom/slide animation when `prefers-reduced-motion` is active and verify its reduced-motion behavior in the shared primitive (HIGH; per FR-012, plan.md validation step 4 and docs/UI_GUIDELINES.md reduced-motion rule; complete: the shared trigger disables transitions and the popup disables animation/duration/transitions under reduce; the guideline now records this behavior; Chrome CDP confirmed computed animation `none`/`0s`, keyboard selection and restored visible focus).
- [X] T052 Align the unknown-path entry in `specs/004-role-based-layouts/contracts/route-navigation.md` with the plan and ADMIN-only route policy: unknown Admin URLs replace to `/admin`, while guest/CUSTOMER/STAFF receive the Storefront not-found state (LOW; per plan.md route decision and FR-008/FR-011; contract aligned; existing code unchanged; real-API browser scenario verifies all four roles).
