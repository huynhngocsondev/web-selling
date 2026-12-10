# Kế hoạch 016 — R-02

Mở rộng Product bằng mảng colorSamples [{value, hex}], không index/migration. Lưu atomically cùng create/update SKU trong transaction vốn khóa Product. Giá trị đã trim, so sánh chính xác như bộ chọn. Không dùng tên làm Mongo key. POST/PATCH SKU nhận colorHex tùy chọn: absent giữ, null xóa, #RRGGBB chuẩn hóa hoa. DTO variant tra mẫu theo tên trên product; không thêm vào attributes hay cart/order snapshot. Client chỉ gửi khi thay đổi. Dùng native color input và text, giữ dialog và guard cũ. Rollback bằng bản ứng dụng cũ bỏ qua field; không xóa document. Không DB thật.

## Constitution gate và analyze
FR1/US1 → T1,T2; FR2/US2 → T1,T3; FR3/US3 → T3,T4. Backend xác thực ADMIN, validation và transaction. Mâu thuẫn minh họa nhiều màu đã giải quyết trong clarifications. Không thay đổi route/layout, phí, stock hoặc logic mua hàng.
