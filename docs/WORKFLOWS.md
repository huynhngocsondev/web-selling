# Luồng xử lý và các tình huống biên

Các mục dưới đây đề xuất cách triển khai các yêu cầu đã xác nhận. Tên trường, trạng thái nội bộ bổ sung, cách khóa dữ liệu và ranh giới thời gian là thiết kế đề xuất, cần được ghi nhận trong bước lập kế hoạch. Chúng không phải toàn bộ nội dung đã được chủ dự án phê duyệt.

## 1 Tạo đơn và bắt đầu hạn 5 phút

Yêu cầu liên quan: R-03, R-05, R-07, R-11.

1. Backend xác định người mua và kiểm tra dữ liệu người nhận, địa chỉ, biến thể và số lượng.
2. Đọc sản phẩm và biến thể hiện tại, kiểm tra hoạt động, SKU, giá và số lượng có thể bán.
3. Tra mức phí của tỉnh/thành. Không có mức phí thì chưa tạo đơn.
4. Tính tiền hàng và tổng phải trả. Nếu tổng khác báo giá mà khách vừa xem, đề xuất cho khách xác nhận lại.
5. Giữ toàn bộ số lượng của đơn, tạo đơn cùng bản chụp tên/SKU/giá/phí/địa chỉ và thời điểm hết hạn theo một đơn vị xử lý nhất quán.
6. Đơn khởi tạo ở PENDING_PAYMENT. Hạn = thời điểm tạo đơn + 5 phút.
7. Chuẩn bị giao dịch thanh toán hoặc hướng dẫn chuyển khoản.

Đề xuất dùng cơ chế chống tạo đơn trùng khi người dùng nhấp nút nhiều lần hoặc mạng gửi lại yêu cầu. Không tạo hai đơn, hai lần giữ hàng hoặc hai khoản thu chỉ vì cùng một thao tác bị gửi lại.

Nếu một SKU thiếu hàng, không được để lại đơn dở hoặc phần giữ của các SKU khác. Cơ chế bảo đảm nguyên tử trên MongoDB phải được thiết kế, xác minh theo môi trường chạy và kiểm tra cạnh tranh trước khi coi checkout là hoàn thành.

## 2 Phân biệt tồn thực tế và lượng giữ

Yêu cầu liên quan: R-03 và R-07.

Đề xuất mô hình khái niệm:

- onHand: hàng thực tế còn trong kho.
- reserved: hàng đã dành cho các đơn còn hiệu lực nhưng chưa xuất.
- available = onHand - reserved: hàng có thể bán cho đơn mới.

Bất biến đề xuất: 0 <= reserved <= onHand và available >= 0.

| Sự kiện | onHand | reserved | available |
|---|---:|---:|---:|
| Ban đầu có 10 sản phẩm | 10 | 0 | 10 |
| Tạo đơn giữ 2 | 10 | 2 | 8 |
| Đơn được thanh toán đúng hạn | 10 | 2 | 8 |
| Xuất 2 cho chính đơn đó | 8 | 0 | 8 |

Khi thanh toán thành công, việc dành hàng chuyển từ giữ có hạn sang dành cho đơn đã xác nhận; hàng vẫn không được bán cho đơn khác. Không áp dụng tác vụ hết hạn cho đơn đã xác nhận.

Nhánh khác: nếu đơn chờ giữ 2 bị hủy hoặc hết hạn trước khi xuất, onHand vẫn là 10, reserved về 0, available về 10. Giải phóng giữ hàng không phải nhập thêm hàng.

Mỗi lần giải phóng hoặc chuyển giữ thành xuất phải kiểm tra trạng thái hiện tại của bản ghi liên quan và chỉ thực hiện một lần. Phiếu xuất ngoài đơn, nếu được hỗ trợ, không được lấy phần hàng đang dành cho đơn khác.

Đề xuất phiên bản đầu xuất toàn bộ đơn một lần. Giao hoặc xuất từng phần chưa được yêu cầu.

## 3 Xác nhận thanh toán trong hạn

Yêu cầu liên quan: R-06 và R-07.

- MoMo: dùng kết quả được backend xác minh theo tài liệu chính thức của đúng loại tích hợp. Chuyển hướng trên trình duyệt không phải bằng chứng thanh toán.
- Chuyển khoản: người được phân quyền đối chiếu giao dịch thực tế, mã đơn và số tiền. Nút khách bấm báo đã chuyển hoặc ảnh chụp riêng lẻ không tự đổi đơn sang đã thanh toán.
- Khi ghi nhận kết quả, kiểm tra lại đơn còn PENDING_PAYMENT, chưa hủy, chưa hết hạn và giao dịch phù hợp với đơn.
- Nếu đủ điều kiện: ghi nhận thanh toán thành công và chuyển đơn CONFIRMED; giữ phần hàng dành cho đơn.
- Nếu kết quả đã xử lý, trả lại kết quả nhất quán; không giữ thêm, trừ thêm hoặc ghi nhận doanh thu hai lần.

Đề xuất lưu riêng receivedAt/paidAt (thời gian ngân hàng/cổng thanh toán nếu có) và verifiedAt (thời gian hệ thống xác minh). Hai mốc này có mục đích khác nhau.

## 4 Hết hạn và kết quả đến sát hạn

Yêu cầu liên quan: R-07 và R-08.

Đề xuất quy ước triển khai: dùng thời gian backend; nếu thời điểm hoàn tất kiểm tra điều kiện >= expiresAt thì nhánh xác nhận đơn đã hết hiệu lực. Đây là quy ước ranh giới kỹ thuật cần ghi trong spec tính năng.

- Tác vụ nền xử lý các đơn còn chờ đã hết hạn.
- Mọi thao tác xác nhận hoặc cập nhật đơn cũng kiểm tra thời hạn; không phụ thuộc hoàn toàn vào lịch chạy tác vụ nền.
- Nếu đơn vẫn còn chờ: hủy, lưu lý do hết hạn, giải phóng lượng giữ một lần.
- Nếu đơn đã được xác nhận hợp lệ: tác vụ nền không được hủy hoặc trả lại lượng dành cho đơn.
- Nếu tiền được xác minh sau hạn: dùng quy trình mục 5, kể cả khi tác vụ nền chưa kịp chạy và bản ghi vẫn đang hiển thị PENDING_PAYMENT.
- Ghi nhận kết quả thanh toán, hủy đơn và cập nhật giữ hàng phải có điều kiện chuyển trạng thái để một cuộc đua không vừa xác nhận vừa giải phóng hàng.

Ví dụ: hết hạn ở 12:05:00; xác minh hợp lệ hoàn tất trước mốc đó có thể xác nhận đơn. Hoàn tất tại hoặc sau mốc đó xử lý theo nhánh quá hạn của thiết kế đề xuất. Không quyết định hạn bằng đồng hồ máy khách.

Không kéo dài hạn chỉ vì khách tải lại trang, bấm đã chuyển tiền hoặc mở lại bước thanh toán.

## 5 Có tiền sau khi đơn bị hủy

Yêu cầu liên quan: R-08; đối với hủy chủ động xem thêm R-09.

Quyết định đã chốt cho đơn hết hạn: giữ đơn CANCELLED, đối soát và hoàn tiền thủ công.

Đề xuất mô hình hóa:

| Thành phần | Nội dung phải thể hiện |
|---|---|
| Order | Vẫn CANCELLED, giữ lý do và thời điểm hủy. |
| Giao dịch thanh toán | Đã xác minh có tiền thật; lưu mã giao dịch, phương thức, số tiền, thời điểm và lịch sử. |
| Hồ sơ hoàn tiền | Theo dõi khoản cần đối soát/hoàn, người xử lý, bằng chứng và kết quả. |
| Kho | Không tự đặt giữ lại và không xuất hàng cho đơn cũ. |

Nếu một bản ghi giao dịch trước đó được coi EXPIRED rồi có chứng cứ xác minh đã thu tiền, cần lưu sự kiện xác minh mới và thực tế tiền đã nhận. Không được giữ thông tin sai rằng chưa nhận tiền chỉ để bảo toàn một trạng thái cũ. Việc chuyển trạng thái thanh toán không kéo đơn từ CANCELLED về CONFIRMED.

Trạng thái nội bộ của hồ sơ hoàn tiền có thể là PENDING_REVIEW và REFUNDED. Đây là tên đề xuất, tách khỏi 6 trạng thái Payment của tài liệu gốc. Chỉ ghi REFUNDED sau khi người có quyền xác nhận đã hoàn thực sự.

Mỗi giao dịch thu tiền tạo tối đa một hồ sơ đối soát/hoàn tương ứng. Callback lặp hoặc nhân viên xác nhận lại không được tạo nghĩa vụ hoàn tiền trùng.

Khoản tiền nhận sau khi khách chủ động hủy có cùng rủi ro về dữ liệu. Đề xuất áp dụng quy trình đối soát này cho trường hợp đó; ghi rõ trong spec rằng đây là cách xử lý ngoại lệ thiết kế, không phải quyền khách hủy đơn đã trả tiền.

## 6 Khách yêu cầu hủy

Yêu cầu liên quan: R-09.

1. Kiểm tra khách sở hữu đơn.
2. Kiểm tra đơn còn chờ và chưa ghi nhận giao dịch thanh toán thành công.
3. Cập nhật hủy có điều kiện, lưu lịch sử, giải phóng giữ hàng một lần.
4. Nếu đã PAID, từ chối hủy.
5. Nếu xác nhận trả tiền thắng cuộc đua trước, yêu cầu hủy bị từ chối.
6. Nếu hủy thắng trước và sau đó xác minh có tiền, không phục hồi đơn tự động; đối soát theo mục 5.

Đơn CANCELLED không được tự mở lại. Muốn mua tiếp thì khách thực hiện đơn mới với giá, phí và tồn hiện tại.

## 7 Xử lý và giao đơn

Yêu cầu liên quan: R-03 và R-10.

| Chuyển trạng thái | Điều kiện nghiệp vụ |
|---|---|
| PENDING_PAYMENT → CONFIRMED | Thanh toán được xác minh đúng hạn, đơn còn hiệu lực. |
| PENDING_PAYMENT → CANCELLED | Hết hạn hoặc khách hủy hợp lệ. |
| CONFIRMED → PROCESSING | Nhân viên được phân quyền bắt đầu chuẩn bị. |
| PROCESSING → SHIPPING | Nhân viên xác nhận giao; đề xuất yêu cầu có phiếu xuất hợp lệ. |
| SHIPPING → COMPLETED | Xác nhận đã giao xong theo quy trình của dự án. |

Ai được xác nhận hoàn tất, có cần khách xác nhận hay không, chưa được tài liệu nguồn nêu cụ thể. Không tự tạo cơ chế tự động hoàn tất sau một số ngày.

Trả hàng, giao thất bại và hủy ngoại lệ đơn đã thanh toán chưa có luồng được chốt. Tách khỏi chức năng hoàn tiền do thanh toán được xác minh sau khi đơn hết hạn.

## 8 Phí theo tỉnh hoặc thành phố

Yêu cầu liên quan: R-05 và R-11.

Đề xuất bảng phí: mã tỉnh/thành, tên hiển thị, phí VND, trạng thái phục vụ, thời điểm cập nhật và người cập nhật. ADMIN quản lý bảng; việc STAFF có được chỉnh phí hay không cần phân quyền cụ thể.

Backend nhận mã tỉnh/thành trong địa chỉ rồi lấy mức phí. Không nhận phí từ frontend như giá trị đáng tin cậy.

Giá trị chưa cấu hình phải phân biệt với 0 VND. Đề xuất chặn checkout nếu khu vực chưa có phí hoặc chưa phục vụ. Thông báo cho khách bằng ngôn ngữ đơn giản, không hiển thị tên bảng hoặc chi tiết cấu hình nội bộ.

Bảng phí trong môi trường phát triển được phép dùng dữ liệu giả có nhãn rõ. Không mô tả dữ liệu giả là giá giao hàng thực tế. Chưa có mức phí nào được chủ dự án chốt trong bộ tài liệu này.
