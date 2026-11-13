# Luồng xử lý và các tình huống biên

Các mục dưới đây đề xuất cách triển khai các yêu cầu đã xác nhận. Tên trường, trạng thái nội bộ bổ sung, cách khóa dữ liệu và ranh giới thời gian là thiết kế đề xuất, cần được ghi nhận trong bước lập kế hoạch. Chúng không phải toàn bộ nội dung đã được chủ dự án phê duyệt.

## 1 Tạo đơn, payment deadline và verification window

Yêu cầu liên quan: R-03, R-05, R-07, R-11.

1. Backend xác định người mua và kiểm tra dữ liệu người nhận, địa chỉ, biến thể và số lượng.
2. Đọc sản phẩm và biến thể hiện tại, kiểm tra hoạt động, SKU, giá và số lượng có thể bán.
3. Tra locality stable ID, base fee đang phục vụ và active transport group được gán cho từng SKU. Thiếu/unserved locality, group thiếu hoặc inactive thì chặn toàn bộ cart; không bỏ dòng hoặc mặc định 0.
4. Tính tiền hàng và `shippingFee = baseFee(locality) + Σ(quantity per SKU line × per-unit surcharge of assigned group)`. Phí nền chỉ cộng một lần/order; phụ phí tính từng unit, kể cả các SKU cùng group, và group surcharge dùng chung giữa locality. Nếu giá, thành phần fee, assignment hoặc trạng thái đổi so với quote, trả breakdown mới và yêu cầu CUSTOMER xác nhận lại.
5. Giữ toàn bộ số lượng của đơn, tạo đơn cùng snapshot tên/SKU/giá/fee/group/địa chỉ và thời điểm hết hạn theo một đơn vị xử lý nhất quán.
6. Khi có payment handoff thật ở feature payment tiếp theo, order khởi tạo `PENDING_PAYMENT`, `paymentDueAt = createdAt + 15 phút` và `verificationEndsAt = paymentDueAt + 5 phút` chính xác theo D-01. Tính và lưu hai timestamp một lần khi tạo order; không đọc lại config để đổi deadline cũ. Feature 007 không bật customer-facing order creation trước khi handoff đó có.
7. Payment feature chuẩn bị giao dịch thật hoặc hướng dẫn chuyển khoản; không tạo order chờ tiền hay báo thành công giả trong 007.

Đề xuất dùng cơ chế chống tạo đơn trùng khi người dùng nhấp nút nhiều lần hoặc mạng gửi lại yêu cầu. Không tạo hai đơn, hai lần giữ hàng hoặc hai khoản thu chỉ vì cùng một thao tác bị gửi lại.

Nếu một SKU thiếu hàng, không được để lại đơn dở hoặc phần giữ của các SKU khác. Cơ chế bảo đảm nguyên tử trên MongoDB phải được thiết kế, xác minh theo môi trường chạy và kiểm tra cạnh tranh trước khi coi checkout là hoàn thành.

## 2 Phân biệt tồn thực tế và lượng giữ

Yêu cầu liên quan: R-03 và R-07.

Đề xuất mô hình khái niệm:

- onHand: hàng thực tế còn trong kho.
- reserved: hàng đã dành cho các đơn còn hiệu lực nhưng chưa xuất.
- available = onHand - reserved: hàng có thể bán cho đơn mới.

Bất biến đề xuất: 0 <= reserved <= onHand và available >= 0.

| Sự kiện | onHand | reserved | available |
|---|---:|---:|---:|
| Ban đầu có 10 sản phẩm | 10 | 0 | 10 |
| Tạo đơn giữ 2 | 10 | 2 | 8 |
| Đơn được thanh toán đúng hạn | 10 | 2 | 8 |
| Xuất 2 cho chính đơn đó | 8 | 0 | 8 |

Khi thanh toán thành công, việc dành hàng chuyển từ giữ có hạn sang dành cho đơn đã xác nhận; hàng vẫn không được bán cho đơn khác. Không áp dụng tác vụ hết hạn cho đơn đã xác nhận.

Nhánh khác: nếu đơn chờ giữ 2 bị hủy hoặc hết hạn trước khi xuất, onHand vẫn là 10, reserved về 0, available về 10. Giải phóng giữ hàng không phải nhập thêm hàng.

Mỗi lần giải phóng hoặc chuyển giữ thành xuất phải kiểm tra trạng thái hiện tại của bản ghi liên quan và chỉ thực hiện một lần. Phiếu xuất ngoài đơn, nếu được hỗ trợ, không được lấy phần hàng đang dành cho đơn khác.

Đề xuất phiên bản đầu xuất toàn bộ đơn một lần. Giao hoặc xuất từng phần chưa được yêu cầu.

## 3 Xác nhận thanh toán trong hạn

Yêu cầu liên quan: R-06 và R-07.

- MoMo: dùng IPN hợp lệ được server nhận trước hạn và verify trong grace; provider `responseTime` chỉ audit. Chuyển hướng trên trình duyệt/query status không phải bằng chứng settlement.
- Chuyển khoản: người được phân quyền đối chiếu giao dịch thực tế, mã đơn và số tiền. Nút khách bấm báo đã chuyển hoặc ảnh chụp riêng lẻ không tự đổi đơn sang đã thanh toán.
- Chỉ xác nhận nếu receipt có timestamp eligibility theo provider policy `< paymentDueAt`, `verifiedAt < verificationEndsAt`, matching/reconciliation hợp lệ, order chưa hủy/còn hợp lệ và mọi reservation khớp; cập nhật tài chính, order và reservation nguyên tử. Owner decision 2026-11-13 cho MoMo: `receivedAt` là server ingress time của valid signed+matching IPN, chụp trước session/body parsing; verify phải hoàn tất strict trước `verificationEndsAt`.
- VNPAY history D-02 vẫn dùng server-stamped IPN `receivedAt`, không dùng `vnp_PayDate`/Return URL. MoMo nay có policy riêng server-receivedAt; provider `responseTime` chỉ audit, không áp làm cutoff. Cả hai đều không cho receipt đến tại/sau paymentDueAt tự PAID.
- Nếu đủ điều kiện: ghi nhận thanh toán thành công và chuyển đơn CONFIRMED; giữ phần hàng dành cho đơn.
- Nếu kết quả đã xử lý, trả lại kết quả nhất quán; không giữ thêm, trừ thêm hoặc ghi nhận doanh thu hai lần.

Lưu riêng `receivedAt` (server ingress time của callback, khi owner policy cho phép dùng), `notificationReceivedAt` và `verifiedAt` (sau signature + binding verification); không backdate và không dùng timestamp từ frontend/customer. VNPAY history và MoMo Sandbox dùng provenance `SERVER_IPN_RECEIVED` theo owner policy riêng của từng provider. MoMo `responseTime` chỉ audit.

## 4 Hết hạn và kết quả đến sát hạn

Yêu cầu liên quan: R-07 và R-08.

Theo D-01/D-02, dùng hai mốc backend: receipt eligibility `< paymentDueAt`; quyết định xác minh phải hoàn tất `< verificationEndsAt`. Với MoMo, chỉ valid signed+matching IPN có server ingress `receivedAt` trước cutoff mới có thể settlement; provider `responseTime` không dùng. VNPAY lịch sử dùng server-stamped IPN `receivedAt`; không dùng `vnp_PayDate` hoặc Return URL. Tại đúng `paymentDueAt`, IPN không đủ điều kiện xác nhận order; tại đúng `verificationEndsAt`, order chưa xác nhận hết hiệu lực.

- Tác vụ nền xử lý các đơn còn chờ đã hết hạn.
- Mọi thao tác xác nhận hoặc cập nhật đơn cũng kiểm tra thời hạn; không phụ thuộc hoàn toàn vào lịch chạy tác vụ nền.
- Trong grace sau paymentDueAt, tiếp tục giữ hàng để xác minh khoản đã nhận đúng hạn; không cho charge attempt/retry/đổi phương thức mới.
- Tại `now >= verificationEndsAt`, nếu đơn chưa xác nhận: hủy, lưu lý do hết hạn, giải phóng lượng giữ một lần.
- Nếu đơn đã được xác nhận hợp lệ: tác vụ nền không được hủy hoặc trả lại lượng dành cho đơn.
- Nếu tiền đến từ `paymentDueAt` trở đi, hoặc được xác minh tại/sau `verificationEndsAt`, dùng quy trình mục 5 kể cả khi expiry worker chưa kịp chạy và order vẫn hiển thị PENDING_PAYMENT.
- Ghi nhận kết quả thanh toán, hủy đơn và cập nhật giữ hàng phải có điều kiện chuyển trạng thái để một cuộc đua không vừa xác nhận vừa giải phóng hàng.

Ví dụ: order tạo 12:00:00, paymentDueAt là 12:15:00, verificationEndsAt là 12:20:00 chính xác. Khoản nhận lúc 12:14:59 và xác minh lúc 12:19:59 có thể đủ điều kiện nếu mọi điều kiện khác đạt. Nhận lúc 12:15:00 hoặc xác minh lúc 12:20:00 không xác nhận order. Không quyết định hạn bằng đồng hồ máy khách.

Không kéo dài hai mốc chỉ vì retry, reload, restart, handoff lỗi hoặc khách báo đã chuyển tiền.

## 5 Có tiền sau khi đơn bị hủy

Yêu cầu liên quan: R-08; đối với hủy chủ động xem thêm R-09.

Quyết định đã chốt: IPN MoMo hợp lệ do server nhận từ paymentDueAt trở đi không tự xác nhận order và được đưa ADMIN đối soát/hoàn thủ công, bất kể provider `responseTime`. Nếu IPN đến trong grace, order vẫn chờ xác minh tới verificationEndsAt trong khi giữ hàng. Tại/sau verificationEndsAt, order chưa PAID bị hủy; tiền nhận/kiểm chứng muộn giữ CANCELLED và không mở lại/giữ hàng lại.

**Owner decisions — 2026-11-02, feature 008:** chỉ ADMIN tạo/xử lý refund case và xác nhận tiền hoàn thực tế. Callback/feed có thể ghi khoản tiền và đưa vào hàng đợi đối soát nhưng không tự tạo refund case hoặc xác nhận REFUNDED. ADMIN được cộng thủ công receipt đã xác minh để xác nhận PAID khi tổng đúng amount due trong deadline gốc; khoản nhận thừa có thể được xác nhận PAID và theo dõi hoàn thủ công phần dư. Bank feed provider cụ thể còn chờ plan research.

Đề xuất mô hình hóa:

| Thành phần | Nội dung phải thể hiện |
|---|---|
| Order | Vẫn CANCELLED, giữ lý do và thời điểm hủy. |
| Giao dịch thanh toán | Đã xác minh có tiền thật; lưu mã giao dịch, phương thức, số tiền, thời điểm và lịch sử. |
| Hồ sơ hoàn tiền | Theo dõi khoản cần đối soát/hoàn, người xử lý, bằng chứng và kết quả. |
| Kho | Không tự đặt giữ lại và không xuất hàng cho đơn cũ. |

Nếu một bản ghi giao dịch trước đó được coi EXPIRED rồi có chứng cứ xác minh đã thu tiền, cần lưu sự kiện xác minh mới và thực tế tiền đã nhận. Không được giữ thông tin sai rằng chưa nhận tiền chỉ để bảo toàn một trạng thái cũ. Việc chuyển trạng thái thanh toán không kéo đơn từ CANCELLED về CONFIRMED.

Trạng thái nội bộ của hồ sơ hoàn tiền có thể là PENDING_REVIEW và REFUNDED. Đây là tên đề xuất, tách khỏi 6 trạng thái Payment của tài liệu gốc. Chỉ ADMIN xác nhận REFUNDED sau khi tiền đã hoàn thực sự.

Mỗi giao dịch thu tiền cần được ghi nhận/deduplicate riêng. Theo owner decision feature 008, receipt ngoại lệ vào ADMIN reconciliation; chỉ ADMIN chủ động tạo hồ sơ hoàn sau khi review. Receipt có thể được ADMIN cộng thủ công theo PD-05, nhưng phải giữ từng giao dịch riêng. Khoản dư của order đã được xác nhận paid được hoàn thủ công; chỉ khi toàn bộ khoản dư thực sự được hoàn và ADMIN xác nhận mới hiển thị hoàn tất. Không mặc định cardinality một refund case/payment hoặc một refund case/order khi có nhiều giao dịch thực nhận; xác định schema tương ứng trong plan.

Khoản tiền nhận sau khi khách chủ động hủy có cùng rủi ro về dữ liệu. Owner decision feature 008 yêu cầu lưu receipt và đưa ADMIN đối soát, giữ order CANCELLED và không tái giữ hàng; việc ghi nhận receipt không tự tạo refund case hoặc đánh dấu đã hoàn.

## 6 Khách yêu cầu hủy

Yêu cầu liên quan: R-09.

1. Kiểm tra khách sở hữu đơn.
2. Kiểm tra đơn còn chờ và chưa có settlement PAID commit. Theo D-03 clarification ngày 2026-11-02, attempt `PENDING`/`UNKNOWN` chưa phải thanh toán đã xác nhận và không chặn CUSTOMER hủy.
3. Cập nhật hủy có điều kiện, lưu lịch sử, giải phóng giữ hàng một lần.
4. Nếu đã PAID, từ chối hủy.
5. Nếu xác nhận trả tiền thắng cuộc đua trước, yêu cầu hủy bị từ chối.
6. Nếu hủy thắng trước kể cả khi attempt `PENDING`/`UNKNOWN`, release giữ một lần; receipt được xác minh sau đó không phục hồi order hoặc reservation và được đưa ADMIN đối soát theo mục 5.

Đơn CANCELLED không được tự mở lại. Muốn mua tiếp thì khách thực hiện đơn mới với giá, phí và tồn hiện tại.

## 7 Xử lý và giao đơn

Yêu cầu liên quan: R-03 và R-10.

| Chuyển trạng thái | Điều kiện nghiệp vụ |
|---|---|
| PENDING_PAYMENT → CONFIRMED | Thanh toán được xác minh đúng hạn, đơn còn hiệu lực. |
| PENDING_PAYMENT → CANCELLED | Hết hạn hoặc khách hủy hợp lệ. |
| CONFIRMED → PROCESSING | ADMIN bắt đầu chuẩn bị trong Admin order workspace 007; STAFF không có order access trong feature này. |
| PROCESSING → SHIPPING | Chỉ order đã payment-confirmed và mọi reservation ALLOCATED mới đủ điều kiện. ADMIN xác nhận; trong cùng transaction ghi order-linked issue, consume reservation, giảm `onHand`/`reserved`, ghi movement và đổi status theo D-06. |
| SHIPPING → COMPLETED | ADMIN xác nhận đã giao xong. |

**Owner decision — 2026-10-27 (feature 007)**: ADMIN-only order access; ADMIN xác nhận SHIPPING và COMPLETED. Nếu giao thất bại, order giữ SHIPPING để ADMIN follow up; không tự hủy đơn, giải phóng/điều chỉnh tồn hoặc hoàn tiền.

**Owner decision — 2026-10-28, D-06**: Chỉ order đang PROCESSING theo luồng payment-confirmed và có reservation ALLOCATED đúng cho mọi dòng đủ điều kiện chuyển SHIPPING. Khi ADMIN xác nhận, một transaction duy nhất CAS-update order status/version, tạo/ghi sổ phiếu xuất liên kết toàn đơn, consume reservation, giảm `onHand` và `reserved` cùng quantity từng order line, và ghi movement duy nhất. Pending, cancelled, expired-unpaid, status khác PROCESSING hoặc thiếu/mismatched/non-ALLOCATED reservation bị từ chối không có ghi kho. Mọi line phải thành công hoặc rollback cả issue, movement, reservation, balance và status. Retry order SHIPPING đã có issue POSTED trả kết quả đã commit; không xuất lần hai. Hai deadline D-01 chỉ áp dụng khi order còn chưa xác nhận thanh toán, không áp dụng lại sau payment-confirmed. Đây là đường xuất order-linked riêng, không dùng guard phiếu xuất độc lập vốn chỉ xuất từ available và giữ nguyên `reserved`.

Chi tiết ADMIN follow-up, retry, hàng trả về và xử lý giao thất bại tiếp theo chưa được chốt; không tự thêm workflow hoặc đồng nhất các trường hợp này với hoàn tiền do xác minh thanh toán sau hạn. Khi giao thất bại, reservation đã được tiêu thụ tại bước SHIPPING; không tự đảo phiếu, nhập lại hoặc điều chỉnh tồn.

## 8 Phí theo tỉnh hoặc thành phố

Yêu cầu liên quan: R-05 và R-11.

**Owner decision — 2026-10-27 (feature 007)**: ADMIN quản lý hai phần độc lập trong database tại `/admin/shipping`: locality base fee/service status và transport groups; STAFF/CUSTOMER không sửa. Mỗi locality tối đa một base-fee configuration; mỗi group có unique code, mô tả, non-negative integer VND surcharge per unit và active state. Zero chỉ miễn phí khi cấu hình rõ; group được gán từng SKU; SKU cũ không tự gán group. Phí checkout là `baseFee(locality) + Σ(quantity per SKU line × per-unit surcharge of assigned group)`. Base fee chỉ tính một lần; phụ phí tính theo toàn bộ quantity trong từng SKU line; group surcharge dùng chung giữa locality. Thiếu/unserved rate hoặc SKU thiếu/inactive group chặn toàn bộ cart. Cấu hình ghi actor/time và thay đổi về sau không sửa snapshot order. Không thêm free-shipping threshold, cap, cân nặng/thể tích/khoảng cách, chia kiện, multi-warehouse hoặc carrier logic.

Danh mục tỉnh/thành tách riêng khỏi base rate và service status. Checkout chọn stable ID trong catalogue đã xác minh; backend lấy base fee/group assignment/surcharge từ database, không nhận tên tự do hoặc phí/group từ frontend làm authority. Source/version catalogue phải được kiểm chứng trong plan; không hardcode hay đoán mã địa phương.

Bảng phí thực tế chưa được cung cấp nhưng không chặn spec/plan; không có rate nghĩa locality unavailable cho đến khi ADMIN cấu hình. Seed demo nếu cần là luồng riêng với dữ liệu được gắn nhãn demo, không chèn bảng phí giả vào application logic hoặc tự ghi vào `furniture_dev`.
