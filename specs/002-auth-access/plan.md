# Implementation Plan: Xác thực và phân quyền

**Branch**: `002-auth-access` | **Date**: 2026-10-13 | **Spec**: [spec.md](spec.md)

**Input**: Đặc tả tại `specs/002-auth-access/spec.md`.

## Summary

Tích hợp đăng ký CUSTOMER, đăng nhập, phiên server-side tuyệt đối 8 giờ, thông tin tài khoản, đăng xuất, role checks, bootstrap ADMIN một lần, cấp STAFF và quản lý active status CUSTOMER/STAFF vào hai workspace `client/` và `server/` hiện có. Dùng collection `users` với email chuẩn hóa, unique index, Argon2id hash và `authVersion`; session opaque lưu trong MongoDB. UI dùng design system tiếng Việt tại `docs/UI_GUIDELINES.md`. Không thêm email, đổi/quên/đặt lại mật khẩu, social login, payment, inventory hay quyền nghiệp vụ ngoài auth.

## Technical Context

**Language/Version**: TypeScript 6.0.x, Node.js 24 LTS. Môi trường repo đã đo là Node `v24.14.1`; package root hiện khai báo `>=24 <25`. `argon2` package hỗ trợ Node `>=22`; không cần hạ hoặc thay runtime hiện tại.

**Primary Dependencies**: Existing React `19.3.x`, Vite `8.3.x`, Express `5.3.x`, Mongoose `9.11.x`, npm workspaces; auth uses `argon2` `0.45.1`, `express-session` `1.19.0`, `connect-mongo` `6.0.0`, `express-rate-limit` `8.7.1`, and `@types/express-session` `1.18.2`. The owner's confirmed client UI stack is Tailwind CSS/Vite plugin `4.3.3`, shadcn/ui source-generated controls (CLI `4.21.5` used transiently, not retained as an app dependency), Lucide React `1.57.0`, Radix UI `1.8.1`, and Fontsource Be Vietnam Pro `5.3.0`. Shared class utilities use `class-variance-authority` `0.7.1`, `clsx` `2.1.1`, and `tailwind-merge` `3.7.0`. This supersedes the earlier no-UI-library decision below.

**Storage**: MongoDB/Mongoose qua kết nối hiện tại. Bổ sung fields/indexes đề xuất cho `users`; `connect-mongo` quản lý collection `sessions`. Bootstrap guard dùng unique partial index trong `users`, không cần multi-document transaction.

**Testing**: Node.js `node:test` cho service/middleware/validators; integration tests trên MongoDB local thật cho unique email, session/logout/8h absolute expiry, status toggle/authVersion, role authorization và bootstrap concurrency; client tests cho form/session states và admin status UI desktop/mobile. Typecheck/build root sau thay đổi. Không coi mock session store là bằng chứng persistence hoặc bootstrap concurrency.

**Target Platform**: Windows local development, PowerShell, trình duyệt hiện đại; frontend `http://localhost:5173`, backend `http://localhost:3000`. Production HTTPS settings được mô tả nhưng hosting/deployment không thuộc feature.

**Project Type**: Web application hiện có gồm `client/` và `server/` trong npm workspaces; không tạo workspace/package mới.

**Performance Goals**: Không có SLO dự án đã chốt. Hash phải chạy bất đồng bộ; kiểm chứng trên môi trường mục tiêu để thời gian hash Argon2id nằm dưới khoảng 1 giây theo khuyến nghị OWASP, đồng thời không đặt ngưỡng tải production mới.

**Constraints**: Backend là nguồn duy nhất xác định role/quyền; user body không thể cấp role; credentials và session secrets chỉ từ server environment/interactive input, không hard-code/log; `SESSION_SECRET` có entropy cao và `SESSION_STORE_ENCRYPTION_KEY` tách riêng; session cookie HttpOnly và không lưu token ở Web Storage; CORS phải cho đúng origin khi dùng credentials; CSRF token bảo vệ mọi request thay đổi trạng thái; role nghiệp vụ chi tiết cho features sau không nằm trong scope. Giữ nguyên D-01 đến D-04.

**Scale/Scope**: Feature auth cho ứng dụng đồ án chạy cục bộ, có một API process; không thiết kế distributed rate-limit store cho nhiều replica. Giao diện gồm đăng ký, đăng nhập, tài khoản hiện tại/đăng xuất, tạo STAFF và trạng thái CUSTOMER/STAFF. Không có thao tác thay đổi ADMIN status.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

### Trước nghiên cứu

- **I. Nguồn yêu cầu và minh bạch quyết định — PASS**: R-01 là nghiệp vụ liên quan trực tiếp; R-03/R-05/R-06/R-09 chỉ là prerequisite. Các chính sách trực tiếp đã chốt trong spec và user follow-up được giữ nguyên; cookie/hash/bootstrap implementation được ghi là lựa chọn kỹ thuật, không đổi thành yêu cầu nghiệp vụ.
- **II. Backend là nguồn thẩm quyền — PASS**: role chỉ do server gán/đọc; user body không thể cấp role; middleware kiểm tra tài khoản active và quyền ở mỗi request bảo vệ; UI không phải ranh giới bảo mật.
- **III. Nhất quán kho và thanh toán — PASS**: feature không ghi order/payment/reservation/inventory; không cần multi-document transaction và không thay đổi các bất biến nghiệp vụ.
- **IV. Triển khai theo tính năng có truy vết — PASS**: thiết kế trace FR/SC và R-01; mọi quyền nghiệp vụ cụ thể còn lại thuộc feature tương ứng.
- **V. Kiểm chứng và báo cáo trung thực — PASS**: plan có test concurrency, authz, disabled/expired session, secrets/logging và quickstart. MongoDB local ping đã có bằng chứng trong T021, nhưng chưa chứng minh session store/index/bootstrap/auth hoạt động.
- **Secrets / data protection — PASS**: không lưu mật khẩu rõ; session cookie và session store secrets cấu hình qua môi trường; bootstrap không nhận credentials từ source/command history.

Không có vi phạm constitution cần ngoại lệ. Chính sách 8 giờ, STAFF initial credential handoff và CUSTOMER/STAFF status controls đã được chủ dự án chốt trong lượt hiện tại.

### Sau Phase 1 design

- **I. Nguồn yêu cầu/phạm vi — PASS**: chính sách session 8 giờ, STAFF credential handoff và CUSTOMER/STAFF status management đã được chủ dự án chốt; D-01–D-04 không đổi. Admin status control không áp dụng cho account ADMIN.
- **II. Backend authority — PASS**: service re-reads active user/role; protected routes authorize on backend; signup and STAFF creation roles are assigned by server; API/UI contracts use allowlisted DTOs.
- **III. Inventory/payment consistency — PASS**: không có mutations liên quan order/payment/inventory và không phụ thuộc transaction.
- **IV. Feature traceability — PASS**: R-01 direct, R-03/R-05/R-06/R-09 prerequisite-only; FR/SC có đường dẫn tới data, API/UI contracts và validation scenarios.
- **V. Verification/reporting — PASS**: quickstart phân biệt evidence của feature 001 với auth tests chưa chạy; coverage gồm concurrency/bootstrap, disable/reactivate, 8h absolute expiry, CSRF, permissions, duplicate email, secret leakage và UI desktop/mobile.
- **Secrets/config — PASS**: session-signing/encryption keys là server-only env; bootstrap credentials nhập tương tác; không đưa secrets vào source, log, response hoặc client bundle.

## Project Structure

### Documentation (this feature)

```text
specs/002-auth-access/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── auth-api.md
│   └── auth-ui.md
└── tasks.md             # Tạo sau bằng /speckit.tasks
```

Design guide shared with the repo: `docs/UI_GUIDELINES.md`.

### Source Code (repository root)
```text
client/
├── .env.example                    # public API URL only
└── src/
    ├── App.tsx                     # auth state, navigation and role-aware UI
    ├── api.ts                      # API adapter, credentials and CSRF header
    ├── auth/
    │   ├── AuthProvider.tsx        # current user/loading/unauthenticated state
    │   ├── LoginForm.tsx
    │   ├── RegisterForm.tsx
    │   ├── AccountPanel.tsx
    │   ├── AdminStaffForm.tsx
    │   └── AdminAccountsPanel.tsx  # list/status controls for CUSTOMER/STAFF
    ├── components/ui/              # shadcn/ui source-generated controls used by auth/admin screens
    ├── lib/utils.ts                # class composition helper for shadcn/ui
    └── styles.css                  # Tailwind entry and approved design tokens
server/
├── .env.example                    # session secrets as empty examples
├── package.json                   # auth bootstrap command/test script
├── src/
│   ├── app.ts                      # CORS credentials, parsers, middleware order
│   ├── config.ts                   # session configuration from server env
│   ├── index.ts                    # Mongo/session-store startup/shutdown
│   ├── auth/
│   │   ├── password.ts             # Argon2id hash/verify and bounded input
│   │   ├── session.ts              # server session and absolute expiry checks
│   │   ├── csrf.ts                 # synchronizer token validation
│   │   └── authorization.ts        # authenticated/role guards
│   ├── models/
│   │   └── User.ts                 # account schema/indexes and safe DTO
│   ├── cli/bootstrap-admin.ts      # one-time interactive bootstrap
│   └── routes/
│       ├── auth.ts                 # csrf/register/login/logout/current-user
│       └── admin-users.ts          # ADMIN-created STAFF operation in spec
└── test/
    ├── unit/
    ├── integration/
    └── contracts/
```

**Structure Decision**: Gắn auth module vào hai workspace đang có. API/session/account persistence thuộc `server/`; role-aware UI thuộc `client/`; không tạo shared package, identity provider, separate admin application, payment/inventory workflows hoặc account-recovery service. `connect-mongo` sở hữu documents trong collection `sessions`; không tạo `AuthSession` Mongoose model trừ khi integration test chứng minh cần custom behavior.

## Technical Design Decisions

### Session lifecycle

- **Engineering proposal**: opaque server-side session với `express-session` `1.19.0` và `connect-mongo` `6.0.0`, dùng MongoDB client hiện có. Không dùng JWT hoặc browser Web Storage: logout, thu hồi và kiểm tra active account cần authority phía server.
- Cookie chỉ mang session identifier đã ký; payload phía server giữ user ID, CSRF token và mốc `absoluteExpiresAt`, không giữ password/hash hoặc role làm nguồn authority. Dùng session ID có entropy cao và `transformId` hash transform để collection không lưu raw ID nếu integration test xác nhận tương thích.
- **Chính sách đã chốt**: absolute timeout đúng 8 giờ từ login, `rolling=false`, không sliding/rolling và không silent refresh. Kiểm tra `absoluteExpiresAt` ở server trên mỗi request; destroy/revoke session khi hết hạn.
- `connect-mongo` có thể refresh stored `expires` khi tương tác; stored `expires`/MongoDB TTL chỉ phục vụ garbage collection, không quyết định authorization. MongoDB TTL monitor chạy nền và deletion có thể trễ. `absoluteExpiresAt` là authority; test đảm bảo request/cookie không kéo dài quyền quá mốc tuyệt đối.
- Regenerate session ID sau login; logout destroy server record rồi clear cookie với cùng options. Mỗi protected request đọc user hiện hành; inactive/missing account hoặc `authVersion` mismatch bị từ chối và session đang dùng bị destroy. Status transition tăng authVersion, nên session cũ không sống lại sau reactivation. Không dựa vào role cũ trong session.
- Cookie local dùng tên không mặc định, `HttpOnly`, `SameSite=Strict`, `Path=/`, không `Domain`; `Secure=false` chỉ cho HTTP localhost dev. HTTPS deployment dùng `Secure=true`; dùng prefix `__Host-` chỉ ở môi trường Secure với `Path=/` và không Domain.
- `SESSION_SECRET` lấy từ server environment, tối thiểu 32 bytes entropy theo Express docs; session payload dùng `connect-mongo` cryptoAdapter với secret độc lập `SESSION_STORE_ENCRYPTION_KEY`. Cả hai chỉ có blank placeholders/instructions trong `.env.example`, không giá trị thật.

### Password, email and uniqueness

- **Engineering proposal**: npm `argon2` `0.45.1`, Argon2id async hash/verify, PHC-format output. Dùng tối thiểu OWASP `m=19456 KiB, t=2, p=1`, benchmark trên Windows/Node 24.14.1 và điều chỉnh nếu cần; package parameters phải được lock/verify khi triển khai.
- Chuẩn hóa email backend-side bằng trim và lowercase; không bỏ dấu chấm hoặc suffix `+tag`. Lưu canonical email trên `users.email`, unique MongoDB index là nguồn bảo đảm duy nhất. Friendly pre-check chỉ cải thiện lỗi; mọi duplicate-key sau race phải chuyển thành `EMAIL_ALREADY_EXISTS`.
- Mongoose `unique` là khai báo index, không validator. Bảo đảm index được tạo trước auth writes; nếu index build phát hiện dữ liệu trùng, không nhận ghi cho tới khi xử lý xong.
- Response dùng DTO allowlist; không serialize User document. Password/hash không xuất hiện trong response/error/log.

### Bootstrap and STAFF provisioning

- `npm run bootstrap:admin --workspace=server` là đề xuất one-time operator workflow, không phải public endpoint. Email/tên/password nhập tương tác; password không nằm trong args/history/source/log.
- Backend tạo `role=ADMIN` và immutable `isInitialAdmin=true` chỉ qua bootstrap. Unique partial index `{isInitialAdmin:1}` với filter `{isInitialAdmin:true}` là concurrency guard, hoạt động trên standalone MongoDB, không cần transaction. Nếu duplicate-key, command báo bootstrap đã được dùng; không đổi role hay reset password. Disable account không xóa marker.
- Sau bootstrap, chỉ ADMIN được tạo STAFF tại `POST /api/auth/admin/staff`; backend gán `STAFF` cố định, bỏ qua role từ request và unique email index xử lý race.
- **Chính sách đã chốt tại thời điểm lập plan**: ADMIN nhập mật khẩu ban đầu cho STAFF và chuyển riêng ngoài ứng dụng; không email invite, forced password change, change-password, forgot-password hoặc reset-password flow. Owner-approved extension ngày 2026-11-06 bổ sung đổi mật khẩu tự phục vụ theo FR-018; email/forgot/reset vẫn ngoài phạm vi.

### Backend authorization and transport security

- `requireAuth` kiểm tra session tồn tại/chưa hết hạn, đọc lại user, yêu cầu active và `authVersion` khớp. `requireRole('ADMIN')` bảo vệ STAFF create/list/status operations; chỉ CUSTOMER/STAFF có thể là target status changes. ADMIN target phải bị từ chối. Mọi endpoint future phải áp middleware riêng; chỉ UI gating không đủ.
- Client/backend hiện cross-origin do port (`5173`/`3000`) nhưng same-site localhost. Dùng `fetch(..., { credentials: 'include' })`; Express CORS chỉ cho các origin có trong allowlist từ `CLIENT_ORIGIN` (mở rộng 30/11/2026: nhiều origin và URL do Vercel cung cấp), bật credentials, cho phép `X-CSRF-Token` và methods cần thiết; không dùng wildcard. Local mặc định vẫn chỉ `http://localhost:5173`.
- Vì session dùng cookie, áp dụng synchronizer CSRF token gắn với session. `GET /api/auth/csrf` trả token trong JSON; mutations gửi `X-CSRF-Token`. Check token và Origin allowlist cho register/login/logout/STAFF creation/account-status update; `SameSite=Strict` là defense-in-depth, không thay token. Token giữ trong React memory, không URL/log/Web Storage. Sau login/regenerate session, cấp CSRF token mới.
- Thêm `express-rate-limit` `8.7.1` cho login/register với response 429 an toàn; generic invalid-credentials response, không khóa user vĩnh viễn. Default memory store chỉ phù hợp local single-process và reset khi server restart; shared limiter cho nhiều replicas nằm ngoài scope.
- Request logging không log body/header auth routes. Error responses không chứa raw DB/hash/session errors. Cookie signing secret đọc từ server env; không có giá trị thật trong `.env.example`.

### Frontend visual system and interaction

- `docs/UI_GUIDELINES.md` là nguồn chuẩn cho palette, Be Vietnam Pro, spacing, component dimensions, responsive split layout và accessibility. Auth UI desktop dùng vùng ảnh nội thất + form; mobile đặt form trước và loại bỏ horizontal overflow.
- **Superseded by the owner's later instruction**: use Tailwind CSS, shadcn/ui components and Lucide React in the existing React workspace. Keep the established CSS custom properties as the design-token source for the approved palette, dimensions and responsive behavior; use generated shadcn components rather than package-only integration.
- Self-host the Vietnamese Be Vietnam Pro WOFF2 subset via the pinned Fontsource package and retain its OFL license in `client/public/fonts/OFL.txt`. The prior decision to retain the room illustration was superseded by the owner's 2026-11-11 instruction to use `client/public/auth-interior.png` as the shared decorative artwork for `/login` and `/register`; this does not change auth behavior.
- `AuthProvider` khi load current account có trạng thái loading/unauthenticated/authenticated/error; forms có submitting/success/field/general errors; API 401/403/409/429/network/503 có trạng thái UI tương ứng. No social login, forgot/change/reset password hoặc placeholder button.
- Admin list/filter/status control chỉ render khi role hiện tại là ADMIN; mọi list/status mutation vẫn kiểm tra quyền tại backend.

### Account status management

- **Chính sách đã chốt**: ADMIN có thể vô hiệu hóa/kích hoạt CUSTOMER và STAFF; ADMIN status không thể thay đổi.
- `GET /api/auth/admin/accounts` chỉ trả CUSTOMER/STAFF với DTO allowlist và filter theo role/status. `PATCH /api/auth/admin/accounts/:id/status` chỉ nhận `{isActive:boolean}`; backend xác thực ADMIN, đọc role hiện hành và từ chối target ADMIN.
- Khi trạng thái thực sự đổi, backend atomically đổi `isActive` và tăng `authVersion`; status lặp lại là idempotent, không tăng version. Middleware kiểm tra version mỗi request; session cũ bị từ chối sau disable và tiếp tục bị từ chối sau reactivation cho tới khi login mới.
- Không hỗ trợ delete user hoặc thay đổi role qua account management. ADMIN không thể tự đổi status hoặc đổi status của admin khác trong feature này.

## R-xx / FR / SC Traceability

| Source | Design coverage | Verification artifact |
|---|---|---|
| R-01 direct | account model, CUSTOMER registration, STAFF/ADMIN distinctions, server auth/authorization, STAFF provisioning | `data-model.md`, `contracts/auth-api.md`, quickstart |
| R-03 prerequisite only | identity/role guard for later STAFF inventory operations; no inventory routes | scope note |
| R-05 prerequisite only | CUSTOMER identity groundwork; no checkout/price/shipping code | scope note |
| R-06 prerequisite only | role groundwork for later payment confirmation; no payment endpoints | scope note |
| R-09 prerequisite only | CUSTOMER identity groundwork for future owner-checked cancellation; no order routes | scope note |
| FR-001–FR-003 / SC-001–SC-002 | signup/login, validation, duplicate/confidential failure path | API + UI contracts; integration cases |
| FR-004 / FR-011 / FR-012 / SC-005 | current account, logout, 8h fixed expiry, inactive-account revocation | session model; integration cases |
| FR-005–FR-007 / SC-003 | server role source, auth middleware, forbidden operations | authorization matrix; tampering/403 cases |
| FR-008 | forms, loading/error states and role-aware UI | `contracts/auth-ui.md` |
| FR-009 / SC-004 | Argon2id, safe DTO, redacted logs | data model, quickstart security checks |
| FR-010 / FR-016 | CLI bootstrap, ADMIN-only STAFF creation and out-of-app initial-password handoff | user index/data model, quickstart race scenario |
| FR-011 / FR-014 / SC-005 / SC-007 | CUSTOMER/STAFF status list/toggle, no ADMIN status change, authVersion revocation | API/UI contracts, model and tests |
| FR-013 / FR-017 | no email/password-recovery, preserve D-01–D-04 and business scope | scope/quickstart |
| FR-018 / AC-83 | authenticated self-service password change, keep presenting session and revoke other sessions | `change-password.ts`, auth-session integration, account dialog |
| FR-015 / SC-006–SC-007 | Vietnamese responsive UI, states, accessibility and role controls | `docs/UI_GUIDELINES.md`, `contracts/auth-ui.md` |

## Delivery Plan

1. **Foundation**: add config names, User schema, normalized-email and initial-admin partial unique indexes; initialize indexes before auth writes; add hash/session/rate-limit dependencies and server test script.
2. **Session/security**: configure Mongo store and cookie/CORS/CSRF middleware; enforce absolute expiry and live account lookup; keep public health endpoints independent from auth readiness.
3. **Auth API**: implement CSRF, register, login, current-user, logout and safe DTO; generic invalid-credentials behavior and duplicate-key mapping.
4. **Admin provisioning**: implement interactive one-time bootstrap CLI and ADMIN-only STAFF creation; verify bootstrap and email concurrency.
5. **Frontend**: follow `docs/UI_GUIDELINES.md`; add signup/login/current-account, logout, ADMIN STAFF form, account status list/toggle for CUSTOMER/STAFF, role-aware navigation, loading/error/expired/forbidden states at desktop/mobile.
6. **Verification/polish**: security-focused unit/integration/contract/UI tests, quickstart scenario pass, client/server typecheck and build. No email service or password-recovery flow.

Owner decisions from the latest instruction are resolved: 8-hour absolute session; ADMIN enters STAFF initial password and hands it off outside app; ADMIN can toggle CUSTOMER/STAFF active state but not ADMIN state. Remaining engineering values (rate-limit threshold, Argon2 benchmark settings) can be set in implementation without changing these policies.

## Complexity Tracking

Không có vi phạm constitution cần ngoại lệ. Hai workspaces hiện hữu là đủ; dùng server-side session store MongoDB vì logout/revocation là yêu cầu, không thêm shared package hoặc external identity service.
