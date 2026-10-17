# Hướng dẫn giao diện — cửa hàng nội thất

**Phạm vi**: design system dùng chung cho feature `002-auth-access` và các màn hình auth/account gần kề. Đây là yêu cầu trực tiếp của chủ dự án; design tokens không thay đổi quy tắc quyền nghiệp vụ. Backend luôn là nguồn quyết định quyền.

## Hướng nghệ thuật

Gợi không khí showroom nội thất hiện đại ban ngày: nền thoáng như tường vôi sáng, màu xanh rừng đậm làm điểm điều hướng, một lượng nhỏ màu walnut làm dấu vật liệu. Ảnh nội thất thật là điểm nhấn duy nhất; form và bảng quản lý gọn, đọc nhanh, không biến mọi nhóm thành card giống nhau.

**Ngoại lệ theo quyết định chủ dự án cho feature `002-auth-access`**: giữ illustration SVG phòng nội thất hiện có; không yêu cầu hoặc thêm ảnh chụp trong feature này. Hướng ảnh thật ở trên vẫn áp dụng cho màn hình/feature khác khi có asset được phép sử dụng.

## Bảng màu

| Token | Hex | Vai trò |
|---|---|---|
| `Canvas / Sương sớm` | `#F3F6F3` | Nền trang sáng, hơi xanh xám; không dùng làm chữ. |
| `Surface / Sứ` | `#FFFFFF` | Form, menu, bảng và vùng nội dung. |
| `Ink / Gỗ cháy` | `#24332E` | Heading/body text chính. |
| `Forest / Rêu sâu` | `#24594D` | Primary button, link, selected state; chữ trắng. |
| `Walnut / Óc chó` | `#9B633A` | Accent nhỏ, icon/chi tiết vật liệu; không dùng chữ nhỏ trên nền sáng nếu chưa đo contrast. |
| `Line / Đá vôi` | `#D7E0DA` | Viền input/divider nhẹ. |

Màu trạng thái: error `#B42318`, success `#176B4D`, secondary text `#586760`. Text thường phải đạt WCAG AA 4.5:1; chữ lớn tối thiểu 3:1. Không dùng màu làm dấu hiệu duy nhất cho lỗi/trạng thái. Focus ring dùng `#24594D`, rộng 3px với offset 2px.

## Typography tiếng Việt

- Font chính: **Be Vietnam Pro**, weights 400/500/600/700; dùng nhất quán cho body, heading và control để bảo đảm dấu tiếng Việt rõ.
- Ưu tiên self-host WOFF2 có Vietnamese glyph subset và giữ license OFL cùng asset; fallback `system-ui, -apple-system, "Segoe UI", sans-serif`.
- Type scale: 12px phụ trợ; 14px metadata; 16px body/control; 20px section heading; 28px page heading; 36px desktop hero heading. Line-height body 1.55, heading 1.15–1.25. Giữ chiều dài dòng khoảng 60–75 ký tự.
- Dùng sentence case; không dùng nhãn ALL CAPS, font mono làm trang trí hoặc tô một từ trong heading để tạo điểm nhấn giả.

## Spacing, layout và hình ảnh

- Base spacing 4px: `4, 8, 12, 16, 24, 32, 48, 64px`. Form fields cách nhau 20–24px; nhóm liên quan 12–16px; section cách 32–48px.
- Trang auth desktop (>768px): shell max-width khoảng 1240px, ảnh showroom/nội thất khoảng 52%, form khoảng 48%. Ảnh crop cover, ánh sáng tự nhiên và vật liệu gỗ/linen; form rộng 380–440px, căn trái và giữa theo chiều dọc.
- Không phủ chữ cần đọc lên ảnh và không dùng ảnh làm điều kiện để hoàn thành luồng.
- Tránh gradient trang trí, bộ card lặp lại, eyebrow ALL CAPS và shadow xám mặc định. Dùng surface/divider để phân tầng khi thực sự cần.
- Ảnh phải là asset được phép sử dụng; alt rỗng nếu trang trí, mô tả tiếng Việt ngắn nếu ảnh truyền thông tin.

### Wireframe auth

```text
Desktop (>768px)
┌──────────────────────────────────────────────────────────────┐
│  52% ảnh nội thất sáng          │  48% form, max 440px       │
│  gỗ/texture làm điểm nhấn        │  tên cửa hàng              │
│                                  │  heading + mô tả ngắn       │
│                                  │  email / mật khẩu           │
│                                  │  primary action             │
│                                  │  link đăng nhập/đăng ký     │
└──────────────────────────────────────────────────────────────┘

Mobile (<=768px)
┌──────────────────────┐
│ ảnh crop ngắn/ẩn     │
│ heading              │
│ email                │
│ mật khẩu             │
│ primary action       │
│ link auth còn lại    │
└──────────────────────┘
```

Mobile ưu tiên form; ảnh có thể ẩn hoặc thành crop trang trí phía trên, không đặt form bên cạnh ảnh. Hỗ trợ viewport từ 360px, padding ngang 16–20px và không tràn ngang.

## Components và tương tác

### Triển khai trong repo

- Nguồn palette, semantic shadcn aliases, font, radius và shadow là `client/src/styles/tokens.css`. Utility Tailwind tùy biến phải ánh xạ tới các biến ở đây; không khai báo lại cùng một giá trị màu/font/radius ở component.
- `client/src/styles.css` nhập token và giữ các quy tắc layout thực sự dùng chung của auth shell. Ưu tiên utility Tailwind tại JSX cho spacing/layout của section và các component riêng lẻ.
- Dùng `client/src/components/ui/` cho primitive shadcn (Button, Input, Select, Alert, Label); điều chỉnh primitive dùng chung tại đó, không sao chép markup/biến thể vào từng form.
- Dùng `FormField`/`FormMessage`/`LoadingStatus` cho field, phản hồi lỗi/thành công và trạng thái chờ; `SectionHeading` cho heading có icon; `AuthLayout` cho shell xác thực. Dùng `PasswordInput` cho mật khẩu để giữ accessible show/hide.
- Dùng Lucide React cho icon; icon trang trí phải `aria-hidden`, còn control có tên truy cập được.
- Trước khi thêm component hoặc CSS, tìm kiếm cách dùng hiện có và mở file thực tế. Tạo abstraction chỉ khi có cách dùng lặp lại hoặc primitive dùng chung rõ ràng.
- CSS module/page stylesheet chỉ thêm khi có quy tắc khó diễn đạt gọn bằng Tailwind (ví dụ art/background, breakpoint/layout đặc thù hoặc autofill). Scope selector vào component/page, tái sử dụng token CSS và xóa stylesheet/import cùng lúc khi migration xong.
- Không giữ CSS class không còn được dùng, không đặt style giao diện chung tại một component cụ thể, và không dùng giá trị màu/font/radius tùy tiện trong JSX/CSS khi đã có token tương ứng.

Ví dụ: form dùng `<FormField>` + shadcn `<Input>`; lỗi dùng `<FormMessage>`; section ADMIN dùng `<SectionHeading>` và Tailwind `border-t border-border pt-...`; sửa appearance của mọi nút tại `components/ui/button.tsx`.

### Buttons

- Primary: Forest nền đặc, chữ trắng, cao 48px, radius 8px; một primary action cho mỗi form.
- Secondary: nền Surface, viền Forest, dùng cho chuyển giữa đăng nhập/đăng ký và thao tác phụ.
- Destructive: viền/text Error; chỉ dùng khi vô hiệu hóa account và phải có confirm state nêu rõ account/role.
- Hover/active tăng contrast, không làm layout dịch chuyển; disabled phân biệt bằng màu và trạng thái, không chỉ giảm opacity.
- Target tương tác tối thiểu 44×44px; nút chính full width trên mobile.

### Inputs

- Cao 48px, font 16px, nền trắng, viền Line 1px, radius 8px, padding ngang 14px.
- Label luôn hiển thị phía trên; placeholder chỉ là ví dụ, không thay label.
- Focus dùng ring rõ; invalid có viền Error và lỗi gắn với field qua accessible description; disabled/read-only có trạng thái riêng.
- Password reveal control nếu có phải keyboard-accessible và không làm lộ giá trị khi form chuyển trạng thái.

## Nội dung và trạng thái UI

- Tất cả nội dung người dùng đọc là tiếng Việt, sentence case, động từ cụ thể: “Đăng nhập”, “Tạo tài khoản”, “Tạo nhân viên”, “Vô hiệu hóa”, “Kích hoạt”, “Đăng xuất”.
- Loading: disable submit, giữ layout ổn định, thông báo “Đang đăng nhập…”/“Đang tạo tài khoản…”, ngăn gửi lặp.
- Success: phản hồi thống nhất với action; đăng ký “Tạo tài khoản thành công. Hãy đăng nhập.”; cập nhật trạng thái account thông báo đã hoàn tất.
- Field errors gắn đúng input. Email trùng nói rõ đã được đăng ký; login error không tiết lộ email có tồn tại hay không.
- Network/503: “Chưa kết nối được. Kiểm tra kết nối rồi thử lại.” Không hiển thị thành công giả.
- 401/session expired/account disabled: clear user/CSRF state trong memory, yêu cầu đăng nhập lại, không replay mutation.
- 403: “Bạn không có quyền thực hiện thao tác này.” Không hiển thị dữ liệu được bảo vệ.
- 429: hiển thị thời gian chờ nếu server cung cấp `Retry-After`, không lộ rate-limit key.
- Empty list: nêu rõ chưa có tài khoản phù hợp; không tạo nút không có chức năng.

## ADMIN account-management view

- Heading “Tài khoản khách hàng và nhân viên”; toolbar filter role (CUSTOMER/STAFF) và trạng thái (Đang hoạt động/Đã vô hiệu hóa).
- Desktop hiển thị bảng cột email, tên, vai trò, trạng thái, thao tác. Mobile chuyển mỗi dòng thành block có nhãn, không ép bảng ngang.
- Mỗi state action có confirm rõ account target. ADMIN accounts không xuất hiện trong danh sách hoặc thao tác; không có nút đổi trạng thái ADMIN.
- Khi cập nhật thành công, chỉ đổi status của dòng tương ứng. Nếu response 401/403/network lỗi, giữ trạng thái server-known và báo lỗi, không optimistic success giả.

## Accessibility và reduced motion

- Semantic forms, buttons, table/list; input có accessible label, errors liên kết với field, submit/loading dùng live region.
- Toàn bộ form, nav, filter, dialog và status actions hoạt động bằng bàn phím; focus order theo thứ tự đọc.
- Focus ring luôn nhìn thấy; icon/màu phải đi cùng text/status label.
- Tôn trọng `prefers-reduced-motion`; không auto-run animation khi tải trang. Motion chỉ phản hồi thao tác, ngắn và không cản luồng auth.

## Không thuộc hệ thống thiết kế feature này

- Không social login, email verification, email tự động, password change/forgot/reset UI.
- Không menu sản phẩm/kho/đơn/thanh toán; các navigation này thuộc feature nghiệp vụ sau.
- Ẩn control chỉ là UX. Mọi list/status/STAFF API đều phải xác thực và authorize ở backend.
