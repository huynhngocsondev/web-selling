# 2–3 biến thể minh họa cho 100 Product local — 12/12/2026

Chủ dự án yêu cầu mỗi Product hiện có có 2 hoặc 3 biến thể và cho phép AI tự chọn thuộc tính, giá. Phạm vi ghi **chỉ** `furniture_dev` trên MongoDB loopback `rs0`, không đồng bộ Atlas/Production. Đây là dữ liệu minh họa do AI đặt, **không phải** phiên bản/giá chính thức của Nhà Xinh hay báo giá kinh doanh. SKU chỉ được cấp cho mẫu local; không dựng giả dữ liệu lịch sử.

## Thiết kế và giới hạn

- 100 Product hiện tại, 66 mẫu × 2 và 34 mẫu × 3 = **234 SKU**. Chọn mẫu 3 biến thể theo thứ tự mã sản phẩm ổn định; không lặp mã SKU hoặc tổ hợp thuộc tính trong cùng Product.
- Thuộc tính duy nhất `option` có nhãn **“Phối màu (minh họa)”** với lựa chọn “Tông sáng”, “Tông trung tính” và (ở mẫu có 3) “Tông trầm”. Đây là tên lựa chọn trình bày, không khẳng định sản phẩm Nhà Xinh có đủ màu này. Không gắn ảnh SKU, không mượn ảnh của màu khác; gallery Product vẫn là ảnh mẫu nguồn.
- Giá nguyên VND theo nhóm sản phẩm và điều chỉnh ổn định từ mã Product, mỗi lựa chọn chênh rõ. Giá minh họa chỉ ở local, không lấy giá nguồn lịch sử hay giá do frontend gửi. Dữ liệu local này **không phải bảng giá chính thức**; trước môi trường thật phải thay bằng SKU/thuộc tính/giá có chứng thực.
- Mỗi SKU có một `InventoryBalance` **`OPENING_PENDING`, `onHand=reserved=0`**, không phải tồn được xác nhận; không có receipt/movement/giữ hàng. Storefront cho xem giá/lựa chọn, backend vẫn chặn thêm giỏ và checkout vì chưa xác nhận tồn. Không gán nhóm vận chuyển, không tạo đơn/thanh toán/đánh giá.
- CLI tạo plan xác định từ Product + Category, dry-run trước, ghi trong một transaction sau backup toàn DB ngoài Git, kiểm SHA-256 archive/plan, đích 100 Product/234 Variant/234 balance. Không thể apply lại trên DB đã có Variant; không tự thay SKU/giá do ADMIN sửa sau đó. Giữ nguyên 8 User và ảnh/mô tả.

## Tiêu chí kiểm

Readback mỗi Product 2–3 SKU, 234 SKU và tổ hợp khác nhau, giá số nguyên dương, 234 balance chưa mở tồn; không có order/payment/review/movement. API public danh sách/chi tiết cho thấy giá và lựa chọn từng SKU nhưng `STOCK_NOT_CONFIRMED`/không mua được. Kiểm quyền ghi ADMIN và hành trình browser nếu phiên local hoạt động. Ghi backup, checksum, kết quả/giới hạn thực sự ở `docs/STATUS.md`.

**Kết quả 12/12/2026:** Dry-run/backup/apply đã hoàn tất trên local; SHA plan `9cf5e9e7e56d932a399131ba685a1cad1e55101022b6fff3f147ed78a07923c9`. Backup SHA `23539cbac9bad23687e0ffd71ea3c92ca6e3116c51811bdc3d5d68772170d1a8` được `mongorestore --dryRun` kiểm, chưa thử restore thật. Verify DB và API 100/100 detail đạt; integration catalog/cart `_test` đạt. Browser vẫn kẹt auth, nên hành trình UI còn dở. Không thử gọi provider/checkout, không đẩy production. Chi tiết và số liệu kiểm ở `docs/STATUS.md`.
