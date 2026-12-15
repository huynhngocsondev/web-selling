# Kế hoạch làm mới `furniture_dev` local — 11/12/2026

## Quyết định và phạm vi

Chủ dự án chọn **chỉ local `furniture_dev`** và **chỉ giữ toàn bộ tài khoản** (ADMIN/STAFF/CUSTOMER); không tái tạo catalog, phí, tồn hoặc đơn mẫu trong lượt này. Không chạm Atlas/Production/database test, mã nguồn đang sửa song song hay dữ liệu ngoài MongoDB. Giữ nguyên collection `users` gồm `_id`, mật khẩu hash, vai trò, trạng thái, địa chỉ mặc định và phiên bản xác thực; không đọc/ghi mật khẩu rõ. Xóa dữ liệu ở mọi collection khác kể cả catalog, ảnh binary, đơn/thanh toán, ledger, kho, phí/tỉnh, voucher, giỏ, đánh giá, yêu thích và `sessions`. Giữ collection/index để ứng dụng có thể tạo dữ liệu mới; không chạy seed sau reset.

## Rủi ro và kiểm soát

- Mất toàn bộ lịch sử đơn/thu/hoàn/chi phí, chứng từ và ảnh khỏi database vận hành; backup đầy đủ ngoài Git là đường khôi phục duy nhất. Không diễn giải số liệu sau reset là đã hoàn hay chưa từng thu trên dữ liệu cũ; dữ liệu lịch sử chỉ tồn tại trong backup.
- Một `User.defaultShippingAddress.localityId` trỏ tới tỉnh bị xóa: vì giữ User nguyên vẹn, địa chỉ mặc định trở thành tham chiếu cũ cho tới khi chủ tài khoản chọn tỉnh/phường mới sau khi danh mục địa phương được nhập lại. Không tự sửa User hay tạo tỉnh/phí giả.
- Phiên đăng nhập lưu ở `sessions` bị xóa, cần đăng nhập lại. Các browser có giỏ/hàng xem gần đây ở local storage có thể còn state hiển thị cũ đến khi tải lại/dọn tại browser; không xóa Web Storage từ server.
- Chỉ kết nối URI `mongodb://127.0.0.1:27017/furniture_dev` (hoặc loopback `localhost` cùng port), `NODE_ENV=development`; từ chối URI Atlas, DB khác, đổi tên DB, replica không loopback. Chụp số lượng collection/User và SHA-256 BSON User trước khi xóa; sau xóa kiểm lại User hash/count, các collection khác bằng 0. Nếu lỗi một collection, dừng và giữ backup để xử lý, không tiếp tục seed.

## Trình tự

1. Xác minh URI và inventory collection chỉ-đọc, vai trò tài khoản và số địa chỉ mặc định; đối chiếu danh sách trước apply.
2. Dùng `mongodump` tạo một archive gzip toàn DB ở `%LOCALAPPDATA%\Webselling\Backups` ngoài Git, ghi SHA-256 và kiểm archive/metadata. Không ghi URI/password/ảnh vào repo/log.
3. Chỉ sau khi backup hợp lệ, xóa document ở mọi collection ngoài `users` trong DB mục tiêu, giữ index. Dùng guard so tên collection trước mỗi lệnh; tài khoản không bao giờ là mục tiêu.
4. Readback collection còn dữ liệu, users count/role và User SHA; ghi kết quả thực tế vào `docs/STATUS.md`. Không chạy seed/tạo đơn hay gọi provider.

Khôi phục nếu cần: dừng ứng dụng ghi vào DB, xác minh archive SHA, xác định rõ target local và dùng `mongorestore` theo kế hoạch khôi phục riêng. Không tự restore khi không có yêu cầu.
