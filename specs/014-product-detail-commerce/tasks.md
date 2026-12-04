# Feature 014 – Product Detail Commerce Experience: Tasks

Trạng thái được cập nhật theo kết quả kiểm tra thực tế tại `docs/STATUS.md`. Đây là bản ghi implementation, không phải owner decision mới.

## Phase 1 – Decisions and documentation

- [x] T001 Ghi owner decisions 30/11 và thay ranh giới “chưa xác nhận” cho review/best seller/enrichment — `docs/REQUIREMENTS.md` R-14, `spec.md`.
- [x] T002 Cập nhật UI/blueprint route, section order và acceptance scenarios — `docs/UI_GUIDELINES.md`, `docs/WEBSITE_BLUEPRINT.md`, `docs/ACCEPTANCE.md` AC-14-01…AC-14-10, `contracts/product-detail.md`.
- [x] T003 Cập nhật `docs/STATUS.md` với trạng thái thật, check đã chạy/chưa chạy và giới hạn.

## Phase 2 – Server data and review domain

- [x] T010 Thêm field bổ sung do ADMIN quản lý vào Product schema/service — `shortDescription`, `highlights`, `specifications`. Các field chọn ID thủ công đã được bỏ khỏi model/API.
- [x] T011 Tạo ProductReview model, index và validation.
- [x] T012 Implement eligibility: order COMPLETED/deliveredAt/owner/orderItemId, chặn return/refund/deduction và demo/simulator; mỗi dòng cho tối đa số review bằng `quantity` đã mua (cập nhật 02/12/2026).
- [x] T013 Implement create/update CUSTOMER có idempotency và CAS.
- [x] T014 Implement public approved-only listing/summary và ADMIN moderation.
- [x] T015 Enrich public detail DTO: related/best sellers/reviewSummary, không lộ dữ liệu nhạy cảm. Bundle DTO đã bị bỏ.

## Phase 3 – Server routes and tests

- [x] T020 Route public reviews và route/register CUSTOMER/ADMIN reviews với auth/role/CSRF.
- [x] T021 Unit test validation/summary/eligibility.
- [x] T022 Integration test role/CSRF, duplicate/eligibility (gồm dòng `quantity=2` nhận 2 review rồi 409), moderation replay, approved-only listing, enrichment DTO trên `_test` guard.

## Phase 4 – Storefront DTO and UI

- [x] T030 Strict DTO guard và API wrappers mới trong `client/src/api.ts`.
- [x] T031 Giữ nguyên hành vi `VariantSelector`/`variant-selection.ts`: toggle, no reset, option order, price/SKU/stock sync, cart contract.
- [x] T032 Product details/specs/policy section theo dữ liệu thật.
- [x] T033 Reviews section: summary/filter/pagination/empty/error/retry, form CUSTOMER có eligibility; thẻ review hiển thị `reviewerName` thật từ backend kèm nhãn “Đã mua hàng”; tiêu đề chọn từ danh sách gợi ý thay vì nhập tự do (cập nhật 02/12/2026).
- [x] T034 Related/best sellers sections. Bundle và dãy recently viewed trên trang chi tiết đã bị bỏ theo chỉ dẫn 01/12/2026; trang `/recently-viewed` vẫn giữ.
- [x] T039 Đổi best sellers sang `ProductCarousel`: phân trang theo breakpoint, nút trái/phải, vuốt mobile, giữ card/giá/link/yêu thích; tăng giới hạn best seller trong detail service lên 12 để có nhiều trang mà không thêm API. Dãy recently viewed trên trang chi tiết đã bị bỏ.
- [x] T035 ProductGallery lightbox/keyboard/focus/alt/lazy loading.
- [x] T036 Mobile sticky purchase bar và “Mua ngay” sau addItem success.
- [x] T037 Share action và SEO head helper.
- [x] T038 Client unit tests cho guards/helpers (gồm `product-enrichment-form.test.ts`) và đăng ký trong `client/package.json`.

## Phase 5 – Admin moderation UI

- [x] T040 Route `/admin/reviews`, nav item và backend role guard.
- [x] T041 AdminReviewModerationPage: tabs/search/pagination, desktop table + mobile cards, dialog duyệt/từ chối có reason/idempotency; hiển thị tên khách (`reviewerName`) thay nhãn cố định (cập nhật 02/12/2026).
- [x] T042 ProductEditorPage: mô tả ngắn/điểm nổi bật/thông số do ADMIN nhập, parse helper dùng chung giới hạn backend. Không còn ô ID liên quan/bundle; backend tự sinh gợi ý.

## Phase 6 – Verification

- [x] T050 Chạy focused tests, typecheck, build, `git diff --check`; root `npm test` dừng ở integration vì thiếu `MONGODB_TEST_URI`/`AUTH_TEST_DATABASE` — chi tiết ở `docs/STATUS.md`.
- [x] T051 Browser check có fixture thật/chuẩn xác hành vi; ghi rõ fixture mock không phải Mongo data.
- [x] T052 Audit R-14-01…R-14-12, AC-14-01…AC-14-10 và cập nhật STATUS/spec/tasks lần cuối.
- [x] T053 Unit test helper carousel (breakpoint, chia trang không trống/trùng, clamp) và đăng ký trong `client/package.json`.
- [x] T054 Browser fixture carousel 1280/768/360: Next/Previous, trạng thái độc lập, ẩn nút đầu/cuối, vuốt mobile, không tràn ngang, console sạch; ghi rõ dữ liệu mock không phải Mongo.
- [x] T055 Audit R-14-13/AC-14-11 và cập nhật contract/docs/STATUS theo yêu cầu carousel 01/12/2026; sau đó thu hẹp còn carousel “Sản phẩm bán chạy” khi bỏ dãy “Sản phẩm vừa xem” khỏi trang chi tiết.
