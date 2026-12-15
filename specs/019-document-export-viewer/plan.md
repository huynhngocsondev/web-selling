# Kế hoạch 019 — PDF viewer và export ADMIN

**Spec:** [spec.md](spec.md) · **R-10/R-12** · **15/12/2026**

## Plan — kỹ thuật và design

- **Cập nhật 15/12 theo chỉ dẫn mới nhất:** không dùng PDF.js ở runtime client hoặc worker/canvas/toolbar riêng. React 19, Tailwind 4 và Radix Dialog giữ nguyên; `pdf-lib` + Be Vietnam Pro tạo PDF, `iframe` nhúng blob URL; Chromium/Edge quyết định thanh trang/zoom/tải/in. `pdfjs-dist` chỉ còn là devDependency ở client để unit test đọc PDF và dependency riêng của server (parser tỉnh/thành); không bị xóa khỏi server.
- Modal dùng token sẵn có, tiêu đề/kỳ, Đóng và Tải CSV chỉ ở báo cáo. Rộng 60vw từ `lg`, dưới `lg` trừ lề 2rem; PDF chiếm vùng còn lại. Không nhân đôi nút native; mobile và trình duyệt không hỗ trợ PDF có thể không hiện toolbar.
- `DocumentPreviewDialog` dựng PDF một lần theo `data` đang mở, cấp đúng byte cho Blob URL, revoke khi đóng/đổi data; trạng thái preparing/error/retry của PDF, lỗi CSV tách riêng. CSV UTF-8 BOM từ cùng report DTO; tên CSV từ `filenameBase` chụp lúc mở. Toolbar native có thể đặt tên tải PDF theo blob UUID — chưa có response `Content-Disposition` hay route file riêng để kiểm soát tên.
- `AbortSignal`/request epoch ở report loader để hủy chuỗi fetch hoặc bỏ response cũ; order wrapper dùng epoch guard. Không tạo PDF trước khi mở, không thay API/MongoDB/nghiệp vụ. Cần thử Chrome/Edge thật, in/tải và khả năng PDF hiển thị; iframe `load` không phải bằng chứng render/in thành công.
- **Bổ sung trang in 15/12:** chỉ đổi `pdf-documents.ts`/tag `kind` trong data in để phân biệt bố cục phiếu và báo cáo. A4, font Be Vietnam Pro hiện có; cột bảng 44/13/20/23, tên sản phẩm trên SKU, header nền nhạt, hàng tính theo số dòng thực; số lượng giữa cột và tiền căn phải. Chỉ định dạng số nguyên VND lúc vẽ PDF; điện thoại/mã và CSV giữ nguyên. Phiếu chuyển totals xuống sau bảng, nhấn “Tổng phải thu”; báo cáo giữ summary trước bảng. Dùng PDF.js **test-only** đọc chữ/trang; fixture PDF.js canvas `TEST_ONLY` để kiểm hình do plugin nhúng trong browser tích hợp chưa hiển thị đầy đủ.

## Constitution check

- I: spec 019 tách yêu cầu owner / thuật ngữ phiếu bán hàng / lựa chọn kỹ thuật.
- II: API ADMIN hiện hành là nguồn tiền và ranh giới quyền, file phía client chỉ tái biểu diễn.
- III: không ghi kho/order/payment, null không ép 0, giá vốn ước tính và tiền thực thu giữ nguyên.
- IV/V: task có R-10/R-12, test và browser ghi bằng chứng thật, thiếu criterion vẫn mở.

## Tasks / Analyze / Verify

Chi tiết trong [tasks.md](tasks.md); đối chiếu đầy đủ FR-019-01..05 trước và sau triển khai. Test client/unit + build/typecheck/format/lint nếu có; browser desktop/mobile/keyboard/print/download trực tiếp trên fixture hoặc phiên ADMIN thực, ảnh trước/sau chỉ khi thực chụp; cập nhật docs và STATUS. Không commit/push.
