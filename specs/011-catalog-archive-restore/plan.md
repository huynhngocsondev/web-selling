# Implementation Plan: Lưu trữ và khôi phục catalog

**Branch**: `feat/011-catalog-archive-restore` | **Date**: 2026-11-17 | **Spec**: [spec.md](spec.md)

**Input**: `specs/011-catalog-archive-restore/spec.md`

## Summary

Thêm trạng thái lưu trữ riêng cho product, SKU và category, cùng luồng Admin archive/restore, danh sách thường/Đã lưu trữ, audit actor/time và chặn các giao dịch mới dựa trên trạng thái effective. Product archive khóa mọi SKU theo parent nhưng không sửa `isActive` riêng của SKU; product restore đưa về `DISCONTINUED`. SKU archive riêng cần restore riêng và restore ở trạng thái không hoạt động. Category archive previews rồi lưu trữ mọi category chưa archived trong nhánh bằng một transaction; product đang bán ở bất kỳ cấp nào chặn toàn bộ. Restore category chỉ tác động một record và giữ nguyên `isActive`, đặc biệt với category legacy hidden; category management không có toggle Ẩn/Bật. Tạo product/SKU từ Admin dùng sequence atomic + global unique indexes; slug tạo mới gợi ý/chuẩn hóa/hậu tố duplicate; SKU code dùng productCode prefix. Variant attributes dùng stable keys và display labels, optional rows, product-fenced uniqueness check bao gồm archived variants. Form dùng paged API category picker và backend recheck eligibility khi lưu.

Thiết kế dùng các write có điều kiện và MongoDB transaction cho cập nhật trạng thái cùng lifecycle audit event; public catalog, cart mutation và checkout/quote cùng dùng effective availability để đóng mọi đường mua mới. Cart line cũ vẫn được giữ để xem/xóa; order chỉ đọc snapshot đã tạo, không join trạng thái catalog để viết lại lịch sử. UI ghép vào các route Admin catalog hiện có và giữ query/filter chỉ áp dụng sau Tìm kiếm.

## Technical Context

**Language/Version**: TypeScript; Node.js `24.14.1` hiện tại, project yêu cầu `>=24 <25`; TypeScript `~6.0.2`.

**Primary Dependencies**: Express `^5.3.0`, Mongoose `9.11.2` đang cài, MongoDB Node driver `7.7.0`; client dependency ranges React `^19.3.0`, React Router `^8.4.0`, Tailwind CSS `^4.3.3`, Radix/shadcn primitives hiện có. Không cần thêm dependency.

**Storage**: MongoDB hiện hữu qua Mongoose; records cũ không có archive fields được xem là chưa archived. Dữ liệu archive/lifecycle event dùng collections catalog hiện có/một collection audit mới; product code sequence dùng một singleton counter document, còn unique Product indexes giữ productCode/slug global.

**Testing**: Node test runner + `tsx`; guarded MongoDB replica set `_test`; integration suites catalog/cart/checkout hiện có; client unit tests; typecheck/build; browser route/responsive/keyboard smoke khi triển khai.

**Target Platform**: Web app React + Node API, Admin/CUSTOMER/guest flows.

**Project Type**: Monorepo web app (`client/`, `server/`) với feature spec/docs trong `specs/`.

**Performance Goals**: Chưa có SLO mới được chốt. Giữ server-side pagination cho danh sách archive; mặc định page size hiện có, stable sort, không tải toàn bộ products/SKUs vào trình duyệt.

**Constraints**: Chỉ ADMIN được ghi; không xóa cứng; global identifiers luôn unique; productCode không do client cấp và không đổi sau tạo; category/product/variant lifecycle transitions phải kiểm tra trạng thái hiện hành; cart/checkout không bán SKU archived; không sửa order snapshots hoặc kho/payment; transaction cần replica set/sharded deployment; filter chỉ áp dụng khi Search được submit.

**Scale/Scope**: Ba loại catalog record, các Admin catalog routes/pages đã có, storefront/catalog detail, cart, checkout quote và dữ liệu order snapshots. Không thêm role, provider, payment flow hoặc order state.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Gate | Evidence in plan |
|---|---|---|
| I. Yêu cầu và quyết định minh bạch | PASS | Spec R-01/R-02/R-04/R-05; ba owner decisions 2026-11-17 được ghi riêng; thiết kế kỹ thuật trong plan/contracts không tự coi là nghiệp vụ mới. |
| II. Backend là nguồn thẩm quyền | PASS | Mọi archive/restore ADMIN-only; backend xác nhận actor từ session, check effective status khi đọc catalog/cart/quote; UI không làm ranh giới quyền. |
| III. Nhất quán kho/thanh toán | PASS | Không sửa inventory/payment/order state; quote kiểm tra catalog trước tạo order/hold; order snapshot không tham chiếu lại catalog. Archive/audit và các điều kiện category/product/variant dùng conditional writes/transactions. |
| IV. Truy vết theo feature | PASS | FR/SC và AC-011 map trong spec/ACCEPTANCE; paths/test plan nằm trong repo hiện có. |
| V. Kiểm chứng trung thực | PASS | Plan nêu integration, authorization, race, stale-cart và order snapshot tests; chưa tuyên bố đã chạy vì chưa có code. |

Không có vi phạm hiến chương cần theo dõi.

## Project Structure

### Documentation (this feature)

```text
specs/011-catalog-archive-restore/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── admin-catalog-lifecycle.md
│   └── catalog-ui.md
└── checklists/requirements.md
```

### Source Code (repository root)

```text
server/src/
├── models/{Product,Variant,Category}.ts
├── models/CatalogIdentifierSequence.ts               # atomic product/SKU counters
├── models/CatalogLifecycleEvent.ts                 # new audit event model
├── catalog/{catalog-service,category-tree,readiness,errors,product-identifiers,variant-attributes}.ts
├── catalog/catalog-lifecycle-service.ts             # new lifecycle transitions/query policy
├── cart/cart-service.ts
├── checkout/quote-service.ts
├── customer-products/product-list-projection.ts
└── routes/admin-catalog.ts

server/test/
├── unit/catalog-lifecycle-policy.test.ts             # new
├── unit/product-identifiers.test.ts                  # new
├── unit/variant-attributes.test.ts                   # new
├── integration/checkout-catalog-lifecycle.test.ts     # new
├── integration/checkout-catalog-lifecycle-commerce.test.ts # new
├── integration/catalog-public.test.ts
├── integration/cart-pricing-status.test.ts
└── integration/checkout-*.test.ts

client/src/
├── api.ts
└── catalog/admin/
    ├── ProductManagementPage.tsx
    ├── ProductEditorPage.tsx
    ├── ProductCategoryPickerDialog.tsx                # new paged selection dialog
    ├── product-slug.ts                               # new client suggestion helper
    ├── VariantEditor.tsx
    └── CategoryManagementPage.tsx

client/test/admin-catalog-lifecycle.test.ts            # new if pure query/state behavior needs unit coverage
```

**Structure Decision**: Dùng service/model/route conventions đã có của `server/src/catalog`, nối kiểm tra effective availability vào `cart`/`checkout`, và mở rộng các Admin pages/route hiện có. Atomic code counter là một singleton collection hẹp; category picker dùng Admin catalog API hiện có, không tạo subsystem hay navigation role mới. Các API contract và tab/query behavior chi tiết trong `contracts/`.

## Design and Implementation Sequence

### Phase 0 — Research (completed in [research.md](research.md))

- Xác nhận current model/status rules và các đường đọc catalog, cart, quote, Admin write.
- Chọn lifecycle state tách khỏi sale state; preserve identifiers; dùng append-only audit events.
- Kiểm tra nguyên tắc MongoDB atomicity/transactions/unique indexes và Mongoose transaction API chính thức.

### Phase 1 — Data model, contracts, quickstart (completed in this plan)

- Define archive metadata + audit history, transition preconditions và child-parent validation trong [data-model.md](data-model.md).
- Define ADMIN REST request/response/errors và effective public/cart/checkout behavior trong [contracts/admin-catalog-lifecycle.md](contracts/admin-catalog-lifecycle.md).
- Define routes/tabs/applied filters/a11y/responsive behavior trong [contracts/catalog-ui.md](contracts/catalog-ui.md).
- Define guarded test and browser validation commands/scenarios trong [quickstart.md](quickstart.md).

### Phase 2 — Implementation (sau khi chủ dự án duyệt plan và tạo tasks)

1. Thêm lifecycle fields/event model, product code sequence, index readiness, pure policy helpers và unit/integration tests cho state constraints/identifiers.
2. Thực hiện archive/restore API và archived list search/page; category preview trả cây bị ảnh hưởng + product blockers; archive whole branch revalidates and writes all category states/events atomically.
3. Áp dụng effective archive checks cho public category/product/variant projections, direct detail/by-ID, CUSTOMER product lists, cart add/update/merge line status và quote/checkout.
4. Thêm action/tab controls cho ADMIN catalog hiện có; category UI chỉ có Archive/Restore, preview nhánh + blockers + link product list. Cập nhật product editor với server-assigned productCode, SKU, stable attribute labels/keys, slug draft và paginated category-picker API dialog.
5. Chạy test liên quan, toàn bộ typecheck/build/tests và browser smoke; cập nhật acceptance/status evidence thật.

## Concurrency and Failure Boundaries

- Product archive và variant status/restore phải cạnh tranh theo parent product: variant activation không thể làm SKU bán được khi product archived.
- Category archive preview là read-only; POST xác nhận phải dựng lại subtree và product blocker list trong transaction. Một product for-sale ở bất kỳ cấp nào aborts toàn bộ nhánh. Tạo/move product, product status activation, variant activation và category child restore cần cùng guard/fence để không chen ngang eligibility check. Branch categories cùng mọi events ghi trong transaction; lỗi bất kỳ write/event rollback cả nhánh.
- Product create increments a singleton code sequence atomically; productCode unique index remains the final guard, archived codes are never reused. Slug lookup considers all records (including archived); duplicate-key race aborts and retries with a suffix while keeping product state transactional. Product edit cannot alter productCode.
- Variant create increments a product-specific sequence under the Product lifecycleVersion transaction fence, forms `<productCode>-Vnnn`, skips any globally occupied SKU and retains the unique SKU index. SKU updates cannot change its identifier. Attribute-bundle uniqueness is checked against every sibling (including archived) under the same product write fence instead of adding a unique index that could conflict with legacy duplicates.
- Category picker reads eligible leaf children with active/unarchived root parents and server pagination/search. Product create/category move must recheck path, leaf status and parent availability in the same category lifecycle fences as archive and child creation; stale selection aborts the whole write.
- Category child restore kiểm tra parent tồn tại, chưa archived, còn là root hợp lệ và không tạo depth/cycle; `targetParentId` (nếu được gửi) move child và restore atomically.
- Mỗi transition dùng compare-and-set trên trạng thái archive mong đợi; conflict hoặc duplicate request không sinh event thành công kép.
- Archive/restore không tạo reservation, không đổi onHand/reserved, không đổi shipping/payment/order. Checkout phải từ chối toàn giỏ nếu có line archived, theo quy tắc atomic full-cart hiện hành.
- `quoteFingerprint` không phải quyền mua bất biến: `createInternalOrder` phải gọi lại `createCheckoutQuote` trong transaction, do đó quote có trước khi archive bị từ chối khi current catalog status không còn đủ điều kiện.
- Giữ Mongo unique indexes hiện có cho `products.productCode`, `products.slug`, `variants.sku`; không dùng partial unique index để nhả identifier khi archive. Nếu legacy record xung đột, map lỗi về field cụ thể, không restore hoặc sửa identifier ngầm.

## Verification Strategy

- Unit: effective sale policy, restore defaults, Vietnamese slug normalization/suffix construction, product/SKU code formatting, variant attribute stable keys/labels/default/dedupe and category branch blockers/legacy-hidden preservation.
- Integration: ADMIN-only + CSRF; atomic productCode and per-product SKU generation under concurrent POST, archived-code reservation and replay; slug conflict suffix for legacy/archived and concurrent create; rename preserves slug/code; variant attribute partial/duplicate/default bundles and legacy archived matches; invalid/stale/non-leaf category rejected atomically; category picker full-result search/paging/eligibility; lifecycle branch rollback/races.
- Public/cart/checkout: archived record omitted/404 as scoped, SKU unavailable, cart old line retained and removable but add/increase/quote/order blocked; quote issued before archive is rechecked at order placement and rejected; mixed cart fails atomically with no order/reservation writes.
- History: order detail remains snapshot-stable after every catalog transition.
- UI: active/archive tabs and search/paging, filters applied only on Tìm kiếm, category preview/blocker links/restore confirmation, product code read-only/auto-created, slug suggestion/manual override, category-picker API search/page with cancel/Escape/focus preservation, direct URL/reload/Back/Forward, role/session, keyboard/focus and responsive layouts.
- Isolated commands and fixture rules live in `quickstart.md`; tests use guarded loopback replica set `_test`, never seed/reset `furniture_dev`.

## Complexity Tracking

No constitution violations. Keep the lifecycle audit collection limited to the explicitly requested actor/time history; no generalized audit platform or event bus.
