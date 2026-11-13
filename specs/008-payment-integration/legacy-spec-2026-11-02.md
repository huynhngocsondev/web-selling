# Historical specification: Tích hợp thanh toán và hoàn tiền (trước phạm vi mới)

**Lịch sử:** tài liệu này được lưu nguyên để bảo toàn bằng chứng và thay đổi trước đó. Phạm vi có hiệu lực là `spec.md`; các yêu cầu cũ về checkout mới không còn hiệu lực, nhưng dữ liệu/giao dịch legacy phải tiếp tục được xử lý cần thiết.

> **Cập nhật phạm vi 2026-11-05:** các yêu cầu checkout mới COD/VNPAY sandbox và trả hàng theo dòng/số lượng tại [`cod-vnpay-returns-plan.md`](./cod-vnpay-returns-plan.md) có ưu tiên đối với những nội dung MoMo/chuyển khoản/LOCAL_SIMULATOR, hủy sau PAID, COD và trả toàn đơn mâu thuẫn trong spec lịch sử bên dưới. Chỉ dẫn này không tuyên bố implementation đã hoàn thành; xem `docs/STATUS.md`. Lịch sử và nghiệp vụ cần thiết cho giao dịch cũ phải được giữ.

**Feature Branch**: `008-payment-integration`

**Created**: 2026-11-02

**Status**: Ready for tasks

**Input**: User description: "CUSTOMER xác nhận quote và tạo order qua luồng công khai; thanh toán MoMo sandbox hoặc chuyển khoản qua bank feed; backend xác minh tiền, không tin redirect; xử lý idempotency, retry/callback và race với hủy/hết hạn; đối soát/hoàn tiền; UI xuyên suốt từ cart tới trạng thái order/payment. Giữ D-01–D-06 và tái sử dụng order/reservation service 007."

## Nguồn và quyết định đã xác nhận

- Nguồn yêu cầu: `docs/REQUIREMENTS.md` R-01, R-05–R-10 và `TLCN_NghiepVu.docx`; các luồng kỹ thuật hiện có trong `docs/WORKFLOWS.md` được coi là đề xuất nếu không được nêu lại ở đây.
- Giữ D-03–D-06. Chủ dự án cập nhật D-01/D-02 ngày 2026-11-02: order mới 008 dùng `paymentDueAt = createdAt + 15 phút`; `verificationEndsAt = paymentDueAt + 5 phút` chính xác. Grace luôn 5 phút, không cấu hình theo order; persist hai timestamp khi tạo order, không tính lại theo config tương lai. Trong grace vẫn giữ hàng; từ paymentDueAt không bắt đầu charge/retry/đổi phương thức; receipt chỉ đủ điều kiện nếu trustworthy `paidAt/receivedAt < paymentDueAt` và xác minh hoàn tất `verifiedAt < verificationEndsAt`, cùng các điều kiện matching/order/reservation nguyên tử. Order chưa xác nhận tại `now >= verificationEndsAt` hủy/release đúng một lần; tiền từ paymentDueAt trở đi hoặc xác minh sau khi order hủy/hết grace vào ADMIN reconciliation/refund, không reopen/re-reserve. Legacy 007 orders giữ deadline/reservation policy đã lưu; không tính thêm grace hoặc tự gia hạn. Checkout chỉ CUSTOMER đăng nhập và toàn bộ cart theo quyết định 007 Q-05.
- Quyết định feature 008 do chủ dự án xác nhận ngày 2026-11-02:
  1. MoMo dùng **sandbox trước**; không đưa production payment vào phạm vi này.
  2. Chỉ ADMIN được xác nhận chuyển khoản, tạo/xử lý hồ sơ đối soát-hoàn và xác nhận tiền hoàn đã thực sự chuyển.
  3. Chuyển khoản chỉ được tự xác nhận khi có đúng **một** giao dịch từ bank feed đáng tin cậy, nội dung/mã đơn khớp và số tiền khớp chính xác số phải trả. Thiếu/thừa tiền, sai/thiếu nội dung hoặc nhiều giao dịch cho một order không tự chuyển PAID; đưa ADMIN đối soát.
  4. Chỉ retry cùng phương thức, không đổi phương thức trên cùng order. Retry charge tiếp theo chỉ sau khi thất bại trước đó được xác minh dứt điểm; kết quả chưa rõ thì chưa retry.
   5. Với giao dịch cần đối soát, ADMIN được cộng thủ công các receipt đã xác minh chỉ khi mỗi khoản có trustworthy `paidAt`/`receivedAt < paymentDueAt`; có thể xác nhận PAID khi tổng bằng hoặc vượt số phải trả trước `verificationEndsAt`. Nếu tổng lớn hơn số phải trả, theo dõi hoàn thủ công phần dư; receipt nhận tại/sau paymentDueAt không được cộng.
- Chủ dự án chấp thuận ngày 2026-11-03 phạm vi local payment simulator theo 008-PD-06. Ngày 2026-11-03, PD-07 chấp thuận triển khai hành trình CUSTOMER trong local demo database `furniture_payment_demo`, không chỉ trong integration-test harness như implementation trước đó. Ngoại lệ này chỉ mở thêm đúng môi trường local demo; default-off, provider/method ID `LOCAL_SIMULATOR`, production/wrong-database guard, no-network/no-money và demo markers của PD-06 vẫn giữ nguyên. Không giả danh MoMo/bank, không tạo bằng chứng provider và không tự ghi PAID/stock. Simulator dùng lại order/payment/event/dedup/settlement/reconciliation/refund services, giữ nguyên D-01–D-03. PD-06/PD-07 không đóng G-MOMO-01, G-BANK-01, G-TEST-01 hoặc cấp quyền cấu hình phí kinh doanh.
- **008-PD-08, 2026-11-05:** chủ dự án cho phép hành trình CUSTOMER simulator trên `furniture_dev` loopback `rs0` khi `NODE_ENV=development` và bật cờ tường minh. Điều này thay thế giới hạn môi trường của PD-06/PD-07 đối với runtime; guard production/remote/database khác, default-off, nhãn và các dịch vụ dùng chung giữ nguyên. Seed demo vẫn chỉ được phép trên `furniture_payment_demo` hoặc guarded `_test`.
- Nhà cung cấp bank feed cụ thể chưa được chọn. Spec yêu cầu nguồn feed đáng tin cậy; việc chọn/kiểm chứng nhà cung cấp, giao thức và khả năng xác minh là research ở bước plan, không phải quyết định nghiệp vụ mặc định.

## Clarifications

### Session 2026-11-02

- Q: Với khoản chuyển thiếu, nhiều khoản cộng lại, hoặc khoản thừa đã được ADMIN đối soát, ADMIN được phép xác nhận PAID trong điều kiện nào và có được theo dõi hoàn một phần khoản dư không? → A: ADMIN được cộng thủ công các giao dịch đã xác minh chỉ khi `receivedAt < paymentDueAt`, và phải quyết định trước `verificationEndsAt`; nếu nhận thừa, ADMIN có thể xác nhận order đã thanh toán và theo dõi hoàn thủ công phần dư. Auto-match vẫn chỉ áp dụng một giao dịch exact-match.

### D-03 clarification — Session 2026-11-02

- Q: CUSTOMER có thể hủy khi attempt `PENDING`/`UNKNOWN` chưa? → A: Có, nếu chưa có settlement PAID commit. Cancellation và verification cạnh tranh bằng state có điều kiện; nếu cancellation thắng, release giữ đúng một lần, Order giữ CANCELLED, receipt được xác minh sau đó vào ADMIN reconciliation/refund và không reopen/re-reserve. Nếu PAID thắng trước, từ chối hủy.

## User Scenarios & Testing

### User Story 1 - CUSTOMER checkout và tạo đơn sau khi xác nhận báo giá (Priority: P1)

CUSTOMER đăng nhập, rà soát toàn bộ cart, nhập địa chỉ nhận hàng, xem quote do hệ thống tính và xác nhận rõ ràng. Sau khi chọn một phương thức đang được cấu hình, khách tạo một order và nhận đúng handoff/thông tin thanh toán. Giỏ hàng không bị xóa và không có order/hold thành công giả nếu thiếu phí giao hàng, cấu hình phương thức hoặc bước xác nhận quote không còn mới.

**Why this priority**: Đây là hành trình mua hàng đầu tiên có thể dùng thật, nối quote/review hiện có với order/reservation 007 và thanh toán.

**Independent Test**: Trên dữ liệu thử riêng, đi từ CUSTOMER cart qua quote, xác nhận và handoff; thử đồng thời cart/quote cũ, rate thiếu, cấu hình thanh toán thiếu và retry cùng idempotency key. Đối chiếu order/reservation/cart với kết quả hiển thị.

**Acceptance Scenarios**:

1. **Given** CUSTOMER có cart đầy đủ và quote còn mới, **When** xác nhận quote và chọn MoMo đang cấu hình, **Then** một order được tạo theo snapshot backend và handoff sandbox được cung cấp; `paymentDueAt` là 15 phút từ lúc tạo, `verificationEndsAt = paymentDueAt + 5 phút` chính xác.
2. **Given** CUSTOMER chọn chuyển khoản khi bank feed và hướng dẫn nhận tiền đã sẵn sàng, **When** xác nhận quote, **Then** một order được tạo với số tiền và nội dung chuyển khoản lấy từ order/backend, không lấy amount/memo có thẩm quyền từ frontend.
3. **Given** giá, cart, tồn, phí nền hoặc phụ phí nhóm đổi từ lần quote, **When** CUSTOMER xác nhận quote cũ, **Then** không tạo order/hold; trả breakdown mới và yêu cầu xem, xác nhận lại.
4. **Given** locality chưa có phí nền/không phục vụ, SKU thiếu nhóm phí hoặc phương thức thanh toán không có cấu hình cần thiết, **When** CUSTOMER bắt đầu đặt hàng, **Then** hiển thị rõ cấu hình còn thiếu, không báo đặt hàng/thanh toán thành công và không để cart/order/reservation ở trạng thái ghi dở.
5. **Given** cùng thao tác tạo order được gửi lại với cùng khóa và cùng nội dung, **When** backend xử lý retry, **Then** khách nhận cùng kết quả order/handoff hoặc trạng thái hiện tại, không tạo thêm order/hold.

---

### User Story 2 - Thanh toán MoMo và xác minh kết quả (Priority: P1)

CUSTOMER tiếp tục tới MoMo sandbox. Hệ thống ghi nhận kết quả dựa trên xác minh phía backend; trang quay về chỉ giúp khách xem tiến độ, không tự quyết định đã thanh toán.

**Why this priority**: Bảo đảm order chỉ được xác nhận theo bằng chứng thanh toán đáng tin cậy và cho phép kiểm chứng luồng MoMo trước production.

**Independent Test**: Dùng môi trường sandbox và provider test transactions, kiểm tra handoff, redirect bị sửa, callback hợp lệ/sai/lặp, truy vấn trạng thái và giao dịch hết hạn; không coi mock hoặc fixture là giao dịch thật.

**Acceptance Scenarios**:

1. **Given** receipt MoMo có trustworthy `paidAt/receivedAt < paymentDueAt` và backend xác minh tại `verifiedAt < verificationEndsAt`, **When** order/reservations còn hợp lệ và matching đạt, **Then** payment được ghi nhận PAID, order chuyển CONFIRMED và reservations chuyển sang ALLOCATED đúng một lần.
2. **Given** browser redirect báo thành công nhưng backend chưa xác minh, **When** CUSTOMER mở trang kết quả, **Then** UI hiển thị đang chờ xác minh chứ không PAID/CONFIRMED.
3. **Given** callback thiếu/sai xác thực, sai order/amount/currency hoặc được phát lại, **When** backend nhận callback, **Then** sự kiện không được tin cậy không xác nhận order; sự kiện hợp lệ lặp không lặp side effect.
4. **Given** MoMo trả trạng thái thất bại đã xác minh và thời gian còn trước `paymentDueAt`, **When** CUSTOMER yêu cầu thử lại, **Then** chỉ phương thức MoMo được retry, hai deadline gốc không đổi và attempt cũ không bị hiểu là đã thu tiền.
5. **Given** MoMo request timeout hoặc kết quả còn chưa rõ, **When** CUSTOMER yêu cầu retry, **Then** không tạo charge attempt mới cho đến khi kết quả trước được xác minh thất bại dứt điểm.

---

### User Story 3 - Chuyển khoản và xử lý giao dịch ngoại lệ (Priority: P1)

CUSTOMER nhìn thấy số tiền và nội dung chuyển khoản gắn với order. Một bank feed đáng tin cậy có thể tự xác nhận đúng một giao dịch khớp chính xác; các tình huống thiếu/thừa, nội dung không khớp hoặc nhiều giao dịch được chuyển cho ADMIN đối soát. ADMIN có thể cộng thủ công các receipt đã xác minh khi cần đủ amount due và theo dõi hoàn thủ công khoản dư.

**Why this priority**: Chuyển khoản là phương thức đã xác nhận; ranh giới khớp và ngoại lệ cần rõ để không báo PAID sai hoặc làm mất dấu tiền thực nhận.

**Independent Test**: Dùng bank-feed fixtures riêng, kiểm tra exact single match, thiếu/thừa tiền, sai nội dung, nhiều khoản, giao dịch trùng, dữ liệu feed thiếu và quyết định thủ công của ADMIN; kiểm tra payment/order/refund riêng biệt.

**Acceptance Scenarios**:

1. **Given** bank feed cung cấp đúng một giao dịch đã xác minh với memo/order chính xác, exact amount, trustworthy `receivedAt < paymentDueAt` và `verifiedAt < verificationEndsAt`, **When** các điều kiện D-02 khác đạt, **Then** payment tự chuyển PAID và order CONFIRMED, reservation ALLOCATED đúng một lần.
2. **Given** giao dịch thiếu/thừa tiền, nội dung sai/thiếu hoặc có nhiều khoản thu cho cùng order, **When** feed nhận các khoản đó, **Then** không tự chuyển payment sang PAID; từng khoản tiền đã xác minh được lưu để ADMIN đối soát, không âm thầm cộng, bỏ hoặc gán sang order khác.
3. **Given** ADMIN xem một khoản cần đối soát, **When** ADMIN xác minh nguồn giao dịch và quyết định xử lý, **Then** actor, thời điểm, giao dịch, amount thực nhận và quyết định được ghi nhận; chỉ ADMIN có thể xác nhận chuyển khoản thủ công.
4. **Given** bank feed bị thiếu cấu hình, mất kết nối hoặc trả dữ liệu không đủ tin cậy, **When** khách chọn chuyển khoản hoặc hệ thống nhận bản ghi lỗi, **Then** không báo đã nhận tiền; hướng dẫn/configuration-unavailable state được hiển thị rõ và giao dịch chưa rõ không được đổi thành FAILED chỉ do timeout.
5. **Given** một order có khoản chuyển được xác nhận sau khi order hết hạn/hủy, **When** feed/backend xác minh tiền, **Then** vẫn lưu khoản thực nhận và đưa vào đối soát; order giữ CANCELLED, reservation không được tạo lại.
6. **Given** nhiều khoản chuyển riêng lẻ đã được feed xác minh và order vẫn trong deadline, **When** ADMIN đối soát tổng receipt bằng amount due, **Then** ADMIN có thể xác nhận thanh toán thủ công; các receipt vẫn được lưu riêng, không có auto-PAID do phép cộng.
7. **Given** các receipt đã xác minh có tổng lớn hơn amount due, **When** ADMIN đối soát và xác nhận order đã thanh toán, **Then** phần dư được ghi thành khoản cần hoàn một phần; order và refund progress vẫn tách riêng, chỉ ADMIN xác nhận khoản dư đã hoàn thật.
8. **Given** receipt được báo nhận tại/sau `paymentDueAt` nhưng trước `verificationEndsAt` khi Order vẫn `PENDING_PAYMENT`, **When** feed/callback được xử lý, **Then** receipt không settlement và không tự hủy Order; hold tiếp tục đến `verificationEndsAt` hoặc CUSTOMER cancel. Khi hết grace, Order chưa PAID bị CANCELLED/released và receipt vào ADMIN reconciliation/refund.

---

### User Story 4 - Theo dõi đơn, đối soát và hoàn tiền (Priority: P2)

CUSTOMER xem tiến độ order/payment/refund riêng trên journey storefront; ADMIN làm việc với hàng đợi giao dịch ngoại lệ và hồ sơ hoàn. Một yêu cầu hoàn tiền chưa phải bằng chứng đã hoàn.

**Why this priority**: Cần minh bạch cho khách và giữ được dấu vết tài chính khi tiền nhận sau hạn, giao dịch không khớp hoặc order đã hủy.

**Independent Test**: Dùng các order/payment/refund fixtures đã được xác minh trong test harness, kiểm tra quyền CUSTOMER ownership và ADMIN-only actions, late-money/cancel races, tạo hồ sơ hoàn lặp và xác nhận hoàn thực tế.

**Acceptance Scenarios**:

1. **Given** payment được xác minh thành công trước deadline, **When** khách mở order detail/list, **Then** order status, payment status và refund progress được trình bày thành thông tin riêng.
2. **Given** order hết hạn trước khi payment được xác minh, **When** hết hạn hoặc callback/feed kết quả tới đồng thời, **Then** chỉ một thao tác giải phóng reservation thành công; order CANCELLED và tiền xác minh muộn được ghi nhận riêng để đối soát/hoàn thủ công.
3. **Given** CUSTOMER yêu cầu hủy khi chưa có PAID commit, cả khi attempt `PENDING`/`UNKNOWN`, **When** yêu cầu cạnh tranh với payment verification, **Then** một chuyển trạng thái có điều kiện thắng; nếu cancel thắng, order giữ CANCELLED, release một lần, receipt sau đó được ghi nhận và đưa ADMIN đối soát/refund nhưng không mở lại order; nếu PAID thắng trước, cancel bị từ chối.
4. **Given** đã tạo refund case nhưng tiền chưa được hoàn thật, **When** CUSTOMER/ADMIN xem trạng thái, **Then** hồ sơ vẫn là đang xử lý, không hiển thị REFUNDED.
5. **Given** ADMIN được phân quyền xác nhận một khoản hoàn đã chuyển thực tế, **When** ADMIN ghi nhận kết quả, **Then** lưu amount, người xác nhận, thời điểm và tham chiếu; order status vẫn là trạng thái order ban đầu (bao gồm CANCELLED nếu bị hủy).
6. **Given** CUSTOMER truy cập order/payment/refund của tài khoản khác hoặc STAFF gọi thao tác payment/refund, **When** gửi request trực tiếp, **Then** backend từ chối và không tiết lộ dữ liệu được bảo vệ.
7. **Given** ADMIN xem payment/reconciliation/refund list và thay đổi nhiều điều kiện tìm kiếm/lọc, **When** ADMIN chưa bấm “Tìm kiếm”, **Then** draft không làm đổi URL, bảng, trang hoặc phát request; submit áp dụng toàn bộ form một lần và pagination chỉ dùng các filter đã áp dụng.

---

### User Story 5 - Local payment simulator cho demo (Priority: P2, local-only)

CUSTOMER có thể đi hết hành trình cart → checkout → order → trang thanh toán mô phỏng trong local demo/test khi server được bật có chủ đích và đang nối đúng database demo/test. Mọi màn hình đều ghi rõ “Thanh toán mô phỏng — không dùng tiền thật”. Simulator chỉ giả lập transport/result event; trạng thái order/payment/stock vẫn do các service ứng dụng, deadline và điều kiện settlement hiện có quyết định.

**Independent Test**: guarded `_test` và database demo riêng kiểm tra capability tắt mặc định, production/wrong-database denial, success/failure/pending/unknown, query cùng attempt, duplicate event, callback trễ, receipt tại/sau paymentDueAt, cancel/expiry race, provider isolation, order/payment/event markers và idempotent seed.

**Acceptance Scenarios**:

1. **Given** simulator tắt hoặc server là production/dùng database ngoài allowlist, **When** CUSTOMER đọc capability hoặc gọi simulator action, **Then** simulator unavailable/denied và không tạo order, event hoặc thay đổi tài chính.
2. **Given** server local được bật trên `furniture_dev`, `furniture_payment_demo` (hoặc guarded `_test`) và CUSTOMER xác nhận quote hiện hành, **When** order được tạo, **Then** order/payment/attempt mang dấu `LOCAL_SIMULATOR`, dùng cùng order/reservation transaction, handoff chỉ là PENDING và khách được dẫn tới trang mô phỏng.
3. **Given** CUSTOMER chọn success, failure, pending hoặc timeout, **When** simulator tạo transport result/event, **Then** event được lưu qua event ingestion và state được xử lý bởi event/recovery/orchestration/settlement services; simulator không tự đặt PAID, sửa tồn hoặc bỏ qua authorization/amount/deadline checks.
4. **Given** attempt ở UNKNOWN, **When** CUSTOMER yêu cầu query mô phỏng, **Then** query trả kết quả được định nghĩa cho đúng attempt ID; không tạo attempt, charge hoặc order mới và không cho đổi provider/method.
5. **Given** CUSTOMER gửi callback mô phỏng lặp, callback được trì hoãn, hoặc tiền mô phỏng đến tại/sau paymentDueAt, **When** backend xử lý, **Then** event/receipt deduplicate; late receipt không auto-PAID; grace/hold, cancel và expiry tuân thủ D-01–D-03; order CANCELLED không reopen/re-reserve và khoản tiền hiển thị chờ ADMIN reconciliation/refund.
6. **Given** simulator demo seed được chạy lại trên đúng database demo, **When** seed thực hiện lần nữa, **Then** cùng catalogue fixture/sản phẩm/tồn/nhóm/rates demo được giữ idempotent, không tăng stock hoặc ghi thêm movement/voucher trùng. Phí mẫu hiển thị là demo, không phải phí kinh doanh đã duyệt.

Refund transfer thật không được mô phỏng thành giao dịch thật. Nếu sau này có UI ghi refund mô phỏng, event/nhãn phải tách khỏi refund transfer thực tế; task hiện tại không bật payout/refund provider.

---

### Edge Cases

- Phí nền locality chưa cấu hình, locality không phục vụ, shipping group thiếu/inactive hoặc cart/quote/stock thay đổi trước xác nhận.
- MoMo sandbox credentials/config thiếu; bank feed/account instructions chưa cấu hình; feed unreachable, signature/identity sai hoặc payload thiếu amount/currency/order reference.
- Redirect giả, callback lỗi chữ ký, callback lặp/đến sai thứ tự; provider request timeout với giao dịch còn chưa rõ; retry cùng lúc với callback/status query.
- Một bank transaction exact-match tới nhiều order; cùng transaction ID gửi lại; một order nhận nhiều giao dịch chuyển; giao dịch thiếu/thừa tiền hoặc memo không đúng.
- Receipt được nhận trước/tại/sau `paymentDueAt`, xác minh trước/tại/sau `verificationEndsAt`; paymentDueAt chặn tiền mới, verificationEndsAt hủy order chưa xác nhận. Test cancellation/verification race với attempt `PENDING`/`UNKNOWN`: CUSTOMER có thể hủy nếu PAID chưa commit; receipt sau hủy không reopen order.
- Tiền được xác minh sau khi order hết hạn hoặc bị CUSTOMER hủy; payment receipt cần được lưu nhưng order/reservation không phục hồi.
- Hai khoản MoMo/bank thực nhận cho một order do callback/attempt trễ; phải ghi đủ sự kiện thật, không xác nhận order/kho nhiều lần hoặc làm mất nghĩa vụ đối soát.
- ADMIN tạo/xử lý/xác nhận hồ sơ hoàn đồng thời hoặc lặp; tạo hồ sơ không được đồng nghĩa đã hoàn.
- Session hết hạn, role thay đổi, CUSTOMER không sở hữu order, STAFF/guest truy cập màn payment/refund; route mở trực tiếp/reload/Back/Forward và mobile viewport.

## Requirements

### Functional Requirements

- **FR-001**: Hệ thống MUST chỉ cho CUSTOMER đã đăng nhập xác nhận quote của toàn bộ cart để đặt đơn; guest phải qua luồng login/safe return hiện có. CUSTOMER không được đặt một phần cart hoặc sửa amount/order owner bằng dữ liệu gửi từ client.
- **FR-002**: Hệ thống MUST tính lại giá, tồn có thể bán, tỉnh/thành, phí nền, phụ phí nhóm, amount due và quote fingerprint ở backend; nếu quote không còn mới, MUST trả breakdown mới và yêu cầu CUSTOMER xác nhận lại.
- **FR-003**: Hệ thống MUST chặn toàn bộ order nếu locality thiếu base rate/không phục vụ, có SKU thiếu/inactive shipping group, hàng không đủ, hoặc dữ liệu/config cần cho phương thức chọn chưa sẵn sàng. Không được tạo success-shaped order/hold một phần; giữ nguyên cart khi order transaction thất bại.
- **FR-004**: Khi CUSTOMER đã xác nhận quote mới và payment path được cấu hình, hệ thống MUST tạo order qua luồng order/reservation hiện có của feature 007, với snapshot và giữ toàn cart nguyên tử; MUST NOT tạo một implementation order/hold lifecycle thứ hai. Idempotent retry cùng yêu cầu không tạo order/hold/collection event trùng.
- **FR-005**: Mọi order mới/payment 008 dùng `paymentDueAt = createdAt + 15 phút` và `verificationEndsAt = paymentDueAt + 5 phút` chính xác theo D-01. Grace luôn 5 phút, không cấu hình theo order; hai timestamp được tính và lưu khi tạo order, không tính lại theo cấu hình mới. Retry, reload, redirect, restart hoặc handoff failure MUST NOT kéo dài hai mốc. Từ paymentDueAt không bắt đầu charge/retry/đổi phương thức. Tiền phải thực nhận đáng tin cậy `< paymentDueAt`; xác minh phải hoàn tất `< verificationEndsAt`; order chưa xác nhận tại `now >= verificationEndsAt` bị hủy và release giữ một lần. Legacy 007 orders MUST giữ nguyên persisted `paymentExpiresAt`/reservation deadline; MUST NOT backfill hoặc tự gia hạn deadline.
- **FR-006**: Phạm vi MoMo trong feature này MUST dùng sandbox. Backend MUST khởi tạo và xác minh giao dịch theo kết quả provider đáng tin cậy; frontend redirect, query string, screenshot hoặc lời khách không đủ để ghi PAID.
- **FR-007**: Chuyển khoản MUST hiển thị đúng amount due và nội dung tham chiếu order. Hệ thống MUST chỉ tự xác nhận một giao dịch khi bank feed đáng tin cậy, memo/order chính xác, amount bằng đúng amount due, trustworthy `receivedAt < paymentDueAt` và `verifiedAt < verificationEndsAt`; các điều kiện khác không tự PAID.
- **FR-008**: Giao dịch thiếu/thừa, memo sai/thiếu hoặc nhiều khoản thu của cùng order MUST vào ADMIN reconciliation; từng receipt lưu riêng. ADMIN chỉ cộng thủ công receipt có trustworthy `receivedAt < paymentDueAt` và có thể xác nhận tổng bằng/vượt amount due trước `verificationEndsAt`. Không cộng tiền nhận từ paymentDueAt trở đi. Tiền frontend khai báo không phải chứng cứ.
- **FR-009**: Hệ thống MUST phân biệt trạng thái Order, Payment/attempt, khoản tiền thực nhận và Refund progress. Các trạng thái Payment nguồn R-06 (UNPAID, PENDING, PAID, FAILED, EXPIRED, CANCELLED) MUST được diễn giải đúng; kết quả chưa rõ MUST tiếp tục pending/awaiting verification, không tự thành FAILED.
- **FR-010**: Payment chỉ MUST trở PAID sau khi backend xác minh đủ amount due theo phương thức đã chọn và đủ điều kiện D-02; order chuyển CONFIRMED và reservation HELD thành ALLOCATED đúng một lần. Thanh toán không làm giảm `onHand`; D-06 fulfillment vẫn do luồng ADMIN 007 quyết định.
- **FR-011**: Kết quả nhận tiền được xử lý bằng chuyển trạng thái có điều kiện và chống lặp theo giao dịch thực tế; callback/feed replay, transaction ID trùng, retry hoặc race MUST NOT ghi nhận tiền/order/reservation/movement/refund obligation nhiều lần. Hai giao dịch thực nhận khác nhau MUST không bị gộp thành một transaction giả.
- **FR-012**: Receipt nhận từ paymentDueAt trở đi, được xác minh tại/sau verificationEndsAt, hoặc được xác minh sau khi order đã hủy MUST được ghi nhận nhưng không xác nhận/reopen order; giữ CANCELLED khi đã hết hiệu lực, không tái giữ hàng và đưa vào ADMIN reconciliation/manual refund theo D-02. Expiry/callback/cancel races MUST chỉ release reservation một lần.
- **FR-013**: CUSTOMER MUST chỉ được yêu cầu hủy khi chưa có settlement PAID commit theo D-03; attempt `PENDING`/`UNKNOWN` không tự chặn hủy. Hệ thống MUST tuần tự hóa payment verification với customer cancel/expiry; nếu cancellation thắng thì release đúng một lần, giữ Order CANCELLED và mọi receipt đến/xác minh sau đó được ghi nhận cho ADMIN reconciliation/refund, không reopen/re-reserve. Nếu PAID thắng trước thì từ chối hủy.
- **FR-014**: Cùng order chỉ được retry cùng phương thức; MUST NOT cho đổi MoMo↔bank transfer. Charge retry mới chỉ được phép sau khi kết quả thất bại trước đã xác minh dứt điểm và trước paymentDueAt. Giao dịch pending/timeout/chưa rõ MUST chặn charge retry mới; từ paymentDueAt chỉ query/callback/feed/reconciliation, không thu tiền mới.
- **FR-015**: Hệ thống MUST cung cấp customer journey từ cart qua login, quote review, payment handoff và order/payment status; direct/reload/history navigation phải giữ quyền/ownership và không báo thành công giả. Order detail/list MUST trình bày order, payment và refund riêng.
- **FR-016**: Hệ thống MUST cung cấp cho ADMIN hàng đợi payment cần xử lý, giao dịch bank ngoại lệ và refund reconciliation; chỉ ADMIN được xác nhận giao dịch bank, tạo/xử lý hồ sơ hoàn và xác nhận refund đã thực tế chuyển. STAFF/Customer/guest không được gọi các mutation này.
- **FR-017**: Refund case MUST ghi nhận khoản tiền liên quan, số tiền cần hoàn, từng số tiền hoàn thực tế, actor, thời điểm, reason/reference và lịch sử cần thiết để đối soát, bao gồm khoản dư cần hoàn một phần theo 008-PD-05. Chỉ ADMIN xác nhận sau khi từng khoản hoàn thực sự được chuyển; hồ sơ chỉ được hiển thị hoàn tất khi toàn bộ số tiền cần hoàn đã được xác nhận chuyển. Tạo hồ sơ không đồng nghĩa hoàn tất. Refund MUST NOT đổi trạng thái order hoặc phục hồi reservation.
- **FR-018**: CUSTOMER MUST chỉ đọc payment/refund/order thuộc order của mình; ADMIN có quyền xem và xử lý theo FR-016. Backend MUST kiểm tra active session, role và order ownership cho mọi route/tài nguyên; ẩn nút ở frontend không thay thế authorization.
- **FR-019**: Thiếu MoMo sandbox configuration, bank feed configuration/availability, payment instructions hoặc shipping rate MUST tạo thông báo rõ, không sinh order/payment success giả. Hệ thống MUST không yêu cầu secret, khóa, số tài khoản hoặc bằng chứng giao dịch cá nhân trong hội thoại hay ghi vào repo.
- **FR-020**: UI MUST tích hợp vào navigation storefront và khu vực quản trị được bảo vệ hiện có. Loading, empty, pending/unknown, unavailable, mismatch, stale quote, expired, denied, retryable error và success phải khác nhau, responsive và truy cập được bằng bàn phím; CUSTOMER chỉ thấy dữ liệu đơn mình, thao tác payment/refund được hiển thị theo quyền ADMIN đã chốt.
- **FR-021**: Feature MUST giữ nguyên D-01–D-06, quyết định Q-05 của 007 và các reservation/expiry/fulfillment invariants hiện hành. Không thêm COD, production MoMo, payment method switching, auto refund, partial fulfillment hoặc các nghiệp vụ ngoài phạm vi đã xác nhận.
- **FR-022**: Mọi list payment/reconciliation/refund mới MUST theo full-form search/filter behavior trong `docs/UI_GUIDELINES.md`: các trường là draft cho tới khi ADMIN submit “Tìm kiếm”; submit áp dụng toàn bộ điều kiện cùng lúc, đưa list về trang 1 và cập nhật URL. Pagination/page size dùng applied filters, không dùng draft; clear reset toàn bộ form và trạng thái applied.
- **FR-023**: Local payment simulator MUST là capability/method và provider namespace `LOCAL_SIMULATOR` riêng, chỉ local demo/test, default disabled và chỉ bật bằng explicit server configuration. MUST NOT giả danh MOMO/BANK_TRANSFER, gọi network provider/bank, gửi thông báo ngoài hoặc di chuyển tiền.
- **FR-024**: Backend MUST từ chối bật simulator khi `NODE_ENV=production`, Mongo target không phải local `furniture_dev` hoặc `furniture_payment_demo` trong development, hay guarded `_test` target hợp lệ trong test. Route simulator MUST yêu cầu active CUSTOMER session, order ownership và CSRF; body chỉ được chọn scenario/idempotency context, không được đặt amount, timestamp, order/payment/attempt/stock status.
- **FR-025**: Simulator MUST tái sử dụng order placement/PaymentAttempt orchestration, verified event ingestion/dedup, recovery, settlement, reconciliation/refund services. Simulator transport/result MUST NOT tự ghi PAID, đổi tồn, bỏ qua amount/matching/ownership/deadline/reservation checks; mỗi order/payment/attempt/event/receipt mô phỏng phải lưu marker `LOCAL_SIMULATOR`.
- **FR-026**: CUSTOMER local demo MUST có cart→login safe return→checkout→order→simulator→order detail journey và các lựa chọn success, definitive failure, pending, timeout/unknown. HANDOFF_CREATED không được trình bày là paid; pending/failure/unknown không được thành công giả.
- **FR-027**: Với UNKNOWN, simulator query MUST phân giải chính attempt hiện tại theo kết quả mô phỏng đã định nghĩa; MUST NOT tạo charge/order/attempt mới. Duplicate callback/event idempotent. Callback delay và receipt at/after `paymentDueAt` phải kiểm tra được trong simulator nhưng vẫn giữ D-01–D-03; tiền đến sau cancel không reopen/re-reserve.
- **FR-028**: Local demo seed MUST chỉ chạy thủ công, yêu cầu URI tường minh và demo-database guard riêng, idempotent, không chạy khi startup. Chỉ seed catalogue chính thức đã xác minh và fixture sản phẩm/tồn/nhóm/phí mẫu có marker demo; MUST NOT dùng/copy dữ liệu cá nhân/secrets từ furniture_dev, ghi furniture_dev/production hoặc trình bày phí mẫu như phí kinh doanh đã duyệt.
- **FR-029**: Server MUST không gửi email/SMS/webhook/provider request hoặc thực hiện giao dịch ngoài simulator. Mọi simulator label phải nói rõ “Thanh toán mô phỏng — không dùng tiền thật” tại checkout, trang mô phỏng và order detail; nếu hiển thị refund mô phỏng thì MUST tách nhãn/event khỏi refund transfer thật.
- **FR-030**: Simulator UI MUST lấy trạng thái từ API, không suy ra kết quả từ URL/return, và phân biệt rõ success, definitive failure, pending và UNKNOWN. QUERY chỉ yêu cầu backend tra cùng attempt; mọi scenario action phải thuộc order của CUSTOMER hiện tại và được bảo vệ bởi session/CSRF.
- **FR-031**: Mọi rate/group được tạo bởi demo seed MUST mang marker bất biến `demoOnly`; quote, checkout, order summary và ADMIN shipping workspace MUST gắn nhãn các mức phí mẫu là demo, không phải phí kinh doanh đã duyệt. Marker demo không thay đổi phép tính phí hoặc quyền cấu hình.
- **FR-032**: Seed và server demo MUST dùng riêng URI/database đã duyệt, không tự chạy khi startup, không fallback `MONGODB_URI`, và không tác động listener/config/database dev đang chạy. Demo seed là idempotent và chỉ ghi sau kiểm tra tường minh.

### Traceability

| Spec | Nguồn |
|---|---|
| FR-001–FR-004, FR-015 | R-04, R-05; 007 Q-05; `specs/007-checkout-orders` quote/review/order boundary |
| FR-005, FR-009–FR-014, FR-017 | R-06–R-09; D-01–D-03; verified owner decisions in this spec |
| FR-006–FR-008, FR-016–FR-019 | R-01, R-06, R-08; payment role, sandbox, bank feed and reconciliation decisions in this spec |
| FR-003, FR-010, FR-011, FR-021 | R-03/R-05/R-07/R-10/R-11; D-01–D-06; existing 007 order/reservation/expiry/fulfillment workflow |
| FR-020, FR-022 | Existing `docs/WEBSITE_BLUEPRINT.md`, `docs/UI_GUIDELINES.md`, routes/layouts and full-form list behavior in 007 |
| FR-023–FR-032 | Owner decisions 008-PD-06/PD-07; local-only simulator contracts and demo database guard |

### Key Entities

- **Order**: CUSTOMER-owned purchase snapshot with immutable `paymentDueAt` and `verificationEndsAt`; remains authoritative for order status and shipping/stock history.
- **Payment attempt**: one requested handoff using the order's selected method; its pending/definitive result does not itself alter stock except through a single eligible verified payment transition.
- **Verified receipt event**: one actual MoMo/provider or bank-feed transaction, with a stable source transaction reference, verified amount/time and immutable association/reconciliation history; repeated delivery of the same event is idempotent.
- **Reconciliation case**: ADMIN work item for verified receipts that do not meet the one-transaction exact-match rule or arrive after order cancellation/expiry; records review independently from order and payment status.
- **Refund case**: tracks money requiring manual refund and the actual refund confirmation; pending work is not a completed refund.

## Success Criteria

### Measurable Outcomes

- **SC-001**: In 100% of successful customer placements, the order snapshot, total due and selected payment handoff correspond to the latest explicitly confirmed backend quote; stale quote or unavailable shipping/payment configuration produces zero successful orders and no partial holds.
- **SC-002**: For 100% of provider/feed callbacks replayed with the same real transaction identifier, the customer sees a stable result and there is at most one payment/order transition, one reservation transition and one receipt record per actual transaction.
- **SC-003**: In every payment/cancel/expiry race test, exactly one valid order transition wins, reservation release/allocate is applied no more than once, and verified money is never discarded.
- **SC-004**: 100% of bank receipts outside the exact single-transaction/memo/amount rule remain unconfirmed automatically and appear for ADMIN reconciliation; no frontend redirect or customer-supplied claim can produce PAID.
- **SC-005**: 100% of receipts with `receivedAt >= paymentDueAt` are excluded from automatic/manual settlement totals for that Order and visible for reconciliation. A timely receipt verified at/after `verificationEndsAt`, or any receipt processed after cancellation, leaves the Order CANCELLED with reservations released; no late path reopens/restores stock or displays a refund as complete before ADMIN records the actual transfer.
- **SC-006**: CUSTOMER order detail shows order/payment/refund status as three distinct values; cross-customer reads and non-ADMIN payment/refund mutations are denied server-side.
- **SC-007**: The journey from cart through quote, payment handoff and subsequent status review remains usable at 360px and desktop widths without horizontal overflow or false success states.
- **SC-008**: On every new payment/reconciliation/refund list, changing draft filters does not alter the URL, displayed results or request count; one submit applies the complete draft once, and subsequent paging uses only applied filters.
- **SC-009**: For every reconciled receipt set, the recorded amount due, manually confirmed received total and any excess refund target remain separately visible; no partial refund is presented as complete until ADMIN confirms that the full excess was actually returned.
- **SC-010**: The simulator is unavailable by default, rejected in production and rejected unless the server is connected to the separately guarded local demo database or a guarded `_test` database; no provider/network/money side effect occurs.
- **SC-011**: Every local simulated order/payment/attempt/event/receipt is durably marked `LOCAL_SIMULATOR`; 100% of events are accepted only for the matching local-simulator payment and cannot settle MOMO or BANK_TRANSFER orders.
- **SC-012**: Local success/failure/pending/unknown and same-attempt query scenarios pass through the application event/settlement services; duplicate delivery creates at most one event/receipt/settlement, and UNKNOWN query creates no new attempt/order.
- **SC-013**: Late-receipt/callback-delay simulator scenarios preserve fixed 15+5 deadlines, D-03 cancellation precedence and terminal CANCELLED state; no simulated callback reopens or re-reserves an order.
- **SC-014**: Demo seed is explicit, idempotent, and targets only `furniture_payment_demo`; sample shipping values in approved local environments are labelled demo, not business rates.
- **SC-015**: In every demo quote/order/admin shipping view, any sample shipping rate/group is visibly labelled as demo-only and is never described as an approved business price; seeded records retain their immutable marker after edits/reloads.
- **SC-016**: Simulator runtime is restricted to the approved local `furniture_dev`/`furniture_payment_demo` or separately guarded `_test`; demo seed retains its narrower target. No real payment/provider/network side effect occurs.

## Assumptions

- The existing CUSTOMER auth/session, cart, checkout quote, internal order/reservation transaction, order expiry/cancel service, Admin order workspace and D-06 fulfillment from 007 remain the shared source of truth; payment orchestration extends those flows rather than duplicating them.
- MoMo sandbox and a bank transaction feed are configured outside source control. No real key, account number or payment evidence is needed in chat or committed files. The concrete bank-feed provider and provider contract are to be evaluated in plan research before implementation.
- Bank exact-match auto confirmation depends on a trusted configured feed. Missing/unavailable/untrusted feed fails closed; a customer-entered transfer claim or image is not a feed event.
- All VND amounts are exact non-negative integer amounts computed from the order snapshot by the backend. No tax, promotion, discount, fee cap or additional payment method is introduced.
- All refunds in this feature are manual actions by ADMIN. The system records reconciliation and actual full/partial refund confirmation; it does not automatically send a refund. Partial refund tracking is limited to returning verified excess funds from an overpayment, per 008-PD-05.
- UI integrates into the existing storefront and protected Admin areas, follows `docs/UI_GUIDELINES.md`, and keeps direct/reload/Back/Forward/session-expiry behavior consistent with current role access.
- `LOCAL_SIMULATOR` is an owner-approved local demo/test aid, not an additional real payment method or provider integration. The demo order is clearly labelled and cannot be converted to MoMo/bank payment; its outcomes never count as sandbox acceptance or real money.
