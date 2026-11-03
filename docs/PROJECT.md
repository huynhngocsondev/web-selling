# Bối cảnh dự án website bán nội thất

Cập nhật ngày 2 tháng 11 năm 2026.

Dự án là website bán nội thất phục vụ đồ án và portfolio xin việc. Chủ dự án dùng OpenCode với mô hình GPT để hỗ trợ phát triển. Mục tiêu là có mã nguồn mà người làm đồ án hiểu, kiểm tra và giải thích được.

## Nguồn yêu cầu

- Tài liệu do chủ dự án cung cấp: TLCN_NghiepVu.docx, gồm 8 mục nghiệp vụ.
- Các câu trả lời bổ sung của chủ dự án trong cuộc trao đổi ngày 12 tháng 10 năm 2026.
- Các đề xuất thiết kế trong WORKFLOWS.md được ghi nhãn riêng; chúng không phải nội dung nguyên văn của tài liệu nguồn.

## Công nghệ và phạm vi đã xác nhận

- ReactJS, NodeJS, MongoDB.
- Ba vai trò: CUSTOMER, STAFF, ADMIN.
- Sản phẩm nội thất có biến thể; SKU duy nhất trên toàn hệ thống.
- Giá bán và tồn kho theo biến thể.
- Nhập kho, xuất kho và lịch sử biến động kho.
- Giỏ hàng, checkout, đơn hàng, thanh toán, phân quyền và thống kê cơ bản.
- Hai phương thức thanh toán: MoMo và chuyển khoản ngân hàng.
- Chuyển khoản ngân hàng có thể được nhân viên hoặc quản trị viên xác nhận thủ công theo quyền được cấp.
- Backend kiểm tra dữ liệu, lấy giá chính thức và tính tổng tiền.

## Quyết định bổ sung đã được chủ dự án chốt

| Mã | Quyết định |
|---|---|
| D-01 | `paymentDueAt = createdAt + 15 phút` là hạn khách hoàn tất thanh toán. `verificationEndsAt = paymentDueAt + 5 phút` là mốc kết thúc cố định để hệ thống xác minh; grace luôn đúng 5 phút, không cấu hình theo order. Lưu cả hai deadline khi tạo order; thay đổi cấu hình tương lai không tính lại deadline đã lưu. Trong grace vẫn giữ hàng; từ paymentDueAt không tạo charge attempt/retry/đổi phương thức. Hai mốc không được gia hạn bởi retry/reload/restart/handoff lỗi. Tại `now >= verificationEndsAt`, order chưa xác nhận phải hủy và giải phóng giữ đúng một lần; order đã xác nhận hợp lệ không bị expiry worker hủy. |
| D-02 | Chỉ xác nhận order nếu order còn hợp lệ/chưa hủy, receipt đáp ứng matching/reconciliation, thời điểm thanh toán thực nhận đáng tin cậy `< paymentDueAt`, quyết định xác minh `< verificationEndsAt`, reservation còn hợp lệ và các cập nhật thực hiện nguyên tử. Tiền thực nhận từ paymentDueAt trở đi không tự xác nhận mà vào đối soát/hoàn thủ công. Tiền xác minh sau khi order đã hủy/hết verification window giữ order CANCELLED, không mở lại/giữ hàng lại và được đối soát/hoàn thủ công. |
| D-03 | Khách hàng chỉ được yêu cầu hủy khi chưa thanh toán. Payment attempt `PENDING`/`UNKNOWN` chưa phải thanh toán đã xác nhận và không tự chặn yêu cầu hủy: CUSTOMER được hủy khi chưa có settlement PAID commit. Cancellation và verification phải cạnh tranh bằng trạng thái có điều kiện; nếu hủy thắng, giải phóng giữ đúng một lần, order giữ CANCELLED và receipt được xác minh sau đó vào ADMIN đối soát/hoàn theo D-02, không mở lại/giữ hàng. Nếu PAID thắng trước thì từ chối hủy. |
| D-04 | Phí giao hàng tính theo tỉnh hoặc thành phố. Chưa có bảng mức phí cụ thể. |
| D-05 | Phí giao hàng gồm phí nền theo tỉnh/thành, cộng đúng một lần mỗi đơn, và phụ phí mỗi đơn vị theo nhóm vận chuyển của từng SKU, nhân với số lượng từng dòng. Phụ phí nhóm dùng chung giữa các tỉnh/thành; không bổ sung cách tính theo trọng lượng/khoảng cách, miễn phí theo ngưỡng, fee cap, chia kiện, nhiều kho hoặc carrier integration. |
| D-06 | Chỉ order đủ điều kiện ở PROCESSING, có xác nhận thanh toán hợp lệ và mọi reservation ALLOCATED mới được ADMIN chuyển SHIPPING. Trong cùng transaction tạo/ghi sổ phiếu xuất liên kết toàn đơn, consume reservation, giảm `onHand`/`reserved` cùng quantity từng dòng, ghi movement và đổi status đúng một lần; lỗi một dòng rollback toàn bộ. Retry SHIPPING đã commit không xuất lần hai. Hai deadline D-01 chỉ áp dụng khi order chưa được xác nhận thanh toán hợp lệ; không tự đảo tồn nếu giao thất bại. |

## Quyết định riêng cho feature `008-payment-integration`

Các quyết định PD-01–PD-05 được chủ dự án chốt ngày 2 tháng 11 năm 2026; PD-06 được chấp thuận ngày 3 tháng 11 năm 2026. Đây là quyết định payment-specific, không thay đổi D-01–D-06.

| Mã | Quyết định |
|---|---|
| 008-PD-01 | MoMo dùng sandbox trước; tích hợp production không thuộc feature 008. |
| 008-PD-02 | Chỉ ADMIN được xác nhận chuyển khoản, tạo/xử lý hồ sơ đối soát-hoàn và xác nhận tiền hoàn đã thực sự chuyển. |
| 008-PD-03 | Chỉ một giao dịch từ bank feed đáng tin cậy, có memo/mã đơn khớp và số tiền chính xác mới được tự xác nhận. Thiếu/thừa tiền, sai/thiếu memo hoặc nhiều khoản cho cùng order không tự PAID và phải được ADMIN đối soát. |
| 008-PD-04 | Retry chỉ cùng phương thức, không đổi phương thức trên cùng order; charge attempt mới chỉ được bắt đầu trước paymentDueAt và sau khi thất bại trước được xác minh dứt điểm. Kết quả chưa rõ chặn charge retry mới. Retry không gia hạn paymentDueAt hoặc verificationEndsAt. Từ paymentDueAt trở đi chỉ query/nhận callback/feed/đối soát, không thu tiền mới. |
| 008-PD-05 | Với receipt ngoại lệ, ADMIN có thể cộng thủ công các receipt riêng đã xác minh và có paidAt/receivedAt đáng tin cậy `< paymentDueAt`; tổng tiền có thể được xác nhận trước `verificationEndsAt`. Nếu tổng bằng amount due thì ADMIN xác nhận PAID. Nếu tổng lớn hơn, ADMIN có thể xác nhận order đã thanh toán và theo dõi hoàn thủ công phần dư; chỉ xác nhận hoàn sau khi tiền thực sự chuyển. Không cộng receipt đến tại/sau paymentDueAt vào amount dùng để xác nhận order. PD-05 không thay auto-match PD-03 hoặc D-01–D-06. |
| 008-PD-06 | Cho phép local payment simulator cho demo/test local, mặc định tắt và chỉ bật rõ ràng qua server config. Provider/method ID `LOCAL_SIMULATOR` riêng, không giả danh MoMo/bank, không gọi provider/ngân hàng, không gửi thông báo ngoài và không di chuyển tiền. Production và database ngoài local `furniture_payment_demo` (hoặc guarded `_test` trong test) phải từ chối bật. Simulator dùng lại order/payment/event/dedup/settlement/reconciliation/refund services, không tự ghi PAID hay sửa tồn. Demo seed chỉ chạy thủ công và idempotent trên database demo riêng; phí/nhóm mẫu phải hiển thị rõ là demo, không phải phí kinh doanh đã duyệt. |
| 008-PD-07 | Chấp thuận triển khai hành trình simulator cho CUSTOMER trong database local `furniture_payment_demo`, không giới hạn ở integration-test harness như cách triển khai trước đó. Điều này chỉ nới giới hạn môi trường cho LOCAL_SIMULATOR; PD-06 production/wrong-database guard, default-off, provider identity, no-network/no-money and demo markers remain unchanged. MoMo sandbox/bank feed are not replaced or marked complete. |
| 008-PD-06 | Chủ dự án chấp thuận payment simulator chỉ cho local demo/test, mặc định tắt và bật có chủ đích qua server config. Simulator có `method/provider ID = LOCAL_SIMULATOR` riêng, không giả danh MoMo/bank, không gọi provider/ngân hàng hoặc di chuyển tiền; backend dùng lại order/payment/event/settlement services hiện có. Production và database ngoài `furniture_payment_demo` (hoặc guarded `_test` trong test) phải từ chối bật. Demo seed chỉ chạy thủ công, idempotent trên database demo riêng; rate/nhóm phí mẫu phải được gắn nhãn demo, không phải giá/phí kinh doanh đã duyệt. |

## Điểm cần phân biệt

- Trạng thái đơn, kết quả thu tiền và tiến độ hoàn tiền là những thông tin khác nhau.
- Đơn hủy vẫn có thể liên quan đến khoản tiền thực tế đã nhận và cần hoàn.
- Giữ hàng làm giảm số lượng có thể bán; phiếu xuất làm giảm lượng hàng thực tế.
- Phí giao hàng phải được backend lấy từ bảng phí và lưu vào đơn tại thời điểm tạo.

## Tài liệu cần đọc theo tác vụ

- REQUIREMENTS.md: yêu cầu nghiệp vụ và nguồn của từng nhóm yêu cầu.
- WORKFLOWS.md: luồng xử lý, ngoại lệ và các đề xuất thiết kế.
- ACCEPTANCE.md: tình huống dùng để kiểm tra kết quả.
- STATUS.md: trạng thái thực tế, các lựa chọn còn mở và trình tự làm việc.
- START_PROMPT.md: lời nhắc để bắt đầu với OpenCode.

Mã ứng dụng đã được triển khai cho các feature được liệt kê trong `docs/STATUS.md`. Feature 007 hoàn tất trong ranh giới đã chốt: quote/review, order/reservation nội bộ, order reads/cancel/expiry, Admin fulfillment/shipping groups/rates và Decision 19 parser/importer đều có implementation/test. Ngày 2-11-2026, catalogue Decision 19 chính thức gồm 34 tỉnh/thành được operator import lần đầu vào database dev `furniture_dev`; chưa có phí nền hoặc trạng thái phục vụ nào được cấu hình ở đó và không có dữ liệu locality/rate được nạp vào production. Feature 008 có payment/reconciliation/refund services và local simulator theo PD-06/PD-07. Ngày 3-11-2026, chủ dự án/operator đã chạy seed thủ công trên loopback `furniture_payment_demo`: official Decision 19 catalogue 34 địa phương, một CUSTOMER/ADMIN demo, một SKU/tồn đầu kỳ và một group/rate có marker demo. Local CUSTOMER browser journey được kiểm tra trên API thật của demo DB; đây không phải MoMo/bank evidence, sandbox, giao dịch hoặc tiền thật. Production và provider gates vẫn đóng; xem `docs/STATUS.md` và feature `tasks.md` để biết task/evidence chính xác.
