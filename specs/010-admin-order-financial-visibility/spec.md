# Feature Specification: Hiển thị tài chính đơn hàng cho Admin

**Feature Branch**: `010-admin-order-financial-visibility`

**Created**: 2026-11-15

**Status**: Implemented locally — see `tasks.md` and `docs/STATUS.md` for completion and verification evidence

**Input**: Owner instructions: Admin order financial visibility using existing sources, plus one unified ADMIN refund/return register and record detail spanning the existing return and refund workflows. Preserve existing mutation workflows and permissions.

**Traceability**: R-01 (phân quyền và quyền tài chính), R-05 (snapshot giá/phí), R-06 (thanh toán), R-08 (khoản nhận/đối soát/hoàn tiền). Không thay đổi nghiệp vụ checkout, collection, reconciliation, refund hay inventory.

## Clarifications

### Session 2026-11-15

- Q: Khi tra cứu thành công mà đơn không có RefundCase hoặc ReturnRefundObligation liên quan, ba số tổng hoàn tiền hiển thị thế nào? → A: “Cần hoàn”, “Đã hoàn” và “Còn lại” đều là `0 ₫`; có thể kèm “Chưa có hồ sơ hoàn tiền”. Nếu trường/bản ghi lịch sử cần để tính bị thiếu thì chỉ số không thể tính là “Chưa có dữ liệu”; nếu truy vấn lỗi thì hiển thị lỗi tải và cho thử lại.

### Owner UI follow-up — 2026-11-18

- Phần tài chính tại chi tiết đơn ADMIN dùng các hàng nhãn–giá trị thay cho thẻ metric riêng lẻ. Số tiền và ký hiệu `₫` không tách dòng trên mobile, kể cả viewport 360px; giữ nhấn mạnh cho tổng đơn và số còn phải hoàn.

### Owner scope follow-up — 2026-11-19

- The latest owner instruction replaces the two-tab layout with one server-paginated register and one continuous detail experience. Do not move records between tabs.
- A CustomerReturnRequest and its ReturnRefundObligation are one RETURN record only when the obligation's `requestId` matches an existing request. RefundCase remains an independent CASE record, including when it concerns the same order. Do not infer historical links by orderId, amount, timestamps or status. A dangling obligation link remains a separately identifiable incomplete record.
- The register defaults to all records, newest first. Search, status/date/type filters, page size and page apply only on explicit search; applied state is URL-backed and survives direct load, reload and browser history.
- The detail shows record/order/customer/status and four backend-derived stages: review, receive & inspect, confirm refund obligation, record refund. Stage status must reflect persisted workflow state and distinguish not applicable, pending, complete, rejected and missing history. It must not create an obligation or infer payment from status.
- Detail keeps the existing state-gated mutations and ledger/caps/idempotency/permissions. Cancellation before delivery has receive/inspection not applicable; standalone cases do not fabricate a return request. Rejected, completed, zero-obligation and legacy records remain visible. Only accepted sellable returned quantities can enter stock.

## User Scenarios & Testing *(mandatory)*

### User Story 1 — Admin rà soát tài chính từ chi tiết đơn (Priority: P1)

ADMIN mở chi tiết đơn tại `/admin/orders/:orderId` và xem trong cùng trang các khoản phải thu theo snapshot lúc đặt, khoản thực nhận theo dữ liệu thanh toán và tiến độ của các hồ sơ hoàn liên quan. ADMIN có thể mở đúng hồ sơ thanh toán/hoàn hiện có để tra cứu sâu hơn; trang này không tạo hoặc thay đổi giao dịch.

**Why this priority**: ADMIN cần đối chiếu tiền của đơn mà không nhầm snapshot phải thu với khoản thực nhận, trạng thái đơn với trạng thái thanh toán, hoặc nghĩa vụ hoàn với tiền đã thực sự chuyển.

**Independent Test**: Dùng các đơn COD chưa thu/đã thu, đơn có hồ sơ hoàn một phần/đủ, order lịch sử thiếu trường tài chính và phiên người dùng không có quyền tài chính. Đối chiếu nội dung chi tiết đơn, các trang hồ sơ đích và kết quả authorization mà không gọi thao tác ghi.

**Acceptance Scenarios**:

1. **Given** đơn COD có Payment `UNPAID` và chưa có khoản thu, **When** ADMIN mở chi tiết, **Then** khối tài chính lấy tiền hàng, phí giao và tổng đơn từ snapshot Order; phần thu hiển thị phương thức COD, trạng thái “Chưa thu” và chính xác `0 ₫ đã nhận`.
2. **Given** đơn COD đã giao thành công và Payment đã được ghi nhận `PAID`, **When** ADMIN mở chi tiết hoặc tải lại, **Then** khối tài chính hiển thị COD, trạng thái đã thu và số tiền thực nhận từ dữ liệu đã ghi nhận; không suy số tiền nhận từ status đơn hoặc giá hiện tại.
3. **Given** đơn có một hoặc nhiều hồ sơ hoàn đang xử lý/đã hoàn một phần, **When** ADMIN xem khối hoàn tiền, **Then** “Cần hoàn” bằng tổng mục tiêu của các hồ sơ liên quan, “Đã hoàn” chỉ gồm số tiền hoàn thực tế đã ghi nhận, “Còn lại” bằng chênh lệch; số yêu cầu/hồ sơ còn chờ không được cộng vào “Đã hoàn”. ADMIN có thể mở từng hồ sơ liên quan.
4. **Given** đơn có hồ sơ đã hoàn đủ, **When** ADMIN xem khối hoàn tiền, **Then** hiển thị mục tiêu, số đã hoàn và phần còn lại bằng `0 ₫`; hồ sơ có liên kết tới màn hình tra cứu tương ứng.
5. **Given** order hoặc Payment history cũ thiếu trường cần cho một chỉ số, **When** ADMIN mở chi tiết, **Then** chỉ số không thể tính hiển thị “Chưa có dữ liệu”; hệ thống không thay bằng giá catalog/phí hiện tại, không suy từ trạng thái đơn và không biến dữ liệu thiếu thành `0 ₫`. Ngoại lệ COD `UNPAID` được ghi nhận rõ tại Scenario 1.
6. **Given** CUSTOMER, STAFF, khách chưa đăng nhập hoặc phiên không có quyền xem tài chính mở URL/API trực tiếp, **When** yêu cầu chi tiết đơn Admin, **Then** backend từ chối theo phân quyền hiện tại và không trả lộ thông tin tài chính. 010 không thêm role, quyền con hoặc cấp quyền cho STAFF.

**Acceptance Scenarios (continued)**:

7. **Given** dữ liệu tài chính có marker demo/simulator, **When** ADMIN mở chi tiết đơn, **Then** giữ nhãn phân biệt dữ liệu mô phỏng theo quy ước hiện hành; không hiển thị nó như tiền thật đã nhận/đã hoàn.
8. **Given** ADMIN mở trực tiếp hoặc tải lại chi tiết, quay lại từ trang hồ sơ thanh toán/hoàn, hoặc phiên hết hạn giữa chừng, **When** dữ liệu được tải lại, **Then** route và các liên kết tra cứu giữ đúng đơn/hồ sơ; hết phiên yêu cầu xác thực lại và không hiển thị dữ liệu cũ như thể vừa tải thành công.
9. **Given** mọi truy vấn RefundCase và ReturnRefundObligation liên quan đều thành công và không có record, **When** ADMIN mở chi tiết, **Then** “Cần hoàn”, “Đã hoàn” và “Còn lại” đều là `0 ₫`, có thể kèm “Chưa có hồ sơ hoàn tiền”.
10. **Given** lịch sử hoàn có record nhưng thiếu trường hoặc bản ghi nguồn cần để tính một chỉ số, **When** ADMIN mở chi tiết, **Then** chỉ số bị ảnh hưởng hiển thị “Chưa có dữ liệu”; những chỉ số khác chỉ hiển thị số khi vẫn tính được đầy đủ từ record hợp lệ.
11. **Given** bất kỳ truy vấn bắt buộc nào để lấy dữ liệu tài chính lỗi, **When** ADMIN mở hoặc tải lại chi tiết đơn, **Then** giao diện hiển thị trạng thái lỗi tải và hành động thử lại, không trình bày lỗi như danh sách rỗng hoặc dữ liệu bằng không.
12. **Given** ADMIN xem các khoản phải thu, đã thu và hoàn tiền ở desktop hoặc viewport 360px, **When** mỗi nhóm được hiển thị, **Then** nhãn và giá trị được căn thành hàng dễ quét, số tiền cùng `₫` không bị ngắt dòng và phần tài chính không tràn ngang.
13. **Given** ADMIN mở unified refund workspace, **When** ADMIN lọc, phân trang, mở detail rồi reload/quay lại, **Then** applied query state khớp URL; RETURN link chỉ ghép theo requestId xác thực, CASE/orphan giữ identity riêng, còn route/API vẫn ADMIN-only.

---

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Trang chi tiết đơn Admin MUST trình bày riêng một khối tài chính gồm “Phải thu”, “Đã thu” và “Hoàn tiền”; MUST giữ tách biệt trạng thái đơn, trạng thái thanh toán và tiến độ hoàn tiền.
- **FR-002**: “Phải thu” MUST hiển thị tiền hàng, phí giao và tổng đơn từ snapshot bất biến của Order tại thời điểm đặt; MUST NOT tính lại bằng catalog, cấu hình phí hoặc dữ liệu frontend hiện tại.
- **FR-003**: “Đã thu” MUST hiển thị phương thức, trạng thái Payment và số tiền thực nhận có bằng chứng trong Payment/receipt records hiện có. Tổng khoản receipt thực nhận và số đã phân bổ cho order, nếu khác nhau, MUST NOT bị gộp hoặc trình bày sai thành cùng một giá trị.
- **FR-004**: Với COD có Payment `UNPAID` và chưa có khoản thu, hệ thống MUST hiển thị phương thức COD, trạng thái “Chưa thu” và `0 ₫ đã nhận`; không dựa vào order status để suy luận rằng COD đã thu.
- **FR-005**: “Hoàn tiền” MUST trình bày tổng “Cần hoàn”, “Đã hoàn”, “Còn lại” và hồ sơ hoàn liên quan. Giá trị tổng được tính từ RefundCase và ReturnRefundObligation hiện có gắn với order; không tạo record mới để phục vụ hiển thị. Khi truy vấn cả hai nguồn thành công nhưng không có record liên quan, cả ba tổng MUST là `0 ₫` và có thể kèm “Chưa có hồ sơ hoàn tiền”.
- **FR-006**: “Cần hoàn” MUST phản ánh tổng nghĩa vụ/target hoàn; “Đã hoàn” MUST phản ánh các khoản chuyển thực tế đã xác nhận trong record/event nguồn. Hồ sơ hoặc RefundAttempt đang chờ MUST NOT được tính là tiền đã hoàn. “Còn lại” MUST khớp tổng cần hoàn trừ tổng đã hoàn; các số tiền dùng đơn vị nguyên VND. Record/event cùng chỉ một nghĩa vụ hoặc khoản chuyển MUST NOT bị cộng hai lần; số tiền bằng nhau tự nó không đủ căn cứ để gộp hai khoản khác nhau.
- **FR-007**: Mỗi hồ sơ hoàn hiện có MUST có điều hướng tới trang tra cứu phù hợp: RefundCase tới chi tiết hồ sơ hoàn hiện tại; nghĩa vụ trả hàng tới chi tiết yêu cầu trả hàng gắn với nghĩa vụ đó. Liên kết MUST giữ đúng order và không tạo thao tác ghi.
- **FR-008**: Trường hoặc record lịch sử cần để tính một chỉ số thiếu/không hợp lệ MUST làm chỉ số đó hiển thị “Chưa có dữ liệu”; MUST NOT thay bằng giá trị hiện hành, status suy luận hoặc số không giả. Thành công truy vấn với không record liên quan được phân biệt với dữ liệu lịch sử thiếu: riêng không có hồ sơ hoàn sau khi đã truy vấn đầy đủ hai nguồn nghĩa vụ thì tổng hoàn là `0 ₫`. Giá trị `0 ₫` chỉ được hiển thị khi dữ liệu xác nhận bằng không, gồm COD `UNPAID` theo FR-004.
- **FR-009**: Thông tin financial fixture/simulator MUST tiếp tục mang nhãn demo hiện có và MUST NOT được trình bày như khoản tiền thật đã nhận hoặc đã hoàn.
- **FR-010**: Feature MUST tái sử dụng nguồn Order, Payment, payment receipt/event và các refund records hiện có; MUST NOT thêm quy trình tạo, duyệt, ghi nhận, gửi hoặc sửa payment/refund, cũng không thay đổi tồn kho hay trạng thái đơn.
- **FR-011**: Quyền xem chi tiết và tài chính MUST tuân theo authorization hiện hành ở backend. CUSTOMER, STAFF, guest, tài khoản không hoạt động hoặc phiên hết hạn MUST NOT nhận dữ liệu tài chính của trang Admin qua URL/API; 010 MUST NOT mở rộng role hoặc tạo permission model mới.
- **FR-012**: Trang và liên kết tra cứu MUST giữ hành vi route Admin hiện có khi direct navigation, reload, Back/Forward, trở về chi tiết đơn và session expiry. Lỗi truy vấn bắt buộc MUST hiển thị lỗi tải cùng hành động thử lại; MUST NOT trình bày lỗi như dữ liệu rỗng/`0 ₫` hoặc giữ dữ liệu cũ như thể lần tải mới thành công.
- **FR-013**: Các tổng tài chính trên chi tiết đơn MUST được trình bày thành hàng nhãn–giá trị thay cho metric card riêng lẻ; giá trị VND MUST giữ trên một dòng và không gây tràn ngang ở viewport 360px.
- **FR-014**: `/admin/refunds` MUST present one unified register for CustomerReturnRequest, RefundCase and unmatched/dangling ReturnRefundObligation. Filters are draft until search; applied query, page-size and page are URL-backed and survive direct load/reload/Back/Forward.
- **FR-015**: The unified ADMIN API MUST paginate/filter/count server-side across all source types. A ReturnRefundObligation MUST be folded into a RETURN row only when its `requestId` identifies an existing CustomerReturnRequest; CASE remains independent. A dangling obligation MUST remain visible with an incomplete-link marker. Never infer links by order, amount, timestamp or status.
- **FR-016**: Each row MUST open a continuous detail appropriate to its identity: RETURN request workflow, CASE workflow, or read-only incomplete-obligation detail. Missing/invalid historical values show “Chưa có dữ liệu”; empty and query error remain distinct.
- **FR-017**: Detail MUST show four numbered backend-derived workflow stages (review, receive/inspect, obligation, refund recording), accurately representing not-applicable, pending, complete, rejected and missing states. It MUST NOT create an obligation or fake a return request for standalone records.
- **FR-018**: Detail mutations MUST preserve existing workflows, state-gated actions, caps/ledger/idempotency and authorization; MUST NOT automatically refund, call MoMo/VNPAY refund APIs, stock uninspected/non-sellable goods, exceed remaining balances or process a mutation twice.

### Key Entities

- **Order snapshot**: tiền hàng, phí giao và tổng đơn đã lưu tại thời điểm đặt; là nguồn phải thu.
- **Payment và receipt records**: phương thức, trạng thái, số phải thu, khoản receipt thực nhận/đã phân bổ và marker mô phỏng; là nguồn tình trạng thu tiền.
- **RefundCase và ReturnRefundObligation**: các hồ sơ/nghĩa vụ hoàn gắn order/payment, mục tiêu hoàn, số tiền đã hoàn và liên kết tới trang tra cứu hiện có.
- **PaymentEvent / refund transfer record**: bằng chứng ghi nhận khoản thu hoặc khoản hoàn; record chờ xử lý không phải chuyển tiền hoàn thành công.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% fixture Admin detail trong sáu tình huống bắt buộc (COD chưa thu, COD đã thu, hoàn một phần, hoàn đủ, lịch sử thiếu dữ liệu, không đủ quyền) hiển thị đúng số tiền/trạng thái hoặc thông điệp thiếu dữ liệu theo record nguồn.
- **SC-002**: Với mọi order có snapshot hợp lệ trong bộ kiểm tra, ba khoản phải thu khớp chính xác Order snapshot, kể cả khi catalog hoặc phí hiện hành đã thay đổi.
- **SC-003**: Với mọi bộ hồ sơ hoàn hợp lệ trong bộ kiểm tra, tổng đã hoàn không bao gồm hồ sơ/attempt pending và tổng còn lại bằng tổng mục tiêu trừ số đã hoàn.
- **SC-004**: Mọi liên kết từ đơn tới RefundCase hoặc ReturnRefundObligation mở đúng trang tra cứu của record và không làm thay đổi Order, Payment, refund, event hoặc inventory.
- **SC-005**: 100% yêu cầu truy cập của tài khoản không có quyền tài chính bị từ chối ở backend và không nhận payload tài chính qua API hoặc giao diện.
- **SC-006**: Không giá trị lịch sử thiếu nào bị trình bày như số tiền 0 hoặc giá trị tính từ dữ liệu hiện hành, ngoại trừ COD `UNPAID` đã được xác nhận theo FR-004.
- **SC-007**: Ba trạng thái nguồn hoàn tiền — truy vấn thành công nhưng rỗng, record lịch sử thiếu dữ liệu, và truy vấn thất bại — luôn có biểu hiện phân biệt: `0 ₫`, “Chưa có dữ liệu” cho chỉ số không tính được, và thông báo lỗi tải kèm thử lại.
- **SC-008**: Tại viewport 360px và desktop, các tổng tài chính chi tiết đơn được trình bày thành hàng nhãn–giá trị, không ngắt số tiền/ký hiệu VND và không tạo cuộn ngang.
- **SC-009**: With CASE, RETURN request and obligation fixtures, the unified API returns each identity once: linked request+obligation as one RETURN row, independent CASE separately, dangling obligation as an incomplete row; paging has no omissions or duplicates.
- **SC-010**: Unified filter/page URL state, direct navigation, reload and Back/Forward restore the applied query; all record destinations preserve identity and existing workflow actions.
- **SC-011**: Each supported detail renders four stage states from persisted data; cancellation, standalone CASE, rejected/completed and missing-link histories do not fabricate workflow events or mutations.

## Assumptions

- Feature ban đầu chỉ làm giàu phần hiển thị order detail. Owner scope follow-ups 2026-11-19 extend read-only refund/return presentation; the latest single-register directive replaces the earlier two-tab decision. No new write API, money formula or workflow business rule is added.
- Quyền tài chính hiện tại được hiểu là Admin-only như payment/refund routes hiện hành. STAFF không có quyền tài chính và việc ẩn trang/điều khiển trên client không thay authorization backend.
- Tổng số thu được trình bày theo các receipt đã xác minh/ghi nhận; số phân bổ cho order, nếu khác do reconciliation, được giữ tách riêng để tránh diễn giải khoản nhận thành thanh toán đã phân bổ.
- Các hồ sơ RefundCase và ReturnRefundObligation là nguồn cho mục hoàn. Các request trả hàng chưa tạo hồ sơ/nghĩa vụ hoàn chưa được tính là khoản cần hoàn.
- Tổng ở mức đơn chỉ gộp các nghĩa vụ và khoản chuyển duy nhất; nhận diện cùng khoản qua identity/quan hệ nguồn ổn định, không dedupe chỉ theo amount.
- Tình huống dữ liệu cũ chỉ được đối chiếu bằng record còn tồn tại; không backfill, sửa hoặc xóa lịch sử trong phạm vi 010.

## Out of Scope

- Tạo/sửa/duyệt hồ sơ hoàn bằng workflow mới, ghi nhận chuyển tiền ngoài các mutation hiện có, gửi yêu cầu tới payment provider, reconciliation/settlement hoặc thay đổi quyền tài chính.
- Thay đổi Order/Payment/refund schema, migrations, tính lại snapshot, đổi trạng thái, thay đổi công thức/ledger/tồn hoặc gọi refund provider.
- Tạo doanh thu, lợi nhuận, KPI, báo cáo tổng hợp hoặc dashboard metrics.
