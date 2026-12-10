# Checklist 018

- [x] Định nghĩa SAFE/REVIEW/KEEP và nguồn tham chiếu cần đối chiếu.
- [x] Bảo toàn stage, R-02/R-06–R-10, dữ liệu, giao diện và lịch sử Spec Kit.
- [x] Có baseline, pha cleanup, pha format và so sánh sau thay đổi.
- [x] Báo rõ môi trường `_test`, lỗi cũ và những kiểm tra chưa đạt.
- [x] 711/711 file trong phạm vi đạt Prettier; xác nhận riêng 41 file vốn đã đúng định dạng.
- [x] Đối chứng Admin trước/sau trên cùng điều kiện: sửa phí và mở chi tiết đơn cho cùng kết quả; giữ nguyên assert của smoke.
- [x] Typecheck/build, formatter check, unit, integration liên quan và diff-check đạt; Git index 017 khớp baseline.

**Giới hạn:** smoke checkout nguyên bản và các smoke cũ chưa qua toàn hành trình; kết quả riêng Admin không thay thế các smoke đó.
