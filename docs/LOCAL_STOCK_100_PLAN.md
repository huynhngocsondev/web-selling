# Tồn hiển thị local cho 100 Product — kế hoạch kỹ thuật 12/12/2026

## Chỉ dẫn và phạm vi

Chủ dự án chọn **10–20 đơn vị cho tổng 2–3 SKU của mỗi Product** (không phải mỗi SKU). Đây là dữ liệu để trình bày đồ án trên **local `furniture_dev`**, không có kiểm kê hàng vật lý. Chủ dự án không muốn chữ “demo” hoặc “minh họa” trên giao diện; nhãn thuộc tính SKU hiện có được đổi từ “Phối màu (minh họa)” thành “Phối màu”. **Tài liệu này vẫn phân biệt tồn/giá được dựng để trình bày với số liệu thực tế**, không đổi thanh toán, không tạo đơn hoặc giả định có hàng thật.

## Thiết kế nhập kho

1. Preflight chỉ nhận `NODE_ENV=development`, MongoDB unauthenticated loopback `rs0`/`furniture_dev`, đúng 100 Product/234 SKU/234 balance `OPENING_PENDING` 0, 8 User không đổi và chưa có phiếu kho/movement/order/payment/review. Kiểm đúng SKU/giá/thuộc tính plan local trước khi ghi.
2. Chọn tổng 10–20 theo hàm xác định từ productCode; chia đều cho SKU, phần dư cấp theo thứ tự `V01`, `V02`, `V03`, mỗi SKU có lượng >0. SHA-256 của plan khóa lần apply; dry-run báo phân bố/tổng. Không dùng lượng do frontend gửi.
3. Backup toàn DB ngoài Git, SHA-256 và `mongorestore --dryRun`. Ghi **một phiếu tồn đầu kỳ 234 dòng** bằng `createOpeningBalance`/`postOpeningBalance` hiện có, ADMIN active là actor; ghi nguồn là “Dữ liệu khởi tạo catalog local” để không mạo nhận kiểm kê thực tế. Post dùng transaction, chỉ tạo balance `OPENING_RECORDED`, `InventoryMovement` và **cost ledger INCOMPLETE/UNKNOWN** khi dev cost gate bật; không tự bịa giá vốn hay tạo phiếu nhập PURCHASE. Nếu post lỗi, chỉ còn DRAFT (không có phần stock đã commit), không tự retry mù.
4. Đổi nhãn thuộc tính 234 SKU thành “Phối màu” bằng transaction có điều kiện trong cùng tác vụ, không đổi giá, SKU, tên chọn hoặc ảnh. Không tạo shipping group, locality, rate, cart, order, payment, review; không mở Atlas/Production.
5. Readback tổng từng Product trong [10,20], 234 balance, movement/phiếu linked đúng một lần, 0 reserved/đơn/thu và User hash không đổi. API list/detail trả trạng thái `AVAILABLE`; thử stock gate cart/checkout trên `_test` và kiểm UI browser nếu phiên hoạt động. Tồn trưng bày có thể cho thêm giỏ nếu không có gate khác; **không đồng nghĩa thanh toán/giao hàng thật**.

Sau apply, ghi checksum backup, kết quả kiểm, giới hạn và việc tiếp theo ở `docs/STATUS.md`. Không báo đã ghi tồn trước khi readback.

**Kết quả 12/12/2026:** Đã dry-run, backup, ghi một phiếu tồn đầu kỳ 234 dòng và readback. Voucher `6b1c471bce57e53b1fd963a9` POSTED; 1.483 đơn vị, 234 balance/234 movement/234 cost balance `INCOMPLETE`/234 event giá trị null. Backup SHA-256 `10816fbd8344f812cc0b2d19c47cec59d94110d2ea9eeb8888ed42e055382f29`; restore dry-run đạt, chưa restore thật. API catalog 100 detail `AVAILABLE`, không lộ lượng onHand. Browser kẹt auth, chưa xác nhận tương tác UI. Không dùng dữ liệu này để khẳng định đã kiểm kê hoặc sở hữu hàng thực tế; xem `docs/STATUS.md` đầu file.
