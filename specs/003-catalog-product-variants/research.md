# Research: Danh mục, sản phẩm và biến thể SKU

**Ngày rà**: 2026-10-18. Nghiệp vụ đã chốt trong `spec.md`; nội dung sau là technical design proposal, không thay đổi D-01–D-04.

## 1. Local MongoDB topology và transactions

**Evidence đọc-only trong môi trường hiện tại**:

- MongoDB local version `8.3.11`, endpoint `127.0.0.1:27017`; `hello` trả `topology=standalone`, không có `setName`.
- Windows service `MongoDB` chạy bằng `D:\MongoDB\bin\mongod.exe --config D:\MongoDB\bin\mongod.cfg --service`. Config dùng `D:\MongoDB\data`, `bindIp: 127.0.0.1`; replication hiện chưa cấu hình.
- Không tìm thấy `mongosh.exe` trong PATH. Không thay đổi service, database, `dbPath` hoặc `.env` khi lập plan.

**Decision**: Cross-document catalog mutations cần multi-document transactions trên replica set/sharded cluster. Current standalone không transaction-capable; một replica set một node là prerequisite cho local integration/concurrency tests, không phải production HA.

**Rationale and invariant design proposal**:

- Category và Product nằm ở collection riêng. `childCount`/`directProductCount` guard counters là proposal nội bộ để hai operation cạnh tranh cùng ghi category document; transactions khiến chỉ một operation tạo vi phạm có thể commit. Product create/move, child create và category reparent cập nhật counters cùng các documents liên quan trong một transaction.
- Parent status chỉ cập nhật một category document; storefront tính effective status từ toàn bộ ancestor path, không bulk-update child/product records.
- Chỉ unique indexes bảo đảm productCode/product slug/SKU không trùng khi insert đồng thời; pre-check ở service chỉ hỗ trợ thông báo UX.
- Một transaction dùng một Mongoose session, mọi read/write trong transaction truyền session rõ ràng, tuần tự và có retry/error handling. Không dùng `Promise.all()` trong transaction.

**Local replica-set setup required before implementation tests** (đã đối chiếu với service/config hiện có, chưa thực hiện):

1. Sao lưu dữ liệu đang dùng và giữ nguyên `storage.dbPath`/`net.bindIp`.
2. Cài MongoDB Shell theo tài liệu chính thức do `mongosh` chưa có trong PATH.
3. Chỉnh đúng file `D:\MongoDB\bin\mongod.cfg` (không thay thế nội dung khác) để thêm:

   ```yaml
   replication:
     replSetName: rs0
   ```

4. Sau khi operator cho phép, restart Windows service `MongoDB`; kết nối shell tới localhost và khởi tạo một lần:

   ```javascript
   rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: '127.0.0.1:27017' }] })
   rs.status()
   ```

5. Xác nhận có PRIMARY và `hello.setName === 'rs0'`; cập nhật `MONGODB_URI` local có `replicaSet=rs0` mà không ghi URI/credentials vào log.
6. Chạy integration tests trên database `webselling_auth_*_test` tách biệt; cleanup chỉ qua helper test hiện có.

Nếu replica set chưa sẵn, transaction API writes fail closed và transaction tests phải báo prerequisite missing/skip rõ ràng; không giả lập transaction bằng mock hoặc tự đổi topology trong implementation.

## 2. Transaction and concurrency approach

**Decision proposal**: Mongoose `Connection#transaction()` dùng driver callback transaction để các query cùng phiên commit/rollback nguyên khối và retry lỗi transient theo hành vi được tài liệu hóa.

- **Create child**: chỉ category root; điều kiện `directProductCount=0`; increment `childCount` và insert child trong cùng transaction. Nhiều child của root được phép.
- **Assign/create/move product**: target phải là leaf (`childCount=0`); đổi product `categoryId` cùng counter source/target. Product có thể thuộc root nếu root hiện không có child.
- **Create/reparent category**: validate max depth, target root, không self/cycle; không đưa root có children xuống làm child; cập nhật old/new parent counters và `parentId` cùng transaction. Category không hard-delete.
- **Product-to-parent race**: product assignment tăng `directProductCount`, child creation kiểm tra và ghi cùng category doc. Transaction conflict khiến một bên retry/re-evaluate, không để parent đồng thời có product trực tiếp và child.
- **Image/status/variant updates**: images chỉ thay ordered references; product status/category active không kéo theo state mutation descendants; variant status/price là record riêng. Những operation không đổi cross-document relationship không cần transaction ngoài unique-index write.
- Guard counters không public. Integration tests đối chiếu counters với data sau create/move/reparent, inject failure để xác minh rollback, và tạo các request đồng thời qua API thật.

**Alternative rejected**: check-then-write ngoài transaction dễ race giữa assignment và thêm child/reparent; counters cập nhật tách rời có thể lệch khi process dừng giữa writes; hard-delete hoặc cascade status thay đổi sẽ vi phạm quyết định owner.

## 3. Money, indexes, queries and images

- Existing `docs/DATABASE.md` specifies int64 BSON `Long`/Mongoose BigInt and decimal-string JSON. Use `priceVnd` with `bigint`/BSON Long, validate `>= 0`, permit `0`, serialize JSON money as decimal string; never use JS floating point for comparisons/sort.
- Unique indexes: `products.productCode`, `products.slug`, `variants.sku`. Proposed query indexes: products `{categoryId, businessStatus}`, variants `{productId,isActive}`, categories `{parentId,isActive}`. Category slug uniqueness is not an owner decision; use category IDs in routes.
- Category parent selection expands to permitted descendants; child selection is exact. Customer status filter is absent; admin status filters only affect management endpoints.
- Public product list excludes discontinued products and any branch with an inactive category ancestor. Direct product detail for a discontinued product is available only if its category path is active and returns unavailable status. Inactive variants remain in detail as disabled options.
- Compute product `startingPriceVnd` from the minimum of variants included in the public display set; since inactive variants are shown disabled by Q2, they are included when returned. Use the same derived value for ascending/descending price sort. Return `null` when there are no variants; no stock or fake availability fields.
- The original design used owner-approved URL references with alt text and no upload service. **Superseded by the owner decision on 2026-11-06**: ADMIN selects product image files; the server validates them and stores them outside Git for public storefront delivery. Removing a reference still never deletes the source. Legacy URL references remain supported.

## 4. Routing and frontend design

**Decision proposal**: Add `react-router` 8.4.0 for direct product/category/Admin URLs and browser history; use `BrowserRouter` in the existing client bootstrap and keep the existing `AuthProvider`/auth routes. There is no router dependency in current `client/package.json`.

**Compatibility check**: npm registry metadata for `react-router@8.4.0` reports Node `>=22.22.0` and React peer `>=19.2.7`; current repo Node `24.14.1` / React `19.3.0` satisfy these. Official installation docs use `react-router` package. Dependency not installed as this is plan-only.

**Frontend design plan from `frontend-design` skill and `docs/UI_GUIDELINES.md`**:

- Use existing palette: Canvas `#F3F6F3`, Surface `#FFFFFF`, Ink `#24332E`, Forest `#24594D`, Walnut `#9B633A`, Line `#D7E0DA`; Be Vietnam Pro; existing radius/contrast tokens. No per-page palette override.
- **Concept A (selected)**: product imagery/material is the focal point. Desktop catalog has a narrow category-tree rail and a broad, quiet image-led product area; detail uses a large gallery next to product/variant/price information. Admin has a category-tree rail and structured product/variant rows, not a dashboard made of identical cards.
- **Concept B (rejected)**: equal rounded SaaS cards for every product, filter, and editor section; it hides product material and adds generic visual chrome.
- Mobile collapses category tree to a labeled nested picker/list, product results to non-overflowing image/text blocks, and detail to gallery then product/variant/price. Admin rows become vertical blocks. Variant choice, image fallback and state text remain keyboard accessible.
- Reuse `AuthProvider`, design tokens, shadcn Button/Input/Select/Alert/Label, shared FormField/FormMessage/LoadingStatus/SectionHeading and Lucide. `AuthLayout` remains auth-only; `CatalogLayout` is a shared shell for storefront and Admin because the current app has no general catalog shell.
- Loading, empty, unavailable, validation, network and forbidden states are explicit; no fake inventory, upload controls, cart or payment CTA.

**Critique and revision**: An initial neutral card-grid idea was replaced by an image-led furniture gallery plus compact category structure. The chosen concept uses the product's materials as the distinctive visual anchor while keeping forest controls, type and interaction states consistent with the approved system. No code or UI preview was produced during planning.

**Official sources consulted 2026-10-18**:

- MongoDB Manual: [Transactions](https://www.mongodb.com/docs/manual/core/transactions/) and [Convert a Standalone to a Replica Set](https://www.mongodb.com/docs/manual/tutorial/convert-standalone-to-replica-set/).
- Mongoose 9.11.2: [Transactions](https://mongoosejs.com/docs/transactions.html).
- React Router: [Library Installation](https://reactrouter.com/start/library/installation); package compatibility from [npm registry metadata](https://registry.npmjs.org/react-router/latest).
