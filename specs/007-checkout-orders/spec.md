# Feature Specification: Checkout và đơn hàng

**Bổ sung R-10 ngày 15/12/2026 — phiếu bán hàng ADMIN:** Ở `/admin/orders/:id`, tải CSV/PDF chỉ để lưu/in từ snapshot đơn và tóm tắt tài chính API ADMIN tại lúc xuất. Giữ giá chính thức đã lưu, phí/giảm giá/tổng; ghi trạng thái thanh toán và khoản hoàn riêng. Không gọi là hóa đơn điện tử/VAT, không phát sinh ghi order/payment, từ chối xuất nếu dữ liệu tiền thiếu hoặc không khớp. Không thay quyền truy cập chi tiết đơn.
**Điều chỉnh tiếp R-10 cùng ngày:** ADMIN bấm “Xem trước phiếu bán hàng” để dựng và xem PDF, sau đó mới chọn CSV/PDF hoặc mở PDF trong tab mới để in; không tải hoặc in tự động khi mở xem trước.
**Điều chỉnh UI mới nhất:** PDF tải/in từ thanh công cụ trình xem nhúng; header phiếu chỉ có Đóng, không có CSV hay hai nút PDF/In lặp lại. Mô tả CSV của phiếu ở các dòng trên là lịch sử.

**Feature Branch**: `007-checkout-orders`

**Created**: 2026-10-27

**Status at feature 007 completion**: Implemented within feature 007 scope (T001–T059 checked). Quote/review, shipping group/SKU configuration, internal order/reservation service, customer order reads/cancel/expiry, Admin order/shipping workflows and the Decision 19 parser/importer have implementation and test coverage. The original dev import on 2026-11-02 contained 34 localities but no rates/service states; no production locality/rate data was loaded. At that time public order-create/payment was deferred to feature 008. The narrowly scoped T048/T049 baseline exception and its limitation are recorded in `docs/STATUS.md`; no historical behavioral red baseline is claimed.

**Dev data update 2026-11-24**: After Windows reinstall, the owner authorized a fresh local import of all 34 Decision 19 localities and illustrative `demoOnly` base rates for all of them: 2 × 10,000, 4 × 20,000, 28 × 30,000 VND. These amounts were chosen for local presentation, not approved business rates. The per-SKU group surcharge is separate. No production data or real provider transaction was created; see `docs/STATUS.md` for exact mapping, backup and test evidence.

**Input**: User description: “Quản lý phí giao hàng bằng cấu hình database dưới `/admin/shipping`, tách danh mục tỉnh/thành khỏi rate/service status, dùng mã ổn định từ nguồn chính thức và không hardcode. Checkout dành cho CUSTOMER đăng nhập, đặt toàn bộ cart, nhận địa chỉ giao, kiểm tra giá/tồn/phí backend và yêu cầu xác nhận lại khi breakdown đổi. Tạo order snapshot và giữ tồn nguyên tử/idempotent, xem order theo quyền, hủy order chưa thanh toán/giải phóng đúng một lần, tự hủy order hết hạn dù worker trễ/restart, bảo toàn cart race. Giữ D-01–D-05 và một kho. Payment integration tách feature kế tiếp; không giả lập thành công hay tạo order chờ tiền khi chưa có handoff.”

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Rà soát và xác nhận checkout (Priority: P1)

CUSTOMER đã đăng nhập rà soát toàn bộ cart, nhập người nhận/địa chỉ giao hàng và xem báo giá hiện hành. Trong 007 khách chỉ quote/review; chưa có thao tác tạo đơn công khai khi payment handoff chưa sẵn sàng. Khi payment feature sau cung cấp handoff thật, toàn bộ cart của CUSTOMER sẽ được gửi cùng một order. Guest không checkout.

**Why this priority**: Đây là bước xác nhận khách thấy giá/phí và tình trạng giỏ hiện hành trước mọi nghĩa vụ mua hàng; mọi dữ liệu tiền và tồn phải được xác minh lại phía server.

**Independent Test**: CUSTOMER có cart và guarded `_test` fixture locality/rate/group; mở checkout, nhập thông tin giao hàng, xem breakdown backend; đổi giá hoặc phí rồi xác minh quote mới yêu cầu review lại và không ghi order/hold/cart. Không có catalogue ứng dụng hoạt động thì quote hiển thị unavailable. Kết quả này không xác nhận purchase end-to-end.

**Acceptance Scenarios**:

1. **Given** CUSTOMER đã đăng nhập và cart có các dòng, **When** mở checkout, **Then** toàn bộ cart được rà soát cùng biểu mẫu người nhận/địa chỉ và quote hiện hành; guest được yêu cầu đăng nhập trước khi quote.
2. **Given** catalog, tồn và phí chưa đổi kể từ quote, **When** CUSTOMER review/confirm quote, **Then** backend xác nhận quote vẫn mới nhưng 007 không tạo order/hold công khai khi chưa có payment handoff.
3. **Given** giá, phí nền, phụ phí nhóm hoặc gán nhóm SKU thay đổi so với quote vừa hiển thị, **When** CUSTOMER review lại, **Then** không tạo order/hold theo breakdown cũ; hiển thị quote mới và chờ khách xác nhận lại quote đó, kể cả khi tổng cuối tình cờ bằng nhau nhưng thành phần đã đổi.
4. **Given** dòng có SKU/catalog không còn mua được, tồn chưa được xác nhận hoặc không đủ, **When** CUSTOMER yêu cầu quote/review, **Then** không tạo order hoặc hold một phần; chỉ rõ dòng cần xử lý.
5. **Given** địa chỉ thuộc địa phương chưa có verified catalogue, chưa cấu hình phí hoặc không phục vụ, **When** CUSTOMER yêu cầu quote, **Then** backend trả unavailable và không tạo order/hold; thiếu cấu hình không được coi là 0 VND.
6. **Given** cart có một món hoặc nhiều SKU thuộc cùng/khác group, **When** mở fee breakdown, **Then** phí nền cộng đúng một lần và phụ phí group được tính theo từng đơn vị/số lượng.
7. **Given** SKU thiếu group hoặc group inactive, **When** CUSTOMER xác nhận toàn cart, **Then** backend chặn toàn bộ order và chỉ rõ SKU cần cấu hình; không tự bỏ dòng.
8. **Given** rate, group, locality service status hoặc SKU-group assignment đổi giữa preview và submit, **When** backend revalidates, **Then** dùng một config version nhất quán; trả quote mới/yêu cầu confirm lại hoặc từ chối toàn bộ nếu locality/group không còn hợp lệ; không tạo order/hold dở dang.

---

### User Story 2 - Tạo đơn và dành hàng đúng một lần (Priority: P1)

Nghiệp vụ nội bộ cho payment-handoff feature sau tạo order với snapshot và giữ lượng theo SKU nguyên tử. Trong 007 chỉ kiểm chứng service trực tiếp bằng fixture/harness cô lập `_test`; khách hàng không có endpoint/action công khai tạo order khi chưa có handoff.

**Why this priority**: R-05/R-07 yêu cầu snapshot giá/phí, order chờ thanh toán và giữ hàng; service phải phối hợp nguyên tử với tồn hiện hành để payment feature sau có thể dùng. Đây không phải luồng mua hàng end-to-end mà khách có thể sử dụng trong 007.

**Independent Test**: Trong guarded `_test`, gọi internal order service bằng quote/handoff test harness với hai SKU đủ tồn; đối chiếu snapshot/reserved delta, retry cùng khóa và tranh hai khóa vào SKU cuối. Xác minh chỉ một hiệu ứng thành công, `onHand` không giảm lúc hold, không có public create route hoặc payment fake trong runtime.

**Acceptance Scenarios**:

1. **Given** internal service được gọi bằng test harness cô lập, quote hợp lệ và tất cả SKU còn lượng có thể bán, **When** transaction commit, **Then** order lưu snapshot tên/SKU/thuộc tính/giá/số lượng/địa chỉ/phí/tổng; `reserved` tăng đúng lượng và `onHand` không đổi. Không có customer-facing route/action trong 007.
2. **Given** một dòng trong service request không hợp lệ hoặc một SKU thiếu tồn, **When** internal service xử lý order nhiều dòng, **Then** toàn bộ thao tác bị từ chối hoặc rollback; không để order, reservation, movement, balance hay cart update dở dang.
3. **Given** cùng một request idempotency key được gửi lại sau timeout hoặc đồng thời, **When** internal service nhận retry/cạnh tranh, **Then** một request nghiệp vụ chỉ tạo tối đa một order và một bộ hold; caller nhận kết quả idempotent hoặc conflict có thể xử lý an toàn.
4. **Given** hai test-harness requests cạnh tranh một SKU cuối, **When** cả hai cùng được xác nhận, **Then** tổng `reserved` không vượt `onHand`; một service call có thể thành công, call còn lại bị từ chối toàn bộ. Không đây là payment/order UI giả.

---

### User Story 3 - Xem đơn của mình (Priority: P1)

007 xây API/page để CUSTOMER xem các order thuộc quyền mình khi order đã được tạo bởi một payment-handoff flow hợp lệ. Vì 007 không public-create order, production order list có thể rỗng cho tới khi payment feature hoạt động; order data trong test của 007 là fixture `_test`.

**Why this priority**: Người mua cần xác nhận yêu cầu đã được nhận và biết cách tiếp tục; dữ liệu đơn là lịch sử, không được thay đổi theo catalog hiện tại.

**Independent Test**: Dùng CUSTOMER A/B order fixtures trong guarded `_test`; A xem list/detail của A, thử ID của B; ADMIN mở workspace; STAFF thử route và bị từ chối; đối chiếu snapshot sau khi catalog/địa chỉ/biểu phí hiện hành đổi. Không coi fixture là order thật được tạo trong 007.

**Acceptance Scenarios**:

1. **Given** CUSTOMER có đơn, **When** mở lịch sử hoặc chi tiết, **Then** chỉ đơn của CUSTOMER đó xuất hiện và dữ liệu mua/địa chỉ/giá/phí là snapshot lúc đặt.
2. **Given** CUSTOMER đoán hoặc gửi ID của đơn thuộc account khác, **When** gọi API hoặc URL trực tiếp, **Then** backend từ chối mà không tiết lộ dữ liệu đơn đó.
3. **Given** trạng thái đơn, payment hoặc refund thay đổi, **When** khách xem chi tiết, **Then** ba loại trạng thái được trình bày riêng và không gọi đơn CANCELLED là chưa từng nhận tiền hoặc đã hoàn.

---

### User Story 4 - Hủy đơn chưa thanh toán và hết hạn (Priority: P1)

Với order được tạo sau này bởi payment handoff hợp lệ, CUSTOMER có thể yêu cầu hủy khi chưa thanh toán; order chưa thanh toán tự hết hạn sau 5 phút từ lúc tạo. 007 xây và kiểm thử các guard/worker nội bộ bằng fixture cô lập; hiện chưa có public order-create path để khách tạo order chờ tiền.

**Why this priority**: D-01/D-03 và R-07 yêu cầu deadline cố định, không gia hạn theo thao tác và không để hold tồn tại sau khi đơn hết hiệu lực.

**Independent Test**: Tạo pending/paid orders trực tiếp trong guarded `_test`, thử hủy trước/sau payment confirmation, tiến server clock tới deadline, dừng/khởi động lại worker và phát lại tác vụ; kiểm tra order/hold/movement chỉ chuyển một lần và `onHand` không đổi khi release. Không dùng API/UI giả đánh dấu PAID.

**Acceptance Scenarios**:

1. **Given** CUSTOMER sở hữu order còn PENDING_PAYMENT và chưa có payment thành công, **When** yêu cầu hủy, **Then** đơn thành CANCELLED và hold được giải phóng đúng một lần; `onHand` không đổi.
2. **Given** order đã được ghi nhận PAID, **When** CUSTOMER yêu cầu hủy, **Then** bị từ chối theo D-03.
3. **Given** order đã đến hạn `createdAt + 5 phút`, **When** worker chạy trễ, ứng dụng vừa restart, hoặc một API khác chạm order trước worker, **Then** order vẫn không còn hiệu lực và hold được giải phóng tối đa một lần; không tiếp tục xử lý như order đang chờ.
4. **Given** worker/tác vụ hết hạn chạy lại hoặc cạnh tranh với yêu cầu hủy, **When** nhiều thao tác xử lý cùng order, **Then** chỉ một chuyển trạng thái/release có hiệu lực; thao tác còn lại trả kết quả idempotent/conflict và không phát sinh movement lặp.
5. **Given** xác minh tiền thực tế xảy ra sau khi order hết hạn/hủy, **When** payment feature kế tiếp xử lý kết quả, **Then** D-02 được giữ: order vẫn CANCELLED, ghi nhận tiền thật và đưa vào đối soát/hoàn thủ công; không giữ hàng lại. Feature 007 không cung cấp API/UI đánh dấu PAID; state này chỉ dùng qua fixture cô lập trong `_test` để kiểm thử guard.

---

### User Story 5 - Quản lý order theo quyền (Priority: P2)

007 xây ADMIN order workspace/fulfillment cho order do payment-handoff feature sau tạo ra; trước handoff, production workspace có thể rỗng và các state fulfillment chỉ kiểm chứng qua fixture `_test`. CUSTOMER chỉ đọc/hủy order mình; STAFF không có order access trong 007. Chỉ order đủ điều kiện ở PROCESSING, có xác nhận thanh toán tin cậy và mọi reservation ALLOCATED mới được ADMIN chuyển sang SHIPPING. Cùng transaction ghi sổ phiếu xuất toàn đơn, movement, consume reservation, giảm cả hai balance và đổi status theo D-06. Giao thất bại giữ SHIPPING để ADMIN follow up, không tự đảo phiếu/tồn.

**Why this priority**: R-01 giao ADMIN quản lý đơn và STAFF xử lý theo phân công; owner chọn ADMIN-only workspace trong 007, không thêm cơ chế assignment cho STAFF.

**Independent Test**: Với CUSTOMER A/B, STAFF và ADMIN fixtures/orders trong guarded `_test`, gọi trực tiếp list/detail/mutation routes; xác minh CUSTOMER chỉ thấy đơn mình, ADMIN có order controls/fulfillment, STAFF bị từ chối. Dùng isolated PAID/CONFIRMED fixture để kiểm tra SHIPPING; đồng thời thử PENDING_PAYMENT, CANCELLED, expired-unpaid, sai status, thiếu/không-ALLOCATED reservation; các ca bị từ chối không ghi issue/movement hoặc đổi stock. Đây là harness test, không tạo payment-success endpoint hoặc order được dùng trong production.

**Acceptance Scenarios**:

1. **Given** CUSTOMER mở order list/detail hoặc ADMIN mở order workspace, **When** họ gọi route/API trong quyền đã chọn, **Then** backend cho phép tương ứng; STAFF và CUSTOMER khác bị từ chối với dữ liệu không tiết lộ.
2. **Given** người dùng không thuộc role/quyền được phép hoặc thao tác sai chuyển trạng thái, **When** gửi request trực tiếp, **Then** backend từ chối và không thay đổi order, payment, reservation hay inventory.
3. **Given** order đang PROCESSING từ một payment-confirmed flow đáng tin cậy và tất cả line reservations là ALLOCATED, **When** ADMIN xác nhận SHIPPING, **Then** một transaction tạo/ghi sổ full-order issue, movement từng line, consume reservations, giảm `onHand` và `reserved` đúng quantity và đổi order sang SHIPPING; tất cả cùng commit.
4. **Given** order PENDING_PAYMENT, CANCELLED, expired-unpaid, status khác PROCESSING, payment chưa xác nhận hoặc ít nhất một reservation thiếu/không ALLOCATED, **When** ADMIN thử xác nhận SHIPPING, **Then** request bị từ chối, order giữ nguyên và không tạo issue/movement hoặc thay đổi balance/reservation. Hạn 5 phút không áp dụng lại cho order đã được xác nhận thanh toán hợp lệ.
5. **Given** order đã SHIPPING và linked issue đã POSTED bởi request trước, **When** cùng thao tác được retry sau timeout, **Then** trả kết quả đã commit/idempotent mà không tạo issue/movement thứ hai hoặc trừ kho lần nữa; status khác SHIPPING không được coi là retry thành công.

---

### User Story 6 - ADMIN cấu hình khu vực và nhóm vận chuyển (Priority: P1)

ADMIN quản lý hai tập cấu hình độc lập tại `/admin/shipping`: phí nền và trạng thái phục vụ theo tỉnh/thành, cùng nhóm vận chuyển với phụ phí theo mỗi đơn vị. Danh mục tỉnh/thành là reference catalogue riêng, còn nhóm được gán từng SKU. STAFF/CUSTOMER không sửa cấu hình; database là nguồn chính thức, không hardcode bảng rate/group.

**Why this priority**: Checkout phải tính đúng phí cho cả địa phương và loại SKU; thay đổi cấu hình cần được kiểm tra, kiểm toán và giữ tách khỏi đơn đã tạo.

**Independent Test**: Với locality catalogue phiên bản được xác minh, ADMIN thêm/sửa/tắt phí nền và nhóm; gán nhóm cho SKU qua dialog SKU; đối chiếu `baseFee + Σ(quantity × groupSurcharge)` trên một SKU, nhiều dòng cùng nhóm và nhiều nhóm. STAFF/CUSTOMER gọi mutation API đều bị từ chối; SKU thiếu nhóm/nhóm inactive bị chặn checkout nhưng vẫn quản lý được trong catalog; order cũ giữ snapshot sau khi đổi cấu hình.

**Acceptance Scenarios**:

1. **Given** ADMIN có locality từ catalogue đã nạp, **When** mở `/admin/shipping`, **Then** thấy hai phần tách rõ: khu vực giao (locality/base fee/service status) và nhóm vận chuyển (code/name/description/unit surcharge/activity); mỗi phần có list và shared add/edit dialog, loading/empty/error/validation/dirty-state; dialogs hoạt động bằng bàn phím và responsive.
2. **Given** locality chưa có phí nền, **When** ADMIN cấu hình fee và isServed, **Then** có tối đa một config hiện hành; phí 0 hiện là miễn phí chỉ khi được lưu rõ.
3. **Given** ADMIN tạo nhóm mới, **When** nhập code/name/description/surcharge, **Then** code duy nhất, surcharge là số nguyên VND không âm, trạng thái hoạt động được lưu và nhóm không thể xóa cứng khi SKU đang tham chiếu; ADMIN có thể ngừng hoạt động nhóm.
4. **Given** ADMIN tạo/sửa SKU trong dialog catalog, **When** chọn nhóm vận chuyển hoặc để trống, **Then** lựa chọn được lưu trên SKU; SKU cũ không tự gán nhóm và vẫn có thể quản lý nếu thiếu nhóm.
5. **Given** STAFF hoặc CUSTOMER gọi trực tiếp mutation rate/group, **When** backend nhận request, **Then** từ chối; chỉ ADMIN được quản lý.
6. **Given** phí nền/nhóm/SKU assignment thay đổi sau khi order đã tạo, **When** khách hoặc ADMIN xem order cũ, **Then** snapshot breakdown và tổng phí cũ không đổi.
7. **Given** locality catalogue source/version chưa xác minh hoặc locality code không thuộc phiên bản đã nạp, **When** chọn địa chỉ/configure/check out, **Then** không đoán mã hoặc match tên tự do; locality chưa xác định không được đặt hàng.
8. **Given** một SKU quantity 1 hoặc nhiều, **When** backend tính phí, **Then** base fee được cộng một lần và group surcharge nhân đúng quantity.
9. **Given** nhiều SKU cùng group hoặc nhiều group khác nhau, **When** checkout hiển thị breakdown, **Then** mọi dòng cộng đủ; phụ phí group giống nhau giữa các locality, chỉ base fee thay đổi theo locality.
10. **Given** một order có configured zero base fee hoặc zero group surcharge, **When** xem breakdown, **Then** giá trị thể hiện miễn phí đã cấu hình; trường hợp thiếu rate/group vẫn là unavailable, không phải zero.
11. **Given** một dòng SKU không có group, group inactive hoặc locality unserved, **When** CUSTOMER checkout toàn cart, **Then** toàn đơn bị chặn và không tạo order/hold một phần.
12. **Given** client gửi base fee, group code/surcharge hoặc total giả, **When** backend nhận checkout, **Then** backend tính lại từ rate/group/SKU hiện hành trong database và không tin các giá trị client.
13. **Given** ADMIN sửa/tắt rate hoặc group đúng lúc checkout commit, **When** hai thao tác cạnh tranh, **Then** checkout dùng một version cấu hình nhất quán, yêu cầu quote/confirmation mới hoặc fail toàn bộ; retry order không nhân đôi hold.
14. **Given** order đã tạo rồi ADMIN đổi base fee, group surcharge, SKU assignment hoặc locality service status, **When** khách xem order, **Then** snapshot line groups/base fee/quantities/total vẫn giữ nguyên.
15. **Given** ADMIN dùng list/dialog shipping ở desktop 1280px và mobile 360px, **When** thao tác bàn phím thêm/sửa/toggle, **Then** list/dialog/validation/loading/error/dirty state hoạt động không tràn ngang.

## Edge Cases

- Giá hoặc phí đổi giữa preview và confirm; lần xác nhận cũ không được tạo order với tổng cũ.
- Hai cart line khác nhau cùng tham chiếu một variant hoặc selection có duplicate/malformed quantity.
- Dòng cart được thêm, giảm, xóa hoặc batch-save cùng lúc với submit checkout.
- Số dư `OPENING_PENDING`, balance thiếu, invariant `reserved > onHand`, hoặc một SKU không đủ trong order nhiều dòng.
- Hai customer/request idempotency key khác nhau cùng đặt lượng cuối của một SKU.
- Mất response sau commit rồi client retry; không nhân đôi order, reservation hoặc cart cleanup.
- Worker ngừng, ứng dụng restart hoặc scheduler chạy lại sau deadline; API request tới order hết hạn trước worker.
- Hủy customer và xác nhận payment cạnh tranh; tiền đến muộn sau release; order không được reopen hoặc giữ lại.
- Tài khoản bị disable/session hết hạn hoặc role đổi trong khi checkout đang mở.
- Khu vực không có phí, ngừng phục vụ, mức phí được sửa sau khi preview hoặc sau khi order đã tạo.
- URL/ID order của customer khác; ADMIN/STAFF gọi route trực tiếp không đủ quyền.
- Callback/provider integration chưa được chọn hoặc chưa sẵn sàng; UI không được giả báo payment thành công.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001 — owner decision 2026-10-27**: Checkout MUST yêu cầu CUSTOMER đăng nhập và MUST đặt toàn bộ cart hiện hành; guest checkout và chọn một phần cart không thuộc 007. Backend MUST xác thực chủ cart/order.
- **FR-001a — owner-approved UI refinement 2026-11-30**: Trên `/cart`, guest MAY thấy CTA “Đăng nhập để đặt hàng” kèm helper giỏ được giữ lại. Bấm CTA MUST mở dialog giải thích cần đăng nhập trước, vẫn giữ trang `/cart`; chỉ khi xác nhận trong dialog thì dùng `createLoginRedirect('/checkout')` để tới `/login?returnTo=/checkout`. Đây là bàn giao tới luồng đăng nhập hiện có, KHÔNG phải guest checkout, không tạo order/reservation và không đổi quyền backend. CUSTOMER tiếp tục thấy CTA “Tiến hành đặt hàng” như cũ.
- **FR-002**: Checkout MUST thu thập tên người nhận, số liên hệ, tỉnh/thành, phường/xã và địa chỉ giao hàng cụ thể. CUSTOMER chọn tỉnh/thành từ locality catalogue hiện hành và phường/xã thuộc tỉnh/thành đó; backend MUST xác minh quan hệ ward/province. UI phải theo StorefrontLayout và dùng shared form/control/alert patterns hiện có.
- **FR-002a — owner decision 2026-11-06**: CUSTOMER MAY xem, thêm và sửa một địa chỉ giao hàng mặc định tại `/account`, gồm email chỉ đọc từ hồ sơ, tên người nhận, số liên hệ, tỉnh/thành, phường/xã và địa chỉ cụ thể. Checkout MAY đọc địa chỉ của chính CUSTOMER để điền sẵn và cho sửa tự do cho đơn hiện tại; mặc định không được ghi đè nếu khách không chủ động chọn lưu. Chỉ lưu thay đổi checkout sau khi tạo order thành công; lỗi lưu mặc định MUST NOT báo đơn hàng thất bại. Địa chỉ trên order vẫn là snapshot riêng tại lúc tạo, gồm ward code/name; không lưu PII địa chỉ vào Web Storage. Nếu locality đã lưu không còn available, giữ các trường khác, xóa lựa chọn locality cũ và yêu cầu chọn locality hiện hành.
- **FR-003**: Tại mỗi preview/confirm và order create, backend MUST đọc lại variant/SKU, product/category visibility, giá hiện tại, quantity, balance, locality identity và current shipping-rate/service configuration; frontend không phải nguồn chính thức cho giá, phí, quyền hay tồn.
- **FR-004**: Backend MUST từ chối order mới với catalog không còn bán được, balance thiếu/chưa ghi nhận, số lượng không hợp lệ hoặc `onHand - reserved` không đủ; không làm mất các thay đổi cart hợp lệ khi từ chối.
- **FR-005 — owner policy 2026-10-27**: Backend MUST lấy phí từ cấu hình database gắn với locality ID hiện hành; phí MUST NOT được hardcode hay lấy từ client. Nếu chưa có cấu hình rate hoặc `isServed=false`, checkout MUST báo địa phương chưa phục vụ và chặn order; không mặc định 0. Actual fee values are operational data; they are not a spec-completion dependency.
- **FR-006**: Checkout UI MUST hiển thị tiền hàng, phí nền, phụ phí theo nhóm/số lượng và tổng thanh toán do backend tính. Nếu giá, rate, group surcharge, SKU-group assignment, trạng thái phục vụ hoặc breakdown quote thay đổi sau lần xác nhận gần nhất, hệ thống MUST NOT tạo order theo quote cũ; trả breakdown/tổng mới để CUSTOMER xác nhận lại. Nếu locality/group bị tắt hoặc thiếu cấu hình, từ chối toàn bộ order/hold thay vì tạo một phần.
- **FR-007**: Order MUST lưu snapshot tên sản phẩm, SKU, thuộc tính, quantity, giá dòng, địa chỉ người nhận, tỉnh/thành, phường/xã và phí tại thời điểm tạo. Thay đổi catalog, địa chỉ hoặc bảng phí sau đó MUST NOT sửa snapshot.
- **Trình bày chi tiết CUSTOMER (06/12/2026):** ảnh nhỏ của mỗi dòng lấy từ catalog hiện tại theo `variantId` (ưu tiên ảnh SKU, sau đó ảnh đầu của product), không phải snapshot bổ sung vào Order. Khi ảnh không còn hoặc tải lỗi, hiện dự phòng; không thay tên/SKU/giá/phí đã lưu hoặc quyền xem đơn.
- **FR-008**: Tạo order và giữ toàn bộ tồn theo từng dòng SKU MUST thành công toàn bộ hoặc không tạo order/hold một phần. Giữ hàng làm tăng `reserved`, không giảm `onHand`; mọi phép tính và giới hạn dùng số nguyên VND/số lượng chính xác do backend.
- **FR-009**: Hệ thống MUST chống tạo order/hold lặp khi bấm nhiều lần, retry sau mất phản hồi hoặc request đồng thời; các order cạnh tranh MUST NOT làm tổng reserved vượt onHand. Order/hold/movement cùng thay đổi phải nhất quán.
- **FR-010**: Sau order thành công, cart MUST được cập nhật theo toàn bộ cart đã đặt; thay đổi cart đồng thời MUST NOT bị xóa âm thầm. Đề xuất ràng buộc submit với cart version: nếu version đổi trước commit thì hủy toàn bộ checkout, giữ nguyên cart và yêu cầu tải lại/xác nhận lại; nếu checkout commit trước thì request cart cũ nhận conflict và draft người dùng được giữ để xem lại.
- **FR-011**: CUSTOMER MUST xem danh sách và chi tiết order thuộc quyền mình; backend MUST từ chối truy cập order người khác. Snapshot order/payment/refund MUST được trình bày riêng theo trạng thái đã ghi.
- **FR-012**: CUSTOMER MUST chỉ được yêu cầu hủy order mình sở hữu khi chưa thanh toán, theo D-03. Hủy thành công MUST chuyển order sang CANCELLED và giải phóng hold đúng một lần; `onHand` không tăng/giảm.
- **FR-013**: Mọi order chờ thanh toán MUST có deadline đúng `createdAt + 5 phút` theo D-01/R-07; thử lại hoặc mở lại trang MUST NOT đặt lại deadline. R-07 hiện quy định mốc bắt đầu là lúc tạo order, nên đây không phải câu hỏi mở.
- **FR-014**: Hết hạn MUST được enforce ở thao tác order/payment liên quan cũng như worker nền; worker chạy trễ, dừng hoặc restart MUST NOT giữ order/hold sống lại. Order chưa thanh toán chuyển CANCELLED và reservation được giải phóng tối đa một lần.
- **FR-015**: Khi tiền được xác minh sau hết hạn/hủy, hệ thống MUST giữ order CANCELLED, ghi nhận đúng tiền thực nhận, đối soát/hoàn thủ công theo D-02 và MUST NOT cấp lại reservation.
- **FR-016 — owner decision 2026-10-27**: CUSTOMER MUST chỉ xem/hủy order thuộc mình. ADMIN MUST có order workspace và xác nhận SHIPPING/COMPLETED. STAFF MUST NOT được xem hoặc xử lý order trong 007. Khi giao thất bại, order giữ SHIPPING để ADMIN follow up theo FR-018.
- **FR-017 — owner decision 2026-10-27**: Tách real MoMo/bank-transfer integration sang feature payment kế tiếp; không mô phỏng payment success trong 007. Customer-facing order creation MUST chưa được bật cho tới khi feature payment cung cấp payment handoff dùng được. Khi tích hợp sau này, chỉ backend-confirmed payment trong hạn mới chuyển order CONFIRMED; frontend redirect không tự xác nhận.
- **FR-018 — owner decision 2026-10-27**: Khi giao thất bại, order MUST giữ trạng thái SHIPPING và chờ ADMIN follow-up; hệ thống MUST NOT tự chuyển CANCELLED, tự hoàn tiền hoặc tự điều chỉnh onHand/reserved/payment. Retry/return workflow chưa thuộc phạm vi đã chốt.
- **FR-019**: UI MUST dùng Storefront/Auth/Admin/Staff layout, components, design tokens và accessibility patterns hiện tại. Chỉ hiển thị action có chức năng thật; không tạo nút thanh toán/hủy/xử lý đơn giả.
- **FR-020 — locality reference**: Danh mục tỉnh/thành MUST tách khỏi shipping rates/service status và MUST dùng stable identifier từ official versioned locality catalogue. Checkout chọn locality từ catalog; MUST NOT so khớp bằng tên tự do, hardcode mã/danh sách hoặc tự đoán mã hành chính. Phường/xã là dữ liệu bổ sung từ bản cộng đồng MIT `thanglequoc/vietnamese-provinces-database` v5.2.0 do chủ dự án cung cấp, không được gọi là nguồn chính thức; bản này chỉ tra cứu ward theo mã tỉnh đã có, không thay catalog tỉnh/thành hay phí.
- **FR-021 — owner decision D-05**: ADMIN MUST quản lý hai phần độc lập tại `/admin/shipping`: locality base fee/service status và transport groups; tích hợp route vào Admin navigation, list và add/edit shared dialogs, loading/empty/error/validation/dirty-state. STAFF/CUSTOMER MUST NOT sửa.
- **FR-022 — owner decision D-05**: Mỗi locality có tối đa một cấu hình base fee hiện hành. Fee nền là số nguyên VND không âm; `0` là miễn phí chỉ khi cấu hình rõ. ADMIN bật/tắt phục vụ, không xóa cứng; rate thiếu hoặc locality bị tắt chặn order.
- **FR-023 — owner decision D-05**: Transport group MUST có code duy nhất, name, description, per-unit surcharge nguyên VND không âm và trạng thái hoạt động. Group đang được SKU tham chiếu MUST NOT bị hard-delete; ADMIN có thể deactivate.
- **FR-024 — owner decision D-05**: Mỗi SKU đủ điều kiện checkout MUST có đúng một transport group. Dialog tạo/sửa SKU cho phép chọn group; SKU cũ không tự backfill. SKU thiếu group hoặc group inactive vẫn có thể quản lý trong catalog nhưng không đủ điều kiện checkout; một dòng không đủ điều kiện chặn toàn bộ order.
- **FR-025 — owner decision D-05**: Phí mỗi order MUST được tính bằng `baseFee(locality) + Σ(line.quantity × activeGroup.perUnitSurcharge)`. Base fee cộng đúng một lần; surcharge tính từng đơn vị, kể cả các SKU cùng nhóm. Group surcharge dùng chung giữa các tỉnh/thành; không tự thêm miễn phí theo subtotal, fee cap, weight/volume/distance, parcel split, multi-warehouse hoặc carrier logic.
- **FR-026 — owner decision D-05**: Rate/group changes MUST ghi actor/time và MUST NOT thay đổi order snapshots. Snapshot lưu address, locality ID/code/name, base fee, per-line group code/name/unit surcharge/quantity/group charge, total shipping fee và total payable; version/reference metadata lưu khi cần để giải thích quote.
- **FR-027 — locality catalog/update strategy**: Locality data MUST be separately versioned from fee/service status, sourced from an official catalogue with source/version/effective date provenance. Plan MUST verify the official machine-readable locality-code source before implementation; updates MUST NOT rewrite historical addresses/orders or invent codes.
- **FR-028**: Feature MUST giữ một kho và D-01–D-06; không thêm COD, mã giảm giá, thuế mới, giao vận ngoài, partial fulfillment, trả hàng hoặc chính sách khác chưa được xác nhận.
- **FR-029 — owner decision D-06**: Chỉ order hợp lệ đang ở `PROCESSING`, đã được xác nhận thanh toán tin cậy và có toàn bộ reservation `ALLOCATED` mới đủ điều kiện chuyển `PROCESSING → SHIPPING`. Khi ADMIN xác nhận, backend MUST trong cùng MongoDB transaction tạo và ghi sổ duy nhất order-linked issue cho toàn bộ order lines; mỗi reservation MUST được tiêu thụ, `onHand` và `reserved` cùng giảm đúng quantity, một movement duy nhất được ghi cho mỗi line, và order status chuyển SHIPPING. `PENDING_PAYMENT`, `CANCELLED`, expired-unpaid, status khác hoặc reservation thiếu/sai trạng thái MUST bị từ chối mà không ghi issue/movement hoặc đổi stock/reservation. Nếu bất kỳ line nào conflict, MUST rollback issue, movements, balances, reservations và order status. Retry của order đã SHIPPING với issue đã POSTED MUST trả idempotent result; không xuất lần hai. Deadline 5 phút không áp dụng lại sau khi payment đã được xác nhận hợp lệ. Phiếu xuất độc lập giữ nguyên quy tắc chỉ xuất từ available stock.

### Requirement Traceability

- **R-01**: identity, ownership, CUSTOMER view/cancel; ADMIN order workspace; STAFF không có order access trong 007.
- **R-02/R-03**: mỗi variant/SKU được gán transport group; revalidate catalog/balance; reservation trong một kho; `onHand` chỉ đổi khi xuất kho theo feature fulfillment.
- **R-04**: CUSTOMER checkout dùng toàn bộ cart theo owner decision; full-cart checkout và concurrent cleanup phải bảo toàn cart changes.
- **R-05/R-11**: nhận người/địa chỉ, authoritative current price, locality catalog and database base/group rate lookup, shipping formula/snapshots/re-confirm changed quote; actual fee values are operational configuration, not hardcoded.
- **R-06/R-07**: hai phương thức được xác nhận; 007 tách real payment integration sang feature tiếp theo, nhưng giữ order/reservation/deadline contract và không bật live order creation khi chưa có handoff.
- **R-08/D-02**: tiền muộn giữ order CANCELLED và reconciliation/manual refund.
- **R-09/D-03**: CUSTOMER chỉ yêu cầu hủy khi chưa thanh toán; release once.
- **R-10**: allowed order-state progression; ADMIN xác nhận SHIPPING/COMPLETED; failed delivery stays SHIPPING for ADMIN follow-up per owner decision.
- **D-06**: ADMIN xác nhận `PROCESSING → SHIPPING` cùng transaction ghi sổ order-linked issue và tiêu thụ reservation; không trừ tồn tại bước giữ đơn.

### Key Entities *(include if feature involves data)*

- **Cart checkout selection**: dòng hàng, quantity/cart version và quyền sở hữu được xác nhận khi checkout.
- **Order**: owner, order code, product/price/address/shipping snapshots, total, status, created/deadline timestamps and status history.
- **Order line**: variant/SKU snapshot, price, quantity and line amount.
- **Inventory reservation**: quantity held per order line, state, expiry and exactly-once release/consumption history.
- **Administrative locality catalog**: versioned reference identities/names from the selected official source; separate from service status and rate amounts.
- **Transport group**: ADMIN-managed unique code, name/description, per-unit VND surcharge and active state; an inactive group cannot qualify a SKU for checkout.
- **SKU shipping assignment**: optional current link from a variant/SKU to one transport group. Existing SKUs remain unassigned until an ADMIN selects a group; checkout rejects the full order if a line lacks an active group.
- **Shipping rate configuration**: at most one current base-fee/service configuration per stable locality ID, managed by ADMIN; fee, service state and update actor/time.
- **Shipping quote/order snapshot**: stable locality identity/name, base fee, each order line's transport-group identity/surcharge/quantity, summed group surcharge, total shipping fee and relevant catalogue/rate/group versions; later edits do not rewrite it.
- **Payment summary/event**: only within 007 if payment boundary is chosen; receipt status remains distinct from order and refund status.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of order transactions invoked by the later payment-handoff service (or by isolated 007 `_test` harness) use backend-verified current catalog, price, selected quantities, a configured locality base fee and an active assigned group per SKU; every changed quote breakdown is reconfirmed before internal creation. This is not a claim of live customer order creation in 007.
- **SC-002**: Across every invalid/multi-line failure scenario, the number of partially persisted orders/holds is zero.
- **SC-003**: Under concurrent requests, total reservation per SKU never exceeds recorded `onHand`; one idempotent checkout request produces at most one order and one reservation effect.
- **SC-004**: On every cancellation/expiry/retry/restart scenario, a reservation is released at most once and `onHand` is unchanged by reserve/release.
- **SC-005**: All direct order list/detail requests for another buyer are denied; all role actions match the owner-approved access matrix.
- **SC-006**: 100% of attempted expired-order operations enforce expiry even when the background worker was stopped or had not run; valid late money never reopens/carries a hold.
- **SC-007**: Checkout cart changes are either committed according to the clarified rule or retained for user review; none disappear silently.
- **SC-008**: Checkout/order routes and working controls are usable at 1280px and 360px, have no horizontal overflow, and show truthful loading/error/success/payment capability states.
- **SC-009**: For one item, repeated quantity of one SKU, multiple SKUs in one group and multiple groups, backend shipping fee always equals one locality base fee plus the sum of per-unit group surcharge × each line quantity.
- **SC-010**: Zero configured fees are accepted; missing fee, unserved locality, missing SKU group or inactive group never becomes zero/free and prevents the whole order without partial holds.
- **SC-011**: ADMIN rate/group edits during checkout are resolved against one consistent configuration view; stale quotes require reconfirmation or fail atomically, while completed orders retain their snapshots.
- **SC-012**: No client-supplied fee, group identity or total can change the backend quote; STAFF/CUSTOMER cannot mutate shipping configuration; admin dialogs pass desktop/mobile and keyboard checks.
- **SC-013**: Only a payment-confirmed PROCESSING order with every reservation ALLOCATED can transition to SHIPPING; success atomically commits order status, exactly one full-order issue, reservation consumption, equal onHand/reserved decrements and one movement per line. Any ineligible state or line failure leaves all records unchanged; retry of an already-committed SHIPPING transition has no second effect.

## Assumptions and Implementation Dependencies

### Decisions confirmed and preserved

- D-01: both MoMo and bank transfer have a five-minute payment deadline starting at order creation (R-07 explicitly provides the start event).
- D-02: money verified after expiry keeps order CANCELLED and goes to reconciliation/manual refund; no re-reservation.
- D-03: CUSTOMER can request cancellation only before payment.
- D-04: shipping fee is based on province/city; missing/unserved base-fee configuration blocks checkout.
- D-05: total fee is the locality base fee once plus the sum of each SKU line quantity multiplied by its assigned group's per-unit surcharge; group surcharges are shared between localities. No additional fee policy described in D-05 is inferred.
- D-06: ADMIN confirmation of `PROCESSING → SHIPPING` is atomic with full order-linked issue posting and reservation consumption, reducing `onHand` and `reserved` together once.
- One warehouse; backend is authoritative for prices, fees, roles and stock; VND and quantities remain integer values.
- Cart 006 is implemented for guest/CUSTOMER. Owner decided on 2026-10-27 that 007 checkout requires signed-in CUSTOMER and submits the whole cart; cart edits do not reserve stock.

### Locality catalogue source and update approach

- Initial repository review found no province/city reference catalogue suitable for checkout. The owner later supplied an adopted source; current verification and import status are in `research.md`.
- Verified official legal baseline: Government portal entry for Resolution **202/2025/QH15**, issued 2025-06-12, on the arrangement of provincial-level administrative units: [official document](https://vanban.chinhphu.vn/?pageid=27160&docid=213930), with a signed PDF attachment. The PDF was scanned in this review, so no codes were transcribed from it.
- The Ministry of Home Affairs search result “Đề xuất danh mục và mã số 34 đơn vị hành chính cấp tỉnh” ([MoHA proposal](https://moha.gov.vn/tin-tuc/de-xuat-danh-muc-va-ma-so-34-don-vi-hanh-chinh-cap---oid57326)) is explicitly a proposal/draft, not an adopted catalogue; its proposed two-digit identifiers are not selected for use.
- Source recheck 2026-10-29 found Decision 19/2025/QĐ-TTg and its official Gazette PDF; Appendix I was machine-extracted and validated as 34 ordered rows with unique two-digit codes. The expired Ministry of Finance draft XLSX remains excluded. Details and evidence are in `research.md`.
- A publisher checksum/signature is verified if published or required; it is not a prerequisite by itself. The importer records its own SHA-256 of exact downloaded bytes as a local fingerprint, never as proof of publisher authenticity.
- Decision 19/2025/QĐ-TTg is the adopted machine-readable source for the first catalogue load. Parser/import code and guarded current tests pass; T048/T049 are checked under the narrow owner-approved baseline exception because their pre-implementation assertions stopped before execution. The first official import is active in dev `furniture_dev`; it contains 34 locality rows. No rate/service states are configured and no production catalogue/rate rows are active. Record publisher, canonical URL, document/effective date, stable code field, format, and update/mapping strategy. A publisher checksum/signature is verified if published or required; otherwise a local SHA-256 is only an exact-byte fingerprint. Do not invent codes or hardcode the locality list.
- Import locality reference data separately from fee/service configuration. Use the official stable locality identifier to link rates; version updates must not rename/rewrite historical order addresses or fee snapshots. Removed/changed identifiers require explicit mapping review; unresolved localities remain unavailable until mapped/configured.
- Actual rate/group rows are not needed to complete the spec. Before real checkout is enabled, ADMIN must configure locality base rates and active SKU groups in the database; absent/unserved rates and absent/inactive SKU groups remain unavailable and are never treated as free.

### Design proposals and deferred dependencies

- `paymentExpiresAt` begins exactly at order creation; this is already specified by R-07/D-01, not an open question.
- **Owner decision — 2026-10-27**: 007 covers checkout/order/reservation/order views/cancel/expiry; real MoMo and bank-transfer integration moves to the next payment feature. Until that feature exposes a real handoff, 007 MUST NOT expose a customer action that creates an unusable PENDING_PAYMENT order. Q-03/Q-04/Q-06 remain open for the payment feature.
- Bind order creation to a cart version and use a transactional compare-and-set across order, reservation/balance and cart update. If cart version changes before the transaction commits, abort checkout without order/hold and retain the current cart; ask the buyer to review. If order creation commits first, subsequent stale cart writes receive a conflict and must not erase the ordered snapshot or newer cart state.
- CUSTOMER list/detail is owner-only; ADMIN has order workspace/actions in 007; STAFF has no order access in this feature. ADMIN confirms SHIPPING/COMPLETED; failed delivery remains SHIPPING for ADMIN follow-up, without automatic cancellation, stock adjustment or refund.
- A recorded zero base fee/group surcharge is distinct from missing/unserved locality or missing/inactive SKU group. The owner chose to block order creation for invalid configuration; do not charge 0 by default or silently remove an ineligible line.
- Payment provider handoff, bank details/verification and insufficient/excess/mismatched transfer behavior are deferred to the next payment feature (Q-03/Q-04/Q-06); they are not blockers to defining the 007 payment boundary.

## Scope Boundaries

- Guest checkout is not allowed in 007; CUSTOMER login is required. Checkout uses the whole cart, per owner decision 2026-10-27.
- No real delivery fee/group rows have been provided; this does not block spec completion. Missing/unserved base rates or SKU groups block order creation; fake rates/groups may only be used in explicitly labeled tests/demo fixtures. ADMIN manages operational configuration through the database UI.
- Decision 19/2025/QĐ-TTg is verified and its 34-row catalogue is active in dev `furniture_dev`; other application databases, including production, remain without catalogue rows unless separately imported. Dev has no base rates/service states, so quote/order remains unavailable there until ADMIN configures them. Never hardcode or invent the code list.
- Real payment integration is deferred; Q-03/Q-04/Q-06 remain for the payment feature. No payment-success mock may appear as real checkout success.
- No public order-create endpoint/action is enabled in 007 before a real payment handoff. Internal order/reservation creation and paid-state guards are exercised only by isolated `_test` service fixtures; the UI must explain unsupported order placement and never show order success.
- ADMIN-only order access is selected for 007; STAFF has no order access. Failed delivery remains SHIPPING pending explicit ADMIN follow-up; no retry/return/refund workflow is implied.
- Refund operations beyond D-02, delivery carrier integration, returns, partial fulfillment, COD, discounts, separate tax, additional warehouses and dashboard metrics are out of scope unless later confirmed.
- Feature 007 is implemented within its defined scope. Public customer order creation and payment provider handoff/confirmation remain unavailable. Dev has an active verified locality catalogue but no configured rate/service states; production has no locality/rate rows. See `docs/STATUS.md` for environment-specific evidence and the T048/T049 baseline exception.
