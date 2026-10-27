# Website blueprint — cửa hàng nội thất

**Cập nhật:** 2026-10-23
**Mục đích:** Bản đồ mục tiêu cho cấu trúc màn hình, layout, điều hướng và các hành trình xuyên suốt. Đây là tài liệu định hướng tổng thể; không tự biến đề xuất hoặc dữ liệu còn thiếu thành yêu cầu nghiệp vụ.

## 1. Cách đọc và nguồn quyết định

Nhãn trạng thái:

- **ĐÃ CHỐT**: có trong `docs/PROJECT.md`, `docs/REQUIREMENTS.md` hoặc chỉ dẫn trực tiếp của chủ dự án, gồm D-01–D-04.
- **ĐỀ XUẤT**: cấu trúc màn hình, URL hoặc trình bày được đề xuất để tổ chức website; chưa phải nghiệp vụ mới được duyệt.
- **CHƯA ĐỦ**: cần dữ liệu hoặc quyết định trước khi màn hình có thể xử lý luồng thật.
- **ĐÃ CÓ / CẦN CHỈNH / CHƯA TRIỂN KHAI**: trạng thái code quan sát được tại ngày cập nhật, không suy ra từ checklist hoặc spec.

Nguồn nghiệp vụ chính là `docs/REQUIREMENTS.md`; `docs/WORKFLOWS.md` và các lựa chọn kỹ thuật trong `docs/DATABASE.md` vẫn là đề xuất nếu chưa được xác nhận. Các spec hiện có:

| Spec | Phạm vi | Trạng thái code |
|---|---|---|
| `specs/001-bootstrap-platform/spec.md` | Nền tảng, khởi chạy, API/database readiness | Đã triển khai. |
| `specs/002-auth-access/spec.md` | CUSTOMER đăng ký/đăng nhập, ADMIN tạo STAFF và quản lý active status CUSTOMER/STAFF | Đã triển khai. Giữ session tuyệt đối 8 giờ, không email/reset-password; giữ D-01–D-04. |
| `specs/003-catalog-product-variants/spec.md` | Catalog, danh mục, sản phẩm, biến thể và SKU | Đã triển khai. Chỉ ADMIN ghi catalog; không có kho/giỏ/checkout/payment. |
| `specs/004-role-based-layouts/spec.md` | Storefront/Auth/Admin layouts, role destinations, điều hướng và protected routes | Đã triển khai (T001–T033). STAFF landing `/account`, safe internal return, `/admin/accounts` và dashboard không có metric trong feature 004 là các quyết định đã chốt. |
| `specs/005-inventory-management/spec.md` | Tồn theo SKU, phiếu nhập/xuất, điều chỉnh và lịch sử | Đã triển khai: Admin/Staff inventory routes, vouchers, adjustments/reversals và movement history; checkout/order holds vẫn ngoài phạm vi. |
| `specs/006-shopping-cart/spec.md` | Guest/CUSTOMER cart, CUSTOMER persistence, one-time merge, giá/trạng thái hiện hành, stock gate khi add/increase, drawer và trang cart | Cart API/lifecycle/merge, stock gate, drawer và cart summary đã triển khai/kiểm chứng. Owner chấp nhận ngoại lệ bằng chứng lịch sử T044/T049 ngày 2026-10-27; giới hạn vẫn được công khai, không tuyên bố full test-first. Guest checkout tiếp tục mở theo Q-05. |

Feature 004 triển khai ba layout và tổ chức URL cửa hàng/auth/Admin; blueprint này mô tả bản đồ tổng thể, còn phạm vi và bằng chứng chi tiết nằm trong spec/plan/tasks, `docs/STATUS.md` và `specs/004-role-based-layouts/quickstart.md`.

## 2. Kiến trúc trải nghiệm và layout dùng chung

Ba layout phải có ranh giới rõ ràng; nội dung quản trị không đặt trong shell minh họa đăng nhập.

### StorefrontLayout — cửa hàng và tài khoản

- Dùng cho `/`, `/products`, `/products/:slug`, `/account` và các trang CUSTOMER sau này.
- Header: tên cửa hàng, điều hướng danh mục, tìm kiếm và tài khoản dành cho guest/CUSTOMER/STAFF; ADMIN đã xác thực không render Storefront.
- Main content dùng ảnh nội thất đã được duyệt, danh mục và sản phẩm thật. Footer là thông tin chung, không chứa chỉ số giả.
- Mobile: điều hướng thu gọn thành menu có nhãn và dùng được bằng bàn phím; nội dung không tràn ngang ở 360 px.
- Không hiển thị entry point khả dụng cho giỏ/checkout trước khi các chức năng đó được triển khai.

### AuthLayout — đăng nhập và đăng ký

- Chỉ dùng tại `/login` và `/register`; form xác thực, liên kết chuyển qua lại và thông báo trạng thái.
- Duy trì hướng thiết kế auth hiện có trong `docs/UI_GUIDELINES.md`, gồm Be Vietnam Pro, tokens, field labels, focus, validation và reduced motion.
- Account information, Admin menu, STAFF form và account-management list không nằm trong layout này.

### AdminLayout — khu quản trị

- Dùng cho `/admin` và toàn bộ `/admin/...`.
- Desktop: sidebar điều hướng, topbar có identity ADMIN, “Đăng xuất”, breadcrumb và vùng bảng/form rộng; logo luôn về `/admin`.
- Mobile: sidebar thu gọn thành menu/drawer có thể đóng bằng bàn phím; bảng chuyển thành danh sách/block đọc được; không tràn ngang.
- Chỉ chứa link tới chức năng đã triển khai. Mục tiêu trong blueprint chưa phải lời mời hiển thị nút giả.
- Mọi route và API được bảo vệ riêng ở backend; ẩn menu hoặc chặn route frontend không thay thế authorize backend.
- AdminLayout không có navigation link tới Storefront, `/account`, `/login` hay `/register`. Logout gọi auth API thật; chỉ sau khi session bị hủy mới clear client auth state và replace sang `/login`; lỗi giữ phiên và cho retry.

## 3. Bản đồ màn hình mục tiêu

`Data/API` ghi rõ nguồn hiện có và phần cần xây dựng. URL dưới đây là mục tiêu giao diện; mục `ĐỀ XUẤT` chưa được xem là quyết định backend/API.

### Khu cửa hàng

#### 3.1 Trang chủ cửa hàng — `/`

- **Mục đích / vai trò:** điểm vào cho guest, CUSTOMER và STAFF; catalog được đọc công khai theo R-02. ADMIN đã xác thực được chuyển về `/admin` trước khi Storefront render.
- **Layout:** StorefrontLayout.
- **Nội dung / hành động:** hero dùng minh họa nội thất project-owned `client/public/interior-room.svg` với CTA “Khám phá sản phẩm”; bên dưới là danh mục cha/con và product selection từ API thật; account action ở header. Asset SVG là minh họa, không phải ảnh chụp. Không có ảnh nội thất được cấp phép trong repo; không lấy ảnh từ website tham khảo. Không tạo banner khuyến mãi hoặc số liệu giả.
- **Đi vào / đi tiếp:** logo hoặc URL `/`; guest/CUSTOMER/STAFF sang `/products`, `/products/:slug`, `/login` hoặc `/account`. ADMIN không được vào Storefront.
- **Data/API:** tái sử dụng `GET /api/catalog/categories` và `GET /api/catalog/products`; `/api/demo` không phải nguồn sản phẩm.
- **Loading / empty / error / quyền:** skeleton/loading, empty state nếu chưa có sản phẩm/danh mục, lỗi tải có retry; guest không cần đăng nhập.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** — storefront dùng danh mục/sản phẩm thật; trạng thái hiện hành ở `specs/004-role-based-layouts/quickstart.md`.

#### 3.2 Danh sách, tìm kiếm và lọc sản phẩm — `/products`

- **Mục đích / vai trò:** guest/CUSTOMER/STAFF duyệt catalog, tìm theo tên/mã/SKU, chọn danh mục cha–con và sắp xếp; ADMIN chuyển về `/admin`.
- **Layout:** StorefrontLayout, nội dung image-led theo UI guidelines.
- **Nội dung / hành động:** cây/selector danh mục, tìm kiếm, sort, trang 12 sản phẩm; link từng sản phẩm. Không có tồn kho, status filter khách, giỏ hoặc checkout.
- **Đi vào / đi tiếp:** trang chủ, điều hướng danh mục, link trở lại từ chi tiết; mở `/products/:slug`.
- **Data/API:** `GET /api/catalog/categories`, `GET /api/catalog/products` với query đã có.
- **Loading / empty / error / quyền:** loading/empty/network error; discontinued không xuất hiện; catalog public.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** trong StorefrontLayout; feature 003 catalog behavior được giữ nguyên.

#### 3.3 Chi tiết sản phẩm — `/products/:slug`

- **Mục đích / vai trò:** guest/CUSTOMER/STAFF xem mô tả, ảnh, chọn biến thể hoạt động và giá chính xác; ADMIN chuyển về `/admin`.
- **Layout:** StorefrontLayout; gallery sản phẩm bên cạnh thông tin/biến thể trên desktop, xếp dọc trên mobile.
- **Nội dung / hành động:** ảnh/alt/fallback, mô tả, SKU/thuộc tính, giá; biến thể inactive hiện disabled. Guest/CUSTOMER chọn số lượng bằng shared QuantityStepper và Add to cart chỉ cho catalog active; backend kiểm tra tồn trước add, lỗi nêu số liệu khả dụng hiện thời; success mở shared drawer. STAFF không thấy cart action; Admin về `/admin`.
- **Đi vào / đi tiếp:** từ trang chủ, tìm kiếm hoặc danh mục; quay về danh sách/danh mục.
- **Data/API:** `GET /api/catalog/products/:slug`, `GET /api/cart`, `PUT /api/cart/items/:variantId`; cart API là nguồn của số lượng, tồn/tổng/giá hiện hành.
- **Loading / empty / error / quyền:** loading, không tìm thấy hoặc category path bị tắt trả trạng thái không hiển thị, lỗi ảnh dùng fallback; không cần login để duyệt. Add errors không mở drawer và không báo success; tồn không được giữ nên checkout tương lai kiểm tra lại.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** trong StorefrontLayout; cart add, direct route/reload, drawer và stock rejection nằm trong feature 006.

#### 3.4 Đăng nhập — `/login`

- **Mục đích / vai trò:** guest chưa đăng nhập xác thực; CUSTOMER/STAFF đã đăng nhập về landing/safe return của role, ADMIN luôn về `/admin` và không thấy form.
- **Layout:** AuthLayout.
- **Nội dung / hành động:** email, mật khẩu, đăng nhập và link `/register`; link quay lại cửa hàng.
- **Đi vào / đi tiếp:** link tài khoản từ storefront hoặc guard của route được bảo vệ; sau login theo role/return target đã cho phép.
- **Data/API:** dùng auth flow hiện tại: CSRF, `POST /api/auth/login`, `GET /api/auth/me`.
- **Loading / empty / error / quyền:** giữ generic invalid-credentials, rate-limit, network và session errors theo spec 002; public login; không lộ email tồn tại.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** tại route `/login` dùng AuthLayout và role-aware login return.

#### 3.5 Đăng ký — `/register`

- **Mục đích / vai trò:** khách tạo CUSTOMER; đăng ký không tạo STAFF/ADMIN và theo quyết định 002 không tự đăng nhập sau khi thành công.
- **Layout:** AuthLayout.
- **Nội dung / hành động:** tên hiển thị, email, mật khẩu, xác nhận; link `/login` và quay lại cửa hàng.
- **Đi vào / đi tiếp:** link đăng ký từ `/login`; sau đăng ký thành công chuyển sang đăng nhập.
- **Data/API:** `POST /api/auth/register` hiện có, luôn tạo CUSTOMER.
- **Loading / empty / error / quyền:** validate field, email trùng, rate limit, network; public access.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** tại route `/register` dùng AuthLayout; đăng ký không tự đăng nhập.

#### 3.6 Tài khoản cá nhân — `/account`

- **Mục đích / vai trò:** CUSTOMER/STAFF xem account của chính họ và đăng xuất; ADMIN được chuyển về `/admin`, nơi identity và logout được đặt trong AdminLayout.
- **Layout:** StorefrontLayout cho CUSTOMER/STAFF; ADMIN không render route này.
- **Nội dung / hành động:** display name/email/role hiện có và đăng xuất; không có form tạo STAFF, bảng user, dashboard hoặc nội dung catalog-admin.
- **Đi vào / đi tiếp:** header tài khoản; guest sang `/login?returnTo=/account`; ADMIN direct/reload về `/admin`; CUSTOMER/STAFF logout giữ luồng hiện có.
- **Data/API:** `GET /api/auth/me`, `POST /api/auth/logout` hiện có.
- **Loading / empty / error / quyền:** chờ session, hết phiên yêu cầu login lại; chỉ tài khoản của chính người dùng.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** tại `/account` trong StorefrontLayout; chỉ hiển thị thông tin cá nhân/logout.

#### 3.7 Giỏ hàng — `/cart`

- **Mục đích / vai trò:** guest và CUSTOMER xem lựa chọn biến thể/số lượng trước checkout; CUSTOMER cart lưu theo tài khoản. STAFF/ADMIN không sử dụng cart; ADMIN theo layout policy hiện tại không vào Storefront.
- **Layout:** StorefrontLayout.
- **Nội dung / hành động:** trang `/cart` có danh sách bên trái, tóm tắt backend bên phải desktop và xếp danh sách trước tóm tắt trên mobile; item warnings trải toàn hàng. Số lượng +/-/nhập chỉ tạo draft; một nút “Cập nhật giỏ hàng” gửi atomic batch, không gọi API khi Enter/blur. Khi draft tồn tại, cảnh báo unsaved và summary vẫn là lượng server đã lưu; shared navigation guard bảo vệ link/Back/Forward. Xóa dòng riêng không bỏ draft dòng khác. Header mở drawer không đổi URL; chỉ “Xem giỏ hàng” điều hướng `/cart`. Add/increase vượt `onHand-reserved` bị từ chối; giảm/xóa overstock được, merge tiếp tục giữ nguyên dòng/lượng. Drawer có loading/empty/error/items; không chốt giá hoặc giữ tồn, không có checkout CTA.
- **Đi vào / đi tiếp:** header cart button mở drawer từ Storefront; product detail add mở drawer chỉ sau API thành công; “Xem giỏ hàng” tới `/cart`, direct/reload hoạt động; tiếp tục mua sắm về `/products`. `/checkout` chưa được nối.
- **Data/API:** R-04 xác nhận dòng giỏ gắn variant/SKU; server guest token và durable CUSTOMER cart, role/owner guards, current cart DTO, giá/trạng thái đọc từ server data, transactional guest→CUSTOMER merge và idempotency/race handling đã được triển khai. Owner decisions 2026-10-23 add/increase stock gate và 2026-10-23 manual atomic batch update đều chỉ đọc inventory; batch thay đổi nhiều dòng trong một cart compare-and-set/version increment.
- **Loading / empty / error / quyền:** guest/CUSTOMER được vào; STAFF/ADMIN bị chặn UI và backend. Guest inactivity default 30 ngày đã được owner chốt; GET với token cũ sau expiry reset sang cart rỗng/token mới, stale mutation bị từ chối. Guest checkout tiếp tục **CHƯA ĐỦ (Q-05)**. Cart state không lưu vào Web Storage.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** cho API/lifecycle/merge/current price, stock gate add/increase, shared drawer, QuantityStepper và two-column cart summary; guarded API/browser flows và screenshots được ghi trong quickstart. T044 missing baseline và T049 partial baseline là các giới hạn bằng chứng lịch sử đã được owner chấp nhận ngoại lệ ngày 2026-10-27; không tuyên bố full test-first và không miễn trừ functional/current-test requirements. Q-05 tiếp tục mở.

#### 3.8 Checkout và xác nhận thông tin — `/checkout`

- **Mục đích / vai trò:** CUSTOMER xem người nhận, địa chỉ, tỉnh/thành, phí và tổng backend trước khi xác nhận.
- **Layout:** StorefrontLayout, form theo từng phần và tóm tắt đơn.
- **Nội dung / hành động:** thông tin nhận hàng, địa chỉ, phương thức thanh toán MoMo/chuyển khoản; xác nhận tổng mới nếu giá/phí đổi.
- **Đi vào / đi tiếp:** chỉ từ cart hợp lệ; sau tạo đơn sang chi tiết đơn/thanh toán.
- **Data/API:** R-05 đã chốt backend lấy giá/fee và tính total; địa chỉ/shippingRates trong DATABASE là thiết kế đề xuất; checkout/order API chưa có.
- **Loading / empty / error / quyền:** cart rỗng, biến thể inactive, thiếu hàng hoặc thiếu phí phải báo rõ và không tạo kết quả một phần. Phí theo tỉnh/thành là **ĐÃ CHỐT (D-04)** nhưng bảng/khu vực/mức tiền **CHƯA ĐỦ (Q-01)**. Guest checkout / yêu cầu đăng nhập khi checkout theo Q-05 còn mở; guest cart đã chốt trong feature 006.
- **Trạng thái:** **CHƯA TRIỂN KHAI**; màn hình chưa thể thu tổng tiền thật khi chưa có phí được cấu hình.

#### 3.9 Chi tiết đơn và trạng thái thanh toán — `/orders/:orderId`

- **Mục đích / vai trò:** CUSTOMER xem đơn của chính họ; STAFF/ADMIN xem theo quyền vận hành được xác định ở feature tương ứng.
- **Layout:** StorefrontLayout cho khách; trạng thái đơn, payment và refund trình bày tách biệt.
- **Nội dung / hành động:** snapshot sản phẩm/giá/phí, hạn thanh toán, trạng thái và các bước kế tiếp; hủy chỉ trước khi đã thanh toán (D-03).
- **Đi vào / đi tiếp:** từ checkout, lịch sử đơn hoặc thông báo thanh toán; tiếp tục thanh toán trong hạn hoặc quay về lịch sử/cửa hàng.
- **Data/API:** R-06/R-07/R-10; `orders`, `payments`, `paymentEvents` là thiết kế DATABASE; API chưa có.
- **Loading / empty / error / quyền:** 404 khi không thuộc quyền; expired/cancelled không hiện như có thể khôi phục; không gộp đã nhận tiền với đã hoàn.
- **Trạng thái:** **CHƯA TRIỂN KHAI**.

#### 3.10 Lịch sử đơn hàng — `/orders`

- **Mục đích / vai trò:** CUSTOMER xem các đơn thuộc tài khoản.
- **Layout:** StorefrontLayout; danh sách đọc được trên mobile.
- **Nội dung / hành động:** mã, ngày, tổng snapshot, trạng thái đơn và payment riêng; mở chi tiết.
- **Đi vào / đi tiếp:** tài khoản cá nhân; từ dòng đơn sang `/orders/:orderId`.
- **Data/API:** R-10; order history API/model hiện chưa triển khai.
- **Loading / empty / error / quyền:** yêu cầu login; empty state; khách không xem đơn người khác.
- **Trạng thái:** **CHƯA TRIỂN KHAI**.

### Khu quản trị

#### 3.11 Dashboard — `/admin`

- **Mục đích / vai trò:** ADMIN bắt đầu công việc quản trị.
- **Layout:** AdminLayout với sidebar, topbar, breadcrumb và content rộng.
- **Nội dung / hành động:** dashboard dùng lối tắt tới danh mục, sản phẩm/SKU và tài khoản cùng nội dung hướng dẫn; feature 004 không hiển thị metric tổng hợp, kể cả khi dữ liệu thật có sẵn. R-12 yêu cầu thống kê cơ bản nhưng chỉ số/cách tính Q-08 chỉ được xem xét ở feature thống kê sau; không đặt doanh thu, đơn hàng hay tồn giả.
- **Đi vào / đi tiếp:** ADMIN login thành công mặc định vào `/admin`; logo tiếp tục về `/admin`; logout hủy session và replace sang `/login`.
- **Data/API:** không có API tổng hợp hiện tại; khi định nghĩa thống kê, phải tính từ dữ liệu thật theo Q-08. Lối tắt hiện hữu không cần số liệu.
- **Loading / empty / error / quyền:** chỉ ADMIN; role khác nhận forbidden và đường quay lại phù hợp.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** cho lối tắt/hướng dẫn không có metric; thống kê tổng hợp tương lai chưa triển khai.

#### 3.12 Quản lý danh mục — `/admin/catalog/categories`

- **Mục đích / vai trò:** ADMIN tạo/sửa/reparent/bật-tắt cây hai cấp.
- **Layout:** AdminLayout; cây bên cạnh form rộng trên desktop, thu gọn theo mobile.
- **Nội dung / hành động:** root/child, trạng thái riêng, child eligibility; không hard-delete; chuyển sản phẩm khỏi root trước khi tạo child nếu root còn sản phẩm.
- **Đi vào / đi tiếp:** dashboard sidebar hoặc link quản lý; qua sản phẩm hoặc dashboard.
- **Data/API:** `GET/POST/PATCH /api/admin/catalog/categories` đã có; public categories API hiện có.
- **Loading / empty / error / quyền:** chỉ ADMIN, CSRF cho write; conflict làm mới cây; disable ancestor không ghi đè trạng thái con.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** trong AdminLayout; catalog API và cây hiện có được giữ nguyên.

#### 3.13 Danh sách sản phẩm — `/admin/catalog/products`

- **Mục đích / vai trò:** ADMIN tìm/lọc sản phẩm và mở editor.
- **Layout:** AdminLayout; bảng desktop, block có nhãn trên mobile.
- **Nội dung / hành động:** tìm name/productCode/SKU, lọc category/business status/variant status, phân trang; link tạo/sửa.
- **Đi vào / đi tiếp:** dashboard, danh mục hoặc sản phẩm; sang editor.
- **Data/API:** `GET /api/admin/catalog/products` hiện có.
- **Loading / empty / error / quyền:** chỉ ADMIN; backend 401/403 vẫn authoritative; empty/filter error rõ.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** trong AdminLayout; list/filter/query API hiện có được giữ nguyên.

#### 3.14 Tạo/sửa sản phẩm, biến thể và ảnh — `/admin/catalog/products/new`, `/admin/catalog/products/:id`

- **Mục đích / vai trò:** ADMIN quản lý mẫu sản phẩm, ảnh tham chiếu và biến thể/SKU.
- **Layout:** AdminLayout với nội dung rộng, section rõ theo sản phẩm/ảnh/biến thể.
- **Nội dung / hành động:** tên, mã, slug, leaf category, mô tả, status, URL ảnh/alt/sắp xếp/gỡ, SKU/thuộc tính/giá/status. Không upload ảnh hay hiển thị kho.
- **Đi vào / đi tiếp:** danh sách sản phẩm; lưu quay về editor hoặc list.
- **Data/API:** admin product/variant endpoints hiện có.
- **Loading / empty / error / quyền:** field errors và duplicate 409; transaction conflict hiển thị retry; ẩn các thao tác với role khác.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** trong AdminLayout; create/edit product, image reference và variant/SKU API hiện có được giữ nguyên.

#### 3.15 Quản lý tài khoản CUSTOMER/STAFF — `/admin/accounts`

- **Mục đích / vai trò:** ADMIN cấp STAFF và bật/tắt CUSTOMER/STAFF theo feature 002.
- **Layout:** AdminLayout; tạo STAFF và danh sách có filter ở cùng vùng nội dung hoặc tabs.
- **Nội dung / hành động:** form cấp STAFF với mật khẩu ban đầu được chuyển ngoài ứng dụng; danh sách không gồm ADMIN; đổi active có xác nhận.
- **Đi vào / đi tiếp:** dashboard sidebar; xong quay về dashboard hoặc list.
- **Data/API:** `POST /api/auth/admin/staff`, `GET /api/auth/admin/accounts`, `PATCH /api/auth/admin/accounts/:userId/status` hiện có.
- **Loading / empty / error / quyền:** ADMIN only ở backend; email trùng, network, 403 và status conflicts báo rõ; không tiết lộ mật khẩu.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** tại `/admin/accounts`; STAFF create, CUSTOMER/STAFF list/filter/status dùng auth API hiện có.

#### 3.16 Tổng quan kho — `/admin/inventory`, `/staff/inventory`

- **Mục đích / vai trò — ĐÃ CHỐT trong feature 005:** ADMIN có toàn quyền kho tại `/admin/inventory`; STAFF role-level xem và thao tác phiếu thường tại khu vực STAFF riêng `/staff/inventory`, tuyệt đối không được cấp `/admin`. Phân công ai làm ca/tác vụ kho diễn ra ngoài ứng dụng; không thêm grant quyền theo từng tài khoản trong feature. STAFF chỉ hủy nháp do mình tạo; ADMIN hủy mọi nháp.
- **Layout:** ADMIN dùng AdminLayout. STAFF dùng StaffInventoryLayout riêng cho `/staff/inventory/**`, không dùng AdminLayout; STAFF-only link từ `/account`, link quay lại account.
- **Nội dung / hành động:** tìm SKU, xem tồn thực tế/lượng giữ/lượng có thể bán và lịch sử; `OPENING_PENDING` được ghi rõ chưa kiểm kê thay vì trình bày tồn 0 như hàng thật.
- **Đi vào / đi tiếp:** Admin sidebar/dashboard tới `/admin/inventory`; STAFF dùng link từ account hoặc URL `/staff/inventory`; từ tổng quan sang tồn đầu kỳ/điều chỉnh (ADMIN), phiếu nhập/xuất và lịch sử theo quyền.
- **Data/API:** inventory balances, movements và role-protected APIs đã triển khai; public catalog không trả tồn.
- **Loading / empty / error / quyền:** backend authorize role và mọi mutation; loading/empty/error/retry/conflict có trạng thái riêng, không giả tồn.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** cho tra cứu số dư, tồn đầu kỳ, điều chỉnh/đảo, phiếu thường và lịch sử; không có checkout/order holds.

#### 3.17 Phiếu nhập — khu vực kho ADMIN/STAFF

- **Mục đích / vai trò — ĐÃ CHỐT trong feature 005:** ADMIN và STAFF có thể lập/ghi sổ phiếu nhập thường theo quyền role-level đã chốt; ADMIN là người duy nhất xác nhận tồn đầu kỳ và điều chỉnh sau ghi sổ.
- **Layout:** bảng phiếu và form nhiều dòng trong `/admin/inventory/receipts` cho ADMIN; `/staff/inventory/receipts` nằm trong StaffInventoryLayout theo plan.
- **Nội dung / hành động:** mã/ngày/người tạo/SKU/số lượng/ghi chú; hiển thị kết quả từng dòng.
- **Đi vào / đi tiếp:** dashboard kho; sau ghi nhận xem phiếu/lịch sử.
- **Data/API:** R-03; API và phiếu nhập đã triển khai dưới `/api/admin/inventory/**` và `/api/staff/inventory/**`.
- **Loading / empty / error / quyền:** không nhận số lượng <=0 hoặc báo success giả; phiếu nháp có thể hủy theo quyền (STAFF chỉ nháp mình tạo, ADMIN mọi nháp), phiếu đã ghi sổ bất biến.
- **Trạng thái:** **ĐÃ TRIỂN KHAI**; draft/post/cancel, ownership STAFF, idempotency, history and responsive Admin/Staff forms are implemented.

#### 3.18 Phiếu xuất — khu vực kho ADMIN/STAFF

- **Mục đích / vai trò — ĐÃ CHỐT trong feature 005:** ADMIN và STAFF có thể lập/ghi sổ phiếu xuất thường theo quyền role-level; phiếu độc lập chỉ dùng lượng có thể xuất, không lấy hàng giữ.
- **Layout:** bảng phiếu và form trong `/admin/inventory/issues` cho ADMIN; `/staff/inventory/issues` nằm trong StaffInventoryLayout theo plan.
- **Nội dung / hành động:** mã/ngày/SKU/số lượng/ghi chú; liên kết đơn chỉ khi feature đơn hàng cung cấp dữ liệu và quyền tương ứng.
- **Đi vào / đi tiếp:** khu vực kho; xem lịch sử theo SKU sau ghi sổ.
- **Data/API:** R-03; issue API, voucher, balances and movement history đã triển khai. Feature 005 không tạo checkout holds, order picker hay xử lý hết hạn; order-linked issue thuộc feature đơn hàng.
- **Loading / empty / error / quyền:** backend chặn tồn âm/vượt lượng có thể xuất và chống ghi trùng; STAFF không được vào `/admin`.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** cho phiếu xuất độc lập có guard lượng có thể bán; order linkage và full/partial order issue thuộc feature đơn hàng.

#### 3.19 Tồn đầu kỳ, điều chỉnh và lịch sử kho — `/admin/inventory/opening`, `/admin/inventory/adjustments`, `/admin/inventory/movements`, `/staff/inventory/movements`

- **Mục đích / vai trò:** ADMIN ghi tồn đầu kỳ một lần cho mỗi SKU, xử lý sai lệch bằng correction/reversal có lý do; ADMIN/STAFF tra cứu movement theo quyền kho.
- **Layout:** AdminLayout cho opening/adjustments/admin movements; StaffInventoryLayout cho Staff movement history.
- **Nội dung / hành động:** tồn đầu kỳ lấy từ số đếm thực tế, kể cả 0; adjustment yêu cầu lý do; reversal liên kết phiếu/dòng nguồn, kiểm tra số dư hiện tại và yêu cầu xác nhận hàng vật lý khi đảo issue. Posted history không bị sửa/xóa.
- **Data/API:** guarded opening/adjustment routes và immutable inventory movements; quantities được backend tính và serialize bằng số nguyên dạng chuỗi.
- **Loading / empty / error / quyền:** chỉ ADMIN tạo/post tồn đầu kỳ và điều chỉnh/đảo; STAFF chỉ đọc movement. Conflict không được trình bày thành success.
- **Trạng thái:** **ĐÃ TRIỂN KHAI**; browser/API checks gồm opening-once, issue/receipt reversals, held-stock conflict và physical confirmation.

#### 3.20 Đơn hàng quản trị — `/admin/orders`, `/admin/orders/:orderId`

- **Mục đích / vai trò:** ADMIN quản lý; STAFF xử lý đơn trong phạm vi quyền được giao (R-01/R-10).
- **Layout:** AdminLayout; filter/list và detail timeline.
- **Nội dung / hành động:** đơn, snapshot giá/địa chỉ, trạng thái; liên kết phiếu xuất và thanh toán khi các luồng đó tồn tại.
- **Đi vào / đi tiếp:** dashboard hoặc inventory/payment; chuyển state theo workflow được chốt.
- **Data/API:** R-10 chốt các trạng thái; `orders` là thiết kế data, endpoint chưa có.
- **Loading / empty / error / quyền:** khách chỉ xem đơn của mình; role thao tác trạng thái phải backend authorize. Người xác nhận hoàn tất, giao thất bại/hủy ngoại lệ còn **CHƯA ĐỦ (Q-07)**.
- **Trạng thái:** **CHƯA TRIỂN KHAI**.

#### 3.21 Xác minh và đối soát thanh toán — `/admin/payments`

- **Mục đích / vai trò:** người được phân quyền xác minh chuyển khoản; MoMo chỉ được đánh dấu khi kết quả được backend xác minh.
- **Layout:** AdminLayout; hàng đợi và payment/order detail với các trạng thái riêng.
- **Nội dung / hành động:** method, amount due/received, transaction reference, expiry/verification times; không biến screenshot hoặc lời khách thành PAID.
- **Đi vào / đi tiếp:** order detail hoặc payment queue; với tiền muộn sang `/admin/refunds` và order vẫn CANCELLED.
- **Data/API:** R-06 chốt MoMo + bank transfer và manual bank confirmation; `payments/paymentEvents` là đề xuất; endpoint/integration chưa có.
- **Loading / empty / error / quyền:** permission xác nhận bank chưa rõ ở cấp từng thao tác (Q-04); MoMo môi trường/credential (Q-03), thiếu/thừa/sai nội dung (Q-06) chưa đủ.
- **Trạng thái:** **CHƯA TRIỂN KHAI**; quyền/data details cần xác nhận.

#### 3.22 Đối soát và hoàn tiền — `/admin/refunds`

- **Mục đích / vai trò:** người được phân công đối soát tiền nhận sau khi order hết hạn và theo dõi hoàn tiền thủ công (R-08/D-02).
- **Layout:** AdminLayout; danh sách hồ sơ và detail audit trail.
- **Nội dung / hành động:** hiển thị riêng order `CANCELLED`, khoản thực nhận, hồ sơ pending và xác nhận đã hoàn thật. Không tự mở lại đơn hoặc giữ hàng.
- **Đi vào / đi tiếp:** payment queue hoặc order; kết thúc khi người có quyền xác nhận hoàn thật.
- **Data/API:** R-08 chốt kết quả; `refundCases/paymentEvents` là đề xuất trong DATABASE; API chưa có.
- **Loading / empty / error / quyền:** không ghi REFUNDED khi chưa có xác nhận thực; quyền lập/xử lý/xác nhận hoàn chưa chốt (Q-04), không mặc định mọi STAFF.
- **Trạng thái:** **CHƯA TRIỂN KHAI**.

#### 3.23 Cấu hình phí giao hàng — `/admin/shipping-rates`

- **Mục đích / vai trò:** cấu hình phí phục vụ theo tỉnh/thành để backend tính checkout (D-04).
- **Layout:** AdminLayout; danh sách và form chỉnh tỉnh/thành/phí/phục vụ.
- **Nội dung / hành động:** tra theo mã ổn định; thiếu phí không mặc định 0; thay đổi không sửa đơn đã tạo.
- **Đi vào / đi tiếp:** dashboard settings; lưu phí được dùng tại checkout.
- **Data/API:** `shippingRates` là đề xuất schema; endpoint chưa có. D-04 chỉ xác nhận nguyên tắc theo tỉnh/thành.
- **Loading / empty / error / quyền:** actual rates/khu vực phục vụ **CHƯA ĐỦ (Q-01)**; quyền STAFF/ADMIN sửa config cần xác nhận (Q-04).
- **Trạng thái:** **CHƯA TRIỂN KHAI**.

## 4. Ma trận quyền xuyên màn hình

| Vai trò | Cửa hàng | Tài khoản | Admin routes | Ghi catalog | Ghi kho/đơn/payment |
|---|---|---|---|---|---|
| Guest | Đọc danh mục/sản phẩm theo chính sách catalog | `/login`/`/register` | Không | Không | Không |
| CUSTOMER | Đọc cửa hàng; mua hàng chỉ sau khi workflow được triển khai | Chỉ tài khoản mình | Không | Không | Chỉ đơn/giỏ của mình theo feature tương lai |
| STAFF | Đọc cửa hàng | Chỉ tài khoản mình, có link kho | Không có quyền `/admin`; kho qua `/staff/inventory` riêng | Không có quyền catalog theo feature 003 | Xem/lập/ghi sổ phiếu kho thường; chỉ hủy nháp mình tạo; không có quyền tồn đầu kỳ/điều chỉnh sau ghi sổ |
| ADMIN | Không; mọi Storefront route chuyển về `/admin` | Identity/logout trong AdminLayout; `/account` chuyển `/admin` | Admin routes hiện có, gồm `/admin/inventory/**` | Catalog hiện chỉ ADMIN | Kho toàn quyền gồm tồn đầu kỳ/điều chỉnh/đảo; đơn/payment chưa triển khai |

Ẩn menu là điều hướng/UX; backend vẫn xác thực role, active state, quyền và quyền sở hữu dữ liệu. `/account` không phải trang quản trị.

## 5. Luồng người dùng xuyên suốt

### Khách duyệt hàng

`/` → danh mục/tìm kiếm → `/products/:slug` → chọn biến thể/xem giá. Không bắt đăng nhập để đọc catalog và không đưa vào giỏ/checkout giả. Product discontinued bị loại khỏi list; direct detail chỉ hiện unavailable nếu category path còn active; inactive variant disabled.

### CUSTOMER đăng nhập và mua hàng trong tương lai

1. Guest duyệt `/` hoặc `/products`; vào `/login` khi chủ động chọn tài khoản/feature bảo vệ.
2. Login CUSTOMER thành công mặc định về `/`; đăng ký thành công đưa đến `/login` theo feature 002, không tự cấp thêm role.
3. `/account` chứa thông tin của chính mình và logout; lịch sử đơn chưa có route/API; cart guest/CUSTOMER đã triển khai trong feature 006.
4. **Cart theo feature 006, đã triển khai:** guest/CUSTOMER add/edit/remove, persistence, one-time merge, current prices, check current availability on add/increase, shared drawer, `/cart` summary. STAFF/ADMIN không dùng; merge giữ nguyên over-stock lines; cart mutation không giữ/trừ tồn hoặc chốt giá. Guest checkout / yêu cầu đăng nhập khi checkout vẫn cần quyết định theo Q-05; checkout tương lai kiểm tra lại biến thể/giá/tồn và backend tính phí theo tỉnh/thành (Q-01).
5. D-01: cả MoMo và chuyển khoản hết hạn 5 phút từ lúc tạo order. Hết hạn chưa xác nhận: hủy và giải phóng giữ theo R-07. Tiền xác minh sau hạn: D-02 giữ order CANCELLED, đối soát/hoàn thủ công, không khôi phục hoặc giữ hàng lại. D-03: CUSTOMER chỉ yêu cầu hủy trước khi thanh toán.
6. Order, payment và refund progress trình bày riêng; không gộp CANCELLED thành “chưa nhận tiền” hoặc “đã hoàn”.

### ADMIN quản trị

`/login` → ADMIN mặc định `/admin` → dashboard có lối tắt đến catalog/account/kho → `/admin/catalog/categories`, `/admin/catalog/products`, `/admin/accounts`, `/admin/inventory` → các chức năng kho đã triển khai; logo luôn ở `/admin`; logout về `/login`. Không có route, menu hoặc action trong AdminLayout dẫn tới Storefront.

### STAFF và truy cập sai quyền

**ĐÃ CHỐT và triển khai cho feature 004:** STAFF login mặc định về `/account` (thông tin tài khoản), không có quyền Admin/catalog. **ĐÃ CHỐT và triển khai cho feature 005:** STAFF có route kho riêng `/staff/inventory` và không được vào `/admin`; link từ account đến workspace kho và link quay lại đã được nối. STAFF có thể xem/lập/ghi sổ phiếu thường và hủy nháp của mình; ADMIN xác nhận tồn đầu kỳ, hủy mọi nháp và ghi sổ điều chỉnh/đảo. Nhân viên đăng nhập vẫn không đổi landing mặc định. Backend authorize mọi route/API.

### URL trực tiếp, reload, hết phiên và quay lại

- URL public có thể mở/reload trực tiếp; router/server fallback phải phục vụ SPA.
- **ĐÃ CHỐT:** nếu guest mở URL được bảo vệ thì login thành công trở lại đường dẫn nội bộ an toàn khi role có quyền; không nhận URL bên ngoài hoặc route trái quyền.
- Login thông thường: ADMIN `/admin`, CUSTOMER `/`, STAFF `/account`.
- Reload route được bảo vệ phải khôi phục trạng thái qua session hiện tại, không phụ thuộc state chỉ nằm trong React memory.
- Session hết hạn hoặc account disabled: xóa auth state; public pages vẫn duyệt được, protected routes yêu cầu đăng nhập lại; không lặp redirect.
- CUSTOMER/STAFF logout giữ hành vi hiện có. ADMIN logout gọi API thật; thành công clear auth memory và replace tới `/login`, thất bại hiển thị retry. Back tới trang protected sau logout phải kiểm tra quyền lại, không để lộ dữ liệu cũ.
- Role không đủ quyền: forbidden rõ ràng và link tới landing được phép; không đá qua lại giữa route theo vòng lặp.
- Nếu user đã đăng nhập mở `/login` hoặc `/register`, điều hướng theo landing route của role thay vì hiển thị form xác thực lần nữa.

## 6. Quy tắc trình bày và thành phần dùng chung

- Theo `docs/UI_GUIDELINES.md` và source tokens `client/src/styles/tokens.css`: Canvas `#F3F6F3`, Surface `#FFFFFF`, Ink `#24332E`, Forest `#24594D`, Walnut `#9B633A`, Line `#D7E0DA`; Be Vietnam Pro, sentence case, contrast AA, focus ring, reduced motion.
- Dùng Tailwind utilities trỏ vào tokens, shadcn primitives trong `client/src/components/ui/`, shared forms/status components, Lucide; không sao chép một bộ CSS/controls cho mỗi trang.
- Storefront dùng tiếng khách hàng (“Sản phẩm”, “Tài khoản”, “Đơn hàng” khi có), không dùng nhãn kỹ thuật kiểu “Sản phẩm công khai”. Admin dùng thuật ngữ công việc nhưng không hiển thị internal model names.
- Không dùng số sales/order/stock, ảnh sản phẩm giả, CTA chưa hoạt động hoặc dữ liệu seed như dữ liệu cửa hàng thật.
- Empty/loading/error/forbidden/success phải phân biệt; dữ liệu tiền/tồn và quyền đều do backend.

### Hướng thiết kế được chọn và tự rà soát

**Hướng A — showroom cửa hàng + workbench quản trị (được chọn):** nội thất thật/chất liệu sản phẩm là điểm nhấn; vùng điều hướng và chữ vẫn gọn, căn trái. Auth là shell tập trung form; Admin là sidebar/topbar và vùng làm việc rộng.

```text
CỬA HÀNG                       AUTH                 QUẢN TRỊ
┌ logo · danh mục · tìm kiếm ┐ ┌ logo ┐       ┌ sidebar ┬ topbar ┐
│ danh mục │ sản phẩm thật   │ │ form │       │ chức năng│ đường  │
│          │ ảnh + giá       │ │      │       │ đã có    │ dẫn    │
└ nội dung · footer ─────────┘ └──────┘       └──────────┴────────┘
```

**Hướng B — một shell form/card cho mọi trang (loại):** sẽ tiếp tục đặt tác vụ quản trị trong khung auth, làm cửa hàng thiếu header/danh mục và dashboard trông như dữ liệu giả. Đây là vấn đề được quan sát ở hiện trạng, không phải thiết kế đã chốt.

Rà soát theo brief/UI guidelines: giữ palette Be Vietnam Pro/tokens hiện có; storefront ưu tiên danh mục và ảnh asset được duyệt; Admin ưu tiên bảng/cây/form rõ; không dùng ảnh demo, card thống kê giả, gradients hoặc cùng một layout cho ba khu vực. Ba layout và navigation được triển khai theo feature 004; giới hạn kiểm tra được ghi trong `docs/STATUS.md`.

## 7. Lộ trình triển khai đề xuất

Các bước dưới đây là **đề xuất thứ tự**, không mở rộng yêu cầu nghiệp vụ:

1. **Hoàn tất — tách trải nghiệm và định tuyến:** feature `004-role-based-layouts` đã triển khai StorefrontLayout/AuthLayout/AdminLayout, role destinations, safe internal return, direct/reload/expiry/logout/forbidden và đã cập nhật UI guidelines; không đổi auth APIs/role permissions.
2. **Hoàn tất — tổ chức catalog hiện hữu:** danh mục/sản phẩm/editor dùng AdminLayout; duyệt công khai dùng StorefrontLayout; customer→detail→Admin→store và desktop/mobile browser paths đã kiểm tra.
3. **Hoàn tất — kho theo SKU:** feature `005-inventory-management` triển khai balance, phiếu nhập/xuất, tồn đầu kỳ, điều chỉnh/đảo và movement history với quyền Admin/Staff riêng; không tạo hoặc giải phóng checkout holds.
4. **Cart R-04 — triển khai xong:** giỏ guest/CUSTOMER, merge, kiểm tra tồn chỉ khi thêm/tăng, không giữ tồn, drawer dùng chung và `/cart` responsive. STATUS công khai các giới hạn historical baseline T044/T049 cùng ngoại lệ có phạm vi owner chấp thuận; full test-first không được tuyên bố. **Checkout R-05/R-11:** Q-05 vẫn mở về guest checkout/đăng nhập bắt buộc; Q-01 cần chốt khu vực/mức phí trước khi dùng phí thật; backend tính giá/phí/tổng.
5. **Orders R-10, payments R-06/R-07, late-money/refund R-08, cancel R-09:** tách spec riêng; MoMo thật chờ Q-03, quyền chuyển khoản/hoàn Q-04, thiếu/thừa/sai nội dung Q-06, completion/exception Q-07.
6. **Dashboard/reporting:** chỉ thêm metric sau khi Q-08 định nghĩa; đến lúc đó dashboard là hướng dẫn/lối tắt tới màn hình có thật.

Checkout, order management, payment/refund và shipping-rate configuration vẫn **chưa triển khai** dù có mặt trong bản đồ mục tiêu hoặc tài liệu dữ liệu đề xuất. Cart và quản lý kho độc lập theo SKU đã triển khai; order-linked issue và checkout holds vẫn thuộc feature đơn hàng tương lai. D-01–D-04 giữ nguyên; Q-01, Q-03–Q-09 chỉ cần chốt trước feature tương ứng, không chặn layout/catalog/kho/cart hiện tại.
