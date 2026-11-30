# API Contract: Xác thực và phân quyền

Contract đề xuất cho auth routes mới trong Express API hiện có. JSON response dùng `Content-Type: application/json`. Response/error không bao gồm password, `passwordHash`, session ID/cookie, bootstrap credential, stack trace hoặc raw database error. CSRF token chỉ trả trong `GET /api/auth/csrf` và login response thành công để tiếp tục phiên mới. User responses dùng allowlist DTO.

## Shared conventions

- All browser auth calls use credentials (`HttpOnly` cookie); accepted client origin must match the allowlist built from `CLIENT_ORIGIN` (plus Vercel-provided deployment URLs when running on Vercel), never a wildcard. Local default remains exactly `http://localhost:5173`. Ngoài ra, nếu API trả HTML trang “Login – Vercel” thay vì JSON, client báo `VERCEL_PROTECTION` chứ không gọi là lỗi backend.
- Every state-changing route requires valid synchronizer CSRF token in `X-CSRF-Token` and a permitted `Origin`. `GET` endpoints do not mutate business state.
- Response errors use the existing safe envelope shape:

```json
{
  "error": {
    "code": "INVALID_CREDENTIALS",
    "message": "Email hoặc mật khẩu không đúng."
  }
}
```

- Status codes: malformed/field validation `400`; unauthenticated/invalid credentials `401`; authenticated but not allowed/invalid CSRF `403`; canonical email duplicate `409`; rate limit `429`; auth store/database unavailable `503`.
- Login failures use a common message for unknown email, wrong password and inactive account; duplicate registration may report email already registered as required by acceptance criteria.

## `GET /api/auth/csrf`

Create or load a short-lived anonymous server-side session and return its synchronizer token. Browser saves token in memory, never URL or Web Storage.

**Success — HTTP 200**

```json
{
  "csrfToken": "<opaque-per-session-token>"
}
```

The `Set-Cookie` value is an opaque session identifier with HttpOnly/SameSite cookie flags. Do not include raw session ID in JSON.

## `POST /api/auth/register`

Headers: `X-CSRF-Token: <token>`.

```json
{
  "email": "customer@example.test",
  "displayName": "Demo Customer",
  "password": "<user-entered-password>"
}
```

The server canonicalizes email, validates fields, hashes the password and always assigns `CUSTOMER`; unknown/forged `role` fields are rejected or ignored and never used. Registration does not auto-authenticate, require email verification or send email.

**Created — HTTP 201**

```json
{
  "user": {
    "id": "<account-id>",
    "email": "customer@example.test",
    "displayName": "Demo Customer",
    "role": "CUSTOMER"
  }
}
```

Duplicate canonical email: HTTP `409`, `EMAIL_ALREADY_EXISTS`, no second account. Invalid fields: HTTP `400`, field-safe validation errors. Response never echoes password/hash/request body.

## `POST /api/auth/login`

Headers: `X-CSRF-Token: <anonymous-session-token>`.

```json
{
  "email": "customer@example.test",
  "password": "<user-entered-password>"
}
```

On success, regenerate the session ID to prevent fixation, create a session with `absoluteExpiresAt = login time + 8 hours` and the account's current `authVersion`, rotate CSRF token and set the HttpOnly session cookie. No request activity extends this absolute deadline.

**Success — HTTP 200**

```json
{
  "user": {
    "id": "<account-id>",
    "email": "customer@example.test",
    "displayName": "Demo Customer",
    "role": "CUSTOMER"
  },
  "csrfToken": "<new-session-csrf-token>"
}
```

Invalid email/password/inactive account: HTTP `401`, `INVALID_CREDENTIALS`, no authenticated session, no distinction that leaks account existence.

## `POST /api/auth/change-password`

Requires an active authenticated session and `X-CSRF-Token`; limited to five requests per 15 minutes per client IP. The current and new passwords are accepted only in the request body and are never echoed or logged.

```json
{
  "currentPassword": "<user-entered-current-password>",
  "newPassword": "<user-entered-new-password>"
}
```

The server validates the bounded password inputs, verifies the current password, hashes the new password with Argon2id, and atomically updates the hash while incrementing `authVersion`. It updates the presenting session to the new version and saves it, preserving that session's original absolute expiry; all other sessions are rejected at their next protected request.

**Success — HTTP 200**

```json
{ "changed": true }
```

Invalid body: HTTP `400`, `INVALID_INPUT`; wrong current password: HTTP `401`, `CURRENT_PASSWORD_INVALID`; concurrent account change: HTTP `409`, `PASSWORD_CHANGE_CONFLICT`; throttling: HTTP `429`, `RATE_LIMITED`. If the password update commits but the presenting session cannot be saved, the server clears its cookie and returns `503`, `SESSION_REFRESH_FAILED`; the client must require login again. Responses use `Cache-Control: no-store`.

## `GET /api/auth/me`

Requires an authenticated session before its absolute 8-hour expiry, an active account and a session `authVersion` matching the current account. Returns current role/account data loaded from MongoDB, not client/session role claims. Use `Cache-Control: no-store`.

**Success — HTTP 200**: same safe `user` DTO as login, excluding all secrets.

Missing, expired, inactive, deleted or version-mismatched account/session: HTTP `401`, safe `AUTHENTICATION_REQUIRED` or `ACCOUNT_UNAVAILABLE`; destroy the presenting session. A stale session never grants access after account disable/reactivation.

## `POST /api/auth/logout`

Requires session cookie and `X-CSRF-Token`. Destroy the server-side session and expire the cookie using matching name/path/domain settings.

**Success — HTTP 204**, empty body. Reuse of the old cookie cannot authenticate.

## `POST /api/auth/admin/staff`

Requires active ADMIN session and CSRF token. STAFF creation is the only public-to-ADMIN account provisioning operation in this feature.

```json
{
  "email": "staff@example.test",
  "displayName": "Demo Staff",
  "password": "<admin-provided-initial-password>"
}
```

The server sets `role=STAFF` regardless of any submitted `role`; response is HTTP `201` with safe user DTO only. Duplicate email returns `409`. Other roles/unauthenticated requests return `403`/`401`. ADMIN enters the initial password and transfers it outside the application. No email invite or password-reset flow is provided.

## `GET /api/auth/admin/accounts`

Requires active ADMIN session. Optional query: `q` searches display name/email case-insensitively and without Vietnamese diacritics; `role=CUSTOMER|STAFF`; `isActive=true|false`; `page` (one-based, default 1); and `limit` (default 20, maximum 100). Results are filtered/count/paginated at the server, sorted by `createdAt` descending then `_id` descending. A requested page past the last result is clamped to the last valid page, or page 1 for an empty result. This feature never returns ADMIN accounts in this list.

**Success — HTTP 200**

```json
{
  "accounts": [
    {
      "id": "<account-id>",
      "email": "staff@example.test",
      "displayName": "Demo Staff",
      "role": "STAFF",
      "isActive": true,
      "createdAt": "2026-10-13T12:00:00.000Z"
    }
  ],
  "page": 1,
  "limit": 20,
  "totalItems": 1,
  "totalPages": 1
}
```

Never return password/hash, `authVersion`, session data or bootstrap marker. Missing session returns `401`; CUSTOMER/STAFF returns `403`.

## `PATCH /api/auth/admin/accounts/{userId}/status`

Requires active ADMIN session and CSRF token. Request body contains only the desired active status:

```json
{
  "isActive": false
}
```

Only CUSTOMER and STAFF targets are permitted. Backend reads the target role from MongoDB; client-supplied role fields are rejected/ignored. On an actual status transition, update `isActive` and increment `authVersion` atomically; repeating the same target status is idempotent and does not increment it. A session with an older `authVersion` is invalid on its next protected request and remains invalid after reactivation.

**Success — HTTP 200**: safe account DTO with the new `isActive` state. Missing user returns `404`; unauthenticated returns `401`; non-ADMIN or ADMIN target returns `403`. The operation does not delete an account or expose any ADMIN status controls.

## One-time ADMIN bootstrap

Not an HTTP route. Proposed command: `npm run bootstrap:admin --workspace=server`. It interactively accepts initial ADMIN email/display name/password; password input is not echoed or passed as a command argument. It succeeds only if no `isInitialAdmin=true` account exists. The MongoDB unique partial index is the concurrency authority. Rerun returns a safe “already bootstrapped” result and never alters an existing account.

No hard-coded default password or bootstrap secret is supplied in repository files.
