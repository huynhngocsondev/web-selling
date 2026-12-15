# Feature Specification: Tách layout cửa hàng, xác thực và quản trị; điều hướng theo vai trò

**11/12/2026 — nút lên đầu trang:** StorefrontLayout có nút mũi tên góc dưới bên phải sau khi cuộn; bấm cuộn về đầu cùng route, focus về đầu trang, giảm chuyển động khi được yêu cầu. Mobile chi tiết sản phẩm không che thanh mua. Auth/Admin/Staff Inventory không đổi.

**11/12/2026 — header Storefront:** theo chỉ dẫn mới nhất, header cửa hàng cuộn cùng nội dung trên desktop/mobile. Auth/Admin/Staff Inventory giữ layout hiện có.

**11/12/2026 — footer Storefront:** dùng chung trên route cửa hàng, có nhận diện, lối tắt tới tối đa bốn danh mục gốc có nhánh con và các link duyệt/tài khoản phù hợp guest/CUSTOMER/STAFF. Footer có ghi chú thực tế về giá, khả dụng và phí giao. Tái sử dụng URL đăng nhập/đăng ký quay lại an toàn, hỗ trợ Việt/Anh, Sáng/Tối, bàn phím/mobile. Không thêm footer này vào Auth/Admin/Staff Inventory hoặc tạo route mới.

**11/12/2026 — nhóm Kho ADMIN (R-03):** Điều hướng ADMIN desktop/mobile cho “Kho” là link `/admin/inventory` kèm nút mở/thu ba trang con Hàng trả, Hàng đang đối chiếu và Giá vốn. Vào trực tiếp/tải lại route kho mở nhóm để nhận biết vị trí, link con giữ URL cũ, menu STAFF không đổi. Kiểm tra bàn phím, trạng thái mở, active link, Back/Forward và quyền theo role; không thay API hoặc nghiệp vụ kho.

**11/12/2026 — cập nhật phần sản phẩm trang chủ (R-02):** thay nhóm sáu sản phẩm đầu bằng một khối “Khám phá sản phẩm theo danh mục”. Dùng một sản phẩm đầu tiên theo thứ tự catalog hiện hành cho mỗi `categoryId` có sản phẩm, hiển thị theo cây danh mục API; không tạo thẻ cho nhóm rỗng. Có tối đa 8 thẻ mỗi trang và nút trước/sau khi có hơn 8 thẻ. Dùng lại API catalog công khai, thẻ, lưới responsive và URL; mục liên kết tối đa 6 danh mục gốc bên dưới giữ nguyên.

**Bổ sung giao diện 09/12/2026:** guest/CUSTOMER, ADMIN và STAFF dùng chung nút chuyển trực tiếp **Sáng ↔ Tối**, mặc định sáng kể cả khi hệ điều hành đang tối. Lựa chọn được giữ qua tải lại, đổi route hoặc đăng xuất trong cùng trình duyệt. Nút có thao tác bàn phím, tên truy cập và trạng thái bật/tắt; palette áp dụng tới dialog/toast và không đổi ảnh, auth, quyền hoặc API. Kiểm tra trang sản phẩm, Auth, ADMIN chi tiết đơn và STAFF tồn kho ở desktop/mobile.

**Chốt trình bày bổ sung 07/12/2026:** danh mục trên `/` giới hạn sáu nhóm gốc đầu tiên theo API; không hiển thị nhóm con trên trang chủ, không tự mở dài khi thêm nhiều nhóm. Link tới `/products` đưa khách tới cây danh mục đầy đủ có điều khiển mở/thu gọn. Phần “mục lục đầy đủ” của mốc làm mới bên dưới đã bị thay; không đổi API hoặc lọc category.

**Làm mới UI trang chủ 07/12/2026:** giữ quyền guest/CUSTOMER/STAFF trên `/`, ADMIN redirect `/admin`; hero dùng đúng ba ảnh owner-supplied và hành vi autoplay/điều khiển/reduced-motion đã chốt. Trình bày ảnh toàn khung và đưa sáu sản phẩm đầu trang từ API lên trước mục lục đầy đủ danh mục; không tạo catalog giả, ưu đãi hoặc API mới. Điểm ra `/products`, category query và product detail giữ nguyên; đây là đổi layout, không phải bổ sung nghiệp vụ.

**Feature Branch**: `004-role-based-layouts`

**Created**: 2026-10-19

**Status**: Implemented

**Input**: User description: “Tách layout cửa hàng, xác thực và quản trị theo role. CUSTOMER và STAFF dùng Storefront/Auth theo chính sách đã chốt; ADMIN chỉ dùng `/admin` và không được chuyển sang `/`, `/products`, `/account`, `/login` hoặc `/register`. Admin logo về `/admin`; identity và logout dùng trong AdminLayout. Logout phải gọi API thật, clear state khi thành công, về `/login` bằng replace; nếu thất bại giữ phiên và cho retry. `returnTo` không đưa ADMIN ra Storefront. Guest tiếp tục duyệt catalog public. Giữ catalog/auth API, backend authorization, STAFF policy và D-01–D-04.”

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Khách duyệt cửa hàng và sản phẩm (Priority: P1)

Guest, CUSTOMER và STAFF mở storefront, xem danh mục/sản phẩm, tìm kiếm và mở trang chi tiết. ADMIN dùng không gian quản trị riêng; mọi lần vào route storefront/auth khi ADMIN đã đăng nhập đều trở về `/admin`.

**Why this priority**: Trang cửa hàng là điểm bắt đầu của website bán hàng và là luồng công khai cần tách khỏi trang account.

**Independent Test**: Mở `/` như guest, duyệt danh mục/sản phẩm thật, tìm kiếm, mở `/products/:slug`, tải lại và quay lại danh sách. CUSTOMER/STAFF tiếp tục dùng storefront; ADMIN identity không được render storefront. Khi catalog rỗng hoặc lỗi phải có phản hồi thật, không hiện dữ liệu giả.

**Acceptance Scenarios**:

1. **Given** khách chưa đăng nhập, **When** mở `/`, **Then** thấy trang cửa hàng với điều hướng danh mục, tìm kiếm và dữ liệu sản phẩm hiện có; không bị đưa vào trang đăng nhập.
2. **Given** danh mục và sản phẩm tồn tại, **When** khách chọn danh mục cha/con, tìm theo tên/mã/SKU và mở sản phẩm, **Then** thấy kết quả theo đúng chính sách catalog hiện tại và route chi tiết dùng cùng trải nghiệm cửa hàng.
3. **Given** catalog không có sản phẩm/danh mục hoặc dữ liệu không tải được, **When** khách mở trang chủ/danh sách, **Then** thấy empty/error state có hướng xử lý; không thấy sản phẩm giả hoặc CTA giỏ hàng/checkout chưa hoạt động.
4. **Given** khách mở trực tiếp `/products/:slug` hoặc tải lại trang, **When** trang được nạp, **Then** route vẫn mở được và trạng thái discontinued/ancestor-disabled/variant-inactive giữ nguyên theo feature 003.
5. **Given** guest/CUSTOMER/STAFF đang ở trang cửa hàng, **When** chọn “Tài khoản”, **Then** đi theo auth/account path hiện có; guest vẫn browse được. ADMIN không được render Storefront shell.

---

### User Story 2 - CUSTOMER đăng nhập và quản lý tài khoản (Priority: P1)

CUSTOMER dùng màn hình đăng nhập/đăng ký tách biệt, trở về cửa hàng sau khi đăng nhập và dùng trang account để xem thông tin của chính mình hoặc đăng xuất.

**Why this priority**: Tách auth và account khỏi trang chủ giúp storefront luôn là điểm vào, đồng thời giữ nguyên chính sách xác thực hiện có.

**Independent Test**: Đăng ký CUSTOMER, đăng nhập, kiểm tra đích đến `/`, mở `/account`, reload, đăng xuất và dùng Back/Forward; kiểm tra session hết hạn không tạo redirect loop.

**Acceptance Scenarios**:

1. **Given** khách chưa đăng nhập, **When** mở `/login` hoặc `/register`, **Then** chỉ thấy nội dung xác thực trong layout xác thực; thành công đăng ký tạo CUSTOMER theo feature 002 và không tự đăng nhập.
2. **Given** CUSTOMER đăng nhập thành công từ `/login`, **When** xác thực hoàn tất, **Then** mặc định về `/`; nếu đi qua URL nội bộ được bảo vệ thì chỉ tiếp tục tới đích mà role được phép truy cập.
3. **Given** CUSTOMER đã đăng nhập, **When** mở `/account`, **Then** chỉ thấy thông tin cá nhân và thao tác đăng xuất; không thấy form tạo STAFF, danh sách account quản trị hoặc dashboard.
4. **Given** CUSTOMER reload `/account` hoặc `/products/:slug`, **When** session còn hợp lệ, **Then** route và danh tính được khôi phục từ session hiện tại.
5. **Given** CUSTOMER đăng xuất hoặc session hết hạn ở route được bảo vệ, **When** dùng Back/Forward hoặc tải lại, **Then** session cũ không cho xem nội dung protected; chuyển hướng tới đăng nhập/landing phù hợp một lần, không lặp vòng.

---

### User Story 3 - ADMIN vào dashboard và quản trị chức năng hiện có (Priority: P1)

ADMIN đăng nhập vào khu quản trị riêng, dùng dashboard làm điểm vào tới catalog và quản lý tài khoản đang có. Phiên ADMIN không có đường điều hướng sang Storefront.

**Why this priority**: Catalog và quản trị tài khoản đã hoạt động nhưng đang bị ghép vào trang account hoặc shell cửa hàng; AdminLayout tạo khu vực quản lý nhất quán.

**Independent Test**: Đăng nhập ADMIN, dùng dashboard tới danh mục, sản phẩm/SKU và tài khoản; kiểm tra direct URL/reload của Storefront/Auth đều replace về `/admin`; đăng xuất qua API thật, Back/Forward không phục hồi Admin và logout lỗi có thể retry.

**Acceptance Scenarios**:

1. **Given** ADMIN đăng nhập thành công, **When** không có đích nội bộ được yêu cầu trước đó, **Then** chuyển tới `/admin` trong layout quản trị có sidebar, topbar, breadcrumb và vùng nội dung rộng.
2. **Given** ADMIN mở dashboard, **When** xem nội dung, **Then** có lối tắt tới danh mục, sản phẩm/SKU và tài khoản cùng hướng dẫn; feature 004 không hiển thị metric tổng hợp, kể cả khi dữ liệu thật có sẵn. Không có doanh thu/đơn/tồn/biểu đồ hoặc metric card.
3. **Given** ADMIN chọn một lối tắt catalog hoặc tài khoản, **When** route mở, **Then** chức năng hiện có tiếp tục hoạt động trong AdminLayout; URL catalog hiện hữu được giữ nếu có thể.
4. **Given** ADMIN đang đăng nhập, **When** mở `/`, `/products`, `/products/:slug`, `/account`, `/login` hoặc `/register` trực tiếp, **Then** chờ auth resolution rồi chuyển hướng bằng replace về `/admin`; không render Storefront/Auth content hoặc redirect loop. ADMIN `returnTo` không được phép trỏ Storefront/Auth route.
5. **Given** ADMIN ở bất kỳ trang `/admin/...`, **When** nhìn identity/navigation, **Then** logo dẫn `/admin`; không có link/nút ra storefront hoặc link account/auth; identity và nút logout nằm trong AdminLayout desktop/mobile.
6. **Given** ADMIN chọn quản lý tài khoản trong dashboard, **When** trang mở, **Then** các chức năng tạo STAFF và quản lý CUSTOMER/STAFF hiện có dùng trong AdminLayout.
7. **Given** ADMIN bấm “Đăng xuất”, **When** `POST /api/auth/logout` thành công, **Then** server hủy session, client xóa user/CSRF memory và redirect replace tới `/login`; Back/Forward không hiển thị dữ liệu Admin, `/admin` lại yêu cầu login.
8. **Given** ADMIN bấm “Đăng xuất”, **When** API thất bại, **Then** lỗi được hiển thị và có thể retry; không báo thành công giả hoặc xóa phiên UI khi server chưa xác nhận. Đăng nhập ADMIN lại thành công về `/admin`.
9. **Given** feature đổi cách trình bày và điều hướng, **When** hoàn tất, **Then** `docs/UI_GUIDELINES.md` mô tả rõ phạm vi sử dụng ba layout.

---

### User Story 4 - STAFF và kiểm soát quyền theo route (Priority: P1)

STAFF chỉ thấy đích đến và chức năng đã được triển khai/cấp quyền; việc chuyển layout không cấp thêm quyền catalog hoặc nghiệp vụ bán hàng.

**Why this priority**: Điều hướng theo role phải phản ánh đúng quyền, nhưng UI không được dùng thay kiểm tra backend.

**Independent Test**: Đăng nhập bằng CUSTOMER và STAFF, xác minh landing/menu; mở trực tiếp `/admin`, `/admin/accounts`, `/admin/catalog/...` và gọi các Admin API hiện có. Xác minh frontend hiển thị forbidden, backend trả 403 cho role đã đăng nhập nhưng không đủ quyền, và không lộ dữ liệu quản trị.

**Acceptance Scenarios**:

1. **Given** STAFF đăng nhập và chưa có Staff workbench/nghiệp vụ riêng được triển khai, **When** đăng nhập thành công bình thường, **Then** tới `/account`, không thấy menu catalog/Admin.
2. **Given** STAFF hoặc CUSTOMER mở trực tiếp/reload URL `/admin/...` hoặc gọi Admin API, **When** chưa đăng nhập, **Then** API trả 401; **When** đã đăng nhập nhưng role không phải ADMIN, **Then** frontend từ chối trang với forbidden state và API trả 403 cho thao tác trái quyền, kèm đường về trang được phép. Việc ẩn menu không làm thay đổi kết quả backend.
3. **Given** ADMIN session hết hạn hoặc account bị vô hiệu hóa khi đang quản trị, **When** route/API kiểm tra lại session, **Then** nội dung protected không được giữ lại như còn hợp lệ và người dùng được yêu cầu đăng nhập lại.
4. **Given** một người dùng bấm Back/Forward qua login, account và protected routes, **When** quyền/session thay đổi, **Then** quyền được xác minh lại; không lặp redirect và không hiện nội dung protected từ history cache.

---

### Edge Cases

- Khách mở `/admin` trực tiếp, rồi đăng nhập bằng CUSTOMER/STAFF; không được quay lại route ADMIN hoặc bị lặp login/forbidden redirect.
- ADMIN mở `/login` hoặc `/register` khi đã đăng nhập; hiển thị landing theo role thay vì form xác thực lần nữa.
- ADMIN truy cập trực tiếp/reload Storefront route hoặc `/account`; AdminLayout thay thế Storefront/Auth shell bằng `/admin`, không nháy sai nội dung và không loop.
- ADMIN dùng return target public/auth route; target bị loại bỏ và landing vẫn là `/admin`.
- Logout ADMIN API trả network/5xx/4xx ngoài trường hợp session đã hết hạn; vẫn giữ thông tin phiên có thể dùng, hiển thị lỗi và cho thử lại. Logout thành công rồi Back/Forward hoặc mở lại `/admin` không phục hồi Admin state.
- CUSTOMER mở trang sản phẩm khi đang signed-out hoặc session hết hạn; catalog vẫn đọc được.
- Session hết hạn khi đang ở `/account`, `/admin/accounts` hoặc trang Admin catalog; dữ liệu protected bị xóa/ẩn khi backend trả unauthorized.
- Back/Forward tới trang trước sau logout hoặc account disable; không dùng lại state cũ để xem thông tin account/management.
- Catalog API trả empty, network error hoặc product/category không còn khả dụng; storefront dùng đúng empty/error/unavailable states.
- Dashboard không có thống kê tổng hợp; chỉ hiển thị hướng dẫn và link tới các chức năng hiện có.
- URL return target không phải đường dẫn nội bộ hoặc role không có quyền; bỏ qua target và dùng role landing/forbidden phù hợp.
- Mobile Storefront/Admin menu mở bằng Enter/Space; Tab/Shift+Tab đi qua điều khiển theo thứ tự đọc; accessible name và trạng thái mở/đóng được công bố; route hiện tại có active/current indication. Drawer đóng sau khi chọn route hoặc bằng nút đóng/Escape và trả focus về nút mở. Nếu drawer là modal, focus được giữ trong dialog cho tới khi đóng; không tràn ngang.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `/` MUST là trang cửa hàng công khai cho guest/CUSTOMER/STAFF; `/products` và `/products/:slug` dùng cùng Storefront experience và vẫn cho guest đọc catalog API. ADMIN đã xác thực MUST chuyển về `/admin` trước khi storefront/auth content render.
- **FR-002**: Storefront MUST hiển thị danh mục và sản phẩm từ dữ liệu thật; khi rỗng/lỗi MUST có empty/error state và MUST NOT dựng product, số liệu, cart hoặc checkout giả.
- **FR-003**: `/login` và `/register` MUST là route riêng, chỉ chứa luồng xác thực trong Auth experience. Luồng đăng ký/đăng nhập phải giữ nguyên quyết định feature 002: đăng ký public tạo CUSTOMER, không email verification và đăng ký thành công không tự tạo session.
- **FR-004**: `/account` MUST chỉ hiển thị thông tin của chính account và chức năng account hiện có như đăng xuất; MUST NOT chứa form cấp STAFF, danh sách account quản trị hoặc dashboard.
- **FR-005**: `/admin` MUST là điểm vào Admin dashboard trong Admin experience có điều hướng quản trị, vùng nội dung rộng và breadcrumb. Trong feature 004, dashboard MUST chỉ hiển thị lối tắt tới chức năng hiện có và hướng dẫn; MUST NOT hiển thị metric tổng hợp, kể cả khi dữ liệu thật có sẵn.
- **FR-006**: Catalog management hiện có MUST nằm trong Admin experience. Giữ URL `/admin/catalog/categories`, `/admin/catalog/products`, `/admin/catalog/products/new` và `/admin/catalog/products/:id`; AdminLayout logo về `/admin` và MUST NOT chứa Storefront link.
- **FR-007**: Chức năng hiện có tạo STAFF, liệt kê CUSTOMER/STAFF và đổi active status MUST được chuyển khỏi account/auth shell sang trang Admin riêng tại route đã xác nhận `/admin/accounts`; quy tắc nghiệp vụ và ma trận quyền feature 002 không đổi.
- **FR-008**: Login thông thường MUST đưa ADMIN tới `/admin`, CUSTOMER tới `/`, STAFF tới `/account`. ADMIN chỉ dùng Admin routes; Storefront/Auth route direct hoặc reload replace về `/admin`. CUSTOMER/STAFF/guest navigation không đổi.
- **FR-009**: Auth/Admin/Storefront routes MUST xử lý URL trực tiếp, reload, Back/Forward, session restoration/expiry, logout và account disable bằng cách kiểm tra session/role lại; không hiện dữ liệu protected khi mất quyền, không tạo redirect loop. `returnTo` MUST an toàn theo role; ADMIN target chỉ được là Admin route, không được về Storefront/Auth. CUSTOMER/STAFF giữ chính sách đã chốt.
- **FR-010**: Giao diện MUST trình bày quyền theo role hiện tại; hệ thống MUST tiếp tục từ chối thao tác trái quyền, account inactive hoặc xem dữ liệu của người khác ngay cả khi người dùng mở URL hay yêu cầu thao tác trực tiếp. Ẩn menu không được coi là kiểm tra quyền.
- **FR-011**: Guest/CUSTOMER/STAFF dùng StorefrontLayout cho storefront; `/account` dành CUSTOMER/STAFF. AuthLayout chỉ dùng guest login/register. ADMIN dùng riêng AdminLayout cho dashboard/catalog/accounts/identity/logout; AdminLayout và navigation không có Storefront/Auth links.
- **FR-012**: Layouts/navigation MUST tái sử dụng design system, palette, typography và components hiện có; giao diện tiếng Việt, responsive từ desktop 1280px đến mobile 360px, keyboard/focus/labels/status/reduced-motion theo UI guidelines. Menu controls MUST có accessible name/state, focus-visible và active-route indication; modal drawer MUST giữ focus trong dialog và trả focus về trigger khi đóng.
- **FR-013**: Dashboard MUST chỉ cung cấp lối tắt tới chức năng đã triển khai và nội dung hướng dẫn; không có metric tổng hợp nào trong feature này, kể cả metric có thể tính từ dữ liệu thật. Q-08 vẫn cần định nghĩa trước một feature thống kê riêng. Trang mục tiêu còn chưa triển khai không được xuất hiện như CTA hoạt động; navigation menu mở rộng theo feature khi chức năng đó sẵn sàng.
- **FR-014**: Feature MUST NOT thêm cart, checkout, kho, order, payment/refund hoặc quyền Staff mới. D-01 đến D-04 và các hành vi auth/catalog đã chốt MUST giữ nguyên.
- **FR-015**: Quy tắc dùng StorefrontLayout/AuthLayout/AdminLayout và trạng thái/điều hướng theo role MUST được ghi trong `docs/UI_GUIDELINES.md` khi triển khai feature; màn hình phải được tích hợp vào hành trình vào/ra, không chỉ làm page riêng.
- **FR-016**: Route/layout resolution MUST chờ `AuthProvider` xác nhận phiên và role trước khi render Storefront/Auth/Admin shell, role links hay redirect; loading/error là trạng thái trung gian có feedback/retry, không suy đoán signed-out hoặc gây vòng lặp. Catalog API công khai tiếp tục phục vụ guest và không đổi backend.
- **FR-017**: AdminLayout MUST hiển thị identity ADMIN và nút “Đăng xuất” desktop/mobile. Logout MUST gọi API hiện có; sau 2xx client xóa user/CSRF memory và dùng replace tới `/login`. Nếu lỗi khác 401, giữ session state và hiển thị lỗi có thể retry, không giả báo thành công. `/login` phải render form khi session đã mất; đăng nhập ADMIN lại về `/admin`.

### Truy vết yêu cầu R-xx

- **R-01 — liên quan trực tiếp:** CUSTOMER/STAFF/ADMIN; account ownership; ADMIN quản lý account; quyền Staff không được suy rộng. Chi tiết role thao tác kho/đơn/payment vẫn thuộc feature nghiệp vụ.
- **R-02 — liên quan trực tiếp:** trang cửa hàng/catalog hiển thị sản phẩm và biến thể hiện có; feature này không đổi policy sản phẩm/SKU/giá.
- **R-03–R-12 — phụ thuộc màn hình mục tiêu, chưa triển khai bởi feature này:** screen map có kho, cart, checkout, order, payment/refund, phí và dashboard; việc liệt kê không hoàn tất nghiệp vụ đó.

### Key Entities *(include if feature involves data)*

- **Account/role/session:** dữ liệu hiện có từ feature 002; feature này thay đổi cách điều hướng/trình bày, không thêm role hoặc thay đổi session.
- **Category/product/variant:** dữ liệu hiện có từ feature 003 dùng trong Storefront/Admin catalog.
- **Order/cart/payment/inventory/shipping rate:** các khái niệm R-03–R-12 cho màn hình mục tiêu; không tạo entity hoặc nghiệp vụ mới trong feature này.

### Decisions and assumptions

- **Đã xác nhận:** `/` storefront; `/login`, `/register`, `/account`, `/admin`, `/admin/accounts`; ADMIN login thông thường → `/admin`, CUSTOMER → `/`, STAFF → `/account`; login từ protected route trở lại safe internal path nếu role được phép; dashboard feature này chỉ có shortcuts/hướng dẫn và không có metric; giữ D-01–D-04.
- **Đã xác nhận:** external return target và target trái quyền không được dùng; không tạo redirect loop; Q-08 metrics không thuộc feature 004. `/admin/accounts` là route đã chốt, không còn là đề xuất.
- **Chưa đủ nhưng không chặn feature layout:** guest cart/checkout Q-05; fees Q-01; MoMo Q-03; quyền chuyển khoản/hoàn Q-04; tiền thiếu/thừa Q-06; delivery completion Q-07. Feature này không giải quyết các lựa chọn đó.
- D-01 (5 phút cho MoMo và chuyển khoản), D-02 (hủy, đối soát/hoàn thủ công với tiền về muộn), D-03 (khách chỉ hủy trước payment), D-04 (phí theo tỉnh/thành, mức phí chưa có) MUST giữ nguyên.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% scenario guest browse → product list → product detail hoàn tất mà không cần login và không có dữ liệu/CTA giả.
- **SC-002**: 100% scenario login theo role được chuyển tới role landing đã chốt: ADMIN `/admin`, CUSTOMER `/`, STAFF `/account`.
- **SC-003**: 100% màn hình có trong acceptance map hoạt động khi mở URL trực tiếp/reload; 0 lần redirect loop hoặc hiển thị protected content sau logout/session expiry/role denial.
- **SC-004**: 100% thao tác Admin catalog/account hiện có vẫn tới được qua AdminLayout và kết quả kiểm tra quyền không yếu hơn feature 002/003.
- **SC-005**: Admin dashboard trong feature 004 chỉ hiển thị lối tắt/hướng dẫn tới chức năng đã triển khai; 0 metric card/chart/aggregate count được render, bất kể dữ liệu thật hiện có.
- **SC-006**: Storefront/Auth/Admin acceptance flows hoàn tất tại viewport 1280px và 360px không tràn ngang; keyboard-only kiểm tra menu mở/đóng, active link, accessible name/state, focus-visible, label/status và focus return. Nếu drawer là modal, Tab không thoát focus khỏi dialog trước khi đóng.
- **SC-007**: Mọi ADMIN navigation attempt tới `/`, `/products`, product detail, `/account`, `/login`, `/register` và mọi Admin menu/logo/logout navigation không render/để lại Storefront state; redirect replace kết thúc tại `/admin` hoặc `/login` sau logout mà không loop/flash dữ liệu.
- **SC-008**: 100% ADMIN logout success hủy session thật, clear frontend memory, về `/login` bằng replace và không lộ Admin data sau Back/Forward; logout failure hiển thị retry và không báo thành công giả.

## Assumptions

- Feature 002 auth/session và feature 003 catalog là nguồn hành vi hiện có; UI mới không viết lại quy tắc nghiệp vụ phía hệ thống.
- Chủ dự án đã chốt STAFF login thông thường về `/account`; quyết định mới nhất tách ADMIN khỏi Storefront/Auth và supersedes quyết định cũ cho phép “Xem cửa hàng”. Không thêm quyền mới cho STAFF.
- Cart/order/payment/inventory/shipping screens trong blueprint vẫn là bản đồ tương lai và chỉ được bật navigation sau khi feature tương ứng triển khai.
- Storefront empty state dùng khi API thực trả về không có category/product; fixture/dữ liệu minh họa không được trình bày như dữ liệu cửa hàng thật.
