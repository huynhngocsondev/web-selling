# 017 — Chuẩn hóa mẫu màu catalog (R-02)

## Phạm vi hiện hành — chỉ đồng bộ metadata (10/12/2026)

Theo chỉ dẫn mới nhất, chủ dự án duyệt ghi **chỉ `Product.colorSamples`** trên `furniture_dev` loopback sau dry-run, backup và kiểm `_test`. Chuyển màu đơn thực tế do `resolveSwatch` cũ hiển thị sang HEX, giữ nguyên màu đã lưu, giữ `đỏ3` chưa xác định và 30 SKU không khai báo màu. Không đổi thuộc tính, ảnh hay SKU; báo cáo đề xuất trước đó không dùng làm đầu vào. Sau đối chiếu màu và dữ liệu, bỏ bảng 41 tên khỏi mã chạy; seed catalog khai báo mẫu theo từng SKU trong dữ liệu seed. Picker/utility chung và hành vi chọn SKU giữ nguyên.

Các mục nói về duyệt tên/ảnh và đề xuất sắc độ bên dưới là lịch sử trước quyết định này.

## User Scenarios & Testing

1. Chủ dự án xem toàn bộ sản phẩm/SKU (kể cả lưu trữ), nhóm theo từng sản phẩm và tên màu chính xác, thấy HEX hiện có, ảnh SKU/ảnh chung, phụ thuộc bảng cũ và các dòng cần kiểm chứng.
2. Người vận hành chạy dry-run để xem dữ liệu trước/sau của từng đề xuất đã có căn cứ. Chỉ ghi sau phê duyệt rõ ràng cho đúng đích và nội dung; chạy lại không tạo trùng, không ghi đè mẫu đã lưu. Rollback không xóa sửa đổi của ADMIN.
3. Sau khi xác minh và đối chiếu dữ liệu môi trường đích, khách vẫn chọn đúng SKU ở Card/Quick View/Detail. Thứ tự cuối: HEX từ mẫu sản phẩm → thuộc tính là HEX → ảnh SKU phù hợp → vòng chưa xác định. Họa tiết dùng ảnh nếu có. Kiểu hiển thị, 4+N, 30/24px, khoảng cách 8px và các nghiệp vụ 016 giữ nguyên.

## Clarifications

- Một mẫu thuộc **cặp Product + tên màu chính xác**; không đồng nhất sắc độ giữa các sản phẩm.
- Ảnh chung và tên mô tả không tự chứng minh ảnh là của một SKU, đặc biệt với màu minh họa do seed gán. Khi thiếu căn cứ, để trống HEX và đánh dấu cần xác minh; không trích màu tự động.
- Audit/dry-run lần này dùng `furniture_dev` local; write rehearsal chỉ trên DB `_test`. Mọi ghi dữ liệu thật và quyết định chấp nhận trạng thái chưa xác định để bỏ bảng cũ cần chủ dự án xác nhận. Phạm vi triển khai không bao gồm Atlas ở giai đoạn này.
- Theo chỉ dẫn tiếp theo, báo cáo trực quan được phép đề xuất tên/sắc độ cho SKU demo có sẵn nếu ghi rõ đó là màu demo. Ước lượng theo ảnh chung chỉ đại diện bề mặt nhìn thấy, không xác nhận ảnh đúng SKU. Đổi tên màu hoặc dùng ảnh catalog làm ảnh SKU hiện có phải được duyệt riêng; không thêm SKU, không đổi ID/giá/tồn/liên kết. Giữ mẫu ADMIN đã lưu. Báo cáo HTML đề xuất cũ được giữ local.

## Requirements

- **FR-01:** Audit toàn bộ Product/SKU và phân biệt có mã, có ảnh riêng, không màu, dữ liệu mơ hồ hoặc phụ thuộc fallback hiện hành.
- **FR-02:** Chuyển đổi qua danh sách đề xuất từng sản phẩm có căn cứ, lưu duy nhất `Product.colorSamples`; báo cáo trước/sau, backup, rollback có điều kiện, và chống ghi cạnh tranh. Không đổi SKU, giá, tồn, ảnh, Cart/Order, API hoặc schema.
- **FR-03:** Chỉ gỡ bảng JSON và bỏ CSS tên màu/swatch ghép khi mọi trường hợp dữ liệu đang phụ thuộc đã có mẫu hoặc có phương án ảnh/chưa xác định được xác minh. Không thay bằng bảng mới. Giữ `resolveSwatch` và picker 016.
- **FR-04:** Báo cáo HTML phải có Product ID, ảnh, SKU, tên màu trước/sau, swatch, HEX hoặc phương án ảnh, căn cứ, độ tin cậy và ảnh hưởng định danh. Sau duyệt, seed không tiếp tục gán màu luân phiên; dùng mẫu từng sản phẩm đã duyệt hoặc để thuộc tính không khai báo khi phù hợp.

## Success Criteria

- Kiểm đếm được toàn bộ Product/SKU và trạng thái từng nhóm, và không đề xuất HEX thiếu căn cứ.
- Apply/rollback được kiểm chứng trên replica set `_test`; dry-run local không ghi.
- Chỉ đóng 017 khi readback môi trường đích và kiểm browser sau gỡ bảng đạt.
