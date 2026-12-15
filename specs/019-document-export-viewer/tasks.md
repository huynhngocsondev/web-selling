# Tasks 019 — R-10/R-12

- [x] T001 Khảo sát code/API, docs, Spec Kit; tạo spec 019 không ghi đè 001–018.
- [x] T002 Clarify phiếu bán hàng ≠ hóa đơn điện tử/VAT; kiểm API report limit và reuse CSV/PDF.
- [x] T003 Lập plan, cập nhật sang PDF nhúng native theo chỉ dẫn mới nhất; phân loại rủi ro toolbar/print/browser.
- [x] T004 Bỏ PDF.js client/worker/canvas/toolbar riêng; nhúng PDF bằng iframe blob URL, cleanup khi đóng (khả năng hiển thị native chưa nghiệm thu).
- [x] T005 CSV cùng DTO báo cáo, PDF một lần/URL blob; tải/in PDF giao cho trình duyệt (chưa kiểm thực tế).
- [x] T006 Đổi hai entry point/locale, chốt filename/filter, phiếu không CSV; không đổi form/report logic.
- [x] T006b Chỉnh trang PDF theo ảnh: phân cấp tên/SKU, nhịp hàng và đường kẻ, format VND chỉ lúc vẽ, tổng phiếu sau bảng; fixture `TEST_ONLY` + unit bố cục.
- [ ] T007 Unit: PDF/CSV, paginator/filter, 0 nhóm, multi page, cleanup/cancel, role regression.
- [ ] T008 Client test/typecheck/build/format check, kiểm lint có script hay không, server test liên quan.
- [ ] T009 Browser Chrome/Edge desktop+mobile, keyboard/Escape/focus, PDF/CSV download, native print/trang/zoom, lỗi; chụp trên hai trang ADMIN.
- [ ] T010 Analyze spec-plan-tasks/acceptance, cập nhật REQUIREMENTS/ACCEPTANCE/BLUEPRINT/UI_GUIDELINES/STATUS với bằng chứng và hạn chế.

**Không đánh dấu hoàn thành T009/T010 hoặc toàn feature nếu browser/print/role chưa được kiểm.** Chủ dự án cho phép commit/push riêng mã xuất file Feature 019; không đưa Docker vào commit.

### Analyze 15/12/2026

**Cập nhật sau khi đổi sang native embed:** FR-019-01/02 code/API reuse và unit đã đối chiếu, chưa browser ADMIN dữ liệu thật; FR-019-03 PDF tạo một lần, CSV cùng report DTO và loadReportForExport kiểm trang/epoch, không transaction snapshot; FR-019-04 fixture có iframe blob nhưng bản chụp trong browser tích hợp mới thấy nền tối/toolbar chưa hoàn chỉnh, chưa xác nhận trang PDF, tải/in; FR-019-05 chưa STAFF/CUSTOMER hoặc screen reader. Bằng chứng PDF.js canvas/zoom/thumbnail trước đó chỉ là lịch sử thiết kế bị thay, không phải bằng chứng native. Không đánh dấu T007–T010 đạt.
