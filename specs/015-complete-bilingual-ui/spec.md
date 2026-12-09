# Feature Specification: Hoàn tất song ngữ giao diện Việt / Anh

**Feature directory**: `specs/015-complete-bilingual-ui` (không tạo/chuyển nhánh Git)
**Created**: 2026-12-09
**Status**: Implementing — chưa nghiệm thu toàn site
**Input**: Chủ dự án yêu cầu kế hoạch, tasks bằng Spec Kit và hoàn thiện song ngữ cho **toàn bộ màn hình**.

## Nguồn và ranh giới

- **Đã chốt bởi chủ dự án**: hai ngôn ngữ Việt/Anh trên Storefront, Auth, CUSTOMER, STAFF, ADMIN; tệp dịch theo màn hình/chức năng; tham chiếu cách tổ chức locale trong `C:\bee-fe\bee-fe\bee-sloop-admin\src`. Nút ngôn ngữ bấm một lần để đổi trực tiếp Việt ↔ Anh, có hình cờ của ngôn ngữ đang chọn (chỉ dẫn bổ sung 10/12/2026). Không dịch tên sản phẩm/danh mục, nội dung review, địa chỉ, ghi chú và dữ liệu người dùng do API trả; không đổi nghiệp vụ, quyền hoặc contract tiền/kho.
- **Hiện trạng code**: `i18next`/`react-i18next`, 14 namespace, mặc định `vi`, `localStorage`, `html.lang`, format helper và nhiều màn hình đã được nối; `docs/STATUS.md` liệt kê rõ những màn hình còn thiếu. Namespace có khóa nhưng UI chưa dùng không phải là đã xong.
- **Giải pháp triển khai**: tái dùng các namespace theo chức năng, dịch text do client tạo; chỉ ánh xạ lỗi backend bằng **mã có ý nghĩa đã xác nhận**, giữ nguyên nội dung server khi chưa có ánh xạ thay vì đoán theo chuỗi. Không thêm endpoint hay dữ liệu DB.
- **Liên kết yêu cầu**: trình bày xuyên R-01 (role/auth), R-02/R-14 (catalog/review), R-03 (kho), R-04 (giỏ), R-05 (checkout), R-06…R-10 (thanh toán/hạn/đơn/hủy), R-11 (phí giao), R-12 (thống kê) và R-13 (toast); feature 015 chỉ là lớp hiển thị, không thay yêu cầu nghiệp vụ gốc.

## User Scenarios & Testing

### US1 — Chọn và duy trì ngôn ngữ qua mọi layout (P1)

Guest hoặc người dùng đã đăng nhập chọn English/Tiếng Việt và tiếp tục qua navigation, mở URL trực tiếp, reload, Back và đăng xuất mà vẫn thấy đúng ngôn ngữ giao diện, `html.lang` phù hợp.

**Kiểm độc lập**: đổi ngôn ngữ từ mỗi shell, đóng/mở route public và protected; không có lựa chọn lưu thì mặc định Việt kể cả trình duyệt đang dùng tiếng Anh.

1. Chưa lưu ngôn ngữ → tải `/login` hoặc `/` → UI tiếng Việt, `html.lang=vi`.
2. Chọn English ở Storefront → đi `/products`, `/cart`, đăng nhập và vào route theo role → text UI tiếng Anh, lựa chọn giữ sau reload.
3. Chọn lại Việt hoặc khi storage không khả dụng → UI vẫn hoạt động, chỉ lựa chọn không lưu được khi storage bị chặn.

### US2 — Mua hàng và theo dõi đơn CUSTOMER (P1)

CUSTOMER xem catalog/đánh giá, giỏ, checkout, danh sách/chi tiết đơn, hủy/trả/hoàn và VNPAY Return/simulator (khi capability hợp lệ) bằng ngôn ngữ đã chọn. Tất cả label, status, hành động, giải thích, validation, loading/empty/error, aria/tooltip do client tạo nhất quán.

**Kiểm độc lập**: fixture `_test` hoặc mock DTO có đủ trạng thái để chuyển ngôn ngữ trên `/orders/:id`, form trả, trạng thái payment/refund; mã, quantity, VND, deadline và dữ liệu user/API không đổi.

1. Chuyển English khi chi tiết đơn đang mở → text UI đổi, `PAID` vẫn là payment PAID, `CANCELLED` vẫn là order CANCELLED, không biến hoàn đã ghi thành chưa thu tiền.
2. Đổi ngôn ngữ tại form trả → validation và nhãn lý do đổi, payload vẫn gửi cùng reason code và dữ liệu khách nhập.
3. Return VNPAY chỉ hiển thị trạng thái, không thay đổi settlement và không giả báo đã thu tiền.

### US3 — Nghiệp vụ kho và vận chuyển STAFF/ADMIN (P1)

STAFF/ADMIN đọc, lọc và làm việc trên tồn, phiếu nhập/xuất, mở tồn đầu kỳ, điều chỉnh, biến động, hàng đang giao/trả, giá vốn (ADMIN) và vận chuyển (ADMIN) bằng ngôn ngữ đã chọn.

**Kiểm độc lập**: từng route có trạng thái list/detail/form/confirm/unsaved/empty/error; đổi ngôn ngữ không đổi SKU, số lượng, quyền POST hay trạng thái chứng từ.

1. Chọn English trong STAFF layout → các list và editor kho cùng English; catalog SKU/diễn giải API vẫn nguyên văn.
2. Chọn English trong ADMIN → phí/tồn/giá vốn dùng số và VND theo locale, quyền ADMIN/STAFF vẫn do backend quyết định.

### US4 — Quản trị catalog, đơn, thanh toán, hoàn và báo cáo (P1)

ADMIN có thể tìm/sửa category, product, variant, duyệt review, quản lý voucher, order, reconciliation, refund, shipping và báo cáo mà không gặp text UI tĩnh tiếng Việt khi chọn English. Không dịch nội dung từ server và không suy ra tình trạng tài chính.

**Kiểm độc lập**: audit list/editor/dialog/badge/toast/form cho từng route ADMIN, đặc biệt `AdminOrderDetailPage`, `AdminPaymentsPage`, `AdminRefundsPage`, `AdminReturnsPage`.

1. Dùng English mở đơn đã hủy nhưng payment PAID/đã hoàn → nhãn thanh toán, số đã hoàn và nhu cầu đối soát tách riêng, không thay dữ liệu nghiệp vụ.
2. Đổi ngôn ngữ khi đang mở dialog editor → label, lỗi client, action và tooltip đổi; unsaved guard, focus và dữ liệu nháp giữ nguyên.

### US5 — Khả năng đọc được và nghiệm thu xuyên route (P2)

Với mỗi vai trò, UI hai ngôn ngữ hoạt động ở desktop và 360px, keyboard/focus/live status/reduced motion giữ nguyên; không có khóa i18n thô hoặc tiếng Việt tĩnh còn lại trong English (ngoại trừ dữ liệu API/user và tên riêng).

**Kiểm độc lập**: ma trận route/role theo `client/src/App.tsx`; browser reload/Back/logout, dịch title/alt/aria/placeholder và kiểm lỗi/empty; test tự động kiểm namespace và mã trạng thái quan trọng.

## Edge Cases

- Session hết hạn/guest mở URL role khác: guard/redirect giữ nguyên, màn hình giải thích theo ngôn ngữ đang chọn; backend vẫn kiểm quyền.
- API trả tiếng Việt không có mã lỗi đáng tin: giữ nguyên thông báo thật, không giả lập bản dịch. Ghi giới hạn và bổ sung mapping khi có code.
- Giá trị category/product/SKU, review title, free-text và evidence vẫn nguyên bản, dù chứa tiếng Việt.
- Dữ liệu thanh toán mô phỏng phải giữ nhãn "mô phỏng"/"simulated" và không được hiểu là tiền thật.
- Thiếu key, key động không hợp lệ, lỗi storage, ngày không hợp lệ và giá trị tiền lớn: fallback an toàn, không thay nghiệp vụ; kiểm bằng test.

## Requirements

- **FR-015-01** (R-01): UI có nút bấm đổi trực tiếp Việt/Anh tại bốn shell, cờ thể hiện ngôn ngữ hiện tại và tên/tooltip mô tả ngôn ngữ đích; mặc định Việt, lưu lựa chọn ở browser, cập nhật `html.lang`; không thêm profile API.
- **FR-015-02** (R-01…R-14 theo màn hình liên quan): mọi chuỗi hiển thị **do client sở hữu** trên route hiện có phải có bản Việt và Anh ở namespace thích hợp, bao gồm dialog/alert/toast/aria/title/alt, loading/empty/validation.
- **FR-015-03** (R-02/R-03): không dịch hoặc ghi đè dữ liệu catalog/SKU/địa chỉ/review/ghi chú/snapshot do API hoặc người dùng cung cấp; mã trạng thái, ID, request payload không thay.
- **FR-015-04** (R-03/R-08/R-09): nhãn trạng thái nghiệp vụ có mapping chính xác; order/payment/refund/reservation/stock là các khái niệm riêng, không gộp hay suy diễn.
- **FR-015-05** (R-07/R-08): số, ngày, VND và deadline được trình bày theo locale hiện hành mà không đổi giá trị backend hay timezone đã quyết định.
- **FR-015-06** (R-01…R-14 theo màn hình liên quan): không thay navigation, quyền backend, checkout, settlement, refund, inventory mutation, API contract hoặc dữ liệu DB.
- **FR-015-07** (R-01/R-13): thông báo lỗi backend chỉ dịch theo error code đã xác nhận; với code chưa biết giữ nội dung gốc (có thể tiếng Việt) và ghi giới hạn, không đoán theo message.
- **FR-015-08**: mỗi route/role có kiểm tra hai locale, desktop/360px, URL trực tiếp/reload/Back, expired session và focus/keyboard; không đánh dấu xong theo việc có tệp dịch.

### Key Entities

- `AppLanguage`: `vi | en`, lựa chọn local ở trình duyệt, không lưu MongoDB.
- `TranslationKey`: namespace theo tính năng và khóa lá có bản hai phía.
- `DisplayValue`: bản dịch nhãn hoặc format của giá trị backend; dữ liệu nghiệp vụ gốc không thay.

## Success Criteria

- **SC-015-01**: 100% route ở `client/src/App.tsx` có checklist kiểm tất cả trạng thái UI client-owned trong hai ngôn ngữ; không còn nhãn tĩnh Việt ở English.
- **SC-015-02**: kiểm namespace đều có cùng tập key, không còn key thô hoặc fallback sang Việt do thiếu key.
- **SC-015-03**: các smoke flow guest/CUSTOMER/STAFF/ADMIN đổi ngôn ngữ, reload, Back và role guard đều đạt; 360px không tràn và keyboard/focus hoạt động.
- **SC-015-04**: client typecheck, unit, build, diff-check đạt; các test nghiệp vụ bị ảnh hưởng trực tiếp vẫn đạt; log và STATUS phân biệt mock, `_test`, browser và giới hạn chưa kiểm.

## Assumptions

- Không mở rộng sang đa ngôn ngữ dữ liệu database, CMS hoặc email/server-generated documents.
- Dùng cấu trúc i18n và token UI đã triển khai; không đổi style/layout nếu câu English không gây lỗi.
- Không dùng giao dịch VNPAY thật hoặc ghi production để thử bản dịch.
