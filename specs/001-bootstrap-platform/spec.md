# Feature Specification: Nền tảng website bán nội thất

**Feature Branch**: `001-bootstrap-platform`

**Created**: 2026-10-13

**Status**: Draft

**Input**: User description: "Tạo nền tảng website bán nội thất có thể chạy trên Windows; mở trang đầu, frontend gọi backend; kiểm tra riêng API và kết nối MongoDB; báo lỗi thật khi thiếu cấu hình/kết nối; cung cấp cấu hình mẫu và hướng dẫn cài, chạy, kiểm tra. Giữ nguyên D-01 đến D-04."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Khởi chạy và xem trang bắt đầu (Priority: P1)

Người phát triển cài đặt và khởi chạy frontend cùng backend trên Windows, mở trang bắt đầu bằng trình duyệt, rồi xác nhận trang hiển thị phản hồi nhận được từ backend.

**Why this priority**: Đây là nền tảng tối thiểu để xác nhận các phần của website có thể chạy và trao đổi dữ liệu.

**Independent Test**: Với `MONGODB_URI` để trống, khởi chạy frontend/backend trên Windows, mở trang bắt đầu và quan sát phản hồi backend; không cần MongoDB để hoàn thành phần US1.

**Acceptance Scenarios**:

1. **Given** môi trường phát triển đáp ứng hướng dẫn, frontend/backend đã được khởi chạy và `MONGODB_URI` để trống, **When** người phát triển mở trang bắt đầu trên trình duyệt, **Then** trang hiển thị được mà không chờ database.
2. **Given** backend đang hoạt động, **When** frontend yêu cầu phản hồi khởi đầu, **Then** nội dung nhận được từ backend được hiển thị và không bị nhầm với dữ liệu giả tĩnh.

---

### User Story 2 - Kiểm tra độc lập API và database (Priority: P1)

Người phát triển cần biết riêng backend API có phản hồi hay không và backend có thực sự kết nối được MongoDB hay không, để phân biệt lỗi dịch vụ với lỗi database.

**Why this priority**: Tách hai trạng thái giúp chẩn đoán được cấu hình sai, database chưa sẵn sàng hoặc backend không hoạt động mà không báo thành công giả.

**Independent Test**: Kiểm tra trạng thái API và trạng thái database riêng khi cấu hình MongoDB hợp lệ, khi thiếu cấu hình và khi database không thể truy cập.

**Acceptance Scenarios**:

1. **Given** backend đang chạy và cấu hình MongoDB hợp lệ, **When** người phát triển kiểm tra API và database, **Then** API được báo hoạt động và database chỉ được báo kết nối sau khi kết nối thực sự thành công.
2. **Given** backend đang chạy nhưng thiếu cấu hình MongoDB, **When** người phát triển kiểm tra database, **Then** trạng thái cho biết chưa cấu hình rõ ràng, không báo kết nối thành công.
3. **Given** backend đang chạy nhưng MongoDB không truy cập được, **When** người phát triển kiểm tra database, **Then** trạng thái báo kết nối thất bại với thông tin lỗi dễ hiểu; trạng thái API vẫn được báo riêng.
4. **Given** frontend/backend chạy với `MONGODB_URI` rỗng, **When** người phát triển mở trang và kiểm tra liveness/readiness, **Then** frontend hiển thị message thật từ backend, API báo hoạt động, còn database báo `not_configured`.

---

### User Story 3 - Cài đặt và kiểm tra lại từ hướng dẫn (Priority: P2)

Người phát triển cần cấu hình môi trường mẫu và hướng dẫn rõ ràng để cài đặt, khởi chạy, mở trang và kiểm tra hai trạng thái mà không phải suy đoán lệnh hoặc thông tin bí mật.

**Why this priority**: Hướng dẫn có thể lặp lại giúp người làm đồ án và người đánh giá tự xác minh nền tảng trên máy Windows khác.

**Independent Test**: Dùng hướng dẫn và cấu hình mẫu để thực hiện toàn bộ quy trình cài đặt/chạy/kiểm tra; xác nhận mọi bước cần thiết và biến môi trường đều được nêu.

**Acceptance Scenarios**:

1. **Given** người phát triển có máy Windows sạch theo yêu cầu đã ghi, **When** làm theo tài liệu cài đặt, **Then** có thể cài và khởi chạy frontend/backend mà không cần kiến thức ngầm ngoài tài liệu.
2. **Given** cấu hình môi trường mẫu, **When** người phát triển điền cấu hình hợp lệ hoặc để trống cấu hình database, **Then** hướng dẫn cho biết cách chạy và cách diễn giải trạng thái trong cả hai tình huống.
3. **Given** người phát triển đã khởi chạy nền tảng, **When** làm theo các bước kiểm tra, **Then** có thể xác nhận trang bắt đầu, phản hồi backend, trạng thái API và trạng thái database riêng biệt.
4. **Given** cấu hình mẫu được đưa vào repo, **When** người phát triển kiểm tra các giá trị, **Then** chỉ có giá trị minh họa, không có bí mật hoặc thông tin kết nối thật.
5. **Given** đặc tả nền tảng được rà soát cùng tài liệu quyết định, **When** đối chiếu D-01 đến D-04, **Then** cả bốn quyết định được giữ nguyên và không có nghiệp vụ bán hàng ngoài phạm vi được thêm vào.

### Edge Cases

- MongoDB URI bị thiếu, sai định dạng hoặc trỏ đến database không thể truy cập: không báo kết nối thành công; chỉ rõ lỗi cấu hình hay lỗi kết nối ở mức người phát triển có thể xử lý.
- Backend vẫn phản hồi kiểm tra API trong khi database không sẵn sàng: hai trạng thái phải được phân biệt, không gộp thành một báo cáo thành công.
- Backend không chạy hoặc frontend không gọi được backend: trang không được hiển thị phản hồi thành công giả; cung cấp thông báo có thể nhận biết là không lấy được phản hồi.
- Cấu hình mẫu không chứa mật khẩu, URI có thông tin xác thực thật hoặc bí mật tích hợp.
- Một cấu hình hợp lệ nhưng MongoDB chưa sẵn sàng tại thời điểm khởi động: trạng thái database phải phản ánh lần kiểm tra thực tế, không dựa trên việc cấu hình có tồn tại.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Người phát triển MUST có thể khởi chạy frontend và backend trên Windows theo quy trình được tài liệu hóa.
- **FR-002**: Người dùng MUST có thể mở trang bắt đầu bằng trình duyệt.
- **FR-003**: Frontend MUST gọi backend và hiển thị phản hồi thực nhận; không dùng trạng thái thành công tĩnh thay cho phản hồi.
- **FR-004**: Backend MUST cung cấp cách kiểm tra trạng thái API độc lập với trạng thái kết nối database.
- **FR-005**: Khi cấu hình MongoDB hợp lệ và database truy cập được, backend MUST xác minh kết nối thực tế trước khi báo database đã kết nối.
- **FR-006**: Khi thiếu/sai cấu hình hoặc kết nối database thất bại, hệ thống MUST báo trạng thái và thông tin lỗi rõ ràng; MUST NOT báo database kết nối thành công nếu chưa kết nối thực tế.
- **FR-007**: Trạng thái database MUST có thể được kiểm tra độc lập, không được suy ra chỉ từ trạng thái API hoặc sự tồn tại của biến cấu hình.
- **FR-008**: Repo MUST cung cấp cấu hình môi trường mẫu với tên các thiết lập cần thiết và giá trị minh họa không bí mật.
- **FR-009**: Hướng dẫn MUST mô tả cài đặt, cấu hình môi trường, khởi chạy trên Windows, mở trang bắt đầu và kiểm tra riêng trạng thái API/database.
- **FR-010**: Tài liệu/cấu hình mẫu MUST phân biệt cấu hình minh họa với cấu hình thật và MUST NOT chứa bí mật hoặc thông tin MongoDB có thông tin xác thực thật.
- **FR-011**: Đặc tả nền tảng MUST NOT thay đổi các quyết định D-01 đến D-04 hoặc tự đưa nghiệp vụ bán hàng khác vào phạm vi nền tảng.

### Truy vết yêu cầu nghiệp vụ R-xx (chỉ là điều kiện tiên quyết)

**[ĐỀ XUẤT — mapping prerequisite kỹ thuật]** Nền tảng chỉ cung cấp môi trường runtime/API/database để các feature nghiệp vụ có thể triển khai sau. Các liên kết dưới đây mô tả **hỗ trợ như điều kiện tiên quyết**, không tuyên bố hoàn thành hoặc thay đổi yêu cầu nghiệp vụ R-xx.

| Yêu cầu đã chốt | Hỗ trợ nền tảng (không phải hoàn thành nghiệp vụ) | Liên kết FR/SC | Task dự kiến |
|---|---|---|---|
| R-01 — Người dùng và phân quyền | Cung cấp backend runtime/API để feature xác thực và kiểm tra quyền backend có thể xây dựng. Không tạo tài khoản, vai trò, đăng nhập hay phân quyền trong feature này. | FR-001, FR-004, FR-009; SC-001, SC-002, SC-004 | T001–T010, T013–T016, T018–T020, T025–T026 |
| R-03 — Kho | Cung cấp kết nối MongoDB và ghi nhận yêu cầu deployment hỗ trợ transaction cho feature kho về sau. Không tạo tồn, reservation, phiếu nhập/xuất hoặc inventory movement. | FR-005–FR-007; SC-002, SC-003 | T009, T017–T020, T021–T024 |
| R-05 — Checkout và giá chính thức | Cung cấp backend và nền kết nối MongoDB để feature checkout sau này có thể lấy giá/phí và tính tổng phía server. Không triển khai giá, phí giao hàng hay checkout. | FR-001, FR-005, FR-006, FR-009; SC-001, SC-002, SC-004 | T001–T010, T017–T020, T021–T026 |
| R-06 — Thanh toán | Cung cấp API/runtime/database baseline cho feature thanh toán tương lai. Không tạo payment, callback MoMo, xác nhận chuyển khoản hoặc trạng thái thu tiền. | FR-003–FR-007; SC-001–SC-003 | T010, T013–T024 |

Không có R-xx về nghiệp vụ nào được đánh dấu là đã hoàn thành bởi feature nền tảng; D-01 đến D-04 giữ nguyên.

### Key Entities *(include if feature involves data)*

- **Cấu hình chạy cục bộ**: Các giá trị môi trường cần để khởi chạy ứng dụng và, nếu được cung cấp, truy cập MongoDB; giá trị bí mật do người phát triển tự cấu hình, không có trong repo.
- **Trạng thái API**: Kết quả cho biết backend có phản hồi kiểm tra dịch vụ hay không.
- **Trạng thái database**: Kết quả riêng cho biết database chưa cấu hình, đã kết nối thực tế hoặc kết nối thất bại; có thông tin thời điểm/kết quả kiểm tra phù hợp.
- **Trang bắt đầu**: Trang trình duyệt thể hiện trạng thái ban đầu và phản hồi thực nhận từ backend.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Trên Windows đáp ứng điều kiện cài đặt đã ghi, người phát triển hoàn tất được cả ba bước: khởi chạy frontend/backend, mở trang bắt đầu và thấy phản hồi backend.
- **SC-002**: Trong ba tình huống cấu hình MongoDB hợp lệ, thiếu và không thể kết nối, trạng thái API và database được báo riêng; kết quả database đúng với kết quả kết nối thực tế trong cả ba tình huống.
- **SC-003**: Trong mọi lần thử với cấu hình thiếu hoặc kết nối thất bại, số lần hệ thống báo database đã kết nối là 0; thông báo cho phép phân biệt thiếu cấu hình với lỗi kết nối.
- **SC-004**: Cấu hình môi trường mẫu và hướng dẫn bao phủ đủ 5 hoạt động: cài đặt, cấu hình, khởi chạy, mở trang, kiểm tra riêng API/database; không chứa bí mật thật.

## Assumptions

- Phạm vi là môi trường phát triển cục bộ trên Windows; triển khai production, CI/CD và hosting không thuộc đặc tả này.
- Frontend/backend có thể khởi chạy để kiểm tra ngay cả khi MongoDB chưa cấu hình; chức năng phụ thuộc dữ liệu phải báo không sẵn sàng thay vì giả lập kết nối thành công.
- Người phát triển tự cung cấp MongoDB URI hợp lệ khi muốn kiểm tra kết nối thật; repo chỉ chứa tên biến và giá trị mẫu không bí mật.
- **Q-02 đã được chủ dự án chốt:** frontend React + Vite + TypeScript trong `client/`; backend Node.js + Express + TypeScript trong `server/`; MongoDB qua Mongoose; quản lý package bằng npm workspaces. Các version ranges tương thích được đề xuất trong `plan.md`/`research.md`; lockfile exact sẽ được tạo khi triển khai.
- Các quyết định D-01 đến D-04 tiếp tục giữ nguyên; đặc tả nền tảng không triển khai checkout hay luồng thanh toán/kho.
