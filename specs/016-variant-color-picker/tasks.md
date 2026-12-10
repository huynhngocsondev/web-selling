# Tasks

**Kết thúc 016 trong phạm vi Color Picker theo xác nhận của chủ dự án ngày 10/12/2026.**
- [x] T1 Schema + validation + transaction + DTO, kiểm API: hai SKU chung màu, hai tên cùng HEX, xóa, sai HEX, thiếu tên, tên cũ, rollback khi trùng tổ hợp và giữ SKU/giá.
- [x] T2 Inline picker trong VariantEditor; Chrome/API `_test` kiểm giá trị ban đầu trống, nhập sai, chọn mã, lưu/tải lại, sửa HEX và bỏ thay đổi. Xóa metadata đã kiểm ở API.
- [x] T3 Ưu tiên metadata trong shared swatch, kiểm ba bề mặt, geometry responsive và hành trình mua trên Chrome.
- [ ] T4 Nghiệm thu hồi quy toàn site: ba E2E vẫn đỏ, cùng điểm lỗi trên baseline Git `ea66303` và working tree. Không coi việc phân loại được nguyên nhân là ba test đạt.
- [x] T4a Đối chiếu spec/plan/data-model với model, transaction, DTO, dialog và shared swatch; kiểm API cũ, isolation giữa hai sản phẩm, hai phiên ADMIN ghi đồng thời, rename, archive/restore, tái dùng tên và xóa HEX. Bằng chứng: `server/test/integration/catalog-variants.test.ts`, `client/test/variant-selection.test.ts`.
- [x] T4b Rerun Chrome luồng picker thật trên `_test`, client/catalog tests, typecheck/build và đối chứng ba smoke nguyên bản. Chi tiết tại `docs/STATUS.md`.

## Technical debt ngoài 016 — T4 toàn site

Cart integration là kiểm tra riêng với ba smoke bên dưới. Lượt cuối trên `_test` kết thúc exit 1: worker `cart-guest.test.ts` bị dừng ở giới hạn 15 phút, không ghi nhận suite pass. Chưa xác định nguyên nhân worker không thoát.

| Smoke chưa đạt | Điểm dừng giống nhau trên `ea66303` và mã hiện tại |
|---|---|
| `catalog-lifecycle` | Dòng giỏ có `unitPriceVnd:null` hiện lý do thiếu giá; test chờ lý do SKU lưu trữ. |
| `checkout-flow` | Link đăng nhập được click dẫn đến `/login`; assertion đợi `returnTo=/checkout` của luồng qua dialog. |
| `wishlist-recently-viewed` | Fixture thiếu enrichment/`reviewSummary`; guard từ chối DTO, không render tiêu đề chi tiết. |
