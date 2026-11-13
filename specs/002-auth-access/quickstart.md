# Quickstart: Kiểm chứng auth trên Windows

Hướng dẫn này mô tả implementation `002-auth-access` và UI remediation hiện tại. T001–T045 đã hoàn thành theo phạm vi hiện tại. T035 ghi nhận quyết định ảnh cũ và đã được thay thế bởi chỉ dẫn ngày 2026-11-11: dùng ảnh `client/public/auth-interior.png` trong AuthLayout.

## Prerequisites

- Node.js 24 LTS, npm workspaces, PowerShell và browser.
- MongoDB local đã được ping thành công trong T021 của feature `001-bootstrap-platform`; việc đó chưa tạo user/auth/session models.
- Auth backend dùng MongoDB local và server-only secrets `SESSION_SECRET` cùng `SESSION_STORE_ENCRYPTION_KEY`. Không đưa session secrets, initial ADMIN password hoặc password STAFF vào source, client `.env` hay Git.
- Sao chép `server/.env.example` thành `server/.env`. Đặt `MONGODB_URI` tới MongoDB local, `CLIENT_ORIGIN=http://localhost:5173`, và hai khóa session khác nhau. Có thể để `MONGODB_TEST_URI` trống; test helper tạo database `_test` riêng từ URI MongoDB local. Nếu đặt biến này, database được chỉ định phải kết thúc `_test`.

## Cấu hình và chạy client/server

Từ repo root:

```powershell
npm install
Copy-Item client/.env.example client/.env
Copy-Item server/.env.example server/.env
```

Trong `server/.env`, cấu hình MongoDB local rồi sinh hai secret session độc lập bằng lệnh setup. Lệnh chỉ báo đã cấu hình, không in key values:

```powershell
npm run setup:auth --workspace=server
```

Khi MongoDB sẵn sàng nhưng session secrets còn thiếu/sai, `/api/auth/csrf` trả `503 AUTH_CONFIGURATION_REQUIRED` với lệnh cấu hình; không có secret value trong response/log. Khi `MONGODB_URI` chưa sẵn sàng, auth routes fail closed và `/api/health/database` báo trạng thái riêng.

Trong một PowerShell:

```powershell
npm run dev:server
```

Trong PowerShell khác:

```powershell
npm run dev:client
```

Mở `http://localhost:5173`. Auth routes chỉ sẵn sàng khi MongoDB/session store/indexes đã sẵn sàng; health liveness không phụ thuộc các thành phần đó.

## Bootstrap first ADMIN

CLI tương tác đã được triển khai. Chạy từ terminal TTY:

```powershell
npm run bootstrap:admin --workspace=server
```

Nhập email/tên hiển thị qua prompt; mật khẩu được nhập không echo và không truyền ở command line. Kỳ vọng: chỉ tạo ADMIN đầu tiên; không ghi credentials/log. Unique partial index xử lý hai lần bootstrap đồng thời: tối đa một lần tạo thành công. Chạy lại sau khi bootstrap không đổi account/role/password. CLI từ chối non-TTY an toàn; chạy thủ công trong terminal tương tác.

## Auth acceptance walkthrough

1. Khách mở đăng ký, tạo CUSTOMER; kiểm tra response/profile chỉ có safe DTO và role `CUSTOMER`.
2. Đăng ký lại canonical email (kể cả khác chữ hoa/thường sau normalization): HTTP 409 `EMAIL_ALREADY_EXISTS`, không tạo document thứ hai.
3. Login đúng: session cookie opaque/HttpOnly xuất hiện; client hiển thị user/role. Sai password và email không tồn tại trả cùng generic 401, không tạo authenticated session.
4. Gọi current-account; không có cookie, cookie hỏng hoặc hết hạn nhận 401. Hash/password không có trong response/log.
5. Logout: session bị destroy và cookie hết hạn; request kế tiếp với cookie cũ nhận 401.
6. ADMIN lấy `GET /api/auth/admin/accounts`, vô hiệu hóa CUSTOMER/STAFF qua `PATCH /api/auth/admin/accounts/:id/status`; ADMIN target và request từ CUSTOMER/STAFF bị từ chối. Request tiếp theo của account bị disable nhận 401; bật lại không hồi sinh cookie cũ.
7. Gửi `role=ADMIN` hoặc `role=STAFF` trong register body: account vẫn CUSTOMER. Gọi `POST /api/auth/admin/staff` unauthenticated/CUSTOMER/STAFF: lần lượt 401/403; ADMIN tạo STAFF thành công và chỉ safe DTO được trả về.
8. Gọi mutation không có/giả mạo CSRF token hoặc từ Origin không cho phép: request bị từ chối. Gửi quá nhiều login attempts: HTTP 429, không tiết lộ tài khoản.

## UI validation walkthrough

Sau khi chạy frontend, kiểm thử lần lượt ở viewport desktop `1280×800` và mobile `360×800`:

1. Đăng ký/đăng nhập tiếng Việt: label rõ, field errors gắn đúng trường, nút loading/success/error; email trùng và sai password có message đã nêu trong `contracts/auth-ui.md`.
2. Dùng keyboard-only: tab order hợp lý, mọi action reachable, focus ring nhìn thấy; screen reader nhận trạng thái gửi/thành công/lỗi.
3. Đăng nhập CUSTOMER, STAFF, ADMIN: header/navigation thay theo role; không flash ADMIN controls trong lúc `/api/auth/me` loading; direct request từ role không đủ quyền vẫn nhận 401/403.
4. Với ADMIN, lọc và đổi trạng thái CUSTOMER/STAFF; confirm rõ account target. ADMIN accounts không xuất hiện và direct API target ADMIN bị từ chối.
5. Kiểm tra network failure, 429, 401/session expired và 403; UI không giữ quyền/dữ liệu cũ và không tự replay mutation.
6. Xác nhận không tràn ngang ở 360px, form đi trước ảnh trên mobile; không có social login, quên/đổi/reset password hoặc nút chưa có chức năng.

Design tokens, typography, button/input sizing, spacing, responsive wireframes và accessibility criteria nằm trong [UI Guidelines](../../docs/UI_GUIDELINES.md).

### Browser smoke trên test database

Các browser script dùng Chrome DevTools Protocol cục bộ. Chạy API riêng trên một database test cố định (không dùng database phát triển):

```powershell
# PowerShell thứ nhất, từ repo root
$env:AUTH_TEST_DATABASE = 'webselling_auth_browser_test'
Push-Location server
node --import tsx --import ./test/helpers/setup-env.ts src/index.ts
```

Ở cửa sổ khác, chạy client `npm run dev:client`, rồi mở Chrome với remote debugging và chạy CUSTOMER smoke:

```powershell
Start-Process 'C:\Program Files\Google\Chrome\Application\chrome.exe' -ArgumentList @('--headless=new', '--remote-debugging-port=9222', '--remote-allow-origins=*', '--user-data-dir=C:\Temp\auth-smoke-chrome', 'http://localhost:5173')
node server/test/browser/auth-flow-smoke.mjs
```

ADMIN smoke dùng fixture bootstrap test-only và credential tạm nhập dạng masked; không dùng credential thật:

```powershell
$env:AUTH_TEST_DATABASE = 'webselling_auth_browser_test'
$fixture = Get-Credential -UserName 'admin-smoke@example.test' -Message 'Nhập mật khẩu test-only'
$env:AUTH_SMOKE_ADMIN_EMAIL = $fixture.UserName
$env:AUTH_SMOKE_ADMIN_PASSWORD = $fixture.GetNetworkCredential().Password
node --import tsx --import ./server/test/helpers/setup-env.ts ./server/test/browser/seed-admin-fixture.mjs
node server/test/browser/admin-access-smoke.mjs
Remove-Item Env:AUTH_SMOKE_ADMIN_EMAIL
Remove-Item Env:AUTH_SMOKE_ADMIN_PASSWORD
```

Tắt API bằng Ctrl+C để dọn database `webselling_auth_*_test`; helper chỉ xóa database khớp tên test chuyên dụng. Nếu tiến trình bị buộc dừng, kiểm tra database suffix trước khi dọn thủ công.

## Session expiry check

- Session expiry **8 giờ absolute từ thời điểm login đã được chủ dự án chốt**; không gia hạn theo activity.
- Với test, cấu hình test-only TTL ngắn hoặc chỉnh `absoluteExpiresAt` bằng fixture; không chờ 8 giờ.
- Khi tới expiry: backend từ chối protected request dù store record còn tồn tại; UI xóa trạng thái in-memory và yêu cầu đăng nhập lại. Gọi API thường xuyên không được kéo dài absolute deadline.
- MongoDB TTL collection chỉ cleanup async; stale document tồn tại thêm không được xem là authenticated session.

## Validation commands

```powershell
npm test
npm run typecheck
npm run build
npm audit
```

Kỳ vọng: contract/unit/integration tests cho duplicate email, login sai, privilege tampering, 401/403, cookie/CSRF, logout, 8h absolute expiry không gia hạn, status disable/reactivate và authVersion revocation, STAFF provisioning, Admin target denial, bootstrap concurrency và UI desktop/mobile đều đạt. Integration kiểm tra index/bootstrap/session cần MongoDB thật hoặc test database riêng có indexes được tạo; thiết kế bootstrap không yêu cầu multi-document transaction/replica set. Nếu chỉ dùng mocks, báo rõ và không tuyên bố concurrency/database persistence đã kiểm chứng.

## Current evidence and limits

- **T035 status:** at the time, the owner's decision was to retain `interior-room.svg`; that artwork was later removed after the hero moved to the owner-supplied photo slideshow. This later storefront change does not alter feature 002 authentication behavior.

- **Đã chạy sau remediation:** `npm test` — client 7/7, server unit 2/2, server integration 6/6 trên MongoDB local thật trong database `_test` riêng; `npm run typecheck`, `npm run build`, `npm audit` (0 vulnerabilities).
- **UI stack đã kiểm tra:** Tailwind 4.3.3 qua Vite plugin, shadcn source-generated Button/Input/Select trong `components.json`/`src/components/ui`, Lucide React 1.57.0 và Be Vietnam Pro WOFF2 được import/bundle local; `npm ls` dependency check và source/config/use check đã thực hiện.
- **Browser walkthrough:** `auth-flow-smoke.mjs` kiểm tra CUSTOMER registration/login, duplicate/invalid, sai/đúng mật khẩu, loading/live-region/network, password show/hide, service-alert presentation, current-account/logout; `admin-access-smoke.mjs` kiểm tra STAFF create, duplicate, list/filter/status và role-aware controls. 1280×800 và CDP 360×800 đã được kiểm tra; document width mobile là 360px. Expired/configuration UI response dùng DevTools mock; API config 503/200 và API expiry dùng MongoDB thật/test clock.
- **Lỗi service thật đã chẩn đoán:** DB ping healthy nhưng hai session secret trong `server/.env` trống, khiến session store không init và auth API trả 503. `setup:auth` tạo khóa riêng chỉ trong ignored `.env`, không in values; sau restart database health vẫn 200 và `/api/auth/csrf` trả 200. Thiếu key giờ trả `AUTH_CONFIGURATION_REQUIRED` với hướng dẫn an toàn, không lộ secrets.
- **Dev API smoke đã chạy:** với email/password ngẫu nhiên tạm (không ghi vào log/báo cáo, account được xóa sau test) chạy CSRF 200 → register CUSTOMER 201 → login 200 → `/api/auth/me` 200/no-store → logout 204 → cookie cũ 401 trên MongoDB dev thật. Hiện có đúng một `role=ADMIN` với `isInitialAdmin=true`; không đọc/in email hoặc mật khẩu, không tạo hoặc đổi ADMIN.
- **API/session:** unique email race; Argon2id; session payload encryption + hashed ID; HttpOnly/SameSite cookie; CSRF/Origin gate; live role/status/authVersion checks; logout revocation; 8h expiry; admin-only staff/list/status, status update idempotent; health liveness độc lập.
- **CLI evidence:** concurrency/rerun service tests pass và non-TTY smoke từ chối an toàn; chưa chạy nhập mật khẩu bằng terminal TTY tương tác.
- **Giới hạn còn lại:** không có ảnh nội thất được cấp phép nên hero vẫn là illustration SVG (T035); screen-reader vật lý chưa chạy dù DOM live regions/keyboard focus đã được kiểm tra; bootstrap CLI chưa chạy thủ công trong terminal TTY. Browser smoke cần Chrome DevTools Protocol; rate limiter dùng memory store cho một process; production HTTPS và nhiều API replicas chưa kiểm chứng. ADMIN browser test chỉ dùng fixture `_test`.
- **Chính sách đã chốt:** session hết hạn absolute sau 8 giờ, không gia hạn. ADMIN nhập mật khẩu ban đầu cho STAFF và chuyển riêng ngoài ứng dụng; không email tự động, verification, đổi/quên/reset password. ADMIN quản lý active status CUSTOMER/STAFF, không thay đổi status ADMIN. D-01 đến D-04 không đổi.
- **T035 final clarification:** lack of a licensed photo is not an open blocker for feature 002; the owner explicitly chose the existing SVG, and no photograph was added.
