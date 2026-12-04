# Feature Specification: Xác thực và phân quyền

**Feature Branch**: `002-auth-access`

**Created**: 2026-10-13

**Status**: Draft

**Input**: User description: "Tạo tính năng xác thực và phân quyền kế tiếp feature nền tảng đã Converged: khách đăng ký/đăng nhập; người dùng đăng xuất và xem tài khoản hiện tại; tự đăng ký chỉ nhận CUSTOMER; phân biệt CUSTOMER, STAFF, ADMIN; backend xác thực/quyền và frontend hiển thị theo quyền; chống tự nâng quyền qua dữ liệu gửi; lưu mật khẩu dạng hash, không trả/log mật khẩu. ADMIN cấp STAFF và quản lý trạng thái CUSTOMER/STAFF. UI tiếng Việt theo phong cách cửa hàng nội thất hiện đại, responsive và accessible. Session hết hạn tuyệt đối sau 8 giờ, không gia hạn theo hoạt động; tài khoản disabled bị từ chối ở request bảo vệ kế tiếp. Không email tự động, email verification, password change/forgot/reset; giữ nguyên D-01 đến D-04." The owner-approved password-change extension below supersedes only the original exclusion of password change; forgot/reset and email flows remain out of scope.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Tạo tài khoản CUSTOMER và đăng nhập (Priority: P1)

Khách truy cập trang đăng ký, tạo tài khoản bằng email và mật khẩu, sau đó đăng nhập để sử dụng các phần cần danh tính người dùng. Đăng ký công khai luôn tạo CUSTOMER; tài khoản được sử dụng ngay sau đăng ký, không chờ xác minh email.

**Why this priority**: Đây là lối vào cho người dùng CUSTOMER và nền tảng kiểm tra quyền sở hữu ở các tính năng sau.

**Independent Test**: Thử đăng ký hợp lệ, đăng ký email đã tồn tại, đăng nhập đúng và đăng nhập sai; quan sát tài khoản/phiên và thông báo tương ứng.

**Acceptance Scenarios**:

1. **Given** email chưa được dùng và thông tin đăng ký hợp lệ, **When** khách gửi đăng ký, **Then** tạo đúng một tài khoản CUSTOMER đang hoạt động và giao diện thông báo thành công.
2. **Given** email đã được dùng, **When** khách đăng ký lại cùng email, **Then** hệ thống từ chối, không tạo tài khoản thứ hai và hiển thị lỗi dễ hiểu.
3. **Given** email không hợp lệ hoặc thông tin bắt buộc không hợp lệ, **When** khách gửi đăng ký, **Then** hệ thống từ chối và nêu trường cần sửa mà không tạo tài khoản.
4. **Given** tài khoản đang hoạt động với thông tin xác thực hợp lệ, **When** người dùng đăng nhập, **Then** phiên xác thực được tạo và giao diện hiển thị danh tính/role lấy từ hệ thống.
5. **Given** email hoặc mật khẩu không khớp, **When** người dùng đăng nhập, **Then** không tạo phiên và thông báo lỗi đăng nhập không tiết lộ liệu email có tồn tại hay không.

---

### User Story 2 - Xem tài khoản hiện tại và kết thúc phiên (Priority: P1)

Người dùng đã xác thực có thể xem thông tin tài khoản của chính mình và đăng xuất. Session có hạn tuyệt đối 8 giờ tính từ lúc đăng nhập, không được gia hạn bởi hoạt động. ADMIN có thể vô hiệu hóa/kích hoạt CUSTOMER và STAFF; user disabled mất quyền ở request bảo vệ tiếp theo. Kích hoạt lại không khôi phục session cũ.

**Why this priority**: Giao diện và các tính năng sau cần biết danh tính hiện tại; kết thúc phiên và trạng thái tài khoản phải có hiệu lực ở backend.

**Independent Test**: Đăng nhập, tải thông tin tài khoản, đăng xuất rồi gọi lại thao tác cần xác thực; ADMIN đổi trạng thái CUSTOMER/STAFF; kiểm thử request kế tiếp, session tuyệt đối 8 giờ và đăng nhập lại sau khi account được kích hoạt.

**Acceptance Scenarios**:

1. **Given** phiên còn hiệu lực, **When** người dùng xem tài khoản hiện tại, **Then** chỉ nhận thông tin công khai của chính tài khoản đó, gồm role, không gồm mật khẩu hoặc hash.
2. **Given** phiên còn hiệu lực, **When** người dùng đăng xuất, **Then** phiên bị kết thúc và yêu cầu tiếp theo cần xác thực bị từ chối.
3. **Given** ADMIN đổi CUSTOMER/STAFF từ active sang disabled, **When** account đó gửi request bảo vệ kế tiếp, **Then** backend từ chối ngay, hủy hiệu lực các session đã cấp và UI yêu cầu đăng nhập lại.
4. **Given** ADMIN kích hoạt lại CUSTOMER/STAFF, **When** người dùng thử dùng cookie trước đó, **Then** cookie cũ vẫn bị từ chối và người dùng phải đăng nhập mới.
5. **Given** session được tạo lúc đăng nhập, **When** thời điểm hiện tại đạt 8 giờ từ lúc tạo dù có hoạt động liên tục, **Then** backend từ chối request bảo vệ và UI yêu cầu đăng nhập lại; hoạt động không gia hạn deadline.
6. **Given** CUSTOMER/STAFF còn phiên hợp lệ và có một phiên khác đang đăng nhập, **When** người dùng đổi mật khẩu trong dialog sau khi xác minh mật khẩu hiện tại, **Then** authVersion và hash được cập nhật nguyên tử, phiên hiện tại tiếp tục hoạt động còn phiên khác bị từ chối ở request tiếp theo.

---

### User Story 3 - Cấp và kiểm tra quyền theo vai trò (Priority: P1)

Hệ thống phân biệt CUSTOMER, STAFF và ADMIN. Tài khoản ADMIN đầu tiên được tạo qua quy trình bootstrap một lần; sau đó ADMIN có thể cấp tài khoản STAFF. Backend quyết định quyền cho từng thao tác được bảo vệ; giao diện chỉ trình bày các chức năng phù hợp với role hiện tại.

**Why this priority**: Ngăn khách tự cấp quyền quản trị và tạo nền tảng cho các quyền nghiệp vụ đã được xác nhận trong R-01.

**Independent Test**: Bootstrap ADMIN đầu tiên, thử bootstrap lần hai và hai bootstrap đồng thời; đăng nhập ADMIN tạo STAFF và quản lý trạng thái CUSTOMER/STAFF; thử các thao tác với CUSTOMER/STAFF, thử target ADMIN, đồng thời giả mạo role khi đăng ký.

**Acceptance Scenarios**:

1. **Given** chưa có ADMIN, **When** người được phép vận hành thực hiện bootstrap một lần, **Then** tạo được tài khoản ADMIN đầu tiên.
2. **Given** đã tồn tại ADMIN, **When** có người thử chạy lại bootstrap, **Then** thao tác bị từ chối và không thay đổi role hoặc tài khoản hiện hữu.
3. **Given** đã đăng nhập bằng ADMIN, **When** ADMIN cấp tài khoản STAFF hợp lệ, **Then** tài khoản mới có role STAFF và thông tin xác thực không xuất hiện trong response/log.
4. **Given** chưa đăng nhập hoặc đang đăng nhập bằng CUSTOMER/STAFF, **When** người dùng thử cấp tài khoản STAFF, **Then** backend từ chối do thiếu xác thực hoặc không đủ quyền.
5. **Given** khách gửi `role=ADMIN` hoặc `role=STAFF` trong dữ liệu đăng ký, **When** backend xử lý đăng ký công khai, **Then** role gửi lên không được dùng để cấp quyền và tài khoản vẫn là CUSTOMER.
6. **Given** người dùng có role khác nhau, **When** giao diện tải trạng thái tài khoản, **Then** chỉ hiển thị điều hướng/thao tác phù hợp; việc ẩn giao diện không thay thế kiểm tra quyền backend.
7. **Given** ADMIN xem khu vực quản lý tài khoản, **When** danh sách CUSTOMER/STAFF hiển thị, **Then** ADMIN có thể vô hiệu hóa hoặc kích hoạt các account này; account ADMIN không có thao tác đổi trạng thái và API cũng từ chối target ADMIN.
8. **Given** người dùng mở đăng nhập/đăng ký hoặc ADMIN mở quản lý account ở desktop 1280px và mobile 360px, **When** hoàn tất các thao tác, **Then** form/mobile layout không tràn ngang, label/keyboard/focus hoạt động và ảnh không cản trở hoàn tất form.
9. **Given** form đang gửi, thành công, field sai, lỗi kết nối, session hết hạn hoặc thiếu quyền, **When** trạng thái tương ứng xảy ra, **Then** UI thông báo đúng bằng tiếng Việt, không giả thành công, không giữ control/dữ liệu đã mất quyền và không hiện action chưa hoạt động.
---

### Edge Cases

- Hai đăng ký đồng thời dùng cùng email không được tạo hai tài khoản; hệ thống trả lỗi trùng rõ ràng.
- Hai yêu cầu bootstrap đồng thời chỉ được phép tạo tối đa một ADMIN đầu tiên.
- Thiếu, sai định dạng hoặc sai thông tin đăng nhập không tạo phiên; thông báo đăng nhập không tiết lộ email có tồn tại.
- Dữ liệu gửi lên có role lạ, role cao hơn, hoặc cố đổi role của tài khoản hiện tại không làm thay đổi role do backend quản lý.
- Tài khoản bị vô hiệu hóa trong lúc còn phiên phải mất quyền ở yêu cầu được bảo vệ kế tiếp.
- Sau khi CUSTOMER/STAFF được kích hoạt lại, session trước khi bị disable không sống lại; cần đăng nhập mới.
- Session hết hạn tuyệt đối đúng 8 giờ kể từ đăng nhập, kể cả khi request liên tục; store cleanup trễ không làm session còn quyền.
- Session hết hạn giữa lúc người dùng đang ở giao diện phải được nhận biết; thao tác tiếp theo bị từ chối và UI yêu cầu đăng nhập.
- Mật khẩu hoặc hash không xuất hiện trong response, thông báo lỗi hay log ứng dụng, kể cả khi đăng ký/đăng nhập/đổi mật khẩu thất bại.
- ADMIN chỉ thay đổi trạng thái CUSTOMER/STAFF; request sửa role hoặc target ADMIN bị từ chối.
- Không cấu hình gửi email trong feature này; xác minh email, quên mật khẩu và đặt lại mật khẩu nằm ngoài phạm vi. Đổi mật khẩu trong dialog account được bổ sung theo quyết định chủ dự án ngày 2026-11-06.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Hệ thống MUST cho phép khách đăng ký bằng email và mật khẩu hợp lệ, đồng thời cung cấp giao diện đăng ký và thông báo kết quả rõ ràng. *(US1/AC1, US1/AC3)*
- **FR-002**: Hệ thống MUST từ chối email đã được sử dụng, không tạo tài khoản trùng và hiển thị lỗi phân biệt với lỗi xác thực đăng nhập. *(US1/AC2)*
- **FR-003**: Hệ thống MUST cho phép tài khoản đang hoạt động đăng nhập bằng thông tin xác thực hợp lệ; thông tin không hợp lệ MUST NOT tạo phiên và thông báo không được xác nhận email có tồn tại hay không. *(US1/AC4–AC5)*
- **FR-004**: Người dùng đã xác thực MUST có thể xem thông tin tài khoản hiện tại của chính mình và đăng xuất; thông tin trả về MUST NOT chứa mật khẩu hoặc hash. *(US2/AC1–AC2)*
- **FR-005**: Đăng ký công khai MUST luôn gán role CUSTOMER; backend MUST bỏ qua hoặc từ chối role do client gửi và MUST NOT cho phép người dùng tự thay đổi role bằng dữ liệu request. *(US3/AC5)*
- **FR-006**: Hệ thống MUST phân biệt ba role CUSTOMER, STAFF và ADMIN theo R-01. Ranh giới quyền ở các nghiệp vụ sản phẩm, kho, đơn hàng, thanh toán và thống kê được xác định trong feature nghiệp vụ tương ứng; feature này không được ngụ ý đã triển khai các nghiệp vụ đó. *(US3/AC6)*
- **FR-007**: Backend MUST xác thực danh tính và kiểm tra role/quyền trước khi thực hiện mọi thao tác được bảo vệ; yêu cầu chưa đăng nhập và yêu cầu không đủ quyền MUST bị từ chối. *(US3/AC4, US3/AC6)*
- **FR-008**: Giao diện MUST bằng tiếng Việt, cung cấp luồng đăng ký, đăng nhập, thông tin tài khoản hiện tại, đăng xuất và trạng thái đang gửi/thành công/lỗi field/lỗi kết nối/session hết hạn/không đủ quyền; MUST hiển thị điều hướng/thao tác theo role nhưng không được coi UI là ranh giới bảo mật. UI MUST hoạt động ở desktop và mobile, có nhãn input rõ, keyboard support, visible focus, đủ tương phản và không tràn ngang. *(US1, US2, US3/AC6–AC9)*
- **FR-009**: Mật khẩu MUST được lưu dưới dạng hash một chiều phù hợp; mật khẩu rõ và hash MUST NOT xuất hiện trong response API, thông báo lỗi hoặc log ứng dụng. *(US1, US2, US3/AC3)*
- **FR-010**: Quy trình bootstrap MUST chỉ tạo ADMIN đầu tiên khi chưa tồn tại ADMIN và MUST không cho phép bootstrap lần nữa sau khi đã có ADMIN. Sau đó chỉ ADMIN được cấp tài khoản STAFF bằng mật khẩu ban đầu do ADMIN nhập và chuyển riêng ngoài ứng dụng; mật khẩu không được gửi lại trong response/log. Đăng ký công khai không tạo STAFF hoặc ADMIN. *(US3/AC1–AC5)*
- **FR-011**: Tài khoản CUSTOMER/STAFF bị vô hiệu hóa MUST bị từ chối ở request được bảo vệ kế tiếp; ADMIN MUST có thể vô hiệu hóa/kích hoạt CUSTOMER và STAFF nhưng MUST NOT đổi trạng thái tài khoản ADMIN. Kích hoạt lại không khôi phục session cũ. *(US2/AC3–AC4, US3/AC7)*
- **FR-012**: Session MUST hết hạn tuyệt đối sau 8 giờ từ lúc đăng nhập; request activity MUST NOT gia hạn thời hạn. Khi hết hạn, người dùng MUST đăng nhập lại. *(US2/AC5)*
- **FR-013**: Đăng ký có hiệu lực ngay mà không yêu cầu xác minh email; không có email tự động, quên mật khẩu hoặc đặt lại mật khẩu. Đổi mật khẩu được triển khai theo FR-018. *(US1, owner-approved account extension)*
- **FR-014**: ADMIN MUST có thể xem và đổi trạng thái active của CUSTOMER/STAFF qua UI/API; backend MUST từ chối thao tác của role khác và MUST từ chối mọi yêu cầu đổi trạng thái target account ADMIN. Body client không được đổi role. *(US3/AC7, Edge Cases)*
- **FR-015**: UI auth và quản lý account MUST dùng cùng design system tiếng Việt, hỗ trợ desktop/mobile, loading/success/field errors/network errors/expired session/forbidden states; MUST NOT hiển thị nút không có chức năng. Social login, quên mật khẩu và reset mật khẩu MUST NOT xuất hiện. *(US1–US3, US3/AC8–AC9, SC-006–SC-007)*
- **FR-016**: ADMIN nhập initial password khi tạo STAFF; UI/API không gửi email và không cung cấp chức năng quên/đặt lại password. ADMIN chuyển initial password cho nhân viên ngoài ứng dụng; mọi password/hash MUST NOT xuất hiện trong response/log. *(US3/AC3, Edge Cases)*
- **FR-017**: Feature MUST giữ nguyên D-01 đến D-04 và MUST NOT triển khai nghiệp vụ bán hàng ngoài phạm vi xác thực, cấp role và quản lý active status của CUSTOMER/STAFF được mô tả ở đây.
- **FR-018**: CUSTOMER/STAFF MUST có thể đổi mật khẩu trong dialog trên `/account` bằng cách xác minh mật khẩu hiện tại; backend MUST lưu hash Argon2id và tăng `authVersion` nguyên tử, cập nhật version của phiên gửi để giữ phiên đó, đồng thời vô hiệu hóa các phiên khác ở request bảo vệ kế tiếp. Endpoint MUST yêu cầu CSRF, giới hạn tần suất và không trả/log mật khẩu hoặc hash. *(Owner decision 2026-11-06; US2/AC-83)*
- **FR-019**: Guest MUST thấy lối vào “Đăng nhập” ở góc header Storefront trên mọi breakpoint, kể cả mobile; lối vào này MUST dùng `createLoginRedirect` với đường dẫn/query/hash hiện tại và MUST NOT hiện nhãn “Tài khoản” hay action/admin khi chưa xác thực. CUSTOMER/STAFF giữ “Tài khoản” → `/account`. Đây là action đăng nhập nên đi thẳng `/login`; `LoginRequiredDialog` chỉ dành cho action bị chặn. *(Owner decision 2026-11-30; FR-008)*
- **FR-020**: Guest MUST thấy “Đăng nhập” và “Đăng ký” cạnh nhau ở góc header Storefront trên mọi breakpoint, cùng chiều cao và căn trục; “Đăng nhập” MUST dùng biến thể brand-outline (viền/chữ Forest, nền Surface, hover nền `surface-muted` nhưng giữ viền) và “Đăng ký” MUST dùng primary hiện có (nền Forest, chữ trắng, hover `forest-hover`). Cả hai MUST có nhãn accessible, focus-visible, active feedback, transition 150–200ms, không đổi kích thước khi bấm và target tối thiểu 44×44px khi chỉ hiện icon dưới `sm`. Menu mobile MUST giữ cả hai lối vào; “Đăng ký” MUST dùng `createRegisterRedirect` với đường dẫn/query/hash hiện tại và không nhắm tới route auth hoặc URL ngoài. Signed-in CUSTOMER/STAFF MUST NOT thấy cặp nút này và giữ “Tài khoản” → `/account`. Trang auth, luồng xác thực, backend/quyền, order/payment và Admin MUST NOT bị đổi bởi yêu cầu trình bày này. *(Owner decision 2026-11-30; FR-008/FR-019)*

### Liên kết yêu cầu nghiệp vụ R-xx

**R-01 — Người dùng và phân quyền (liên quan trực tiếp):** feature này cung cấp đăng ký CUSTOMER, đăng nhập, danh tính/role và kiểm tra quyền backend. Quyền quản trị tài khoản được giới hạn cụ thể ở bootstrap ADMIN một lần, ADMIN tạo STAFF và ADMIN quản lý active status CUSTOMER/STAFF; không cho đổi trạng thái ADMIN. Quyền thao tác đơn hàng, kho, hoàn tiền và cấu hình của STAFF/ADMIN phải được kiểm tra trong feature nghiệp vụ tương ứng; không coi chúng là đã triển khai ở đây.

**Liên kết prerequisite — không phải hoàn tất nghiệp vụ:** R-03 (thao tác kho của STAFF), R-05 (checkout của CUSTOMER), R-06 (xác nhận chuyển khoản của STAFF/ADMIN) và R-09 (yêu cầu hủy đơn của CUSTOMER) phụ thuộc vào danh tính/role được thiết lập ở feature này. Các chức năng kho, checkout, thanh toán và hủy đơn không thuộc phạm vi.

### Yêu cầu đã chốt và đề xuất thiết kế

**Đã chốt theo chỉ dẫn trực tiếp của chủ dự án:** đăng ký tự do chỉ tạo CUSTOMER; bootstrap một lần tạo ADMIN đầu tiên và ADMIN cấp STAFF; ADMIN nhập mật khẩu ban đầu cho STAFF và chuyển riêng ngoài ứng dụng; không email tự động, xác minh email, đổi/quên/đặt lại mật khẩu; session hết hạn tuyệt đối 8 giờ từ login không gia hạn theo hoạt động; ADMIN vô hiệu hóa/kích hoạt CUSTOMER/STAFF nhưng không đổi trạng thái ADMIN; disabled mất quyền ở request bảo vệ kế tiếp; UI tiếng Việt sáng, gọn và responsive. Chỉ dẫn ngày 2026-11-11 thay ảnh trang trí cũ của AuthLayout bằng ảnh do chủ dự án cung cấp tại `client/public/auth-interior.png`; đây là thay đổi trình bày, không đổi luồng xác thực. D-01 đến D-04 giữ nguyên.

**Đề xuất kỹ thuật (không phải quyết định nghiệp vụ mới):** chuẩn hóa email trim/lowercase theo `docs/DATABASE.md`; generic login failure; giới hạn tần suất đăng nhập; cookie/session/CSRF design; bootstrap qua CLI. Cách an toàn chuyển mật khẩu ban đầu ngoài ứng dụng cần hướng dẫn vận hành, không phải email/tính năng trong-app.

### Key Entities *(include if feature involves data)*

- **Tài khoản**: danh tính email, tên hiển thị, role, trạng thái hoạt động và thông tin xác thực; dữ liệu nhạy cảm không trả cho người dùng.
- **Phiên xác thực**: trạng thái có thời hạn gắn với một tài khoản; có thể bị kết thúc khi đăng xuất, hết hạn hoặc tài khoản bị vô hiệu hóa.
- **Role**: CUSTOMER, STAFF hoặc ADMIN; role xác định nhóm quyền được backend kiểm tra.
- **Bootstrap ADMIN**: thao tác một lần được dùng để khởi tạo tài khoản quản trị đầu tiên trước khi có ADMIN.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% kịch bản đăng ký hợp lệ trong bộ acceptance tạo đúng một tài khoản CUSTOMER và cho phép tài khoản đó đăng nhập.
- **SC-002**: 100% lần gửi email trùng hoặc thông tin đăng nhập sai bị từ chối; không phát sinh tài khoản trùng hoặc phiên đăng nhập ngoài ý muốn.
- **SC-003**: 100% yêu cầu truy cập trái quyền trong acceptance bị backend từ chối; không có trường hợp gửi role trong request làm tăng quyền.
- **SC-004**: Số lần mật khẩu rõ hoặc hash xuất hiện trong response/log của các luồng đăng ký, đăng nhập, tài khoản hiện tại và cấp STAFF là 0.
- **SC-005**: 100% session bị từ chối đúng tại mốc absolute 8 giờ từ login dù có request liên tục; account CUSTOMER/STAFF vừa bị vô hiệu hóa bị từ chối ở request được bảo vệ kế tiếp; kích hoạt lại không làm session cũ hợp lệ.
- **SC-006**: 100% acceptance UI chạy được ở desktop rộng từ 1280 px và mobile rộng 360 px trở lên, không tràn ngang; mọi form có nhãn, trạng thái loading/thành công/lỗi và thao tác bàn phím/focus có thể quan sát.
- **SC-007**: 100% action UI ADMIN (tạo STAFF, xem danh sách CUSTOMER/STAFF, đổi active status) chỉ xuất hiện cho ADMIN, và các request trực tiếp trái quyền đều bị backend từ chối độc lập với UI.

## Assumptions

- Feature kế tiếp sử dụng nền tảng React/Express/MongoDB của `001-bootstrap-platform` và kết nối MongoDB local đã được kiểm chứng; đây là điều kiện sẵn có, không phải bằng chứng feature xác thực đã chạy.
- `docs/DATABASE.md` mô tả `users`, email duy nhất, hash mật khẩu, ba role và trạng thái hoạt động như **đề xuất dữ liệu**; fields/index `authVersion` và session store được cụ thể hóa trong plan/data-model.
- Tài khoản ADMIN đầu tiên được tạo qua bootstrap CLI một lần ngoài luồng đăng ký công khai; password được nhập tương tác, không hard-code.
- Người dùng bị vô hiệu hóa không thể đăng nhập; phiên hiện hữu bị từ chối ở request được bảo vệ kế tiếp. Phiên hết hạn yêu cầu đăng nhập lại.
- Session có absolute expiry 8 giờ từ login; request activity không gia hạn.
- Không có email service trong feature; email verification, forgot-password và password-reset flows không nằm trong phạm vi. Đổi mật khẩu được triển khai theo FR-018.
- Admin status management chỉ áp dụng CUSTOMER/STAFF; admin/initial-admin status không thể đổi qua feature này.
- Giao diện auth/account management được đặc tả trong `docs/UI_GUIDELINES.md`; UI cho nghiệp vụ sau được đặc tả cùng feature tương ứng.
- Không thay đổi D-01 đến D-04; không coi prerequisite R-xx là nghiệp vụ đã hoàn tất.
