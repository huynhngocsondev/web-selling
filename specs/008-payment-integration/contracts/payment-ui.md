# UI contract — COD, MoMo Sandbox và yêu cầu khách

**Thiết kế chưa triển khai.** Dùng Storefront/Admin layouts, typography và shared Button/Dialog/FormMessage/ListPagination; backend kiểm tra quyền và tiền.

| Route | Hành trình |
|---|---|
| `/cart` → `/checkout` | CUSTOMER login/safe return, toàn cart và quote; chỉ COD và “MoMo Sandbox — môi trường thử nghiệm”; thiếu MoMo không chặn COD. Quote đổi yêu cầu xác nhận lại. |
| `/orders/:id` | Chủ đơn xem order/payment/return/refund riêng. MoMo PAID trước bàn giao có yêu cầu hủy/hoàn; VNPAY legacy paid order giữ workflow đã lưu. COMPLETED/PAID trong hạn có form chọn dòng/quantity/lý do/mô tả/ảnh hoặc giải thích. MoMo Return chỉ hiển thị status backend, không báo PAID từ query string. |
| `/admin/refunds` | ADMIN bảng và phân trang, mã request/order/khách/loại/tiền/trạng thái/ngày; filter draft tới “Tìm kiếm”, URL/paging dùng applied. Detail có order, đã thu, từng dòng/ảnh/lịch sử, duyệt/từ chối/nhận/kiểm tra/refund theo eligibility. Legacy cases vẫn xem/xử lý cần thiết. STAFF không có thao tác tài chính. |
| `/admin/orders/:id` | COD SHIPPING có một nút “Xác nhận giao thành công và đã thu đủ tiền” với dialog/feedback; request chờ chặn SHIPPING, không báo đã hoàn khi mới duyệt. |

- Return trạng thái khách: Đã gửi → Đang xem xét → Chờ trả hàng → Đang kiểm tra hàng → Đang hoàn tiền → Đã hoàn tiền; từ chối và lỗi hoàn có lý do. Phải giữ sản phẩm/phụ kiện/bao bì nếu còn như hướng dẫn, không tự từ chối do thiếu/hỏng bao bì khi nhận.
- Tiền/số lượng được duyệt, thực nhận, nghĩa vụ và đã hoàn tách rõ. COD/MoMo manual refund giải thích; ADMIN xác nhận sau tiền đã chuyển. VNPAY attempt/history cũ vẫn hiển thị; UNKNOWN không hiển thị hoàn tất và giữ hạn mức.
- Upload ảnh local hiển thị lỗi type/size, tiến trình, quyền và không mất draft khi lỗi. Luồng và test ở desktop/tablet/mobile, direct URL/reload/Back, phiên hết hạn, keyboard/focus; UI không thay backend authorization.
