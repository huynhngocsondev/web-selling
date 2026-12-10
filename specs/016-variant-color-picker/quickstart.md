# Demo và kiểm chứng R-02

1. Trên DB test, ADMIN vào quản lý sản phẩm, lưu một sản phẩm, chọn **Thêm SKU**. Nhập giá, tên màu chưa có trong palette và chọn mẫu. Đóng picker không đổi gì hoặc để trống HEX không thiết lập mẫu.
2. Lưu và tải lại; mở **Sửa**, kiểm HEX đã lưu. Thêm một SKU cùng tên màu, khác kích thước: mẫu tự hiện. Đổi tên thành một lựa chọn khác sẽ tra mẫu riêng. Thử cùng mã HEX cho hai tên; khách vẫn chọn từng tên riêng.
3. Đổi mã trong một SKU, lưu, mở storefront với tài khoản khách. So màu trên Card, Quick View, Detail. Nếu có hai SKU cùng màu thì vẫn phải chọn đủ thuộc tính. Hủy sửa không đổi mẫu; xóa nội dung ô HEX và lưu sẽ bỏ mẫu cho nhóm màu trong sản phẩm.
4. Integration tự động: `npm run test:integration:catalog -w server` trên replica set local với URI `_test` theo test helper. Hồi quy lựa chọn và fallback: `npm test -w client`.
