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
