# Research — Feature 015

## Hiện trạng và nguồn đối chiếu

- Tham chiếu thực tế `C:\bee-fe\bee-fe\bee-sloop-admin\src\i18n\i18n.ts`: import JSON `vi/en` theo namespace, đăng ký trong `resources`, kết hợp `i18next` và `react-i18next`. Dự án này đã triển khai cùng mẫu trong `client/src/i18n/`; không copy nghiệp vụ/tên namespace của app tham chiếu.
- `client/src/App.tsx` là danh mục route thật, khác bản đồ mục tiêu của `docs/WEBSITE_BLUEPRINT.md`; ma trận nghiệm thu phải lấy từ code hiện tại, đối chiếu vai trò và lối navigation theo blueprint.
- `docs/STATUS.md` cho biết một số nhóm đã nối một phần; `client/src/locales/{vi,en}` có khóa nhưng nhiều screen chưa gọi `t(...)`. Do đó task tách rõ nối UI và kiểm hai phía.
- Không có nhu cầu migration MongoDB hay thay server DTO/endpoint. Error `AuthApiError` có `code`, `status`, `details`; chỉ sử dụng code được xác nhận, không dịch theo nội dung message.

## Quyết định triển khai

| Câu hỏi | Chốt cho feature | Vì sao |
|---|---|---|
| Mặc định ngôn ngữ? | `vi` khi chưa lưu; English chỉ khi đã chọn | Quyết định owner, không suy từ browser locale |
| Đổi ngôn ngữ có thay dữ liệu API? | Không | Tên sản phẩm/danh mục, review, ghi chú là dữ liệu người dùng |
| Status unknown? | Fallback mã hoặc nhãn trung tính, không tự gán business state | Tránh diễn giải sai paid/cancel/refund |
| Lỗi backend chưa có code? | Giữ nguyên message và nêu giới hạn | Không có bản dịch ngữ nghĩa đáng tin |
| Test gateway? | No real payment, fixture `_test` guarded hoặc đọc-only | Thay đổi chỉ UI |
| Namespace? | Dùng hiện có, mở rộng theo screen và shared `common` | Tránh bộ dictionary toàn cục khó kiểm |

## Chưa phải bằng chứng hoàn tất

Typecheck/130 unit/build ở mốc `docs/STATUS.md` mới chứng minh mã cũ biên dịch; không chứng minh toàn site đã dịch. Lượt browser local trước chỉ thấy API không kết nối. Nghiệm thu feature đòi ma trận screen/state/role và browser hoặc ghi rõ thiếu bằng chứng.
