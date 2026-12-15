# Feature Specification: Quản lý kho theo SKU

**Feature Branch**: `005-inventory-management`

**Created**: 2026-10-19

**Status**: Implemented; return-goods handling is an order-linked inventory workflow added 2026-11-19; verification and limitations are recorded in `docs/STATUS.md` and [quickstart.md](quickstart.md).

**Input**: User description: “Theo dõi tồn kho theo SKU; phân biệt tồn thực tế, lượng giữ và lượng có thể bán; lập phiếu nhập, phiếu xuất và lịch sử; xác nhận phiếu an toàn khi retry/cạnh tranh; không cho tồn âm hoặc xuất phần hàng đã giữ. Làm rõ tồn đầu kỳ, sửa sai, hủy phiếu và quyền ADMIN/STAFF. Chưa tạo/giải phóng giữ hàng theo checkout khi feature đơn hàng chưa có; mô tả ranh giới tích hợp tương lai. Tích hợp giao diện vào điều hướng quản trị mà không tự cho STAFF vào `/admin`; giữ D-01–D-04, không thêm đa kho hoặc nghiệp vụ ngoài tài liệu.”

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Tra cứu số lượng theo SKU (Priority: P1)

Người được cấp quyền kho tìm một SKU và xem đúng biến thể, số lượng thực tế, lượng đang giữ, số lượng có thể bán cùng lịch sử nhập/xuất. Các số lượng phải được trình bày tách biệt, không gộp hàng đang giữ vào hàng sẵn sàng xuất.

**Why this priority**: Tra cứu đúng số lượng theo biến thể là điều kiện để nhập/xuất không nhầm SKU hoặc dùng lại hàng đã dành cho đơn.

**Independent Test**: Với nhiều SKU có số dư khác nhau, tìm theo SKU, lọc danh sách và mở lịch sử; đối chiếu từng con số với các giao dịch đã ghi. CUSTOMER và guest không xem được trang/kết quả quản trị kho.

**Acceptance Scenarios**:

1. **Given** người dùng có quyền kho và các biến thể có số dư, **When** tìm một SKU chính xác, **Then** chỉ hiện biến thể tương ứng cùng tên sản phẩm/thuộc tính và ba lượng tồn tách biệt.
2. **Given** một SKU có lượng đang giữ, **When** xem lượng có thể bán, **Then** lượng có thể bán phản ánh tồn thực tế trừ lượng giữ; giao diện không báo lượng giữ là hàng sẵn sàng xuất.
3. **Given** không có SKU phù hợp hoặc chưa có giao dịch, **When** mở danh sách/lịch sử, **Then** có empty state rõ ràng, không dựng dữ liệu mẫu như tồn thật.
4. **Given** dữ liệu không tải được, **When** trang kho mở, **Then** hiển thị lỗi và cách thử lại, không hiện số lượng thành công giả.
5. **Given** vai trò không được cấp quyền kho, **When** mở URL hoặc gọi thao tác kho, **Then** backend từ chối; việc ẩn điều hướng không thay thế authorization.

---

### User Story 2 - Ghi nhận nhập kho (Priority: P1)

Người được phân quyền lập phiếu nhập có mã/ngày, người tạo, một hoặc nhiều SKU, số lượng và ghi chú tùy chọn. Khi phiếu được xác nhận theo quy trình được chốt, lượng nhập chỉ cộng vào đúng SKU và có dấu vết kiểm tra.

**Why this priority**: Phiếu nhập là nghiệp vụ kho đã nêu tại R-03; ghi sai biến thể hoặc áp dụng lặp làm sai số tồn.

**Independent Test**: Lập phiếu với một hoặc nhiều SKU hợp lệ, xác nhận theo quyền, rồi đối chiếu số dư và lịch sử từng SKU. Thử số lượng không hợp lệ, SKU không tồn tại, gửi lại cùng thao tác và lỗi ở một dòng để bảo đảm không ghi thiếu hoặc ghi lặp.

**Acceptance Scenarios**:

1. **Given** phiếu nhập có các SKU tồn tại và số lượng dương, **When** người có quyền hoàn tất ghi nhận, **Then** tồn thực tế của đúng từng SKU tăng một lần và lịch sử ghi đúng số lượng/tồn sau giao dịch.
2. **Given** dòng phiếu có SKU không hợp lệ hoặc số lượng không dương, **When** người dùng xác nhận, **Then** hệ thống từ chối; các dòng còn lại không được cộng dở dang.
3. **Given** cùng một yêu cầu xác nhận được retry hoặc hai người xử lý đồng thời, **When** hệ thống ghi nhận kết quả, **Then** một phiếu chỉ ảnh hưởng tồn và lịch sử đúng một lần.
4. **Given** người dùng chưa đủ quyền xác nhận phiếu, **When** gửi thao tác trực tiếp, **Then** backend từ chối dù giao diện đã ẩn nút.
5. **Given** ADMIN ghi nhận kiểm kê tồn đầu kỳ lần đầu cho các SKU, **When** phiếu tồn đầu kỳ được ghi sổ, **Then** tồn thực tế khởi tạo theo số đếm, lượng giữ bằng 0 và lưu nguồn kiểm kê/người/thời điểm; không ghi đè tồn đầu kỳ cũ khi đã có.

---

### User Story 3 - Ghi nhận xuất kho an toàn (Priority: P1)

Người được phân quyền lập phiếu xuất cho SKU và số lượng cần xuất. Hệ thống chỉ cho ghi sổ trong phạm vi tồn có thể xuất, không lấy phần hàng đang giữ cho đơn khác và tạo đúng một biến động cho mỗi dòng.

**Why this priority**: Phiếu xuất làm giảm hàng thực tế; nhầm lượng giữ với lượng sẵn có có thể làm thiếu hàng cho đơn đã xác nhận.

**Independent Test**: Tạo số dư có cả hàng sẵn và hàng giữ; xuất một lượng hợp lệ, sau đó thử xuất phần vượt lượng có thể xuất và thử hai yêu cầu cạnh tranh. Đối chiếu tồn thực tế, lượng giữ, lượng có thể bán và lịch sử sau mỗi kết quả.

**Acceptance Scenarios**:

1. **Given** SKU có tồn thực tế và một phần đang giữ, **When** tạo phiếu xuất độc lập, **Then** số lượng được chấp nhận không vượt quá phần có thể xuất và lượng giữ không bị tiêu thụ nhầm.
2. **Given** phiếu vượt lượng có thể xuất hoặc có thao tác tranh chấp tồn, **When** ghi sổ, **Then** hệ thống từ chối toàn bộ phiếu/dòng liên quan, không tạo tồn âm hoặc thay đổi một phần.
3. **Given** phiếu xuất được ghi sổ thành công, **When** mở lịch sử, **Then** thấy SKU, số lượng, người thao tác, thời điểm và số dư sau biến động.
4. **Given** thao tác ghi sổ bị gửi lại, **When** backend nhận retry, **Then** không giảm tồn hoặc ghi movement lần hai.
5. **Given** module đơn hàng/checkout chưa được triển khai, **When** nhân viên dùng chức năng kho, **Then** feature này không tự tạo, gia hạn, giải phóng hoặc tiêu thụ reservation checkout; ranh giới tích hợp tương lai được giữ rõ.

---

### User Story 4 - Xem lịch sử và xử lý sai lệch (Priority: P2)

Người có quyền tra lịch sử theo SKU, loại biến động và thời gian để giải thích số dư hiện tại. Tồn đầu kỳ được ghi bằng phiếu kiểm kê riêng, mỗi SKU một lần; phiếu đã ghi sổ bất biến. Sai lệch được xử lý bằng phiếu điều chỉnh/đảo do ADMIN ghi sổ, có lý do, nguồn và dấu vết người/thời điểm thao tác theo các quyết định Q1–Q3 đã chốt.

**Why this priority**: Lịch sử là yêu cầu R-03 và là căn cứ đối soát sai lệch; điều chỉnh/đảo phải giữ nguyên chứng từ gốc và không làm sai tồn hiện tại hoặc lượng giữ.

**Independent Test**: Sau các phiếu đã ghi sổ, lọc lịch sử theo SKU và khoảng thời gian; kiểm tra các dòng biến động khớp số dư. Xác minh không có chỉnh sửa/xóa âm thầm làm mất dấu vết.

**Acceptance Scenarios**:

1. **Given** một SKU có nhiều phiếu nhập/xuất, **When** xem lịch sử, **Then** các biến động được sắp xếp theo thời gian và phân biệt rõ loại giao dịch/số lượng/tồn sau giao dịch.
2. **Given** có sai sót sau khi ghi sổ, **When** ADMIN ghi sổ điều chỉnh/đảo hợp lệ theo số dư hiện tại, **Then** kết quả có dấu vết riêng và không làm biến mất lịch sử gốc.

3. **Given** STAFF tạo phiếu nháp, **When** hủy phiếu trước khi ghi sổ, **Then** thao tác được phép; STAFF không được hủy nháp của người khác, còn ADMIN được hủy mọi nháp.
4. **Given** phiếu đã ghi sổ, **When** người dùng thử sửa/xóa/hủy phiếu gốc, **Then** thao tác bị từ chối; sai lệch được ADMIN xử lý bằng phiếu điều chỉnh/đảo có lý do.
5. **Given** lượng hàng nguồn đã được xuất/giữ hoặc không còn hiện diện thực tế, **When** ADMIN thử ghi sổ phiếu đảo, **Then** hệ thống từ chối nếu đảo làm vi phạm tồn khả dụng; đảo phiếu xuất còn yêu cầu ADMIN xác nhận hàng thực sự có lại trong kho.

### Edge Cases

- Nhiều dòng trong một phiếu cùng tham chiếu một SKU; mỗi dòng vẫn phải được truy vết và không va chạm khóa chống lặp.
- Số lượng xuất đúng bằng phần có thể xuất, lớn hơn một đơn vị, bằng không hoặc âm.
- Hai phiếu nhập/xuất cùng lúc tranh chấp số dư một SKU.
- Retry xảy ra sau khi dữ liệu đã ghi sổ nhưng trước khi client nhận phản hồi.
- Một SKU đang có hàng giữ; thao tác xuất độc lập cố lấy chính phần hàng đó.
- SKU không tồn tại, biến thể không còn khả dụng trong catalog, hoặc catalog API lỗi.
- Phiếu nhiều dòng có một dòng lỗi; không để các dòng khác được ghi nhận một phần.
- Chưa có số dư, số lượng vượt giới hạn an toàn, hoặc lượng giữ lớn hơn tồn thực tế.
- Nhân viên/ADMIN bị vô hiệu hóa hoặc phiên hết hạn giữa lúc mở form và xác nhận.
- Mã phiếu trùng; hai người tạo/xác nhận đồng thời.
- Hàng thực tế được kiểm kê khác số liệu hệ thống; xử lý bằng tồn đầu kỳ một lần trước phát sinh hoặc điều chỉnh/đảo ADMIN sau phát sinh theo các guard đã chốt.
- Hủy phiếu nháp và yêu cầu hủy phiếu đã ghi sổ phải có kết quả khác nhau theo quy trình được chốt; không xóa movement đã phát sinh.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Hệ thống MUST quản lý lượng tồn riêng cho từng biến thể/SKU; thao tác và lịch sử MUST xác định đúng SKU, không gộp tồn ở cấp sản phẩm.
- **FR-002**: Giao diện MUST phân biệt tồn thực tế, lượng đang giữ và lượng có thể bán. Lượng có thể bán MUST phản ánh tồn thực tế sau khi trừ phần đang giữ; không dùng tồn frontend làm căn cứ ghi sổ.
- **FR-003**: Hệ thống MUST cho phép người được phân quyền lập phiếu nhập có mã/ngày, người tạo, các dòng SKU/số lượng dương và ghi chú tùy chọn; ghi sổ thành công MUST cộng đúng lượng vào đúng SKU và ghi lịch sử.
- **FR-004**: Hệ thống MUST cho phép người được phân quyền lập phiếu xuất có mã/ngày, người tạo, các dòng SKU/số lượng và ghi chú tùy chọn; phiếu xuất độc lập MUST không lấy phần hàng đang giữ cho nhu cầu khác.
- **FR-005**: Mỗi biến động nhập/xuất đã ghi sổ MUST lưu được loại, SKU, thời gian, người thao tác, số lượng và số dư sau giao dịch để tra cứu lại.
- **FR-006**: Hệ thống MUST chặn số lượng âm, số lượng phiếu không hợp lệ và thao tác làm tồn thực tế âm hoặc lượng giữ vượt tồn thực tế. Cạnh tranh cập nhật MUST không tạo số dư sai hoặc kết quả một phần.
- **FR-007**: ADMIN có toàn quyền kho tại `/admin/inventory`. STAFF role-level được xem, lập và ghi sổ phiếu nhập/xuất thường trong khu vực riêng `/staff/inventory`; phân công nhân sự cho công việc kho diễn ra ngoài ứng dụng, không mở quyền STAFF vào `/admin`. STAFF chỉ được hủy phiếu nháp do chính mình tạo; ADMIN được hủy mọi nháp. Tồn đầu kỳ và điều chỉnh sau ghi sổ chỉ ADMIN được ghi sổ.
- **FR-008**: Hệ thống MUST truy vết tồn thực tế ban đầu theo SKU bằng phiếu tồn đầu kỳ riêng dựa trên số lượng kiểm kê thực tế; ADMIN xác nhận phiếu và lịch sử lưu thời điểm, người xác nhận, nguồn kiểm kê. Lượng giữ ban đầu là 0 vì feature này không tạo order holds.
- **FR-009**: Phiếu có trạng thái nháp và đã ghi sổ; chỉ ghi sổ mới thay đổi số dư. Nháp có thể hủy; phiếu đã ghi sổ bất biến, không sửa/xóa/hủy trực tiếp; sai lệch được sửa bằng phiếu điều chỉnh/đảo riêng có người thao tác và lý do. ADMIN ghi sổ phiếu điều chỉnh. Phiếu đảo MUST được kiểm tra theo số dư hiện tại, không được ghi nếu làm vi phạm tồn/lượng giữ; đảo phiếu xuất còn yêu cầu ADMIN xác nhận hàng vật lý hiện có. Gửi lại cùng phiếu/dòng MUST không áp dụng biến động kho lần nữa.
- **FR-010**: Giao diện kho MUST tìm kiếm theo SKU và có bộ lọc giúp tra cứu số dư/phiếu/lịch sử; MUST có trạng thái loading, empty, error và retry phù hợp, không hiện tồn giả.
- **Bổ sung R-03 ngày 11/12/2026:** Danh sách số dư Kho ADMIN/STAFF MUST xếp SKU theo thời điểm tạo mới nhất trước khi phân trang, sau khi lọc; sửa thông tin hoặc ghi tồn cho SKU cũ không đổi thứ tự. Các danh sách phiếu và lịch sử vẫn giữ quy tắc riêng.
- **FR-011**: Màn hình kho của ADMIN MUST nối vào AdminLayout tại `/admin/inventory`; STAFF dùng khu vực riêng tại `/staff/inventory`, không dùng AdminLayout hoặc quyền `/admin`. Cả hai màn hình tái sử dụng tokens, shared table/card/form/button/message; responsive desktop/mobile, hỗ trợ bàn phím, focus-visible và reduced motion theo UI Guidelines.
- **FR-012**: Feature này MUST NOT tự tạo, gia hạn hay giải phóng giữ hàng khi checkout/đơn hàng chưa có. Giữ hàng tương lai phải theo đúng SKU và các nguyên tắc số dư; khi xuất cho một đơn đã giữ hàng, chỉ được tiêu thụ phần giữ của chính đơn đó và không trừ tồn thực tế lần hai. Cơ chế đặt/hết hạn/giải phóng giữ hàng thuộc feature đơn hàng/checkout.
- **FR-013**: Feature MUST NOT thêm nhiều kho, quản lý giá vốn, nhà cung cấp/đơn mua, barcode, chuyển kho, cart/checkout, payment/refund workflow hoặc nghiệp vụ khác chưa được xác nhận. D-01–D-04 MUST giữ nguyên. FR-014 là integration hẹp cho xử lý hàng vật lý của return workflow hiện có, không mở order-management workflow trong Kho.
- **FR-014 — technical integration for return goods:** Khu Kho ADMIN/STAFF MUST read only return lines and quantities needed for warehouse work, and record actual received, sellable, unsellable and note independently of financial return/refund workflow. Per line, sellable + unsellable equals actual received; processed amount is bounded by approved quantity not already represented by legacy posted receipts. Only positive sellable amount posts inventory. An all-unsellable result is retained without a zero-line receipt. Handling/result, optional receipt, balances and movements commit once in a transaction and cannot be replayed or raced into duplicate stock. STAFF receives no payment/refund/customer financial DTOs; CUSTOMER has no inventory access.

### Key Entities *(include if data is involved)*

- **Biến thể/SKU**: đơn vị định danh hàng hóa; SKU duy nhất theo R-02 và thuộc một sản phẩm.
- **Số dư kho**: số lượng thực tế, lượng giữ và lượng có thể bán của một SKU tại kho đơn hiện tại.
- **Phiếu nhập / phiếu xuất**: chứng từ gồm thông tin chung và một hay nhiều dòng SKU/số lượng; dùng trạng thái nháp/đã ghi sổ/hủy, chỉ ghi sổ mới tác động tồn.
- **Biến động kho**: dấu vết bất biến về thay đổi số dư theo SKU, tham chiếu phiếu/dòng và người thao tác.
- **Lượng giữ**: nhu cầu đơn hàng đang giữ hàng. Feature này không tạo vòng đời giữ checkout; tích hợp với đơn hàng là tương lai.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Người có quyền có thể tìm SKU và đối chiếu tồn thực tế, lượng giữ, lượng có thể bán cùng lịch sử tương ứng mà không phải dò sản phẩm/biến thể khác.
- **SC-002**: Mỗi phiếu nhập/xuất hợp lệ sau xác nhận làm thay đổi đúng các SKU/dòng đã ghi và tạo đúng một biến động kho cho mỗi lần ghi sổ.
- **SC-003**: 100% thao tác xuất và cạnh tranh tồn duy trì tồn thực tế không âm, lượng giữ không vượt tồn thực tế và lượng giữ không bị xuất bởi phiếu độc lập.
- **SC-004**: Gửi lại phiếu đã xác nhận hoặc hai yêu cầu đồng thời không tạo biến động trùng, mất dòng hoặc chỉ cập nhật một phần số dư.
- **SC-005**: Mọi thao tác xem/ghi kho chỉ được phép với role/quyền đã chọn; STAFF không vào `/admin` nếu không có quyền ADMIN.
- **SC-006**: Danh sách kho, form và lịch sử dùng được ở viewport 1280px và 360px, không tràn ngang; tìm kiếm SKU, loading/empty/error và feedback thao tác đều có thể dùng bằng bàn phím.
- **SC-007**: Không có reservation checkout nào được tạo hoặc giải phóng bởi feature này trước khi feature đơn hàng/checkout sở hữu vòng đời đó.

## Assumptions

### Nghiệp vụ đã chốt từ tài liệu/chủ dự án

- R-03 yêu cầu quản lý kho theo SKU, phiếu nhập, phiếu xuất và lịch sử; tồn không âm và mỗi nhập/xuất truy vết được thời gian, số lượng, loại giao dịch và số dư sau giao dịch.
- R-01 nêu ADMIN quản lý kho; STAFF xử lý nhập/xuất theo phân công. Chủ dự án chọn trong feature này quyền STAFF ở cấp role, không thêm grant theo từng tài khoản: STAFF xem, lập và ghi sổ phiếu nhập/xuất thường tại `/staff/inventory`; ADMIN quản lý đầy đủ tại `/admin/inventory`, tồn đầu kỳ và điều chỉnh sau ghi sổ.
- Variant/SKU có sẵn từ feature 003; SKU duy nhất toàn hệ thống. Tồn thuộc đúng biến thể, không phải sản phẩm cha.
- Chủ dự án xác nhận lần này không thêm đa kho và chưa triển khai giữ/giải phóng hàng checkout khi feature đơn hàng chưa có.
- Chủ dự án chọn phiếu tồn đầu kỳ riêng theo số lượng kiểm kê thực tế, do ADMIN xác nhận; lưu nguồn kiểm kê/người/thời điểm và bắt đầu với lượng giữ bằng 0.
- Chủ dự án chọn vòng đời nháp → ghi sổ; chỉ ghi sổ thay đổi tồn; nháp có thể hủy; phiếu đã ghi sổ bất biến, không hủy/sửa/xóa trực tiếp; sai lệch dùng phiếu điều chỉnh/đảo có người và lý do, do ADMIN ghi sổ.
- Chủ dự án xác nhận STAFF chỉ hủy phiếu nháp do chính mình tạo; ADMIN có thể hủy mọi phiếu nháp chưa ghi sổ.
- Tích hợp kỹ thuật bổ sung 2026-11-19: xử lý hàng trả được đặt trong Kho; quyết định phân loại bán lại không điều kiện hóa số tiền hoàn. Phiếu nhập cũ giữ nguyên; lượng đã ghi sổ cũ được trừ trước khi xử lý lượng còn lại.
- D-01–D-04 giữ nguyên; feature kho không thay đổi thanh toán, phí giao hàng, thời hạn thanh toán hay quyền khách hủy đơn.

### Đề xuất trong tài liệu, chưa phải yêu cầu đã duyệt

- `DATABASE.md` đề xuất một số dư cho mỗi SKU với tồn thực tế và lượng giữ; `WORKFLOWS.md` đề xuất lượng có thể bán bằng tồn thực tế trừ lượng giữ. Spec dùng các khái niệm theo chỉ dẫn trực tiếp, còn hình dạng lưu trữ/cập nhật vẫn thuộc plan.
- `DATABASE.md`/`WORKFLOWS.md` đề xuất transaction cho số dư + lịch sử + trạng thái phiếu và khóa ổn định theo dòng để chống lặp. Cơ chế kỹ thuật cụ thể vẫn thuộc plan và không được tự biến thành nghiệp vụ đã duyệt.
- `WORKFLOWS.md` đề xuất xuất toàn đơn một lần; partial fulfilment chưa được yêu cầu. Tích hợp phiếu xuất với đơn/giữ hàng sẽ thuộc feature order tương lai.
- Bản đồ UI `/admin/inventory`, `/admin/inventory/receipts` và `/admin/inventory/issues` là cấu trúc mục tiêu trong `WEBSITE_BLUEPRINT.md`, không cấp quyền STAFF và chưa có code.

### Ranh giới tính năng

- Không có model/balance/API kho trong code hiện tại; biến thể chỉ có SKU, thuộc tính, giá và trạng thái.
- Phiếu xuất độc lập có thể xử lý hàng không dành cho đơn. Order picker/luồng xuất theo trạng thái đơn chưa triển khai; khi feature đơn hàng được lập, phải định nghĩa cách tham chiếu đơn và tiêu thụ lượng giữ đúng một lần.
- Q1–Q3 và Q1a đã được chủ dự án trả lời; plan và tasks đã hoàn tất, sẵn sàng triển khai nhưng chưa có code. Order-linked issue granularity vẫn thuộc feature đơn hàng tương lai, không chặn phạm vi phiếu kho độc lập.
