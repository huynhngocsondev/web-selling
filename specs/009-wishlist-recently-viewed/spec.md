# Feature Specification: Wishlist và Sản phẩm đã xem

**Feature Branch**: `009-wishlist-recently-viewed`

**Created**: 2026-11-13

**Status**: Draft — chờ chủ dự án duyệt

**Input**: Theo quyết định chủ dự án: Wishlist lưu bền theo tài khoản, không dùng thời hạn lịch sử xem; lịch sử Sản phẩm đã xem giữ tối đa 20 sản phẩm khác nhau trong 30 ngày tính từ lần xem gần nhất. Khách lưu lịch sử trong trình duyệt; khi đăng nhập, gộp vào account, bản trùng giữ lần xem mới hơn, áp lại giới hạn 20/30 ngày và chỉ xóa guest data sau khi merge thành công. Khi đăng xuất, account history không được lộ trong chế độ guest.

**Traceability**: R-01 (vai trò/ownership), R-02 (catalog và trạng thái sản phẩm). Đây là phạm vi Feature 009 mới; feature 008 và payment/stock workflows không thay đổi.

## User Scenarios & Testing *(mandatory)*

### User Story 1 — Lưu sản phẩm yêu thích (Priority: P1)

CUSTOMER thêm hoặc bỏ yêu thích khi duyệt danh sách sản phẩm hoặc xem chi tiết. CUSTOMER mở trang Yêu thích riêng để xem lại các món đã lưu.

**Why this priority**: Wishlist cho phép khách giữ lại lựa chọn giữa các lần duyệt và quay lại sản phẩm mà không cần tìm lại.

**Independent Test**: CUSTOMER thêm sản phẩm từ danh sách, xác nhận sản phẩm xuất hiện đúng một lần ở trang Yêu thích sau khi tải lại, bỏ yêu thích và xác nhận sản phẩm không còn trong danh sách.

**Acceptance Scenarios**:

1. **Given** CUSTOMER đang xem một sản phẩm công khai, **When** họ chọn điều khiển yêu thích trên thẻ sản phẩm hoặc trang chi tiết, **Then** sản phẩm được thêm vào Wishlist của chính tài khoản đó.
2. **Given** sản phẩm đã có trong Wishlist, **When** khách lặp lại thao tác thêm do bấm lại hoặc gửi lại yêu cầu, **Then** danh sách vẫn chỉ có một mục sản phẩm.
3. **Given** sản phẩm có trong Wishlist, **When** CUSTOMER bỏ yêu thích từ danh sách, thẻ sản phẩm hoặc trang Yêu thích, **Then** mục đó bị bỏ khỏi Wishlist của tài khoản.
4. **Given** khách chưa đăng nhập, **When** họ chọn yêu thích, **Then** hệ thống mở dialog yêu cầu đăng nhập ngay tại chỗ, giữ nguyên trang hiện tại; chỉ khi khách xác nhận “Đăng nhập” mới chuyển tới `/login` với `returnTo` an toàn để quay lại ngữ cảnh. Không ghi Wishlist guest trước khi xác thực; CUSTOMER có thể thực hiện lại thao tác lưu.
5. **Given** hai CUSTOMER khác nhau, **When** mỗi người mở trang Yêu thích, **Then** mỗi người chỉ thấy các mục do chính tài khoản đó lưu.
6. **Given** sản phẩm còn được yêu thích khi lịch sử xem của nó đã hết hạn, **When** CUSTOMER mở hai trang, **Then** mục Wishlist vẫn còn cho đến khi chính CUSTOMER bỏ yêu thích.

---

### User Story 2 — Xem lại sản phẩm gần đây (Priority: P1)

Khách hoặc CUSTOMER mở trang chi tiết để xem sản phẩm. Trang Sản phẩm đã xem giúp họ tìm lại các sản phẩm gần nhất; xem lại một sản phẩm đưa nó lên đầu danh sách.

**Why this priority**: Hành trình xem sản phẩm thường gồm nhiều món; lịch sử gần đây giúp tiếp tục duyệt mà không phải tìm lại từng món. Giới hạn 20 món khác nhau trong 30 ngày giữ danh sách ngắn và đúng thời gian.

**Independent Test**: Mở lần lượt hai trang chi tiết, xác nhận món mở sau nằm đầu danh sách; mở lại món đầu tiên, xác nhận nó chuyển lên đầu và không sinh bản trùng; xóa lịch sử và xác nhận trạng thái rỗng.

**Acceptance Scenarios**:

1. **Given** khách mở trang chi tiết một sản phẩm công khai, **When** trang được ghi nhận là đã xem, **Then** sản phẩm xuất hiện đầu danh sách Sản phẩm đã xem của trình duyệt đó.
2. **Given** đã xem nhiều sản phẩm, **When** mở lại một sản phẩm cũ, **Then** sản phẩm đó chuyển lên đầu danh sách và chỉ xuất hiện một lần.
3. **Given** CUSTOMER đăng nhập trên nhiều phiên, **When** mở trang Sản phẩm đã xem, **Then** lịch sử gắn với tài khoản được hiển thị theo thứ tự gần nhất trước.
4. **Given** khách chưa đăng nhập, **When** mở lịch sử trên cùng trình duyệt, **Then** các món đã xem được hiển thị theo lịch sử cục bộ của trình duyệt.
5. **Given** trang lịch sử có dữ liệu, **When** người dùng xóa lịch sử, **Then** lịch sử của đúng phạm vi người dùng đó được xóa và trang hiển thị trạng thái rỗng.
6. **Given** sản phẩm đã xem lần cuối đúng 30 ngày trước, **When** danh sách được làm mới, **Then** sản phẩm còn trong khoảng lưu 30 ngày; khi lần xem gần nhất cũ hơn 30 ngày, sản phẩm bị loại.
7. **Given** lịch sử đã có 20 sản phẩm khác nhau trong 30 ngày, **When** người dùng mở sản phẩm thứ 21, **Then** sản phẩm mới lên đầu và sản phẩm cũ nhất bị loại.
8. **Given** guest có lịch sử và account cũng có cùng sản phẩm, **When** merge đăng nhập thành công, **Then** chỉ còn một mục với thời điểm xem mới hơn; danh sách sau merge vẫn đúng thứ tự và tối đa 20 mục còn hạn.
9. **Given** CUSTOMER A bắt đầu merge guest history và đồng bộ lỗi sau khi server đã gắn attempt với A, **When** A đăng xuất rồi B đăng nhập trên cùng trình duyệt, **Then** pending snapshot A không được hiển thị/gửi cho B; server từ chối nếu B gửi lại attempt ID đó. B chỉ có thể merge các guest entries mới chưa thuộc attempt khác.
10. **Given** A có pending sync attempt sau lỗi và có thêm guest views ngoài snapshot, **When** A đăng nhập lại, **Then** client retry attempt cũ với cùng syncAttemptId, tài khoản đích và payload bất biến; sau khi attempt cũ được xác nhận thành công, nếu cùng tài khoản/phiên vẫn hoạt động thì client tạo một snapshot/attempt riêng cho các guest views mới còn hạn, không gộp chúng vào payload cũ.
11. **Given** server đã commit merge cho A nhưng phản hồi bị mất trước khi trình duyệt nhận, **When** A tải lại và retry cùng syncAttemptId/payload, **Then** server nhận ra attempt đã gắn A và đã hoàn tất, trả kết quả đã commit idempotent, không tạo mục trùng; client chỉ dọn snapshot của attempt đó khi phản hồi khớp syncAttemptId, target CUSTOMER và phiên đăng nhập đang xử lý, đồng thời giữ lượt xem mới.
12. **Given** một merge request đang chờ, **When** response có syncAttemptId/target CUSTOMER sai hoặc response cũ đến sau khi logout/đổi account, **Then** client không xóa snapshot nào vì response không khớp attempt, target và phiên đăng nhập hiện hành; A có thể retry attempt đã lưu khi đăng nhập lại.
13. **Given** CUSTOMER A đăng xuất trên trình duyệt rồi CUSTOMER B đăng nhập, **When** B mở lịch sử, **Then** không thấy account history hoặc pending sync của A; khi A đăng nhập lại, lịch sử account A và pending sync A được khôi phục đúng owner, rồi các guest views chưa gắn attempt chỉ được đồng bộ bằng attempt riêng khi phiên A vẫn hoạt động.
14. **Given** sản phẩm nằm trong Wishlist và lịch sử xem nhưng lịch sử xem hết hạn, **When** người dùng mở hai danh sách, **Then** mục hết hạn không còn trong lịch sử nhưng vẫn còn trong Wishlist.

---

### User Story 3 — Nhận biết sản phẩm không còn mua được (Priority: P2)

Người dùng xem Wishlist hoặc lịch sử sau khi trạng thái sản phẩm thay đổi. Danh sách phản ánh khả năng hiển thị/bán hiện tại thay vì gợi ý rằng món cũ chắc chắn còn mua được.

**Why this priority**: Tránh gây hiểu nhầm về hàng đã ẩn, ngừng bán hoặc không còn khả dụng.

**Independent Test**: Lưu một sản phẩm rồi làm sản phẩm bị ẩn hoặc ngừng kinh doanh; tải lại hai danh sách và xác nhận không có thao tác mua nào được bật cho sản phẩm đó.

**Acceptance Scenarios**:

1. **Given** sản phẩm đã bị ẩn khỏi catalog công khai, **When** người dùng mở Wishlist hoặc lịch sử, **Then** danh sách tuân theo chính sách hiển thị công khai của catalog và không để sản phẩm bị ẩn xuất hiện như một món có thể mua.
2. **Given** sản phẩm còn được hiển thị công khai nhưng đã ngừng kinh doanh/không khả dụng, **When** sản phẩm xuất hiện trong danh sách, **Then** thẻ thể hiện trạng thái hiện tại và không hiển thị như một món có thể mua.
3. **Given** sản phẩm còn hoạt động, **When** người dùng mở thẻ, **Then** liên kết đưa đến chi tiết sản phẩm và mọi thao tác mua vẫn theo trạng thái catalog hiện tại.

---

### Edge Cases

- Gửi lặp yêu cầu thêm yêu thích không tạo bản ghi trùng; bỏ một mục đã bị xóa không làm thay đổi mục khác.
- CUSTOMER khác hoặc STAFF/ADMIN thử đọc/sửa Wishlist hay lịch sử account không được truy cập dữ liệu của CUSTOMER.
- Nhiều lần xem cùng sản phẩm, kể cả liên tiếp, chỉ giữ một mục và cập nhật thứ tự gần nhất.
- Sản phẩm bị ẩn, ngừng bán hoặc xóa sau khi được thêm/xem phải tuân theo trạng thái catalog hiện tại; không dùng snapshot giá/trạng thái cũ để khẳng định còn hàng.
- Xóa lịch sử guest không tác động Wishlist hoặc lịch sử account; xóa lịch sử account không tác động guest hay tài khoản khác.
- Lịch sử giữ tối đa 20 sản phẩm khác nhau; mỗi mục hết hạn khi lần xem gần nhất cũ hơn 30 ngày. Đúng mốc 30 ngày được giữ; khi vượt giới hạn, mục có thời điểm xem cũ nhất bị loại.
- Khi CUSTOMER đăng nhập, merge guest history vào account; trùng sản phẩm giữ timestamp mới hơn, loại mục quá 30 ngày, áp giới hạn 20 mục. Chỉ xóa bản guest sau khi server xác nhận merge thành công; lỗi/timeout giữ bản guest để retry an toàn.
- Guest-local history và account history là hai vùng riêng. Logout không copy account history sang browser storage; khi đổi tài khoản trên cùng browser, không đưa dữ liệu account trước vào guest hoặc tài khoản mới.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: CUSTOMER MUST có thể thêm và bỏ yêu thích một sản phẩm từ thẻ trong danh sách catalog và từ trang chi tiết sản phẩm.
- **FR-002**: Wishlist MUST được gắn với CUSTOMER đã đăng nhập; mỗi sản phẩm chỉ xuất hiện một lần trong Wishlist của một tài khoản. Gửi lại thao tác thêm MUST NOT tạo mục trùng.
- **FR-003**: CUSTOMER MUST có một trang Yêu thích riêng, hiển thị các mục bằng thẻ sản phẩm và trạng thái rỗng khi danh sách không có mục.
- **FR-004**: Khách chưa đăng nhập chọn yêu thích MUST thấy dialog giải thích cần đăng nhập và MUST NOT bị điều hướng trước khi xác nhận; chỉ nút “Đăng nhập” trong dialog dùng `createLoginRedirect` để quay lại trang nguồn an toàn. Hệ thống MUST NOT tạo Wishlist guest hoặc ghi vào tài khoản trước khi CUSTOMER thực hiện thao tác lưu.
- **FR-005**: Khi mở trang chi tiết một sản phẩm công khai, hệ thống MUST ghi nhận sản phẩm đó vào lịch sử xem phù hợp với trạng thái guest/account hiện tại.
- **FR-006**: Sản phẩm đã xem MUST được sắp xếp mới nhất trước; xem lại sản phẩm MUST cập nhật vị trí/thời điểm và MUST NOT tạo mục trùng.
- **FR-007**: Guest MUST xem lịch sử theo trình duyệt hiện tại; CUSTOMER đăng nhập MUST xem lịch sử gắn với tài khoản. Mỗi dạng lịch sử MUST có trang/thẻ sản phẩm, trạng thái rỗng và thao tác xóa lịch sử.
- **FR-008**: Lịch sử Sản phẩm đã xem của guest và account MUST chỉ giữ tối đa 20 sản phẩm khác nhau; mỗi mục MUST hết hạn khi `lastViewedAt` cũ hơn 30 ngày. Mốc đúng 30 ngày còn hiệu lực. Khi vượt giới hạn, MUST loại mục có `lastViewedAt` cũ nhất.
- **FR-009**: Khi CUSTOMER bắt đầu merge, hệ thống MUST gắn guest snapshot với account đang đăng nhập và `syncAttemptId` ổn định. Client gửi account đã chụp như một owner assertion; server MUST so sánh nó với CUSTOMER trong session và tự dùng session làm owner, không tin assertion làm quyền truy cập. Server MUST bền vững ghi binding trước khi áp dụng dữ liệu guest và giữ binding sau lỗi/timeout.
- **FR-010**: Mỗi merge attempt MUST dùng snapshot guest bất biến, không chứa lượt xem phát sinh sau lúc snapshot. Trùng product với account history MUST giữ `lastViewedAt` mới hơn; sau merge MUST loại mục quá hạn, sắp thứ tự mới nhất trước và áp lại giới hạn 20.
- **FR-011**: `syncAttemptId` MUST duy nhất/toàn cục và idempotent; server tính payload fingerprint, gắn attempt với CUSTOMER xác thực, và ghi trạng thái/merge result. Replay đúng attempt/payload của cùng CUSTOMER sau server commit nhưng mất response MUST trả thành công mà không tạo bản trùng. Cùng ID với payload khác hoặc target assertion khác session MUST bị từ chối.
- **FR-012**: Client MUST giữ pending snapshot cùng target CUSTOMER, syncAttemptId và payload qua reload/network failure. Pending snapshot của A MUST NOT được hiển thị/gửi/merge cho B; B chỉ được merge guest entries mới chưa gắn sync attempt khác. Lượt xem mới sau snapshot phải được giữ tách biệt.
- **FR-013**: Chỉ sau phản hồi thành công có `syncAttemptId` và target CUSTOMER khớp, trong đúng phiên đăng nhập đang xử lý attempt đó, client MUST xóa guest data thuộc snapshot tương ứng. Phiên đăng nhập được bảo vệ bằng generation/token cục bộ tăng khi logout, đổi CUSTOMER hoặc invalidation session; response đến sau khi generation đổi MUST NOT dọn dữ liệu, kể cả khi cùng CUSTOMER đăng nhập lại. Không xóa lượt xem phát sinh sau snapshot hoặc pending snapshot khác; nếu kết quả timeout/không rõ, giữ snapshot để retry idempotent cho cùng CUSTOMER.
- **FR-014**: Khi đăng xuất hoặc đổi account trên cùng browser, account history MUST NOT hiển thị trong guest mode hoặc bị copy/gán sang account khác. Khi A quay lại, chỉ khôi phục account history và pending sync gắn A; A retry snapshot cũ trước, rồi nếu phiên A vẫn hiện hành mới chụp và gửi active guest entries còn hạn bằng attempt mới riêng.
- **FR-015**: Wishlist MUST lưu theo CUSTOMER account và không hết hạn theo quy tắc 30 ngày/20 mục của history. Xóa/expire/merge history MUST NOT xóa mục Wishlist.
- **FR-016**: Hai danh sách MUST phản ánh trạng thái catalog hiện hành. Sản phẩm ẩn MUST theo chính sách hiển thị công khai hiện có và không được hiện như món có thể mua; sản phẩm còn hiển thị nhưng ngừng bán/không khả dụng MUST được thể hiện là không mua được và MUST NOT có thao tác mua.
- **FR-017**: Dữ liệu Wishlist và lịch sử account MUST được cách ly giữa các CUSTOMER; mọi thao tác đọc/xóa phải gắn đúng người dùng hiện tại. Guest history thuộc browser hiện tại và không được xem là dữ liệu account.
- **FR-018**: Lưu/xóa yêu thích và ghi/xóa lịch sử MUST NOT tạo order, thay đổi cart, giữ hàng, cập nhật tồn kho hoặc thay đổi trạng thái thanh toán.
- **FR-019**: Theo owner decision 2026-11-30, Storefront MUST NOT render liên kết điều hướng “Sản phẩm vừa xem” cho guest ở header hay menu mobile vì giao diện thừa. Route `/recently-viewed`, trang lịch sử và mọi quy tắc ghi/xóa/merge ở FR-005–FR-014 vẫn giữ nguyên, truy cập bằng URL trực tiếp/tải lại. Không đổi auth, storage hay dữ liệu lịch sử. *(FR-005–FR-008)*

### Key Entities *(include if data involved)*

- **Wishlist item**: liên kết CUSTOMER với một sản phẩm được yêu thích; mỗi cặp CUSTOMER–sản phẩm chỉ có một mục.
- **Recently viewed item**: sản phẩm được mở chi tiết cùng thời điểm xem gần nhất; thuộc browser guest hoặc CUSTOMER account theo chính sách được chốt.
- **Product**: nguồn hiện hành cho tên, ảnh, trạng thái công khai, khả năng mua và liên kết chi tiết; danh sách không thay thế snapshot của order.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: CUSTOMER thêm yêu thích từ cả danh sách và chi tiết; sau tải lại mỗi sản phẩm được lưu xuất hiện đúng một lần và có thể bỏ khỏi Wishlist.
- **SC-002**: 100% kiểm tra ownership giữa hai tài khoản xác nhận không thể đọc, thêm, bỏ hoặc xóa dữ liệu Wishlist/lịch sử của tài khoản còn lại.
- **SC-003**: Sau mỗi lần mở lại sản phẩm chi tiết, sản phẩm đó đứng đầu lịch sử và chỉ có một mục cho sản phẩm đó; không lịch sử nào chứa hơn 20 sản phẩm khác nhau còn hạn.
- **SC-004**: Sản phẩm có lần xem gần nhất đúng 30 ngày vẫn còn; sản phẩm cũ hơn bị loại. Merge trùng giữ thời gian mới hơn và kết quả vẫn giữ đúng cap/thứ tự.
- **SC-005**: Xóa lịch sử làm danh sách thuộc đúng guest browser hoặc account trở về rỗng mà không thay đổi Wishlist, lịch sử hay dữ liệu của phạm vi khác.
- **SC-006**: Khi merge lỗi, dữ liệu guest vẫn còn và lần retry thành công chỉ tạo một kết quả account; khi logout/đổi account không có history của CUSTOMER trước bị lộ.
- **SC-007**: Không thẻ nào trong Wishlist/lịch sử trình bày sản phẩm ẩn/ngừng bán như sản phẩm hiện có thể mua.
- **SC-008**: Wishlist vẫn lưu mục CUSTOMER đã chọn sau khi quá 30 ngày; xóa lịch sử xem không xóa cùng sản phẩm khỏi Wishlist.
- **SC-009**: Pending sync của A không hiển thị/gộp vào B; A có thể quay lại và retry đúng attempt đã lưu.
- **SC-010**: Server commit rồi mất response được khôi phục bằng retry cùng attempt mà không trùng; chỉ snapshot đã được xác nhận thành công bị xóa, lượt xem mới vẫn còn.

## Assumptions

- CUSTOMER là vai trò duy nhất có Wishlist và lịch sử xem theo account; STAFF/ADMIN không dùng chức năng cá nhân này.
- Guest có lịch sử riêng trên trình duyệt hiện tại; Wishlist guest không được lưu. Guest history được merge vào account khi đăng nhập thành công.
- Lịch sử được tạo bởi lần mở trang chi tiết, không phải chỉ nhìn thấy sản phẩm trong danh sách.
- Lịch sử hiện được chốt tối đa 20 sản phẩm khác nhau, mỗi mục giữ tới 30 ngày kể từ lần xem gần nhất; mốc 30 ngày là inclusive.
- Mỗi sync attempt có target CUSTOMER, stable attempt ID và snapshot không đổi. Nếu lỗi, pending snapshot chỉ target account mới được retry; account page vẫn hiển thị nguồn account canonical và guest snapshot không bị gán sang account khác.
- Lượt xem phát sinh sau khi sync snapshot bắt đầu được lưu tách biệt; successful acknowledgement chỉ dọn đúng snapshot của attempt đó.
- Danh sách lấy tình trạng sản phẩm hiện hành; Wishlist/lịch sử không lưu giá bán cũ như order snapshot.
- Feature này không tự thêm xử lý đồng bộ Wishlist guest, ưu đãi, thông báo, so sánh sản phẩm hoặc thay đổi checkout.
