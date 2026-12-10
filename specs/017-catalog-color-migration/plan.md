# Kế hoạch 017 — Chuẩn hóa mẫu màu catalog

Nguồn: [spec](spec.md), R-02, kiến trúc 016; 10/12/2026. Kế hoạch chốt: chạy resolver cũ một lần trên toàn catalog local, dry-run CLI với danh sách sinh ra, diễn tập apply/rollback/replay trên `_test`, backup và ghi đúng `Product.colorSamples`, đọc lại toàn collection nghiệp vụ, rồi bỏ mapping khỏi runtime và cập nhật fixture seed. Giữ ID, thuộc tính, ảnh, giá, tồn, Cart và Order. Phương án đổi tên/ảnh bên dưới là lịch sử, không dùng.

## Summary / Technical Context

CLI TypeScript dùng driver MongoDB trong Mongoose hiện cài; local `127.0.0.1:27017/rs0`, Node.js, không dependency mới. Đọc collection Product/Variant; tái dùng chuẩn hóa thuộc tính của backend. Audit tự thống kê JSON cũ nhưng không dùng mã fallback làm đề xuất.

## Constitution Check

Đáp ứng R-02, không đổi route/API/schema/kho/thanh toán. Tool phân biệt báo cáo chỉ đọc, ghi đã duyệt và diễn tập DB biệt lập. Chỉ đề xuất HEX có chứng cứ theo từng sản phẩm. Trước write lưu bản sao field có thể restore; MongoDB transaction bảo vệ cả đợt khi dữ liệu thay đổi.

## Thiết kế / Project Structure

- `server/src/cli/migrate-catalog-color-samples.ts`: audit/dry-run mặc định, in báo cáo trước/sau với trạng thái ảnh/SKU. Chỉ đọc đề xuất `{ productId, value, hex, evidence }` từ file riêng. File kế hoạch chứa đích, trước/sau và phiên bản Product; lệnh apply/rollback phải nhận đúng SHA-256. Apply lưu lại nguyên file kế hoạch gốc làm backup trước khi ghi.
- Dùng điều kiện hiện trạng field + `lifecycleVersion` mà thao tác SKU/ADMIN đang cập nhật. Không ghi đè mẫu cũ; giao dịch đảo chỉ khôi phục ảnh chụp field của những Product thuộc đợt khi mẫu và phiên bản còn khớp. So khớp cả trường hợp field ban đầu không tồn tại. Không backup/restore toàn DB để thay một field.
- `server/test/integration/catalog-color-migration.test.ts`: chạy CLI qua replica set mới, đối chiếu collection ngoài phạm vi, preserve, replay, drift, rollback, cùng tên khác sản phẩm.
- Pha sau duyệt: nhập dữ liệu đã xác minh, kiểm readback, rồi giản lược `client/src/catalog/swatch-color.ts` và gỡ JSON; cập nhật kiểm thử và fixture picker, không đổi các source seed có màu chỉ minh họa thành mã giả.
- Báo cáo duyệt trước ghi là HTML offline với ảnh catalog nhúng và bản đề xuất máy đọc được ngoài Git. CLI hiện chỉ ghi `Product.colorSamples` cho **tên đang tồn tại**. Nếu chủ dự án duyệt đổi tên/gắn ảnh Bolero, cần mở rộng bước dry-run và giao dịch để xác thực tổ hợp, backup/rollback cả trường SKU được phép sửa, kiểm liên kết hiện hữu và diễn tập `_test` trước khi ghi local. Không chạy CLI hiện tại với các tên chưa tồn tại.

## Phân tích

Mỗi FR có task và tiêu chí tương ứng. Các mã cũ chỉ được xuất để so sánh, không đi vào write qua ngầm định. Approval và gỡ JSON là hai việc riêng: một lần chạy không đồng nghĩa toàn bộ màu được xác minh. Số liệu local không đại diện Atlas.
