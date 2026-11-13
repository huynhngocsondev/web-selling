# Kế hoạch seed dữ liệu demo nội thất

Ngày lập: 2026-10-23. **Chưa có dữ liệu nào được ghi vào `furniture_dev` tại thời điểm lập kế hoạch.**

## Phạm vi và guard

- Chỉ kết nối tới `server/.env` và xác minh endpoint loopback `127.0.0.1:27017`, database `furniture_dev`, `hello.setName=rs0`, member `PRIMARY`, `isWritablePrimary=true`. Không lấy URI test, không đọc/in mật khẩu ADMIN.
- Giữ nguyên API/Vite hiện có ở 3000/5173; không chạy seed lúc app khởi động.
- Seed ghi rõ ranh giới riêng bằng prefix SKU/productCode/slug, email demo, ghi chú chứng từ marker và local manifest. Collision với dữ liệu không thuộc marker được bảo toàn và báo bỏ qua.
- `--dry-run` chỉ đọc; `--apply` bắt buộc tạo và xác minh backup nhất quán trước mutation. Lưu manifest và credential demo dưới đường dẫn bị `.gitignore` loại trừ.

## Backup trước mutation

- Không tìm thấy `mongodump`/`mongorestore` trong PATH hoặc `D:\MongoDB`.
- Backup **trước lần seed dữ liệu đầu tiên** đã được xác minh bằng filesystem snapshot theo runbook đã áp dụng trước đây: fsync lock trên rs0 PRIMARY, sao chép WiredTiger data/journal, bỏ lock artifacts/diagnostics, kiểm tra byte count/SHA-256. Bản hợp lệ: `C:\Users\Acer\AppData\Local\WebsellingBackups\MongoDB\demo-seed-pre-20261023T150814Z`.
- Để không copy các file lock đang được giữ và không khóa các ghi của app ở các lượt sau, `demo-seed.ts --apply` hiện dùng MongoDB transaction chỉ đọc với `readConcern=snapshot`, `readPreference=primary`, `writeConcern=majority`, xuất từng collection `furniture_dev` thành EJSONL kèm collection/index metadata; commit transaction sau khi export rồi kiểm tra parse lại, số document, kích thước và SHA-256 từng file, đồng thời xác nhận metadata ổn định. Không dùng `mongodump --oplog`, không thay đổi schema/index và không khóa filesystem trong flow này.
- Tài liệu MongoDB chính thức đã đối chiếu cho `fsync`/`mongodump` và read concern `snapshot`; backup snapshot mới chỉ ghi database `furniture_dev`, không lưu URI/password và chưa chạy restore drill.

## Thứ tự seed và nguồn ghi

1. User: dùng `registerCustomer`/`createStaffAccount`, Argon2id qua `hashPassword`; active/inactive bằng `setManagedAccountStatus`. Không bootstrap/update ADMIN.
2. Catalog: dùng `createCategory`, `createProduct`, `createVariant`, `updateVariant`, `updateProduct`; tạo cây 2 cấp, sản phẩm thuộc leaf. Variant service tự tạo balance `OPENING_PENDING`.
3. Tồn đầu kỳ: dùng `createOpeningBalance`/`postOpeningBalance` cho một tập SKU có số đếm VND-independent bằng số nguyên; một số SKU được giữ `OPENING_PENDING`, một số mở với 0, thấp hoặc đủ. Không ghi balance/movement trực tiếp.
4. Kho: tạo/post/cancel receipt, issue, count adjustment và reversal qua `inventory-service.ts`, actor là user demo active có role hợp lệ (ADMIN cho opening/adjustment; STAFF/ADMIN cho receipt/issue); mỗi post chạy transaction hiện có. Reversal phải tham chiếu movement nguồn POSTED; reversal issue chỉ khi xác nhận hàng vật lý đã về.
5. Cart: tạo cart CUSTOMER qua `getCustomerCart`; thêm dòng bằng `putCustomerCartItem`/`putCustomerCartItems`, đúng userId/cart/version và kiểm tra stock thực. Tạo cart trước khi giảm tồn bằng các issue demo hoặc deactive catalog để tạo trạng thái cảnh báo; không tạo guest cookie/session giả.
6. Cuối cùng đối soát: chỉ SKU demo; với SKU đã mở `onHand = opening + receipt + adjustment/reversal - issue`, `reserved=0`; mỗi movement gắn voucher/dòng/actor tồn tại và operationKey duy nhất. SKU pending không có movement opening và không có onHand giả.

## Chạy lại và bảo toàn chỉnh sửa tay

- Manifest ổn định trong local ignored directory ghi IDs, target signatures, voucher IDs/line IDs, phase progress và skipped/manual-edit notes.
- Create qua business services có mã phiếu ngẫu nhiên; recovery tìm marker ổn định trong note/reason trước khi tạo lại. POST là idempotent trong service và chỉ được gọi khi voucher còn DRAFT; voucher đã POSTED không post lần hai.
- Nếu record demo bị sửa khác signature sau khi seed, script ghi nhận `manually changed; skipped` và không sửa đè. Nếu một SKU/cart/voucher bị người dùng thay đổi thì trạng thái demo tương ứng có thể không còn đúng; script báo thay vì tự khôi phục.
- Không xóa dữ liệu; không drop/reset database; không tạo `orders`, `payments`, `refundCases` hoặc dữ liệu guest/session giả.

## Dry-run/acceptance

- Dry-run báo endpoint/database/PRIMARY, collection counts trước, số record sẽ tạo/reuse/skip, các trạng thái dự kiến, backup requirement và output paths (không lộ secrets); không tạo folder manifest/credential và không khởi tạo balances.
- Apply phải dừng nếu database/topology/backup/unique index/foreign reference/actor không hợp lệ. Nếu lỗi giữa chừng, giữ manifest progress và chạy lại để resume; kiểm tra model-specific field signatures trước mỗi bước.
- Kiểm tra cuối đếm trước/thêm/sau theo collection, unique email/productCode/slug/SKU/receiptCode/issueCode/adjustmentCode, đủ 10 CUSTOMER/3 STAFF demo identities nếu đã tạo, category depth, leaf references, 10 customer carts, voucher statuses, movement/reference lines, balance equation và zero reserved.

## Kết quả preflight chỉ đọc — 2026-10-23

- Kết nối thực tế đã xác nhận `127.0.0.1:27017/furniture_dev`, `rs0`, `PRIMARY`, health 1; MongoDB server version `8.3.11`.
- Collection counts hiện tại: users 4 (CUSTOMER 2, STAFF 1, ADMIN 1; đều active), sessions 1, categories 3, products 1, variants 1, `inventorybalances` 1, `inventoryreceipts` 3, `inventoryissues` 0, `inventorymovements` 5, `inventoryadjustments` 2, carts 4, orders/payments/refundcases 0.
- Inventory hiện có: một balance SKU `123` (`onHand=3`, `reserved=0`, `OPENING_RECORDED`), một opening voucher, hai receipt POSTED, năm movements, một count adjustment POSTED và một reversal POSTED. Đây là dữ liệu hiện hữu và sẽ được giữ nguyên.
- Balance hiện có được đọc là SKU `123`, `onHand=3`, `reserved=0`, `OPENING_RECORDED`; cùng chứng từ/movements hiện tại không mang marker bundle này và sẽ không bị sửa/xóa. Có hai guest cart hiện tại; không đụng guest cart/session.
- Demo user/product/voucher markers: 0; local manifest/credentials file chưa tồn tại. Required indexes của các model nghiệp vụ đã có; dry-run không gọi readiness initializer và không tạo dữ liệu.
- API listener 3000 và Vite 5173 vẫn đang chạy. Không có `mongodump`/`mongorestore` trong PATH; backup dùng `fsyncLock` + copy `D:\MongoDB\data` và SHA-256 file verification theo docs.mongodb.com. Backup chưa chạy ở bước preflight.

## Bổ sung hình minh họa demo — 2026-10-23

- Theo chỉ dẫn tiếp theo của chủ dự án, thêm 20 minh họa SVG nội thất tự tạo vào `client/public/demo-furniture/`, mỗi demo product một asset riêng. Không tải ảnh bên thứ ba và không dùng ảnh phòng khách chung làm ảnh sản phẩm.
- Product API lưu URL HTTP(S) tới asset Vite local `http://localhost:5173/demo-furniture/<product-slug>.svg` và alt text nêu rõ đây là minh họa demo. Fallback hiện có vẫn dùng được nếu file thiếu.
- Rerun seed chỉ cập nhật `images` cho demo product còn nguyên signature cũ và `images=[]`; nếu record có thay đổi tay khác, giữ nguyên và báo skip. Ghi qua `updateProduct`, không sửa model/schema hoặc sản phẩm ngoài marker bundle.
- URL local phù hợp với môi trường demo hiện chạy trên máy này; trước deployment phải thay host bằng nơi phục vụ asset được chủ dự án duyệt.

## Ảnh tham khảo catalog demo — 2026-11-06

- Theo xác nhận của chủ dự án về quyền sử dụng ảnh Nhà Xinh, 17 ảnh tham khảo duy nhất đã được tải một lần và lưu ngoài repository trong `C:\Users\Acer\AppData\Local\Webselling\ProductImages`; 18 sản phẩm demo trong `furniture_dev` tham chiếu ảnh qua API cục bộ. Ảnh có thể không khớp chính xác tên/mẫu sản phẩm; đây là trạng thái dữ liệu demo, không phải nguồn ảnh production đã chốt.
- `PRODUCT_IMAGE_UPLOAD_DIR` trong `server/.env` trỏ tới thư mục này. Runtime không hotlink hoặc phụ thuộc máy chủ Nhà Xinh. Backup tham chiếu trước chuyển đổi và ảnh gốc trước thay đổi được lưu ngoài repo theo `docs/STATUS.md`.
- Seed không chạy trong lần cập nhật ảnh. Khi signature hiện tại khác baseline, logic seed bảo toàn sản phẩm đã sửa tay và ghi skip; không dùng `--apply` để triển khai thay ảnh. File SVG cũ được giữ nguyên.
