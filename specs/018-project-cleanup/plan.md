# Kế hoạch 018 — Dọn mã và chuẩn hóa định dạng

- Chụp baseline từ Git index bao gồm 017. Không stage, giữ hash của index; dùng bản archive tách biệt cho baseline, MongoDB local `_test` cho suite có ghi.
- Rà TypeScript unused diagnostics, entry points/import động/package scripts, asset và selector ở source, test và tài liệu. Kiểm side effect trước khi xóa import. Phân nhóm SAFE/REVIEW/KEEP; báo cáo căn cứ.
- Giữ lint hiện có; nếu không có chỉ chạy compiler/formatter. Dùng một devDependency Prettier cố định ở root với cấu hình theo convention, bỏ qua lockfile, generated, vendor, dữ liệu nhạy cảm, report và lịch sử Spec Kit.
- Chụp snapshot sau dọn, trước format; phân loại diff và so AST/CSS/JSON theo cấu trúc để phân biệt thay đổi chức năng với trình bày. Chạy lại suites và Chrome độc lập.
- Constitution: chỉ sửa mã không ảnh hưởng R-02/R-06–R-10, không ghi dữ liệu thật và không đổi feature trước.
