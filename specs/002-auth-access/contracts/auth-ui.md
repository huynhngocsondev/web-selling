# UI Contract: Xác thực, tài khoản và phân quyền

Frontend tích hợp vào `client/` hiện có. UI tiếng Việt và tuân theo [UI Guidelines](../../../docs/UI_GUIDELINES.md). UI chỉ phản ánh quyền do backend xác nhận, không phải ranh giới bảo mật.

## Auth state và role

| Trạng thái | Hiển thị |
|---|---|
| Đang tải `/api/auth/me` | Loading rõ ràng; không flash control được bảo vệ. |
| Chưa đăng nhập (`401`) | Header Storefront có cặp “Đăng nhập” (brand outline) và “Đăng ký” (primary) cạnh nhau ở góc phải trên mọi breakpoint, dùng `createLoginRedirect`/`createRegisterRedirect` với đường dẫn hiện tại; menu mobile giữ cả hai. Không hiện tài khoản/admin actions. |
| CUSTOMER | Email/tên/role, mục bảo mật với action mở dialog đổi mật khẩu, “Đăng xuất”; không hiện form ADMIN. |
| STAFF | Email/tên/role, mục bảo mật với action mở dialog đổi mật khẩu, “Đăng xuất”; không hiện quản lý account. |
| ADMIN | Email/tên/role, “Đăng xuất”, tạo STAFF và quản lý trạng thái CUSTOMER/STAFF. Không có thao tác thay đổi ADMIN. |
| Session hết hạn hoặc account bị vô hiệu hóa | Xóa user/CSRF state trong memory, hiển thị thông báo và yêu cầu đăng nhập lại. Session hết hạn tuyệt đối sau 8 giờ từ login, không kéo dài theo hoạt động. Sau khi account được bật lại, user phải đăng nhập mới. |
| Lỗi mạng/5xx/429 | Nêu rõ không tải/gửi được và cách thử lại; không giả trạng thái thành công. |
| Không đủ quyền (`403`) | Thông báo không có quyền; không hiện hoặc giữ dữ liệu bảo vệ. |

Ứng dụng kiểm tra current account khi khởi động. Profile và CSRF token chỉ giữ trong React memory; session cookie do browser quản lý với HttpOnly. Mọi state-changing request gửi `credentials: 'include'` và CSRF header.

### Lối vào xác thực trên header Storefront

- Guest: hai `Button asChild` cạnh nhau, cùng `min-h-11`. “Đăng nhập” dùng `brandOutline` + `UserRound`, “Đăng ký” dùng primary + `UserPlus`; cả hai có `aria-label`/`title`, icon `aria-hidden`, ring focus-visible và active feedback của shared primitive. Dưới `sm` chỉ hiện icon trong target 44×44px; từ `sm` hiện cả icon lẫn nhãn.
- `returnTo` lấy từ `pathname + search + hash` hiện tại. `createRegisterRedirect` dùng cùng nguyên tắc với `createLoginRedirect`: auth route và URL ngoài rơi về `/register`. Không đưa return target vào Web Storage.
- Menu mobile có hai `NavLink` với cùng đích và `returnTo`, mỗi link đóng `Dialog` khi chọn và có vùng nhạy ≥44px. Không thêm separator thừa.
- CUSTOMER/STAFF chỉ thấy “Tài khoản” → `/account`; ADMIN không render Storefront. Cặp nút guest không xuất hiện cho người đã đăng nhập và không thay thế `LoginRequiredDialog` cho action bị chặn.
- Không đổi nội dung `/login`, `/register`, `AuthLayout`, routing/API/session/role hay giao diện Admin.

## Trang đăng nhập và đăng ký

- Dùng cùng typography, palette, input, button, error và focus tokens từ `docs/UI_GUIDELINES.md`.
- Desktop rộng: vùng hình ảnh nội thất làm điểm nhấn và vùng form tách biệt; mobile: form đứng trước, không yêu cầu ảnh để hoàn tất luồng. Chi tiết split, palette, Be Vietnam Pro, type scale và spacing theo `docs/UI_GUIDELINES.md`.
- Giao diện, label, validation, helper text, success/error đều bằng tiếng Việt. Không có social login, “Quên mật khẩu”, password reset hoặc nút không có chức năng.

### Đăng ký

- Trường: email, tên hiển thị, mật khẩu và xác nhận mật khẩu (xác nhận phía client chỉ hỗ trợ UX; backend vẫn validate).
- Khi submit: hiện đang gửi, ngăn double-submit; khi hoàn tất báo tạo tài khoản và đưa đến đăng nhập. Đăng ký không tự đăng nhập và không yêu cầu xác minh email.
- Lỗi field gắn cạnh field; email trùng nêu rõ “Email này đã được đăng ký.”; lỗi kết nối nêu cách thử lại.
- Không có role selector. Request bị sửa thủ công vẫn không nâng role.

### Đăng nhập

- Trường: email và mật khẩu; submit có loading, ngăn double-submit và hiển thị lỗi rõ.
- Email sai, mật khẩu sai hoặc tài khoản disabled dùng thông báo chung; rate-limit có thời gian chờ an toàn, không tiết lộ account tồn tại.
- Login thành công lưu user DTO và CSRF token trong memory; không render hoặc lưu mật khẩu/hash/session ID trong browser storage.
- Tại mốc 8 giờ từ login, mọi activity vẫn dẫn đến trạng thái hết phiên; UI yêu cầu login mới thay vì silent renewal.

## Tài khoản hiện tại và đăng xuất

- Hiển thị email, tên và role server trả về; không hiển thị mật khẩu/hash/session data.
- Đăng xuất là action có CSRF token; sau success clear memory auth state, chuyển về signed-out UI và xóa cookie phía server.
- Khi current-account hoặc protected action trả 401, clear controls ngay; message: “Phiên đã hết hạn hoặc tài khoản không còn hoạt động. Vui lòng đăng nhập lại.” Không replay tự động hành động thất bại.
- Trường mật khẩu không hiển thị trực tiếp trong hồ sơ. CUSTOMER/STAFF mở dialog đổi mật khẩu bằng action rõ ràng; dialog hỏi mật khẩu hiện tại, mật khẩu mới và xác nhận, có validation mismatch, loading, lỗi và thông báo thành công.
- Submit gọi `POST /api/auth/change-password` với CSRF. Khi thành công, đóng dialog, xóa draft và báo rằng thiết bị khác đã đăng xuất; phiên hiện tại tiếp tục hợp lệ. Không lưu mật khẩu vào browser storage; không có quên/khôi phục mật khẩu.

## ADMIN: STAFF và trạng thái CUSTOMER/STAFF

- Chỉ hiện cho ADMIN đã xác nhận bởi `/api/auth/me`; backend vẫn bắt buộc kiểm tra ADMIN.
- Form tạo STAFF gồm email, tên và mật khẩu ban đầu; loading, field validation, email-trùng error, network error và success status đầy đủ. UI không echo mật khẩu sau submit. ADMIN chuyển mật khẩu ngoài ứng dụng theo chính sách vận hành đã chốt; không gửi email.
- STAFF creation mở trong dialog từ header trang tài khoản, không đặt form bên cạnh/chen vào danh sách. Dialog giữ draft khi lỗi, ngăn submit lặp và xác nhận khi đóng còn nội dung chưa lưu.
- Nếu STAFF dialog còn draft mà người dùng bấm liên kết hoặc Back/Forward, chặn điều hướng; tiếp tục sửa giữ nguyên dialog/nội dung, bỏ draft tiếp tục đúng đích điều hướng một lần. Không tạo history entry giả hoặc hỏi lặp. Logout/redirect auth không bị chặn.
- Bảng account chỉ liệt kê CUSTOMER/STAFF; mỗi dòng hiển thị email, tên, role, trạng thái active. Search tên/email, filter role/status, server pagination và empty/loading/error states có thể thao tác bằng keyboard. Text, role và status cùng thuộc draft của một form; chỉ nút “Tìm kiếm” hoặc Enter trên ô text mới áp dụng đồng thời toàn bộ form. Chỉnh draft không đổi URL/list/request; pagination dùng applied cũ. URL trực tiếp và Back/Forward đồng bộ cả form; clear reset cả draft/applied.
- UI gọi `GET /api/auth/admin/accounts` và `PATCH /api/auth/admin/accounts/:id/status`; action “Vô hiệu hóa”/“Kích hoạt” chỉ tác động CUSTOMER/STAFF. Hộp thoại xác nhận nêu tên, email, role và hệ quả với quyền đăng nhập; cập nhật dòng sau response thành công, khi lỗi giữ trạng thái cũ và báo lỗi.
- UI không hiển thị ADMIN và API từ chối mọi ADMIN target. Sau khi toggle, `authVersion` đổi; session cũ mất hiệu lực ở request được bảo vệ kế tiếp. Kích hoạt lại không làm session cũ hồi sinh.

## Accessibility và responsive behavior

- Input luôn có label programmatic rõ ràng; error liên kết với field; trạng thái submit dùng live region.
- Toàn bộ flow dùng được bằng bàn phím; focus ring rõ trên input/button/filter/table action.
- Text contrast tối thiểu WCAG AA cho nội dung thường; không dùng màu làm dấu hiệu duy nhất cho lỗi/trạng thái.
- Layout hoạt động ở desktop 1280px và mobile từ 360px; chuyển sang một cột, không tràn ngang, ảnh chỉ trang trí và không đẩy form xuống dưới nội dung dài.
- Tôn trọng `prefers-reduced-motion`; chuyển trạng thái không phụ thuộc animation.
- `docs/UI_GUIDELINES.md` là nguồn token hình ảnh/màu/font/distance/control; không thêm thư viện UI mới chỉ để thực hiện design system.
