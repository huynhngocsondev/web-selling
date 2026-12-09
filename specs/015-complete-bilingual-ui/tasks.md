# Tasks: Hoàn tất song ngữ giao diện Việt / Anh

**Input**: [spec](spec.md), [plan](plan.md), [research](research.md), [data model](data-model.md), [UI contract](contracts/ui-localization.md), [quickstart](quickstart.md).
**Checklist semantics**: `[x]` chỉ khi có code/tài liệu và kiểm chứng tương ứng; `STATUS.md` là bằng chứng thực tế. 14 namespace và nhiều screen đã nối từ trước feature 015 nhưng **không tự động tick các nhiệm vụ nghiệm thu**.
**Trace**: mỗi story map FR-015/ R-xx trong `spec.md`. Không đổi API/role/payment/stock; không dùng provider hoặc production data để kiểm i18n.

## Phase 1: Setup & Spec Kit artifacts

- [x] T001 [US1] Tạo feature bằng `.specify/scripts/powershell/create-new-feature.ps1`, cấu hình `.specify/feature.json`, giữ Git branch `main`.
- [x] T002 [US1] Ghi spec/plan/research/data-model/contract/quickstart trong `specs/015-complete-bilingual-ui/` theo `.specify` templates; đối chiếu `docs/PROJECT.md`, `docs/REQUIREMENTS.md`, `docs/STATUS.md`, constitution và code routes.
- [x] T003 [US1] Chạy `setup-plan.ps1`, `check-prerequisites.ps1 -RequireSpec`, `setup-tasks.ps1`; xác nhận danh sách artifacts.

## Phase 2: Foundation / audit (FR-015-01…08)

- [ ] T004 [US1] Kiểm định initial language, storage unavailable, `html.lang`, bốn shell và reload/Back/logout trong `client/src/i18n/index.ts`, `client/src/components/LanguageSwitcher.tsx` và `client/src/layouts/*`; bổ sung test `client/test/i18n-cart.test.ts`. Nút chuyển trực tiếp/cờ hiện tại và SSR hai trạng thái đã có test; còn kiểm tương tác browser bốn shell.
- [ ] T005 [US5] Viết kiểm tra *mọi* namespace/key parity, key dynamic và fallback không tràn sang Việt; phân loại 41 file ứng viên và string ASCII còn hardcode UI trong `client/src`, không tính comment/regex/API data; test trong `client/test/`.
- [ ] T006 [US5] Lập bảng trạng thái UI route/role/state từ `client/src/App.tsx` và shell nav trong `specs/015-complete-bilingual-ui/quickstart.md` (không coi tên tệp là bằng chứng đã đọc).
- [ ] T007 [US5] Kiểm formatting `client/src/lib/format.ts` cho date/number/VND/timezone/report chart; test overflow của label và số lớn, không đổi snapshot/amount backend.

**Checkpoint**: foundation và test cảnh báo thiếu key sẵn sàng; các story sau độc lập từng slice.

## Phase 3: US2 — CUSTOMER catalog, order, return (FR-015-02…07; R-02/R-04…R-10/R-14)

- [ ] T010 [US2] Audit cả input/review/SEO/lifecycle/variant và helper tại `client/src/catalog/ReviewsSection.tsx`, `review-display.ts`, `variant-attributes.ts`, `product-seo.ts`, `client/src/locales/{vi,en}/catalog.json`; giữ review/title/attributes từ API nguyên bản.
- [ ] T011 [US2] Dịch toàn màn `/orders/:id` ở `client/src/orders/OrderDetailPage.tsx`, `FailedDeliveryReturnPanel.tsx`, `OrderInTransitPanel.tsx`, `ReturnRequestsPanel.tsx` và `client/src/locales/{vi,en}/order.json`; kiểm hủy/PAID/refund/receipt tách biệt. Code và kiểm key/nhãn đã có; **chưa tick** vì chưa kiểm trình duyệt route/states có dữ liệu.
- [ ] T012 [US2] Kiểm `client/src/checkout/`, `client/src/cart/`, `/payments/vnpay/return`, `/payments/simulator/:orderId`, account/wishlist/history cho tất cả empty/error/dialog/aria/tooltip, không chỉ happy path; bổ sung test hai ngôn ngữ.
- [ ] T013 [US2] Browser fixture CUSTOMER: switch in-place, URL trực tiếp/reload/Back, return/validation/payload unchanged, session expiry, 360px và focus; ghi `docs/STATUS.md` theo bằng chứng thực.

## Phase 4: US4 — ADMIN financial and orders (FR-015-02…07; R-08…R-10)

- [ ] T020 [US4] Dịch `client/src/orders/AdminOrderDetailPage.tsx`, `CodDeliveryReconciliationPanel.tsx` và shared `client/src/payments/admin-financial-utils.ts`; giữ nguyên rule đối soát/cancel/payment/refund.
- [ ] T021 [US4] Dịch danh sách/chi tiết/reconciliation tại `client/src/payments/AdminPaymentsPage.tsx` và `client/src/locales/{vi,en}/payment.json`; chỉ đổi display, không thay API/settlement.
- [ ] T022 [US4] Dịch refund list/detail/evidence/return tại `client/src/payments/AdminRefundsPage.tsx`, `AdminReturnsPage.tsx`, `AdminRefundEvidencePicker.tsx`, `RefundAttemptPanel.tsx`, cùng `payment.json`; phân biệt pending/actual transferred/due.
- [ ] T023 [US4] Rà báo cáo/voucher/dashboard (`client/src/reports/`, `client/src/admin/AdminVouchersPage.tsx`, `client/src/pages/AdminDashboardPage.tsx`) kể cả chart, CSV nếu có, toast và pagination; thêm test key/value.
- [ ] T024 [US4] Browser ADMIN: CANCELLED+PAID+đã hoàn, receipt muộn, filter/confirm/dialog, đổi locale giữa chừng, 360px/keyboard/role guard và reload; dùng `_test`/mock minh bạch.

## Phase 5: US3 — STAFF/ADMIN inventory & shipping (FR-015-02…06; R-03/R-11)

- [ ] T030 [US3] Dịch `client/src/inventory/InventoryBalancePage.tsx`, `InventorySkuPickerDialog.tsx`, `InventoryOpeningPage.tsx`, `InventoryAdjustmentPage.tsx`, `client/src/locales/{vi,en}/inventory.json`, gồm danh sách, dialog, lỗi, form.
- [ ] T031 [US3] Dịch editor `client/src/inventory/InventoryReceiptEditorPage.tsx`, `InventoryIssueEditorPage.tsx` cho STAFF/ADMIN; test SKU, draft/post và unsaved guard không thay.
- [ ] T032 [US3] Dịch `client/src/inventory/InventoryInTransitPage.tsx`, `InventoryCostPage.tsx`, `ReturnHandlingPage.tsx` và trạng thái giá vốn/loss; giữ R-03/012 semantics.
- [ ] T033 [US3] Rà list đã nối `InventoryReceiptListPage.tsx`, `InventoryIssueListPage.tsx`, `InventoryMovementPage.tsx` và shipping `client/src/shipping/AdminShippingPage.tsx`, bao gồm aria/empty/error, tiền/ngày và search không đổi.
- [ ] T034 [US3] Browser STAFF/ADMIN qua nav, URL trực tiếp/reload, permission, form draft/confirm/unsaved/focus, 360px; không ghi `furniture_dev` nếu không cần.

## Phase 6: US4 — ADMIN catalog & reviews (FR-015-02/03; R-02)

- [ ] T040 [US4] Dịch category list/editor/picker/lifecycle (`client/src/catalog/admin/CategoryManagementPage.tsx`, `CategoryEditorDialog.tsx`, `ProductCategoryPickerDialog.tsx`, `CatalogLifecycleDialog.tsx`, `CatalogLifecycleHistoryDialog.tsx`); tên category/slug từ API giữ nguyên.
- [ ] T041 [US4] Dịch product list/editor/variant (`client/src/catalog/admin/ProductManagementPage.tsx`, `ProductEditorPage.tsx`, `VariantEditor.tsx`, `product-slug.ts`, `client/src/locales/{vi,en}/catalog.json`), giữ mã SKU/giá và payload.
- [ ] T042 [US4] Dịch moderation `client/src/catalog/admin/AdminReviewModerationPage.tsx` và link/detail; giữ nội dung review do khách viết.
- [ ] T043 [US4] Browser ADMIN catalog: create/edit/confirm/lifecycle/review states, keyboard/focus/360px/URL reload, không đổi dữ liệu thật để thử bản dịch.

## Phase 7: US5 — Cross-cutting & closure (FR-015-01…08)

- [ ] T050 [US5] Rà mọi chuỗi trong `client/src/api.ts`, `api-response.ts`, shared components/helper/SEO và toast; map backend error chỉ theo code đã biết, giữ nguyên code thiếu map; test lỗi mạng/validation/403/404/409.
- [ ] T051 [US5] Test parity toàn bộ `client/src/locales/{vi,en}/*.json`; không có placeholder/translation key thô, review UI không đổi source data; thêm test cho dynamic status và exception.
- [ ] T052 [US5] Browser full route matrix guest/CUSTOMER/STAFF/ADMIN ở 2 locale, desktop/360px, direct URL/reload/Back/logout, focus/keyboard/live status/reduced-motion; ghi rõ fixture/mock/DB và phần chưa kiểm.
- [ ] T053 [US5] Chạy client `npm run typecheck`, `npm test`, `npm run build`, `git -c core.safecrlf=false diff --check`; test server liên quan nếu thay contract (plan không dự kiến).
- [ ] T054 [US5] Đối chiếu FR-015 ↔ các R-xx và quickstart; cập nhật `docs/STATUS.md`, `docs/UI_GUIDELINES.md`, `docs/WEBSITE_BLUEPRINT.md`, `specs/015-complete-bilingual-ui/tasks.md`; chỉ công bố hoàn tất khi T010…T053 đã kiểm đúng mức.

## Dependencies & implementation strategy

`T001→T002→T003→T004…T007`; US2, US3 và US4 có thể triển khai độc lập sau foundation, nhưng `T050…T054` chờ các screen slices. Trong cùng session ưu tiên T011/T020–T022 (tài chính nhạy cảm), rồi inventory/editor và catalog, sau cùng regression. Các task `[P]` chỉ đánh dấu khi file/test không dùng chung; hiện locale và status helper chia sẻ rộng nên không khuyến nghị viết song song trên cùng file. Mỗi story có kiểm độc lập trong `spec.md`, browser check sau khi code và tests của story đã đạt. Không tick cả story chỉ vì dịch phần list hoặc tồn tại namespace.
