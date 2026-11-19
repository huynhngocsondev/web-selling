# Data Model — COD, MoMo Sandbox và trả hàng

**Trạng thái:** thiết kế và triển khai theo phần; xem `docs/STATUS.md`/tasks để biết evidence và phần provider còn mở. Mọi quantity/amount domain là int64 dương/không âm theo ngữ cảnh, JSON decimal string. Model legacy giữ nguyên ý nghĩa và dữ liệu. Xem [contract](cod-vnpay-returns-contract.md), [spec](spec.md).

## Order và Reservation

- `Order` giữ customer, immutable item IDs/SKU/quantity/unitPrice/lineTotal và shipping snapshots, status/history/version. Thêm discriminator `COD` với `paymentDueAt`, `verificationEndsAt`, `paymentExpiresAt` vắng/null; `008_V1` online giữ chính xác 15+5, missing-policy giữ deadline legacy đã lưu. Không backfill hoặc revalidate ép lại dữ liệu cũ.
- `deliveredAt` là thời điểm giao thành công server ghi cùng transaction status COMPLETED; không lấy từ frontend. Return chỉ được khởi tạo khi timestamp tin cậy, payment PAID và order COMPLETED. Chỉ tại submit kiểm tra `[deliveredAt, deliveredAt+168h]` inclusive.
- COD reservation `ALLOCATED` từ placement, không phụ thuộc expiry online; online `HELD` → `ALLOCATED` sau settlement; `ALLOCATED` → `CONSUMED` khi SHIPPING, `HELD/ALLOCATED` → `RELEASED` khi hủy hợp lệ trước giao. Sửa validator/query có phân biệt policy để COD không bị worker hủy.
- Shared Order/version fence được ghi bởi request creation/approval và SHIPPING để ngăn write skew; issue unique theo order, movement unique theo operation/line.

## Payment, attempt và event

- Payment một/order, method immutable (`COD`, `MOMO` cho checkout mới; `VNPAY`/BANK_TRANSFER/LOCAL_SIMULATOR cũ vẫn đọc/xử lý); COD `UNPAID` đến transaction giao/thu, không tạo attempt/deadline giả; MoMo online attempt có stable provider request/order identity và cutoff gốc.
- COD collection event unique theo order/payment, actor/time, amount đúng snapshot; update payment PAID, order COMPLETED và delivery timestamp cùng transaction. Failed or unpaid delivery không sinh refund obligation.
- MoMo `PaymentAttempt` phải lưu stable create request/order identity, provider transaction ID, redirect URL an toàn để CUSTOMER handoff, version và trạng thái; không lưu access/secret key hoặc raw signature. Mỗi query dùng requestId riêng, còn orderId giữ identity của payment cần tra cứu. `PaymentEvent` chỉ lưu identity/amount/result/time provenance cần đối soát, không lưu secret. Dedupe event theo provider + account/partner scope + provider transaction ID. Theo owner decision 2026-11-13, settlement MoMo chỉ khi valid signed+matching IPN có server ingress `receivedAt` strict trước paymentDueAt và `verifiedAt` strict trước verificationEndsAt; provider responseTime audit-only. Query/Return không settlement. VNPAY history fields (`vnpTxnRef`, `vnpPayUrl`, raw `vnp_PayDate`, `SERVER_IPN_RECEIVED`) được giữ để đọc/đối soát legacy. Provider I/O ngoài transaction.

## CustomerReturnRequest và evidence

Request liên kết orderId, customerId, paymentId; type `CANCEL_PAID_BEFORE_SHIPPING` hoặc `RETURN_DELIVERED`, version/idempotency/fingerprint, createdAt/submittedAt, status, lịch sử actor/time/reason và các dòng immutable orderItemId/SKU/giá đã trả cùng requested/approved/received/accepted quantities. Status nội bộ dự kiến `SUBMITTED`, `REVIEWING`, `WAITING_RETURN`, `INSPECTING`, `REFUND_PENDING`, `COMPLETED`, `REJECTED`; các trạng thái active được index unique partial theo order hoặc khóa guard tương đương. Rejected không tiêu hao lượng được phép gửi lại.

Lượng từng dòng `0 <= accepted <= received <= approved <= requested <= delivered`, cộng lũy kế accepted và active requests không vượt delivered. CUSTOMER eligibility = delivered quantity trừ accepted quantities trên request hoàn tất và requested quantities trên request hoạt động, mỗi request chỉ tính một lần; rejected không giữ lượng. Quyết định ADMIN theo dòng/số lượng ghi lý do; user input không được đặt giá hoặc refund status. Một request active được enforce tại database + conditional order/version, không chỉ truy vấn rồi insert.

Ảnh: id, owner/customer, request/line association, random storage name, content type sau sniff, byte length, thời gian; không lộ path. Thư mục `RETURN_UPLOAD_DIR` local nằm ngoài Git. Cho phép JPEG/PNG/WebP, tối đa 5 ảnh mỗi dòng và 5 MiB/ảnh (giới hạn kỹ thuật), reject mismatched MIME/content, symlink/traversal, ghi file độc quyền và cleanup orphan. Chỉ owner/ADMIN đọc; không public static.

## Refund obligation/attempt/ledger

- Nghĩa vụ gắn request, payment và từng line allocation, shipping-fee allocation, target, amount confirmed, version và history; legacy `RefundCase` tiếp tục tồn tại. Tổng line accepted/active/refunded không vượt paid snapshot tương ứng, shipping-refunded ≤ shipping snapshot, tổng obligation/confirmed không vượt amount actually collected; ranh giới order/payment-level CAS/fence chứ không chỉ `RefundCase.targetAmount`.
- Khoản refund manual vẫn dùng event ledger hiện có cho cả `RefundCase` và `ReturnRefundObligation`; không hợp nhất hai luồng target. Event mới lưu `refundMethod` (`BANK_TRANSFER|CASH`), `bankReference` hoặc server-generated `cashVoucherCode`, tối đa năm `refundEvidenceIds`, ghi chú tùy chọn, actor/time và amount. Event legacy thiếu các trường này được serialize là null/empty, không suy phương thức từ payment method.
- `RefundEvidence` là collection riêng với namespace/thư mục private riêng (`REFUND_EVIDENCE_UPLOAD_DIR`), distinct from customer `ReturnEvidence`. Record có customer/order, target CASE/RETURN, uploader ADMIN, storage key random, content type/size, `WRITING|READY|DELETING`, event attachment null/committed và timestamps. Evidence staging chỉ dùng được cho đúng target/uploader, một lần, trong 24 giờ; attachment và event/ledger commit trong cùng transaction. Staging orphan dọn sau 24 giờ; attached file immutable và không cleanup tự động.
- Manual refund bank reference duy nhất được index toàn cục giữa CASE/RETURN cho events mới có `refundMethod`; cash voucher globally unique. Các index/history legacy không bị diễn giải lại. `RefundEvidence.paymentEventId` và event `refundEvidenceIds` phải khớp khi đọc customer evidence; customer scope thêm `order.customerId`.
- Snapshot ghi line paid amount/discount allocation nếu có; chia theo số nguyên VND nhất quán, không dùng current catalog. Không tạo khuyến mãi mới. COD/VNPAY manual refund ghi success evidence/reference/actor/time sau chuyển thật bên ngoài; VNPAY refund attempt chỉ còn cho lịch sử, state `SUBMITTING`/`PENDING`/`UNKNOWN` giữ capacity và không được retry/override. Duyệt/accept chưa là hoàn.
- Trả hết do lỗi cửa hàng, kể cả nhiều request: một lần cấp phần phí giao ban đầu còn lại sau khi lượng cuối được nhận/chấp nhận; partial default 0, ADMIN điều chỉnh với lý do trong giới hạn.
- Hoàn tiền không phụ thuộc hàng trả có thể bán lại hay không. Việc ghi nhận vật lý chạy trong workspace Kho riêng, không phải action của financial return request.

## ReturnInventoryHandling — xử lý hàng trả trong Kho

- Một kết quả bất biến cho mỗi `CustomerReturnRequest` RETURN, unique theo `requestId`, ghi `orderId`, actor, thời gian, fingerprint/replay identity, receiptId optional và các line snapshots: orderItem/variant/SKU, actual received, sellable, unsellable, note. Mỗi line phải thỏa `received = sellable + unsellable`; unsellable > 0 cần note.
- Kho ADMIN/STAFF chỉ nhận read DTO mã đơn/SKU/số lượng cần xử lý; không nhận thông tin khách hàng, thanh toán, hoàn tiền hoặc chứng từ. CUSTOMER không có quyền truy cập. Approval/inspection/refund DTO và action tài chính vẫn ở luồng ADMIN.
- Capacity để ghi nhận mới là approved quantity trừ lượng đã được receipt legacy `returnRequestId` ghi nhận trước đây. Legacy receipt/movement không bị xóa hoặc diễn giải lại.
- Handling record, optional posted `InventoryReceipt` khi có sellable quantity, balance increments, movements và Order version fence commit trong một Mongo transaction. All-unsellable kết quả vẫn persist nhưng không tạo phiếu nhập rỗng. Unique handling fence + fingerprint bảo vệ exact replay và từ chối payload khác; transaction/order fence chống race.
- Receipt line ghi `returnHandlingId`, `returnOrderItemId` và movement operation key riêng; chỉ sellable quantity làm tăng onHand. Lỗi một dòng rollback toàn bộ; không ghi lượng reserved hay giải phóng reservation.

## Indexes và compatibility

**Triển khai 2026-11-13:** `RefundAttempt` lịch sử lưu CASE/RETURN target, payment/order, immutable amount, actor/key, requestId, merchant/original transaction binding, signed description correlation, status/version và response fingerprint. Unique requestId, target/key và merchant/providerRefundId; indexes được thêm vào shared readiness. Trạng thái SUBMITTING/PENDING/UNKNOWN giữ hạn mức độc lập amountRefunded; không TTL/xóa/retry/override. VNPAY attempt fields được giữ để đọc legacy. Refund COD/MoMo mới manual-only, event lưu success evidence sau chuyển ngoài ứng dụng; không gọi MoMo refund API. Unique provider/manual reference và transaction fence bảo vệ cộng một lần. Không lưu secret hay toàn bộ payload provider vào attempt.

Unique payment/order, stable payment/provider transaction, COD collection/order, active request/order, request idempotency/order+customer, evidence opaque ID, refund event reference và restock operation/line. Index creation readiness fail closed; trước khi bật kiểm tra dữ liệu cũ trùng và lên phương án xử lý, không drop/reset. Existing order/payment schemas, DTO và workers tiếp tục đọc method/deadline cũ. Test migration/read compatibility trên snapshot fixtures trong `_test`.
