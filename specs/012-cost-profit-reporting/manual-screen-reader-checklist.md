# Checklist kiểm screen reader thủ công — Feature 012 COD

Tài liệu này là **tiêu chí cần kiểm**, không phải báo cáo đã kiểm. Trong phiên tự động chỉ có `Narrator.exe` trên Windows, không điều khiển/đọc được nội dung trang; không có NVDA/JAWS/VoiceOver/Orca đang chạy. `Accessibility.getFullAXTree` (CDP) và Lighthouse **không** thay thế kiểm tra này. Người kiểm cần dùng trình đọc màn hình thật trên trình duyệt thật, điền cột kết quả và lưu lại tên/phiên bản trình đọc, trình duyệt, ngày và ghi chú.

## Điều kiện

- Chạy trên môi trường được phép (`localhost:5173` + dev gate COD, hoặc fixture `_test` riêng). Không dùng dữ liệu tiền thật, không gọi provider, không đụng production.
- Với luồng ghi `TEST_ONLY`, dùng đơn đã chuẩn bị sẵn; chỉ kiểm khả năng đọc/điều hướng, không tạo khoản hoàn thật.
- Mỗi mục dưới đây cần nghe được **nhãn, vai trò, trạng thái và lỗi** bằng trình đọc; không được chỉ dựa vào màu, icon hoặc chuột.

| ID | Route / tình huống | Thao tác bằng bàn phím + trình đọc | Kết quả mong đợi | Kết quả (owner điền) |
|---|---|---|---|---|
| SR-01 | `/admin/inventory/costs` | Đọc tiêu đề trang, danh sách/bảng giá vốn, filter trạng thái và phân trang bằng Tab/đọc tiếp. | Tiêu đề và mỗi cột có tên; SKU, tồn, trạng thái `KNOWN/INCOMPLETE`, nhãn “Có căn cứ / Ước tính” được đọc rõ; nút phân trang có tên, trạng thái hiện tại được báo; bộ lọc có label và error liên kết với field. Không đọc field giá cho vai trò không có quyền. | |
| SR-02 | `/admin/reports/business` | Đọc các nhóm “Toàn bộ”, “Nhóm đủ giá vốn”, “Nhóm thiếu”, “Toàn kho hiện tại”; dùng filter ngày/category/product/SKU/q/scope; gây lỗi 50.001 nguồn trên fixture `_test`. | Các nhãn tách nhóm và thời gian `Asia/Ho_Chi_Minh` được đọc; filter có tên, `appliedFilters` và page đã clamp được thông báo qua live status; lỗi “Kỳ báo cáo quá lớn” được đọc từ alert riêng, không trộn vào số liệu; không đọc số `0` thay cho dữ liệu thiếu. | |
| SR-03 | `/orders/:id` CUSTOMER và `/admin/orders/:id` — panel “Hoàn không nhận lại hàng” | Đọc danh sách yêu cầu, lịch sử, nghĩa vụ và các khoản chuyển tiền `TEST_ONLY`; mở link chứng từ bằng Enter. | Trường nhập có label; lỗi nằm trong `role=alert` gắn field; trạng thái tiến độ nằm trong live status; tiền đã thu / đã hoàn / còn phải hoàn được phân biệt; CUSTOMER chỉ đọc chứng từ thuộc đơn mình, STAFF/khách khác không thấy link; không đọc giá vốn. | |
| SR-04 | Form Feature 012 đang dirty (`InventoryCostPage`, dialog giao thất bại, panel no-return/return/decision) | Sửa một field thật, rồi reload, Back/Forward hoặc bấm link điều hướng. | Trình đọc thông báo hộp thoại xác nhận rời trang; focus vào dialog có tiêu đề/mô tả; hai lựa chọn “Tiếp tục chỉnh sửa” / “Bỏ thay đổi” có tên; chọn giữ thì draft còn, chọn bỏ thì đúng đích điều hướng; sau submit thành công không còn hỏi lại. Reload có cảnh báo trình duyệt riêng. | |
| SR-05 | Dialog nhập lý do giao thất bại / giảm trừ / chuyển tiền | Mở bằng Enter, đọc tiêu đề/mô tả, Tab vòng trong dialog, Escape, rồi mở lại bằng trigger cũ. | Tiêu đề và mô tả được đọc khi mở; focus nằm trong dialog và quay lại trigger (hoặc heading nếu trigger biến mất) khi đóng; nút có tên trạng thái đang lưu/không gửi lặp; nội dung dài cuộn được; `prefers-reduced-motion` không gây hiệu ứng cản trở. | |

## Cách ghi nhận

- Ghi rõ `Pass`/`Fail` cho từng SR, kèm ví dụ câu trình đọc đã nghe được. Nếu Fail, mô tả hành vi thực tế và route/ID liên quan; không suy từ AXTree hay Lighthouse.
- Chỉ khi có kết quả `Pass` thật cho các mục liên quan, mới được cập nhật trạng thái T011/T020/T025/T029 trong `CLOSURE-MATRIX.md` và `docs/STATUS.md`.
