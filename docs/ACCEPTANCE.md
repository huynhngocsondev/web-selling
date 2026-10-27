# Tình huống nghiệm thu

Đây là danh sách hành vi cần kiểm tra khi triển khai, chưa phải báo cáo test đã chạy. Cột căn cứ phân biệt nghiệp vụ đã chốt với thiết kế đề xuất.

| Mã | Tình huống | Kết quả cần đạt | Căn cứ |
|---|---|---|---|
| AC-01 | Tạo hai biến thể cùng SKU. | Không tạo được SKU trùng. | R-02 |
| AC-02 | Khách chọn biến thể Da thay vì Vải. | Giá, SKU và tồn dùng đúng biến thể đã chọn. | R-02, R-04 |
| AC-03 | Biến thể bị ngừng hoạt động sau khi đã có trong giỏ. | Checkout kiểm tra lại và không tạo đơn cho biến thể đó. | R-02, R-05 |
| AC-04 | Frontend gửi đơn giá hoặc phí giả. | Backend dùng giá và phí chính thức. | R-05, R-11 |
| AC-05 | Giá hoặc phí thay đổi sau khi đơn đã tạo. | Đơn cũ giữ các giá trị tại thời điểm mua. | R-05 |
| AC-06 | Nhập thêm hàng vào một SKU. | Tăng đúng SKU và có lịch sử nhập. | R-03 |
| AC-07 | Xuất vượt lượng hàng được phép. | Bị từ chối, tồn không âm. | R-03; ràng buộc lượng đã giữ theo WORKFLOWS mục 2 |
| AC-08 | Hai khách đồng thời đặt sản phẩm cuối cùng. | Tối đa một đơn giữ được sản phẩm, không bán vượt tồn. | R-02, R-03, R-07; thiết kế xử lý cạnh tranh |
| AC-09 | Đơn có nhiều SKU nhưng một SKU hết hàng. | Không để lại đơn hoặc lượng giữ một phần. | Đề xuất bảo đảm nhất quán của R-05 |
| AC-10 | Cùng thao tác đặt hàng được gửi lại vì mạng. | Không tạo trùng đơn và lượng giữ. | Đề xuất chống xử lý trùng |
| AC-11 | Tạo đơn MoMo. | Hạn thanh toán là 5 phút từ lúc tạo đơn, hàng được giữ. | R-07, D-01 |
| AC-12 | Tạo đơn chuyển khoản ngân hàng. | Cũng có hạn 5 phút từ lúc tạo đơn. | R-07, D-01 |
| AC-13 | Backend xác minh đủ tiền trong hạn. | Payment PAID, Order CONFIRMED; hàng vẫn dành cho đơn. | R-06, R-07; cách giữ theo WORKFLOWS mục 2 |
| AC-14 | Hết hạn, chưa có xác nhận thành công. | Đơn hủy, thanh toán chờ hết hạn, lượng giữ được giải phóng một lần. | R-07 |
| AC-15 | Đóng trình duyệt ngay sau khi tạo đơn. | Hạn và cơ chế xử lý hết hạn vẫn có hiệu lực. | R-07; thiết kế xử lý ở backend |
| AC-16 | Xác nhận đến đúng thời điểm hết hạn. | Xử lý theo ranh giới >= expiresAt đã ghi trong spec; không vừa xác nhận vừa hủy. | Quy ước kỹ thuật đề xuất, WORKFLOWS mục 4 |
| AC-17 | Khách chuyển phút 3, nhân viên xác minh phút 8. | Đơn vẫn hủy; lưu tiền đã nhận và hồ sơ đối soát/hoàn thủ công. | R-08, D-02 |
| AC-18 | MoMo được xác minh có tiền sau hạn. | Không khôi phục đơn; ghi nhận tiền và đối soát/hoàn thủ công. | R-08, D-02 |
| AC-19 | Kết quả thanh toán thành công hoặc quá hạn được gửi lặp. | Không ghi thu, xác nhận đơn hoặc tạo hồ sơ hoàn trùng. | R-06, R-08; thiết kế chống xử lý trùng |
| AC-20 | Callback thiếu hoặc sai thông tin xác minh. | Không được thay trạng thái thành PAID hoặc CONFIRMED. | R-06; chi tiết xác minh theo tài liệu tích hợp |
| AC-21 | Khách tự sửa trang trả về để báo thành công. | Backend không coi thao tác đó là thanh toán thành công. | R-06 |
| AC-22 | Tác vụ hết hạn chạy lại sau khi đơn đã được xác nhận. | Không hủy đơn, không trả lại lượng đang dành cho đơn. | R-07; thiết kế chuyển trạng thái |
| AC-23 | Khách hủy đơn còn chờ và chưa thanh toán. | Hủy được, giải phóng giữ một lần. | R-09, D-03 |
| AC-24 | Khách yêu cầu hủy sau khi đã ghi PAID. | Bị từ chối. | R-09, D-03 |
| AC-25 | Thanh toán và yêu cầu hủy được xử lý đồng thời. | Chỉ một chuyển trạng thái đơn thắng; mọi khoản tiền thực nhận vẫn được ghi nhận. | R-08, R-09; thiết kế xử lý cạnh tranh |
| AC-26 | Xuất hàng cho đơn đã trả tiền và đang giữ hàng. | Giảm tồn thực tế và kết thúc lượng giữ tương ứng, không giảm lượng có thể bán hai lần. | R-03; WORKFLOWS mục 2 |
| AC-27 | Gửi lại yêu cầu tạo phiếu xuất cho cùng đơn. | Không xuất hoặc trừ tồn hai lần. | Đề xuất bảo đảm nhất quán của R-03 |
| AC-28 | Khách xem hoặc hủy đơn người khác. | Bị từ chối ở backend. | R-01 |
| AC-29 | STAFF thử sửa quyền ADMIN. | Bị từ chối ở backend. | R-01 |
| AC-30 | Chuyển từ PENDING_PAYMENT thẳng sang COMPLETED. | Bị từ chối. | R-10 |
| AC-31 | Hai tỉnh/thành có mức phí thử nghiệm khác nhau. | Backend tính đúng theo địa chỉ đã chọn. | R-11, D-04 |
| AC-32 | Địa chỉ chưa có bảng phí. | Không tự dùng 0 VND; xử lý theo chính sách thiếu phí đã ghi trong spec. | Đề xuất tại R-11 |
| AC-33 | Một tỉnh được cấu hình phí 0 VND. | Hiển thị miễn phí hợp lệ; phân biệt với chưa cấu hình. | Đề xuất tại R-11 |
| AC-34 | Tạo hồ sơ hoàn tiền nhưng chưa chuyển tiền trả khách. | Hiển thị cần xử lý; chưa đánh dấu đã hoàn. | R-08, D-02 |
| AC-35 | Người có quyền ghi nhận hoàn tiền thực sự. | Lưu số tiền, người xử lý, thời điểm và tham chiếu; đơn vẫn hủy. | R-08; mô hình hồ sơ đề xuất |
| AC-36 | Guest thêm cart, tải lại trang rồi đăng nhập CUSTOMER. | Cart tài khoản nhận các dòng guest; variant trùng cộng số lượng đúng một lần, kể cả login/merge bị retry hoặc request đồng thời. | R-04; quyết định owner feature 006; design đề xuất feature 006 |
| AC-37 | Guest đăng nhập STAFF/ADMIN, CUSTOMER đăng xuất/hết phiên hoặc chuyển tài khoản. | Không gắn guest cart vào STAFF/ADMIN, không còn hiển thị cart của CUSTOMER trước; cart CUSTOMER sau xác thực chỉ thuộc đúng tài khoản hiện hành. | R-01/R-04; feature 006 |
| AC-38 | Sau merge, một dòng vượt tồn khả dụng, variant inactive, product discontinued hoặc category path bị ẩn. | Giữ nguyên dòng và số lượng, hiện trạng thái/lý do; không tự xóa hoặc giảm số lượng. | Quyết định owner feature 006 |
| AC-39 | Giá hoặc tồn thay đổi sau khi thêm cart. | Cart dùng giá/tồn hiện thời do backend trả; nêu rõ thay đổi/thiếu hàng; thao tác cart không tạo reservation hoặc thay đổi balance. | R-03/R-04/R-05; feature 006 |
| AC-40 | CUSTOMER A thử đọc/sửa cart CUSTOMER B hoặc STAFF/ADMIN gọi API cart. | Backend từ chối; response không tiết lộ cart khác và client xóa dữ liệu cart không thuộc role/session hiện tại. | R-01; feature 006 |
| AC-41 | CUSTOMER PUT/DELETE hoặc guest PUT/DELETE chạy đồng thời với merge, kiểm soát được thứ tự commit cho từng thao tác. | Mutation trước được merge đọc lại; merge trước làm CUSTOMER version cũ trả conflict và guest token cũ trả stale-context. Số lượng/version cuối cùng tương ứng một thứ tự tuần tự, không mất cập nhật hoặc áp dụng trùng. CUSTOMER delete trước merge nhưng guest còn variant thì guest line được thêm lại; guest delete trước merge loại dòng guest (trừ khi CUSTOMER có bản riêng); delete sau merge với context/version cũ bị từ chối. | FR-013; owner decision feature 006 |
| AC-42 | Dùng guest token MERGED/EXPIRED/unknown, cả sau khi tombstone bị TTL dọn. | GET thay token bằng token độc lập, trả cart rỗng và reset reason; mutation trả stale-context, không tái tạo cart bằng digest cũ, không merge lại hoặc lộ CUSTOMER cart. | FR-014; owner decision feature 006 |
| AC-43 | Đọc/ghi cart trước, đúng tại và sau `expiresAt`; thử GET, mutation fail/no-op/retry và mutation thành công. | Hết hạn tại `now >= expiresAt`; ACTIVE→EXPIRED và version transition chỉ một lần; GET/fail/no-op/retry không gia hạn; mutation state-changing thành công gia hạn server expiry và cookie cùng thời điểm; TTL dọn trễ không cho phép truy cập. | FR-015; technical design proposal feature 006 |
| AC-44 | Khởi chạy với cấu hình inactivity thiếu/default và kiểm tra expiry. | Cấu hình mặc định là 30 ngày theo owner decision; config hợp lệ được parse, invalid config bị từ chối trước khi ghi cart. Thay đổi giá trị vận hành khỏi 30 ngày cần quyết định owner mới. | FR-015; owner decision feature 006 |
| AC-45 | Mutation được tạo cho guest hoặc CUSTOMER A nhưng được xử lý sau khi session chuyển sang CUSTOMER/CUSTOMER B (kể cả khi cart version trùng). | Backend resolve owner/cart từ session/token rồi so sánh `expectedOwner`, `expectedCartId`, `expectedVersion`; trả `CART_CONTEXT_CHANGED`/conflict trước khi ghi, không sửa guest hay CUSTOMER cart khác. Client tải context mới. | FR-013; design proposal feature 006 |
| AC-46 | Guest/CUSTOMER thêm dòng mới hoặc tăng dòng hiện có trong khi `onHand - reserved` thấp hơn lượng mục tiêu; thử cả tồn `OPENING_PENDING`, catalog inactive, giảm/xóa dòng đang vượt tồn, và hai writer cùng version. | Backend từ chối add/increase vượt tồn hoặc unknown/unavailable với dữ liệu stock/cart/request/addable do server tính; cart/version và inventory không đổi khi từ chối; decrease/delete vẫn được phép; cạnh tranh version chỉ commit đúng một mutation, không cộng lặp; merge tiếp tục giữ toàn bộ dòng/số lượng. | Owner decision 2026-10-23; FR-016; SC-010 |
| AC-47 | Guest/CUSTOMER bấm header cart từ trang sản phẩm ở desktop/mobile; thử drawer loading/empty/error/items, thêm thành công/thất bại, xóa dòng cuối, Escape/overlay/focus-return, “Xem giỏ hàng”, direct/reload `/cart`, và STAFF/ADMIN. | Header mở drawer bên phải không đổi URL; dữ liệu được refresh và trạng thái lỗi không hiện empty giả; chỉ add thành công mới mở drawer; xóa cuối hiện empty; “Xem giỏ hàng” mới điều hướng `/cart`; focus/scroll/reduced-motion/access role giữ đúng; trang cart hai cột desktop, list-trước-summary mobile. | FR-017/FR-018; SC-011 |
| AC-48 | Trên `/cart`, sửa nhiều dòng qua +/−/nhập; dùng Enter/blur; bấm một lần “Cập nhật giỏ hàng”; gửi batch có một dòng stock-invalid/quantity-invalid; tạo conflict bằng tab khác. | Không có API write trước submit; một submit là một request batch; batch hợp lệ đổi tất cả dirty lines/version một lần; batch lỗi không đổi một phần nào và giữ draft/error dòng; conflict không tự overwrite/retry; summary vẫn là giá trị saved cho tới response success. | Owner decision 2026-10-23; FR-019/020; SC-012 |
| AC-49 | Có quantity draft rồi xóa một dòng; thử link nội bộ, Back, Forward, reload/đóng tab trước khi lưu. | Xóa dòng không làm mất draft dòng khác; shared `UnsavedNavigationDialog` cho ở lại hoặc bỏ thay đổi và đi đúng đích; beforeunload cảnh báo reload/đóng tab; không tự lưu ngầm. | Owner decision 2026-10-23; FR-021; SC-013 |
| AC-50 | Giỏ có nhiều dòng: chỉnh draft; quan sát trước/đúng sau dòng cuối, đồng thời submit batch thành công/lỗi/pending. | Trước danh sách chỉ có page title/số lượng; feedback batch, dirty notice và saved-total explanation nằm dưới dòng cuối trong cột list; dirty notice/explanation ngay phía trên Save; lỗi từng SKU vẫn dưới row đó; desktop căn trái, mobile Save full-width. | Owner UI refinement 2026-10-23; FR-022; SC-014 |
| AC-51 | Mở shared QuantityStepper tại product detail và `/cart`; đo ba cell, nhập năm chữ số, thử keyboard/focus/disabled. | Minus/input/plus bằng nhau 44×44px, ghép liền, chỉ bo ngoài; input text căn giữa không spinner, giá trị nhiều chữ số đọc được; labels/focus/disabled giữ nguyên và `/cart` vẫn không tự lưu. | Owner UI refinement 2026-10-23; FR-023; SC-015 |
## Dữ liệu thử nghiệm đề xuất

- Một sản phẩm có hai biến thể khác giá và tồn.
- Một SKU chỉ còn 1 sản phẩm để kiểm tra cạnh tranh.
- Một SKU tồn 10 để kiểm tra giữ 2 rồi xuất 2 hoặc giải phóng.
- Hai mã địa bàn giả với phí khác nhau, một địa bàn phí 0 và một địa bàn chưa có phí.
- Tài khoản CUSTOMER A, CUSTOMER B, STAFF đủ quyền thanh toán, STAFF không có quyền thanh toán và ADMIN.
- Giao dịch thành công đúng hạn, kết quả muộn, kết quả trùng và kết quả không hợp lệ.

Các mã địa bàn và mức phí trong test là dữ liệu giả; không dùng làm bảng phí thực tế.

## Cách báo cáo kết quả

Với mỗi tình huống đã chạy, ghi môi trường, cách chạy, kết quả thực tế và vấn đề còn lại. Không đánh dấu PASS chỉ vì code trông có vẻ xử lý được.

Các tình huống hoàn tiền ở đây kiểm tra bản ghi và quy trình thủ công. Không tuyên bố đã kiểm tra chuyển tiền thực tế nếu chỉ dùng mock hoặc môi trường thử nghiệm.
