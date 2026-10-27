# Yêu cầu nghiệp vụ website bán nội thất

Tài liệu này diễn đạt lại TLCN_NghiepVu.docx và các quyết định D-01 đến D-04 trong PROJECT.md để AI có thể triển khai từng tính năng. Các yêu cầu bổ sung do chủ dự án chốt có ưu tiên hơn phần tương ứng trong tài liệu gốc.

## R-01 Người dùng và phân quyền

Nguồn: mục 1 và 7 của tài liệu gốc.

| Vai trò | Quyền nghiệp vụ | Giới hạn |
|---|---|---|
| CUSTOMER | Đăng ký, đăng nhập, xem sản phẩm, chọn biến thể, dùng giỏ hàng, đặt hàng, thanh toán, theo dõi đơn. | Chỉ thao tác trên tài khoản và đơn của chính mình. |
| STAFF | Xử lý đơn, lập phiếu nhập và xuất, kiểm tra hoặc xác nhận thanh toán theo phân công. | Không thay đổi quyền quản trị hoặc cấu hình quan trọng. |
| ADMIN | Quản lý tài khoản, sản phẩm, biến thể, kho, đơn, thanh toán và thống kê cơ bản. | Hoạt động trong phạm vi nghiệp vụ của dự án. |

Việc ẩn nút trên giao diện không thay thế kiểm tra quyền ở backend. Quyền cụ thể để lập và đánh dấu hoàn tất hồ sơ hoàn tiền cần được ghi rõ trong thiết kế; không mặc định mọi STAFF đều có quyền này.

## R-02 Sản phẩm và biến thể

Nguồn: mục 2.

- Sản phẩm mô tả một mẫu nội thất, có tên, mã sản phẩm, danh mục, mô tả, hình ảnh và trạng thái kinh doanh.
- Danh mục ví dụ: sofa, bàn, ghế, giường, tủ, kệ.
- Một sản phẩm có thể có nhiều biến thể theo chất liệu, màu sắc hoặc kích thước.
- Mỗi biến thể có SKU, giá bán, tồn kho và trạng thái hoạt động riêng.
- SKU duy nhất trên toàn hệ thống.
- Giá và tồn kho không được âm. Tài liệu cho phép giá bằng 0; không tự đổi thành quy tắc giá bắt buộc lớn hơn 0.
- Sản phẩm ngừng kinh doanh không được đặt mua mới.
- Biến thể không hoạt động không được thêm mới vào giỏ.
- Không cho đặt vượt số lượng có thể bán.

Ví dụ gốc: Sofa Milano có biến thể Vải - Xám, SKU SOF-MIL-VAI-XAM, giá 8.000.000 VND và tồn 10; biến thể Da - Đen, SKU SOF-MIL-DA-DEN, giá 11.000.000 VND và tồn 5. Đây là dữ liệu minh họa, không phải danh mục bắt buộc.

## R-03 Kho

Nguồn: mục 3 và 5.5.

Hệ thống quản lý kho đơn giản theo SKU, tập trung vào nhập, xuất và lịch sử.

Phiếu nhập gồm mã phiếu, ngày nhập, người tạo, SKU hoặc biến thể, số lượng và ghi chú nếu có. Phiếu nhập tăng đúng tồn kho của SKU liên quan.

Phiếu xuất gồm mã phiếu, ngày xuất, người tạo, đơn hàng liên quan nếu có, SKU hoặc biến thể và số lượng. Khi đơn đã xác nhận và chuẩn bị giao, nhân viên lập phiếu xuất. Phiếu xuất giảm đúng tồn kho của SKU liên quan.

Không cho xuất vượt tồn hiện có hoặc làm tồn âm. Mỗi lần nhập và xuất phải lưu lịch sử đủ để kiểm tra lại loại giao dịch, thời gian, số lượng và tồn sau giao dịch.

Cần quản lý lượng hàng đang được giữ bởi đơn chờ thanh toán. Số lượng có thể bán phải phản ánh phần giữ này. Cách biểu diễn dữ liệu và cách chuyển giữ hàng thành xuất kho là đề xuất kỹ thuật tại WORKFLOWS.md.

## R-04 Giỏ hàng

Nguồn: mục 4.1.

- Mỗi dòng giỏ gắn với đúng variantId hoặc SKU.
- Khách chọn biến thể và số lượng.
- Hệ thống kiểm tra biến thể hoạt động và số lượng hợp lệ khi thêm vào giỏ.
- Giỏ hiển thị giá của đúng biến thể.
- Thêm vào giỏ chưa phải bước tạo đơn hoặc giữ hàng; bước giữ hàng trong tài liệu gốc nằm ở lúc tạo đơn.
- Backend phải kiểm tra lại dữ liệu tại checkout vì trạng thái, giá hoặc số lượng có thể đã thay đổi.

Chủ dự án đã xác nhận guest được dùng giỏ; giỏ CUSTOMER được lưu theo tài khoản để dùng lại sau khi đăng nhập trên thiết bị khác; khi guest đăng nhập CUSTOMER thì gộp guest cart với cart tài khoản, dòng cùng variant cộng số lượng; STAFF/ADMIN không được dùng cart. Nếu dòng merge vượt tồn khả dụng hoặc SKU/sản phẩm/category không còn khả dụng, giữ nguyên dòng và số lượng, đánh dấu rõ tình trạng/lý do; không tự bỏ hoặc giảm số lượng. **Quyết định chủ dự án ngày 2026-10-23:** khi thêm hoặc tăng số lượng, backend từ chối nếu tổng số lượng sau thao tác vượt lượng có thể bán hiện tại; thông báo phải nêu lượng khả dụng hiện tại, lượng đã có trong giỏ và lượng có thể thêm. Khi tồn giảm làm một dòng hiện có vượt lượng khả dụng, vẫn cho giảm số lượng hoặc xóa; không tự clamp. **Quyết định giao diện ngày 2026-10-23 về `/cart`:** cộng/trừ/nhập số chỉ sửa draft trên frontend; không gọi API ở click, Enter hoặc blur. Một nút “Cập nhật giỏ hàng” gửi một batch các dòng đã đổi; backend kiểm tra toàn bộ và cập nhật nguyên tử hoặc từ chối toàn bộ. Nút bị khóa khi không có thay đổi, có draft sai hoặc đang gửi. Hiện rõ “Có thay đổi chưa lưu” và tổng tiền vẫn là số lượng đã lưu. Thành công đồng bộ cart/tổng/header/drawer từ response backend. Lỗi giữ mọi draft và gắn lỗi tại dòng; conflict không tự ghi đè. Rời trang khi còn draft phải dùng chung cơ chế unsaved-navigation. Xóa một dòng không được xóa draft của các dòng khác. Quy tắc tồn không giữ/trừ tồn và không đổi quy tắc merge giữ nguyên dòng/số lượng. Khi sửa/xóa cart cạnh tranh với merge, kết quả theo thứ tự commit: mutation trước phải được merge đọc lại; merge trước làm mutation version/token cũ bị từ chối, không ghi đè hoặc làm sống lại cart. CUSTOMER xóa variant trước merge nhưng guest cart còn variant đó thì merge có thể thêm lại; guest xóa trước merge thì guest line bị loại trừ, trừ khi nó độc lập tồn tại trong CUSTOMER cart. Request mutation mang `expectedOwner`, `expectedCartId`, `expectedVersion` làm context preconditions (không phải quyền); server resolve cart từ session/token, và request được gửi dưới một tài khoản nhưng nhận sau account switch phải bị từ chối trước khi ghi. Guest token MERGED/EXPIRED/không còn document không được tái sử dụng; GET reset sang token độc lập và cart rỗng, mutation token cũ bị từ chối. Chủ dự án đã xác nhận guest inactivity đúng 30 ngày theo định nghĩa ở R-04; cấu hình mặc định giữ 30 ngày. Guest checkout vẫn chưa được chốt và nằm ngoài quyết định này; xem STATUS.md.

## R-05 Checkout và giá chính thức

Nguồn: mục 4.2; bổ sung D-04.

Backend kiểm tra người nhận, địa chỉ, trạng thái kinh doanh của sản phẩm, trạng thái biến thể và số lượng có thể bán. Backend lấy giá hiện tại từ MongoDB, lấy phí giao hàng theo tỉnh/thành và tính tổng tiền.

Frontend gửi lựa chọn như biến thể, số lượng và địa chỉ. Các giá trị đơn giá, phí giao hàng, tổng tiền do frontend gửi không phải nguồn quyết định số tiền phải trả.

Sau khi khách xác nhận, đơn lưu giá mua và phí giao hàng tại thời điểm tạo. Những lần đổi giá hoặc đổi bảng phí về sau không làm thay đổi đơn đã tạo.

Công thức đề xuất cho phạm vi hiện có:

- Tiền hàng = tổng của đơn giá biến thể nhân số lượng.
- Tổng phải trả = tiền hàng + phí giao hàng.

Tài liệu hiện tại chưa mô tả khuyến mãi hoặc thuế tách riêng. Không thêm phép giảm giá hoặc khoản thu khác như một yêu cầu đã chốt. Nếu chủ dự án bổ sung chúng, phải cập nhật công thức, cách tính backend và tiêu chí kiểm tra.

Nếu giá hoặc phí thay đổi giữa bước hiển thị và bước đặt, đề xuất yêu cầu khách xem tổng mới và xác nhận lại; không tạo khoản thanh toán theo tổng cũ mà không thông báo.

## R-06 Thanh toán

Nguồn: mục 5.1 đến 5.4.

Hai phương thức được xác nhận là MoMo và chuyển khoản ngân hàng. Trạng thái thanh toán tách khỏi trạng thái đơn.

| Trạng thái nguồn | Ý nghĩa |
|---|---|
| UNPAID | Chưa thực hiện thanh toán. |
| PENDING | Chờ xác nhận kết quả. |
| PAID | Đã xác minh thanh toán thành công. |
| FAILED | Thanh toán thất bại. |
| EXPIRED | Hết thời hạn thanh toán cho phép. |
| CANCELLED | Giao dịch thanh toán bị khách hủy. |

MoMo: backend tạo giao dịch gắn với đơn, nhận kết quả từ cổng thanh toán và xác minh trước khi ghi nhận. Frontend không được tự đánh dấu PAID.

Chuyển khoản ngân hàng: hiển thị tài khoản nhận, đúng số tiền và nội dung chuyển khoản theo mã đơn. Nhân viên hoặc quản trị viên được cấp quyền đối chiếu và xác nhận nhận đủ tiền.

Kết quả chưa rõ hoặc về chậm không được tự coi là FAILED. Khi hết hạn áp dụng R-07; nếu sau đó xác minh có tiền áp dụng R-08. Điều này làm rõ cách kết hợp mục 5.4 và 5.5 của tài liệu gốc.

Cách xử lý chuyển thiếu tiền, thừa tiền hoặc sai nội dung chưa được chốt. Không tự coi những trường hợp đó là thanh toán đủ và tự động xác nhận đơn.

## R-07 Hạn thanh toán và giữ hàng

Nguồn: mục 5.5; quyết định D-01.

- Thời hạn là 5 phút, áp dụng cho cả hai phương thức.
- Mốc bắt đầu là thời điểm tạo đơn.
- Khi tạo đơn, giữ số lượng tương ứng cho đúng SKU và đặt đơn ở PENDING_PAYMENT.
- Nếu thanh toán được xác nhận hợp lệ trong hạn và đơn còn đủ điều kiện, Payment thành PAID, Order thành CONFIRMED.
- Hết hạn mà chưa có kết quả thanh toán thành công được ghi nhận: đơn chuyển CANCELLED, thanh toán chờ chuyển EXPIRED và giải phóng lượng giữ.
- Đóng trình duyệt không làm thay đổi thời hạn hoặc dừng xử lý hết hạn.
- Khởi tạo lại thao tác thanh toán cho cùng đơn không được tự đặt lại hạn 5 phút.

Ví dụ gốc: còn 3 sản phẩm; A đặt 2 thì còn 1 có thể bán. Khi đơn của A hết hạn, 2 sản phẩm được giải phóng và số lượng có thể bán trở lại 3, nếu không có biến động khác.

Quy ước ranh giới đúng thời điểm hết hạn và cơ chế chống xử lý trùng là đề xuất kỹ thuật ở WORKFLOWS.md.

## R-08 Khoản tiền xác nhận sau khi hết hạn

Nguồn: quyết định D-02.

- Giữ đơn cũ ở CANCELLED.
- Ghi nhận đúng thực tế đã nhận tiền và liên kết với đơn, giao dịch tương ứng.
- Đưa khoản tiền vào quy trình đối soát và hoàn tiền thủ công.
- Không tự khôi phục đơn, giữ lại hàng lần nữa hoặc chuyển đơn sang giao hàng.
- Không ghi là đã hoàn tiền chỉ vì đã tạo một yêu cầu hoàn.
- Cần lưu người xử lý, số tiền, thời điểm và tham chiếu đối soát hoặc hoàn tiền.

Ví dụ đã làm rõ với chủ dự án: khách chuyển ở phút thứ 3, nhân viên xác nhận ở phút thứ 8 khi đơn đã hết hạn; đơn vẫn hủy và tiền được xử lý hoàn thủ công.

Refund case và trạng thái hoàn tiền là đề xuất mô hình hóa để thể hiện quyết định này, không phải các trạng thái Payment đã có sẵn trong tài liệu gốc.

## R-09 Hủy đơn theo yêu cầu khách

Nguồn: mục 6; quyết định D-03.

Khách chỉ được yêu cầu hủy khi chưa thanh toán. Backend phải kiểm tra quyền sở hữu đơn, trạng thái đơn và kết quả thanh toán tại thời điểm xử lý.

Nếu yêu cầu hủy hợp lệ, đơn chuyển CANCELLED và lượng giữ được giải phóng đúng một lần. Nếu đã ghi nhận thanh toán thành công, từ chối yêu cầu hủy của khách.

Nếu yêu cầu hủy và xác nhận thanh toán đến đồng thời, phải kiểm tra lại trạng thái trước khi hoàn tất cập nhật. Nếu tiền được xác minh sau khi thao tác hủy đã hoàn tất, hệ thống không được bỏ mất khoản tiền đó. Cách áp dụng quy trình đối soát tương tự R-08 cho trường hợp này được đề xuất trong WORKFLOWS.md.

D-03 quy định quyền yêu cầu hủy của CUSTOMER. Quyền hủy ngoại lệ của ADMIN/STAFF đối với đơn đã trả tiền chưa được xác định; không suy ra quyền này từ vai trò quản trị chung.

## R-10 Trạng thái đơn

Nguồn: mục 6.

| Trạng thái | Ý nghĩa |
|---|---|
| PENDING_PAYMENT | Đã tạo, đang chờ thanh toán. |
| CONFIRMED | Đã xác nhận sau khi đáp ứng điều kiện thanh toán. |
| PROCESSING | Nhân viên đang chuẩn bị hoặc xử lý. |
| SHIPPING | Đang giao. |
| COMPLETED | Đã hoàn tất. |
| CANCELLED | Đã hủy. |

Luồng thường: PENDING_PAYMENT → CONFIRMED → PROCESSING → SHIPPING → COMPLETED.

Đơn chờ có thể chuyển CANCELLED vì hết hạn hoặc vì khách hủy hợp lệ. Không chuyển trạng thái tùy ý; đặc biệt không đi thẳng từ PENDING_PAYMENT sang COMPLETED.

Cần ràng buộc xuất kho với đơn để tránh xuất trùng hoặc giao khi chưa xuất. Cách ràng buộc này là đề xuất kỹ thuật, không phải chức năng quản lý giao vận bên ngoài.

## R-11 Phí giao hàng

Nguồn: quyết định D-04.

Phí dựa trên tỉnh hoặc thành phố của địa chỉ giao hàng. Các mức tiền, danh sách nơi được giao và việc tính theo trọng lượng/kích thước chưa được cung cấp.

Đề xuất đơn giản cho phiên bản đầu: một mức phí VND cho mỗi tỉnh/thành, tính một lần cho mỗi đơn. Backend tra bằng mã địa bàn ổn định, không dùng chuỗi tên tự do làm khóa chính.

- Phí không âm; 0 chỉ có nghĩa miễn phí khi được cấu hình rõ ràng.
- Thiếu bản ghi phí khác với phí bằng 0.
- Nếu chưa xác định được phí, đề xuất chặn tạo đơn và thông báo rõ cho khách; không tự mặc định miễn phí.
- Lưu mã và tên tỉnh/thành cùng mức phí vào đơn.
- Thay bảng phí không sửa phí của đơn đã tạo.

Danh mục địa bàn thực tế phải được kiểm tra theo nguồn hiện hành khi triển khai. Bộ tài liệu này không tự cung cấp danh sách tỉnh/thành hoặc mức phí thực tế.

## R-12 Thống kê và giới hạn phạm vi

Nguồn: mục 1 và 7.

ADMIN xem thông tin thống kê cơ bản. Những chỉ số cụ thể và cách tính doanh thu khi có tiền chờ hoàn chưa được chốt.

Các chức năng như COD, mã giảm giá, đánh giá sản phẩm, đặt nội thất theo yêu cầu, yêu cầu báo giá, nhiều kho hoặc tích hợp đơn vị vận chuyển chưa nằm trong phạm vi đã xác nhận của tài liệu hiện tại. Không tự đưa chúng vào kế hoạch như yêu cầu bắt buộc.
