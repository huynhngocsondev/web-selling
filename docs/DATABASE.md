# Thiết kế cơ sở dữ liệu MongoDB

Cập nhật ngày 2 tháng 11 năm 2026. Đây là thiết kế dữ liệu đề xuất để triển khai yêu cầu trong `REQUIREMENTS.md`, chưa phải mã model và chưa phải thay đổi nghiệp vụ đã được chủ dự án duyệt. Tên trường dùng tiếng Anh để thống nhất với code dự kiến; giải thích bằng tiếng Việt. D-01/D-02 đã được chủ dự án cập nhật cùng ngày: payment due 15 phút từ lúc tạo order, verification grace đúng 5 phút. Lưu hai deadline cố định; không cấu hình hoặc tính lại deadline của order đã tạo. D-03–D-06 giữ nguyên; D-06 chốt thời điểm order-linked issue/tiêu thụ reservation.

**Cập nhật quyết định chủ dự án — 2026-11-06:** địa chỉ giao hàng mặc định được lưu dưới dạng subdocument tùy chọn `users.defaultShippingAddress`, không dùng collection riêng `userAddresses`. Đây là địa chỉ tài khoản có thể cập nhật; địa chỉ giao hàng của từng order vẫn là snapshot riêng, bất biến. Subdocument gồm `recipientName`, `phone`, `streetAddress`, `localityId` và `wardCode`; `wardCode` có thể vắng ở dữ liệu cũ nhưng địa chỉ mới phải chọn phường/xã. Mã/tên ward được xác minh bằng catalogue cộng đồng MIT `vietnamese-provinces-database` v5.2.0; không thay thế catalogue tỉnh/thành Decision 19 hoặc cấu hình phí.

## 1. Quy ước và mức độ xác nhận

- **[ĐÃ CHỐT]**: yêu cầu trong `PROJECT.md`/`REQUIREMENTS.md` hoặc quyết định D-01 đến D-06.
- **[ĐỀ XUẤT]**: cách tổ chức collection, tên trường, index và cơ chế kỹ thuật để đáp ứng yêu cầu; xem lại khi viết spec/code tính năng.
- **[CHƯA ĐỦ]**: thông tin nghiệp vụ/dữ liệu thực tế chưa được cung cấp; tài liệu không tự đặt giá trị thay thế.
- Tiền và số lượng lưu dưới dạng số nguyên 64-bit BSON `Long` (BSON `int64`), không dùng số thực. Với Mongoose, đề xuất ánh xạ sang `Schema.Types.BigInt` và dùng `bigint` trong TypeScript; Mongoose/BSON driver sẽ tuần tự hóa giá trị thành BSON `Long`. Cần xác minh API/type này theo phiên bản Mongoose thực tế trước khi viết model. Nếu dùng BSON `Long` trực tiếp từ driver, giữ kiểu `Long` xuyên suốt tầng persistence, không chuyển qua `number`.
- Tính toán tiền/số lượng bằng `bigint` (hoặc kiểu `Long` tương ứng), kiểm tra phạm vi int64 và quy tắc nghiệp vụ trước khi lưu. Không chuyển tiền/số lượng 64-bit sang JavaScript `number` vì vượt `Number.MAX_SAFE_INTEGER` có thể mất độ chính xác. JSON không có kiểu bigint: API nên nhận/trả tiền và số lượng dưới dạng chuỗi thập phân (ví dụ `"8000000"`), và parse chuỗi đã validate thành `bigint`; không serialize thành JSON number.
- Default là giá trị ứng dụng gán khi tạo document. JSON Schema Validator kiểm tra kiểu/tính hợp lệ nhưng không tự tạo default.
- Các collection dùng `_id: ObjectId` mặc định. `createdAt`, `updatedAt` là thời gian UTC; `createdAt` bắt buộc và `updatedAt` được cập nhật khi document thay đổi.
- Mọi document mutable có `createdAt` và `updatedAt` bắt buộc, cả hai mặc định là thời điểm tạo. `updatedAt` đổi ở mọi mutation thành công. Append-only `inventoryMovements` cố ý chỉ có `createdAt`; phiếu nhập/xuất sau khi ghi sổ cũng được đề xuất bất biến, vì vậy chỉ có `createdAt`. Các trường con nhúng dùng mốc thời gian riêng khi cần; quy tắc cụ thể được ghi ở bảng trường.
- Quy ước timestamp theo collection: dùng cặp `createdAt`/`updatedAt` cho `users`, `categories`, `products`, `variants`, `inventoryBalances`, `inventoryReservations`, `carts`, `administrativeLocalities`, `localityCatalogVersions`, `shippingRates`, `shippingGroups`, `orders`, `payments`, `refundCases`; chỉ `createdAt` cho append-only `inventoryReceipts`, `inventoryIssues`, `inventoryMovements`, `paymentEvents`. Với phiếu nhập/xuất, đây là đề xuất ghi sổ bất biến; sửa sai bằng record điều chỉnh mới.

## 2. Collection và mục đích

| Collection | Mục đích |
|---|---|
| `users` | Tài khoản và ba vai trò CUSTOMER, STAFF, ADMIN. |
| `sessions` | **[ĐỀ XUẤT cho feature 002]** Server-side sessions do store quản lý; không lưu session token ở browser storage hoặc lưu mật khẩu trong session. |
| `categories` | Cây danh mục tối đa hai cấp theo owner decision của feature 003. |
| `products` | Thông tin mẫu nội thất và trạng thái kinh doanh. |
| `variants` | Biến thể có SKU duy nhất, giá và trạng thái riêng. |
| `inventoryBalances` | Tồn thực tế (`onHand`) và lượng đang giữ/dành (`reserved`) theo biến thể. |
| `inventoryReceipts` | Phiếu nhập và các dòng nhập. |
| `inventoryIssues` | Phiếu xuất độc lập và order-linked full-order issue theo D-06. |
| `inventoryMovements` | Sổ biến động kho bất biến, truy vết và chống ghi nhận lặp. |
| `inventoryReservations` | Giữ/dành hàng trên từng dòng đơn, chỉ giải phóng/tiêu thụ một lần. |
| `carts` | Giỏ guest/CUSTOMER; cart không tạo order hoặc reservation. |
| `administrativeLocalities` | Danh mục tỉnh/thành được import từ nguồn chính thức, có version/provenance; tách khỏi phí và trạng thái phục vụ. |
| `localityCatalogVersions` | Nguồn, phiên bản/ngày hiệu lực, checksum và thời điểm import của từng bản danh mục địa phương. |
| `shippingRates` | Phí nền VND và trạng thái phục vụ theo locality ID ổn định. |
| `shippingGroups` | Nhóm vận chuyển, code duy nhất và phụ phí mỗi đơn vị; SKU tham chiếu group. |
| `orders` | Đơn cùng snapshot giá, phí, địa chỉ tại thời điểm mua và lịch sử trạng thái. |
| `payments` | Trạng thái tổng hợp thanh toán, phương thức và các lần thử; tách khỏi trạng thái đơn. |
| `paymentEvents` | Bằng chứng/sự kiện xác minh khoản thu, có khóa ổn định và unique index chống ghi nhận cùng giao dịch thực tế hai lần. |
| `refundCases` | Đối soát và theo dõi hoàn tiền thủ công. |

Không tạo collection riêng cho dòng đơn, dòng phiếu, địa chỉ snapshot hay lịch sử trạng thái: các dữ liệu này có vòng đời gắn với document cha và được nhúng.

## 3. Trường và cấu trúc dữ liệu

**Bắt buộc** nghĩa phải có khi tạo; **Mặc định** là giá trị ứng dụng nếu không truyền; `—` là không có mặc định. Trường nullable có thể không có hoặc là `null` khi tình huống chưa phát sinh.

### 3.1 Tài khoản và catalog

**`users`**

| Trường | Kiểu | Bắt buộc / mặc định | Ý nghĩa |
|---|---|---|---|
| `email` | String | Có / — | Chuẩn hóa chữ thường; duy nhất. |
| `passwordHash` | String | Có / — | **[ĐỀ XUẤT cho feature 002]** Argon2id PHC hash với salt riêng/work parameters; không lưu mật khẩu rõ. Benchmark parameters trước khi chốt implementation. |
| `displayName` | String | Có / — | Tên hiển thị. |
| `phone` | String | Không / không có | Số điện thoại; tính duy nhất chưa chốt. |
| `role` | String enum | Có / `CUSTOMER` | `CUSTOMER`, `STAFF`, `ADMIN`; backend kiểm tra quyền. |
| `isActive` | Boolean | Có / `true` | Tài khoản có được sử dụng. |
| `isInitialAdmin` | Boolean | **[ĐỀ XUẤT]** Có / `false` | Marker bất biến do bootstrap CLI đặt cho ADMIN đầu tiên; không xóa khi disable. Unique partial index chặn hai ADMIN đầu tiên đồng thời. |
| `authVersion` | Integer | **[ĐỀ XUẤT cho feature 002]** Có / `0` | Counter nội bộ; tăng atomically mỗi lần CUSTOMER/STAFF đổi active status. Không trả API; session lưu version lúc login và phải khớp để được phép. |
| `defaultShippingAddress` | Subdocument tùy chọn | Không / không có | Địa chỉ giao hàng mặc định của CUSTOMER: `recipientName`, `phone`, `streetAddress`, `localityId`, `wardCode` (tùy chọn chỉ để tương thích dữ liệu cũ). Backend chỉ đọc/ghi qua API CUSTOMER owner-scoped; account DTO không trả trường này. Lưu/đổi địa chỉ tài khoản không sửa order snapshots. |
| `createdAt`, `updatedAt` | Date | Có / thời điểm tạo | Dấu thời gian. |

Đăng ký công khai luôn gán `role=CUSTOMER` ở backend. `isInitialAdmin=true` chỉ được gán bởi one-time bootstrap; thao tác tạo STAFF của ADMIN đặt `role=STAFF` ở backend. Không nhận role làm nguồn authority từ client.

Trong feature 002, khi ADMIN đổi active status của CUSTOMER/STAFF, backend cập nhật `isActive` và tăng `authVersion` trong cùng một atomic update. Mọi session giữ version lúc login; middleware so sánh version với account hiện tại để revoke session cũ ở request kế tiếp. Kích hoạt lại account không giảm version và không làm session cũ hợp lệ. ADMIN target không được thay đổi status qua thao tác này.

**`sessions` — đề xuất store-managed collection cho feature `002-auth-access`**

| Trường/store value | Kiểu | Ý nghĩa |
|---|---|---|
| `_id` | String | Store lookup key. Đề xuất hash-transform session ID trước khi lưu để không giữ raw cookie ID làm khóa DB. |
| `session` | Object/serialized payload | Tối thiểu `userId`, `authVersion`, CSRF token, `absoluteExpiresAt` và cookie metadata; không có password/hash. Đề xuất mã hóa payload qua cryptoAdapter; key riêng `SESSION_STORE_ENCRYPTION_KEY` lấy từ server environment. |
| `expires` | Date | Expiry do session store dùng cho garbage collection/TTL; có thể được store touch cập nhật và **không** phải nguồn quyết định quyền. |
| `createdAt`, `updatedAt` | Date tùy chọn | Store timestamps nếu bật để hỗ trợ kiểm tra vận hành; không log session body/token. |

Session store chỉ cho phép request khi `absoluteExpiresAt` chưa qua và user hiện tại còn `isActive=true`; middleware đọc user/role từ MongoDB. `connect-mongo` có thể refresh field `expires` khi tương tác; MongoDB TTL chạy nền và không xóa ngay tại deadline. Do đó app phải enforce absolute expiry độc lập, không silent-renew; TTL index chỉ dọn stale session document.

### Quy tắc catalog đã được chủ dự án chốt cho feature `003-catalog-product-variants`

Các mục sau là **quyết định nghiệp vụ**, không còn là đề xuất schema:

- Category là cây tối đa hai cấp: root có thể chứa child; cấm cấp ba, parent trỏ chính nó hoặc tạo vòng lặp. Sản phẩm thuộc đúng một category leaf; root không có child cũng là leaf.
- Không cho thêm child vào category đang có sản phẩm; ADMIN chuyển sản phẩm sang leaf khác trước. Không xóa cứng category. Khi chỉ đổi parent của category, kết quả phải tiếp tục thỏa giới hạn độ sâu và không tạo cycle.
- ADMIN quản lý category tree. STAFF không có quyền ghi category, product hoặc variant trong feature này.
- Khi một category bị tắt, category đó và toàn bộ nhánh bị ẩn khỏi storefront, gồm cả direct product URLs trong nhánh. Không đổi status lưu riêng của child category hoặc product. Khi bật lại ancestor, chỉ phần tử còn active/theo trạng thái riêng mới hiển thị. Effective category visibility phụ thuộc category và mọi ancestor.
- ProductCode và product slug duy nhất giữa các sản phẩm; SKU duy nhất giữa các variant toàn hệ thống.
- Storefront ẩn discontinued khỏi danh sách nhưng direct detail có thể trả về trạng thái ngừng kinh doanh nếu category path còn active. Variant inactive vẫn hiện disabled. Public API chỉ trả dữ liệu phù hợp với chính sách này; status filter chỉ ở giao diện/API quản trị.
- Chọn category cha trên storefront gom sản phẩm đủ điều kiện từ các category con; chọn category con chỉ lấy sản phẩm thuộc category đó. Dữ liệu trả về phải áp dụng effective category visibility, product business status và variant display status.
- Giá khởi điểm/sort theo giá là mức nhỏ nhất của các variant được phép hiển thị; nếu giá khác nhau thì UI ghi “Từ …”. Ảnh dùng URL tới asset được duyệt, có alt text và fallback khi lỗi; gỡ tham chiếu không xóa file nguồn. Feature không upload/lưu file.

### Phương án biểu diễn dữ liệu (đề xuất kỹ thuật, không thay đổi các quyết định trên)

- Có thể biểu diễn cây bằng `categories.parentId`; backend phải kiểm tra độ sâu tối đa, vòng lặp, leaf assignment và điều kiện không thêm child khi category có product. Các điều kiện đồng thời khi thêm child và gán/chuyển product cần được thiết kế ở plan để không vi phạm invariant.
- Có thể lưu ảnh dưới dạng các image references `{url, altText}` trong product; image source/hosting bên ngoài feature. Xóa reference không gọi xóa file nguồn.
- Có thể tính giá khởi điểm từ biến thể được phép hiển thị khi truy vấn catalog, không lưu một giá snapshot riêng trong product. Cách query/index tối ưu hóa sẽ được đề xuất ở plan.
- Slug của category vẫn là lựa chọn định danh kỹ thuật; quyết định uniqueness được chốt ở feature này là `products.slug` giữa các product, không tự suy ra unique category slug từ schema cũ.

**`categories`**

| Trường | Kiểu | Bắt buộc / mặc định | Ý nghĩa |
|---|---|---|---|
| `name` | String | Có / — | Tên danh mục. |
| `slug` | String | Không / không có | Định danh URL category là lựa chọn kỹ thuật; không phải slug sản phẩm đã được owner xác nhận unique. Có thể dùng ID nếu không cần slug. |
| `description` | String | Không / `""` | Mô tả. |
| `parentId` | ObjectId (`categories`) | Không / `null` | Đề xuất kỹ thuật biểu diễn cha; root là null. Business depth tối đa 2 cấp, không self-reference/cycle. Product chỉ tham chiếu leaf. |
| `isActive` | Boolean | Có / `true` | Trạng thái riêng đã chốt; trạng thái effective còn phụ thuộc toàn bộ ancestor path. |
| `createdAt`, `updatedAt` | Date | Có / thời điểm tạo | Dấu thời gian. |

**`products`**

| Trường | Kiểu | Bắt buộc / mặc định | Ý nghĩa |
|---|---|---|---|
| `name` | String | Có / — | Tên mẫu nội thất. |
| `productCode` | String | Có / — | Mã sản phẩm; duy nhất giữa các product theo owner decision. |
| `slug` | String | Có / — | Slug sản phẩm; duy nhất giữa các product theo owner decision. |
| `categoryId` | ObjectId (`categories`) | Có / — | Đúng một category leaf theo owner decision. |
| `description` | String | Không / `""` | Mô tả. |
| `images` | Array<Object> | Không / `[]` | Owner quyết định dùng URL asset được duyệt, alt text, fallback hiển thị và không upload/lưu file trong feature. Đề xuất object tham chiếu `{url, altText}`; hình dạng persistence là lựa chọn kỹ thuật. Gỡ reference không xóa file nguồn. |
| `businessStatus` | String enum | Có / `ACTIVE` | Trạng thái riêng của sản phẩm; discontinued không mua mới. Storefront còn kiểm tra status của category path, nhưng không ghi đè trường này khi ancestor đổi trạng thái. Enum code cụ thể là lựa chọn kỹ thuật. |
| `createdAt`, `updatedAt` | Date | Có / thời điểm tạo | Dấu thời gian. |

**`variants`**

| Trường | Kiểu | Bắt buộc / mặc định | Ý nghĩa |
|---|---|---|---|
| `productId` | ObjectId (`products`) | Có / — | Sản phẩm sở hữu biến thể. |
| `sku` | String | Có / — | SKU duy nhất toàn hệ thống giữa các variant theo owner decision. |
| `attributes` | Object<String,String> | Không / `{}` | Ví dụ chất liệu, màu, kích thước. |
| `priceVnd` | Long | Có / — | Giá không âm; 0 được phép. |
| `isActive` | Boolean | Có / `true` | Biến thể inactive không được mua; storefront hiển thị disabled theo owner decision. |
| `shippingGroupId` | ObjectId (`shippingGroups`) | Không / không có | Nhóm phụ phí vận chuyển; SKU cũ hoặc chưa cấu hình có thể thiếu group nhưng không đủ điều kiện checkout. Không tự backfill SKU hiện có. |
| `createdAt`, `updatedAt` | Date | Có / thời điểm tạo | Dấu thời gian. |

Tồn kho không lặp trong `variants`: nguồn dữ liệu tồn là `inventoryBalances`; backend đọc balance và không nhận tồn từ client.

### 3.2 Kho và chống xử lý trùng

**`inventoryBalances`** — một document cho mỗi biến thể.

| Trường | Kiểu | Bắt buộc / mặc định | Ý nghĩa |
|---|---|---|---|
| `variantId` | ObjectId (`variants`) | Có / — | Biến thể, duy nhất. |
| `onHand` | Long | Có / `0` | Hàng thực tế trong kho. |
| `reserved` | Long | Có / `0` | Hàng đang giữ/dành nhưng chưa xuất. |
| `createdAt`, `updatedAt` | Date | Có / thời điểm tạo | Tạo balance lúc khởi tạo biến thể; cập nhật `updatedAt` khi số dư đổi. |

Bất biến đề xuất: `0 <= reserved <= onHand`; có thể bán = `onHand - reserved`. Thanh toán đúng hạn vẫn giữ hàng dành cho đơn. Theo D-06, chỉ order đang PROCESSING từ payment-confirmed flow và mọi reservation ALLOCATED mới đủ điều kiện SHIPPING. Khi ADMIN xác nhận, order-linked issue, movements, reservation consumption, giảm đồng thời `onHand`/`reserved` và order status cùng commit trong một transaction. Pending, cancelled, expired-unpaid, status sai hoặc reservation mismatch không ghi gì. Hủy/hết hạn unpaid trước khi xuất chỉ giảm `reserved`, không tăng `onHand`; deadline không áp dụng lại sau payment-confirmed.

**`inventoryReceipts`** — đầu phiếu và dòng nhúng.

| Trường | Kiểu | Bắt buộc / mặc định | Ý nghĩa |
|---|---|---|---|
| `receiptCode` | String | Có / — | Mã phiếu duy nhất. |
| `receivedAt` | Date | Có / thời điểm tạo | Ngày nhập. |
| `createdBy` | ObjectId (`users`) | Có / — | Người lập, cần quyền backend. |
| `lines` | Array<Object> | Có / — | Ít nhất một dòng `{_id:ObjectId, variantId:ObjectId, skuSnapshot:String, quantity:Long>0, note:String}`. `unitCostVnd:Long` nullable, vì giá vốn chưa được yêu cầu. Mỗi dòng có `_id` ổn định riêng, kể cả nhiều dòng cùng variant. |
| `note` | String | Không / `""` | Ghi chú chung. |
| `createdAt` | Date | Có / thời điểm tạo | Dấu thời gian; phiếu đã ghi sổ là bất biến theo đề xuất. Sửa sai bằng biến động/phiếu điều chỉnh mới, không sửa lịch sử đã ghi. |

**`inventoryIssues`** — đầu phiếu và dòng nhúng. Phiếu độc lập giữ quy tắc xuất từ available stock; order-linked issue theo D-06 có unique link tới order, đúng một line cho từng order line và chỉ được tạo/ghi sổ trong transaction `PROCESSING → SHIPPING` cùng order status/reservation/balances/movements. Retry của issue POSTED trả kết quả cũ; invalid transition hoặc một line lỗi không để lại phiếu hoặc delta kho.

| Trường | Kiểu | Bắt buộc / mặc định | Ý nghĩa |
|---|---|---|---|
| `issueCode` | String | Có / — | Mã phiếu duy nhất. |
| `issuedAt` | Date | Có / thời điểm tạo | Ngày xuất. |
| `createdBy` | ObjectId (`users`) | Có / — | Người lập. |
| `orderId` | ObjectId (`orders`) | Không / không có | Đơn liên quan; bỏ hẳn trường này nếu phiếu không gắn đơn để unique index có điều kiện hoạt động đúng. |
| `lines` | Array<Object> | Có / — | Ít nhất một dòng `{_id:ObjectId, variantId:ObjectId, skuSnapshot:String, quantity:Long>0, orderItemId:ObjectId|null}`. Mỗi dòng có `_id` ổn định riêng, kể cả nhiều dòng cùng variant. |
| `note` | String | Không / `""` | Ghi chú. |
| `createdAt` | Date | Có / thời điểm tạo | Dấu thời gian; phiếu đã ghi sổ là bất biến theo đề xuất. Sửa sai bằng biến động/phiếu điều chỉnh mới. |

**`inventoryReservations`** — một document cho một dòng đơn.

| Trường | Kiểu | Bắt buộc / mặc định | Ý nghĩa |
|---|---|---|---|
| `orderId`, `orderItemId` | ObjectId (`orders`), ObjectId | Có / — | Đơn và `_id` dòng đơn. |
| `variantId` | ObjectId (`variants`) | Có / — | Biến thể được giữ. |
| `quantity` | Long | Có / — | Số lượng dương. |
| `status` | String enum | Có / `HELD` | `HELD`, `ALLOCATED`, `RELEASED`, `CONSUMED`. |
| `expiresAt` | Date | Có / — | Order `008_V1`: `verificationEndsAt`; legacy 007: giữ expiry đã lưu. Worker dispatch theo policy version; không gia hạn reservation cũ. |
| `releasedAt`, `consumedAt` | Date | Không / không có | Thời điểm giải phóng/tiêu thụ. |
| `createdAt`, `updatedAt` | Date | Có / thời điểm tạo | Dấu thời gian. |

**`inventoryMovements`** — log bất biến, mỗi document là một biến động một biến thể.

| Trường | Kiểu | Bắt buộc / mặc định | Ý nghĩa |
|---|---|---|---|
| `operationKey` | String | Có / — | Khóa duy nhất, ví dụ `receipt:<receiptId>:<receiptLineId>`, `issue:<issueId>:<issueLineId>`, `release:<orderId>:<orderItemId>`. Khóa dòng dùng `_id` bất biến, không chỉ dùng variantId nên các dòng hợp lệ cùng variant không đụng khóa. |
| `variantId` | ObjectId (`variants`) | Có / — | Biến thể bị tác động. |
| `kind` | String enum | Có / — | `RECEIPT`, `RESERVE`, `RELEASE`, `ISSUE`. |
| `quantityDeltaOnHand`, `quantityDeltaReserved` | Long | Có / `0` | Delta có dấu của tồn thực tế/lượng giữ. |
| `onHandAfter`, `reservedAfter` | Long | Có / — | Số dư sau biến động. |
| `referenceType` | String enum | Có / — | `RECEIPT`, `ISSUE`, `ORDER_RESERVATION`, `ORDER_CANCELLATION`. |
| `referenceId` | ObjectId | Có / — | ID phiếu/đơn/giữ liên quan. |
| `actorId` | ObjectId (`users`) | Không / `null` | Người thao tác nếu có. |
| `createdAt` | Date | Có / thời điểm tạo | Thời điểm ghi. |

Mỗi dòng phiếu, kể cả cùng variant, được xử lý riêng với `operationKey` chứa `_id` dòng. Balance được `$inc` cho từng dòng hoặc cộng gộp trong transaction; nếu cộng gộp thì vẫn ghi movement từng dòng với cùng kết quả balance sau thao tác (hoặc quy ước một movement tổng hợp có operation key riêng). Không được sinh operation key mới khi retry cùng phiếu. Thay đổi balance, trạng thái phiếu/reservation và movement cần cùng MongoDB transaction; phiếu ghi sổ bất biến.

### 3.3 Giỏ, địa chỉ và phí

**`carts`** — thiết kế đề xuất hỗ trợ cart CUSTOMER lưu theo tài khoản và cart guest trong ngữ cảnh trình duyệt; lựa chọn hiện tại cho feature 006 được chi tiết tại `specs/006-shopping-cart/data-model.md`.

| Trường | Kiểu | Bắt buộc / mặc định | Ý nghĩa |
|---|---|---|---|
| `ownerType`, `state` | Enum | Có | `GUEST`/`CUSTOMER`; guest `ACTIVE`/`MERGED`/`EXPIRED`, cart CUSTOMER `ACTIVE`. |
| `userId` | ObjectId (`users`) | CUSTOMER cart: có; guest cart: không | Owner lấy từ principal đã xác thực, không từ payload. |
| `guestTokenHash` | String | Guest cart: có; CUSTOMER cart: không | SHA-256 digest của opaque guest cookie; raw token không lưu. |
| `items` | Array<Object> | Có / `[]` | VariantId, positive BSON int64 quantity, server-captured SKU/product/attribute/price-at-add snapshots; mỗi variant tối đa một dòng. Snapshot không phải giá chính thức hiện hành. |
| `version` | Safe integer | Có / `0` | Tăng trên mutation để phát hiện stale concurrent edits. |
| `expiresAt` | Date | Guest: có; CUSTOMER: không | Guest inactivity 30 ngày theo owner decision; `GUEST_CART_INACTIVITY_DAYS` default giữ 30. Chỉ state-changing mutation thành công mới gia hạn; app kiểm tra deadline tại `now >= expiresAt` và guest-only TTL cleanup. CUSTOMER cart không TTL. |
| `mergedToUserId`, `mergedAt` | ObjectId / Date | Guest `MERGED` only | Dấu vết claim để retry không cộng lại; không lộ cho caller khác. |
| `createdAt`, `updatedAt` | Date | Có / thời điểm tạo | Lần tạo giỏ và cập nhật gần nhất. |

Chủ dự án đã chốt guest cart, CUSTOMER cart bền vững theo tài khoản, gộp guest cart khi CUSTOMER đăng nhập và cấm STAFF/ADMIN dùng cart. Khi merge, các dòng cùng variant cộng số lượng và kết quả không được cộng lặp khi retry. Nếu số lượng vượt tồn khả dụng hoặc variant/sản phẩm/category không còn khả dụng, giữ nguyên dòng và số lượng, đánh dấu lý do; không tự bỏ hoặc giảm. **Quyết định 2026-10-23 cho add/increase:** backend từ chối nếu quantity cuối dòng vượt `onHand - reserved` hiện tại hoặc tồn chưa được xác nhận; trả lượng khả dụng, lượng hiện có trong giỏ, lượng xin thêm và tối đa còn thêm do backend tính. Đây là kiểm tra đọc, không reserve/decrement; nếu tồn giảm sau đó vẫn cho giảm hoặc xóa dòng cũ; merge vẫn giữ toàn bộ quantity. Khi edit/delete cạnh tranh merge, state/version predicate và transaction tạo thứ tự commit: mutation commit trước phải được merge đọc lại; nếu merge commit trước thì thao tác dùng version/token cũ conflict và không ghi đè/làm sống lại giỏ. CUSTOMER xóa variant trước merge nhưng guest cart còn variant đó thì guest line có thể được thêm lại. Cart không chốt giá; checkout tương lai đọc lại giá/tồn. `specs/006-shopping-cart/plan.md` đề xuất opaque token, indexes và transaction/consumed-state merge; owner-confirmed guest inactivity duration là 30 ngày và config default giữ 30. Guest token MERGED/EXPIRED/unknown không được rebinding; GET reset sang token độc lập, mutation từ chối. **Owner decision 2026-10-27:** checkout 007 yêu cầu CUSTOMER đăng nhập và gửi toàn bộ cart; guest checkout không thuộc 007.

**Owner decision — Q-05, 2026-10-27**: Feature 007 checkout requires an authenticated CUSTOMER and submits the entire cart; guest checkout and partial-cart checkout are not included. This supersedes the earlier note above that guest checkout remained undecided. Saved-address CRUD is not inferred by this decision.

**`administrativeLocalities` and `localityCatalogVersions` — feature 007 reference data**

Keep the administrative province/city catalogue separate from shipping fees and whether a location is served. Each locality record references the catalogue version and stores the stable official code verbatim as a string, separately from the internal MongoDB ObjectId. Version metadata records the official source/document, source version/effective date, download/import times and a locally computed SHA-256 fingerprint of the exact imported bytes. Verify publisher-issued checksum/signature separately if provided or required; a locally computed hash is not publisher authentication. Do not join or authorize by free-text name. The application must not embed province lists or guessed codes.

| `administrativeLocalities` field | Type | Required | Meaning |
|---|---|---|---|
| `_id` / `localityId` | ObjectId reference | Yes | Internal record/reference ID; not the source's administrative code. |
| `sourceLocalityCode` | String | Yes | Exact identifier from the source catalogue; never derived from the locality name. |
| `name` | String | Yes | Display name from this catalogue version. |
| `catalogVersion` | String/reference | Yes | The imported source release/version containing this record. |
| `isCurrent` | Boolean | Yes | Whether this locality belongs to the active catalogue version; not a delivery-service setting. |

| `localityCatalogVersions` field | Type | Required | Meaning |
|---|---|---|---|
| `sourceUrl`, `sourceDocumentId` | String | Yes | Official publisher and document/source reference. |
| `sourceVersion`, `effectiveDate` | String/Date | Yes | Published release/effective version; if none exists, record the official source date and local byte fingerprint without inventing a release number. |
| `checksumSha256`, `downloadedAt`, `importedAt` | String/Date | Yes | SHA-256 fingerprint of exact downloaded bytes and download/import audit times. If the publisher provides/requires an authenticity checksum/signature, record and validate that separately. |
| `status` | Enum | Yes | Proposed `CURRENT`/`RETIRED` release state; exact storage model is for plan. |
| `migrationReview` | Object/nullable | For catalogue updates | Explicit previous-version mapping, official mapping-source reference, ADMIN reviewer and per-locality rate disposition; no automatic name/code inference or rate copying. |

These field names/states are technical proposals, not newly approved business rules. If a future official catalogue changes/removes an identifier, preserve old order snapshots and require an explicit mapping/rate review; never silently rewrite historic addresses.

Source research verifies Prime Minister Decision `19/2025/QĐ-TTg`, effective 2025-07-01, with a machine-extractable Appendix I for the 34 current province/city units. The official Gazette source, direct linked PDF, parsed rows, local SHA-256 fingerprint, code stability/change rules and source currentness check are recorded in `specs/007-checkout-orders/research.md`. Decision 19 repeals Decision 124/2004/QĐ-TTg; the Ministry of Finance 2025 XLSX draft remains excluded. Importer/parser code and current tests pass and are checked under the separately approved baseline exception; the missing historical behavioral-red result remains disclosed. The operator imported the official 34-row catalogue into dev `furniture_dev` on 2026-11-02; no rates/service states are configured there, and production has no locality/rate rows. If no release number exists, record the official document/date and compute a local exact-byte fingerprint; a publisher checksum/signature is checked only if published/required. Initial import is distinct from migration; future code changes require explicit reviewed mapping/rate disposition, never name-based or assumed code-retention mappings.

**Owner decision — 2026-10-27**: The locality reference is not editable as arbitrary names by ADMIN. ADMIN configures fees/service status only for a locality present in the verified reference catalogue. No configured/served rate means unavailable for checkout; it is distinct from a configured zero fee.

Thiết kế collection `userAddresses` nêu ở bản cũ đã được thay thế theo quyết định chủ dự án 2026-11-06. Địa chỉ mặc định hiện là subdocument tùy chọn `users.defaultShippingAddress` như mô tả trong mục `users`; không có label, nhiều địa chỉ, district hoặc collection riêng. `wardCode` mới được lưu vào địa chỉ mặc định và order snapshot; order còn lưu `wardName` để hiển thị đúng tên đã xác minh tại thời điểm đặt.

**`shippingRates` — base fee and service area per locality**

| Trường | Kiểu | Bắt buộc / mặc định | Ý nghĩa |
|---|---|---|---|
| `localityId` | Stable ID / reference | Có / — | Liên kết tới locality trong một phiên bản catalog đã xác minh; không dùng tên tự do. |
| `baseFeeVnd` | BSON int64 | Có / — | Phí nền số nguyên VND không âm; `0` là miễn phí chỉ khi được cấu hình rõ. |
| `isServed` | Boolean | Có / phải chọn rõ | ADMIN bật/tắt phục vụ; rate thiếu hoặc false làm checkout unavailable. Không tự chọn trạng thái phục vụ ngầm khi tạo cấu hình. Không xóa cứng rate. |
| `demoOnly` | Boolean | Có / `false`, immutable | `true` chỉ cho rate mẫu do seed demo tạo; quote/order UI phải thể hiện phí mẫu chưa được duyệt kinh doanh. Danh sách cấu hình `/admin/shipping` không thêm nhãn demo ngoài dữ liệu đã lưu. Không dùng marker để thay đổi công thức phí. |
| `updatedBy` | ObjectId (`users`) | Có / — | ADMIN thực hiện thay đổi. STAFF/CUSTOMER không sửa. |
| `createdAt`, `updatedAt` | Date | Có / thời điểm tạo/cập nhật | Audit thời gian; thay đổi nào cũng ghi actor/time. |

Một locality có tối đa một base-rate configuration hiện hành (đề xuất unique index theo `localityId`). ADMIN quản lý tại `/admin/shipping` qua shared dialog. Công thức là `totalShippingFee = baseFee(locality) + Σ(line.quantity × shippingGroup.perUnitSurchargeVnd)`: base fee cộng một lần/order; group surcharge cộng theo từng unit ở từng line, kể cả nhiều line cùng group. Group surcharge dùng chung across localities; chỉ base fee phụ thuộc locality. Không áp dụng subtotal/free-shipping threshold, cap, weight/volume/distance hoặc parcel splitting. Rate update/disable/group update không đổi order snapshot. Business rate values vẫn chưa được chủ dự án cung cấp; demo DB hiện có một rate/nhóm mẫu chỉ để kiểm tra local flow, còn `furniture_dev` và production không có thay đổi.

**`shippingGroups` — shared per-unit transport surcharge groups**

| Field | Type | Required/default | Meaning |
|---|---|---|---|
| `code` | String | Yes | Unique normalized group code. |
| `name`, `description` | String | Name required; description optional | ADMIN-managed group display details. |
| `perUnitSurchargeVnd` | BSON int64 | Yes | Non-negative integer VND added per unit assigned to the group; shared across localities. |
| `isActive` | Boolean | Yes / explicit on create | Inactive groups cannot qualify an SKU for checkout. |
| `demoOnly` | Boolean | Defaults to `false` on create; optional on legacy records, immutable when present | A missing legacy value is treated as `false`; `true` only for a sample fee group created by the guarded demo seed. Customer quote/order UI keeps its demo/non-business marker visible; the `/admin/shipping` configuration list does not add a demo label beyond the saved name/description. |
| `createdBy`, `updatedBy` | ObjectId (`users`) | Yes / current ADMIN | Actor audit for configuration edits. |
| `createdAt`, `updatedAt` | Date | Yes | Creation and last-update time. |

Do not hard-delete a group referenced by a Variant. Deactivate it; referenced SKUs remain editable but cannot be ordered until assigned to an active group. New/edit group and rate actions are ADMIN-only; record actor/time. Do not create fee/group seed records as application constants. On 2026-11-03 the local `furniture_payment_demo` database was manually seeded with one immutable `demoOnly=true` rate and group; they are sample values, not approved business fees.

### 3.4 Đơn, thanh toán và hoàn tiền

**`orders`**

| Trường | Kiểu | Bắt buộc / mặc định | Ý nghĩa |
|---|---|---|---|
| `orderCode` | String | Có / sinh mã duy nhất | Mã hiển thị và nội dung chuyển khoản. |
| `customerId` | ObjectId (`users`) | Có / — | Chủ đơn. |
| `items` | Array<Object> | Có / — | Snapshot nhúng, ít nhất một dòng: `{_id:ObjectId, variantId:ObjectId, productName:String, sku:String, attributes:Object, unitPriceVnd:Long, quantity:Long>0, lineTotalVnd:Long, shippingGroupSnapshot:{code,name,perUnitSurchargeVnd,quantityCharged,surchargeTotalVnd}}`. Group fee snapshot is frozen with the order line. |
| `shippingAddress` | Object | Có / — | Snapshot nhúng gồm `recipientName`, `phone`, stable `localityId`/`localityCode`, `localityName`, `catalogVersionId`, `streetAddress`, `wardCode` và `wardName`. Ward phải được xác minh thuộc tỉnh/thành trong catalogue; trường ward có thể thiếu ở order lịch sử. |
| `subtotalVnd` | Long | Có / tính backend | Tổng tiền hàng từ các dòng. |
| `shippingFeeVnd` | Long | Có / tính backend | Tổng phí snapshot: base fee + group surcharge total. |
| `shippingRateSnapshot` | Object | Có / — | `{localityId:String, provinceCode:String, provinceName:String, localityCatalogVersion:String, baseFeeVnd:Long, groupSurchargeTotalVnd:Long, totalShippingFeeVnd:Long, rateUpdatedAt:Date}`. Snapshot không thay đổi khi rate/group/catalog được cập nhật hoặc locality bị tắt phục vụ. |
| `totalVnd` | Long | Có / tính backend | `subtotalVnd + shippingFeeVnd`; không lấy tổng từ frontend. |
| `status` | String enum | Có / `PENDING_PAYMENT` | `PENDING_PAYMENT`, `CONFIRMED`, `PROCESSING`, `SHIPPING`, `COMPLETED`, `CANCELLED`. |
| `cancelReason` | String enum | Không / không có | Đề xuất `EXPIRED`, `CUSTOMER_REQUEST`; lý do khác/quyền hủy quản trị cần đặc tả. |
| `createdAt` | Date | Có / thời điểm tạo | Với order policy 008, là mốc bắt đầu hai deadline. |
| `deadlinePolicyVersion` | String enum | Không ở legacy; `008_V1` ở order mới | Không có field nghĩa legacy 007; giữ `paymentExpiresAt` cũ. `008_V1` dùng cặp timestamp mới. Không tự backfill policy/deadline vào order cũ. |
| `paymentExpiresAt` | Date | Legacy 007 only | Giữ nguyên timestamp legacy đã lưu (`createdAt + 5 phút`); không dùng làm payment cutoff hoặc verification end cho `008_V1`. |
| `paymentDueAt` | Date | Chỉ `008_V1`; `createdAt + 15 phút` | D-01: hạn để tiền thực nhận; immutable, áp dụng MoMo và chuyển khoản. |
| `verificationEndsAt` | Date | Chỉ `008_V1`; `paymentDueAt + 5 phút` chính xác | D-01: deadline xác minh khoản nhận đúng hạn; tính và lưu khi tạo order, giữ hàng cho tới mốc này, immutable; không phụ thuộc cấu hình thay đổi về sau. |
| `cancelledAt` | Date | Không / không có | Thời điểm hủy. |
| `statusHistory` | Array<Object> | Có / trạng thái khởi tạo | Nhúng `{status:String, at:Date, actorId:ObjectId|null, reason:String|null}`. |
| `idempotencyKey` | String | Có / do client tạo | Chống checkout gửi lặp; unique theo `customerId`. Cách cấp khóa là đề xuất API. |
| `updatedAt` | Date | Có / thời điểm tạo | Lần cập nhật gần nhất. |

Không dùng trạng thái thanh toán/hoàn tiền trong order làm dữ liệu chuẩn; nguồn chuẩn nằm ở collection riêng. Snapshot không đổi khi catalog, phí hay địa chỉ hiện hành đổi.

**`payments`** — phương án ban đầu: một aggregate cho mỗi đơn, các lần thử nằm trong mảng.

| Trường | Kiểu | Bắt buộc / mặc định | Ý nghĩa |
|---|---|---|---|
| `orderId` | ObjectId (`orders`) | Có / — | Duy nhất, một payment document/đơn. |
| `customerId` | ObjectId (`users`) | Có / — | Người mua, phục vụ kiểm tra quyền. |
| `method` | String enum | Có / — | `MOMO` cho checkout mới; `COD` theo policy riêng. Giữ `VNPAY`, BANK_TRANSFER và simulator IDs đã lưu để đọc/tra cứu history, không cho VNPAY checkout mới. |
| `status` | String enum | Có / `UNPAID` | `UNPAID`, `PENDING`, `PAID`, `FAILED`, `EXPIRED`, `CANCELLED` theo yêu cầu. `PAID` chỉ khi receipt đủ điều kiện D-02 được dùng để xác nhận order; receipt muộn được ghi riêng trong paymentEvents/reconciliation và không tự đặt payment thành PAID. |
| `amountDueVnd` | Long | Có / snapshot order | Số cần trả. |
| `receivedAmountVnd` | Long | Có / `0` | Tổng tiền thực nhận xác minh; tách khỏi số phải trả. |
| `receivedAt` | Date | Không / không có | Thời gian từ ngân hàng/cổng nếu có. |
| `verifiedAt` | Date | Không / không có | Thời gian hệ thống/người có quyền xác minh. |
| `verifiedBy` | ObjectId (`users`) | Không / `null` | Người xác minh thủ công. |
| `provider` | String | Có / — | Namespace nhà cung cấp/nguồn giao dịch chuẩn hóa, ví dụ `MOMO` hoặc mã nguồn sao kê ngân hàng; không chứa bí mật/tài khoản. |
| `providerTransactionId` | String | Không / không có | Tham chiếu giao dịch thực tế gần nhất trong payment summary, không phải ID callback hay ID mỗi lần bấm xác nhận. Khóa duy nhất chính thức nằm ở `paymentEvents` theo cặp `(provider, providerTransactionId)`. |
| `attempts` | Array<Object> | Có / `[]` | Nhúng `{_id:ObjectId, method:String, status:String, idempotencyKey:String, providerReference:String|null, createdAt:Date, updatedAt:Date, expiresAt:Date, failureCode:String|null}`. Charge-attempt deadline là `paymentDueAt`; chỉ query/xác minh sự kiện cũ tiếp tục trong grace đến `verificationEndsAt`. `idempotencyKey` chỉ định danh ổn định một yêu cầu khởi tạo payment; không dùng làm khóa callback/xác nhận tiền và không tạo lần thử mới chỉ vì callback lặp hoặc người dùng bấm xác nhận lại. |
| `createdAt`, `updatedAt` | Date | Có / thời điểm tạo | Dấu thời gian. |

**`paymentEvents`** — một document cho một sự kiện tài chính đã xác minh; làm sổ chống lặp bên ngoài aggregate payment.

| Trường | Kiểu | Bắt buộc / mặc định | Ý nghĩa |
|---|---|---|---|
| `eventKey` | String | Có / giá trị biểu diễn từ khóa giao dịch | Biểu diễn log/tra cứu được suy ra ổn định từ `(provider, providerTransactionId)` và event kind, ví dụ `MOMO:tx-123:PAYMENT_RECEIVED`; không phải ràng buộc duy nhất độc lập và không tạo UUID mới theo callback/lần bấm. |
| `paymentId`, `orderId` | ObjectId (`payments`), ObjectId (`orders`) | Có / — | Aggregate và đơn liên quan. |
| `provider` | String | Có / — | Namespace provider/nguồn sao kê chuẩn hóa. |
| `providerTransactionId` | String | Có / — | ID thực tế ổn định của khoản thu. Với MoMo lấy từ kết quả đã xác minh theo tài liệu provider; với chuyển khoản dùng tham chiếu giao dịch sao kê có tính duy nhất. Không có ID đáng tin cậy thì chưa tự ghi nhận giao dịch đủ điều kiện; đưa vào đối soát thủ công mà không tạo khóa giả mỗi lần xác nhận. |
| `eventKind` | String enum | Có / — | Ví dụ `PAYMENT_RECEIVED`; chỉ lưu sự kiện tiền thực nhận đã xác minh trong collection này. |
| `result` | String enum | Có / — | Đề xuất kết quả tách receipt eligibility khỏi trạng thái order: lưu liệu `receivedAt < paymentDueAt`, `verifiedAt < verificationEndsAt`, order còn hiệu lực hay đã hủy. Không suy ra thời điểm nhận từ `verifiedAt`; mã enum cuối cùng cần phản ánh cả điều kiện D-02 và trạng thái order. |
| `receivedAmountVnd` | Long | Có / — | Số tiền thực nhận theo bằng chứng giao dịch. |
| `receivedAt` | Date | Không / không có | Thời điểm nhận tiền thực tế nếu provider/sao kê cung cấp. |
| `verifiedAt` | Date | Có / thời điểm xác minh | Thời điểm backend/người có quyền xác minh. |
| `verifiedBy` | ObjectId (`users`) | Không / `null` | Null với callback hệ thống, user ID với xác minh thủ công. |
| `source`, `reference` | String | source có; reference không / không có | Kênh nhận và tham chiếu không nhạy cảm. |
| `createdAt` | Date | Có / thời điểm tạo | Thời điểm lưu sổ sự kiện; immutable. |

**Owner decisions — 2026-11-02, feature 008:** cùng order chỉ retry cùng phương thức, chỉ sau khi thất bại được xác minh dứt điểm; kết quả chưa rõ chặn retry. Chỉ một bank-feed transaction có memo/order reference chính xác và amount chính xác được tự xác nhận; mismatch/multiple receipts cần ADMIN reconciliation, không auto-PAID. ADMIN có thể cộng thủ công các receipt đã xác minh để đạt đúng amount due trong deadline gốc; nếu nhận thừa, order có thể được xác nhận paid và phần dư theo dõi bằng hoàn thủ công một phần. Vì một order có thể có nhiều actual receipts/refund amounts, schema phải truy vết từng giao dịch và phần hoàn thực tế; không mặc định một tổng amount/một refund case per order là đủ. Chi tiết cardinality/ledger được chốt trong plan.

**Owner decisions on server IPN time:** VNPAY history uses server-received IPN time per 2026-11-12 exception. MoMo Sandbox uses server ingress time of a valid signed+matching IPN per 2026-11-13 owner decision; `responseTime` remains audit-only. Both require strict `receivedAt < paymentDueAt` and `verifiedAt < verificationEndsAt`; Return/query never settle. VNPAY raw `vnp_PayDate` remains audit-only.

**`refundCases`**

| Trường | Kiểu | Bắt buộc / mặc định | Ý nghĩa |
|---|---|---|---|
| `paymentId` | ObjectId (`payments`) | Có / — | Payment liên quan; cardinality/idempotency phải được xác định theo từng giao dịch thực nhận trong plan vì một order có thể có nhiều receipt cần đối soát. |
| `orderId` | ObjectId (`orders`) | Có / — | Đơn liên quan, vẫn giữ `CANCELLED`. |
| `createdBy` | ObjectId (`users`) | Bắt buộc | Người ADMIN chủ động tạo hồ sơ sau khi review khoản thu; callback/feed chỉ ghi nhận receipt/reconciliation work, không tự tạo refund case. |
| `status` | String enum | Có / `PENDING_REVIEW` | Đề xuất `PENDING_REVIEW`, `REFUNDED`; chỉ REFUNDED sau khi hoàn thật. |
| `amountReceivedVnd` | Long | Có / — | Số tiền thực nhận cần đối soát. |
| `amountRefundedVnd` | Long | Có / `0` | Số tiền đã thực sự hoàn; PD-05 cho phép nhiều lần hoàn thủ công để trả phần dư sau khi ADMIN đối soát. Chỉ hoàn tất hồ sơ khi tổng tiền hoàn đạt amount cần hoàn đã được ADMIN xác nhận. |
| `reason` | String enum | Có / — | `PAYMENT_AFTER_EXPIRY` hoặc `PAYMENT_AFTER_CANCELLATION`; nhánh sau hủy chủ động là đề xuất. |
| `reference` | String | Không / không có | Tham chiếu đối soát/hoàn. |
| `receivedAt` | Date | Không / không có | Thời điểm thực nhận nếu biết; được phép thiếu khi callback/xác minh không cung cấp thời gian thực nhận. |
| `verifiedAt` | Date | Có / thời điểm xác minh | Luôn lưu lúc hồ sơ/tiền được xác minh, kể cả không biết `receivedAt`. |
| `refundConfirmedBy` | ObjectId (`users`) | Bắt buộc khi `status=REFUNDED` | ADMIN xác nhận đã hoàn tiền thực tế; callback/feed không thể tự đánh dấu đã hoàn. |
| `resolvedBy` | ObjectId (`users`) | Không / `null` | ADMIN xử lý đối soát theo owner decision feature 008. |
| `refundedAt` | Date | Bắt buộc khi `status=REFUNDED` | Thời điểm người có quyền xác nhận đã hoàn thực tế. |
| `notes` | String | Không / `""` | Ghi chú, không lưu thông tin tài khoản/bằng chứng nhạy cảm trong repo. |
| `createdAt`, `updatedAt` | Date | Có / thời điểm tạo | Dấu thời gian. |

## 4. Quan hệ, nhúng và tham chiếu

- **Nhúng** dữ liệu có vòng đời gắn chặt và kích thước có giới hạn: dòng giỏ, dòng đơn kèm snapshot, địa chỉ giao snapshot, dòng phiếu nhập/xuất, lịch sử trạng thái đơn và các lần thử thanh toán. Các sự kiện xác minh thanh toán được lưu thành document riêng trong `paymentEvents`, không nhúng trong `payments`. Đơn vẫn thể hiện chính xác lịch sử dù sản phẩm, địa chỉ hay biểu phí đổi.
- **ObjectId reference** cho thực thể độc lập, có thể tăng trưởng/truy vấn riêng: user–order, product–category, variant–product, variant–balance, order–payment/refund/reservation/issue, payment–paymentEvent, người lập phiếu. MongoDB không tự đảm bảo foreign key; backend phải kiểm tra tồn tại và quyền sở hữu.
- Snapshot đơn là dữ liệu lịch sử, không đồng bộ ngược với dữ liệu hiện hành.
- Một order có nhiều dòng; variant có một balance và nhiều movement/receipt/issue/reservation. Mỗi reservation gắn dòng đơn.
- Reservation `ALLOCATED` sau thanh toán vẫn tính trong `reserved` đến khi xuất. Không trừ hàng thực tế lúc giữ; khi xuất mới giảm `onHand` và `reserved` đồng thời.

## 5. Sơ đồ quan hệ Mermaid

```mermaid
erDiagram
  CATEGORIES ||--o{ PRODUCTS : classifies
  CATEGORIES o|--o{ CATEGORIES : parent_of
  PRODUCTS ||--|{ VARIANTS : has
  VARIANTS ||--|| INVENTORY_BALANCES : balance
  VARIANTS ||--o{ INVENTORY_MOVEMENTS : changes
  VARIANTS ||--o{ INVENTORY_RESERVATIONS : reserved_for
  USERS ||--o{ INVENTORY_RECEIPTS : creates
  USERS ||--o{ INVENTORY_ISSUES : creates
  USERS ||--o{ SESSIONS : authenticates
  LOCALITY_CATALOG_VERSIONS ||--o{ ADMINISTRATIVE_LOCALITIES : versions
  ADMINISTRATIVE_LOCALITIES ||--o| SHIPPING_RATES : has_current_rate
  ORDERS o|--o| INVENTORY_ISSUES : fulfilled_by
  ORDERS ||--|{ INVENTORY_RESERVATIONS : holds
  USERS ||--o{ USER_ADDRESSES : saves
  USERS ||--o| CARTS : owns
  USERS ||--o{ ORDERS : places
  SHIPPING_RATES ||--o{ ORDERS : rate_snapshot_source
  ORDERS ||--o| PAYMENTS : payment_summary
  PAYMENTS ||--o{ PAYMENT_EVENTS : has_verified_events
  PAYMENTS ||--o| REFUND_CASES : reconciliation
```

Không vẽ quan hệ USERS–PRODUCTS vì `products` không chứa trường user tham chiếu; thao tác quản trị sản phẩm là quan hệ nghiệp vụ/quyền backend, chưa được lưu là `createdBy` trong schema này. `SHIPPING_RATES` liên kết bằng stable locality ID tới danh mục địa phương độc lập; order giữ snapshot locality/địa chỉ/phí. Dòng đơn, địa chỉ snapshot, dòng phiếu và lịch sử nhúng không phải node riêng.

## 6. Index, validator và ràng buộc

### 6.1 Index đề xuất

| Collection | Index | Mục đích |
|---|---|---|
| `users` | unique `{email: 1}`; unique partial `{isInitialAdmin: 1}` với filter `{isInitialAdmin: true}`; `{role: 1, isActive: 1, createdAt: -1}` | Email canonical duy nhất; tối đa một account có marker ADMIN đầu tiên; hỗ trợ ADMIN lọc danh sách CUSTOMER/STAFF. Bootstrap concurrency được giải quyết bởi index, không bởi count-then-insert hoặc multi-document transaction. |
| `sessions` | unique `{_id: 1}` (store key); TTL `{expires: 1}` | Một lookup key/phiên; TTL cleanup bất đồng bộ, không thay middleware kiểm tra session absolute expiry. Store có thể tự quản lý indexes; tránh tạo trùng key pattern. |
| `categories` | `{parentId: 1, isActive: 1}`; optional `{parentId: 1, name: 1}` | Đề xuất truy vấn cây và effective storefront visibility theo ancestor status. Slug category không phải owner-confirmed unique constraint. |
| `products` | unique `{productCode: 1}`; unique `{slug: 1}`; `{categoryId: 1, businessStatus: 1}` | ProductCode/slug duy nhất giữa products là owner-confirmed; truy vấn theo leaf category/status. |
| `variants` | unique `{sku: 1}`; `{productId: 1, isActive: 1}`; `{shippingGroupId: 1, isActive: 1}` | SKU toàn hệ thống, danh sách variant và tra các SKU đang tham chiếu group trước khi deactivate/delete. |
| `inventoryBalances` | unique `{variantId: 1}` | Một balance mỗi variant. |
| `inventoryReceipts` | unique `{receiptCode: 1}`; `{receivedAt: -1}` | Mã phiếu/lịch sử nhập. |
| `inventoryIssues` | unique `{issueCode: 1}`; unique partial `{orderId: 1}` với filter `{orderId: {$type: "objectId"}}`; `{issuedAt: -1}` | Chống hai phiếu xuất cho một order theo thiết kế xuất toàn phần; phiếu độc lập phải bỏ trường `orderId`. |
| `inventoryMovements` | unique `{operationKey: 1}`; `{variantId: 1, createdAt: -1}`; `{referenceType: 1, referenceId: 1}` | Idempotency và truy vết. |
| `inventoryReservations` | unique `{orderId: 1, orderItemId: 1}`; `{status: 1, expiresAt: 1}`; `{variantId: 1, status: 1}` | Một reservation/dòng và tìm giữ hết hạn. |
| `carts` | unique partial `{userId: 1}` cho `ownerType=CUSTOMER,state=ACTIVE`; unique partial `{guestTokenHash: 1}` cho guest ACTIVE/MERGED; TTL `{expiresAt: 1}` với `expireAfterSeconds: 0` | Một cart CUSTOMER/owner, một guest cart/token; TTL chỉ cleanup document có deadline, không xóa CUSTOMER cart. |
| `administrativeLocalities` | unique `{catalogVersion: 1, sourceLocalityCode: 1}`; `{catalogVersion: 1, isCurrent: 1}` | Danh mục tham chiếu tỉnh/thành được import theo phiên bản nguồn; source codes/names không được hardcode trong logic. Hình dạng index là đề xuất cần chốt trong plan sau khi xác minh catalog chính thức. |
| `localityCatalogVersions` | unique `{source, sourceVersion}`; partial unique `{isCurrent: 1}` khi `isCurrent=true` | Lưu nguồn, version/document ID, effective date, imported time và checksum; kỹ thuật import/update là proposal của plan. |
| `shippingRates` | unique `{localityId: 1}`; `{isServed: 1, localityId: 1}` | Tối đa một cấu hình phí hiện hành/locality; service status độc lập với locality catalog. Không xóa cứng; rate update có audit actor/time. |
| `shippingGroups` | unique `{code: 1}`; `{isActive: 1}` | Group code duy nhất; group inactive vẫn giữ để bảo toàn SKU/order history và không xóa cứng khi đang được tham chiếu. |
| `orders` | unique `{orderCode: 1}`; unique `{customerId: 1, idempotencyKey: 1}`; `{customerId: 1, createdAt: -1}`; partial `{status: 1, verificationEndsAt: 1}` for `008_V1`; legacy `{status: 1, paymentExpiresAt: 1}` | Mã, chống checkout trùng, truy vấn lịch sử và expiry scan theo policy; không thay expiry deadline legacy bằng hai timestamp mới. |
| `payments` | unique `{orderId: 1}`; `{status: 1, updatedAt: -1}` | Một aggregate payment/đơn và tìm payment cần xử lý. |
| `paymentEvents` | unique `{provider: 1, providerTransactionId: 1}`; `{paymentId: 1, verifiedAt: -1}` | Khóa duy nhất giao dịch thực nhận là cặp provider + transaction ID; provider khác nhau có thể dùng cùng chuỗi ID. `eventKey` chỉ là biểu diễn ổn định để log/tra cứu. |
| `refundCases` | TBD sau khi chốt receipt/refund cardinality; `{status: 1, createdAt: 1}` candidate | Không mặc định một case/payment hoặc một case/order khi có nhiều giao dịch thực nhận. |

Không dùng TTL để xóa đơn, payment, phiếu hoặc lịch sử: cần lưu dấu kiểm toán và tiền có thể về muộn. Tác vụ nền xử lý hết hạn, không xóa document.

### 6.2 Kiểm tra dữ liệu và tính nguyên tử

Đề xuất `$jsonSchema` validator cho kiểu, trường bắt buộc, enum, mảng, số nguyên không âm; unique index cho tính duy nhất. JSON Schema không tự kiểm tra được quyền hay mọi quan hệ liên collection, cũng không thay transaction/cập nhật có điều kiện.

- Giá và tiền VND là số nguyên, không âm; số lượng nhập/xuất/đơn phải dương. Giá 0 hợp lệ theo yêu cầu.
- Chuẩn hóa SKU, mã đơn, mã phiếu, email, mã tỉnh/thành trước unique index.
- Với feature 002, đổi `isActive` của CUSTOMER/STAFF và tăng `authVersion` trong cùng một atomic update. Session middleware so sánh version với user hiện tại; version mismatch làm session cũ mất hiệu lực, kể cả khi account sau đó được kích hoạt lại. ADMIN target không được đổi status qua operation này.
- `inventoryBalances`: giữ `0 <= reserved <= onHand`; update phải bảo đảm không bán/xuất vượt lượng khả dụng hoặc dành cho đơn khác.
- Order: backend tính subtotal từ dòng; `totalShippingFeeVnd = baseFeeVnd + Σ(line.quantity × shippingGroup.perUnitSurchargeVnd)`; `totalVnd = subtotalVnd + totalShippingFeeVnd`; `paymentDueAt = createdAt + 15 phút`; `verificationEndsAt = paymentDueAt + 5 phút` chính xác. Tính và persist deadline trong transaction tạo order; không tính lại từ cấu hình mới. Không tin giá, fee, group hoặc tổng từ client.
- MoMo Sandbox settlement dùng `receivedAt` server ingress của IPN đã ký và match theo owner decision 2026-11-13; provider `responseTime` chỉ audit. VNPAY history có owner exception server-receivedAt riêng. Mọi settlement yêu cầu strict `receivedAt < paymentDueAt` và `verifiedAt < verificationEndsAt`, matching/order/reservation hợp lệ trong cùng atomic update. Tại `now >= verificationEndsAt`, order chưa xác nhận hủy/release đúng một lần. Charge attempt/retry không bắt đầu tại/sau paymentDueAt.
- Checkout nhiều variant phải toàn bộ thành công hoặc không tạo đơn/giữ một phần. Đề xuất MongoDB transaction cho order, reservations, balance, cart CAS và idempotency key; đọc config locality/base-rate/groups theo một phiên bản nhất quán trong lần xác nhận. Nếu config hoặc stock thay đổi giữa quote và commit, abort toàn bộ và yêu cầu quote/confirm lại; không trộn hai config version. Transaction yêu cầu môi trường hỗ trợ (replica set/sharded cluster); phải xác minh và kiểm thử cạnh tranh khi triển khai. Payment handoff thuộc feature kế tiếp, không tạo success giả trong transaction checkout.
- **Idempotency thanh toán [ĐỀ XUẤT]:** định danh duy nhất của giao dịch tiền thực nhận là cặp `(provider, providerTransactionId)`, đúng với unique index `{provider: 1, providerTransactionId: 1}` ở `paymentEvents`. `providerTransactionId` lấy từ giao dịch thực tế do MoMo hoặc nguồn sao kê cung cấp, không phải ID callback hay lần bấm xác nhận. Hai provider có thể dùng cùng chuỗi ID; một provider không thể ghi nhận cùng ID giao dịch hai lần. `eventKey` chỉ là biểu diễn xác định từ cặp này và loại sự kiện, không phải khóa duy nhất khác. Không tạo UUID mới theo mỗi callback/xác nhận. Với chuyển khoản không có mã giao dịch sao kê đáng tin cậy, không thể bảo đảm dedupe bằng khóa giả; để ở đối soát, không tuyên bố trường hợp này đã được giải quyết.
- **Cập nhật nguyên tử provider [ĐỀ XUẤT]:** trong một MongoDB transaction, kiểm tra unique transaction thật, ghi receipt/event và cập nhật payment/order/reservation/expiry theo kết quả xác minh. MoMo valid IPN dùng ingress-stamped `receivedAt`; `verifiedAt < verificationEndsAt` cũng bắt buộc. **VNPAY history exception:** chỉ transaction VNPAY đã lưu dùng signed IPN server-stamped `receivedAt`; không mở checkout mới. Không dùng `vnp_PayDate`, browser Return hoặc query status để settlement; callback khác không tự tạo refund case. Mismatch/multiple receipt vẫn reconciliation; event/payment/order/reservation updates phải idempotent.
- Callback thanh toán, hết hạn, giải phóng reservation, tạo phiếu xuất dùng operation key/reference ổn định, kiểm tra trạng thái và transaction. Callback lặp trả kết quả nhất quán, không thu/giữ/xuất thêm lần nữa.
- MoMo valid IPN có server `receivedAt` tại/sau paymentDueAt không tự xác nhận dù raw provider responseTime cũ hơn; trong grace tiếp tục giữ tới verificationEndsAt rồi expire/release nếu chưa đủ điều kiện. VNPAY history cũng dùng server-received IPN theo owner policy, không để raw PayDate thay cutoff. At/after verificationEndsAt hoặc sau cancel không reopen/re-reserve; event đi reconciliation.
- Refund-case writes MUST có actor `ADMIN`; callback/feed không tạo refund case hoặc tự xác nhận hoàn. Đối với overpayment đã được ADMIN đối soát trong hạn, có thể ghi partial-refund target là phần dư và các khoản đã thực sự hoàn. Chỉ ghi hoàn tất khi toàn bộ số tiền mục tiêu đã được ADMIN xác nhận; lưu `refundedAt`/`refundConfirmedBy` theo lần hoàn hoặc khi hoàn đủ theo thiết kế được chốt trong plan.
- Backend kiểm tra quyền CUSTOMER/STAFF/ADMIN trên mọi thao tác; ObjectId không phải cơ chế phân quyền.

#### Callback đến sau paymentDueAt hoặc verification window trước khi tác vụ nền chạy

Nếu MoMo IPN có server ingress `receivedAt >= paymentDueAt`, hoặc bất kỳ verification nào tại/sau `verificationEndsAt`, handler không settlement. VNPAY history IPN cũng dùng server-stamped `receivedAt` theo owner decision; raw provider time không thay cutoff. Khi verification window hết hạn, existing expiry transition release/cancel một lần; event terminal/late vào reconciliation, không reopen/re-reserve. Callback lặp không lặp kho/settlement.

## 7. Ví dụ document dữ liệu giả

Dữ liệu sau hoàn toàn giả, không phải mức phí hay tài khoản thật.

```javascript
// variants
{
  _id: ObjectId("670000000000000000000101"),
  productId: ObjectId("670000000000000000000100"),
  sku: "DEMO-SOFA-MILANO-XAM",
  attributes: { material: "Vải", color: "Xám" },
  priceVnd: Long("8000000"),
  isActive: true,
  createdAt: ISODate("2026-10-13T09:00:00Z"),
  updatedAt: ISODate("2026-10-13T09:00:00Z")
}

// inventoryBalances
{
  _id: ObjectId("670000000000000000000201"),
  variantId: ObjectId("670000000000000000000101"),
  onHand: Long("10"), reserved: Long("2"),
  createdAt: ISODate("2026-10-13T09:00:00Z"),
  updatedAt: ISODate("2026-10-13T09:02:00Z")
}

// orders: snapshot lịch sử tại lúc mua
{
  _id: ObjectId("670000000000000000000301"),
  orderCode: "DEMO-20261013-0001",
  customerId: ObjectId("670000000000000000000001"),
  items: [{
    _id: ObjectId("670000000000000000000311"),
    variantId: ObjectId("670000000000000000000101"),
    productName: "Sofa Milano (DEMO)", sku: "DEMO-SOFA-MILANO-XAM",
    attributes: { material: "Vải", color: "Xám" },
    unitPriceVnd: Long("8000000"), quantity: Long("2"), lineTotalVnd: Long("16000000"),
    shippingGroupSnapshot: {
      code: "DEMO-SOFA-GROUP", name: "Nhóm sofa minh họa",
      perUnitSurchargeVnd: Long("25000"), quantityCharged: Long("2"), surchargeTotalVnd: Long("50000")
    }
  }],
  shippingAddress: {
    recipientName: "Nguyễn Minh An (DEMO)", phone: "0900000000",
    localityId: "<stable-id-from-verified-catalogue>",
    localityCode: "<official-code-from-verified-catalogue>",
    localityName: "<name-from-verified-catalogue>", catalogVersionId: "<verified-catalogue-version>",
    wardCode: "00004", wardName: "Phường Ba Đình", streetAddress: "123 Đường mẫu"
  },
  subtotalVnd: Long("16000000"),
  shippingFeeVnd: Long("150000"), // 100000 base fee + 2 × 25000 group surcharge.
  shippingRateSnapshot: {
    localityId: "<stable-id-from-verified-catalogue>",
    provinceCode: "<official-code-from-verified-catalogue>",
    provinceName: "<name-from-verified-catalogue>",
    localityCatalogVersion: "<verified-catalogue-version>",
    baseFeeVnd: Long("100000"), groupSurchargeTotalVnd: Long("50000"),
    totalShippingFeeVnd: Long("150000"), rateUpdatedAt: ISODate("2026-10-13T08:00:00Z")
  },
  totalVnd: Long("16150000"), status: "PENDING_PAYMENT",
  createdAt: ISODate("2026-10-13T09:00:00Z"),
  deadlinePolicyVersion: "008_V1",
  paymentDueAt: ISODate("2026-10-13T09:15:00Z"),
  verificationEndsAt: ISODate("2026-10-13T09:20:00Z"),
  idempotencyKey: "demo-checkout-req-0001",
  statusHistory: [{ status: "PENDING_PAYMENT", at: ISODate("2026-10-13T09:00:00Z"), actorId: ObjectId("670000000000000000000001"), reason: null }],
  updatedAt: ISODate("2026-10-13T09:00:00Z")
}

// Ví dụ schema cho workflow tương lai khi payment handoff đã được triển khai;
// không có nghĩa feature 007 bật customer-facing order creation.
// Cùng order sau transaction lúc 09:08: callback xác minh sau hạn;
// tác vụ nền chưa chạy nên callback đồng thời hủy đơn và giải phóng reservation.
{
  _id: ObjectId("670000000000000000000301"),
  status: "CANCELLED",
  cancelReason: "EXPIRED",
  cancelledAt: ISODate("2026-10-13T09:08:00Z"),
  statusHistory: [
    { status: "PENDING_PAYMENT", at: ISODate("2026-10-13T09:00:00Z"), actorId: ObjectId("670000000000000000000001"), reason: null },
    { status: "CANCELLED", at: ISODate("2026-10-13T09:08:00Z"), actorId: null, reason: "EXPIRED" }
  ],
  updatedAt: ISODate("2026-10-13T09:08:00Z")
}

// payments: callback MoMo xác minh tiền sau hạn; order ở trên vẫn CANCELLED
{
  _id: ObjectId("670000000000000000000401"),
  orderId: ObjectId("670000000000000000000301"),
  customerId: ObjectId("670000000000000000000001"),
  method: "MOMO", status: "PAID",
  provider: "MOMO", providerTransactionId: "DEMO-MOMO-TXN-0001",
  amountDueVnd: Long("16000000"), receivedAmountVnd: Long("16000000"),
  receivedAt: ISODate("2026-10-13T09:03:00Z"),
  verifiedAt: ISODate("2026-10-13T09:08:00Z"),
  verifiedBy: null,
  attempts: [],
  createdAt: ISODate("2026-10-13T09:00:00Z"), updatedAt: ISODate("2026-10-13T09:08:00Z")
}

// paymentEvents: transaction ID thật giả lập, khóa không đổi giữa các lần retry
{
  _id: ObjectId("670000000000000000000451"),
  eventKey: "MOMO:DEMO-MOMO-TXN-0001:PAYMENT_RECEIVED",
  paymentId: ObjectId("670000000000000000000401"),
  orderId: ObjectId("670000000000000000000301"),
  provider: "MOMO", providerTransactionId: "DEMO-MOMO-TXN-0001",
  eventKind: "PAYMENT_RECEIVED", result: "VERIFIED_AFTER_EXPIRY",
  receivedAmountVnd: Long("16000000"),
  receivedAt: ISODate("2026-10-13T09:03:00Z"),
  verifiedAt: ISODate("2026-10-13T09:08:00Z"),
  verifiedBy: null,
  source: "MOMO_CALLBACK", reference: "DEMO-MOMO-TXN-0001",
  createdAt: ISODate("2026-10-13T09:08:00Z")
}

// refundCases: đang chờ đối soát, chưa khẳng định đã hoàn
{
  _id: ObjectId("670000000000000000000501"),
  paymentId: ObjectId("670000000000000000000401"),
  orderId: ObjectId("670000000000000000000301"),
  status: "PENDING_REVIEW", amountReceivedVnd: Long("16000000"),
  createdBy: ObjectId("670000000000000000000002"), // ADMIN tạo sau khi review receipt
  amountRefundedVnd: Long("0"), reason: "PAYMENT_AFTER_EXPIRY",
  resolvedBy: null,
  receivedAt: ISODate("2026-10-13T09:03:00Z"),
  verifiedAt: ISODate("2026-10-13T09:08:00Z"), refundedAt: null,
  notes: "Dữ liệu minh họa; cần đối soát thủ công.",
  createdAt: ISODate("2026-10-13T09:08:00Z"), updatedAt: ISODate("2026-10-13T09:08:00Z")
}
```

## 8. Thông tin chưa đủ và giới hạn

| Mục | Trạng thái |
|---|---|
| Mã địa bàn, khu vực phục vụ, mức phí thực tế | **[CHƯA ĐỦ]** Q-01; không mặc định miễn phí. |
| Guest cart, CUSTOMER cart bền vững, merge khi đăng nhập và role được dùng cart | **[ĐÃ CHỐT]** theo `specs/006-shopping-cart/spec.md`; checkout 007 yêu cầu CUSTOMER đăng nhập và gửi toàn bộ cart theo owner decision 2026-10-27. |
| Môi trường MoMo, callback/retry | MoMo sandbox trước; chỉ retry cùng phương thức sau khi thất bại được xác minh, kết quả chưa rõ chặn retry. Provider contract/version cần xác minh trong plan research. |
| Bank-feed matching/ngoại lệ | Exact single transaction + exact order memo + exact amount mới auto-confirm; mismatch/multiple receipts vào ADMIN reconciliation. Nhà cung cấp bank feed chưa được chọn; cần research trước implementation. |
| Quyền xác nhận/chỉnh sửa payment/refund | Chỉ ADMIN xác nhận bank, tạo/xử lý refund/reconciliation và xác nhận refund thực tế. Không yêu cầu thông tin tài khoản thật trong chat; cấu hình thiếu phải fail-closed. |
| Model cardinality khi một order có nhiều giao dịch nhận tiền | Chính sách nghiệp vụ là lưu và ADMIN đối soát từng khoản; cấu trúc technical model/event/refund-per-receipt cần xác định trong plan, không mặc định một tổng amount/một refund case/order là đủ. |
| Hoàn một phần | PD-05 chốt duy nhất việc hoàn thủ công phần dư sau overpayment đã được ADMIN đối soát; các trường hợp partial refund khác chưa được chốt và không mặc định thêm. |
| Giao thất bại/trả hàng, hủy đơn đã trả tiền | **[CHƯA ĐỦ]** ngoài các trường hợp nhận tiền sau expiry/cancellation đã ghi ở R-08/R-09 và spec 008. |
| Giá vốn, nhiều kho, chính sách xóa dữ liệu | Chưa nằm trong yêu cầu hiện tại; không mặc định triển khai. |

### Tóm tắt để trình bày đồ án

Thiết kế tách dữ liệu hiện hành (catalog, tồn, bảng phí) khỏi dữ liệu lịch sử được chụp vào đơn. `onHand` và `reserved` tách hàng thực tế khỏi hàng đang dành; hủy chỉ giải phóng phần giữ, xuất mới giảm tồn thực tế. Payment/receipts/reconciliation/refunds được đề xuất thành records riêng để biểu diễn đơn hủy nhưng tiền thực nhận và đang chờ xử lý thủ công. Order/Reservation và checkout services đã có implementation ở 007; Payment/refund models, provider integration và kiểm thử MongoDB dành cho chúng chưa được triển khai. Unique identity, trạng thái có điều kiện và transaction là yêu cầu thiết kế chống xử lý lặp.
