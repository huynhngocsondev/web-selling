# Khảo sát hiện trạng — 012 giá vốn và báo cáo kinh doanh

**Ngày:** 2026-11-26. **Trạng thái:** bản khảo sát để duyệt; các nhận xét dưới là hiện trạng tại thời điểm khảo sát, không phải trạng thái runtime hiện nay. Liên kết R-03, R-05, R-08, R-10, R-12; D-01–D-06 vẫn giữ nguyên. Rollout COD 28/11 đã mở dev gate, apply 15 index và xác nhận API/browser chỉ đọc trên `furniture_dev`; sau lượt rà cuối là 13/29, sau apply bảng đã duyệt là 14/29, sau rà chốt 29/11 là **22/29 trong COD development**, vế MoMo DEFERRED — xem `docs/STATUS.md` mục đầu.

## Đã kiểm tra từ source (không suy từ màn hình)

| Luồng / file chính | Có thể dùng lại | Thiếu hoặc xung đột |
|---|---|---|
| `server/src/inventory/inventory-service.ts`, `models/InventoryReceipt.ts`, `InventoryBalance.ts`, `InventoryMovement.ts` | Phiếu nháp/ghi sổ, transaction, movement theo SKU, balance với `reserved`, guard số lượng và replay | Phiếu nhập và tồn đầu kỳ không có giá. STAFF hiện **có quyền ghi sổ phiếu nhập do mình tạo** và đọc tất cả phiếu đã ghi; phải đổi API/DTO, không chỉ ẩn ô giá. `RECEIPT` còn đại diện hàng trả, không đồng nghĩa mua hàng. |
| `inventory-service.ts` (issue/adjustment/reversal), `models/InventoryIssue.ts`, `InventoryAdjustment.ts` | Xuất độc lập, kiểm kê và đảo phiếu có chứng từ, ADMIN điều chỉnh | Xuất không gắn đơn chưa phân loại mục đích/chi phí; đảo phiếu chỉ kiểm tra số lượng/nguồn, chưa kiểm soát phụ thuộc về giá vốn và doanh thu. Tăng kiểm kê không có giá trị gốc; giảm kiểm kê có thể làm phát sinh tổn thất. |
| `orders/order-service.ts`, `order-reservation-release.ts`, `order-fulfillment-service.ts` | Reservation không giảm onHand, hủy giải phóng một lần; SHIPPING xuất cả đơn trong transaction; retry không xuất lần hai | Chưa chốt giá vốn theo từng dòng xuất, chưa có ledger tiền; không ghi giá vốn khi mới giữ hàng. |
| `orders/order-admin-service.ts`, `models/Order.ts`, `Payment.ts` | `COMPLETED` ghi `deliveredAt`; COD ghi PAID/thu đủ cùng transaction; order lưu giá bán/fee snapshot | MoMo có thể PAID **trước** khi giao. Không dùng payment PAID làm doanh thu đã giao. Cần đảm bảo doanh thu và giá vốn được nhận cùng mốc COMPLETED, không nhân đôi khi retry. |
| `orders/return-request-service.ts`, `payments/return-refund-service.ts`, `orders/order-financial-summary.ts` | Return từng dòng/số lượng; nghĩa vụ hoàn có allocation hàng/phí giao; PaymentEvent ghi nhận tiền đã chuyển, chống replay; read summary tách tiền thu/hoàn | Return/obligation có thể hình thành **trước** khoản hoàn thực tế; hoàn có thể từng phần. `RefundCase` bao gồm tiền đến muộn/phần dư, không mặc định là giảm trừ doanh thu. Cần phân loại khoản giảm trừ riêng, tránh cộng obligation và event hai lần. |
| `inventory/return-receipt-service.ts`, `return-handling-service.ts`, `failed-delivery-return-service.ts` | Hàng trả bán được tạo receipt/movement nguyên tử, hàng hỏng không nhập tồn; giao thất bại không tự nhập hàng | Phiếu nhập hàng trả không có giá mua; phải mang giá vốn xuất gốc theo số lượng thực nhận bán lại được. Phân loại hỏng và tổn thất cần không ghi trùng giữa tài chính và kho. |
| `client/src/inventory/InventoryReceiptEditorPage.tsx`, `client/src/App.tsx`, `layouts/admin-navigation.ts`, `pages/AdminDashboardPage.tsx` | ADMIN/STAFF route, editor nháp, sidebar, search/paging pattern, dashboard lối tắt | Tại thời điểm research ban đầu editor chưa có field chi phí và dashboard chỉ có lối tắt; sau đó editor tách duyệt giá ADMIN, API/route báo cáo tồn tại dưới gate `_test`, dashboard vẫn không render link 012 ngoài gate. |

Đã đọc các spec 005/007/008 và API/UI contracts liên quan; Spec Kit có `.specify/`, bản này theo cấu trúc spec/plan/model/contracts, **chưa chạy lệnh Spec Kit**. Nơi khác cần rà soát khi triển khai: mọi CLI seed phiếu nhập và integration test cũ (có lệnh ghi sổ bằng STAFF); legacy refund, demo fixture, dữ liệu SKU/danh mục archive.

## Database local: khảo sát chỉ đọc, không sửa bản ghi

Chỉ kết nối `furniture_dev` trên loopback, dùng MongoDB driver `find/count/aggregate` với projection; không in PII/ID/giá trị tiền. Lúc kiểm tra: 71 variant/71 balance (65 SKU có onHand > 0); 11 receipt (4 OPENING_BALANCE POSTED, 6 RECEIPT POSTED, 1 RECEIPT DRAFT), **0 phiếu có `lines.unitCostVnd`**; 8 issue (6 POSTED, 2 DRAFT), 6 adjustment (4 POSTED, 2 DRAFT), 123 movement; 9 order (8 CONFIRMED, 1 COMPLETED), 9 payment (8 UNPAID, 1 PAID), 1 return request/handling/obligation, 0 RefundCase. Order COMPLETED đã có phiếu xuất, payment COD PAID và return/refund hoàn tất, nhưng không có giá vốn gốc: **không được tự tính lãi lịch sử**. Số liệu khác STATUS ngày 25/11 vì DB local có phát sinh sau đó; không kết luận nguồn phát sinh.

## Rủi ro/gate trước triển khai

1. Một SKU cũ thiếu giá vốn dù có stock; các phiếu nhập đã POSTED không thể sửa. Khai báo giá trị **tại thời điểm cutover cho onHand hiện tại** bằng chứng từ giá vốn riêng, không sửa phiếu tồn đầu kỳ, không hồi tố issue/order cũ. Kiểm tra onHand/reserved/version trong transaction.
2. SKU chưa đủ giá vốn: nghiệp vụ kho/đơn cũ tiếp tục vận hành, nhưng giá trị tồn/lãi liên quan trả `INCOMPLETE`, không mặc định 0; phải thiết kế rõ cách xử lý giao dịch phát sinh giữa lúc thiếu dữ liệu và lúc ADMIN khai báo giá vốn.
3. STAFF có thể đọc phiếu POSTED và movement; tiền giá vốn không được vô tình lộ qua các DTO này, lỗi API, CSV hoặc trang sản phẩm công khai.
4. Hàng trả, giao thất bại và hoàn tiền có trục thời gian khác nhau; cần ledger nhận diện source/event một lần, snapshot chi phí xuất gốc, ngày hiệu lực và quy tắc báo cáo theo kỳ. Không sửa dữ liệu thanh toán để điều chỉnh doanh thu.
5. Nhập từ CLI/test hiện hành chưa có giá; điều chỉnh không thuộc bán hàng và phiếu đảo sau khi phát sinh phụ thuộc có thể làm lệch valuation. Cần guard/phương án tương thích trước khi bật yêu cầu giá mới.
6. Tám order COD local có `demoOnly=false` dù phí giao đang là rate demo; không thể loại khỏi báo cáo thật chỉ bằng cờ demo trên order. Chưa có snapshot phân loại kinh doanh cho toàn bộ dữ liệu; chủ dự án đã chốt **không suy phân loại** từ phí; thiết kế 26/11 `REAL/DEMO/UNCLASSIFIED` đã bị thay ngày 29/11 bằng `REAL`/`UNCLASSIFIED` (`DEMO` cũ fail-closed, mô phỏng fixed), vẫn giữ audit trong spec 012, không âm thầm gộp hoặc loại sai.

### Rà soát bổ sung theo owner decision 2026-11-26

- `server/src/orders/order-admin-service.ts` COD giao thất bại ghi `Order.CANCELLED/cancelReason=DELIVERY_FAILED`, `Payment.CANCELLED`; issue POSTED và reservation CONSUMED không bị đảo. `server/src/inventory/failed-delivery-return-service.ts` tạo nhiều `FailedDeliveryReturn` theo đợt; hiện cap lượng nhận chỉ trừ **các batch đã nhận**, chưa trừ lượng ADMIN sẽ xác nhận thất lạc. Vì vậy lost/return cần cùng order version fence, cap theo issue, record event append-only; không tạo shipment/balance module mới. Không thay COD payment/cancel hay tự xử lý MoMo.
- `ReturnInventoryHandling` chỉ cho đơn đã COMPLETED và tách việc nhận vật lý khỏi refund; cost hàng trả tốt/hỏng theo issue snapshot, không suy từ payment/obligation. `InventoryIssue` có `orderId` và `orderItemId` từng dòng, đủ identity để nối read projection giá trị hàng đã xuất đang giao/chờ nhận với các batch hàng về và loss event mới.
- `InventoryBalance` chỉ có onHand/reserved, không có giá. SKU cũ INCOMPLETE nhập lô có giá nhưng vẫn thiếu bình quân toàn bộ; issue lịch sử unknown có thể đang ở ngoài kho khi onHand về 0. Cost snapshot của issue phải giữ nguyên unknown; lô mua mới sau zero có thể KNOWN. `server/src/inventory/inventory-service.ts` post adjustment/reversal chưa kiểm soát downstream cost, nên thiết kế chặn source có phụ thuộc nếu chưa có công thức phân bổ an toàn.
- Không truy vấn DB lại trong lượt bổ sung và **không** suy giá vốn cho 65 SKU. Số liệu DB mục trên chỉ là snapshot read-only trước đó, không khẳng định còn nguyên hiện tại.

## Ranh giới khảo sát

Đã rà soát các source/model/route/UI/spec và database liên quan trực tiếp, không khẳng định đã đọc từng file trong toàn repo. Không gọi API ghi, không đăng nhập browser, không chạy integration/test; việc xác minh hành vi end-to-end thuộc giai đoạn triển khai.
