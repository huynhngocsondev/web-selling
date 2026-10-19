# Research — feature 004 role-based layouts

## Decisions

### 1. Keep React Router declarative mode and compose nested layout routes

**Decision:** Keep the existing `<BrowserRouter>` in `client/src/main.tsx` and declarative `<Routes>/<Route>` in `client/src/App.tsx`. Nest routes under pathless or path-bearing layout routes and render matched pages with `<Outlet />`.

**Rationale:** The current application already uses React Router 8.4.0 in Declarative mode. Layout composition and direct client-side route matching need no loader/action or data-router migration. This is the smallest change and retains existing URL paths. React Router's official Routing documentation covers nested routes, pathless layout routes, index routes and outlet rendering.

**Alternatives considered:**
- Migrate to `createBrowserRouter`/Data Router: not needed for this UI reorganization, would widen the feature and force data-loading/API work into an unrelated router migration.
- Keep a wildcard route rendering the old combined `AuthExperience`: rejected because it continues to conflate auth, account and Admin content and cannot provide distinct shells.

### 2. Guard UI from the existing server-confirmed AuthProvider state

**Decision (updated by the latest owner direction):** Use the existing `AuthProvider` states (`loading`, `signed-out`, `signed-in`, `error`) and `/api/auth/me`; do not add local-storage identity, a new session mechanism, or auth endpoint changes. Wait for auth resolution before selecting/rendering Storefront/Auth/Admin shells so ADMIN never flashes in Storefront. Auth error remains neutral/retryable. Catalog APIs stay public and guests can use them after the route session check resolves signed-out.

**Rationale:** `AuthProvider` already starts in loading state, resolves current account from the server, clears in-memory auth on 401/invalidation, and carries the server DTO role. Existing backend routes enforce session, account status, role and CSRF. React Router guards only shape navigation/UI; direct API requests stay protected by server middleware.

**Alternatives considered:**
- Store role/session validity in local storage: rejected because it is stale client-controlled state and conflicts with the server-side session contract.
- Replace backend role checks with protected routes/menu visibility: rejected; violates the constitution and feature 002 security boundary.
- Treat a failed auth restoration as signed-out to keep the shell visible: rejected because an ADMIN session may still exist and must not flash the Storefront layout.

### 3. Validate safe return routes and use confirmed role defaults

**Decision (updated):** Carry a requested internal destination as a `returnTo` query value when a guest is redirected from a protected route; revalidate after login against known app routes and the authenticated role. ADMIN return targets are restricted to Admin routes only; Storefront, `/account`, `/login`, `/register`, external, protocol-relative, malformed, forbidden and auth-loop targets are rejected. Use replace navigation for automatic guard/landing redirects. Defaults remain ADMIN `/admin`, CUSTOMER `/`, STAFF `/account`.

**Rationale:** A query value survives direct navigation and reload. React Router documents that redirect helpers can navigate to external domains and user-provided redirect values must be validated. Declarative mode uses `<Navigate replace>`/`useNavigate(..., { replace: true })`; browser history is not an authorization source. The owner's route destinations and safe internal return decision are already recorded in spec 004 and blueprint.

**Alternatives considered:**
- Blindly navigate to a submitted URL: rejected as an open-redirect risk.
- Use only `location.state`: rejected as the only transport because direct entry/reload may not preserve it; it could be accepted only as a secondary hint after identical validation.
- `navigate(-1)` as login success behavior: rejected because browser history may be empty or point outside the intended app flow.
- Choose new role destinations or a Staff workbench: rejected; STAFF `/account` is owner-confirmed and this feature adds no Staff permission.

### 4. Use existing Radix Dialog primitive for mobile navigation drawers

**Decision:** Use the `Dialog` primitive exported from the installed `radix-ui` package when implementing modal mobile Storefront/Admin drawers, wrapped as a reusable shared component if the project lacks one. Add no dependency and do not build a custom focus trap.

**Rationale:** The project already wraps the same consolidated `radix-ui` package for Select and Slot. Official Radix Dialog documentation states that modal content traps focus, announces title/description, closes with Escape and returns focus to its trigger. These behaviors fit the requested keyboard-operable, dismissible mobile menu.

**Alternatives considered:**
- A hand-built `position: fixed` overlay: rejected for focus management and inert-background edge cases.
- A simple in-flow disclosure: could work for a small navigation list, but does not meet the blueprint's drawer-style mobile treatment as directly.
- Add another menu/dialog dependency: rejected because the installed primitive is sufficient.

### 5. Keep persistence and server contracts unchanged

**Decision:** No schema, endpoint, role, auth/session or catalog behavior changes. Home reuses `GET /api/catalog/categories` and `GET /api/catalog/products`; Admin accounts reuse `/api/auth/admin/staff`, `/api/auth/admin/accounts`, `/api/auth/admin/accounts/:userId/status`; Admin catalog preserves current endpoints. Admin logout calls the existing `POST /api/auth/logout` and follows its server result; no new logout API is needed.

**Rationale:** The feature reorganizes routes/layout/navigation, and R-01/R-02 screen usage. The existing APIs already provide the necessary data. No cart, checkout, inventory, order, payment/refund or Q-08 metrics are in scope.

**Alternatives considered:** Add aggregate dashboard endpoints or new account APIs: rejected because no metric definition is approved and current interfaces already support the real shortcuts/pages.

### 6. Validate route policy in unit tests and journeys in browser smoke

**Decision:** Add pure client tests for role default/return-path policy using the existing Node test runner, and a Chrome CDP browser smoke for route hierarchy, role journeys, reload/history, session expiry presentation and responsive navigation. Re-run existing auth and catalog regression checks.

**Rationale:** `client/package.json` uses Node's built-in test runner and currently has no DOM testing dependency. Pure policy tests do not require new packages; CDP scripts are an established project convention for actual SPA route and responsive behavior.

**Alternatives considered:** Add a new component-test or browser-automation framework: deferred because it is unnecessary to validate this feature and would add dependency/tooling scope. If implementation uncovers a test gap, reassess explicitly rather than silently adding tooling.

## Verified references

- React Router `react-router` exact version 8.4.0 is declared in `client/package.json` and locked in root `package-lock.json`. The official npm registry record at `https://registry.npmjs.org/react-router/8.4.0` reports version 8.4.0 and Node `>=22.22.0`; the project's Node 24 engine satisfies it. The npmjs package page returned HTTP 403, so the version metadata was checked from the registry endpoint and lockfile instead.
- React Router v8 [Routing](https://reactrouter.com/start/data/routing), [`Outlet`](https://reactrouter.com/api/components/Outlet), [`redirect`](https://reactrouter.com/api/utils/redirect), and [`useNavigate`](https://reactrouter.com/api/hooks/useNavigate) docs: nested/pathless layout routes, child rendering, external redirect warning, replace/history behavior.
- Radix UI official [Dialog](https://www.radix-ui.com/primitives/docs/components/dialog) docs: modal focus behavior, title/description announcements, Escape and trigger focus restoration.
- React official [You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect): keep interaction-driven work in event handlers, retain Effects for external synchronization, and clean up asynchronous fetch effects to avoid stale responses.
- Latest owner decision (2026-10-19): ADMIN has an exclusive Admin workspace, no route/menu action to Storefront/account/auth screens; Admin identity and real logout stay in AdminLayout; successful logout clears state/replaces to login, failures remain retryable. CUSTOMER/STAFF and guest public catalog behavior stay unchanged.
- Project sources read: `AGENTS.md`, `docs/PROJECT.md`, `docs/REQUIREMENTS.md`, `docs/STATUS.md`, `docs/WEBSITE_BLUEPRINT.md`, `docs/UI_GUIDELINES.md`, `specs/004-role-based-layouts/spec.md`, `.specify/memory/constitution.md`, `client/src/App.tsx`, `client/src/main.tsx`, auth/catalog components and API routes.

## Clarification status

No `NEEDS CLARIFICATION` items remain. STAFF landing, normal destinations, authorized internal return handling, exclusive ADMIN navigation/logout, dashboard scope, D-01–D-04 and the no-new-Staff-permission boundary are owner-confirmed. Detailed UI arrangement and code organization are technical plan decisions, not new business requirements.
