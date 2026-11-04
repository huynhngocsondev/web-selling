# Hướng dẫn giao diện — cửa hàng nội thất

**Phạm vi**: design system và quy ước ba shell đã triển khai cho Storefront, Auth và Admin (features `002-auth-access` và `004-role-based-layouts`), các màn hình hiện có của feature `007-checkout-orders`, và phần UI/provider-unavailable, CUSTOMER status, ADMIN payment/refund workspace của feature `008-payment-integration`. Local simulator và Admin financial sample fixtures là hai namespace demo riêng; fixture không bật simulator. MoMo/bank provider handoff thực tế còn bị gate. Capability do backend quyết định và UI không thay thế quyền nghiệp vụ.

## Hợp đồng trình bày thanh toán feature `008` (triển khai một phần)

- Khi feature 008 có UI, trình bày riêng hai mốc từ D-01: `paymentDueAt` (15 phút từ tạo order; từ đây không còn charge/retry/đổi phương thức) và `verificationEndsAt = paymentDueAt + 5 phút` chính xác. Grace luôn 5 phút, được lưu cố định lúc tạo order; vẫn giữ hàng để xác minh khoản nhận đúng hạn.
- Countdown chỉ mang tính thông tin; backend quyết định điều kiện. Qua `paymentDueAt`, chuyển sang trạng thái “Đang xác minh”, không tiếp tục hiển thị CTA thu tiền mới. Kết quả chưa rõ không được trình bày như thất bại hoặc thành công.
- CUSTOMER vẫn có thể yêu cầu hủy khi attempt `PENDING`/`UNKNOWN` nếu chưa có PAID commit. Nếu hủy thành công, trạng thái order là “Đã hủy”; receipt được xác minh sau đó phải được thể hiện riêng là cần đối soát/hoàn, không phải payment success hoặc order đã khôi phục.
- Trong Admin, receipt phải cho thấy `paidAt/receivedAt`, thời điểm notification đến và `verifiedAt` riêng nếu có; không gộp thành một timestamp. Trạng thái order, tiền thực nhận/đối soát và tiến độ hoàn tiền luôn là các thông tin riêng.
- Đơn đã hủy nhưng có receipt được xác minh cần hiển thị rõ “Đã hủy — cần đối soát/hoàn tiền” thay vì “Chưa thanh toán” hoặc “Đã hoàn”. Không cung cấp control mở lại đơn/giữ hàng.
- `/checkout` hiện đọc capability do backend cung cấp. Khi không có phương thức sẵn sàng, hiện unavailable rõ ràng, không render lựa chọn/thao tác thanh toán và không tạo đơn. Quote vẫn chỉ là bước rà soát.
- `/orders` và `/orders/:orderId` trình bày riêng trạng thái đơn, payment/attempt, receipt times, reconciliation và refund. Timestamps `receivedAt`, `notificationReceivedAt`, `verifiedAt` không được gộp; đơn CANCELLED có receipt cần đối soát không hiển thị như chưa nhận tiền hoặc đã hoàn.
- `/admin/payments` và `/admin/refunds` là các list/detail route ADMIN-only đã nối API; filter là draft đến khi submit, và refund partial/pending không được trình bày là hoàn đủ.
- Trong Admin, `/admin/orders` có hai cột/nhãn riêng cho trạng thái đơn và thanh toán. Chi tiết đơn đặt mã đơn, trạng thái riêng và hành động hợp lệ ở đầu trang; sau đó tách sản phẩm, giao hàng, tóm tắt thanh toán, hoàn tiền và timeline. Dùng actor ID/time khi DTO có; không tự dựng tên người dùng từ ID.
- Danh sách đơn hiện có người nhận trong order DTO, chưa có tên/email tài khoản khách hàng riêng; dùng nhãn “Người nhận” thay vì gán nhầm người nhận thành chủ tài khoản.
- Payment queue ưu tiên mã đơn, phương thức, phải thu, khoản nhận được ghi nhận, trạng thái và lý do xử lý. Payment detail đặt “Xem đơn hàng” ở đầu trang và tách lần thử khỏi receipts. Summary đối soát phân biệt tiền nhận, số phân bổ, phần dư và nghĩa vụ còn lại theo đúng DTO; nhãn xử lý dùng ngôn ngữ dễ hiểu nhưng không đổi trạng thái nghiệp vụ.
- Dùng shared `client/src/components/AdminFinancialMetrics.tsx` để nhóm 3–4 tổng số tiền quan trọng trên payment/refund detail. Panel theo Surface/Line tokens, giá trị dùng tabular numerals; số dư cần xử lý được nêu bằng label và helper cụ thể thay vì màu sắc đơn thuần.
- Refund list/detail đặt ba khoản **Cần hoàn**, **Đã hoàn**, **Còn lại** thành các trường riêng; hiển thị lý do, order, nguồn receipt và lịch sử từng lần chuyển với thời điểm/tham chiếu/actor nếu có. Nút “Ghi nhận lần hoàn” luôn kèm preview số tiền và số còn lại sau khi nhập; chỉ ADMIN có thể xác nhận chuyển thực tế. Dữ liệu nguồn không có thì nêu rõ, không thay bằng giá trị giả.
- Điều hướng theo mã đơn dùng các ID hiện có: order → payment/refund; payment/refund → order; payment ↔ refund. Khi đi từ detail tới list, URL giữ truy vấn phù hợp của đúng loại danh sách, không mang status filter của loại tài nguyên khác sang.
- Mọi Admin view/list/detail có `providerId` hoặc method `LOCAL_SIMULATOR` giữ nhãn “Thanh toán mô phỏng — không dùng tiền thật”. Fixture tài chính quản trị dùng identity riêng `ADMIN_DEMO_FIXTURE`, marker `demoOnly` và nhãn “Dữ liệu mẫu — mô phỏng”; đây không phải LOCAL_SIMULATOR, receipt thật hoặc khoản hoàn thật. Không trình bày khoản mô phỏng là đã nhận/đã hoàn tiền thật; không bật thao tác đối soát, xử lý đơn, hủy đơn hoặc ghi nhận chuyển hoàn thực tế cho hồ sơ mẫu.
- Shared `FormMessage` có variant thông tin trung tính cho trạng thái “đã tạo/bàn giao nhưng đang chờ xác minh”; không dùng màu success để ngụ ý khoản tiền đã được xác nhận. Error dùng `alert`/assertive live status; info/success dùng `status`/polite live status.
- Provider handoff thật, MoMo/bank adapter và browser/provider return vẫn chưa triển khai do provider gates. Các fixtures TEST_ONLY trong browser smoke không phải giao dịch, sandbox hoặc bằng chứng thanh toán.
- Local simulator là đường demo riêng, chỉ xuất hiện khi capability server đã bật hợp lệ và luôn mang nhãn “Thanh toán mô phỏng — không dùng tiền thật” tại checkout, trang simulator và order detail. Hành động scenario chỉ mô phỏng event; không dùng return URL để thay đổi trạng thái. Phí nền/nhóm mẫu phải có nhãn “Mẫu demo, chưa phải mức phí kinh doanh được duyệt” trong quote/order/admin shipping; badge chỉ đọc, không giống control.
- `ADMIN_DEMO_FIXTURE` chỉ dành cho records seed để hiển thị ba Admin workspace; không có capability checkout, provider, simulator action hoặc settlement. Order/payment/refund/receipt/ledger DTO phải giữ marker `demoOnly`; mọi action thay đổi trạng thái/kho/đối soát/hoàn bị ẩn ở UI và backend từ chối.
- `/payments/simulator/:orderId` thuộc CUSTOMER sở hữu đơn `LOCAL_SIMULATOR`; direct URL/reload không bỏ qua quyền, và Back/Forward/session expiry giữ nguyên order state từ API. Trang dùng FormMessage/info cho kết quả demo, tiếng Việt cho trạng thái, và scenario buttons có nhãn rõ/keyboard focus; không render simulator action cho MoMo/bank hoặc order không có marker tương ứng.
- Giữ shared Button/Alert, field semantics, live status, keyboard/focus, responsive và reduced-motion rules bên dưới.

## Hướng nghệ thuật

Gợi không khí showroom nội thất hiện đại ban ngày: nền thoáng như tường vôi sáng, màu xanh rừng đậm làm điểm điều hướng, một lượng nhỏ màu walnut làm dấu vật liệu. Ảnh nội thất thật là điểm nhấn duy nhất; form và bảng quản lý gọn, đọc nhanh, không biến mọi nhóm thành card giống nhau.

**Ngoại lệ theo quyết định chủ dự án cho feature `002-auth-access`**: giữ illustration SVG phòng nội thất hiện có; không yêu cầu hoặc thêm ảnh chụp trong feature này. Hướng ảnh thật ở trên vẫn áp dụng cho màn hình/feature khác khi có asset được phép sử dụng.

**Storefront feature `004`**: hero dùng lại asset dự án `client/public/interior-room.svg` (minh họa, không phải ảnh chụp). Repo hiện chưa có ảnh chụp không gian/sản phẩm được chủ dự án xác nhận quyền sử dụng; không lấy ảnh từ website tham khảo. Ảnh sản phẩm chỉ hiển thị từ các URL asset được duyệt trong API và dùng fallback khi thiếu/hỏng.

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
- Dùng `client/src/components/ui/dialog.tsx` cho modal; giữ heading/description có nhãn, focus trap và focus-return từ Radix. Dialog có nội dung dài phải giới hạn chiều cao và cuộn trong hộp thoại; overlay dùng nền token `Ink`, có thể bật `backdrop-blur-sm` theo ngữ cảnh mà không thêm animation nền/trang trí.
- Trước khi thêm component hoặc CSS, tìm kiếm cách dùng hiện có và mở file thực tế. Tạo abstraction chỉ khi có cách dùng lặp lại hoặc primitive dùng chung rõ ràng.
- CSS module/page stylesheet chỉ thêm khi có quy tắc khó diễn đạt gọn bằng Tailwind (ví dụ art/background, breakpoint/layout đặc thù hoặc autofill). Scope selector vào component/page, tái sử dụng token CSS và xóa stylesheet/import cùng lúc khi migration xong.
- Không giữ CSS class không còn được dùng, không đặt style giao diện chung tại một component cụ thể, và không dùng giá trị màu/font/radius tùy tiện trong JSX/CSS khi đã có token tương ứng.

Ví dụ: form dùng `<FormField>` + shadcn `<Input>`; lỗi dùng `<FormMessage>`; section ADMIN dùng `<SectionHeading>` và Tailwind `border-t border-border pt-...`; sửa appearance của mọi nút tại `components/ui/button.tsx`.

## Ba shell ứng dụng — feature `004-role-based-layouts`

Các shell là route layouts thực tế, dùng `<Outlet>` và route tree trong `client/src/App.tsx`:

| Layout | Routes hiện dùng | Quy ước |
|---|---|---|
| `StorefrontLayout` (`client/src/layouts/StorefrontLayout.tsx`) | `/`, `/products`, `/products/:slug`, `/account`, `/checkout`, `/orders`, `/orders/:orderId`, `/payments/simulator/:orderId` | Guest/CUSTOMER/STAFF trên storefront; `/account` chỉ hồ sơ CUSTOMER/STAFF và có link kho cho STAFF. Checkout/order/simulator pages yêu cầu CUSTOMER; checkout chỉ quote/review tới khi payment capability sẵn sàng. ADMIN được chuyển về `/admin` trước khi shell render, kể cả khi mở URL trực tiếp. |
| `AuthLayout` (`client/src/components/AuthLayout.tsx`) | `/login`, `/register` | Chỉ guest thấy form; CUSTOMER/STAFF đã đăng nhập về landing/safe return, ADMIN về `/admin` trước khi AuthLayout/form render. Đăng ký vẫn không tự đăng nhập. |
| `AdminLayout` (`client/src/layouts/AdminLayout.tsx`) | `/admin`, `/admin/accounts`, `/admin/catalog/**`, `/admin/inventory/**`, `/admin/shipping`, `/admin/orders`, `/admin/orders/:orderId` | Workspace ADMIN-only; sidebar chỉ Admin routes; logo về `/admin`; topbar chứa identity và logout thật, không có link Storefront/Auth hoặc `/account`. Decision 19 đã được import vào dev `furniture_dev`; production chưa được nạp catalogue. |
| `StaffInventoryLayout` (`client/src/layouts/StaffInventoryLayout.tsx`) | `/staff/inventory/**` | Workspace hẹp chỉ có tổng quan kho, phiếu nhập/xuất và lịch sử; không dùng AdminLayout. STAFF login mặc định vẫn tới `/account`; link từ account vào kho và link quay lại account. |

### Storefront shell

- Header desktop nằm trong container căn giữa của Storefront, có brand, search field giới hạn độ rộng vừa phải và account/role actions; category navigation ở hàng riêng. Không để search tự giãn chiếm hầu hết header.
- Từ desktop breakpoint, menu danh mục dùng disclosure “Danh mục” mở thành nhóm cột: category cha có link tới nhánh và các link lá thụt cấp dưới; category không có con là link trực tiếp. Ở viewport hẹp, cùng dữ liệu hiển thị trong drawer theo nhóm cha/con. Không dẹt cây thành một danh sách đồng cấp. Category filtering giữ `categoryId`/`q` trong URL và dùng API semantics hiện có.
- Trang chủ có hero hình không gian nội thất từ `interior-room.svg`, heading rõ và CTA “Khám phá sản phẩm” tới `/products`; bên dưới là nhóm danh mục cha/con và product grid lấy từ API thật. Không thêm ưu đãi, review, doanh số, số liệu hay mô tả chất lượng không có nguồn.
- Home/list dùng cùng product card và nhịp typography/spacing: ảnh có tỉ lệ nhất quán, tên/mã/giá đọc theo thứ bậc; giá dùng DTO API và ghi “Từ” khi có price range. Detail giữ gallery bên cạnh thông tin/biến thể trên desktop, xếp dọc ở mobile; thumbnail, SKU, giá và variant disabled giữ nguyên behavior feature 003.
- Home/list/detail dùng loading, empty, retry/error và broken-image fallback hiện có. Product detail có Add to cart chỉ cho biến thể/catalog đang active theo feature 006, có server stock rejection sát action và mở shared drawer chỉ sau success. Không hiển thị số tồn trên public catalog và không có checkout CTA.
- Drawer dùng `Dialog` primitive chung trong `client/src/components/ui/dialog.tsx`; tại viewport hẹp, menu chứa sản phẩm, danh mục thật và link account phù hợp role. Search vẫn là field dùng chung, không nhân đôi form.

### Cart — feature `006-shopping-cart`

- `/cart` nằm trong StorefrontLayout; guest/CUSTOMER dùng cùng lối vào giỏ ở header, icon-only trên mobile có accessible name/title và số lượng chỉ là thông tin đọc.
- Desktop tách danh tính sản phẩm, số lượng, giá hiện hành và trạng thái/thao tác thành các vùng thẳng hàng có separator; mobile xếp thành block có label, ảnh/fallback, số lượng và nút xóa riêng, không ép bảng ngang.
- Ảnh dùng URL public hiện tại từ API; dòng hidden/unavailable chỉ dùng snapshot được giữ trong cart, không lộ ảnh/catalog hiện tại. Khi thiếu hoặc tải ảnh lỗi, dùng fallback `CatalogImage`/`BrokenImageFallback` đã có.
- Tạm tính nêu rõ phạm vi dòng được tính, không thêm nút checkout hoặc tuyên bố giữ tồn. Loading, lỗi, context reset và mutation success/error hiển thị thành trạng thái riêng; lỗi không biến thành thành công giả.
- Thay đổi số lượng/xóa là button; liên kết sản phẩm và tiếp tục mua sắm là link thường trực. Quantity có label/error association, live status cho mutation và controls dùng được bằng bàn phím tại 360px/desktop.
- Cart và trang chi tiết dùng chung `client/src/components/QuantityStepper.tsx` với nút giảm/tăng, input số nguyên và label bền vững. Ba phần −/số lượng/+ ghép liền nhau, cùng kích thước tối thiểu 44×44px, chỉ bo góc ngoài; chữ số căn giữa và input không dùng spinner của `type=number`. Nút giảm bị khóa ở 1; nút tăng bị khóa tại giới hạn int64. Giá trị nhiều chữ số vẫn có thể nhập/chọn, có title đầy đủ và cần được kiểm tra không bị che tại viewport dùng thật. Trang chi tiết chỉ đổi lượng muốn thêm; chưa gọi cart API cho tới nút Add.
- Trên `/cart`, +/-/nhập số chỉ đổi draft; Enter/blur không tự lưu. Phía trên list chỉ có số lượng dòng sản phẩm; khu vực dưới sản phẩm cuối cùng chứa trạng thái đang lưu/thành công/lỗi chung, “Có thay đổi chưa lưu”, giải thích tổng tiền theo lượng đã lưu và nút “Cập nhật giỏ hàng”. Nút căn trái desktop, full-width trên mobile; disabled khi clean, input sai hoặc đang gửi. Lỗi riêng vẫn nằm dưới dòng tương ứng, giữ draft và có hành động tải lại rõ ràng.
- Dùng shared `useUnsavedNavigationGuard` + `UnsavedNavigationDialog` để giữ/bỏ đúng draft khi link nội bộ hoặc Back/Forward; beforeunload cảnh báo reload/close. Xóa dòng chỉ bỏ draft của dòng đó, giữ draft các dòng còn lại.
- Trên desktop, cột định danh, số lượng, đơn giá, thành tiền và thao tác xóa giữ thẳng hàng. Cảnh báo giá/tồn/trạng thái và lỗi mutation nằm thành vùng rộng toàn hàng bên dưới, không chen vào cột dữ liệu; trên mobile các trường xếp thành block có nhãn.
- Header cart action mở mini-cart drawer dùng Radix Sheet, không đổi URL. Drawer rộng 380–440px desktop, vừa viewport mobile; overlay tối theo token Ink, header/close riêng, danh sách cuộn và footer cố định. Loading, empty, error/retry, populated là các trạng thái riêng; empty không có subtotal/View cart; lỗi tải không được trình bày thành empty. “Xem giỏ hàng” mới đóng drawer và điều hướng `/cart`.
- Drawer dùng chung CartProvider với header badge, product detail và `/cart`; mở từ header phải GET cart mới nhất, add thành công mới mở, add lỗi không mở. Remove dòng cuối chuyển ngay sang empty. Dialog modal phải khóa scroll nền, trap/restore focus, đóng bằng Escape/overlay và tắt chuyển động khi `prefers-reduced-motion`.
- `/cart` desktop đặt danh sách bên trái và “Tóm tắt giỏ hàng” bên phải; mobile xếp danh sách trước summary. Summary chỉ dùng eligible subtotal do backend trả; nếu loại dòng do giá thiếu phải nói tổng chưa đầy đủ, không coi null là 0. Với giỏ không rỗng, “Tiến hành đặt hàng” chỉ mở bước quote/review `/checkout`; guest trở lại trang này sau khi đăng nhập. Không hiện shipping/free shipping/final total khi chưa có dữ liệu.
- Khi thêm/tăng bị backend từ chối do tồn, cạnh nút “Thêm vào giỏ” nêu lượng có thể bán hiện tại, số đang có trong giỏ và lượng tối đa còn thêm; dùng đúng dữ liệu lỗi có cấu trúc từ API. Giữ nguyên giỏ và đóng drawer. Dòng bị vượt tồn từ trước có thể giảm hoặc xóa; tăng thêm bị từ chối.

### Admin workspace

- Desktop có sidebar thường trực bên trái, topbar với breadcrumb, identity ADMIN và nút “Đăng xuất”; vùng route rộng dùng cho cây danh mục, danh sách sản phẩm/SKU và account management hiện có. Logo luôn về `/admin`. Chiều rộng, gutters và breakpoint được đặt bằng Tailwind utilities trong layout/page JSX; không chép số token vào stylesheet trang.
- `/admin` là trang điều hướng ngắn tới danh mục, sản phẩm/SKU và tài khoản, kèm hướng dẫn. Không có metric, chart, count tổng hợp hoặc placeholder CTA.
- `/admin/accounts` ghép form tạo STAFF với danh sách CUSTOMER/STAFF và filter/status controls hiện có. Không đưa ADMIN thành lựa chọn đích hay quyền đổi trạng thái ADMIN.
- Sidebar route active và breadcrumb dùng state từ React Router. Không có navigation link sang Storefront/Auth/account cá nhân; ADMIN vào các route đó được chuyển về `/admin` sau khi xác minh phiên. Trang Admin không hợp lệ/không đủ quyền không làm lộ DTO; backend vẫn kiểm tra quyền cho mọi API.
- Logout gọi API hủy session server-side. Chỉ sau khi xác nhận thành công mới clear user/CSRF state và replace tới `/login`; nếu lỗi, giữ màn hình Admin, hiển thị lỗi và cho thử lại.

### Shipping configuration — feature `007-checkout-orders`

- `/admin/shipping` là màn hình ADMIN-only đã triển khai một phần. Giữ hai tập dữ liệu rõ ràng, không nhập chung một list: khu vực giao hàng (tỉnh/thành, phí nền VND, trạng thái phục vụ) và nhóm vận chuyển (code/tên, phụ phí mỗi đơn vị VND, trạng thái hoạt động). Danh mục địa phương là tham chiếu versioned độc lập. Catalogue Decision 19 gồm 34 tỉnh/thành đã được import/activate vào dev `furniture_dev`; production chưa được nạp catalogue. Phí nền và trạng thái phục vụ vẫn chưa được cấu hình, không tự thay bằng mức phí hoặc trạng thái giả.
- Mỗi tập dùng list có cột/nhãn dễ quét và shared add/edit dialog. Trên desktop giữ header/cột thẳng hàng, trạng thái tách khỏi action và có row separators; trên mobile chuyển thành hàng/card có nhãn trường, không ép bảng ngang. Form/list độc lập dùng Surface, border và spacing token.
- Gán transport group trong dialog SKU/variant hiện có; SKU chưa gán group phải hiển thị rõ “Chưa chọn nhóm vận chuyển”, không tự gán. Group inactive vẫn là thông tin trạng thái, không trình bày badge như control; ADMIN chỉnh bằng action có label riêng.
- Dialog giữ label/error association, zero fee giải thích là miễn phí đã cấu hình, phân biệt với dữ liệu còn thiếu; giữ draft và thông báo lỗi khi validation/API thất bại; dirty-close cần xác nhận. Icon-only action có `aria-label`, tooltip, focus-visible và target tối thiểu 44×44px.
- Checkout quote trình bày riêng tiền hàng, base fee (một lần), surcharge theo từng SKU/quantity và tổng phí/tổng thanh toán. Không gộp breakdown thành một giá khó đối chiếu; lỗi thiếu/unserved locality hoặc thiếu/inactive group nêu hành động sửa dễ hiểu. Quote/review UI đã có; không có thao tác đặt hàng hoặc thanh toán trước handoff thật.
- Dùng palette/type/radius/shadow từ `client/src/styles/tokens.css`, Tailwind utilities, shared shadcn primitives, shared Button/Alert/FormField và Lucide; không thêm bộ CSS/controls riêng theo trang. Kiểm tra viewport 1280px/360px, keyboard, focus, loading/disabled/error và `prefers-reduced-motion` khi triển khai.

### Inventory workspaces — feature `005-inventory-management`

- ADMIN quản lý kho trong AdminLayout: `/admin/inventory`, `/admin/inventory/opening`, `/admin/inventory/receipts`, `/admin/inventory/issues`, `/admin/inventory/movements` và `/admin/inventory/adjustments`. ADMIN có tồn đầu kỳ và điều chỉnh/đảo; posted vouchers không có thao tác sửa hoặc xóa.
- STAFF dùng riêng `/staff/inventory/**` cho số dư/lịch sử và phiếu nhập/xuất thường. STAFF không thấy route/menu Admin; chỉ có thể sửa, ghi sổ hoặc hủy phiếu nháp do chính mình tạo. Việc phân công công việc kho diễn ra ngoài ứng dụng.
- Mỗi dòng số dư tách “Tồn thực tế”, “Đang giữ” và “Có thể bán”. SKU `OPENING_PENDING` hiện nhãn chưa ghi nhận tồn đầu kỳ, không hiển thị số 0 nội bộ như tồn thực tế. Chỉ ADMIN khởi tạo tồn đầu kỳ từ số đếm kiểm kê; zero là một số đếm hợp lệ.
- Màn hình phiếu và lịch sử dùng filter/search có label, field errors liên kết đúng input, loading/empty/error/retry/conflict/success rõ ràng. Phiếu nháp và đã ghi sổ có action khác nhau; không báo thành công khi API từ chối.
- Danh sách kho nhiều trường giữ header/cột thẳng hàng, SKU/quantity/status/actions phân biệt và có row separators trên desktop; mobile dùng card có nhãn trường, trạng thái riêng và action group. Form/list độc lập dùng Surface, border và spacing token; dùng shared Button, Select, Input, FormField/FormMessage, Lucide và focus-visible.
- Tất cả mutation kho được backend authorize theo role, trạng thái phiếu và quyền sở hữu nháp; việc ẩn link ở UI không phải cơ chế phân quyền. Feature kho không tạo/giải phóng checkout holds, không có đơn hàng, payment, refund hoặc multi-warehouse.

### Responsive navigation và bàn phím

- Storefront chuyển navigation chính thành drawer trên breakpoint mobile/tablet đang dùng trong JSX; Admin đổi sidebar sang drawer đến trước desktop breakpoint. Cả hai dùng Radix Dialog modal và wrapper dùng chung, không tự viết focus trap riêng. Admin topbar giữ nút “Đăng xuất” trên mobile và không có entry Storefront.
- Trigger có accessible name và `aria-expanded`; dialog có title/description, link active có `aria-current`, item đóng drawer khi chọn. Tab focus ở trong modal; Escape/close đóng và trả focus về trigger; focus-visible phải nhìn thấy. Giữ target tối thiểu theo hướng dẫn Buttons.
- Kiểm tra layout tại 1280×800 và 360×800; ở tablet, nội dung chuyển sang drawer/full-width phù hợp từng shell. Tránh overflow ngang; tôn trọng reduced-motion và giữ thứ tự đọc/keyboard hợp lý.
- Browser Back/Forward revalidates `/api/auth/me`; khi session hết hạn hoặc account bị vô hiệu hóa, role-only navigation và protected content được xóa/ẩn trước khi xác thực lại. Lỗi kết nối auth giữ thông báo retry thay vì đoán rằng người dùng đã signed out.

### Buttons

- Primary: Forest nền đặc, chữ trắng, cao 48px, radius 8px; một primary action cho mỗi form.
- Secondary/outline: nền Surface hoặc Surface muted cùng viền rõ theo token; dùng cho hành động phụ, thêm/sửa/đóng hoặc thao tác bật/tắt có thể đảo lại.
- Destructive: nền/viền/status Error và chữ đủ tương phản; chỉ dùng cho hành động phá hủy hoặc vô hiệu hóa, có confirm state nêu rõ account/role.
- Mọi `Button` ở trạng thái bình thường phải nhìn như control có thể bấm; không dùng text màu link và hover làm affordance duy nhất. Ghost dùng có chủ đích trong vùng chrome nhưng vẫn giữ hit area/focus rõ.
- Hover/active tăng contrast và có pressed feedback, không làm layout dịch chuyển. Loading đổi nhãn/trạng thái, có thể disable để chống gửi lặp; disabled có nền/viền/chữ riêng, không chỉ giảm opacity hoặc đổi cursor.
- Target tương tác tối thiểu 44×44px; nút chính full width trên mobile.

### Links, icon actions và status badges

- Dùng `<button>`/shared `Button` cho hành động và `<Link>/<NavLink>` cho điều hướng. Link trong nội dung/list phải khác text thường ngay khi chưa hover bằng màu hoặc underline; các entry trong nav cần cấu trúc/selected state phù hợp.
- Status badge là dữ liệu chỉ đọc: dùng nền/chữ status token và nhãn đầy đủ; không thêm hover, cursor-pointer, focus hoặc style giống nút.
- Control chỉ có icon phải có `aria-label`, tooltip native `title` hoặc shared Tooltip, focus-visible và target đủ lớn. Icon trang trí đặt `aria-hidden`; ưu tiên icon+nhãn cho hành động nhạy cảm như ẩn/bật, xóa tham chiếu hoặc logout.

### Management tables and panels

- Danh sách quản trị nhiều trường dùng cột semantic rõ và thẳng hàng theo header; mặc định phân chia `Tên`, `Trạng thái`, `Thao tác` phù hợp dữ liệu. Có row separators, padding hàng đủ rộng và không ép action sát với badge/nội dung.
- Cây cha–con thể hiện bằng nested rows/list, indentation và marker/icon phân cấp; nếu một hàng được chọn để sửa, dùng selected background/border ổn định và biểu diễn trạng thái chọn accessible.
- Mobile đổi bảng thành từng hàng/card có nhãn trường, trạng thái riêng và action group; không thu nhỏ cột tới mức chữ/action chồng nhau hoặc buộc scroll ngang.
- Panel độc lập chứa form/list dùng Surface, border và padding chung. Không bọc mọi đoạn text thành card; card dành cho nhóm nội dung hoặc hành động cần vùng làm việc riêng.
- Helper text hướng người dùng bằng hành động khả thi, ví dụ “Chuyển sản phẩm sang danh mục lá khác trước khi thêm nhánh con.” Không hiển thị chi tiết kỹ thuật như “backend kiểm tra lại khi lưu”.

### Search, filters and pagination on lists

- Dùng shared `client/src/components/ListPagination.tsx` cho summary “Hiển thị X–Y trên N kết quả” và điều hướng trang. Control có label, hỗ trợ bàn phím, trạng thái disabled rõ; nếu có page-size selector thì dùng lựa chọn được contract của danh sách cho phép.
- Mọi điều kiện tìm kiếm trong form chỉ được áp dụng khi submit toàn bộ form. Từ khóa, select, trạng thái, danh mục và ngày đều là draft; khi sửa draft không đổi URL, bảng, trang hiện tại hoặc phát request lọc/tìm kiếm.
- Bấm nút chữ “Tìm kiếm” hoặc Enter trên ô tìm kiếm áp dụng đồng thời toàn bộ draft bằng một lần cập nhật URL và một lần tải/lọc; filter mới đưa đúng danh sách về trang 1. Enter dùng để chọn giá trị ở select/date không được submit form. Nút x trong ô từ khóa chỉ xóa từ khóa draft.
- Phân trang, page size và sắp xếp chỉ dùng điều kiện applied hiện có; không kèm theo draft đang chỉnh dở. URL là nguồn applied: tải trực tiếp, reload, Back/Forward đồng bộ cả draft lẫn applied. “Xóa bộ lọc” reset toàn bộ draft/applied và trang về mặc định, trong một lần cập nhật.
- Ignore kết quả request cũ khi một query đã submit mới bắt đầu. Có trạng thái rỗng riêng; nút submit và nút xóa đặt cuối form sau toàn bộ ô nhập/bộ lọc, xếp dọc trên mobile, và nút submit phải có chữ hiển thị.
- Lưu query/page/filter trong URL khi danh sách là nơi tra cứu thường xuyên hoặc cần reload/back/share link; mỗi bảng độc lập trên cùng trang phải có query-key prefix riêng. Giữ query khi mở chi tiết rồi quay lại sau khi thao tác.
- Danh sách lớn phải tìm/lọc/count/sort/page ở server; không lọc dữ liệu của trang hiện tại như thể đó là toàn bộ danh sách. Chỉ dùng client-side search/paging khi endpoint trả đầy đủ tập dữ liệu vốn nhỏ/cố định, như catalogue 34 tỉnh/thành. Không mở rộng role chỉ để hiển thị control.
- Filter chỉ dùng trạng thái/dữ liệu đã có. Không thêm payment-status filter khi API không trả payment status; không suy diễn “đã thanh toán” từ trạng thái đơn.

### Dialogs, compact forms and confirmations

- Tạo STAFF và các tác vụ thêm/sửa ngắn dùng `Dialog` dùng chung; đặt trigger ở header hoặc action group, không chèn form giữa/bên dưới danh sách. Các trang có nhiều trường hoặc nhiều dòng dữ liệu vẫn dùng route riêng.
- Form trong dialog phải có title/description, label và error gắn đúng field, trạng thái đang lưu để chống submit lặp, giữ draft khi validation/API lỗi, và xác nhận bỏ nội dung khi người dùng đóng dialog đang có thay đổi.
- Focus trap do Radix quản lý. Khi đóng, focus trở lại trigger còn hiển thị; nếu thao tác làm trigger biến mất hoặc đổi chế độ responsive, chuyển focus tới heading/điểm thao tác thay thế đang hiển thị. Không chọn bản trigger đang bị ẩn trong desktop/mobile tree đồng thời render.
- Dialog xác nhận phải nêu tên/mã đối tượng và tác động cụ thể. Hủy phiếu nói rõ số dư có đổi không; ghi sổ nêu các SKU/số lượng và phần tồn/lượng giữ chịu ảnh hưởng; đổi trạng thái nêu tài khoản, vai trò và hệ quả đăng nhập.
- Sản phẩm và SKU được tổ chức trên trang sản phẩm riêng, phân nhóm thông tin sản phẩm, ảnh và biến thể; chỉ form thêm/sửa ảnh hoặc SKU ngắn mở dialog. Phiếu nhập/xuất nhiều dòng ở trang riêng, tách phần thông tin phiếu khỏi danh sách dòng.
- Mọi dialog dùng sizing/cuộn trong `DialogContent`, responsive từ 360px và không chạy animation khi `prefers-reduced-motion: reduce`. Khi form hoặc dialog còn thay đổi chưa lưu, chặn liên kết nội bộ và Back/Forward bằng cùng `UnsavedNavigationDialog`: “Tiếp tục chỉnh sửa” giữ route, dialog và draft; “Bỏ thay đổi” thực hiện đúng đích điều hướng vừa yêu cầu. Reload/đóng tab dùng browser warning.
- Với declarative `BrowserRouter`, dùng shared history guard cho POP Back/Forward; không giả định `useBlocker` hoạt động trong declarative mode. Guard không tạo entry giả hoặc sửa stack; POP bị chặn được phục hồi ở entry hiện tại. Khi người dùng xác nhận rời, phát tiếp đúng một lần POP đã yêu cầu. Không áp guard cho điều hướng chủ động từ logout, phiên hết hạn hoặc thiếu quyền.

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
- Network/503: hiển thị shared alert block có nền, viền, icon và nội dung retry rõ như “Chưa kết nối được. Kiểm tra kết nối rồi thử lại.” Không hiển thị thành công giả.
- 401/session expired/account disabled: clear user/CSRF state trong memory, yêu cầu đăng nhập lại, không replay mutation.
- 403: shared alert/error block với “Bạn không có quyền thực hiện thao tác này.” Không hiển thị dữ liệu được bảo vệ.
- 429: hiển thị thời gian chờ nếu server cung cấp `Retry-After`, không lộ rate-limit key.
- Empty list: nêu rõ chưa có tài khoản phù hợp; không tạo nút không có chức năng.
- `FormMessage` success/error dùng nền, viền, icon tương ứng cùng live status; không trình bày message chỉ bằng một dòng text màu.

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
- Shared `Button` và `Input` bỏ chuyển động translate/transition màu khi `prefers-reduced-motion: reduce`; trang cart không phụ thuộc animation để biểu diễn loading, trạng thái hay kết quả thao tác. Có thể ép media feature `reduce` trên browser để xác nhận transition duration ở mức không đáng kể.
- Select popup tắt zoom/slide animation và CSS transition khi `prefers-reduced-motion: reduce`; selection bằng bàn phím và focus trở về trigger vẫn phải hoạt động.

## Không thuộc hệ thống thiết kế feature này

- Không social login, email verification, email tự động, password change/forgot/reset UI.
- Cart navigation và mini-cart drawer đã được triển khai theo feature 006. Chỉ thêm entry/action checkout, đơn hàng, payment hoặc refund khi feature tương ứng hoạt động thật; không dùng link kho để ngụ ý có order holds.
- Ẩn control chỉ là UX. Mọi list/status/STAFF API đều phải xác thực và authorize ở backend.
