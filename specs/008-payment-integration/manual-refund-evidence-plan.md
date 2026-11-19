# Kế hoạch kỹ thuật — phương thức hoàn và chứng từ ảnh

Ngày: 2026-11-19. Phạm vi owner-approved task: ghi nhận **khoản đã chuyển ngoài ứng dụng**, không gửi tiền từ hệ thống.

## Thiết kế đã chọn

- Giữ workflow/ledger phân biệt `RefundCase` và `ReturnRefundObligation`, nhưng mở rộng metadata của `PaymentEvent` cho cả hai: `refundMethod` (`BANK_TRANSFER`/`CASH`), `cashVoucherCode`, tối đa 5 `refundEvidenceIds`, `refundNote`, actor/time và amount hiện có.
- Tạo collection riêng `RefundEvidence`, tách khỏi ảnh yêu cầu trả hàng. Upload dùng thư mục absolute ngoài repository qua `REFUND_EVIDENCE_UPLOAD_DIR`, tên file random, JPEG/PNG/WebP được Sharp decode/re-encode, tối đa 5 MiB mỗi ảnh. File không được public-static.
- Upload endpoint ADMIN-only + CSRF, gắn staging owner với order/customer trong hồ sơ; chỉ ảnh `READY`, chưa gắn, đúng owner và chưa quá 24h được đưa vào mutation. GET private cho ADMIN; CUSTOMER chỉ đọc attachment đã commit thuộc order của chính họ. `?download=1` dùng attachment disposition. STAFF/guest/khách khác bị từ chối.
- Dọn metadata/file chưa gắn sau 24h bằng conditional state claim; file đã gắn không qua cleanup hoặc endpoint xóa. Path configuration, file keys, `lstat`, `O_NOFOLLOW`, `O_EXCL`, giới hạn size và symlink policy theo hạ tầng return-evidence hiện hành.
- Mutation CASE và RETURN nhận `refundMethod`, amount, note, evidence IDs, confirmation, expected version/idempotency. `BANK_TRANSFER` bắt reference ngân hàng; `CASH` không nhận reference từ client và server tạo voucher unique. Transaction tạo event, cập nhật ledger/các fence hiện có và gắn toàn bộ evidence. Replay cùng key phải khớp toàn payload và trả kết quả cũ; không tạo voucher/event/link mới.
- Không thay đổi capacity calculation, line/shipping allocations, provider attempt gate, demo-only guard hoặc nghiệp vụ tồn. Lịch sử cũ serialize method/evidence là `null`/empty và UI hiện “Chưa có dữ liệu”/“Chưa có chứng từ”, không suy từ payment method.

## Trình tự triển khai và kiểm chứng

1. Bổ sung schema/index/readiness, API validation/DTO/route và private upload/read/cleanup; integration `_test` cho content, size/count, owner/role, symlink, cleanup và unaffiliated files.
2. Mở rộng CASE/RETURN transaction/idempotency để link evidence và ghi metadata nguyên tử; test hai phương thức, thiếu dữ liệu, amount/cap, replay/concurrency, voucher/reference uniqueness và rollback.
3. Nối Admin form (method trước amount, required dynamic fields, 1–5 previews, upload states/errors, giữ file IDs khi mutation fail) và lịch sử; nối Customer read-only evidence trong order/return DTO.
4. Cập nhật payment API contract, acceptance, UI guidelines/blueprint và STATUS; chạy relevant integration/client tests, typecheck, build, browser nếu runner sẵn sàng, và `git diff --check`.

Không chạy provider thật, không ghi nhận khoản tiền thật trong nghiệm thu, không sửa/reset `furniture_dev`, không commit/push/merge.
