---
description: "Tasks for Admin catalog archive/restore and effective sale gating"
---

# Tasks: Lưu trữ và khôi phục catalog

**Input**: `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`.

**Tests**: Owner yêu cầu kiểm tra các luồng archive/restore, stale cart/quote, snapshot đơn, category tree, identifier conflict và quyền; viết test trước code theo TDD.

**Organization**: Các task chia theo user stories trong `spec.md`. Dùng loopback replica set `_test`, fixtures chỉ tạo/xóa IDs của riêng test; không seed/reset `furniture_dev`.

## Phase 1: Setup (Shared Test Infrastructure)

**Purpose**: Dựng fixtures/test harness cho lifecycle của product, SKU và category.

- [X] T001 [P] Thêm helper fixture lifecycle trong `server/test/helpers/catalog-lifecycle-fixtures.ts`, tái sử dụng checkout/catalog API test helpers, tạo product nhiều SKU/category tree và cleanup đúng fixture IDs; test target phải là guarded `_test`.
- [X] T002 Bổ sung assertion helper cho actor/time/audit event và snapshot không đổi trong `server/test/helpers/catalog-lifecycle-fixtures.ts`; không tạo dữ liệu chung giữa test cases.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Có archive state/event schema, readiness và policy helper trước khi thêm các đường đọc/ghi theo user story.

- [X] T003 [P] Viết unit tests đỏ trong `server/test/unit/catalog-lifecycle-policy.test.ts` cho effective sellability (product archived khóa tất cả SKU nhưng không sửa flag con), restore defaults, category child/sellable-product blockers và mapping field conflict `sku`/`productCode`/`slug`.
- [X] T004 [P] Viết integration tests đỏ trong `server/test/integration/checkout-catalog-lifecycle.test.ts` cho legacy documents không có `isArchived`, event-index/readiness failure và races: product archive vẫn gate SKU khi own status cập nhật đồng thời; category archive vs product/variant sale activation và child create/restore không thể commit trạng thái mâu thuẫn cùng lúc.
- [X] T005 Thêm `isArchived`, latest archive/restore actor+time và `lifecycleVersion` vào `server/src/models/Product.ts`, `server/src/models/Variant.ts`, `server/src/models/Category.ts`; tạo append-only `server/src/models/CatalogLifecycleEvent.ts` đúng enums/actor/time/index trong `data-model.md`, giữ nguyên global unique indexes và legacy missing fields là unarchived.
- [X] T006 Đăng ký `CatalogLifecycleEvent.init()` và lifecycle index/transaction checks trong `server/src/catalog/readiness.ts`; thêm pure `server/src/catalog/catalog-lifecycle-policy.ts` cho effective status, subtree sale check, category restore parent rule và field-specific identifier conflict; làm T003–T004 pass.
- [X] T007 Tuần tự hóa mọi mutation làm thay đổi product sale status, variant active status, product create/move và category child/parent state qua shared product/category lifecycle fences trong `server/src/catalog/catalog-service.ts`; dùng transaction/CAS theo `plan.md` để làm T004 pass và category archive không thể vượt qua concurrent activation.

**Checkpoint**: Schema/event readiness và effective availability invariants có test; chưa có Admin lifecycle UI để phát hành thao tác.

---

## Phase 3: User Story 1 — ADMIN lưu trữ và tìm bản ghi đã lưu trữ (Priority: P1) — MVP

**Goal**: ADMIN archive product/SKU/category, normal lists ẩn archived records và archived tab tìm kiếm/phân trang.

**Independent Test**: Archive product có nhiều SKU, archive riêng một SKU và archive category đủ điều kiện; kiểm tra normal/archive lists, audit metadata, paging/search, category blocker và direct API roles.

**Acceptance coverage**: AC-011-01, AC-011-04, AC-011-09.

### Tests for User Story 1

- [X] T008 [P] [US1] Thêm integration tests đỏ trong `server/test/integration/checkout-catalog-lifecycle.test.ts` cho POST archive product/SKU/category, default lists vs archived lists, server-side q/page/limit, stable `actorId/occurredAt`, category child/selling product blockers và response lỗi hướng dẫn ADMIN.
- [X] T009 [US1] Thêm test API authorization/CSRF trong `server/test/integration/checkout-catalog-lifecycle.test.ts`: guest 401, STAFF/CUSTOMER 403, mutation thiếu/sai CSRF bị từ chối, mọi trường hợp từ chối không ghi lifecycle event.

### Implementation for User Story 1

- [X] T010 [US1] Implement conditional archive transitions và append-only event insert cùng transaction trong `server/src/catalog/catalog-lifecycle-service.ts`; product archive chỉ khóa effective sale theo parent, SKU archive tác động riêng, category branch archive requires no product for-sale in subtree.
- [X] T011 [US1] Thêm Admin list queries trong `server/src/catalog/catalog-service.ts`: mặc định lọc `isArchived != true`; product/variant archived dùng server search/pagination; normal category tree loại archived node; archived categories có kết quả paged kèm parent-child context; không đổi public list contract.
- [X] T012 [US1] Thêm lifecycle list/archive routes dưới `server/src/routes/admin-catalog.ts`, giữ router ADMIN/CSRF middleware, validate query/page, serialize actor/time và trả product blocker detail rõ ràng.
- [X] T013 [US1] Thêm lifecycle DTO và request functions trong `client/src/api.ts` cho archived product/SKU/category lists và archive actions; validators phải reject DTO sai hình dạng thay vì hiển thị thành công.
- [X] T014 [US1] Thêm tab Đã lưu trữ, product/SKU archive controls, category branch preview/action, q/page/limit URL state và filter-submit chỉ khi bấm Tìm kiếm trong các Admin catalog pages; category UI chỉ có archive/restore, không có hide/enable controls.

**Checkpoint**: Admin có thể lưu trữ và tra cứu cả ba loại record; storefront/cart/checkout guards được hoàn thiện ở US3 trước khi feature được nghiệm thu.

---

## Phase 4: User Story 2 — ADMIN khôi phục, bật bán riêng (Priority: P1)

**Goal**: Restore theo đúng trạng thái mặc định; không mở bán/công khai; xử lý riêng SKU/category con và identifier conflict.

**Independent Test**: Restore product, SKU riêng, category parent/child; xác nhận product `DISCONTINUED`, SKU inactive, category giữ visibility trước archive, parent không cascade, child chỉ restore dưới parent hợp lệ, conflict trả đúng field và target vẫn archived.

**Acceptance coverage**: AC-011-02, AC-011-03, AC-011-05, AC-011-06.

### Tests for User Story 2

- [X] T015 [P] [US2] Thêm integration tests đỏ trong `server/test/integration/checkout-catalog-lifecycle.test.ts` cho product restore → `DISCONTINUED`, individually archived SKU vẫn archived sau product restore/reactivation, SKU restore riêng → `isActive=false`, category parent-only restore preserving visibility, child restore dưới invalid parent và target-parent move.
- [X] T016 [US2] Thêm tests đỏ trong `server/test/integration/checkout-catalog-lifecycle.test.ts` cho legacy identifier collision từng field `sku`, `productCode`, `slug`: trong guarded `_test` chỉ drop unique index cần cho case, seed collision, kiểm tra 409 field cụ thể/record vẫn archived/no event, rồi cleanup collision và recreate index trong `finally`; tuyệt đối không áp dụng thao tác drop index ngoài test DB.

### Implementation for User Story 2

- [X] T017 [US2] Implement product/SKU/category restore transitions trong `server/src/catalog/catalog-lifecycle-service.ts`: product về `DISCONTINUED`, riêng SKU về `isActive=false`, category parent chỉ restore chính nó và giữ nguyên `isActive`; child restore yêu cầu parent tồn tại/non-archived/đúng độ sâu hoặc move đến `targetParentId` hợp lệ trong cùng transaction.
- [X] T018 [US2] Implement identifier preflight và duplicate-key mapping trong `server/src/catalog/catalog-lifecycle-service.ts` và `server/src/catalog/errors.ts`, trả `CATALOG_IDENTIFIER_CONFLICT` với field chính xác, giữ unique indexes unconditional và abort transition/event khi conflict.
- [X] T019 [US2] Bổ sung restore routes/DTO trong `server/src/routes/admin-catalog.ts` và `client/src/api.ts`, bao gồm category child target parent, stale-state conflict, restore actor/time và field-specific errors.
- [X] T020 [US2] Nối nút Khôi phục trong archived lists ở các Admin catalog pages; thành công trở lại normal list; SKU archived riêng không biến mất khỏi archived list chỉ vì product parent restore; category restore giữ visibility cũ.

**Checkpoint**: Tái kích hoạt là hành động riêng; restore product không tự restore/hiện SKU archived riêng.

---

## Phase 5: User Story 3 — Khách không mua được SKU archived, giữ nguyên đơn cũ (Priority: P1)

**Goal**: Tất cả đường bán mới kiểm tra lifecycle hiện hành; stale cart/quote bị từ chối; Order snapshots không thay đổi.

**Independent Test**: Archive sau khi SKU nằm trong public catalog/cart và sau khi quote fingerprint được phát hành; thử browse/add/increase/quote/place order. Mở lại order tạo trước archive để đối chiếu snapshot.

**Acceptance coverage**: AC-011-02, AC-011-03, AC-011-07, AC-011-08.

### Tests for User Story 3

- [X] T021 [US3] Thêm integration tests đỏ trong `server/test/integration/checkout-catalog-lifecycle-commerce.test.ts` cho archived product direct URL/by-id/public list, archived SKU omission, product reactivation không lộ SKU archived riêng và category archived path.
- [X] T022 [US3] Thêm integration tests đỏ trong `server/test/integration/checkout-catalog-lifecycle-commerce.test.ts` cho pre-existing cart line stays/removable/unavailable; add/increase and cart merge cannot make archived SKU sellable.
- [X] T023 [US3] Thêm integration tests đỏ trong `server/test/integration/checkout-catalog-lifecycle-commerce.test.ts` cho quote trước archive → POST order bằng fingerprint cũ bị từ chối, không tạo Order/InventoryReservation, không tăng reserved, không clear Cart; order đã tạo trước archive giữ nguyên snapshot.

### Implementation for User Story 3

- [X] T024 [US3] Thêm archive-aware category path/product/variant projection trong `server/src/catalog/catalog-service.ts` và `server/src/catalog/category-tree.ts`: public category tree/list/direct slug/by-id ẩn archived product/path, public product variant projection bỏ SKU archived và vẫn dùng status riêng cho các SKU khác.
- [X] T025 [US3] Thêm unavailable states và effective archive checks cho cart resolve/add/increase/merge trong `server/src/cart/cart-service.ts` cùng `server/src/cart/cart-validation.ts`; cart old line dùng snapshot identity, quantity không tự mất/giảm, remove vẫn hoạt động.
- [X] T026 [US3] Thêm current archive checks vào `server/src/checkout/quote-service.ts`; `server/src/orders/order-service.ts` phải tiếp tục recompute quote trong order transaction và từ chối khi status đã đổi, kể cả fingerprint hợp lệ đã được phát hành trước archive; không thêm partial order/reservation/cart-clear.
- [X] T027 [US3] Cập nhật customer-facing product/cart/checkout DTO/error mapping ở `server/src/customer-products/product-list-projection.ts`, `server/src/cart/cart-dto.ts`, `server/src/cart/cart-errors.ts` và `server/src/checkout/checkout-errors.ts` để hidden product không hiện như mua được, cart nêu rõ SKU không khả dụng và quote lỗi hướng khách quay lại giỏ.
- [X] T028 [US3] Cập nhật ProductDetailPage/cart presentation/API validators tại `client/src/catalog/ProductDetailPage.tsx`, `client/src/cart/CartPage.tsx`, `client/src/cart/CartDrawer.tsx` và `client/src/api.ts`: ẩn archived detail/variant, giữ line snapshot removable, hiển thị error/no-buy và không tạo success giả.
- [X] T029 [US3] Thêm regression assertions cho order snapshot ở `server/test/integration/checkout-catalog-lifecycle-commerce.test.ts`; không join current Product/Variant archive state vào CUSTOMER/ADMIN order query hoặc sửa `Order.items`.

**Checkpoint**: Public, cart, quote và order placement đều dùng availability hiện tại; quote cũ không thể tạo đơn; lịch sử order độc lập catalog.

---

## Phase 6: User Story 4 — Audit và quyền backend (Priority: P2)

**Goal**: Mỗi transition success ghi actor/time cùng trạng thái; sai quyền, stale state hoặc rollback không ghi success event.

**Independent Test**: ADMIN A archive, ADMIN B restore, đọc event history; STAFF/CUSTOMER/guest gọi trực tiếp endpoints; ép lỗi giữa lifecycle update/event insert và xác nhận rollback toàn bộ.

**Acceptance coverage**: AC-011-01, AC-011-09.

### Tests for User Story 4

- [X] T030 [P] [US4] Thêm transaction rollback/audit tests trong `server/test/integration/checkout-catalog-lifecycle.test.ts`: event + state commit cùng nhau; lỗi giữa write và event insert, duplicate transition, stale CAS hoặc unauthorized không tạo success event hay giữ nửa trạng thái.
- [X] T031 [US4] Thêm lifecycle-event history authorization/pagination tests trong `server/test/integration/checkout-catalog-lifecycle.test.ts`: ADMIN đọc actor/action/server time, STAFF/CUSTOMER/guest không đọc event API.

### Implementation for User Story 4

- [X] T032 [US4] Thêm `GET /api/admin/catalog/lifecycle-events` query service/route với bounded paging, stable latest-first sort, populated/safe actor DTO trong `server/src/catalog/catalog-lifecycle-service.ts` và `server/src/routes/admin-catalog.ts`.
- [X] T033 [US4] Hiển thị archive/restore actor/time trong archived list và lifecycle history affordance ở Admin pages bằng `client/src/api.ts`, `ProductManagementPage.tsx`, `ProductEditorPage.tsx`, `VariantEditor.tsx`, `CategoryManagementPage.tsx`; không hiển thị actor/time do client cung cấp.

**Checkpoint**: AC-011-01/09 có backend permission, event audit và Admin hiển thị evidence.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Rà hành trình xuyên route, responsive/a11y, regressions và tài liệu dựa trên evidence.

- [X] T034 [P] Thêm/chạy browser smoke cho catalog lifecycle qua route/query helper hoặc `server/test/browser/catalog-lifecycle-smoke.mjs`: direct URL/reload/Back/Forward, role/session expiry, search-submit, archive confirm/failure, restore focus-return, responsive 1280×800/360×800, keyboard/focus/live messages.
- [X] T035 [P] Tách URL tab/page/query normalization và submit-only filter transition thành helper trong `client/src/catalog/admin/catalog-lifecycle-query.ts`, rồi thêm unit tests trong `client/test/admin-catalog-lifecycle.test.ts` bảo đảm filter chỉ ảnh hưởng applied query sau submit.
- [X] T036 Cập nhật `specs/011-catalog-archive-restore/quickstart.md`, AC-011-01–09 nếu thiết kế kiểm thử thay đổi và section 011 trong `docs/STATUS.md` bằng test/typecheck/build/browser evidence thực tế; ghi rõ phần nào chưa chạy.
- [X] T037 Rà source `server/`, `client/` và `docs/STATUS.md` bằng các kiểm tra ban đầu; không stage/commit/push và không thay đổi hai tài liệu local có từ trước ngoài nội dung Spec 011 được thêm ở section riêng của `docs/STATUS.md`.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: T001–T002 fixtures trước các test integration.
- **Foundational (Phase 2)**: T003–T007; bắt buộc trước các user story vì archive fields, event store, effective policy và common sale-state fences dùng chung.
- **US1 (Phase 3)**: sau foundational; T008–T009 red tests trước T010–T014 archive/list/UI implementation.
- **US2 (Phase 4)**: sau US1 lifecycle service; T015–T016 restore/conflict tests trước T017–T020.
- **US3 (Phase 5)**: sau foundational availability policy; T021–T023 red commerce tests trước T024–T029 public/cart/quote/order integration.
- **US4 (Phase 6)**: tests T030–T031 trước T032–T033 audit-read UI; writes audit đã được tạo trong US1/US2 nhưng coverage/reader hoàn thiện tại đây.
- **Polish (Phase 7)**: sau các stories cần nghiệm thu; T034–T037.

### User Story Dependencies

- **US1 (P1)** tạo archive transitions/lists, nhưng storefront/cart/checkout archive guard của US3 là bắt buộc trước khi bật production use hoặc nghiệm thu feature.
- **US2 (P1)** phụ thuộc transitions ở US1; restore states và duplicate conflict được kiểm thử độc lập trong khi archived lists vẫn khả dụng.
- **US3 (P1)** phụ thuộc foundational archive fields/policy; order snapshot được kiểm tra nhưng không sửa order service ngoài current quote revalidation.
- **US4 (P2)** phụ thuộc lifecycle event writes ở US1/US2; audit reader và rollback/role evidence hoàn tất ở phase này.
- Delivery bar: không coi feature usable/completed cho tới khi US1–US4 và commerce gates US3 pass.

### Parallel Opportunities

- T003/T004 policy/readiness tests và T001/T002 fixture setup có thể soạn song song trong các file khác nhau.
- T008/T009 (US1), T015/T016 (US2), T021/T022/T023 (US3) có thể viết song song trước implementation; integration fixtures phải tránh dùng chung database concurrently.
- UI contract tasks T014/T020/T028/T033 cùng sửa một số client files nên phải chia theo tuần tự hoặc một owner; không chạy song song trên shared `api.ts`/pages.
- T034 browser smoke và T035 client pure tests có thể song song sau UI contract ổn định.

## Implementation Strategy

1. TDD: chạy tests đỏ theo từng story, sau đó service/API/UI tương ứng; không mark task done chỉ vì viết code nếu chưa chạy test của task.
2. Incremental: foundational invariants → Admin archive/list → restore safety → commerce revalidation → audit read surface → cross-route/browser polish.
3. MVP validation gồm archive product/SKU/category, list/search/paging, ADMIN authorization và lifecycle audit; trước nghiệm thu phải bật cả US3 safeguards để không tạo order mới với quote/cart stale.
4. Mỗi test dùng `_test` transaction-capable DB, không gọi provider/payment network, không mutate production-like `furniture_dev`, không đổi order snapshots hoặc inventory totals.

---

## Phase 8: Category lifecycle refinement — whole-branch archive and legacy-hidden conversion

**Purpose**: Replace per-category hide/enable and sequential child archive with one previewed, ADMIN-confirmed, atomic branch archive. Preserve legacy-hidden category visibility while eligible data is moved into Archived.

**Acceptance coverage**: AC-011-04/05/09/10/11; FR-008/009/014; SC-007/009/010.

- [X] T038 [P] Add integration tests first in `server/test/integration/checkout-catalog-lifecycle.test.ts` for whole-branch preview/archive, child-level product blocker metadata, no writes/events on blocker, ADMIN authorization, legacy hidden preservation, PATCH `isActive` rejection, and per-node restore.
- [X] T039 Add integration rollback/race tests: injected event failure rolls back the branch; test sale activation/stale preview revalidation and category child-create race against branch archive.
- [X] T040 Implement branch traversal/serialization and product blocker projection in `server/src/catalog/catalog-lifecycle-service.ts`; include category display name for each blocker and preview transitions without mutation.
- [X] T041 Add ADMIN `GET /categories/:categoryId/archive-preview`; replace category archive implementation with branch-wide transaction that writes each eligible category and its event atomically, skips already-archived descendants, and returns current blocker details on 409.
- [X] T042 Remove category `isActive` input from `client/src/api.ts` and category editor; reject supplied `isActive` in category PATCH parsing/backend. Category archive/restore preserves `isActive`; legacy-hidden categories are not enabled.
- [X] T043 Update `CategoryManagementPage.tsx`: remove visibility controls/badge/status column; show main/archived lists with submitted search and paging; preview branch and blockers before one confirmation; link blockers to category-filtered product list; give clear guidance for legacy hidden categories.
- [X] T044 Browser smoke checks preview/confirm/blocker links, legacy-hidden state and restore, non-cascade, filter-submit, ADMIN/session behavior and keyboard/responsive 1280×800/360×800.
- [X] T045 Update `quickstart.md`, API/UI contracts, AC-011 and `docs/STATUS.md`; focused integration/client tests, root `npm test`, typecheck/build and `git diff --check` pass. No stage/commit/push.
- [X] T046 Add confirmation-before-mutation for product/SKU/category restore actions; browser smoke checks confirm/cancel state and dialog focus flow; update AC-011-12 and final STATUS evidence.

---

## Phase 9: Product identity and category picker refinement — 2026-11-18

**Purpose**: Server-assign immutable productCode, make create slugging collision-safe, and replace the long product category select with a complete server-paged picker.

**Acceptance coverage**: AC-011-13–15; FR-016–020; SC-012–015; R-02.

- [X] T047 [P] Add pure unit tests for Vietnamese slug normalization/kebab-case and suffix construction, plus atomic code formatting/bounds.
- [X] T048 Add productCode singleton sequence model/readiness and integration tests for concurrent code allocation, existing/archived `SP...` collision reservation, client-supplied fake code ignored, and update immutability.
- [X] T049 Implement API-created product code allocation via atomic sequence + existing unique index; keep legacy/service fixtures compatible; reject attempted code changes on update.
- [X] T050 Add integration tests for Vietnamese slug create, active/archived duplicate suffix, concurrent same-base create, rename preserving slug, and explicit slug update collision/validation.
- [X] T051 Implement create slug normalization/suffix retry around unique-index races and update slug validation; ensure archived slugs remain reserved.
- [X] T052 Add `GET /api/admin/catalog/categories/selectable` with server-side eligible leaf+parent filtering, full path search across all matching rows, stable sort and bounded paging; add revalidation tests for archived/inactive parent and child added while editor is open.
- [X] T053 Refactor `ProductEditorPage.tsx`: productCode read-only/“Tự tạo khi lưu”, name-driven slug suggestion until manual edit, preserve existing slug on rename, and category dialog with Search/Enter-applied query, API paging, row path/Choose, cancel/Escape focus-return and held selection. Picker trigger label remains “Chọn danh mục” after selection.
- [X] T054 Update quickstart/API/UI contracts, acceptance, blueprint/UI guidelines and STATUS; product identity concurrency/staleness API tests, browser picker journeys, client/server typecheck/build and `git diff --check` pass. No stage/commit/push.

---

## Phase 10: SKU code and flexible attribute refinement — 2026-11-18

**Purpose**: Generate immutable product-prefixed SKU codes, store friendly labels separately from stable attribute keys, and guard duplicate bundles/default variants across active and archived SKUs.

**Acceptance coverage**: AC-011-16–18; FR-021–025; SC-016–018; R-02.

- [x] T055 [P] Add unit tests in `server/test/unit/variant-attributes.test.ts` for known keys/labels, Vietnamese normalized duplicates, partial/blank rows, default bundle and legacy `material/color/size` maps.
- [x] T056 Add guarded integration tests in `server/test/integration/catalog-variants.test.ts` for concurrent SKU generation, duplicate/replayed default bundle, archived SKU code reservation, immutable SKU after update/archive/restore and legacy archived bundle collision.
- [x] T057 Implement per-product SKU sequence allocation in `CatalogIdentifierSequence`; ADMIN create ignores client SKU, emits `<productCode>-Vnnn`, retries bounded unique-index races and retains global unique index.
- [x] T058 Add `Variant.attributeLabels`, normalize `attributeRows` to stable keys/labels, validate duplicate/partial rows, enforce one default and per-product bundle uniqueness under Product lifecycleVersion fence across active+archived siblings; keep legacy maps readable without a destructive backfill/index.
- [x] T059 Update `VariantEditor.tsx` with generated SKU output/read-only edit, optional suggested/custom attribute rows, remove-all/default behavior, label-aware display, duplicate/archive guidance, and unchanged SKU on edit. Update catalog/inventory read surfaces to display friendly labels.
- [x] T060 Update Spec 011 data-model/contracts/quickstart, AC-011-16–18, requirements/UI guideline/STATUS; run SKU integration, unit/client tests, browser product+variant form smoke, typecheck/build and `git diff --check`. Preserve local work; do not stage/commit/push.

## Phase 11: Shared Admin row action menus — 2026-11-18

**Purpose**: Standardize table row actions without changing action handlers, role/state eligibility, confirmation flows, or list query behavior.

**Acceptance coverage**: AC-011-20 and AC-84; catalog UI contract; UI_GUIDELINES Admin row action menus.

- [x] T061 Add a shared Radix DropdownMenu-based `AdminTableActions` component with a direct primary action, optional ellipsis menu, no-action dash, dangerous separator/color, portal collision placement, keyboard support and focus-return trigger reference.
- [x] T062 Apply the shared action pattern to category, product, SKU, archived catalog, product category picker tables; keep action eligibility and existing lifecycle/dialog handlers.
- [x] T063 Apply the shared action pattern to Admin account, inventory balance/receipt/issue/opening/adjustment, shipping locality/group, order, payment, refund and return-request tables. Leave one-action rows direct and tables without actions unchanged.
- [x] T064 Update browser smoke for category/product/SKU menu selection, keyboard/Escape/focus, edge collision and mobile hit area; run relevant client tests/typecheck/build, guarded smoke when isolated browser/API fixture is available, and `git diff --check`. Preserve local work; do not stage/commit/push.

## Phase 12: Category tree controls and catalog underline tabs — 2026-11-18

**Purpose**: Make the category hierarchy explicitly collapsible and align catalog view navigation with the approved text-tab visual.

**Acceptance coverage**: AC-011-21–22; catalog UI contract; UI_GUIDELINES Catalog tree and text tabs.

- [x] T065 Add shared `UnderlineTabs` with URL-driven selected value, tablist/tab/tabpanel semantics and ArrowLeft/ArrowRight/Home/End focus/selection behavior.
- [x] T066 Add independent expandable root category state, transparent ChevronRight/Down controls, leaf indentation, persistent expansion across refresh and automatic expansion of search-result parents.
- [x] T067 Apply shared tabs to category and product archived view/type selectors; verify desktop/mobile, direct navigation/Back/Forward, search branch behavior and tree keyboard/focus; run client tests/typecheck/build/browser smoke and `git diff --check`.
