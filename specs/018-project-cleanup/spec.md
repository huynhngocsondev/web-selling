# 018 — Dọn mã và chuẩn hóa định dạng

## Phạm vi

Rà cả repository, gồm UI, API/CLI, test, cấu hình, dependency, asset, CSS và tài liệu dẫn tới các entry point. Không đổi nghiệp vụ R-02/R-06–R-10, giao diện, quyền, endpoint, schema hoặc dữ liệu. Giữ đặc tả lịch sử và nội dung staged 017.

## Hành trình và tiêu chí

1. **FR-018-01:** Người bảo trì có thể kiểm định dạng bằng một lệnh. Dùng một phiên bản formatter cố định; bỏ qua artifact, generated, backup, báo cáo dữ liệu, lockfile và tài liệu lịch sử. Nghiệm thu: `npm run format:check` đạt toàn bộ source/config trong phạm vi.
2. **FR-018-02:** Chỉ xóa mục SAFE sau khi đối chiếu tham chiếu tĩnh, động, cấu hình, dữ liệu và công cụ. Giữ mục REVIEW chưa đủ chứng cứ; KEEP là public contract, fallback hợp lệ, kiểm tra an toàn, log hoặc artifact còn cần. Nghiệm thu: từng nhóm xóa có căn cứ và danh sách file; index cũ giữ nguyên.
3. **FR-018-03:** Chạy baseline trên cây có toàn bộ 017, kiểm lại sau cleanup và formatting với DB `_test`. Báo lỗi cũ tách lỗi mới, không sửa assertion để đổi kết quả. Nghiệm thu: đối chiếu unit, integration, build, browser và kiểm tra riêng luồng màu; giữ mục chưa kiểm được ở trạng thái mở.

## Làm rõ

- Không chạy ghi trên `furniture_dev`/production. Không commit/push/deploy hoặc stage thay cho người dùng.
- Không di chuyển folder hàng loạt; không chuẩn hóa bộ dữ liệu lịch sử hoặc spec cũ. Chỉ format source/config do dự án duy trì.
- Rà formatting độc lập với thay đổi hành vi bằng đối chiếu TypeScript AST và build/test.
