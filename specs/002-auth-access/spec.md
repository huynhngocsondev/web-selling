# Feature Specification: Xác thực và phân quyền

**Feature Branch**: `002-auth-access`

**Created**: 2026-10-13

**Status**: Draft

**Input**: User description: "Tạo tính năng xác thực và phân quyền kế tiếp feature nền tảng đã Converged: khách đăng ký/đăng nhập; người dùng đăng xuất và xem tài khoản hiện tại; tự đăng ký chỉ nhận CUSTOMER; phân biệt CUSTOMER, STAFF, ADMIN; backend xác thực/quyền và frontend hiển thị theo quyền; chống tự nâng quyền qua dữ liệu gửi; lưu mật khẩu dạng hash, không trả/log mật khẩu; có giao diện đăng ký, đăng nhập và lỗi rõ ràng. Đặc tả phải đối chiếu R-xx, làm rõ khởi tạo ADMIN/cấp STAFF, xác minh email/khôi phục mật khẩu, tài khoản vô hiệu hóa/phiên hết hạn, và giữ nguyên D-01 đến D-04."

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

Người dùng đã xác thực có thể xem thông tin tài khoản của chính mình và đăng xuất. Nếu tài khoản bị vô hiệu hóa hoặc phiên hết hạn, các thao tác được bảo vệ không tiếp tục được cho phép.

**Why this priority**: Giao diện và các tính năng sau cần biết danh tính hiện tại; kết thúc phiên và trạng thái tài khoản phải có hiệu lực ở backend.

**Independent Test**: Đăng nhập, tải thông tin tài khoản, đăng xuất rồi gọi lại thao tác cần xác thực; lặp lại với tài khoản bị vô hiệu hóa và phiên hết hạn.

**Acceptance Scenarios**:

1. **Given** phiên còn hiệu lực, **When** người dùng xem tài khoản hiện tại, **Then** chỉ nhận thông tin công khai của chính tài khoản đó, gồm role, không gồm mật khẩu hoặc hash.
2. **Given** phiên còn hiệu lực, **When** người dùng đăng xuất, **Then** phiên bị kết thúc và yêu cầu tiếp theo cần xác thực bị từ chối.
3. **Given** tài khoản đang có phiên nhưng bị ADMIN vô hiệu hóa, **When** tài khoản gửi yêu cầu tiếp theo cần xác thực, **Then** backend từ chối quyền truy cập ngay ở yêu cầu đó và yêu cầu đăng nhập lại sau khi được kích hoạt.
4. **Given** phiên đã hết hạn, **When** người dùng truy cập chức năng cần xác thực, **Then** backend từ chối yêu cầu và giao diện yêu cầu đăng nhập lại; không âm thầm gia hạn phiên.

---

### User Story 3 - Cấp và kiểm tra quyền theo vai trò (Priority: P1)

Hệ thống phân biệt CUSTOMER, STAFF và ADMIN. Tài khoản ADMIN đầu tiên được tạo qua quy trình bootstrap một lần; sau đó ADMIN có thể cấp tài khoản STAFF. Backend quyết định quyền cho từng thao tác được bảo vệ; giao diện chỉ trình bày các chức năng phù hợp với role hiện tại.

**Why this priority**: Ngăn khách tự cấp quyền quản trị và tạo nền tảng cho các quyền nghiệp vụ đã được xác nhận trong R-01.

**Independent Test**: Bootstrap ADMIN đầu tiên, thử bootstrap lần hai, dùng ADMIN tạo STAFF, rồi gọi chức năng cấp STAFF khi chưa đăng nhập, bằng CUSTOMER và bằng ADMIN; thử gửi role giả mạo lúc đăng ký.

**Acceptance Scenarios**:

1. **Given** chưa có ADMIN, **When** người được phép vận hành thực hiện bootstrap một lần, **Then** tạo được tài khoản ADMIN đầu tiên.
2. **Given** đã tồn tại ADMIN, **When** có người thử chạy lại bootstrap, **Then** thao tác bị từ chối và không thay đổi role hoặc tài khoản hiện hữu.
3. **Given** đã đăng nhập bằng ADMIN, **When** ADMIN cấp tài khoản STAFF hợp lệ, **Then** tài khoản mới có role STAFF và thông tin xác thực không xuất hiện trong response/log.
4. **Given** chưa đăng nhập hoặc đang đăng nhập bằng CUSTOMER/STAFF, **When** người dùng thử cấp tài khoản STAFF, **Then** backend từ chối do thiếu xác thực hoặc không đủ quyền.
5. **Given** khách gửi `role=ADMIN` hoặc `role=STAFF` trong dữ liệu đăng ký, **When** backend xử lý đăng ký công khai, **Then** role gửi lên không được dùng để cấp quyền và tài khoản vẫn là CUSTOMER.
6. **Given** người dùng có role khác nhau, **When** giao diện tải trạng thái tài khoản, **Then** chỉ hiển thị điều hướng/thao tác phù hợp; việc ẩn giao diện không thay thế kiểm tra quyền backend.

---

### Edge Cases

- Hai đăng ký đồng thời dùng cùng email không được tạo hai tài khoản; hệ thống trả lỗi trùng rõ ràng.
- Hai yêu cầu bootstrap đồng thời chỉ được phép tạo tối đa một ADMIN đầu tiên.
- Thiếu, sai định dạng hoặc sai thông tin đăng nhập không tạo phiên; thông báo đăng nhập không tiết lộ email có tồn tại.
- Dữ liệu gửi lên có role lạ, role cao hơn, hoặc cố đổi role của tài khoản hiện tại không làm thay đổi role do backend quản lý.
- Tài khoản bị vô hiệu hóa trong lúc còn phiên phải mất quyền ở yêu cầu được bảo vệ kế tiếp.
- Phiên hết hạn giữa lúc người dùng đang ở giao diện phải được nhận biết; thao tác tiếp theo cần đăng nhập bị từ chối và giao diện đưa người dùng về trạng thái cần đăng nhập.
- Mật khẩu hoặc hash không xuất hiện trong response, thông báo lỗi hay log ứng dụng, kể cả khi đăng ký/đăng nhập thất bại.
- Không cấu hình gửi email trong feature này: xác minh email và quên/đặt lại mật khẩu nằm ngoài phạm vi.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Hệ thống MUST cho phép khách đăng ký bằng email và mật khẩu hợp lệ, đồng thời cung cấp giao diện đăng ký và thông báo kết quả rõ ràng. *(US1/AC1, US1/AC3)*
- **FR-002**: Hệ thống MUST từ chối email đã được sử dụng, không tạo tài khoản trùng và hiển thị lỗi phân biệt với lỗi xác thực đăng nhập. *(US1/AC2)*
- **FR-003**: Hệ thống MUST cho phép tài khoản đang hoạt động đăng nhập bằng thông tin xác thực hợp lệ; thông tin không hợp lệ MUST NOT tạo phiên và thông báo không được xác nhận email có tồn tại hay không. *(US1/AC4–AC5)*
- **FR-004**: Người dùng đã xác thực MUST có thể xem thông tin tài khoản hiện tại của chính mình và đăng xuất; thông tin trả về MUST NOT chứa mật khẩu hoặc hash. *(US2/AC1–AC2)*
- **FR-005**: Đăng ký công khai MUST luôn gán role CUSTOMER; backend MUST bỏ qua hoặc từ chối role do client gửi và MUST NOT cho phép người dùng tự thay đổi role bằng dữ liệu request. *(US3/AC5)*
- **FR-006**: Hệ thống MUST phân biệt ba role CUSTOMER, STAFF và ADMIN theo R-01. Ranh giới quyền ở các nghiệp vụ sản phẩm, kho, đơn hàng, thanh toán và thống kê được xác định trong feature nghiệp vụ tương ứng; feature này không được ngụ ý đã triển khai các nghiệp vụ đó. *(US3/AC6)*
- **FR-007**: Backend MUST xác thực danh tính và kiểm tra role/quyền trước khi thực hiện mọi thao tác được bảo vệ; yêu cầu chưa đăng nhập và yêu cầu không đủ quyền MUST bị từ chối. *(US3/AC4, US3/AC6)*
- **FR-008**: Giao diện MUST cung cấp luồng đăng ký, đăng nhập, thông tin tài khoản hiện tại, đăng xuất và thông báo lỗi dễ hiểu; giao diện MUST hiển thị điều hướng/thao tác theo role nhưng không được coi giao diện là ranh giới bảo mật. *(US1, US2, US3/AC6)*
- **FR-009**: Mật khẩu MUST được lưu dưới dạng hash một chiều phù hợp; mật khẩu rõ và hash MUST NOT xuất hiện trong response API, thông báo lỗi hoặc log ứng dụng. *(US1, US2, US3/AC3)*
- **FR-010**: Quy trình bootstrap MUST chỉ tạo ADMIN đầu tiên khi chưa tồn tại ADMIN và MUST không cho phép bootstrap lần nữa sau khi đã có ADMIN. Sau đó chỉ ADMIN được cấp tài khoản STAFF; đăng ký công khai không tạo STAFF hoặc ADMIN. *(US3/AC1–AC5)*
- **FR-011**: Tài khoản bị vô hiệu hóa MUST bị từ chối đăng nhập và mất quyền sử dụng phiên đang có ở yêu cầu được bảo vệ kế tiếp. Khi phiên hết hạn, hệ thống MUST yêu cầu người dùng đăng nhập lại, không tự gia hạn âm thầm. *(US2/AC3–AC4)*
- **FR-012**: Trong feature này, đăng ký có hiệu lực ngay mà không yêu cầu xác minh email; chức năng quên/đặt lại mật khẩu và gửi email MUST nằm ngoài phạm vi. *(US1, Edge Cases)*
- **FR-013**: Feature MUST giữ nguyên D-01 đến D-04 và MUST NOT triển khai nghiệp vụ bán hàng ngoài phạm vi xác thực, cấp role và truy cập tài khoản được mô tả ở đây.

### Liên kết yêu cầu nghiệp vụ R-xx

**R-01 — Người dùng và phân quyền (liên quan trực tiếp):** feature này cung cấp đăng ký CUSTOMER, đăng nhập, danh tính/role và kiểm tra quyền backend. Chỉ quyền quản lý tài khoản STAFF được xác định thêm theo quyết định trực tiếp ở feature này. Quyền thao tác đơn hàng, kho, hoàn tiền và cấu hình của STAFF/ADMIN phải được kiểm tra trong feature nghiệp vụ tương ứng; không coi chúng là đã triển khai ở đây.

**Liên kết prerequisite — không phải hoàn tất nghiệp vụ:** R-03 (thao tác kho của STAFF), R-05 (checkout của CUSTOMER), R-06 (xác nhận chuyển khoản của STAFF/ADMIN) và R-09 (yêu cầu hủy đơn của CUSTOMER) phụ thuộc vào danh tính/role được thiết lập ở feature này. Các chức năng kho, checkout, thanh toán và hủy đơn không thuộc phạm vi.

### Yêu cầu đã chốt và đề xuất thiết kế

**Đã chốt theo chỉ dẫn trực tiếp của chủ dự án trong phiên này:** đăng ký tự do chỉ tạo CUSTOMER; bootstrap một lần tạo ADMIN đầu tiên và ADMIN cấp STAFF; không xác minh email hoặc quên/đặt lại mật khẩu trong feature; vô hiệu hóa tài khoản chặn ngay ở yêu cầu được bảo vệ kế tiếp; phiên hết hạn yêu cầu đăng nhập lại, không tự gia hạn. D-01 đến D-04 giữ nguyên.

**Đề xuất cần xem xét ở plan, không phải quyết định nghiệp vụ mới:** chuẩn hóa email trước khi kiểm tra trùng, so sánh email không phân biệt chữ hoa/thường theo đề xuất trong `docs/DATABASE.md`; dùng thông báo chung cho sai email/mật khẩu để giảm khả năng dò tài khoản; giới hạn tần suất thử đăng nhập; xác định thời lượng phiên và quy trình vận hành cụ thể cho bootstrap một lần. Không chốt thư viện, giao thức phiên hay cấu trúc endpoint trong spec.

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
- **SC-005**: 100% yêu cầu được bảo vệ từ tài khoản vô hiệu hóa hoặc phiên hết hạn bị yêu cầu xác thực lại; giao diện chỉ hiển thị trạng thái đăng nhập và thao tác phù hợp role.

## Assumptions

- Feature kế tiếp sử dụng nền tảng React/Express/MongoDB của `001-bootstrap-platform` và kết nối MongoDB local đã được kiểm chứng; đây là điều kiện sẵn có, không phải bằng chứng feature xác thực đã chạy.
- `docs/DATABASE.md` mô tả `users`, email duy nhất, hash mật khẩu, ba role và trạng thái hoạt động như **đề xuất dữ liệu**; chi tiết schema/index phải được xác nhận trong plan khi triển khai.
- Tài khoản ADMIN đầu tiên được tạo qua thao tác bootstrap một lần ngoài luồng đăng ký công khai; cách vận hành an toàn cụ thể sẽ được chốt trong plan.
- Người dùng bị vô hiệu hóa không thể đăng nhập; phiên hiện hữu bị từ chối ở request được bảo vệ kế tiếp. Phiên hết hạn yêu cầu đăng nhập lại.
- Thời lượng phiên cụ thể là quyết định kỹ thuật ở plan; hành vi khi hết hạn đã được chốt là không âm thầm gia hạn.
- Không có dịch vụ gửi email trong feature; xác minh email và khôi phục mật khẩu không nằm trong phạm vi.
- Giao diện chỉ cần trình bày các chức năng xác thực/tài khoản và cấp STAFF có trong feature; UI cho nghiệp vụ sau sẽ được đặc tả cùng các feature đó.
- Không thay đổi D-01 đến D-04; không coi prerequisite R-xx là nghiệp vụ đã hoàn tất.
