# Bối cảnh dự án website bán nội thất

## Bổ sung catalog Nhà Xinh local — 2026-11-19

- Theo yêu cầu trực tiếp của chủ dự án, 30 sản phẩm Nhà Xinh đã nhập được phép hiển thị trên storefront local từ các URL ảnh nguồn Nhà Xinh đã thu thập; gắn nguồn trong alt text và giữ URL nguồn trong `docs/catalog-refresh-2026-11/products.json`. Dùng URL HTTPS công khai trực tiếp, không tải ảnh qua cách né hạn chế truy cập. Đây là phạm vi demo local, không xác nhận quyền ảnh cho production. Ba trang nguồn chỉ cung cấp một URL ảnh sản phẩm khác nhau trong tập đã thu thập; không nhân bản ảnh hoặc dùng ảnh mẫu khác để đủ số lượng.
- Hiển thị catalog không phụ thuộc tồn. Public catalog trả trạng thái khả dụng theo biến thể nhưng không trả số lượng; tồn chưa được ghi nhận sẽ hiện là chưa xác nhận và không có thao tác thêm giỏ. `OUT_OF_STOCK` vẫn xem được, nhưng không thể mua. Add-to-cart và checkout tiếp tục xác minh tồn ở backend; không tạo tồn để mở danh mục.

## Phạm vi checkout mới — 2026-11-13, COD + MoMo Sandbox

Theo chỉ dẫn mới nhất của chủ dự án, checkout mới chỉ dùng COD và MoMo Sandbox `captureWallet`; VNPAY không còn là lựa chọn thanh toán mới. Giữ nguyên dữ liệu giao dịch VNPAY đã lưu và khả năng tra cứu, đối soát, hoàn thủ công; không xóa lịch sử hoặc diễn giải lại payment cũ như MoMo. COD xác nhận đơn/giữ hàng khi đặt, không có deadline online; xác nhận giao thành công và thu đủ tiền là một thao tác nguyên tử. MoMo dùng xác minh IPN tại backend, không tin browser Return URL. Refund COD/MoMo do ADMIN chuyển ngoài hệ thống rồi ghi nhận; không gọi API refund MoMo.

**Quyết định chủ dự án — 2026-11-13, MoMo settlement time:** chỉ IPN hợp lệ (đã xác minh chữ ký và binding) được server nhận strict trước `paymentDueAt` và xác minh xong strict trước `verificationEndsAt` mới được tự động xác nhận PAID. `receivedAt` là server ingress time của IPN, chụp trước parse/session; provider `responseTime` chỉ audit. IPN đến tại/sau payment cutoff hoặc verify tại/sau grace đi đối soát; không settlement. Browser Return và status query chỉ hiển thị/recovery, không quyết định PAID.

Chủ dự án thay phạm vi trả toàn đơn ban đầu bằng trả theo dòng/số lượng hoặc toàn bộ: thời hạn gửi 168 giờ từ giao thành công, bao gồm đúng mốc 168 giờ; lý do đủ điều kiện, yêu cầu ảnh hoặc giải thích, ADMIN duyệt từng dòng, nhận/kiểm tra hàng trước hoàn, chỉ nhập tồn bán được qua nghiệp vụ kho. Hoàn theo snapshot đã trả, giới hạn lũy kế theo từng dòng/phí giao và số đã thu; toàn đơn lỗi cửa hàng hoàn phí giao, kể cả trả hết qua nhiều yêu cầu hợp lệ; một phần mặc định không hoàn phí giao trừ điều chỉnh có lý do. Chỉ một yêu cầu đang hoạt động trên mỗi đơn; từ chối không mất quyền gửi lại trong hạn. Ảnh tải lên local ngoài Git, có kiểm tra/phân quyền.

**Bổ sung quyết định chủ dự án — 2026-11-19, tách xử lý hàng trả khỏi tài chính:** CUSTOMER chỉ được yêu cầu lượng còn đủ điều kiện theo từng dòng: lượng đã giao trừ lượng đã chấp nhận trên các yêu cầu hoàn tất và lượng đang giữ trên yêu cầu hoạt động, không đếm lặp. Xử lý hàng vật lý là nghiệp vụ Kho độc lập với phê duyệt/hoàn tiền; ADMIN/STAFF ghi lượng thực nhận, bán lại được, không bán lại được và ghi chú. Chỉ hàng bán lại được làm tăng tồn; toàn bộ không bán lại vẫn lưu kết quả xử lý nhưng không lập phiếu nhập rỗng. Hàng không bán lại được không chặn hoàn tiền. Giữ phiếu nhập/movement lịch sử, loại phần đã nhập cũ khỏi hạn mức xử lý mới, và chống xử lý trùng/cạnh tranh bằng giao dịch nguyên tử. CUSTOMER order summary tách tiền đã thu khỏi cần hoàn/đã hoàn/còn phải hoàn; RefundCase và ReturnRefundObligation được tổng hợp theo liên kết/event identity để tránh đếm đôi; ledger thiếu hoặc mơ hồ không hiển thị thành 0.

**Owner clarification — 2026-11-19, ghi nhận hoàn tiền:** ADMIN chọn phương thức hoàn độc lập với phương thức thanh toán gốc: Chuyển khoản hoặc Tiền mặt, không chọn sẵn. Chuyển khoản yêu cầu mã giao dịch ngân hàng; tiền mặt do server cấp mã phiếu duy nhất. Cả hai bắt buộc 1–5 ảnh chứng từ riêng tư (JPEG/PNG/WebP, tối đa 5 MiB/ảnh), số tiền, ghi chú tùy chọn và xác nhận đã thực tế hoàn tiền. Form chỉ ghi nhận khoản đã hoàn bên ngoài ứng dụng, không tự chuyển tiền. Ảnh staging chưa gắn tự dọn sau 24 giờ; ảnh đã gắn immutable. ADMIN được xem chứng từ staging do mình tải và chứng từ đã gắn; CUSTOMER chỉ xem chứng từ đã gắn với khoản hoàn thuộc đơn mình; STAFF/khách khác bị từ chối. Giữ nguyên cap/transaction/idempotency, demo lock, attempt VNPAY UNKNOWN/PENDING/SUBMITTING hold và không gọi API refund MoMo/VNPAY.

**Quyết định chủ dự án — 2026-11-06:** ảnh sản phẩm cũng được chọn từ file thay vì yêu cầu ADMIN nhập URL. Backend kiểm tra ảnh, chỉ ADMIN được tải lên; file lưu trong thư mục local ngoài Git và được phục vụ công khai cho storefront. Đây là nghiệp vụ riêng với ảnh minh chứng trả hàng; gỡ ảnh khỏi sản phẩm không xóa file đã lưu.

**Quyết định chủ dự án — 2026-11-06:** CUSTOMER có thể dùng địa chỉ giao hàng đã lưu làm mặc định ở checkout. Checkout tự điền địa chỉ mặc định của chính CUSTOMER, cho sửa địa chỉ của đơn hiện tại và chỉ cập nhật mặc định nếu khách chủ động chọn “Lưu địa chỉ này làm mặc định cho lần mua sau”. Chỉ lưu sau khi tạo đơn thành công; lỗi lưu địa chỉ không làm đơn hàng thất bại. Địa chỉ trên order vẫn là snapshot tại thời điểm đặt; không đưa địa chỉ vào Web Storage.

**Bổ sung quyết định — 2026-11-06:** CUSTOMER quản lý một địa chỉ giao hàng mặc định tại `/account`, gồm email chỉ đọc từ hồ sơ, tên người nhận, số điện thoại, tỉnh/thành, phường/xã và địa chỉ cụ thể. Checkout nạp lại địa chỉ này; khi tạo quote/order, backend yêu cầu phường/xã thuộc tỉnh/thành đã chọn và lưu mã/tên phường/xã vào snapshot order. Danh mục phường/xã dùng bản cộng đồng MIT `thanglequoc/vietnamese-provinces-database` release `v5.2.0` do chủ dự án cung cấp; đây không phải nguồn chính thức. Mã/tên tỉnh/thành và phí vẫn lấy từ catalogue/database hiện hành của dự án, không đổi rate khi tích hợp danh mục phường/xã.

**Quyết định chủ dự án — 2026-11-06, đổi mật khẩu:** CUSTOMER và STAFF đổi mật khẩu của chính mình từ dialog trên `/account`; yêu cầu mật khẩu hiện tại, mật khẩu mới và xác nhận ở giao diện. Backend xác thực mật khẩu hiện tại, cập nhật Argon2id hash và tăng `authVersion` nguyên tử. Giữ phiên hiện tại bằng cách cập nhật version của phiên đó; các phiên khác bị vô hiệu hóa ở request bảo vệ kế tiếp. Không thêm email, quên mật khẩu hoặc khôi phục mật khẩu.

**Cập nhật dữ liệu demo — 2026-11-06:** theo xác nhận của chủ dự án, 18 sản phẩm trong `furniture_dev` dùng ảnh tham khảo có nguồn từ Nhà Xinh; ảnh đã được lưu ngoài repository tại `C:\Users\Acer\AppData\Local\Webselling\ProductImages` và catalog tham chiếu qua API ảnh cục bộ. Ứng dụng không tải ảnh từ Nhà Xinh khi hiển thị catalog. Ảnh có thể không khớp chính xác tên/mẫu sản phẩm; đây là dữ liệu demo, không phải quyết định dùng nguồn ảnh này cho production. Quyền sử dụng được ghi nhận theo xác nhận của chủ dự án, chưa được thẩm định độc lập.

Các quyết định trước ở dưới là lịch sử; D-03 và D-06 đối với order **mới** được thay đổi trong phạm vi COD và yêu cầu hủy/hoàn đã trả như trên. D-02 VNPAY history tiếp tục dùng server-received IPN theo decision 2026-11-12. Owner decision 2026-11-13 áp dụng cho MoMo Sandbox mới: dùng server ingress time của valid IPN, không dùng provider responseTime làm cutoff; strict `receivedAt < paymentDueAt` và `verifiedAt < verificationEndsAt`. VNPAY cũ tiếp tục đọc/đối soát theo record và contract đã lưu. Bản thiết kế và trạng thái implementation tại `specs/008-payment-integration/plan.md` và `docs/STATUS.md`; không coi mục tiêu là code đã hoàn tất.

Cập nhật ngày 2 tháng 11 năm 2026.

Dự án là website bán nội thất phục vụ đồ án và portfolio xin việc. Chủ dự án dùng OpenCode với mô hình GPT để hỗ trợ phát triển. Mục tiêu là có mã nguồn mà người làm đồ án hiểu, kiểm tra và giải thích được.

## Nguồn yêu cầu

- Tài liệu do chủ dự án cung cấp: TLCN_NghiepVu.docx, gồm 8 mục nghiệp vụ.
- Các câu trả lời bổ sung của chủ dự án trong cuộc trao đổi ngày 12 tháng 10 năm 2026.
- Các đề xuất thiết kế trong WORKFLOWS.md được ghi nhãn riêng; chúng không phải nội dung nguyên văn của tài liệu nguồn.

## Công nghệ và phạm vi đã xác nhận

- ReactJS, NodeJS, MongoDB.
- Ba vai trò: CUSTOMER, STAFF, ADMIN.
- Sản phẩm nội thất có biến thể; SKU duy nhất trên toàn hệ thống.
- Giá bán và tồn kho theo biến thể.
- Nhập kho, xuất kho và lịch sử biến động kho.
- Giỏ hàng, checkout, đơn hàng, thanh toán, phân quyền và thống kê cơ bản.
- Hai phương thức thanh toán: MoMo và chuyển khoản ngân hàng.
- Chuyển khoản ngân hàng có thể được nhân viên hoặc quản trị viên xác nhận thủ công theo quyền được cấp.
- Backend kiểm tra dữ liệu, lấy giá chính thức và tính tổng tiền.

## Quyết định bổ sung đã được chủ dự án chốt

| Mã | Quyết định |
|---|---|
| D-01 | `paymentDueAt = createdAt + 15 phút` là hạn khách hoàn tất thanh toán. `verificationEndsAt = paymentDueAt + 5 phút` là mốc kết thúc cố định để hệ thống xác minh; grace luôn đúng 5 phút, không cấu hình theo order. Lưu cả hai deadline khi tạo order; thay đổi cấu hình tương lai không tính lại deadline đã lưu. Trong grace vẫn giữ hàng; từ paymentDueAt không tạo charge attempt/retry/đổi phương thức. Hai mốc không được gia hạn bởi retry/reload/restart/handoff lỗi. Tại `now >= verificationEndsAt`, order chưa xác nhận phải hủy và giải phóng giữ đúng một lần; order đã xác nhận hợp lệ không bị expiry worker hủy. |
| D-02 | Mặc định chỉ xác nhận order nếu order còn hợp lệ/chưa hủy, receipt đáp ứng matching/reconciliation, thời điểm tiền nhận đáng tin `< paymentDueAt`, quyết định xác minh `< verificationEndsAt`, reservation hợp lệ và các cập nhật nguyên tử. Tiền từ paymentDueAt trở đi không tự xác nhận. VNPAY history dùng server-receivedAt của signed IPN theo owner decision 2026-11-12. Owner decision MoMo mới 2026-11-13: dùng server ingress time của valid signed+matching IPN, không dùng provider responseTime; strict `receivedAt < paymentDueAt`, `verifiedAt < verificationEndsAt`. Browser Return/query không settlement. Provider/method legacy giữ policy ứng với record. |
| D-03 | Khách hàng chỉ được yêu cầu hủy khi chưa thanh toán. Payment attempt `PENDING`/`UNKNOWN` chưa phải thanh toán đã xác nhận và không tự chặn yêu cầu hủy: CUSTOMER được hủy khi chưa có settlement PAID commit. Cancellation và verification phải cạnh tranh bằng trạng thái có điều kiện; nếu hủy thắng, giải phóng giữ đúng một lần, order giữ CANCELLED và receipt được xác minh sau đó vào ADMIN đối soát/hoàn theo D-02, không mở lại/giữ hàng. Nếu PAID thắng trước thì từ chối hủy. |
| D-04 | Phí giao hàng tính theo tỉnh hoặc thành phố. Chưa có bảng mức phí cụ thể. |
| D-05 | Phí giao hàng gồm phí nền theo tỉnh/thành, cộng đúng một lần mỗi đơn, và phụ phí mỗi đơn vị theo nhóm vận chuyển của từng SKU, nhân với số lượng từng dòng. Phụ phí nhóm dùng chung giữa các tỉnh/thành; không bổ sung cách tính theo trọng lượng/khoảng cách, miễn phí theo ngưỡng, fee cap, chia kiện, nhiều kho hoặc carrier integration. |
| D-06 | Chỉ order đủ điều kiện ở PROCESSING, có xác nhận thanh toán hợp lệ và mọi reservation ALLOCATED mới được ADMIN chuyển SHIPPING. Trong cùng transaction tạo/ghi sổ phiếu xuất liên kết toàn đơn, consume reservation, giảm `onHand`/`reserved` cùng quantity từng dòng, ghi movement và đổi status đúng một lần; lỗi một dòng rollback toàn bộ. Retry SHIPPING đã commit không xuất lần hai. Hai deadline D-01 chỉ áp dụng khi order chưa được xác nhận thanh toán hợp lệ; không tự đảo tồn nếu giao thất bại. |

## Quyết định riêng cho feature `008-payment-integration`

Các quyết định PD-01–PD-05 được chủ dự án chốt ngày 2 tháng 11 năm 2026; PD-06 được chấp thuận ngày 3 tháng 11 năm 2026. Đây là quyết định payment-specific, không thay đổi D-01–D-06.

| Mã | Quyết định |
|---|---|
| 008-PD-01 | MoMo dùng sandbox trước; tích hợp production không thuộc feature 008. |
| 008-PD-02 | Chỉ ADMIN được xác nhận chuyển khoản, tạo/xử lý hồ sơ đối soát-hoàn và xác nhận tiền hoàn đã thực sự chuyển. |
| 008-PD-03 | Chỉ một giao dịch từ bank feed đáng tin cậy, có memo/mã đơn khớp và số tiền chính xác mới được tự xác nhận. Thiếu/thừa tiền, sai/thiếu memo hoặc nhiều khoản cho cùng order không tự PAID và phải được ADMIN đối soát. |
| 008-PD-04 | Retry chỉ cùng phương thức, không đổi phương thức trên cùng order; charge attempt mới chỉ được bắt đầu trước paymentDueAt và sau khi thất bại trước được xác minh dứt điểm. Kết quả chưa rõ chặn charge retry mới. Retry không gia hạn paymentDueAt hoặc verificationEndsAt. Từ paymentDueAt trở đi chỉ query/nhận callback/feed/đối soát, không thu tiền mới. |
| 008-PD-05 | Với receipt ngoại lệ, ADMIN có thể cộng thủ công các receipt riêng đã xác minh và có paidAt/receivedAt đáng tin cậy `< paymentDueAt`; tổng tiền có thể được xác nhận trước `verificationEndsAt`. Nếu tổng bằng amount due thì ADMIN xác nhận PAID. Nếu tổng lớn hơn, ADMIN có thể xác nhận order đã thanh toán và theo dõi hoàn thủ công phần dư; chỉ xác nhận hoàn sau khi tiền thực sự chuyển. Không cộng receipt đến tại/sau paymentDueAt vào amount dùng để xác nhận order. PD-05 không thay auto-match PD-03 hoặc D-01–D-06. |
| 008-PD-06 | Cho phép local payment simulator cho demo/test local, mặc định tắt và chỉ bật rõ ràng qua server config. Provider/method ID `LOCAL_SIMULATOR` riêng, không giả danh MoMo/bank, không gọi provider/ngân hàng, không gửi thông báo ngoài và không di chuyển tiền. Phạm vi database runtime ban đầu là local `furniture_payment_demo` (hoặc guarded `_test` trong test), được mở rộng bởi PD-08; production vẫn từ chối. Simulator dùng lại order/payment/event/dedup/settlement/reconciliation/refund services, không tự ghi PAID hay sửa tồn. Demo seed chỉ chạy thủ công và idempotent trên database demo riêng; phí/nhóm mẫu phải hiển thị rõ là demo, không phải phí kinh doanh đã duyệt. |
| 008-PD-07 | Chấp thuận triển khai hành trình simulator cho CUSTOMER trong database local `furniture_payment_demo`, không giới hạn ở integration-test harness như cách triển khai trước đó. Điều này chỉ nới giới hạn môi trường cho LOCAL_SIMULATOR; PD-06 production/wrong-database guard, default-off, provider identity, no-network/no-money and demo markers remain unchanged. MoMo sandbox/bank feed are not replaced or marked complete. |
| 008-PD-08 | Chủ dự án chấp thuận LOCAL_SIMULATOR trên `furniture_dev` local khi `NODE_ENV=development`, bật cờ tường minh và MongoDB loopback `rs0`. Giữ default-off, từ chối production/host hoặc database ngoài phạm vi, provider ID riêng, nhãn mô phỏng và toàn bộ quy tắc thanh toán/kho. Không mở MoMo/bank; demo seed riêng vẫn chỉ dùng database demo/test được guard. |

**Cập nhật phạm vi checkout — 2026-11-13:** MoMo Sandbox `captureWallet` thay VNPAY cho checkout mới. VNPAY checkout URL/IPN mới bị tắt; giữ VNPAY payment/event/attempt history, admin lookup, đối soát và manual refund cần thiết. CUSTOMER hủy/trả MoMo theo workflow hiện có. MoMo và COD refund mới đều manual-only: ADMIN chuyển bên ngoài rồi ghi mã giao dịch và bằng chứng thành công; không gọi MoMo refund API. Lịch sử VNPAY UNKNOWN/PENDING/SUBMITTING tiếp tục giữ hạn mức theo quyết định cũ.

**Quyết định chủ dự án — 2026-11-12, refund feature 008 (giữ nguyên):** mọi khoản hoàn mới COD/VNPAY do ADMIN thực hiện bên ngoài hệ thống rồi ghi nhận trong ứng dụng; chỉ xác nhận đã hoàn sau khi có mã giao dịch và bằng chứng thành công. Gỡ thao tác gửi refund VNPAY mới ở UI/backend; không có API refund MoMo. Giữ lịch sử attempt/event VNPAY cũ. Attempt UNKNOWN/PENDING/SUBMITTING cũ vẫn giữ hạn mức và chặn manual refund đến khi kết quả được xác minh; không force-release hoặc ghi đè.

**Bổ sung D-02 do chủ dự án chốt — 2026-11-12, chỉ VNPAY sandbox history:** đối với IPN VNPAY đã xác minh, thời điểm server nhận được lưu làm `receivedAt`; chỉ IPN strict trước `paymentDueAt` và verified strict trước `verificationEndsAt` mới có thể settlement. Quy tắc này áp dụng cho giao dịch VNPAY đã tồn tại, không cho phép tạo checkout VNPAY mới và không thay nguồn timestamp MoMo.

**Quyết định chủ dự án — 2026-11-12, refund feature 008:** VNPAY Sandbox chỉ dùng để thanh toán. Mọi khoản hoàn mới COD/VNPAY do ADMIN thực hiện bên ngoài hệ thống rồi ghi nhận trong ứng dụng; chỉ xác nhận đã hoàn sau khi có mã giao dịch và bằng chứng thành công. Gỡ thao tác gửi refund VNPAY mới ở UI và chặn backend, giữ lịch sử attempt/event cũ. Attempt UNKNOWN/PENDING/SUBMITTING cũ vẫn giữ hạn mức và chặn manual refund đến khi kết quả được xác minh; không force-release hoặc ghi đè. COD cũng yêu cầu mã giao dịch và bằng chứng thành công trong thao tác ghi nhận manual.

## Điểm cần phân biệt

- Trạng thái đơn, kết quả thu tiền và tiến độ hoàn tiền là những thông tin khác nhau.
- Đơn hủy vẫn có thể liên quan đến khoản tiền thực tế đã nhận và cần hoàn.
- Giữ hàng làm giảm số lượng có thể bán; phiếu xuất làm giảm lượng hàng thực tế.
- Phí giao hàng phải được backend lấy từ bảng phí và lưu vào đơn tại thời điểm tạo.

## Tài liệu cần đọc theo tác vụ

- REQUIREMENTS.md: yêu cầu nghiệp vụ và nguồn của từng nhóm yêu cầu.
- WORKFLOWS.md: luồng xử lý, ngoại lệ và các đề xuất thiết kế.
- ACCEPTANCE.md: tình huống dùng để kiểm tra kết quả.
- STATUS.md: trạng thái thực tế, các lựa chọn còn mở và trình tự làm việc.
- START_PROMPT.md: lời nhắc để bắt đầu với OpenCode.

Mã ứng dụng đã được triển khai cho các feature được liệt kê trong `docs/STATUS.md`. Feature 007 hoàn tất trong ranh giới đã chốt: quote/review, order/reservation nội bộ, order reads/cancel/expiry, Admin fulfillment/shipping groups/rates và Decision 19 parser/importer đều có implementation/test. Catalogue Decision 19 chính thức gồm 34 tỉnh/thành đã được import vào `furniture_dev`; Cần Thơ có phí và nhóm mẫu được chủ dự án chấp thuận, gắn marker demo, chưa phải mức phí kinh doanh. Feature 008 có payment/reconciliation/refund services và local simulator theo PD-06–PD-08. Demo seed vẫn chỉ chạy thủ công trên loopback `furniture_payment_demo`/guarded test. Các hành trình mô phỏng local không phải MoMo/bank evidence, sandbox hoặc tiền thật. Production và provider gates vẫn đóng; xem `docs/STATUS.md` và feature `tasks.md` để biết task/evidence chính xác.
