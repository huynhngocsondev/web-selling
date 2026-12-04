---
description: "Task list for authentication and authorization feature"
---

# Tasks: Xác thực và phân quyền

**Input**: Design documents in `specs/002-auth-access/`

**Prerequisites**: `plan.md`, `spec.md`; supporting design in `research.md`, `data-model.md`, `contracts/`, `quickstart.md`, and `docs/UI_GUIDELINES.md`.

**Tests**: The owner explicitly requested verification of real auth flows, errors, role access and desktop/mobile UI. Include Node.js unit/integration/contract tests and repeatable browser walkthroughs. Write story-specific automated tests before the corresponding story implementation.

**Organization**: Tasks are grouped by the three P1 user stories in `spec.md`. No application code is implemented by this task-generation step.

**Credential handoff**: ADMIN enters the initial STAFF password and transfers it directly to STAFF outside the application. Do not implement email delivery and do not store/log cleartext passwords. The specific offline channel is an operational choice, not a prerequisite for these tasks.

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: Safe to parallelize because files are independent and dependencies are complete.
- **[Story]**: Required only for user-story phase tasks (`[US1]`, `[US2]`, `[US3]`).
- Each task line has `- [ ]`, a sequential ID and explicit file path(s).

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Add auth dependencies, runnable tests and safe local/test configuration to the existing npm workspaces.

- [X] T001 Add `argon2@^0.45.1`, `express-session@^1.19.0`, `connect-mongo@^6.0.0`, `express-rate-limit@^8.7.1`, and `@types/express-session@^1.18.2`; add server test/unit/integration/bootstrap scripts and the root test aggregator in `server/package.json`, `package.json`, and `package-lock.json`. Unit/integration scripts discover `.test.ts` files via Node's quoted globs. `npm install` completed; audit found 0 vulnerabilities.
- [X] T002 [P] Add blank `SESSION_SECRET=`, `SESSION_STORE_ENCRYPTION_KEY=`, and `MONGODB_TEST_URI=` examples with safe-generation comments in `server/.env.example`; create `server/test/helpers/setup-env.ts` to derive a unique local `<run>_test` database URI without printing it and `server/test/helpers/mongo.ts` to refuse destructive cleanup unless the active database ends in `_test`. Optional `AUTH_TEST_DATABASE` is constrained to the `webselling_auth_*_test` pattern for repeatable browser fixtures; test-mode graceful shutdown drops only that exact isolated pattern. Local Mongo checks verified both cleanup paths and left no `_test` databases.

**Checkpoint**: Existing `client/` and `server/` workspaces remain in place; dependency installation/test setup is reproducible and contains no real secrets.

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Establish the account schema/indexes, session lifecycle, CSRF, authorization, and safe shared auth infrastructure before the user stories.

**Checkpoint**: Keep `/api/health` liveness independent; auth writes fail safely until MongoDB, session store and required indexes are ready.

- [X] T003 Define the `User` schema and safe serialization in `server/src/models/User.ts`; preserve data-model constraints verbatim: `email: Canonical form: trim và lowercase; unique index.`; `passwordHash: Argon2id PHC string; không password rõ, không trả về API.`; `displayName: validate length/control characters.`; `role: CUSTOMER, STAFF, ADMIN. Chỉ server tạo/sửa; public registration ép CUSTOMER.`; `isActive: Có / true.`; `isInitialAdmin: Có / false.`; `authVersion: Counter không trả ra UI/API. Tăng atomically mỗi khi trạng thái active của CUSTOMER/STAFF đổi; session ghi nhận version lúc login và phải khớp để còn hiệu lực.`; retain UTC `createdAt`/`updatedAt`. Verified normalization, defaults, invalid role/control characters, safe JSON serialization and all three schema indexes with an in-memory model smoke check.
- [X] T004 Initialize and await auth indexes before account writes in `server/src/auth/readiness.ts` and `server/src/index.ts`; create unique canonical-email, unique partial `isInitialAdmin=true`, and `{role:1,isActive:1,createdAt:-1}` indexes. On index failure, preserve public health liveness but do not accept auth writes. `User.init()` is awaited before readiness becomes true; failures keep the 503 write gate closed. Typecheck/build passed and the three indexes were inspected in an isolated local MongoDB database.
- [X] T005 Configure `express-session` and `connect-mongo` over the existing Mongoose MongoDB client in `server/src/auth/session.ts`, `server/src/config.ts`, and `server/src/index.ts`; set absolute expiry to login time + 8 hours, disable rolling renewal, hash-transform the stored session ID, encrypt session payload using `SESSION_STORE_ENCRYPTION_KEY`, and use the store TTL only for cleanup. Version-locked connect-mongo 6.0.0 API was checked; local Mongo HTTP smoke verified encrypted session persistence, 64-hex transformed ID, cookie flags and successful decrypt/reload. Startup leaves auth gated when session configuration/store is unavailable.
- [X] T006 Configure exact-origin credentialed CORS and session-cookie settings in `server/src/app.ts` and `server/src/config.ts`; allow only configured `CLIENT_ORIGIN`, credentials, required auth methods and `X-CSRF-Token`, never wildcard origins with credentials, and set HttpOnly/SameSite/Path/no-Domain with Secure enabled for HTTPS and disabled only for localhost HTTP development. HTTP smoke passed allowed preflight/credentials/headers, denied an untrusted origin, and verified health liveness; HTTPS config smoke verified Secure mode and `__Host-` cookie naming. Cookie serialization in T005 smoke verified HttpOnly/SameSite/Path.
- [X] T007 Implement synchronizer CSRF token issue/validation in `server/src/auth/csrf.ts` and the `GET /api/auth/csrf` handler in `server/src/routes/auth.ts`; require valid token and allowed Origin for every state-changing auth/admin operation, rotate token after login session regeneration, and never log or place tokens in URLs. Local Mongo-backed HTTP smoke verified issued 256-bit token, valid token acceptance and rejection of altered token/disallowed Origin; login helper rotates by regenerating the session with a new supplied token.
- [X] T008 Implement `requireAuth` and `requireRole` guards in `server/src/auth/authorization.ts`; on every protected request reload the account and check `isActive`, `authVersion` and absolute expiry, reject/destroy stale sessions, and never authorize from role data submitted by the client. Local Mongo-backed HTTP smoke verified anonymous denial, live role check, exact expiry boundary, disabled account denial and old-session rejection after reactivation/version changes.
- [X] T009 [P] Implement allowlisted account DTOs, safe auth error mapping and route-scoped rate-limit helpers in `server/src/auth/account-dto.ts`, `server/src/auth/errors.ts`, and `server/src/auth/rate-limit.ts`; redact passwords/hashes/session/CSRF values from logs, use generic invalid-credential errors, return safe 429 errors and do not add permanent account lockout. Smoke verified DTO redaction, generic unknown-error mapping, duplicate-key mapping, and 10-then-429 login limiter behavior; no auth code logs request secrets.

## Phase 3: User Story 1 — Tạo tài khoản CUSTOMER và đăng nhập (Priority: P1)

**Goal**: A visitor can register a CUSTOMER and sign in; duplicate/invalid credentials never create a duplicate account or authenticated session.

**Independent Test**: Against a dedicated MongoDB test database with indexes ready, register a new user, concurrently register the same canonical email, try forged roles, sign in correctly/incorrectly and exercise the Vietnamese forms at desktop and mobile sizes.

### Tests for User Story 1

- [X] T010 [US1] Add failing Argon2id and register/login tests in `server/test/unit/password.test.ts` and `server/test/integration/auth-register-login.test.ts`; cover hash/verify, valid registration, malformed fields, concurrent duplicate email, forged `role`, correct/wrong credentials, no session on failure and no password/hash in response or captured logs. Red phase confirmed: unit test cannot resolve the not-yet-implemented password module; Mongo-backed API tests fail because register/login currently return 404. Full pass is pending T011/T012.

### Implementation for User Story 1

- [X] T011 [US1] Implement asynchronous Argon2id PHC hashing/verification in `server/src/auth/password.ts` using at least `m=19456 KiB, t=2, p=1`; bound oversized input without truncating valid passwords, support Unicode, and satisfy the hash unit tests without logging raw input. Both password unit tests pass; PHC is Argon2id v19 and Unicode verify succeeds; 2,049-byte inputs are rejected while hash latency measured under 100 ms in the local run.
- [X] T012 [US1] Implement `POST /api/auth/register` and `POST /api/auth/login` per `contracts/auth-api.md` in `server/src/auth/account-service.ts` and `server/src/routes/auth.ts`; canonicalize email, map duplicate-key to `EMAIL_ALREADY_EXISTS`, assign public signups `CUSTOMER` server-side, reject inactive login, regenerate session on login, and return only safe DTOs. Mongo-backed integration tests pass for malformed fields, forged-role rejection, concurrent canonical-email uniqueness, correct/wrong login, generic error, no auth cookie on failure, session rotation and DTO redaction; server typecheck/build passed.
- [X] T013 [US1] Before modifying any client UI, load/read `.opencode/skills/frontend-design/SKILL.md` and apply it together with `docs/UI_GUIDELINES.md` and `contracts/auth-ui.md`; do not add a UI component library unless its reason is first documented in `specs/002-auth-access/plan.md`. Skill, guide and UI contract were read; plan.md already records why the existing React/CSS stack is preferred over a new component library.
- [X] T014 [P] [US1] Implement the Vietnamese registration form with client field validation, loading/success/duplicate/network states and keyboard/focus support in `client/src/auth/RegisterForm.tsx` and `client/src/auth/RegisterForm.css`, following `docs/UI_GUIDELINES.md`. Component is wired into the branded responsive auth shell; client typecheck/build passed.
- [X] T015 [P] [US1] Implement the Vietnamese login form with generic credential errors, rate-limit/network states and keyboard/focus support in `client/src/auth/LoginForm.tsx` and `client/src/auth/LoginForm.css`, following `docs/UI_GUIDELINES.md`; do not add social login or password recovery controls. Component is wired into the branded responsive auth shell; client typecheck/build passed.
- [X] T016 [US1] Wire auth API calls, cookies (`credentials: 'include'`), in-memory CSRF state, `AuthProvider` and form navigation in `client/src/api.ts`, `client/src/auth/AuthProvider.tsx`, `client/src/App.tsx`, and `client/src/styles.css`; do not persist credentials/session IDs/CSRF tokens in Web Storage. Startup current-account lookup, login/register API calls, cookie credentials, module-memory CSRF, navigation and responsive styles are wired; client test (7/7), typecheck and build passed. API/browser walkthrough is T017 and remains pending.
- [X] T017 [US1] Run the real register/login API and browser walkthrough against local MongoDB at 1280×800 and 360×800; verify valid/duplicate/invalid signup, forged role, valid/wrong login, field/loading/network errors and safe output, then record actual outcomes in `specs/002-auth-access/quickstart.md` and `docs/STATUS.md`. Mongo-backed integration tests and Chrome CDP smoke passed; browser checked validation, duplicate, correct/wrong login, loading/network feedback, CUSTOMER role, safe output and no overflow at 360px; 1280×800 screenshot reviewed. The browser run's isolated `_test` database was removed by exact own-process/name match. Both documents record actual outcomes and remaining scope.

**Checkpoint**: US1 independently creates CUSTOMER accounts, blocks duplicate/invalid login paths and shows working responsive Vietnamese register/login UI.

## Phase 4: User Story 2 — Xem tài khoản hiện tại, đăng xuất và session hết hạn (Priority: P1)

**Goal**: An authenticated user can view only their safe account data and log out; inactive, version-revoked or absolute-expired sessions cannot use protected operations.

**Independent Test**: Sign in, view current account, log out/reuse old cookie, simulate absolute expiry with an injected clock, then flip account active/authVersion in a controlled fixture and verify old sessions remain invalid after reactivation.

### Tests for User Story 2

- [X] T018 [US2] Add failing session-lifecycle integration tests in `server/test/integration/auth-session.test.ts`; cover current-account safe DTO, logout revocation, exact 8-hour absolute expiry despite repeated requests, inactive account denial, authVersion mismatch and old-session rejection after reactivation. Red phase confirmed before T019; all four server integration tests now pass against isolated local MongoDB. Test clock validates the exact expiry boundary without waiting.

### Implementation for User Story 2

- [X] T019 [US2] Implement `GET /api/auth/me` and `POST /api/auth/logout` per `contracts/auth-api.md` in `server/src/routes/auth.ts`; current-account reads live role/status, sets `Cache-Control: no-store`, and missing/expired/inactive/version-mismatched sessions are rejected and destroyed. MongoDB-backed lifecycle integration tests pass for safe current account, non-rolling cookie behavior, logout/cookie expiration/reuse denial, absolute expiry and disable/reactivate revocation.
- [X] T020 [US2] Implement current-account/logout/expired-session UI in `client/src/auth/AccountPanel.tsx`, `client/src/auth/AuthProvider.tsx`, `client/src/App.tsx`, and `client/src/styles.css`; clear stale user/CSRF state on 401, show Vietnamese re-login guidance and never replay a protected mutation. `/me` is checked at startup; the auth API emits an in-memory invalidation event for stale/expired 401s, clears CSRF/user state and renders re-login guidance. Logout has loading/error/success feedback; client typecheck/build passed.
- [X] T021 [US2] Run the API and browser lifecycle walkthrough in `server/test/integration/auth-session.test.ts`, `client/src/auth/AccountPanel.tsx`, and `specs/002-auth-access/quickstart.md`; use a test clock/fixture rather than waiting eight hours, and verify logout, expiry, disabled access and reactivation at desktop/mobile sizes. MongoDB integration tests pass 4/4 including absolute-expiry clock boundary, logout/reuse, disabled account and reactivation revocation. Chrome smoke passed current-account restore, logout and 360px no-overflow; DevTools supplied a simulated ACCOUNT_UNAVAILABLE response to verify expiry guidance, separately labeled from real MongoDB expiry. 1280×800 screen reviewed.

**Checkpoint**: Session expires at the fixed 8-hour deadline, activity does not extend it, logout revokes the cookie, and inactive/version-changed accounts are denied at the next protected request.

## Phase 5: User Story 3 — Bootstrap ADMIN, cấp STAFF và quản lý active status (Priority: P1)

**Goal**: Bootstrap exactly one first ADMIN, let ADMIN create STAFF and manage CUSTOMER/STAFF active status only, and enforce every role boundary at the backend.

**Independent Test**: Race two bootstrap operations, rerun bootstrap, then use ADMIN and non-admin accounts against staff creation/list/status APIs; verify target ADMIN rejection, authVersion invalidation, STAFF credential redaction and role-aware Admin UI.

### Tests for User Story 3

- [X] T022 [US3] Add failing first-ADMIN bootstrap concurrency/rerun tests in `server/test/integration/admin-bootstrap.test.ts`; run two bootstrap service attempts concurrently against an isolated MongoDB test database, assert exactly one `isInitialAdmin=true`, verify rerun never changes account/role/password and assert password is absent from captured output/logs. Red phase confirmed, then passed against local MongoDB: two concurrent creates yield exactly one initial ADMIN; rerun preserves identity/password hash; captured output contains no credential/hash.
- [X] T023 [P] [US3] Add failing account-management API tests in `server/test/integration/admin-accounts.test.ts`; cover ADMIN STAFF creation, CUSTOMER/STAFF/anonymous denial, CUSTOMER/STAFF-only listing, CUSTOMER/STAFF status changes, ADMIN target denial, forged roles, duplicate email, authVersion increment only on actual state change, and password/hash redaction. Red phase confirmed, then API integration passed against local MongoDB for role denial, forced STAFF role, duplicate canonical email, filtered list exclusion, status idempotency/version increment, ADMIN target denial and DTO redaction.

### Implementation for User Story 3

- [X] T024 [US3] Implement the hidden-input one-time bootstrap CLI in `server/src/cli/bootstrap-admin.ts` and wire `npm run bootstrap:admin --workspace=server` in `server/package.json`; ensure indexes before insert, accept credentials interactively rather than argv/source defaults, assign ADMIN/`isInitialAdmin=true` server-side, and refuse/reconcile reruns without credential changes. CLI requires a TTY before connecting, reads email/name interactively, collects password in raw mode with no character echo, initializes indexes before service insert, handles concurrent partial-index collision safely, and never modifies existing admin on rerun. Service concurrency/rerun tests pass; non-TTY smoke safely refuses interactive input. Server typecheck/build passed.
- [X] T025 [US3] Implement ADMIN account services and routes in `server/src/auth/admin-account-service.ts`, `server/src/routes/admin-users.ts`, and `server/src/routes/index.ts`; add `POST /api/auth/admin/staff`, `GET /api/auth/admin/accounts`, `PATCH /api/auth/admin/accounts/:userId/status`; assign STAFF server-side, list CUSTOMER/STAFF only, atomically update `isActive`+`authVersion`, make repeated desired state idempotent, and reject any ADMIN target. All ADMIN API integration scenarios pass against local MongoDB; role is server-assigned, index-backed duplicate handling works, list filters exclude ADMIN, status+version transitions are atomic/idempotent, and ADMIN target is rejected.
- [X] T026 [US3] Implement `AdminStaffForm` and `AdminAccountsPanel` in `client/src/auth/AdminStaffForm.tsx`, `client/src/auth/AdminAccountsPanel.tsx`, `client/src/App.tsx`, and `client/src/styles.css`; follow `docs/UI_GUIDELINES.md`, show confirm/loading/success/field/network/forbidden states, never echo initial passwords, and expose no ADMIN status control. Client typecheck/build pass; Chrome smoke verified STAFF create/success, password not rendered, list refresh, filters, inline confirmation and status update.
- [X] T027 [US3] Run ADMIN/CUSTOMER/STAFF API and browser verification at 1280×800 and 360×800; verify only ADMIN sees controls, only CUSTOMER/STAFF are listed/toggled, direct unauthorized calls fail, disabled users lose access next request, reactivation does not revive cookies, keyboard/focus works and no horizontal overflow occurs; record evidence in quickstart/STATUS. MongoDB integration tests pass role matrix, ADMIN target denial, CUSTOMER/STAFF-only list, idempotent status/authVersion and stale-session denial. Chrome admin smoke verified STAFF create, list/status filters, disable/reactivate, ADMIN hidden from list, CUSTOMER/STAFF UI has no management controls, keyboard tab order/focus ring, and no horizontal overflow at both viewport widths.

**Checkpoint**: First ADMIN bootstrap is race-safe and one-time; ADMIN provisions STAFF and manages only CUSTOMER/STAFF active status; changed status revokes old sessions and UI matches role.

## Phase 6: Polish & Cross-Cutting Verification

**Purpose**: Finish security review, whole-workspace checks and operational documentation without extending scope.

- [X] T028 Audit auth route cookies/CORS/CSRF/rate limits/DTOs/logging against `contracts/auth-api.md`, `server/src/app.ts`, `server/src/auth/`, and `client/src/api.ts`; correct any password/hash/session/CSRF secret exposure and verify no UI dependency was added without a plan rationale. Review found no client Web Storage or request-body/token logging; redacted DTO/error paths and TTY-only password input remain. Added separation check for session signing/encryption secrets, safe 503 auth middleware mapping and disabled `X-Powered-By`. Exact-origin CORS/malformed-auth/health smoke passed; no UI dependency added.
- [X] T029 Run all server/client test suites, `npm run typecheck`, `npm run build`, and `npm audit` using `package.json`, `server/package.json`, and `client/package.json`; record exact outcomes and do not report MongoDB integration where only mocks were used. `npm test`: client 7/7, server unit 2/2 and MongoDB-local integration 6/6; root `npm run typecheck` and `npm run build` passed; `npm audit` found 0 vulnerabilities. Browser/UI smoke uses real local API/MongoDB except explicitly simulated expired-session response for the UI message.
- [X] T030 Update `README.md`, `specs/002-auth-access/quickstart.md`, and `docs/STATUS.md` with runnable env/bootstrap/test instructions, ADMIN-to-STAFF direct out-of-app password handoff, real desktop/mobile/error-flow evidence, and supported limitations; do not include actual credentials or cleartext password examples. README/quickstart/status now document env secret generation, isolated `_test` database handling, TTY bootstrap, npm checks and Chrome smoke commands; evidence distinguishes real Mongo/API tests from simulated UI expiry response, and lists unverified TTY interaction/production limits. No actual credentials or cleartext password examples were added.

## Dependencies & Execution Order

### Phase dependencies

- **Setup (Phase 1)**: T001 and T002 can start immediately.
- **Foundational (Phase 2)**: depends on Setup and blocks all stories. Account indexes, session/CSRF, safe DTO and authz guards must exist before route work.
- **US1 (Phase 3)**: depends on Foundation; provides register/login used by later session/admin flows.
- **US2 (Phase 4)**: depends on the US1 login/session creation path and Foundation.
- **US3 (Phase 5)**: depends on Foundation plus authenticated session/login from US1; account UI uses the shared state from US2.
- **Polish (Phase 6)**: depends on all stories and their API/browser verification.

### Task dependencies and completion conditions

| Task | Depends on | Completion condition |
|---|---|---|
| T001 | — | Auth deps/scripts declared in manifests; lockfile resolves; no real secret committed. |
| T002 | — | Env names are blank examples; test helper confines cleanup to `_test` database names. |
| T003 | T001,T002 | User schema preserves all quoted field constraints; secret fields are omitted from JSON DTO. |
| T004 | T003 | Unique email/initial-ADMIN/status indexes are initialized before auth writes; health liveness remains independent. |
| T005 | T001–T004 | Mongo-backed sessions share Mongoose connection; absolute deadline is 8h/non-rolling; encrypted/hash-transformed store; no JWT/Web Storage credential. |
| T006 | T005 | Exact-origin credentialed CORS and cookie settings work for local HTTP and HTTPS configuration; wildcard+credentials is rejected. |
| T007 | T005,T006 | CSRF synchronizer token endpoint/validator protects unsafe requests and rotates after login. |
| T008 | T003,T005 | Guards check live user, active status, authVersion and role on every protected request. |
| T009 | T001,T003 | Safe DTO/error/rate-limit helpers exist and redact credentials, session IDs and CSRF tokens. |
| T010 | T002–T009 | Signup/login/hash tests exist and fail for missing US1 behavior before implementation. |
| T011 | T010 | Argon2id async PHC hash/verify passes unit tests with no raw-password logging. |
| T012 | T010,T011,T007–T009 | Signup/login API contract passes, including unique-index race and CUSTOMER role enforcement. |
| T013 | T010 | Skill is read/loaded and UI implementation is gated on its guidance and docs/UI_GUIDELINES.md. |
| T014 | T013 | Registration form implements Vietnamese labels, validation/loading/success/error and accessible focus. |
| T015 | T013 | Login form implements generic failure/rate-limit/network states and accessible focus. |
| T016 | T012,T014,T015 | API adapter/AuthProvider/App use cookie credentials, in-memory CSRF and correct auth state. |
| T017 | T012,T016 | Real Mongo/API/browser US1 scenarios pass at desktop/mobile; actual outcome is recorded. |
| T018 | T005,T008,T012 | Session lifecycle tests exist for me/logout/absolute expiry/inactive/authVersion before US2 endpoint work. |
| T019 | T018 | Current-account/logout routes match contract and reject/destroy stale sessions. |
| T020 | T016,T019 | Account/logout/expired UI clears stale state and prompts for re-login. |
| T021 | T018–T020 | Lifecycle is verified with test clock/fixture and browser; no 8h wall-clock wait. |
| T022 | T003,T004,T011 | Bootstrap race/rerun tests exist and fail before CLI implementation. |
| T023 | T005,T008,T009,T011 | Admin API tests exist for staff/list/status role boundaries and authVersion semantics before endpoint implementation. |
| T024 | T022,T004,T011 | CLI securely creates at most one first ADMIN, rerun does not mutate, no credential in argv/output/log. |
| T025 | T023,T024 | Staff/list/status endpoints pass contracts; status+version updates are atomic/idempotent and ADMIN targets fail. |
| T026 | T013,T016,T025 | Admin components match UI guidelines, show safe states and expose only CUSTOMER/STAFF controls. |
| T027 | T025,T026 | Real Admin/user role and status flows pass in desktop/mobile browsers; errors/focus/overflow are checked. |
| T028 | T017,T021,T027 | Security review confirms no secret leakage and correct cookie/CORS/CSRF/rate-limit behavior. |
| T029 | T028 | Tests, typecheck, build and npm audit pass or concrete failures are recorded. |
| T030 | T017,T021,T027,T029 | Operational docs contain actual results and direct staff-password handoff with no credentials. |

### User story dependencies

- **US1 (P1)**: starts after Foundation; no dependency on other stories.
- **US2 (P1)**: needs login/session creation from US1; tests can use controlled inactive/version fixtures.
- **US3 (P1)**: needs authenticated ADMIN sessions from US1 and shared auth state from US2; tests may seed an ADMIN fixture to test APIs independently.
- All story code is delivered in spec priority order; no business inventory/order/payment routes are part of this feature.

### Parallel opportunities

- **Setup**: T001 and T002 edit package manifests/lockfile versus env/test helper files and can run in parallel.
- **Foundation**: T009 helper modules can run parallel with index/session work after T003 because the files are separate.
- **US1 UI**: after T013, T014 and T015 can run in parallel because registration and login forms have separate component/CSS files.
- **US3 tests**: after shared fixtures are ready, T022 and T023 can be authored in parallel in separate integration test files and isolated test databases.
- Do not parallelize tasks editing the same shared files (`server/src/routes/auth.ts`, `client/src/App.tsx`, `client/src/styles.css`).

### Parallel Example: User Story 1

```text
Precondition: T013 has loaded frontend-design and reviewed docs/UI_GUIDELINES.md.
Parallel: T014 RegisterForm.tsx/RegisterForm.css
          T015 LoginForm.tsx/LoginForm.css
Then: T016 integrates both forms with API/AuthProvider/App; T017 verifies real flows.
```

### Parallel Example: User Story 3 tests

```text
Precondition: T003–T011 and isolated MongoDB test helper T002 are complete.
Parallel: T022 admin-bootstrap.test.ts (bootstrap concurrency/rerun)
          T023 admin-accounts.test.ts (staff/status role matrix)
Use separate `_test` database names; do not share/drop the local development database.
Then: implement T024 and T025 against their failing tests.
```

## Implementation Strategy

### MVP First (User Story 1)

1. Complete Setup and Foundational phases.
2. Complete US1 register/login with server role assignment and password hashing.
3. Validate valid/invalid/duplicate flows and responsive signup/signin UI on real local MongoDB at desktop/mobile.
4. **STOP and VALIDATE**: demo the CUSTOMER sign-up/login slice before admin management.

### Incremental Delivery

1. Setup + Foundation → Mongo-backed user/session/CSRF/authz primitives.
2. US1 → registration/login + CUSTOMER-only role.
3. US2 → current account/logout + fixed 8h expiry + revocation.
4. US3 → first ADMIN bootstrap + STAFF provisioning + CUSTOMER/STAFF status management.
5. Polish → cross-cutting security, desktop/mobile checks, build/tests and operational docs.

### Suggested MVP scope

MVP is US1 after Foundation. US2 is needed before authenticated account features can be safely presented; US3 can follow after the CUSTOMER authentication slice is independently verified.

## Notes

- `[P]` tasks touch independent files and have no unfinished dependency; `[USn]` maps only to a user-story phase.
- Automated tests are included because the owner requested verification of actual flows, state errors, account permissions, session expiry and desktop/mobile UI.
- Direct ADMIN-to-STAFF password transfer occurs outside this application; never add email delivery, password display-after-create, plaintext logging or password-recovery features.
- The task list is a plan only; do not mark tasks complete until implementation and verification actually happen.

## Phase 7: Convergence

**Purpose**: Reconcile the newly confirmed UI technology requirements with the existing plan and close remaining design-system/accessibility gaps. These tasks were identified by convergence review; the feature's original requirements and decisions remain unchanged.

- [X] T031 Reconcile the frontend architecture in `specs/002-auth-access/plan.md` with the owner's confirmed Tailwind CSS, shadcn/ui, and Lucide React requirement, superseding the prior no-UI-library decision in §Frontend; record the verified versions and integration rationale before changing client dependencies (Owner UI-stack requirement; plan decision, contradicts). `plan.md` now records the requested stack, the earlier no-library choice as superseded, and approved font/photo asset constraints.
- [X] T032 Integrate Tailwind CSS 4.3.3 with `@tailwindcss/vite` in `client/package.json`, `client/vite.config.ts`, and `client/src/styles.css`; Tailwind utilities are compiled and used by the generated controls. Production build and Chrome 1280×800/360×800 checks pass (Owner UI-stack requirement: Tailwind CSS, missing).
- [X] T033 Initialize shadcn/ui in `client/components.json` and generate controls in `client/src/components/ui/`; use generated Button, Input, and Select controls in login, registration, STAFF, and account-status interfaces while retaining labels, errors, focus, and disabled states. Browser customer/admin flows and client typecheck/build pass. CLI 4.21.5 was used transiently; generated source is used directly, and the CLI package is not retained as an app dependency due to its audit findings (Owner UI-stack requirement: shadcn/ui, missing).
- [X] T034 Add `lucide-react` 1.57.0 to `client/package.json` and render Lucide icons for the auth brand, service error, STAFF/accounts headings, Select, and password visibility in `client/src/App.tsx`, `client/src/components/PasswordInput.tsx`, and `client/src/auth/`; preserve accessible names and mark decorative icons `aria-hidden` (Owner UI-stack requirement: Lucide React, missing).
- [X] T035 Close the photo-asset gap per the owner's explicit scope change: retain `client/public/interior-room.svg` as the decorative hero, record that interior photography is not required in `spec.md`, `plan.md`, `docs/UI_GUIDELINES.md`, quickstart and STATUS, and do not claim or add a photograph (owner direction; supersedes `docs/UI_GUIDELINES.md` general photo guidance for feature 002, partial resolved by scope change).
- [X] T036 Self-host Be Vietnam Pro Vietnamese WOFF2 weights 400/500/600/700 through pinned `@fontsource/be-vietnam-pro` imports in `client/src/styles/tokens.css` (loaded by `client/src/styles.css`); include the OFL license at `client/public/fonts/OFL.txt`, and verify the browser loads the font and Vietnamese glyphs rather than only falling back to a system font. Vite build emits local WOFF2 assets and Chrome `document.fonts.check()` passed (`docs/UI_GUIDELINES.md` § Typography, partial).
- [X] T037 Add explicit live-region announcements for submitting/loading states in `client/src/auth/LoginForm.tsx`, `client/src/auth/RegisterForm.tsx`, and `client/src/auth/AdminStaffForm.tsx`; verify keyboard and screen-reader announcements for loading, field errors, success, and forbidden/network responses, recording any unavailable assistive-technology check as unverified rather than passed (`docs/UI_GUIDELINES.md` § Accessibility, partial). Forms now set `aria-busy` and expose hidden `role=status` loading text, with existing field `aria-describedby`/alerts; Chrome verified login loading announcement, keyboard tab/focus was verified in ADMIN flow. A screen reader was not available/run and remains unverified.
- [X] T038 Fix auth readiness diagnostics and local development configuration in `server/src/cli/setup-session-secrets.ts`, `server/src/auth/readiness.ts`, and `server/src/index.ts`; generate two distinct random 32-byte session secrets into ignored `server/.env` without printing them, log only a safe startup reason when session setup is blocked, return an actionable configuration error, and verify `/api/auth/csrf` changes from 503 to 200 while MongoDB remains healthy (plan: secrets/config and session readiness, partial). Original `.env` inspection showed both keys blank while MongoDB was connected. An isolated request with whitespace-only keys reproduced `503 AUTH_CONFIGURATION_REQUIRED` and the setup command; `npm run setup:auth --workspace=server` then populated only the ignored local env, config reported distinct keys, backend restart kept DB health at 200 and `/api/auth/csrf` returned 200 with a 43-character token. Logs contained no key values.

## Phase 8: Reusable frontend UI system

**Purpose**: Complete the owner's requested reusable Tailwind/shadcn/Lucide design system for existing auth/admin surfaces without changing auth or authorization behavior.

- [X] T039 Consolidate semantic colors, font, radii and shadows into `client/src/styles/tokens.css`; ensure Tailwind theme utilities and shadcn semantic aliases reference the same token values, then remove duplicate hardcoded design tokens from `client/src/styles.css` and components. Palette aliases now resolve to the canonical variables; T042 Chrome screenshots at 1280×800 and 360×800 were reviewed.
- [X] T040 Reuse/finish `FormField`, `FormMessage`, `LoadingStatus`, `ServiceAlert`, `AuthLayout`, `SectionHeading` and `client/src/components/ui/` primitives in `client/src/App.tsx` and `client/src/auth/*.tsx`; migrate repeated styles from `client/src/styles.css` and page stylesheets to shared primitives/Tailwind, and remove every obsolete class, stylesheet and import only after verifying all consumers. Preserve WCAG field labeling, live regions, focus and auth behavior. Admin account rows/status pills now use Tailwind token utilities; duplicate per-form CSS was removed; generated Alert/Label now share `lib/utils.ts`; auth tests/typecheck/build passed.
- [X] T041 Document token/component locations, reuse examples and criteria for focused page CSS in `docs/UI_GUIDELINES.md`; add confirmed frontend-system rules to `AGENTS.md` without replacing existing project instructions.
- [X] T042 Verify auth/customer/admin presentation at desktop and mobile, run `npm test`, `npm run typecheck`, `npm run build`, and `npm audit`; record exact post-refactor outcomes and remaining gaps in `docs/STATUS.md` and this task list. Updated both browser smoke scripts to use labels, accessible button/heading names, roles and `aria-labelledby` instead of removed CSS classes; kept all behavior assertions and added control geometry/token checks. `auth-flow-smoke.mjs` and `admin-access-smoke.mjs` passed against a temporary `_test` MongoDB database with isolated ADMIN fixture. Chrome 155 screenshots reviewed at 1280×800 and 360×800; document width remained 360px, Be Vietnam Pro and palette/input/button tokens were checked, and controls fit the document. Loading, validation, network error, password visibility, account/logout, STAFF create, filters, status confirmation/enable/disable, role visibility and keyboard focus checks passed. Root cause of earlier timeout: ports 3000, 5173 and 9222 had no listeners (`ECONNREFUSED`); the regular user Chrome instance had no CDP endpoint. Only task-owned API/Vite/headless Chrome were started and later closed; the isolated database was dropped by its shutdown hook. `npm test` client 7/7, server unit 2/2, integration 6/6; typecheck/build passed; audit 0 vulnerabilities; smoke scripts passed `node --check`; `git diff --check` passed. A physical screen reader was not run and is explicitly unverified.

## Phase 9: Convergence

- [X] T043 Raise the canonical `--muted-text` contrast in `client/src/styles/tokens.css` so the 12px auth footnote in `client/src/styles.css` reaches at least 4.5:1 against its Surface background; check affected text/background token pairs and add a repeatable contrast assertion to `server/test/browser/auth-flow-smoke.mjs`, then record the result in `docs/STATUS.md` per FR-008, SC-006 and `docs/UI_GUIDELINES.md` § Bảng màu (partial). Changed the shared token from `#74827b` (4.02:1 on white) to forest-muted `#65746c`; browser assertion derives foreground and composited ancestor background from computed styles rather than matching fixed colors. Chrome reported `rgb(101, 116, 108)` on `rgb(255, 255, 255)` = 4.92:1 at desktop login and mobile registration; both pass ≥4.5:1. Source search found one actual consumer (`.auth-footnote`) plus the Tailwind alias. `npm test` client 7/7, server unit 2/2, integration 6/6; typecheck/build pass; audit 0 vulnerabilities; browser smoke, screenshots and syntax check pass.

## Owner-approved extension — password change

- [X] T044 Implement the authenticated password-change API and account dialog in `server/src/auth/change-password.ts`, `server/src/routes/auth.ts`, `client/src/api.ts`, and `client/src/auth/AccountPanel.tsx`; verify current password, enforce CSRF/rate limit, atomically change the Argon2id hash and `authVersion`, preserve the presenting session, revoke other sessions, and cover invalid/current/new password behavior, modal accessibility and responsive UI. Auth integration 8/8; client tests 35/35; client/server typecheck/build pass. Browser with mock auth API checked desktop/mobile geometry, mismatch no-write, success and focus-return; no live-API browser or screen-reader claim. Results: `docs/STATUS.md`; Req: AC-83.
- [X] T045 Replace the shared AuthLayout artwork with the image supplied by the owner at `client/public/auth-interior.png`; avoid duplicating its embedded caption on desktop, preserve a readable caption on mobile, update auth design docs and verify client tests/build plus desktop/mobile layout. Client tests 35/35 and build pass. Browser check confirmed the image loads and caption is hidden on login at 1280×800; on registration at 360×800, the form precedes the 128px image, its HTML caption is visible and the document has no horizontal overflow.
- [X] T046 Owner-approved guest login entry in `client/src/layouts/StorefrontLayout.tsx`: guest sees “Đăng nhập” at the storefront header corner on every breakpoint (44×44px icon-only below `sm`, with `aria-label`/`title`), signed-in CUSTOMER/STAFF keep “Tài khoản” → `/account`, and the mobile menu uses the same label. Guest target uses `createLoginRedirect(pathname + search + hash)`; no backend/role/order/payment change and no `LoginRequiredDialog` for this explicit login action. Evidence: client typecheck PASS, tests 81/81 PASS, build PASS (chunk warning only); Chrome at 1280×800 and CDP 360×800 showed the link visible, 44×44px, `scrollWidth` equal to viewport, safe `returnTo` retained, navigation to `/login?returnTo=%2Fproducts`, console only guest 401 `/api/auth/me`. Screen reader and signed-in-header browser recheck remain unverified. Req: FR-008/FR-019, SC-006/007.
- [X] T047 Owner-approved header redesign to a guest “Đăng nhập / Đăng ký” pair: `client/src/components/ui/button.tsx` gains shared `brandOutline`; `client/src/layouts/StorefrontLayout.tsx` renders outline login plus primary register side by side (same height, `UserRound`/`UserPlus`, `aria-label`/`title`, 44×44px icon-only below `sm`) and both mobile menu links; signed-in CUSTOMER/STAFF keep only “Tài khoản”. `client/src/routes/safeReturnTo.ts` adds `createRegisterRedirect` with a matching unit assertion; auth pages, routing, backend/permissions, order/payment and Admin are unchanged. Evidence: client typecheck PASS, tests 82/82 PASS, build PASS (chunk warning only), `git diff --check` PASS. Browser with local mock APIs at 1280/768/360px verified identical 44px height, Forest tokens, hover colors, transition 0.15s, focus ring, both navigations with `returnTo`, mobile icon/menu links, no horizontal overflow, and no guest pair in the CUSTOMER branch. Screen reader, dedicated browser active-state capture, production check and commit/push remain out of scope. Req: FR-019/FR-020, SC-006/007.
