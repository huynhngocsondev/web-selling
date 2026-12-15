# 019 — Xem trước và xuất tài liệu ADMIN

**Ngày:** 15/12/2026 · **Trạng thái:** triển khai, chưa nghiệm thu bởi chủ dự án
**Nguồn:** chỉ dẫn trực tiếp mới nhất; R-10 (phiếu bán hàng) và R-12 (báo cáo). Không đổi nghiệp vụ hóa đơn điện tử/VAT.

## Specify — hành trình và tiêu chí

1. **P1 / FR-019-01 — Báo cáo:** Tại `/admin/reports/business`, nút “Xuất báo cáo” đọc đúng kỳ/nhóm/biểu đồ/danh mục/sản phẩm/SKU/từ khóa đã **áp dụng**, không lấy draft chưa gửi, không thêm bộ lọc mới. Tải lại đầy đủ nhóm bằng API ADMIN hiện có; không tải file khi vừa bấm. Báo cáo 0 nhóm vẫn xem được các chỉ số. Nếu vượt giới hạn 500 nhóm, nguồn quá lớn hoặc phân trang không nhất quán, báo lỗi chứ không xuất một phần. Không đổi biểu đồ, bảng, chỉ số, giá vốn, tiền thu/hoàn, giờ Việt Nam.
2. **P1 / FR-019-02 — Phiếu bán hàng:** Tại `/admin/orders/:id`, nút “Xuất phiếu bán hàng” lấy lại đúng order và financial summary bằng API ADMIN. Chỉ hiện PDF/in, không hiện CSV theo chỉ dẫn mới nhất. Tài liệu vẫn có nhãn “không phải hóa đơn điện tử/chứng từ thuế”, không phát hành hóa đơn VAT, không sửa giá/tồn/thu/hoàn.
3. **P1 / FR-019-03 — Một snapshot:** PDF dựng đúng một lần mỗi lượt mở và được nhúng bằng URL của chính byte đã dựng; CSV lấy từ cùng DTO báo cáo đã chốt, không gọi lại API khi tải. CSV có tên theo kỳ; trình xem PDF của trình duyệt có thể đặt tên tải xuống theo URL blob thay vì tên kỳ/mã đơn. Đổi route/kỳ/lọc hoặc đóng trong lúc nạp làm kết quả cũ không hiện.
4. **P1 / FR-019-04 — PDF nhúng (quyết định mới nhất 15/12, thay viewer riêng):** Modal dùng `iframe` nhúng PDF và thanh công cụ gốc của trình duyệt để xem trang/zoom/tải/in nếu trình duyệt hỗ trợ. Không duy trì PDF.js canvas, toolbar riêng hoặc nút In/Tải PDF trùng. Header chỉ có tiêu đề, kỳ/mã đơn, Tải CSV cho báo cáo và Đóng; phiếu không có CSV. Khung ngoài rộng khoảng 60% viewport từ desktop `lg`, màn hình nhỏ gần toàn chiều rộng trừ lề an toàn; không ép zoom nội dung.
5. **P2 / FR-019-05 — Trạng thái và quyền:** Phân biệt chuẩn bị dữ liệu/PDF, lỗi tạo PDF/CSV và thử lại; không tự tải/in khi mở. Modal keyboard/Escape/focus, nút Đóng có nhãn/title/focus, responsive desktop/tablet/mobile và reduced-motion. Không gửi PII/PDF tới bên thứ ba; revoke URL blob khi đóng. ADMIN API/role guard giữ nguyên; không thêm route/schema. Thanh công cụ PDF và chất lượng hiển thị tùy trình duyệt; không tuyên bố đã in hoặc tải chỉ vì iframe có `src`.
6. **P1 / FR-019-06 — Trang PDF dễ đọc (chỉnh theo ảnh chủ dự án):** Trên phiếu bán hàng, tên sản phẩm và SKU phân cấp, số lượng/các cột VND thẳng hàng, số tiền dễ đọc và đường phân dòng không đè chữ; tổng phải thu sau bảng. Báo cáo dùng cùng quy tắc bảng nhưng giữ summary trước bảng. Giữ nguyên số liệu, text, CSV, phép tính và phân quyền; không biến điện thoại/mã thành số tiền. Bảng dài sang trang không mất dòng/header.

## Clarify — đối chiếu với source

- Tên “hóa đơn” trong yêu cầu mới được hiểu là **phiếu bán hàng** đã có, không phải hóa đơn điện tử/VAT; giữ nhãn pháp lý hiện tại (owner decision trước).
- `DocumentPreviewDialog` nhúng `iframe` PDF, chỉ có Tải CSV (báo cáo) và Đóng trong header; `pdf-documents.ts` tạo PDF bằng `pdf-lib` + Be Vietnam Pro, `document-data.ts` dùng cùng DTO cho CSV/PDF. Backend báo cáo có `limit=50`, tối đa 50.000 event; `loadReportForExport` hiện ghép tối đa 500 nhóm, phát hiện một số thay đổi giữa trang nhưng **không phải snapshot giao dịch**. Không mở rộng backend trong feature này.
- Báo cáo có 0 nhóm vẫn có summary theo kỳ; trên viewer phải ghi “Không có nhóm trong kỳ đã lọc”, không biến null thành 0. Phiếu không cung cấp CSV trong UI mới dù utility legacy còn dùng cho test/dữ liệu; không sửa nghiệp vụ snapshot.
- In/tải từ toolbar trình duyệt; ứng dụng không tự gọi `print()` và không biết thao tác native có hoàn tất không. Trình duyệt không hỗ trợ PDF nhúng có thể không hiện toolbar; phải kiểm trên môi trường dùng thật.

## Acceptance

- Báo cáo mặc định và tổ hợp lọc: URL/applied filters, PDF, CSV cùng kỳ và nhóm; đổi draft chưa áp dụng không đổi file; đổi applied filter khi mở viewer không tái dùng file cũ.
- PDF 1 và nhiều trang: PDF tiếng Việt; nếu trình duyệt hỗ trợ, kiểm thanh native chuyển trang/zoom/tải/in và đối chiếu file được tải; không có thumbnail/fullscreen tùy chỉnh.
- Phiếu hai order khác nhau: đúng mã/tiền/địa chỉ từng order, không nút CSV, không nhãn hóa đơn thuế.
- Phiếu 6 dòng như ảnh: tên dài xuống dòng không chạm cột số, SKU ở dòng riêng, tiền có dấu phân nhóm, đường kẻ giữa hàng; một trang A4 với dữ liệu thử vừa trang. Nhiều dòng: sang trang giữ đủ sản phẩm, lặp header; đối chiếu mọi số tiền với DTO/CSV gốc.
- Empty, lỗi mạng/tạo PDF, close/reopen, permission ADMIN vs STAFF/CUSTOMER/guest; mobile/keyboard/Escape/focus. Chỉ đánh dấu đạt sau khi có test và browser thật; không dùng mock làm bằng chứng dữ liệu local thật.

## Ngoài phạm vi

Không tạo route/tab/history, bộ lọc mới, schema/API ghi, phát hành hóa đơn pháp lý, dịch vụ PDF bên ngoài, thay công thức báo cáo hoặc payment/kho/order.
