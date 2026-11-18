# Research: Lưu trữ và khôi phục catalog

**Date**: 2026-11-17; product identity/category picker refinement 2026-11-18
**Scope**: Xác minh code/versions hiện hành, lifecycle consistency boundaries, product identifier allocation and category-picker integration surface.

## Findings from this repository

1. **Catalog hiện chưa có archive state.** `Product.businessStatus` (`ACTIVE`/`DISCONTINUED`), `Variant.isActive` và `Category.isActive` là các trạng thái nghiệp vụ/hiển thị riêng. Product, Variant, Category có unique productCode/slug/SKU indexes; trạng thái archived hiện không được biểu diễn.
2. **Các đường bán mới đều kiểm tra catalog hiện hành.** `catalog-service.ts` tạo public list/detail; `cart-service.ts` đọc variant, category path, giữ unavailable lines theo snapshot và từ chối add/increase nếu catalog không còn bán; `quote-service.ts` từ chối toàn cart nếu product/variant/category không hợp lệ trước khi tạo order/reservation.
3. **Đơn hàng đã lưu snapshot.** `Order.items` lưu tên product, SKU, attributes, price, quantity và line total; order query đọc Order snapshot. Archive nên chỉ ảnh hưởng availability của giao dịch mới, không mutate/re-resolve order.
4. **Admin ghi catalog chỉ qua router đã bảo vệ.** `admin-catalog.ts` áp dụng `requireAuth` + `requireRole('ADMIN')`; mutations yêu cầu CSRF. Routes/page đang có: `/admin/catalog/products`, `/admin/catalog/products/:productId`, `/admin/catalog/categories`; `VariantEditor` nằm trong editor product, category page quản lý cây hai cấp.
5. **Catalog đã dùng transaction support/readiness.** `catalog/readiness.ts` kiểm tra index readiness và replica set/sharded capability; category/product/variant write flows đã có conditional guards và transactions ở các điểm liên quan.
6. **Admin filtering dùng URL + draft submit.** Product list filter được apply khi submit; category search cũng giữ draft. Page size product mặc định 12, options Admin 10/20/50. Các archived views cần giữ quy tắc này, URL/direct reload và page correction.
7. **Current identifiers remain reserved in schema.** Product code/slug và SKU là unique toàn collection; không có partial index theo business status. Giữ nguyên các unique constraints khớp owner decision.
8. **Product editor previously trusted client productCode and loaded category tree.** POST sent productCode/slug directly; product category choices came from a client-flattened category tree. New product codes need atomic server allocation; category selection needs server pagination and commit-time eligibility checks.
9. **Variant attributes are currently a Map and SKU is globally unique.** Existing stable keys include `material`, `color`, and `size`; no display-label field or per-product SKU allocator existed. A unique index on attribute bundles would be unsafe before auditing legacy rows, so new writes use a serialized service-level bundle check that reads active and archived siblings while old key/value maps stay readable.

## Runtime versions and documentation checked

- Runtime repo: Node.js `v24.14.1`; `package.json` yêu cầu `>=24 <25`; TypeScript `~6.0.2`.
- Installed server packages: Mongoose `9.11.2`; MongoDB Node driver `7.7.0`; `server/package.json` range Mongoose `^9.11.2`.
- Client ranges: React `^19.3.0`, React Router `^8.4.0`, Tailwind `^4.3.3`. Không bổ sung dependency.
- MongoDB official manual, [Transactions](https://www.mongodb.com/docs/manual/core/transactions/), hiện tại được kiểm tra: single-document writes atomic; multi-document transaction dùng khi cần state+audit commit cùng nhau; mọi operation trong transaction phải có session; transaction callback có retry cho một số transient/unknown-commit errors. MongoDB 8.1+ không tự retry duplicate-key lỗi của upsert trong multi-document transaction. Thiết kế không dựa vào duplicate-key upsert retry.
- MongoDB official manual, [Unique indexes](https://www.mongodb.com/docs/manual/core/index-unique/), hiện tại được kiểm tra: unique index áp dụng giữa các documents; partial filter chỉ nên dùng nếu chủ ý giới hạn uniqueness. Không dùng partial filter, nên archive không giải phóng identifier.
- Official [Mongoose Transactions guide](https://mongoosejs.com/docs/transactions.html), guide hiện hiển thị v9.12.2: `Connection#transaction()` bọc session transaction, commit/abort và transient retry; mọi truy vấn phải gắn session; không chạy `Promise.all` trong cùng transaction. Project đang cài v9.11.2, do đó implementation cần đối chiếu lại hướng dẫn đúng version trước khi coding, không tự nâng package.
- Installed Mongoose is `9.11.2`. The official current [findOneAndUpdate guide](https://mongoosejs.com/docs/tutorials/findoneandupdate.html) documents `returnDocument: 'after'` and single-document atomicity except unindexed upserts. The product-code counter uses a singleton `_id` (built-in unique index) and atomic `$inc`; the Product collection's unique productCode index remains the final persistence guard.
- MongoDB official [`findOneAndUpdate`](https://www.mongodb.com/docs/manual/reference/method/db.collection.findOneAndUpdate/) docs state the operation updates a single matching document and recommend unique-indexed upsert filters to prevent duplicate upserts. The sequence's fixed `_id` is unique; Product writes retain their unconditional unique code/slug indexes.
- `npm ls mongoose mongodb --depth=0` confirmed Mongoose `9.11.2`; no new dependency was added. The current official Mongoose documentation is newer (`9.12.2` page) but the implementation uses the compatible `returnDocument: 'after'` option documented there and supported by the repository's installed version.

## Decisions

### 1. Tách archive khỏi trạng thái bán/hiển thị hiện có

**Decision**: Thêm archive marker riêng. Effective purchase eligibility là hợp của archive product, archive SKU, product business status, variant active status và category visibility. Product archive không cascade state sang SKU; chỉ chặn effective sale qua parent. Restore product ép về `DISCONTINUED`; restore SKU archive riêng ép `isActive=false`; restore category chỉ bản ghi đó và giữ nguyên `isActive`.

**Rationale**: Giữ nguyên trạng thái SKU con khi archive product như owner yêu cầu; preserve prior category visibility protects legacy-hidden data; không nhầm “lưu trữ” với “ngừng kinh doanh/ẩn category”.

**Alternatives rejected**: Cascade archive mỗi SKU theo product (làm mất khác biệt parent/individual); restore về trạng thái active trước archive (bán trước khi ADMIN kiểm tra); dùng `businessStatus`/`isActive` làm archive flag (không thể khôi phục/ghi nhận riêng hai lifecycle).

### 2. Append-only lifecycle audit events trong cùng transaction

**Decision**: Mỗi successful `ARCHIVE`/`RESTORE` ghi một lifecycle event gồm target type/id, action, ADMIN actor và server timestamp. Record hiện tại giữ `isArchived` cùng thông tin lần archive mới nhất để lọc/hiển thị nhanh; event collection giữ các lần thao tác qua nhiều chu kỳ.

**Rationale**: Chỉ đặt `archivedAt/By` trên record sẽ mất dấu khi unarchive/rearchive. Event và status phải commit/rollback cùng nhau để không báo lịch sử thành công giả.

**Alternatives rejected**: Chỉ lưu các field latest (không giữ các lần trước); event bus/generic audit framework (ngoài phạm vi). Không dùng timestamp từ client.

### 3. Category archive previews and archives a whole branch atomically

**Owner refinement 2026-11-17**: ADMIN gets a read-only branch preview. One confirmation archives every currently unarchived node in that branch in a single transaction and inserts one event per changed category. A selling product at any level blocks the whole operation, and the backend returns product name/code plus assigned category for Admin to move. POST revalidates the branch and blockers; preview is not a lock. Parent restore remains single-record and does not restore children; child restore requires a valid parent or atomic move to one.

**Rationale**: One confirmation handles the complete branch while preserving the all-or-none boundary. Revalidation prevents a preview becoming stale before write.

**Alternatives rejected**: Requiring Admin to archive child-by-child (the new owner instruction asks for one operation); partial archive around a blocked product (would leave a partially converted branch); restore parent cascading to children.

### 4. Preserve legacy-hidden category visibility and remove category visibility controls

**Owner refinement 2026-11-17**: Existing category `isActive=false` is the legacy hidden signal. Keep such categories excluded from storefront while previewing/migrating, leave visibility unchanged during archive and individual restore, and reject attempts to write category `isActive` through the edit API. Eligible legacy-hidden branches can be archived; if a selling product blocks the operation, leave the whole branch unchanged and hidden and show the exact product moves to complete first. Category Admin has no hide/enable action, hidden badge, or hidden-status filter.

**Rationale**: Conversion must not accidentally make old hidden catalog public. Keeping the existing bit also preserves public eligibility for previously active category nodes through archive/restore.

**Alternative rejected**: Setting category `isActive=true` during restore or applying a blanket migration/backfill that could republish legacy data.

### 5. Concurrent sale-state/archive transitions cần common write fences

**Decision**: Mutations ảnh hưởng effective sellability (product ACTIVE/DISCONTINUED, variant activate/deactivate/archive/restore, category/archive/tree changes, product move/create) phải tham gia transaction và ghi vào các parent Product/Category fence cùng bản ghi state. Archive/category checks và activation update cùng fence, dùng conditional state/version để một bên thua conflict/retry thay vì vượt check snapshot.

**Rationale**: Transaction riêng không ngăn write skew nếu hai luồng chỉ đọc cùng snapshot rồi ghi các document khác nhau; common write làm cạnh tranh có thể phát hiện bằng Mongo write conflict/CAS.

**Alternatives rejected**: Chỉ đọc subtree rồi ghi `isArchived` (product/SKU có thể bật lại đồng thời); chấp nhận eventual visibility (không đáp ứng block sale/category invariant).

### 6. Giữ global identifier reservations

**Decision**: Không giải phóng code/slug/SKU khi archive; giữ unique indexes hiện hữu. Restore kiểm tra xung đột legacy theo từng field trước transition; nếu duplicate-key race thì map `keyPattern/keyValue` về `SKU`, `productCode` hoặc `slug`, giữ archived state và trả 409.

**Rationale**: Đúng R-02 và owner decision; error field-specific cho records cũ.

**Alternatives rejected**: Partial unique indexes chỉ active records (cho phép reuse, gây không restore được/historical identity ambiguity); tự sửa code/slug/SKU (không được owner cho phép).

### 7. Atomic productCode allocation and slug lifecycle

**Owner direction 2026-11-18**: Product create API ignores any client-supplied productCode and allocates `SP` plus a six-digit-minimum sequence through a singleton atomic counter. The existing global unique index is retained and code lookup includes archived records. ProductCode never changes on update. Create slug derives from the Vietnamese name unless Admin has edited it, normalizes to ASCII kebab-case and resolves collisions with numeric suffixes, including concurrent requests and archived Products. Update name preserves slug; an explicit slug edit validates format/uniqueness and rejects collisions.

**Rationale**: Prevent code collisions under simultaneous ADMIN creates, keep product/SKU identities distinct and retain stable old links.

### 8. Server-paged product category picker

**Owner direction 2026-11-18**: The picker API returns eligible leaf child categories whose root parent is active and not archived, with full path, stable order, bounded page/limit, and diacritic-insensitive search over all eligible rows. Search query is applied only on explicit Search/Enter. Product create and every product update recheck current category/leaf/path under category lifecycle fences before commit; stale/ineligible selection aborts the entire product/image/category-counter update.

**Rationale**: The client cannot search only the visible page or rely on a stale category tree snapshot.

### 9. Product-specific SKU sequence and service-level attribute uniqueness

**Owner direction 2026-11-18**: New API SKU uses `<productCode>-Vnnn`, with an atomic per-product sequence ID, global SKU unique index, and bounded collision retry. Product lifecycleVersion is incremented before checking duplicate attribute identities and creating/updating a SKU, serializing same-product writers. Store attributes as stable keys and separate display labels; material/color/size legacy keys map to Vietnamese labels. Attribute identity is a normalized, sorted label/value set; blank bundle is the default SKU and may occur once/product. Do not add a unique attribute index or auto-merge legacy records; compare legacy maps during writes, include archived siblings, and direct an archived match to restore.

**Rationale**: Keeps old schema data readable without a risky backfill/index build while protecting all new writes and concurrent requests.

## Dependencies and open implementation checks

- Trước code, xác minh lại MongoDB server version/deployment transaction support và đúng docs Mongoose/driver patch đang cài.
- Cần kiểm tra test fixture harness thực sự isolated trên loopback replica set `_test`; không cần seed database dev.
- Search hiện dùng diacritic-insensitive regex; archived lists phải áp page bounds/stable sort và không claim indexed full-text SLA.
- Không có external provider/API, payment, stock mutation hoặc database cleanup job trong feature.
