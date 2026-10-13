# Bối cảnh dự án website bán nội thất

Cập nhật ngày 12 tháng 10 năm 2026.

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
| D-01 | Cả MoMo và chuyển khoản ngân hàng đều có hạn thanh toán 5 phút kể từ lúc tạo đơn. |
| D-02 | Nếu xác minh đã nhận tiền sau khi đơn hết hạn: giữ đơn ở trạng thái hủy, đối soát và hoàn tiền thủ công. |
| D-03 | Khách hàng chỉ được yêu cầu hủy khi chưa thanh toán. |
| D-04 | Phí giao hàng tính theo tỉnh hoặc thành phố. Chưa có bảng mức phí cụ thể. |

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

Đây là bộ tài liệu chuẩn bị triển khai. Chưa có mã ứng dụng, kết nối thanh toán hay kiểm thử phần mềm được thực hiện.
