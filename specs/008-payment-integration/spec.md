# Feature Specification: COD, VNPAY Sandbox và yêu cầu hủy/trả/hoàn tiền

**Làm rõ UI ADMIN 07/12/2026 (R-08/R-09):** order `CANCELLED` + payment `PAID` chỉ là lịch sử tiền đã thu, không tự đồng nghĩa “Cần đối soát”. Chỉ receipt chưa gắn trên đơn hủy, receipt `RECONCILIATION` hoặc hồ sơ đối soát còn mở/chờ hoàn mới có cảnh báo; khoản hoàn đã ghi theo Return hiển thị ở phần Hoàn tiền, không suy ra từ trạng thái Payment. Trang VNPAY không có ngoại lệ không render panel đối soát trống. Quy tắc settlement, hoàn thủ công và chống mở lại order giữ nguyên.

**Phạm vi hiện hành — 06/12/2026 (R-01, R-05–R-10):** checkout mới chỉ có COD và VNPAY Sandbox PAY 2.1.0. VNPAY chỉ tự xác nhận qua IPN đúng chữ ký, khớp giao dịch và đáp ứng hai mốc D-01/D-02 theo thời điểm server nhận, xác minh. Return chỉ tra cứu đơn của khách. Giữ tra cứu, đối soát và hoàn thủ công cho VNPAY lịch sử; giữ các quy tắc COD, hủy và trả hàng. [Kế hoạch](plan.md), [hợp đồng PAY](contracts/vnpay-provider.md), [kiểm chứng](quickstart.md).

**Hiển thị hoàn tiền ADMIN (R-09):** Khi tra cứu thành công và không có lịch sử hoàn qua VNPAY hoặc khoản cũ chờ xác minh, chỉ hiển thị luồng ghi nhận hoàn thủ công. Lịch sử cũ và cảnh báo chờ đối soát vẫn hiển thị khi có dữ liệu liên quan.

Phần dưới giữ yêu cầu và mã FR/SC của mốc cũ để đối chiếu lịch sử. Các đoạn mô tả MoMo, checkout chỉ COD và VNPAY chỉ tra cứu không còn hiệu lực.

**Feature**: `008-payment-integration` | **Created**: 2026-11-02 | **Updated**: 2026-11-19 | **Status**: Đang triển khai; xem `docs/STATUS.md` để biết gate còn lại

**Input**: Theo chỉ dẫn mới nhất ngày 2026-11-13, checkout mới chỉ COD/MoMo Sandbox `captureWallet`; VNPAY không còn là lựa chọn checkout mới, nhưng giao dịch VNPAY đã lưu vẫn được tra cứu/đối soát/hoàn thủ công, không chuyển đổi thành MoMo. Refund COD/MoMo mới do ADMIN chuyển ngoài ứng dụng rồi ghi nhận; không gọi MoMo refund API. Giữ hành trình hủy/trả theo dòng hoặc toàn bộ. [Spec cũ](legacy-spec-2026-11-02.md) chỉ lưu lịch sử. Liên kết R-01, R-03, R-05–R-10.

### Owner directive 2026-11-13 — checkout MoMo Sandbox

- Checkout mới chỉ COD và MoMo Sandbox `captureWallet`; VNPAY checkout mới bị tắt, VNPAY transactions/events/attempts đã lưu vẫn phải đọc/tra cứu/đối soát/hoàn thủ công. Không diễn giải record VNPAY như MoMo.
- Tạo đơn/order/payment/attempt/holds bằng transaction service hiện có, provider I/O sau commit. MoMo IPN backend xác minh signature, partnerCode, order ID/attempt reference, amount, provider transaction ID và result status; callback lặp dedupe/settle một lần trong transaction. Browser Return URL status-only.
- Timeout/restart giữ cùng attempt/request idempotency identity; không tạo order hoặc charge trùng. Recovery chỉ theo MoMo idempotency/query contract chính thức; chưa xác minh được exact contract vì hai MoMo Developers pages trả HTTP 403, nên không bật Sandbox capability cho tới khi contract được kiểm chứng.
- Giữ D-01 deadlines. Owner decision 2026-11-13 chốt MoMo valid signed+matching IPN dùng server ingress `receivedAt < paymentDueAt` và `verifiedAt < verificationEndsAt`; provider `responseTime` audit-only. Không áp VNPAY policy máy móc; browser Return/query không settlement. Current official wire contract vẫn mở.
- COD/MoMo refunds mới do ADMIN chuyển ngoài app rồi ghi reference/evidence; không gọi MoMo refund API. VNPAY legacy manual refund/history giữ nguyên.
- Owner clarification 2026-11-19 — ADMIN manual refund record: payment method and refund method are independent. Refund method is required (`BANK_TRANSFER` or `CASH`) with no preset. Bank transfer requires bank transaction reference; cash creates a unique server voucher code. Both require amount, 1–5 private JPEG/PNG/WebP evidence images (≤5 MiB each), optional note and explicit confirmation that refund has actually occurred. This form only records the completed external refund; it never initiates money movement. Existing ledger caps, transaction/idempotency, VNPAY unknown-attempt hold and demo lock remain.
- Refund evidence is distinct from customer return-request evidence; only ADMIN uploads. Staging is private and expires after 24h if unattached; the committed evidence is immutable. ADMIN can read its staging upload and committed evidence; CUSTOMER can read committed evidence only for their own order; STAFF/other customers are denied. Legacy refund events without method/evidence remain readable and are not inferred from original payment method.

## Clarifications

### Session 2026-11-05

- Q: Thời hạn/điều kiện và phạm vi trả? → A: Trong 168 giờ sau giao thành công, trả từng dòng/số lượng hoặc toàn bộ; lý do được nhận là giao sai, thiếu phụ kiện, hư hỏng khi giao, lỗi sản phẩm, không đúng mô tả; không hỗ trợ đổi ý. Một request hoạt động mỗi đơn, từ chối không làm mất quyền gửi lại trong hạn.
- Q: Ảnh minh chứng lưu thế nào? → A: Từ 06/12/2026, upload lưu binary trong MongoDB, có kiểm tra nội dung/kích thước và phân quyền; lỗi nhìn thấy cần ảnh, lỗi không thể hiện qua ảnh được giải thích cho ADMIN kiểm tra.
- Q: Đúng mốc 168 giờ có còn gửi được? → A: Có; chỉ quá mốc mới hết hạn.
- Q: Trả hết đơn qua nhiều yêu cầu hợp lệ đều do lỗi cửa hàng có được hoàn phí giao ban đầu? → A: Có, hoàn phần phí còn lại một lần khi lượng cuối được chấp nhận.
- Q: Có phê duyệt cập nhật hiến chương để phản ánh COD và hủy/hoàn sau thanh toán? → A: Có; giữ 15+5 cho online, quyền và bất biến kho/thanh toán.

### Owner decision 2026-11-12 — D-02 VNPAY sandbox

- VNPAY sandbox dùng server-stamped `receivedAt` lúc IPN tới backend; không dùng `vnp_PayDate` hoặc browser Return URL cho cutoff. Chỉ IPN nhận strict `< paymentDueAt`, verified strict `< verificationEndsAt`, signed success đủ merchant/attempt/reference/amount/transaction, order/payment/reservations hợp lệ mới tự PAID trong transaction. Exact/late cutoff không tự PAID; IPN lặp một side effect. Chỉ áp dụng VNPAY sandbox, không đổi provider/method legacy.

### Owner decision 2026-11-12 — refund mới COD/VNPAY

- VNPAY Sandbox chỉ phục vụ thanh toán. Mọi refund mới COD/VNPAY được ADMIN chuyển bên ngoài rồi ghi nhận trong app với mã giao dịch và bằng chứng thành công. Không gửi refund VNPAY tự động mới. Giữ history RefundAttempt/event cũ; UNKNOWN/PENDING/SUBMITTING tiếp tục reserve hạn mức và chặn manual refund tới khi kết quả cũ được xác minh, không force-release/override. COD cũng cần transaction reference và evidence khi ghi nhận hoàn.

## User Scenarios & Testing

### User Story 1 — Checkout COD đến giao thành công (P1)

CUSTOMER xác nhận quote toàn giỏ và đặt COD. ADMIN xử lý, giao và xác nhận giao thành công cùng việc thu đủ tiền trong một thao tác.

**Independent Test**: Đặt một đơn COD qua API/browser, chuyển từng trạng thái hợp lệ và kiểm tra order, payment, reservation, phiếu xuất và lịch sử; lặp thao tác và thử hủy trước thu.

1. **Given** quote hợp lệ, **When** chọn COD và đặt, **Then** tạo một đơn CONFIRMED, giữ hàng, payment UNPAID và không có deadline online.
2. **Given** đơn COD đang SHIPPING với phiếu xuất hợp lệ, **When** ADMIN xác nhận giao thành công và thu đủ, **Then** order COMPLETED và payment PAID trong cùng giao dịch, ghi actor/time một lần.
3. **Given** đơn chưa thu, **When** hủy hoặc giao thất bại, **Then** không tạo nghĩa vụ hoàn; thao tác thu ở trạng thái sai bị từ chối.
4. **Given** thiếu cấu hình VNPAY, **When** chọn COD, **Then** COD vẫn hoạt động nếu các điều kiện khác hợp lệ.

### User Story 2 — Hủy đơn MoMo đã thanh toán trước bàn giao (P1; VNPAY history)

CUSTOMER sở hữu đơn MoMo đã PAID (hoặc VNPAY lịch sử PAID còn đủ record), chưa bàn giao vận chuyển, gửi yêu cầu hủy và hoàn toàn bộ cùng lý do; ADMIN duyệt hoặc từ chối.

**Independent Test**: Gửi request và cho ADMIN quyết định đồng thời với SHIPPING; kiểm tra order, giữ hàng và nghĩa vụ hoàn.

1. **Given** request đang chờ, **When** ADMIN bàn giao, **Then** backend chặn; việc gửi request không tự hủy/hoàn tiền.
2. **Given** request được duyệt, **When** xử lý thành công, **Then** order CANCELLED, hàng giữ giải phóng một lần và nghĩa vụ hoàn được ghi; không coi đã hoàn.
3. **Given** request bị từ chối, **When** ADMIN ghi lý do, **Then** khách thấy lý do và đơn được tiếp tục xử lý nếu còn hợp lệ.

### User Story 3 — Trả hàng sau giao và hoàn tiền (P1)

CUSTOMER với đơn COD/MoMo đã giao thành công và PAID (hoặc VNPAY history có record tương thích) chọn dòng/SKU, số lượng hoặc toàn bộ, cung cấp lý do/mô tả và ảnh hoặc giải thích; ADMIN quyết định từng dòng, nhận/kiểm tra trước khi xử lý hoàn.

**Independent Test**: Kiểm tra mốc 168 giờ, nhiều dòng, duyệt một phần, từ chối/gửi lại, nhận hàng, nhiều request và tổng hoàn; không tự nhập tồn bán được.

1. **Given** request được gửi tại đúng `deliveredAt + 168h`, **When** các điều kiện hợp lệ, **Then** được tiếp nhận và tiếp tục xử lý sau hạn; quá mốc hướng dẫn hỗ trợ/bảo hành.
2. **Given** đã trả/đang có request, **When** chọn số lượng, **Then** không vượt lượng đã giao trừ lượng đã chấp nhận và đang xử lý; mỗi đơn chỉ có một request hoạt động. Từ chối không mất quyền gửi lại trong hạn.
3. **Given** thiếu/hỏng bao bì lúc nhận, **When** kiểm tra, **Then** không tự từ chối chỉ vì bao bì; giữ hàng/phụ kiện/bao bì nếu còn là hướng dẫn.
4. **Given** ADMIN duyệt một phần, **When** khách xem request, **Then** thấy lượng/số tiền được duyệt; không hoàn trước nhận và kiểm tra. Hàng đạt điều kiện chỉ nhập tồn bán được qua nghiệp vụ kho; order vẫn COMPLETED.
5. **Given** toàn đơn lỗi cửa hàng được trả đủ qua một hay nhiều request, **When** lượng cuối được chấp nhận, **Then** hoàn phí giao ban đầu chưa hoàn một lần; trả một phần mặc định không hoàn phí giao trừ điều chỉnh hợp lệ có lý do.

### User Story 4 — MoMo Sandbox và VNPAY history (P2)

CUSTOMER đặt đơn MoMo Sandbox `captureWallet`; backend xác minh IPN độc lập với browser Return và xử lý thất bại, timeout/unknown, trùng, muộn. VNPAY checkout mới không còn; giao dịch VNPAY cũ vẫn tra cứu/đối soát/hoàn thủ công.

**Independent Test**: Contract fixtures kiểm tra MoMo signature, partnerCode, order/request identity, amount/result, expiry, replay và timeout recovery cùng attempt; sandbox thật chỉ kiểm tra khi official contract/cấu hình/IPN sẵn sàng. VNPAY fixtures chỉ bảo đảm compatibility dữ liệu cũ.

1. **Given** backend xác minh MoMo IPN thành công hợp lệ đúng hạn, **When** settlement commit, **Then** payment PAID, order CONFIRMED, hàng phân bổ một lần, không cần ADMIN xác nhận tay.
2. **Given** browser return báo thành công nhưng backend chưa xác minh, **When** khách xem đơn, **Then** không báo PAID.
3. **Given** thất bại xác định trước deadline, **When** retry, **Then** cùng MoMo method/order/attempt identity theo contract idempotency, không gia hạn deadline; timeout/unknown chỉ khôi phục cùng attempt và không tạo lần thu mới.
4. **Given** MoMo IPN lặp hoặc tiền về sau hạn/hủy, **When** xử lý, **Then** không nhân đôi hiệu ứng và không mở lại đơn; khoản tiền hợp lệ được lưu để ADMIN xử lý ngoại lệ.

### User Story 5 — CUSTOMER/ADMIN theo dõi và xử lý hoàn (P1)

Khách xem yêu cầu/lịch sử, ADMIN dùng mục Hoàn tiền hiện có để xét duyệt, nhận hàng và xử lý hoàn; STAFF không có quyền tài chính.

**Independent Test**: CUSTOMER khác, STAFF và guest thử API trực tiếp; ADMIN lọc/đổi trang, quyết định, ghi nhận hoàn hợp lệ và thử lặp.

1. **Given** request được duyệt nhưng chưa hoàn, **When** xem trạng thái, **Then** không hiển thị đã hoàn; trạng thái, lỗi và lý do từ chối rõ ràng.
2. **Given** COD được hoàn ngoài hệ thống, **When** ADMIN xác nhận sau chuyển thật, **Then** bằng chứng/tham chiếu, số tiền, actor/time được lưu và không được hoàn trùng.
3. **Given** VNPAY refund chưa được xác minh thành công hoặc timeout, **When** xem/retry, **Then** không tính đã hoàn và kiểm tra kết quả cùng attempt trước khi retry; khi API refund chưa sẵn sàng, quy trình thủ công được nêu minh bạch.

### Edge Cases

- COD và MoMo thiếu shipping config hoặc quote cũ; COD độc lập cấu hình MoMo. Payment, cancellation, fulfillment và request/approval đồng thời phải có một kết quả nhất quán. VNPAY history lookup/manual reconciliation vẫn đọc được.
- Callback signature/merchant/reference/amount/status sai, duplicate, thiếu thời điểm tiền thực nhận đáng tin, hết verification window hoặc order đã hủy.
- Đơn SHIPPING hướng dẫn liên hệ; đơn COMPLETED/PAID quá hạn hướng dẫn hỗ trợ/bảo hành. Chỉ nhận các lý do đã chốt; số lượng theo đơn vị bán của bộ, không tách linh kiện.
- Lỗi nhìn thấy cần ảnh; lỗi không thể hiện qua ảnh cần giải thích. Ảnh sai loại/quá lớn, không có quyền, orphan hoặc tải thất bại không làm request thành công giả.
- Refund amount/quantity/fee qua nhiều request, duplicate reference, stale version, nhiều ADMIN thao tác đồng thời và provider refund chưa rõ; không vượt đã thu hoặc hoàn trùng.

## Requirements

### Functional Requirements

- **FR-001**: Checkout mới MUST chỉ hiển thị COD và MoMo Sandbox `captureWallet`, backend xác định capability riêng; thiếu MoMo MUST NOT chặn COD. VNPAY checkout mới bị tắt; dữ liệu VNPAY đã lưu và thao tác tra cứu/đối soát/hoàn thủ công MUST được bảo toàn, không diễn giải lại thành MoMo.
- **FR-002**: CUSTOMER đăng nhập xác nhận toàn giỏ và quote backend; giá/tồn/phí được kiểm tra lại, quote cũ cần xác nhận lại, không tạo kết quả một phần. Idempotency key cùng nội dung không tạo thêm order/hold.
- **FR-003**: COD placement MUST atomically tạo CONFIRMED, payment UNPAID, reservation hợp lệ và clear cart; COD không có deadline online và không bị expiry online hủy.
- **FR-004**: COD fulfillment dùng luồng kho hiện có; ADMIN chỉ xác nhận giao thành công và thu đủ khi SHIPPING đủ điều kiện, ghi PAID/COMPLETED/actor/time nguyên tử; replay không tạo lần thu/xuất thứ hai. COD chưa thu hủy/giao thất bại không tạo refund.
- **FR-005**: MoMo Sandbox `captureWallet` MUST được xác minh ở backend theo official contract: signature, partnerCode, orderId/requestId, amount, transaction identity và success result. Browser Return URL không phải bằng chứng PAID. VNPAY không tạo checkout mới; legacy events vẫn đọc được.
- **FR-006**: MoMo online MUST giữ `paymentDueAt = createdAt + 15 phút`, `verificationEndsAt = paymentDueAt + 5 phút`; giữ hàng trong grace, không thu/retry từ paymentDueAt. Theo owner decision 2026-11-13, chỉ IPN hợp lệ đã ký và match được server nhận strict `< paymentDueAt` và verify strict `< verificationEndsAt` mới được settlement; `receivedAt` là server ingress time trước parse/session, provider `responseTime` chỉ audit. IPN đến tại/sau payment cutoff vào reconciliation. Browser Return và status query MUST NOT settlement. Order/payment/reservations vẫn phải hợp lệ và commit nguyên tử. VNPAY history giữ policy record riêng.
- **FR-007**: Retry cùng phương thức trước hạn chỉ sau thất bại xác định. MoMo timeout/pending/unknown phải khôi phục cùng attempt; query dùng requestId riêng, giữ nguyên provider `orderId` của lần thanh toán. Query/Return chỉ recovery/display, không PAID. Không tạo order/charge attempt mới khi kết quả chưa rõ. Nếu official idempotency contract cho phép retransmit create, chỉ retransmit exact original payload và requestId; nếu không thì query, không gửi lại create. Callback trùng không nhân hiệu ứng; tiền muộn/sau hủy được lưu ngoại lệ, không reopen/re-reserve.
- **FR-008**: CUSTOMER sở hữu MoMo PAID (hoặc VNPAY PAID đã lưu) chưa bàn giao được yêu cầu hủy và hoàn toàn đơn với lý do. Request chờ chặn bàn giao; ADMIN duyệt mới hủy/release/tạo nghĩa vụ hoàn nguyên tử hoặc từ chối có lý do.
- **FR-009**: CUSTOMER sở hữu đơn COD/MoMo COMPLETED và PAID được yêu cầu trả từng dòng/số lượng hoặc toàn bộ tại `[deliveredAt, deliveredAt + 168h]` bao gồm hai đầu; workflow VNPAY history được bảo toàn. Gửi đúng hạn vẫn xử lý sau hạn. Quá hạn hướng dẫn hỗ trợ/bảo hành.
- **FR-010**: Lý do được tiếp nhận là giao sai, thiếu phụ kiện, hư hỏng khi giao, lỗi sản phẩm, không đúng mô tả; không hỗ trợ đổi ý. Mỗi dòng có lý do/mô tả; lỗi nhìn thấy cần ảnh, lỗi không thể hiện qua ảnh cần giải thích. Không tự từ chối chỉ vì bao bì thiếu/hỏng khi nhận.
- **FR-011**: Mỗi đơn có tối đa một request hoạt động; backend đọc lượng còn đủ điều kiện theo từng dòng bằng lượng đã giao trừ lượng đã chấp nhận trên các request hoàn tất và lượng đang được giữ trên request hoạt động, mỗi request chỉ tính một lần. CUSTOMER chỉ chọn dòng còn lượng và không gửi vượt hạn mức. Hàng bộ theo đơn vị bán; từ chối không làm mất quyền gửi lại trong hạn.
- **FR-012**: ADMIN duyệt/từ chối từng dòng/số lượng và ghi lý do; sau duyệt hướng dẫn gửi hàng, xác nhận nhận/kiểm tra tài chính và lưu lượng accepted để tính obligation. Quyết định hoàn tiền không phụ thuộc khả năng bán lại. ADMIN/STAFF xử lý hàng trả trong workspace Kho riêng, ghi thực nhận/bán được/không bán được/ghi chú; chỉ lượng bán được được ghi tăng tồn bằng movement/phiếu nhập atomically. All-unsellable result vẫn lưu nhưng không tạo phiếu nhập không dòng; xử lý kho idempotent, race-safe và độc lập request/refund state. Order đã giao vẫn COMPLETED.
- **FR-012a**: API/customer financial summary MUST tính khoản cần hoàn/đã hoàn/còn lại từ RefundCase và ReturnRefundObligation theo strong linkage/event identity, không cộng trùng transfer; thiếu hoặc mâu thuẫn dữ liệu không được hiển thị thành 0. Tiền đã thu và khoản hoàn là hai tổng riêng.
- **FR-013**: Hoàn theo snapshot giá thực trả và giảm giá phân bổ nếu có, số nguyên VND; toàn bộ các lần không vượt khoản đã thu và không hoàn trùng dòng/phí. Trả một phần mặc định không hoàn phí giao, ADMIN điều chỉnh trong giới hạn và ghi lý do. Trả hết đơn do lỗi cửa hàng hoàn phí giao ban đầu một lần, kể cả qua nhiều request. Cửa hàng chịu phí trả hàng theo chính sách đã chốt.
- **FR-014**: Tách status order, payment, request, refund attempt/transfer; chỉ ghi đã hoàn sau khi ADMIN xác nhận đã hoàn bên ngoài và cung cấp chứng từ. Chọn phương thức refund riêng (`BANK_TRANSFER|CASH`); bank transfer cần mã giao dịch, cash được cấp mã phiếu duy nhất từ server. Cả hai lưu 1–5 ảnh chứng từ private, amount, optional note, actor/time; thao tác không chuyển tiền. Refund mới COD/MoMo do ADMIN chuyển ngoài ứng dụng; cấm gọi MoMo refund API. VNPAY checkout/refund send mới bị tắt, nhưng VNPAY history và manual handling giữ nguyên. Attempt VNPAY UNKNOWN/PENDING/SUBMITTING lịch sử giữ cap/chặn hoàn trùng đến khi được xác minh, không force-release. Giới hạn amount tổng Payment/order và chống lặp xuyên ledger.
- **FR-015**: CUSTOMER theo dõi trạng thái/lịch sử và lý do từ chối/lỗi; SHIPPING hướng dẫn liên hệ, không tạo refund tức thời. ADMIN workspace Hoàn tiền dùng bảng/phân trang, mã request/order, khách, loại, tiền, status, ngày; filter draft tới submit, page dùng applied URL state.
- **FR-016**: Backend MUST kiểm tra active session, CUSTOMER ownership, CSRF, ADMIN-only quyết định/nhận hàng/refund; STAFF không xử lý tài chính. Ảnh minh chứng lưu binary trong MongoDB, kiểm tra nội dung/kích thước và phân quyền đọc qua API riêng tư.
- **FR-017**: Request/cancel/settlement/fulfillment/refund/restock cạnh tranh qua điều kiện trạng thái và transaction; retry/replay idempotent. Không trừ kho hai lần, không tự restock/reopen, không mất receipt hoặc ghi hoàn giả.
- **FR-018**: Không reset database hoặc xóa lịch sử; migration/read paths tương thích deadline/order/payment/receipt/refund cũ, không backfill hạn mới hoặc làm mất khả năng xử lý cần thiết.
- **FR-019**: UI dùng navigation/layout hiện có, trạng thái lỗi/loading/empty rõ ràng, responsive, keyboard/focus; secret cấu hình ngoài Git. Không dùng fixture/simulator làm bằng chứng MoMo Sandbox hay tiền thật.

### Key Entities

- **Order và reservation**: snapshot và trạng thái xử lý/giữ hàng độc lập payment.
- **Payment, attempt và provider event**: phương thức, số đã thu, kết quả từng lần thử và bằng chứng xác minh.
- **Yêu cầu khách**: loại hủy hoặc trả, dòng/số lượng, lý do, minh chứng, quyết định và lịch sử.
- **Refund obligation và transfer/attempt**: số cần hoàn, đã hoàn, còn lại và bằng chứng từng khoản, độc lập order/request.
- **Ảnh minh chứng**: tệp local có chủ sở hữu và quyền truy cập; không là bằng chứng chuyển tiền.

## Success Criteria

### Measurable Outcomes

- **SC-001**: 100% đơn COD đủ điều kiện trong bộ kiểm thử hoàn tất một lần thu, một lần xuất, không deadline online; thất bại rollback toàn bộ.
- **SC-002**: Mọi MoMo IPN giả/sai/lặp và tiền muộn trong bộ kiểm thử không gây xác nhận hoặc tác động kho trùng; browser Return một mình không thể báo PAID. VNPAY history vẫn đọc/đối soát được nhưng không có checkout mới.
- **SC-003**: Mọi request được kiểm tra ownership, thời hạn, trạng thái, lượng và giới hạn một request hoạt động; đúng mốc 168h được nhận, sau mốc bị từ chối.
- **SC-004**: Mọi tình huống hoàn nhiều dòng/nhiều request trong bộ kiểm thử không vượt tiền thu hoặc hoàn trùng phí/dòng; chưa nhận/kiểm tra không báo hoàn.
- **SC-005**: CUSTOMER/ADMIN thao tác đúng quyền qua direct/reload/Back/Forward trên 360px và desktop; STAFF/khách khác bị từ chối tại backend.
- **SC-006**: Dữ liệu cũ giữ nguyên và đọc được; provider sandbox chỉ được báo thành công sau kiểm tra thật tách biệt fixture.

## Assumptions

- Quyết định áp dụng cho checkout mới; các order và payment cũ tiếp tục được xử lý theo policy lưu cùng bản ghi. 009 tạm dừng.
- Dữ liệu và giá tiền authoritative từ backend; không thêm giảm giá/khuyến mãi mới. Nếu snapshot cũ có giảm giá, dùng phân bổ đã lưu; không tự tạo giá hiện tại thay snapshot.
- Thiếu MoMo Sandbox credentials hoặc IPN HTTPS registration chỉ chặn provider acceptance, không chặn COD hay return workflow độc lập. MoMo Developer create/IPN/query pages trả HTTP 403 trong lần kiểm tra 2026-11-13; canonical wire fields/query-response semantics vẫn cần xác minh. Owner đã chốt server-receivedAt policy riêng cho MoMo; không áp VNPAY's old history rule như policy source.
