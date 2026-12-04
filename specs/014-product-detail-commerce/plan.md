# Feature 014 – Product Detail Commerce Experience: Technical Plan

## 1. Technical context

`/products/:slug` đã có catalog DTO, gallery cơ bản, `VariantSelector`, `QuantityStepper`, cart mutation, wishlist và recently-viewed. Feature 014 mở rộng từ nền tảng đó; không thay thế bộ chọn biến thể đã được chủ dự án chốt ngày 30/11/2026.

Dữ liệu mới được giới hạn ở các nguồn đã có trong hệ thống: Product/Variant/Category, Order/order items, CustomerReturnRequest, SalesDeductionDecision và ADMIN input. Không seed, không migration, không tạo dữ liệu giả.

## 2. Architecture and integration points

### Backend
- Mở rộng `Product` schema và `catalog-service` với các field bổ sung do ADMIN nhập.
- Thêm `ProductReview` model và service: eligibility, create/update của CUSTOMER, public approved listing, moderation của ADMIN.
- Mở rộng public detail DTO với enrichment, related products, best sellers và review summary. Bundle/gợi ý mua kèm đã bị bỏ theo chỉ dẫn 01/12/2026.
- Route public: `GET /api/catalog/products/:slug/reviews`.
- Route CUSTOMER: `/api/customer/reviews/*`; route ADMIN: `/api/admin/reviews/*`; cùng middleware auth/role/CSRF hiện có.

### Frontend
- `client/src/api.ts`: DTO type + strict guard + wrapper cho mọi endpoint mới.
- `ProductDetailPage.tsx`: section order R-14-01, dùng chung `VariantSelector` và `cart.addItem`; không render dãy sản phẩm vừa xem.
- `ProductGallery.tsx`: lightbox/keyboard/focus; MobilePurchaseBar/SEO helper/review form tách file thuần để test.
- `/admin/reviews`: AdminReviewModerationPage + nav item; backend vẫn là nguồn quyền.

### Documentation
- `docs/REQUIREMENTS.md`, `docs/UI_GUIDELINES.md`, `docs/WEBSITE_BLUEPRINT.md`, `docs/STATUS.md` và spec 003/014 được cập nhật trong cùng tác vụ.

## 3. Technical decisions

- **PD-14-01 review identity:** `orderItemId` + `customerId` là khóa nghiệp vụ; mỗi dòng cho tối đa `quantity` review (cập nhật 02/12/2026), không còn unique index theo `orderItemId`. `customerId`/`idempotencyKey` chặn replay trùng payload. Số lượt còn lại được tính trong transaction để chặn vượt số lượng mua.
- **PD-14-02 moderation:** mọi review mới `PENDING`; public readonly chỉ đọc `APPROVED`. CAS `version` cho cả sửa của CUSTOMER và duyệt của ADMIN.
- **PD-14-03 privacy:** public DTO chỉ trả nhãn cố định do server tạo, rating, nội dung và snapshot thuộc tính biến thể; không trả identity/order.
- **PD-14-04 best sellers:** nguồn là dòng `Order.COMPLETED` có deliveredAt trong 30 ngày; trừ lượng return/refund/deduction theo record hiện có; loại `demoOnly`/`LOCAL_SIMULATOR`. Không dùng `BusinessEvent.SALE` cho báo cáo kế toán Feature 012; hai nguồn này có mục đích khác nhau.
- **PD-14-05 related:** sản phẩm liên quan tự sinh từ dữ liệu mua cùng trong đơn `COMPLETED`; fallback cùng category khi chưa có dữ liệu. Không lưu/chọn ObjectId thủ công trên Product. Bundle/gợi ý mua kèm đã bị bỏ.
- **PD-14-06 GET detail:** enrich trong `getPublicProduct(slug)` bằng projection public hiện có; giữ nguyên field/variant/availability contract của Feature 003.

## 4. Security and consistency

- Guest có thể đọc public catalog/review approved; write review yêu cầu CUSTOMER + CSRF; moderation yêu cầu ADMIN + CSRF.
- Backend kiểm owner của order, trạng thái đơn, deliveredAt, tồn tại dòng và không có return/refund/deduction; frontend chỉ hiển thị lựa chọn hợp lệ do API trả.
- Không lộ số tồn, giá vốn, shipping group, archive/lifecycle hay dữ liệu cá nhân qua DTO public.
- Không thay backend authority của giá, phí, tồn, reservation hay settlement.

## 5. Testing strategy

- Server unit cho validation, summary và eligibility thuần.
- Server integration dưới guarded `_test` DB và replica set `rs0` cho auth/CSRF, duplicate, moderation replay, public approved-only và enrichment DTO.
- Client unit cho DTO guard, helper hiển thị review và SEO head; đăng ký file mới trong `client/package.json`.
- Typecheck/build/diff-check; browser check có fixture mock (nếu có) phải ghi rõ không phải dữ liệu DB thật.

## 6. Risks and mitigations

- Dữ liệu catalog local hiện chỉ có `color`/`{}` và không có ảnh SKU thật: fixture browser không được diễn giải là dữ liệu Mongo.
- best seller có thể rỗng trên local: hiện empty trung thực, không thêm số giả.
- Review eligibility phụ thuộc nhiều nguồn: fail-closed khi record mơ hồ hoặc model không truy vấn được.
- Tránh làm tăng quy mô change: giữ nguyên DOM contract của variant picker, tách section mới thành component/file riêng.

## 7. Requirement mapping

Plan covers R-14-01…R-14-12, BR-14-01…BR-14-08, PD-14-01…PD-14-06 và AC-14-01…AC-14-10.
