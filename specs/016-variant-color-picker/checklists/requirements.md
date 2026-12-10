# Checklist chất lượng đặc tả
- [x] Phân biệt màu hiển thị với identity, giá và tồn.
- [x] Có nghĩa rõ ràng cho thuộc tính thiếu, request cũ, xóa, đổi và hủy.
- [x] Xác định scope chia sẻ theo sản phẩm/tên, quyền ADMIN và rollback.
- [x] Phân biệt một picker trong dialog với nhiều màu tại product-level.

## Bằng chứng nghiệm thu bổ sung

- [x] Một tên dùng nhiều SKU; hai tên cùng HEX vẫn riêng; hai sản phẩm cùng tên không dùng chung mẫu. Đổi/xóa HEX không đổi SKU ID; DTO thiếu HEX quay lại fallback.
- [x] Đổi tên bằng PATCH cũ không di chuyển mẫu; đổi lại tên nhận mẫu cũ. Lưu trữ SKU cuối ẩn khỏi public, giữ metadata ở Product; khôi phục trả lại cùng SKU/mẫu.
- [x] Hai phiên ADMIN cùng cập nhật hai màu: đọc DB còn đủ hai mẫu. Cùng cập nhật một màu: cả hai request thành công, chỉ còn một mẫu, không quy định ADMIN nào thắng. Ca này đạt trong suite catalog và cả ba lần chạy lại độc lập trên DB `_test`.
- [x] Cùng Chrome, Vite, bộ fixture và ba script E2E không sửa: tái hiện cùng lỗi trước và sau 016.
- [ ] Toàn bộ E2E site xanh: chưa đạt, không thuộc phạm vi sửa picker.
- [x] Chủ dự án nghiệm thu phạm vi 016, giữ kiến trúc `Product.colorSamples` và chấp nhận last-write-wins theo thứ tự commit khi hai ADMIN sửa cùng một màu.
- [x] Tách ba failure từ trước 016 thành technical debt của T4 trong [tasks.md](../tasks.md); giữ nguyên script, assertion và kết quả fail.
