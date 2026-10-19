# Data Model — feature 004 role-based layouts

## Scope

This feature changes route composition and presentation only. It adds **no persisted entity, MongoDB collection, field, index, API DTO, session field or migration**. Existing account/session and category/product/variant data remain authoritative.

## Existing data used by the UI

| Existing source | Data consumed | Relationship to this feature |
|---|---|---|
| `GET /api/auth/me` → `AuthAccount` | Current account identity and server-confirmed `role` | Drives account view, role-aware navigation and Admin route UI guard. Never a substitute for backend authorization. |
| Server-managed session | Existing user identity, auth version, CSRF and absolute expiration enforced by server | Restored by current `AuthProvider`; client does not persist session credentials or invent a new session model. Existing 8-hour absolute/no-renew rule remains unchanged. |
| Public catalog endpoints | Category tree, product summaries/details, current variant data | Supplies real home/list/detail content; respects feature 003 visibility/status/price behavior. |
| Existing Admin catalog endpoints | Admin category and product/variant DTOs | Continue to power existing management pages under AdminLayout; no stock fields or changed policy. |
| Existing Admin account endpoints | STAFF creation, CUSTOMER/STAFF list and active-status DTOs | Continue to power `/admin/accounts`; ADMIN remains excluded from managed-account listing/targets as before. |

## Ephemeral route and layout state

| State | Shape | Lifetime / validation |
|---|---|---|
| Auth resolution | `loading`, `signed-out`, `signed-in` or `error`, plus current account DTO when signed in | In-memory `AuthProvider`; resolved from `/api/auth/me`; 401/invalidation clears user and protected data. Error means session could not be resolved, not proof of signed-out status. |
| Requested return path | `returnTo` query value containing an app-relative pathname and optional search/hash | Temporary navigation data, not authorization. Parse and validate against known application routes and the authenticated role. Reject external/protocol-relative/malformed/forbidden/auth-loop destinations. |
| Mobile drawer open state | Boolean per active layout | Component state only; closes after route selection, explicit close, or Escape; dialog restores focus to trigger. Not persisted. |
| Breadcrumbs / active navigation | Derived from matched route and static labels | Render-only; no storage and no user-controlled permission semantics. |

## Role and route access model

| Role/session state | Storefront UI | `/account` | `/admin/**` |
|---|---|---|---|
| Guest / signed-out | Read-only catalog after auth resolution | Redirect to `/login` with safe `returnTo` | Redirect to `/login` with requested path; after login, only return if role is authorized. |
| CUSTOMER | Read-only catalog | Own profile and logout | Forbidden; no Admin content/data. |
| STAFF | Read-only catalog | Own profile and logout | Forbidden; this feature adds no workbench or permission. |
| ADMIN | Not rendered; replace to `/admin` | Not rendered; replace to `/admin` | Dashboard, current catalog/account management, identity and logout. |

Defaults without an authorized return path are owner-confirmed: ADMIN `/admin`, CUSTOMER `/`, STAFF `/account`. The catalog API remains public, but the client waits for `/api/auth/me` to resolve before choosing/rendering the Storefront/Auth/Admin shell so an ADMIN session cannot flash storefront content. An auth service error is a retryable neutral state, not assumed signed-out.

## State outcomes

1. App starts → auth state is loading → route shell waits in neutral pending UI; Storefront/Auth/Admin content and role controls are not shown until `/api/auth/me` resolves. Catalog API access itself remains public.
2. Current-account request fails transiently → neutral service error/retry without a guessed signed-out/Admin/Storefront shell or redirect loop; catalog endpoints remain public for guests.
3. Current account resolves → CUSTOMER/STAFF map to permitted Storefront/Auth routes; ADMIN maps only to Admin routes. ADMIN trying Storefront/Auth is replaced to `/admin`; inactive/expired sessions resolve as signed-out according to current backend response.
4. Guest opens protected path → redirect to login with encoded internal return candidate; successful login → revalidate target for role → target or role default.
5. Signed-in user opens route outside role access → forbidden screen in the requested area with a permitted destination; API continues enforcing 401/403 independently.
6. ADMIN logout starts → call the existing logout API → on confirmed success clear user and CSRF memory, replace to `/login`; if the request fails, keep the authenticated UI/session and show retry. Back/Forward rechecks current account before any Admin content is rendered.
7. Logout, session expiry or account disable → clear in-memory auth/protected view; browser history navigation repeats guard check and does not restore protected content.
