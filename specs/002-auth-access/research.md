# Research: Xác thực và phân quyền

**Ngày rà tài liệu**: 2026-10-13. Đây là lựa chọn kỹ thuật đề xuất cho plan, không thay đổi yêu cầu nghiệp vụ hoặc D-01 đến D-04.

## 1. Quản lý phiên web

**Decision**: đề xuất opaque server-side sessions dùng `express-session` `1.19.0` và `connect-mongo` `6.0.0`, chia sẻ MongoDB client hiện có. Không dùng JWT trong browser.

**Rationale**:

- Logout có thể destroy session phía server; quyền được kiểm tra lại trên mỗi protected request.
- Tài khoản bị vô hiệu hóa có hiệu lực ngay ở request tiếp theo vì middleware đọc trạng thái user hiện tại, không tin role/state nhúng trong client token.
- Phù hợp React + Express trong một ứng dụng; không tạo identity provider hoặc refresh-token subsystem.
- Express cảnh báo `MemoryStore` mặc định chỉ phù hợp development/debug. `connect-mongo` cung cấp persistent store và dùng được MongoDB client hiện có.

**Cookie/CORS/CSRF**:

- `HttpOnly`, `SameSite=Strict`, `Path=/`, không `Domain`; `Secure=true` trên HTTPS, chỉ false cho localhost HTTP dev. Tên cookie không dùng default `connect.sid`; production có thể dùng `__Host-` prefix khi đáp ứng Secure/Path/no-Domain.
- CORS credential chỉ cho allowlist từ `CLIENT_ORIGIN` (mặc định local `http://localhost:5173`; mở rộng 30/11/2026 cho phép nhiều origin và URL do Vercel cung cấp); client gửi `credentials: 'include'`, server không dùng wildcard origin.
- Hai cổng là cross-origin nhưng cùng scheme/host localhost. SameSite giúp defense-in-depth, nhưng cookie auth vẫn cần CSRF protection.
- Dùng synchronizer token gắn với session, server trả token qua JSON và client gửi custom header cho mọi mutation (kể cả register/login/logout); kiểm tra Origin allowlist. Không log token.

**Lifetime**:

- Chủ dự án đã chốt absolute timeout 8 giờ từ login; hoạt động không gia hạn và session hết hạn yêu cầu login lại.
- **Technical decision triển khai**: `absoluteExpiresAt=login time + 8 hours`, `rolling=false`, không sliding/refresh. Kiểm tra `absoluteExpiresAt` ở server trên mỗi request; destroy session khi hết hạn.
- `connect-mongo` tài liệu ghi default TTL 14 ngày và refresh expiration khi user tương tác; vì vậy stored `expires`/MongoDB TTL chỉ là cleanup. MongoDB TTL monitor chạy nền và deletion có thể trễ. `absoluteExpiresAt` là authority; cookie renewal phải bị tắt và kiểm chứng.

**Alternatives**:

- Stateless JWT: không chọn vì cần logout/revoke và disable quyền ngay; phải thêm denylist hoặc DB lookup, làm mất lợi thế stateless và tăng lifecycle phức tạp.
- Cookie chứa toàn bộ session (`cookie-session`): không chọn vì role/CSRF/state cần server-side revocation và payload không nên được client giữ.
- Custom session schema/store: không chọn ban đầu; tăng code tự quản lý ID, TTL, renewal và security edge cases so với middleware/store hiện có.

## 2. Mật khẩu và thông tin account

**Decision**: đề xuất npm package `argon2` `0.45.1`, Argon2id async hash/verify, PHC-format output. Dùng tối thiểu OWASP `m=19456 KiB, t=2, p=1`, benchmark trên Windows/Node 24.14.1 và điều chỉnh nếu cần.

**Rationale**:

- OWASP Password Storage ưu tiên Argon2id; package cung cấp salt an toàn, PHC format, verify và kiểm tra rehash cần thiết.
- npm package metadata/README nêu Node `>=22`, PHC format, verification, prebuilt binaries cho Windows Server 2022 x64; runtime Node 24 đáp ứng mức Node và Windows x64 dự kiến.
- Node `node:crypto` Argon2 mới hơn (API history từ Node 24.7) nhưng primitive API không tự định dạng/verify PHC; package giảm rủi ro tự viết encoding/compare.

**Rationale and constraints**:

- Unique random salt riêng cho từng password; không dùng email làm salt. Không lưu cleartext.
- Trả safe DTO, không serialize User document; password/hash không xuất hiện response/error/log.
- Giới hạn kích thước input để giảm DoS nhưng không cắt cụt password; hỗ trợ Unicode. Log auth outcome/request ID, không ghi bodies/cookies/tokens.
- Rate limit login/register; không khóa account vĩnh viễn dựa trên sai password để tránh attacker gây denial of service.

**Alternatives**:

- Node built-in `scrypt`: no dependency và được OWASP chấp nhận nếu Argon2 không có, nhưng Node crypto API không tạo/verify PHC tự động; phải tự thiết kế phiên bản lưu hash và benchmark tham số lớn hơn.
- bcrypt: không chọn cho feature mới; giới hạn phổ biến 72 bytes và OWASP khuyến nghị chủ yếu để duy trì legacy.
- Fast SHA-256/PBKDF2 không được chọn (trừ khi yêu cầu FIPS tương lai xuất hiện); fast hash không phù hợp password storage.

## 3. Email chuẩn hóa và unique account

**Decision**: đề xuất trim + lowercase email trước khi tìm/ghi vào `users.email`; không tự xóa dấu chấm hoặc suffix `+tag` theo quy ước riêng của nhà cung cấp email. Tạo MongoDB unique index trên canonical email.

**Rationale**:

- `docs/DATABASE.md` đã đề xuất email lowercase và duy nhất.
- App pre-check không bảo vệ được hai đăng ký đồng thời; unique index là nguồn quyết định cuối cùng. Bắt duplicate-key error và chuyển thành `EMAIL_ALREADY_EXISTS` an toàn.
- Mongoose docs khẳng định `unique` là index helper, không phải validator; tests phải chờ index ready trước concurrent writes.

**Alternatives**: unique index collation có thể không phân biệt hoa/thường, nhưng canonical stored field dễ kiểm soát hơn và tránh truy vấn không dùng collation.

## 4. Bootstrap ADMIN concurrency

**Decision**: đề xuất cờ bất biến `users.isInitialAdmin` và unique partial index chỉ cho documents có `isInitialAdmin=true`; chỉ bootstrap CLI được phép gán cờ này. Bootstrap chạy trong CLI tương tác, không public API; nhập password ẩn, không đặt credential trong source, args, repo hoặc logs.

**Rationale**:

- Unique partial index cho phép tối đa một account initial-admin. Hai bootstrap chạy đồng thời cạnh tranh ở index; MongoDB chỉ cho một insert thành công, duplicate-key từ lần còn lại được báo “bootstrap đã được dùng”. Cách này không dựa trên check-then-insert và không cần multi-document transaction/replica set.
- Account bị disable vẫn giữ marker; route delete account không thuộc feature nên marker không bị xóa qua luồng auth.
- CLI khởi tạo indexes trước insert, không đổi role hoặc reset password khi chạy lại.

**Alternatives**: đếm ADMIN rồi insert dễ race; multi-document transaction trên singleton bootstrap record đòi hỏi topology transaction mà MongoDB local hiện chưa được xác nhận replica set. Unique index là ranh giới atomic tối thiểu.

## 5. STAFF provisioning and policy boundary

**Confirmed owner choice at the time**: bootstrap one-time first ADMIN; only ADMIN can issue STAFF; public registration remains CUSTOMER. ADMIN nhập initial password và chuyển riêng cho STAFF ngoài ứng dụng. Không gửi email tự động, không email verification, password change, forgotten password hoặc reset password.

**Technical proposal at the time**: ADMIN submits email/displayName/initial password via protected UI/API; server normalizes, hashes, assigns role STAFF and returns only safe account DTO. Forced password change was not added because no change-password flow was in scope.

**Scope update — 2026-11-06**: the owner later approved self-service password change for CUSTOMER/STAFF in an account dialog, verifying current password and preserving the presenting session while `authVersion` revokes other sessions. The earlier exclusion above is historical and is superseded only for password change; email, forgot-password and reset-password remain out of scope.

**Confirmed handoff boundary**: password communication is outside the app. The organization must use a separate channel; the chosen operational channel is not a software requirement in this feature.

## 6. CUSTOMER/STAFF active status management

**Confirmed owner choice**: ADMIN can disable/enable CUSTOMER and STAFF, but cannot change status for any ADMIN. A disabled account loses access on the next protected request. Reactivation does not restore its previous session.

**Technical design**: store an internal `authVersion` on the account. Atomically update `isActive` and increment this version only when status changes. Sessions capture the version at login; middleware compares it with the current user on every protected request. Old sessions stay invalid after reactivation without a cross-document transaction or bulk session-store query. Repeating a request for the already-current status is idempotent and does not increment the version.

## 7. Rate limiting and logging

**Decision**: đề xuất `express-rate-limit` `8.7.1`, route-scoped limits for login/registration with safe 429 errors and standard rate-limit headers. Its built-in memory store resets on process restart; this is adequate only for the current single local API process and is not a production distributed limiter.

**Rationale**: Express security guidance calls out brute-force protection; package currently exposes IP-based `keyGenerator`, configurable windows and stores. Use default IP handling (including IPv6 subnet logic), no unsafe trust-proxy setting, and do not partition solely by user-controlled email.

**Alternatives**: custom ad-hoc counters are easy to get wrong; Redis/shared store is out of scope absent multi-instance deployment.

## Current source checks

- Repo measured in prior feature work: Node `v24.14.1`, npm `11.11.0`; root `engines.node` is `>=24 <25`.
- Existing dependencies already include React/Vite, Express, Mongoose and dotenv; existing MongoDB local `/api/health/database` ping succeeded in T021 of feature 001.
- Existing `server/src/app.ts` CORS allows one configured origin but only GET/OPTIONS, no credentials and no CSRF header; auth plan must extend it.
- Existing `server/src/database.ts` exposes Mongoose readiness/ping and connection; auth and session store must share that connection rather than create a second DB connection.
- Existing client is a single start page; there is no user model/auth routes/session storage or auth UI.

## Official/current sources consulted on 2026-10-13

- [Express `express-session` 1.19.0 docs](https://expressjs.com/en/resources/middleware/session.html) — server-side storage, `MemoryStore` warning, regenerate/destroy, cookie flags and secret config.
- [connect-mongo README](https://github.com/jdesboeufs/connect-mongo) and [npm latest metadata](https://registry.npmjs.org/connect-mongo/latest) — current `6.0.0`, Express-session store, TTL refresh behavior, transformId/cryptoAdapter, peer dependency and Node/driver compatibility. Recheck Express 5.3 compatibility during install.
- [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) and [CSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) — server-side sessions, cookie protection, expiration/revocation, synchronizer token and Origin defense.
- [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) — Argon2id minimum profile, salt, work-factor benchmark/upgrading.
- [argon2 npm page / README](https://www.npmjs.com/package/argon2) — latest `0.45.1`, PHC format, async hash/verify, Node `>=22`, prebuilt Windows binaries.
- [Node 24 crypto API](https://nodejs.org/docs/latest-v24.x/api/crypto.html) — native Argon2 and scrypt alternatives.
- [MongoDB unique indexes](https://www.mongodb.com/docs/manual/core/index-unique/) and [partial indexes](https://www.mongodb.com/docs/manual/core/index-partial/) — duplicate guarantees and unique partial constraint semantics.
- [Mongoose validation docs](https://mongoosejs.com/docs/validation.html) — `unique` builds an index, not a validator; concurrent duplicate writes result in duplicate-key errors.
- [MongoDB TTL indexes](https://www.mongodb.com/docs/manual/core/index-ttl/) — asynchronous cleanup, not an exact authorization timeout.
- [Express security best practices](https://expressjs.com/en/advanced/best-practice-security.html) and [express-rate-limit 8.7.1 docs](https://express-rate-limit.mintlify.app/reference/configuration) — credentialed login needs rate limiting; default memory store is process-local.
- [MDN CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS) and [cookies](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Cookies) — credentials require exact origin and cookie policy; no wildcard with credentials.
