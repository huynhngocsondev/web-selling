# Quickstart validation — feature 004 layouts and role navigation

This guide describes the implemented layout/role flows and how to re-run them. The recorded results and any unverified checks are summarized in the feature 004 section of `docs/STATUS.md`.

## Prerequisites

- Node 24, npm workspaces, PowerShell, browser and Chrome DevTools Protocol for browser smoke.
- Existing client/server environment configured according to [feature 002 auth quickstart](../002-auth-access/quickstart.md); never print or commit values from `.env`.
- MongoDB for auth/API checks. All fixture-driven tests must use a dedicated database ending `_test`; do not seed, mutate or clean up `furniture_dev`.
- Existing catalog endpoints and feature 003 API behavior remain active. Product content is real catalog data; no demo fixture should be presented as storefront data.

## Start local application

From the repository root, in separate PowerShell sessions:

```powershell
npm run dev:server
```

```powershell
npm run dev:client
```

Open `http://localhost:5173`. Vite's SPA fallback must serve the application for direct opens/reloads of `/products`, `/products/:slug`, `/account`, `/admin`, `/admin/accounts` and the existing catalog Admin paths. Do not configure the Express API's 404 route as a frontend fallback.

## Automated checks

```powershell
npm test
npm run typecheck
npm run build
npm audit
```

Latest verification for feature 004: the complete npm test suite, typecheck, build, audit, existing browser regressions and the full role-layout browser journey passed, including ADMIN-only routing/logout. The production build emits a Vite advisory for a 508.27 kB main JS chunk; it does not fail the build. Exact test topology and checks that remain unverified are recorded in the feature 004 section of `docs/STATUS.md`.

## Real-API browser fixture setup (PowerShell)

Use an isolated, disposable database whose full name matches `webselling_auth_role_layouts_*_test`. Never point either fixture helper or API at `furniture_dev`. The examples below use the local MongoDB replica set; adapt only the connection URI if the test server differs, keeping the named test database at the end of the URI. Do not print or commit temporary credentials or session secrets.

From the repository root, in one PowerShell session:

```powershell
$suffix = [guid]::NewGuid().ToString('N').Substring(0, 8)
$env:AUTH_TEST_DATABASE = "webselling_auth_role_layouts_$($suffix)_test"
$env:MONGODB_TEST_URI = "mongodb://127.0.0.1:27017/$($env:AUTH_TEST_DATABASE)?replicaSet=rs0"
$env:MONGODB_URI = $env:MONGODB_TEST_URI
$env:AUTH_SMOKE_ADMIN_EMAIL = "admin-role-layouts-$suffix@example.test"
$env:AUTH_SMOKE_ADMIN_PASSWORD = "TestOnly-$([guid]::NewGuid().ToString('N'))!"
$env:SESSION_SECRET = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
$env:SESSION_STORE_ENCRYPTION_KEY = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
$env:PORT = '3001'
$env:CLIENT_ORIGIN = 'http://localhost:5174'
$env:VITE_API_BASE_URL = 'http://localhost:3001'
$env:AUTH_APP_URL = 'http://localhost:5174'
$env:AUTH_API_URL = 'http://localhost:3001'
$env:CHROME_DEVTOOLS_URL = 'http://localhost:9222'
$env:STOREFRONT_SCREENSHOT_DIR = Join-Path $env:TEMP "webselling-storefront-$suffix"

node --import tsx --import ./server/test/helpers/setup-env.ts ./server/test/browser/role-layouts-fixtures.mjs seed-admin
node --import tsx --import ./server/test/helpers/setup-env.ts ./server/test/browser/seed-catalog-fixture.mjs

$api = Start-Process -FilePath 'node.exe' -ArgumentList @('--import','tsx','src/index.ts') -WorkingDirectory "$PWD/server" -PassThru
$vite = Start-Process -FilePath 'node.exe' -ArgumentList @('..\node_modules\vite\bin\vite.js','--host','localhost','--strictPort','--port','5174') -WorkingDirectory "$PWD/client" -PassThru
```

Open an isolated Chrome profile with remote debugging on port 9222 and the page `http://localhost:5174/` (example for the standard Chrome install):

```powershell
$profile = Join-Path $env:TEMP "role-layouts-chrome-$suffix"
$chrome = Start-Process -FilePath "$env:ProgramFiles\Google\Chrome\Application\chrome.exe" -ArgumentList @('--headless=new','--disable-gpu','--no-sandbox','--no-proxy-server','--remote-allow-origins=*','--remote-debugging-port=9222',"--user-data-dir=$profile",'--no-first-run','--no-default-browser-check','http://localhost:5174/') -PassThru
```

The role-layout browser smoke does not mock/intercept `/api`; `VITE_API_BASE_URL` must point to the test API at 3001, not the existing development API. Run one of these from the same PowerShell session:

```powershell
node ./server/test/browser/role-layouts-smoke.mjs --scenario=storefront
node ./server/test/browser/role-layouts-smoke.mjs --scenario=customer
node ./server/test/browser/role-layouts-smoke.mjs --scenario=admin
node ./server/test/browser/role-layouts-smoke.mjs --scenario=role-access
node ./server/test/browser/role-layouts-smoke.mjs --scenario=full
node ./server/test/browser/storefront-visual-smoke.mjs
```

`storefront-visual-smoke.mjs` calls the real public catalog API, verifies the permitted project hero asset and parent/child category structure, checks home/list/detail overflow at 1280×800 and 360×800, and saves eight desktop/mobile screenshots under `STOREFRONT_SCREENSHOT_DIR` outside the repository. It uses fixture product records whose image URL is intentionally invalid, so the screenshot checks the honest fallback, not product photography.

The `role-access` and `full` flows create temporary CUSTOMER/STAFF records through real APIs, check guest 401 and authenticated CUSTOMER/STAFF 403 results, and verify STAFF account-disable/session-history behavior. After the scenario exits, stop only the `$api`, `$vite` and isolated Chrome processes started for this run; then drop the exact test database while the API is stopped:

```powershell
Stop-Process -Id $api.Id -Force
Stop-Process -Id $vite.Id -Force
Stop-Process -Id $chrome.Id -Force
node --import tsx --import ./server/test/helpers/setup-env.ts ./server/test/browser/role-layouts-fixtures.mjs cleanup
```

The fixture helper verifies that the resolved MongoDB URI matches `AUTH_TEST_DATABASE` and refuses names outside the feature-specific `_test` pattern. Remove the temporary environment variables after cleanup. Do not run `cleanup` while the test API is connected; it drops only the exact named database.

## Journey and route matrix

At 1280×800 and 360×800, validate:

1. **Guest**: open `/`, search/filter `/products`, verify `q` is reflected/restored by direct URL and Back/Forward, open `/products/:slug`, reload detail, return to list; catalog works without a session and empty/error states contain no fake data/CTA.
2. **CUSTOMER**: register at `/register`; registration does not log in; navigate to `/login`, authenticate, confirm default `/`; open/reload `/account`, logout, then Back/Forward cannot reveal protected account details.
3. **ADMIN**: login always lands at `/admin`; dashboard links to catalog categories/products and `/admin/accounts`; identity and “Đăng xuất” appear in AdminLayout. There are no Storefront links. Opening `/`, `/products`, `/products/:slug`, `/account`, `/login` or `/register` while authenticated redirects with replace to `/admin`. Logout calls the real API, successful logout clears state/replaces to `/login`, and failure retains the Admin session with retry.
4. **CUSTOMER and STAFF forbidden access**: while signed in as each role, open/reload `/admin`, `/admin/accounts` and `/admin/catalog/...`; verify forbidden UI and call `GET /api/auth/admin/accounts`, `POST /api/auth/admin/staff`, `PATCH /api/auth/admin/accounts/:userId/status`, `GET /api/admin/catalog/categories`, `GET /api/admin/catalog/products` and `POST /api/admin/catalog/categories`. Each authenticated non-admin API request returns 403; unauthenticated protected requests return 401.
5. **Protected return**: open `/account` signed out, login with CUSTOMER/STAFF and return only to a permitted target; try external, `//host`, malformed path, auth-loop, unknown, forbidden and Admin targets as CUSTOMER/STAFF. ADMIN return targets must be known Admin routes only; a Storefront/account/auth target falls back to `/admin`.
6. **Session/history**: expire or invalidate a test session while on `/account` and Admin routes, use reload and Back/Forward, verify user/protected data is cleared, public catalog API remains available, and no redirect loop or protected-content flash occurs. After ADMIN logout success, Back cannot show Admin data and direct `/admin` requires login; on logout failure, retry without false success. Use existing test clock/session fixtures, not an eight-hour wait.
7. **Auth service error**: make `/api/auth/me` unavailable temporarily; verify public catalog remains usable, protected content stays hidden, and a retryable service error does not silently treat the account as signed out or loop redirects.
8. **Keyboard and responsive navigation**: at 1280×800 and 360×800, use keyboard only to open/close Storefront and Admin menus, traverse links, verify accessible name and expanded state, active route, visible focus, Escape, focus return, and focus trap while modal; also verify no horizontal overflow and reduced-motion behavior.
9. **Dashboard scope**: inspect all dashboard content and navigation; eight shortcuts follow the current sidebar: categories, products, inventory, shipping, orders, payments, refunds and accounts. No aggregate metric appears, even if real data exists; no nonfunctional future CTA appears. The additional shortcuts target routes implemented after feature 004.

## Existing regression smoke

Use current auth and catalog CDP scripts following their feature quickstarts, with isolated test identities/database:

- `server/test/browser/auth-flow-smoke.mjs`
- `server/test/browser/admin-access-smoke.mjs`
- `server/test/browser/admin-catalog-smoke.mjs`
- `server/test/browser/catalog-entry-live-smoke.mjs`
- `server/test/browser/catalog-flow-smoke.mjs`
- New feature script: `server/test/browser/role-layouts-smoke.mjs`

All regression API/database writes used the named isolated `_test` database and temporary `@example.test` credentials. `catalog-entry-live-smoke.mjs` intentionally fulfills a fake ADMIN identity and Admin GET DTOs in Chrome to isolate the UI entry/navigation check; auth, catalog and role-layout flows were separately exercised against real API responses. Its fake data is not an application fixture. Close the test API before cleanup; never reuse a development ADMIN password or write smoke fixtures to `furniture_dev`.

## Limits

- Feature 004 adds no cart, checkout, inventory, orders, payment/refund, new Staff workbench or dashboard metric definition.
- Backend authorization remains decisive; visual hiding or client route guards do not secure endpoints.
- A production static-host rewrite is not configured by this feature; direct/reload validation is for the current Vite SPA environment unless a hosting target is later selected.
- Screen-reader hardware/software and reduced-motion preferences were not browser-tested in this run; keyboard/focus and responsive checks were run in headless Chrome at the listed viewports.
- The current hero uses the three owner-supplied local photos at `client/public/home-dining-room.webp`, `home-living-room.webp`, and `home-bedroom.webp`. Do not substitute remote reference-site images. Product images may appear only through ADMIN-managed asset URLs already returned by the catalog API.
