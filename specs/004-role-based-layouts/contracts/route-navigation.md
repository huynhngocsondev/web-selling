# Route and Navigation Contract — feature 004

All paths below are client-side SPA routes. Direct open and reload must resolve through the Vite SPA fallback in development. A production host is not configured in this feature; any future static host must provide an equivalent fallback without rewriting `/api` requests.

## Route table

| Path | Shell | Guest | CUSTOMER | STAFF | ADMIN |
|---|---|---|---|---|---|
| `/` | StorefrontLayout after session resolution | Home/catalog | Home/catalog | Home/catalog | Replace to `/admin`; no Storefront render |
| `/products` | StorefrontLayout after session resolution | Read-only list/search | Read-only list/search | Read-only list/search | Replace to `/admin`; no Storefront render |
| `/products/:slug` | StorefrontLayout after session resolution | Read-only detail | Read-only detail | Read-only detail | Replace to `/admin`; no Storefront render |
| `/login` | AuthLayout after session resolution | Login form | Replace to `/` or safe permitted CUSTOMER target | Replace to `/account` or safe permitted STAFF target | Replace to `/admin`; no Auth form render |
| `/register` | AuthLayout after session resolution | Register CUSTOMER | Replace to `/` | Replace to `/account` | Replace to `/admin`; no Auth form render |
| `/account` | StorefrontLayout after session resolution | Login redirect with `returnTo` | Own profile/logout | Own profile/logout | Replace to `/admin`; no `/account` render |
| `/admin` | AdminLayout | Login redirect with candidate | Login then safe role fallback; direct signed-in visit forbidden | Login then `/account`; direct signed-in visit forbidden | Dashboard |
| `/admin/catalog/categories` | AdminLayout | Login redirect with candidate | Forbidden after role check | Forbidden after role check | Existing category manager |
| `/admin/catalog/products` | AdminLayout | Login redirect with candidate | Forbidden after role check | Forbidden after role check | Existing product list |
| `/admin/catalog/products/new` | AdminLayout | Login redirect with candidate | Forbidden after role check | Forbidden after role check | Existing product create form |
| `/admin/catalog/products/:id` | AdminLayout | Login redirect with candidate | Forbidden after role check | Forbidden after role check | Existing product editor |
| `/admin/accounts` | AdminLayout | Login redirect with candidate | Forbidden after role check | Forbidden after role check | Existing STAFF create/account list/status controls |
| Unknown path | Role-resolved not-found state | Storefront not-found | Storefront not-found | Storefront not-found | Replace to `/admin`; do not render Storefront |

“Forbidden after role check” is a clear UI state with a link to that role's allowed landing; no account/catalog management DTO is rendered. ADMIN is not an allowed role target for Storefront/Auth routes; it is redirected to `/admin` with replacement history before rendering their shell. Every API continues to authorize independently.

## Admin-only session navigation

- ADMIN login success always lands at `/admin` unless a known permitted Admin `returnTo` was captured. Storefront/Auth routes are not permitted `returnTo` destinations for ADMIN.
- AdminLayout brand always links to `/admin`. AdminLayout contains ADMIN identity and a desktop/mobile “Đăng xuất” action; it has no Storefront links or account/auth navigation.
- Logout invokes the existing `POST /api/auth/logout` with the existing CSRF/session behavior. Only after success does the client clear user and in-memory auth/CSRF state, then replace the current route with `/login`.
- Logout failure displays a retryable error and keeps the authenticated Admin UI/session state; do not display success or redirect until the server confirms logout. A server 401/session-invalid response clears state and follows the existing expired-session path.
- Back/Forward after logout must revalidate the session before rendering a role shell; Admin routes send the now-guest to `/login?returnTo=...`, and no prior Admin data or identity is restored.
- CUSTOMER and STAFF Storefront/Auth defaults, safe returns and route permissions remain unchanged. Guests continue to read public catalog endpoints.

## Admin API authorization checks

For an authenticated CUSTOMER or STAFF, each existing Admin endpoint below returns HTTP 403; a guest without a valid session receives HTTP 401. These checks run through the real API in the isolated test database, not through a mocked response:

| API request | Expected for CUSTOMER / STAFF |
|---|---|
| `GET /api/auth/admin/accounts` | 403 |
| `POST /api/auth/admin/staff` | 403 |
| `PATCH /api/auth/admin/accounts/:userId/status` | 403 |
| `GET /api/admin/catalog/categories` | 403 |
| `GET /api/admin/catalog/products` | 403 |
| `POST /api/admin/catalog/categories` | 403 |

Frontend route denial does not replace these endpoint checks; the existing ADMIN authorization policy and APIs remain unchanged.

## Return-target policy

1. A protected-route guard preserves only the requested app-relative `pathname + search + hash` as a candidate when sending a guest to `/login?returnTo=...`.
2. After successful login, parse and validate the candidate again. Allow only a known route; require same-origin internal form; reject absolute URLs, `//` protocol-relative paths, backslash/control/malformed input, `/login`, `/register`, unknown routes and routes not allowed to the newly authenticated role.
3. Navigate with history replacement to a valid authorized target. Otherwise use the owner-confirmed default: ADMIN `/admin`, CUSTOMER `/`, STAFF `/account`. For ADMIN, valid return destinations are Admin routes only; storefront, product, account and auth paths are rejected even when they are public to guests.
4. A signed-in but unauthorized user opening `/admin/...` sees forbidden rather than being bounced between login and admin. An unauthenticated user who logs in with a non-admin role from an admin target receives their role default rather than the forbidden target.
5. Registration remains unchanged: account is created as CUSTOMER, no session is established, and the user is prompted to go to `/login`.

## Storefront search navigation

- Shared Storefront search submits the current query to `/products?q=<encoded-query>`; `/products` initializes the visible search value from `q` and synchronizes subsequent submits so direct load and Back/Forward restore the search.
- Category, sort and pagination continue to use the existing catalog controls/API semantics. This is URL/UI state only; no catalog API or business-policy change.

## Auth resolution and history

- Route shell guards show loading/neutral state while `AuthProvider` resolves the current account; neither the wrong layout nor protected children flash before role resolution. A current-account network/service error shows retryable error UI, not a guessed signed-out redirect.
- Once the server confirms signed-out, the public catalog renders normally without requiring login. Catalog API remains public and unchanged; auth restoration does not alter backend catalog availability.
- On logout, 401, expiration or account disable, clear protected client state, redirect once where appropriate, and do not let Back/Forward expose cached protected content. Revalidate role/session when entering a protected route.
- Automatic redirects use replace semantics; never use blind `navigate(-1)` as a login default.
- Server authorization and the existing absolute eight-hour session remain authoritative. No API contract changes are part of feature 004.
