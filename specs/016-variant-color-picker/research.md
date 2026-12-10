# Phân tích trước triển khai

- **Điểm vào:** `ProductEditorPage` chỉ render `VariantEditor` sau khi có Product ID. `VariantEditor` tạo/sửa một SKU, gửi `attributeRows`; backend sinh SKU và chuẩn hóa tên/giá trị. Vì vậy picker thuộc dialog SKU, không thuộc form tạo hàng loạt tổ hợp.
- **Nguồn màu trước đó:** `Variant.attributes` và `attributeLabels` là Map chuỗi; `image` là ảnh SKU. `CardOptions` dùng chung ở ba nơi qua `VariantSelector`. `swatch-color.ts` có fallback 41 tên, màu literal, họa tiết. Không nên ghép `#hex` vào tên vì giá trị đang tham gia kiểm trùng tổ hợp và lựa chọn.
- **Quyết định:** lưu mẫu trên Product thay vì trên mỗi Variant. Hai service ghi SKU đã tải và ghi Product trong cùng transaction. Không cần thêm endpoint quản trị, collection hoặc khóa phụ. Ghi một lần theo tên trong phạm vi một product, tính `colorHex` lúc tạo DTO.
- **Giao diện:** dùng input màu gốc của trình duyệt và input text. Giá trị kỹ thuật khởi tạo của input native không phải dữ liệu form. Khi chưa có HEX, nút hiển thị dấu cộng; form chỉ gửi thay đổi được xác nhận qua hành vi lưu.
