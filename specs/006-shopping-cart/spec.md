# Feature Specification: Giỏ hàng

**Feature Branch**: `006-shopping-cart`

**Created**: 2026-10-22

**Status**: Implemented for guest/CUSTOMER cart, merge, stock gate, shared drawer, manual batch save and responsive quantity UI. Convergence tasks T053–T056 are resolved. The owner approved a bounded historical-evidence exception for T044's missing pre-UI baseline and T049's incomplete pre-UI baseline on 2026-10-27; the limitations remain disclosed and no full test-first compliance is claimed. Functional requirements and current tests are still required; the exception applies to neither new work nor other gaps.

**Input**: User description: “Cho guest và CUSTOMER thêm sản phẩm/biến thể vào giỏ, xem và cập nhật số lượng hoặc xóa dòng; giỏ CUSTOMER được lưu theo tài khoản để sử dụng lại sau khi đăng nhập trên thiết bị khác; khi guest đăng nhập CUSTOMER thì gộp guest cart với cart tài khoản. Chỉ CUSTOMER dùng cart khi đã đăng nhập; STAFF/ADMIN không có quyền cart. Giỏ không chốt giá và không giữ/trừ tồn. Chưa làm checkout, đơn hàng hoặc thanh toán.”

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Guest chọn sản phẩm vào giỏ (Priority: P1)

Khách đang duyệt sản phẩm có thể chọn một biến thể đang hoạt động và số lượng hợp lệ để thêm vào giỏ mà không phải đăng nhập. Guest có thể mở giỏ, xem các dòng và tiếp tục duyệt sản phẩm.

**Why this priority**: Thêm hàng vào giỏ là hành trình mua sắm chính; guest browse hiện đã được hỗ trợ và không nên buộc tạo tài khoản chỉ để lưu lựa chọn.

**Independent Test**: Không có phiên đăng nhập, mở chi tiết sản phẩm, thêm một biến thể hoạt động, mở `/cart`, tải lại trang và kiểm tra đúng biến thể/số lượng được giữ trong ngữ cảnh guest hiện tại. Kiểm tra biến thể inactive hoặc số lượng không hợp lệ bị từ chối.

**Acceptance Scenarios**:

1. **Given** guest đang xem một sản phẩm có biến thể hoạt động, **When** thêm biến thể với số lượng nguyên dương hợp lệ, **Then** giỏ có đúng một dòng gắn với variant/SKU đó và không tạo đơn hoặc giữ hàng.
2. **Given** cùng biến thể đã có trong giỏ, **When** guest thêm tiếp biến thể đó, **Then** giỏ cập nhật dòng tương ứng thay vì tạo các dòng trùng cho cùng variant.
3. **Given** guest tải lại hoặc quay lại giỏ trong cùng ngữ cảnh trình duyệt, **When** `/cart` tải xong, **Then** các lựa chọn guest trước đó vẫn được thể hiện; không tuyên bố giỏ guest được đồng bộ giữa thiết bị.
4. **Given** biến thể inactive/không tồn tại hoặc số lượng không hợp lệ, **When** guest gửi yêu cầu thêm, **Then** thao tác bị từ chối với thông báo rõ và giỏ hiện có không bị thay đổi một phần.

---

### User Story 2 - CUSTOMER quản lý giỏ đã lưu (Priority: P1)

CUSTOMER có thể thêm biến thể, xem giỏ của chính mình, thay đổi số lượng và xóa dòng. Giỏ được lưu theo tài khoản để tiếp tục sử dụng sau khi đăng nhập lại hoặc trên thiết bị khác.

**Why this priority**: Lưu giỏ theo tài khoản giúp khách quay lại với lựa chọn của mình; backend phải ràng buộc dữ liệu với đúng CUSTOMER.

**Independent Test**: CUSTOMER đăng nhập, thêm biến thể, thay đổi số lượng hoặc xóa dòng, đăng xuất/đăng nhập lại hoặc dùng phiên kiểm thử độc lập cùng tài khoản rồi xác minh các thay đổi được lưu. CUSTOMER khác không thể đọc hoặc sửa giỏ đó.

**Acceptance Scenarios**:

1. **Given** CUSTOMER đã đăng nhập và biến thể còn hoạt động, **When** thêm biến thể cùng số lượng hợp lệ, **Then** dòng giỏ được lưu vào giỏ của đúng tài khoản.
2. **Given** CUSTOMER có các dòng trong giỏ, **When** cập nhật số lượng hợp lệ hoặc xóa một dòng, **Then** chỉ dòng tương ứng thay đổi và kết quả vẫn còn sau lần đăng nhập kế tiếp.
3. **Given** CUSTOMER gửi số lượng không hợp lệ hoặc biến thể không còn hoạt động, **When** cập nhật giỏ, **Then** backend từ chối cập nhật sai và trả trạng thái đủ rõ để người dùng sửa lựa chọn.
4. **Given** một CUSTOMER cố đọc hoặc thay đổi giỏ của tài khoản khác, **When** gửi yêu cầu trực tiếp, **Then** backend từ chối; ẩn điều hướng trên giao diện không thay thế kiểm tra quyền sở hữu.

---

### User Story 3 - Gộp guest cart khi đăng nhập CUSTOMER (Priority: P1)

Guest đã có lựa chọn trong giỏ khi đăng nhập hoặc đăng ký và đăng nhập thành công với vai trò CUSTOMER sẽ nhận một giỏ kết hợp với giỏ đã lưu của tài khoản. Lựa chọn của cả hai phía không bị mất âm thầm.

**Why this priority**: Đây là quyết định đã chốt cho hành trình guest-to-customer; không gộp đúng sẽ làm mất lựa chọn đã tích lũy hoặc tạo dòng trùng.

**Independent Test**: Chuẩn bị guest cart và account cart có cả variant trùng lẫn khác nhau, đăng nhập CUSTOMER, rồi xác minh giỏ kết quả chứa các dòng của cả hai; variant trùng thành một dòng với tổng số lượng. Thử lại luồng hoặc tải lại để xác nhận không gộp lặp.

**Acceptance Scenarios**:

1. **Given** guest cart và cart CUSTOMER đều có dòng, **When** guest đăng nhập CUSTOMER, **Then** dòng khác variant được giữ lại và các dòng cùng variant được gộp thành một dòng với số lượng cộng lại.
2. **Given** việc gộp thành công, **When** CUSTOMER xem giỏ trên phiên hiện tại hoặc đăng nhập lại, **Then** cart tài khoản đã chứa kết quả gộp và guest cart không bị cộng lặp lần nữa.
3. **Given** một item guest không còn biến thể hợp lệ khi đăng nhập, **When** cart được gộp, **Then** không loại bỏ lựa chọn mà không báo; CUSTOMER được thông báo để xem hoặc xử lý dòng không khả dụng.
4. **Given** đăng nhập thành công với role STAFF hoặc ADMIN, **When** trước đó trình duyệt có guest cart, **Then** không chuyển dữ liệu đó thành cart của STAFF/ADMIN và các role này không được truy cập cart.
5. **Given** merge làm số lượng một variant vượt tồn khả dụng hoặc variant/sản phẩm/category không còn khả dụng, **When** guest cart được gộp, **Then** merge vẫn giữ nguyên số lượng và dòng hàng, đánh dấu rõ tình trạng cùng lý do; không tự giảm số lượng hoặc bỏ dòng.
6. **Given** CUSTOMER xóa một variant trước khi merge nhưng guest cart vẫn còn variant đó, **When** merge commit sau thao tác xóa, **Then** dòng guest được thêm vào cart CUSTOMER theo thứ tự commit hợp lệ; nếu merge commit trước, lệnh xóa dùng version cũ bị conflict và chỉ được áp dụng sau khi tải cart/version mới.
7. **Given** guest xóa một variant trước khi merge, **When** merge commit sau thao tác xóa, **Then** dòng guest đã xóa không được merge (trừ khi variant còn trong cart CUSTOMER); nếu merge commit trước, guest DELETE dùng token/version cũ bị từ chối và không xóa dòng CUSTOMER đã merge.

---

### User Story 4 - Xem giá hiện hành và trạng thái lựa chọn (Priority: P2)

Người dùng cart xem sản phẩm/biến thể, số lượng, giá hiện hành của biến thể và trạng thái khả dụng theo dữ liệu mới nhất. Cart không phải xác nhận hàng còn bán được hoặc chốt số tiền.

**Why this priority**: Giá/trạng thái có thể đổi sau khi thêm giỏ; hiển thị đúng giúp người dùng nhận biết lựa chọn cần xem lại mà không biến cart thành cam kết checkout.

**Independent Test**: Thay đổi giá hoặc trạng thái biến thể sau khi thêm vào cart, tải lại cart và xác minh giá/trạng thái được lấy lại; xác minh tổng hiển thị được tính từ giá hiện hành, không dùng giá cũ do client gửi.

**Acceptance Scenarios**:

1. **Given** giá biến thể đổi sau khi được thêm, **When** cart được tải lại, **Then** hiển thị giá hiện hành và không coi giá cũ là đã chốt.
2. **Given** biến thể hoặc sản phẩm không còn khả dụng, **When** cart hiển thị dòng đó, **Then** trạng thái không khả dụng được nêu rõ và người dùng có thể xử lý dòng; không báo có thể mua.
3. **Given** tồn kho thay đổi, **When** cart được xem hoặc sửa, **Then** cart không giữ hàng; số lượng khả dụng chỉ là thông tin hiện thời và checkout tương lai phải kiểm tra lại.

---

### User Story 5 - Thêm lựa chọn còn lượng có thể bán (Priority: P1)

Guest/CUSTOMER chỉ thêm mới hoặc tăng một dòng đến lượng có thể bán hiện tại. Backend so sánh số lượng mục tiêu sau thao tác với `onHand - reserved`; frontend không tự quyết định lượng tồn. Nếu tồn không đủ hoặc chưa được xác nhận, không thay đổi giỏ và trả dữ liệu backend để giải thích lượng trong giỏ/yêu cầu/giới hạn thêm.

**Owner decision — 2026-10-23**: Đây là quy tắc cho thêm/tăng. Nếu một dòng hiện có trở nên vượt tồn do inventory giảm hoặc merge, người dùng vẫn được giảm (kể cả khi kết quả còn vượt tồn) hoặc xóa. Merge tiếp tục cộng và giữ nguyên mọi dòng/số lượng, kể cả vượt tồn/không khả dụng. Không có thao tác cart nào giữ/trừ tồn; tồn có thể đổi ngay sau lần kiểm tra.

**Independent Test**: Trên guarded `_test`, thêm trong tồn, từ chối thêm mới vượt tồn, từ chối tăng dòng hiện có vượt tồn với giỏ/version/inventory giữ nguyên, cho giảm dòng đang vượt tồn và xác minh merge vẫn giữ nguyên lượng vượt tồn. Gửi hai request cùng cart version và xác minh chỉ một thay đổi commit, request còn lại nhận conflict mà không ghi đè.

**Acceptance Scenarios**:

1. **Given** variant/public product còn tồn đã xác nhận, **When** thêm số lượng làm tổng trong cart không vượt available, **Then** API lưu đúng giá trị mục tiêu và không sửa balance/reserved/movement.
2. **Given** số lượng đang có và số muốn thêm làm tổng vượt available, **When** API nhận mutation, **Then** trả lỗi có available hiện tại, current cart quantity, requested addition và maximum addition; cart items/version và inventory không đổi.
3. **Given** dòng cart vượt tồn do inventory giảm/merge, **When** người dùng giảm số lượng hoặc xóa, **Then** thao tác được chấp nhận dù số lượng sau giảm vẫn vượt tồn; tăng tiếp bị từ chối.
4. **Given** tồn chưa xác nhận hoặc catalog không còn khả dụng, **When** thêm/tăng, **Then** backend từ chối; dòng cũ không mất và lỗi không khai tồn chưa xác nhận là zero.
5. **Given** hai writer dùng cùng owner/cart/version, **When** cùng tăng, **Then** một mutation commit, mutation còn lại conflict và không làm mất hoặc cộng lặp lựa chọn.

---

### User Story 6 - Sửa nhiều số lượng rồi lưu một lần (Priority: P1)

Trên `/cart`, guest/CUSTOMER thay đổi số lượng draft ở nhiều dòng. Chỉ nút “Cập nhật giỏ hàng” gửi một batch tới backend; Enter, blur và nút +/- không tự gọi API. Backend kiểm tra toàn bộ batch theo owner/cart/version và tồn hiện tại rồi cập nhật nguyên tử. Lỗi giữ draft, chỉ rõ dòng; conflict không tự ghi đè. Rời route khi còn draft dùng `useUnsavedNavigationGuard` và `UnsavedNavigationDialog` chung.

**Independent Test**: Mở giỏ có ít nhất hai dòng; thử cộng/trừ/nhập số nhiều lần và xác minh không có API write; bấm Save một lần và xác minh đúng một PUT batch. Thử batch có một dòng vượt stock/invalid và xác minh cả giỏ/version không đổi, draft còn, lỗi được gắn đúng dòng. Thử conflict từ tab khác, remove một dòng khi dòng khác có draft, và Back/link khi còn draft.

**Acceptance Scenarios**:

1. **Given** một hay nhiều dòng đang có draft hợp lệ, **When** người dùng bấm +/- hoặc nhập số rồi bấm Enter/blur, **Then** chỉ draft frontend đổi và không gọi API.
2. **Given** draft hợp lệ trên nhiều dòng, **When** bấm “Cập nhật giỏ hàng”, **Then** đúng một request batch lưu tất cả, version tăng một lần; response backend đồng bộ draft, totals, header và drawer.
3. **Given** một dòng trong batch sai hoặc vượt tồn hiện tại, **When** gửi batch, **Then** backend từ chối toàn bộ, không dòng nào hoặc inventory/version bị ghi một phần; tất cả draft được giữ và lỗi hiển thị ở dòng liên quan.
4. **Given** tab khác đã cập nhật cart/version, **When** batch dùng version cũ, **Then** conflict không tự retry/ghi đè; draft vẫn giữ và người dùng có thể tải lại có chủ đích.
5. **Given** nhiều draft và người dùng xóa một dòng, **When** DELETE thành công, **Then** chỉ draft của dòng bị xóa bị bỏ; draft của các dòng còn lại giữ nguyên và tiếp tục dùng server version mới sau lần xóa.
6. **Given** draft chưa lưu, **When** đi link nội bộ hoặc Back/Forward, **Then** shared unsaved-navigation dialog cho chọn ở lại hoặc bỏ thay đổi/rời đúng đích; reload/đóng tab dùng browser beforeunload warning.
7. **Given** `/cart` có nhiều dòng, **When** người dùng chỉnh số lượng, **Then** trạng thái lưu/đang lưu/thành công/lỗi chung cùng thông báo chưa lưu và saved-total explanation nằm dưới dòng cuối trong cột danh sách; phía trên danh sách chỉ có số lượng sản phẩm. Lỗi theo dòng vẫn nằm dưới đúng sản phẩm.
8. **Given** người dùng mở stepper trên product detail hoặc `/cart`, **When** quantity controls hiển thị ở desktop/mobile, **Then** ba phần −/số lượng/+ ghép liền nhau, cùng 44×44px, chỉ bo góc ngoài, nhập trực tiếp/label/focus/disabled giữ nguyên và số nhiều chữ số không bị che.

---

### Edge Cases

- Cùng variant được thêm liên tục, cập nhật đồng thời hoặc gửi lại do client retry; không tạo dòng trùng hoặc tăng số lượng ngoài ý muốn.
- Guest chuyển sang đăng nhập CUSTOMER khi cả hai giỏ có cùng variant; merge chỉ cộng một lần.
- CUSTOMER hoặc guest sửa/xóa dòng đồng thời với merge; kết quả phải theo một thứ tự commit hợp lệ, không mất cập nhật và không làm sống lại cart đã consume.
- Guest đăng nhập STAFF/ADMIN; không tạo hoặc mở cart được bảo vệ theo role CUSTOMER.
- Guest cart mất/ngữ cảnh trình duyệt không còn; không ảnh hưởng dữ liệu cart đã lưu của CUSTOMER.
- Token guest cũ được dùng lại sau merge, sau expiry hoặc sau khi tombstone bị TTL dọn.
- GET/mutation chạy sát hạn guest cart, bao gồm `now === expiresAt`, mutation thất bại, no-op retry và mutation thành công gia hạn hạn.
- Product/variant bị inactive, discontinued, bị xóa hoặc không thể đọc khi cart đang chứa nó.
- Giá biến thể đổi hoặc inventory thay đổi giữa lúc thêm vào và lúc xem lại cart.
- Số lượng bằng không, âm, phân số, quá lớn hoặc vượt giới hạn hợp lệ.
- API lỗi hoặc phiên CUSTOMER hết hạn trong lúc thêm/cập nhật/xóa; giao diện không báo thành công giả và cho phép thử lại an toàn.
- Hai thiết bị cùng sửa cart tài khoản; phản hồi cần phản ánh dữ liệu đã được lưu, không âm thầm ghi đè thao tác khác.
- Cart rỗng, catalog lỗi hoặc một dòng không khả dụng trong cart có nhiều dòng.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Hệ thống MUST cho guest và CUSTOMER chọn đúng biến thể/SKU cùng số lượng nguyên dương hợp lệ để thêm vào cart.
- **FR-002**: Hệ thống MUST cho phép người dùng có quyền xem cart, thay đổi số lượng và xóa dòng; mỗi variant chỉ có tối đa một dòng trong cùng cart.
- **FR-003**: Cart CUSTOMER MUST được lưu theo tài khoản để sẵn dùng sau khi đăng nhập lại và trên thiết bị khác. Backend MUST chỉ cho CUSTOMER thao tác cart gắn với chính tài khoản đó.
- **FR-004**: Guest MUST có thể dùng cart mà không đăng nhập. Guest cart được duy trì trong ngữ cảnh trình duyệt hiện tại; đồng bộ đa thiết bị cho guest không thuộc phạm vi đã chốt.
- **FR-005**: Khi guest đăng nhập thành công với role CUSTOMER, hệ thống MUST gộp guest cart vào cart tài khoản; variant khác nhau được giữ, variant trùng hợp thành một dòng với số lượng cộng lại. Gộp thành công MUST không lặp khi retry/tải lại.
- **FR-006**: STAFF và ADMIN MUST NOT được phép truy cập hoặc sửa cart với tư cách tài khoản đăng nhập; backend MUST từ chối trực tiếp kể cả khi UI ẩn lối vào. Đăng nhập STAFF/ADMIN MUST NOT gắn guest cart với tài khoản đó.
- **FR-007**: Backend MUST kiểm tra biến thể tồn tại và số lượng hợp lệ khi thêm/cập nhật. Dữ liệu catalog và inventory hiện tại quyết định trạng thái dòng: vượt tồn khả dụng, variant inactive, sản phẩm discontinued hoặc category path bị ẩn MUST được giữ nguyên và gắn trạng thái/lý do; hệ thống MUST NOT tự giảm số lượng hoặc bỏ dòng. Riêng thao tác thêm/tăng phải tuân FR-016; giảm hoặc xóa dòng vượt tồn vẫn được phép. Cart mutation MUST NOT khẳng định rằng số lượng vượt khả dụng có thể được mua.
- **FR-008**: Giá trong cart MUST phản ánh giá hiện hành từ catalog; cart MUST NOT chốt giá, phí giao hàng hoặc tổng phải trả. Mọi giá trị client gửi MUST NOT là căn cứ chính thức.
- **FR-009**: Cart MUST NOT giữ, trừ hoặc giải phóng tồn. Việc thêm hoặc sửa cart MUST NOT tạo đơn, payment hay kết quả checkout một phần. Checkout tương lai chịu trách nhiệm kiểm tra lại biến thể, giá và tồn.
- **FR-010**: Màn hình `/cart` MUST được nối với StorefrontLayout và có lối vào/ra phù hợp trên storefront. Guest và CUSTOMER được vào; STAFF/ADMIN tuân theo chính sách role hiện có và không render cart cho role không được phép.
- **FR-011**: Giao diện MUST có loading, empty, error/retry và feedback thành công phù hợp; cập nhật thất bại MUST không báo thành công giả. Cart MUST hỗ trợ viewport desktop/mobile, bàn phím, focus-visible và các UI guidelines hiện có.
- **FR-012**: Feature MUST NOT bao gồm guest checkout, địa chỉ giao hàng, tính phí, tạo đơn, thanh toán, khuyến mãi, giữ hàng hoặc thay đổi D-01–D-04.
- **FR-013**: Mutation guest/CUSTOMER và merge MUST được tuần tự hóa bằng trạng thái/version. Nếu mutation commit trước merge, merge MUST đọc trạng thái mới nhất và bảo toàn cập nhật. Nếu merge commit trước, mutation dùng version hoặc guest token cũ MUST bị từ chối bằng conflict/stale-context, MUST NOT ghi đè cart CUSTOMER hoặc làm sống lại guest cart. Mutation MUST gửi `expectedOwner`, `expectedCartId` và `expectedVersion` như context/version preconditions, không phải quyền; backend MUST resolve cart từ principal/token hiện tại rồi so sánh các preconditions trước khi ghi. Cart ID không được dùng làm owner lookup/authorization. Nếu principal/cart context backend khác context lúc người dùng tạo mutation, từ chối trước khi ghi vào cart khác. CUSTOMER delete trước merge nhưng guest còn variant thì guest line có thể được thêm lại; guest delete trước merge làm dòng guest đó không được gộp (trừ dòng cùng variant sẵn có ở CUSTOMER). Nếu merge đã commit trước, mutation cũ của cả hai owner không thay đổi cart đã gộp.
- **FR-014**: Guest token gắn với cart `MERGED`, `EXPIRED` hoặc không còn document MUST NOT được tái sử dụng để tạo/nhận cart mới bằng cùng token/digest, gộp lần nữa hoặc truy cập cart CUSTOMER. GET guest với token cũ MUST xóa/thay cookie cũ, cấp token mới độc lập và trả cart guest rỗng cùng trạng thái giải thích tổng quát. Mutation trong guest context với token cũ MUST trả lỗi stale rõ ràng, không tự áp dụng lên context mới; client phải tải lại cart trước khi retry. Nếu auth/account context đã đổi, precondition phải trả `CART_CONTEXT_CHANGED` và không ghi vào cart mới. Merge retry của đúng CUSTOMER không tạo thêm hiệu ứng; đăng nhập CUSTOMER khác không được nhận guest cart đã merge cho CUSTOMER trước.
- **FR-015**: Guest cart hết hạn sau 30 ngày không hoạt động. Chủ dự án xác nhận thời hạn này: inactivity tính từ lúc tạo cart hoặc mutation thành công có thay đổi nội dung gần nhất; GET, mutation thất bại, conflict và retry/no-op không gia hạn. Cấu hình mặc định `GUEST_CART_INACTIVITY_DAYS` MUST là 30; cơ chế config có thể giữ nhưng không thay đổi policy 30 ngày nếu không có quyết định mới của chủ dự án. Deadline được kiểm tra phía server tại mọi thao tác; tại `now >= expiresAt`, cart chuyển sang EXPIRED tối đa một lần, không gia hạn hoặc đổi items. TTL chỉ cleanup trễ.
- **FR-016 — owner decision 2026-10-23**: Backend MUST reject a new line or quantity increase when requested final line quantity exceeds current sellable availability (`onHand - reserved`) for an active/public catalog item with recorded inventory. It MUST return server-derived availability, existing cart quantity, requested addition and maximum currently addable quantity. Unknown/uninitialized stock or unavailable catalog MUST reject add/increase with an explicit reason. A quantity decrease or remove MUST remain allowed for an existing over-stock/unavailable line. Merge MUST continue preserving full quantities and unavailable lines regardless of current stock. This check MUST NOT reserve/decrement stock; a later inventory change may make the cart unavailable and checkout must revalidate. Mutations still use existing cart owner/version compare-and-set and conflicting writers do not overwrite each other.
- **FR-017**: Storefront header cart action MUST open a shared right-side modal drawer without changing route. The drawer MUST distinguish loading/empty/error/non-empty; only explicit “Xem giỏ hàng” navigation closes it and goes to `/cart`. Opening refreshes current cart; successful product add opens it only after its mutation succeeds. `/cart` remains directly navigable/reloadable. Guest/CUSTOMER only; STAFF/ADMIN policy remains unchanged.
- **FR-018**: `/cart` MUST use a two-column desktop product-list/backend-calculated summary layout and stack list before summary on mobile. Item-level price/stock/mutation warnings span the full row below the primary fields. Summary MUST disclose unavailable/invalid-price exclusions and MUST NOT imply shipping/checkout totals or unsupported discounts, wishlist, delivery promises, or checkout.
- **FR-019 — owner decision (2026-10-23)**: Quantity controls on `/cart` MUST edit local draft state only. +/-/input/Enter/blur MUST NOT send cart mutation requests. A visible “Cập nhật giỏ hàng” action MUST send one batch containing dirty line targets. Button MUST be disabled when there is no dirty value, any draft is invalid, or batch is pending. While dirty, show “Có thay đổi chưa lưu” and state that displayed subtotal still reflects saved quantities. A successful backend response replaces cart/totals/header/drawer state; failure/conflict preserves drafts and shows line-specific errors; no partial batch writes are allowed.
- **FR-020**: Batch save MUST resolve the authenticated guest/CUSTOMER cart and compare `expectedOwner`, `expectedCartId`, and `expectedVersion` as preconditions. Backend validates every changed line and stock/catalog rule before its single cart document compare-and-set write. Batch must change all requested lines in one cart version increment or change none. Stale version/context conflicts MUST NOT retry automatically or overwrite another writer. Removing one line while other draft values exist MUST discard only the removed line's draft and preserve remaining drafts against the latest returned server cart/version.
- **FR-021**: When any valid quantity draft remains, `/cart` MUST use the shared `useUnsavedNavigationGuard` and `UnsavedNavigationDialog` so internal links and Back/Forward offer Stay/Discard and follow the actual requested destination; browser beforeunload warning protects reload/close. No new navigation-guard implementation may be created for cart.
- **FR-022 — owner UI refinement (2026-10-23)**: On `/cart`, the product count is the only preamble above the item list. The common batch pending/success/error feedback, unsaved notice, saved-total explanation and “Cập nhật giỏ hàng” action MUST appear below the last item inside the list column; the unsaved notice and explanation sit immediately above Save. Per-line errors remain with their row. Save aligns left on desktop and fits mobile as a full-width action.
- **FR-023 — owner UI refinement (2026-10-23)**: The shared `QuantityStepper` used on product detail and `/cart` MUST render joined minus/input/plus cells of equal 44×44px size with only the group’s outer corners rounded. Keep direct text entry, accessible labels, focus and disabled states; do not show native number spinners, and ensure multi-digit values remain readable. This presentation change MUST NOT alter draft/manual-save behavior or API/business logic.

### Key Entities *(include if data is involved)*

- **Cart**: các lựa chọn mua hàng thuộc CUSTOMER hoặc ngữ cảnh guest; CUSTOMER cart được lưu theo account.
- **Cart item**: một biến thể/SKU và số lượng được chọn; không phải reservation hay cam kết giá.
- **Guest cart context**: ngữ cảnh trình duyệt chưa đăng nhập, có thể được chuyển vào cart CUSTOMER theo quy tắc merge khi đăng nhập CUSTOMER.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Guest có thể thêm, xem, cập nhật và xóa lựa chọn cart mà không cần đăng nhập; thao tác hoàn thành có trạng thái rõ ràng và không tạo đơn/giữ hàng.
- **SC-002**: CUSTOMER đăng nhập lại hoặc dùng thiết bị khác có thể xem cart đã lưu của chính tài khoản; không thể truy cập cart CUSTOMER khác.
- **SC-003**: Khi guest đăng nhập CUSTOMER, tất cả dòng hợp lệ được hợp nhất đúng một lần; variant trùng trở thành một dòng với số lượng tổng, không mất dòng im lặng.
- **SC-004**: Mọi giá hiển thị là giá hiện hành; thay đổi catalog/tồn sau khi thêm giỏ không bị thể hiện như giá chốt hoặc hàng đã giữ.
- **SC-005**: STAFF/ADMIN không thể đọc hoặc sửa cart bằng UI hoặc yêu cầu trực tiếp.
- **SC-006**: Cart dùng được ở viewport 1280px và 360px, không tràn ngang; loading/empty/error/feedback và hành động chính có thể thao tác bằng bàn phím.
- **SC-007**: Sửa/xóa guest hoặc CUSTOMER cart tranh chấp với merge luôn cho kết quả tuần tự: mutation trước được merge bao gồm; merge trước khiến mutation version/token cũ bị từ chối, không mất cập nhật hoặc có hai hiệu ứng.
- **SC-008**: Token guest MERGED/EXPIRED/unknown không thể khôi phục cart cũ hoặc truy cập cart CUSTOMER; GET tạo context mới có thông báo và mọi mutation token cũ đều bị từ chối.
- **SC-009**: Guest expiry được kiểm tra trước/đúng/sau deadline theo clock server; chỉ state-changing mutation thành công gia hạn, còn GET/no-op/retry/failure không gia hạn.
- **SC-010**: Add/increase requests over current recorded sellable availability are rejected with explanatory server quantities, without cart/version/inventory changes; reductions/removal of existing over-stock rows remain possible, and merge still preserves full quantities.
- **SC-011**: Header opens a refreshed shared cart drawer without navigation; loading/empty/error/content and last-row removal are distinct, role access remains guest/CUSTOMER only, and `/cart` direct/reload works at desktop/mobile.
- **SC-012**: Editing multiple cart rows triggers zero write requests until “Cập nhật giỏ hàng”; one valid save sends one batch and increments version once. Invalid/over-stock batch changes no item/version/inventory and retains all drafts; conflict preserves drafts without auto-overwrite.
- **SC-013**: Removing one draft line preserves all other draft values, and internal link/Back/Forward/reload with drafts invokes the shared unsaved-change protection.
- **SC-014**: In dirty multi-line desktop/mobile cart screenshots, the common batch area is below the final row, per-row errors stay under their item, and the product list preamble contains only item count.
- **SC-015**: All shared stepper cells measure 44×44px, are contiguous with outer-only rounding, show a five-digit test value, and preserve keyboard/input semantics on product detail and `/cart`.

## Assumptions

### Decisions confirmed by project owner

- Guest được sử dụng cart.
- Cart CUSTOMER lưu theo tài khoản, dùng lại được sau khi đăng nhập lại và trên thiết bị khác.
- Khi guest đăng nhập CUSTOMER, cart guest được gộp vào cart tài khoản; variant trùng cộng số lượng.
- Nếu dòng sau merge vượt tồn khả dụng hoặc SKU/sản phẩm/category không còn khả dụng, giữ nguyên số lượng và dòng, đánh dấu rõ trạng thái/lý do; không tự bỏ hoặc giảm số lượng.
- Guest cart inactivity là 30 ngày theo định nghĩa FR-015; server config default được giữ ở 30 ngày. Đây là quyết định đã được chủ dự án xác nhận, không còn là proposal.
- Chỉ role CUSTOMER dùng cart khi đã đăng nhập; STAFF/ADMIN không có quyền cart.
- Chủ dự án ngày 2026-10-23 xác nhận kiểm tra tồn trước khi thêm/tăng: tính số lượng cuối cùng trong dòng; từ chối vượt tồn với số liệu backend; vẫn cho giảm/xóa dòng đang vượt tồn; merge giữ nguyên số lượng; không giữ/trừ tồn.
- Chủ dự án yêu cầu header mở drawer chung, page summary hai cột và trạng thái riêng theo ảnh tham khảo; đây là trải nghiệm được duyệt cho feature 006.
- R-04 yêu cầu dòng cart gắn variant/SKU; cart không tạo order/hold, backend kiểm tra lại ở checkout tương lai.
- D-01–D-04 không đổi.
- Cart availability decision dated 2026-10-23 applies to add/increase only; reduction/removal of pre-existing over-stock lines and preservation during merge remain allowed.

### Proposal/assumption to validate during planning

- Guest cart được duy trì qua reload trong ngữ cảnh trình duyệt hiện tại; storage/identity là thiết kế kỹ thuật. Guest retention policy 30 ngày đã được chốt theo FR-015; config có thể giữ nhưng default phải là 30.
- Mỗi cart có tối đa một dòng cho một variant; các lần thêm cùng variant cập nhật dòng đó. Việc cộng số lượng khi guest merge là hành vi đã nêu trong spec để tránh nhân đôi dòng.
- Dòng không khả dụng được giữ và gắn trạng thái để CUSTOMER/guest xử lý, không bị xóa âm thầm.
- Giỏ chỉ hiển thị dữ liệu giá/trạng thái catalog hiện hành; mọi giới hạn số lượng cụ thể cần dựa trên quy tắc hiện có/được thống nhất trong plan, không tự tạo giới hạn nghiệp vụ mới.

### Scope boundaries

- Guest checkout nằm ngoài feature 006. Owner decision 2026-10-27 cho feature 007 chốt checkout yêu cầu CUSTOMER đăng nhập và đặt toàn bộ cart; cart feature không tự tạo order hoặc reservation.
- Phí giao hàng và mức phí thực tế chưa có; checkout không thuộc feature này. Q-01 tiếp tục mở.
- Cart API/model, guarded tests, guest/CUSTOMER storage, merge and manual batch endpoint are implemented in this feature; the proposed storage/TTL/transaction choices are detailed in `data-model.md` and `plan.md` and do not change owner decisions.
- Không thay đổi auth/session policy, catalog rules, inventory balances, order/payment/refund, D-01–D-04.
