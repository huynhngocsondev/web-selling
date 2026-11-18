# Feature Specification: Lưu trữ và khôi phục catalog

**Feature Branch**: `feat/011-catalog-archive-restore`

**Created**: 2026-11-17

**Status**: SKU editor refinement in progress — local implementation and verification pending

**Input**: User description: ADMIN lưu trữ/khôi phục sản phẩm, SKU và danh mục; quản lý riêng danh sách đã lưu trữ; bản lưu trữ không hiện hoặc không thể mua trên storefront; giỏ cũ không thể mua sau khi lưu trữ; đơn cũ dùng snapshot; lưu trữ toàn nhánh danh mục trong một lần sau khi preview và xác nhận; sản phẩm đang bán ở bất kỳ cấp nào chặn toàn nhánh, có danh sách và đường chuyển sản phẩm; lưu trữ/audit nguyên tử; rà dữ liệu category legacy từng bị ẩn nhưng không tự công khai; category chỉ có Lưu trữ/Khôi phục, không có thao tác Ẩn/Bật riêng; bộ lọc chỉ áp dụng khi bấm Tìm kiếm; xác nhận trước mọi thao tác Khôi phục; backend cấp productCode, sinh/chuẩn hóa slug và recheck danh mục; form dùng category picker có API search/pagination.

**Traceability**: R-01 (vai trò và phân quyền), R-02 (danh mục/sản phẩm/biến thể, SKU duy nhất và trạng thái kinh doanh), R-04 (giỏ và kiểm tra lại trạng thái catalog), R-05 (kiểm tra catalog ở checkout); order snapshot theo feature 007. Giữ nguyên feature 003 và 006 ngoài các hành vi cần thiết để nhận biết bản ghi đã lưu trữ.

## User Scenarios & Testing *(mandatory)*

### User Story 1 — ADMIN lưu trữ và tìm bản ghi đã lưu trữ (Priority: P1)

ADMIN có thể lưu trữ sản phẩm, từng SKU và danh mục; danh sách quản lý thông thường không trộn các mục đã lưu trữ. Lưu trữ product khóa bán toàn bộ SKU con qua trạng thái product nhưng giữ nguyên trạng thái riêng của từng SKU. Lưu trữ SKU riêng chỉ áp dụng lên SKU đó. Khi cần, ADMIN mở tab Đã lưu trữ, tìm kiếm/phân trang và xem ai đã thao tác, vào thời điểm nào.

**Why this priority**: Giúp ADMIN dọn danh sách đang quản lý mà không xóa lịch sử tham chiếu hoặc làm thay đổi các đơn đã tạo.

**Independent Test**: Tạo product có SKU, category và một bản ghi có thể bán; lưu trữ từng loại, tải lại các danh sách mặc định và tab Đã lưu trữ, tìm kiếm rồi chuyển trang. Xác nhận trạng thái cùng actor/time được lưu và filter draft chỉ có hiệu lực sau Tìm kiếm.

**Acceptance Scenarios**:

1. **Given** ADMIN mở danh sách quản lý sản phẩm, SKU hoặc danh mục có cả bản ghi thường và bản ghi đã lưu trữ, **When** danh sách tải mặc định, **Then** chỉ bản ghi chưa lưu trữ xuất hiện; tab Đã lưu trữ hiển thị nhóm đã lưu trữ tương ứng.
2. **Given** product đang có SKU con, một số SKU active và một số SKU inactive, **When** ADMIN lưu trữ product, **Then** product ẩn khỏi storefront và khóa bán mọi SKU con theo trạng thái cha nhưng không đổi trạng thái riêng của SKU; lần lưu trữ có actor/time.
3. **Given** product chưa lưu trữ có SKU đang bán, **When** ADMIN lưu trữ riêng SKU đó, **Then** chỉ SKU được chọn bị ẩn/khóa mua và chuyển vào tab Đã lưu trữ SKU; các SKU khác giữ trạng thái theo product và trạng thái riêng của chúng.
4. **Given** ADMIN chọn category cha, **When** hộp thoại preview mở, **Then** danh sách mọi category con bị ảnh hưởng được hiển thị trước khi xác nhận; một lần xác nhận yêu cầu lưu trữ cả nhánh.
5. **Given** bất kỳ sản phẩm đang bán nào trong nhánh, kể cả gán vào category con, **When** ADMIN preview/xác nhận archive, **Then** toàn nhánh bị chặn; không category nào đổi trạng thái/audit, từng sản phẩm nêu tên/mã/category đang chặn và có đường mở danh sách sản phẩm để chuyển category.
6. **Given** nhánh không có sản phẩm đang bán, **When** ADMIN xác nhận archive, **Then** mọi category chưa lưu trữ trong nhánh cùng audit events được ghi trong một transaction; lỗi ở bất kỳ category/event nào rollback toàn bộ; category đã archived trước đó không phát sinh event trùng.
7. **Given** một category cha và nhiều child đã archived theo thao tác branch trước, **When** ADMIN restore parent, **Then** chỉ parent được khôi phục; child vẫn archived. Child chỉ restore riêng khi parent hợp lệ hoặc được chuyển sang parent hợp lệ.
8. **Given** dữ liệu cũ có category `isActive=false` nhưng chưa archived, **When** ADMIN rà và lưu trữ nhánh đủ điều kiện, **Then** category được đưa vào Đã lưu trữ mà vẫn không public trong suốt quá trình; nếu có sản phẩm đang bán, nhánh vẫn ngoài storefront và lỗi nêu rõ cách chuyển sản phẩm trước khi thử lại.
9. **Given** category legacy hidden hoặc archived được khôi phục, **When** dữ liệu trở lại danh sách chính, **Then** giữ nguyên `isActive=false` nếu trước đó đã hidden, không tự công khai lại; giao diện không có thao tác Ẩn/Bật riêng.
10. **Given** STAFF hoặc CUSTOMER gọi trực tiếp thao tác lưu trữ/khôi phục hoặc thay category visibility qua API, **When** request tới hệ thống, **Then** backend từ chối; không đổi record hoặc audit history.

---

### User Story 2 — ADMIN khôi phục mà không đổi visibility ngoài ý muốn (Priority: P1)

ADMIN khôi phục product, SKU hoặc category để đưa bản ghi trở lại danh sách quản lý thường. Product khôi phục ở trạng thái chưa bán; SKU archive riêng phải được khôi phục riêng. Category cha chỉ khôi phục chính bản ghi cha; category con đã lưu trữ vẫn ở trạng thái lưu trữ và chỉ được khôi phục khi cha hợp lệ hoặc sau khi chuyển sang cha hợp lệ. Restore category giữ nguyên `isActive`: category vốn public có thể tiếp tục public; category legacy hidden vẫn hidden. Category UI/API không có toggle visibility riêng.

**Why this priority**: Product/SKU sale status và category visibility là các trạng thái hiện có; archive lifecycle không được tự ghi đè chúng. Dữ liệu category legacy hidden phải được giữ ngoài storefront.

**Independent Test**: Khôi phục product/SKU và từng category cha/con. Xác nhận trạng thái product/SKU theo rule riêng; category parent không khôi phục child; category visibility được giữ nguyên và legacy hidden không vào public tree.

**Acceptance Scenarios**:

1. **Given** product đã lưu trữ và ADMIN khôi phục product, **When** các danh sách được tải lại, **Then** product trở về danh sách thường ở trạng thái chưa bán; SKU con giữ trạng thái riêng, SKU đã archive riêng vẫn archived và cần thao tác khôi phục SKU riêng; actor/time khôi phục được ghi lại.
2. **Given** SKU được archive riêng và ADMIN khôi phục SKU đó, **When** các danh sách được tải lại, **Then** chỉ SKU đó rời tab Đã lưu trữ và trở lại danh sách SKU thường ở trạng thái không hoạt động; product không tự được bật bán.
3. **Given** category cha được archive cùng nhánh, **When** ADMIN khôi phục riêng category cha, **Then** chỉ cha được khôi phục; các con tiếp tục archived cho tới khi được restore riêng; cha giữ nguyên `isActive` trước archive.
4. **Given** category con archived có parent đang archived hoặc không còn hợp lệ, **When** ADMIN khôi phục child, **Then** thao tác bị chặn và hướng dẫn khôi phục parent trước hoặc chuyển child sang parent hợp lệ.
5. **Given** ADMIN khôi phục record có productCode, slug hoặc SKU đang được dùng bởi record khác trong dữ liệu cũ, **When** thao tác khôi phục được yêu cầu, **Then** thao tác bị từ chối, record vẫn archived và lỗi nêu rõ trường bị trùng.
6. **Given** một SKU đã được archive riêng, product đã restore và ADMIN bật product bán lại, **When** storefront/cart/quote kiểm tra product, **Then** SKU archived riêng vẫn bị ẩn và không mua được; chỉ restore SKU riêng (sau đó bật trạng thái SKU riêng nếu cần) mới đưa SKU vào luồng bán.

---

### User Story 3 — Khách xử lý giỏ cũ và xem đơn cũ (Priority: P1)

Khách không thể mua một SKU đã được lưu trữ, kể cả khi SKU đã có trong giỏ trước đó. Các đơn đã tạo vẫn hiển thị thông tin tại thời điểm đặt thay vì thay bằng trạng thái/dữ liệu catalog hiện tại.

**Why this priority**: Trạng thái catalog hiện tại phải ngăn giao dịch mới nhưng không được làm sai lệch dữ liệu lịch sử đơn hàng.

**Independent Test**: Thêm SKU vào giỏ, lưu trữ SKU hoặc product, tải lại giỏ và thử cập nhật số lượng/checkout; sau đó mở một order fixture được tạo trước khi lưu trữ và so sánh tên/SKU/thuộc tính/giá với snapshot đã đặt.

**Acceptance Scenarios**:

1. **Given** cart có SKU đang bán, **When** ADMIN lưu trữ SKU hoặc product, **Then** dòng giỏ cũ vẫn được giữ để khách nhận biết và xóa, được đánh dấu không khả dụng, không thể tăng/mua, và không thể qua quote/checkout.
2. **Given** khách thêm SKU hoặc tăng số lượng sau khi SKU/product đã lưu trữ, **When** hệ thống xử lý thao tác, **Then** thao tác bị từ chối theo trạng thái catalog hiện hành.
3. **Given** giỏ có nhiều dòng, trong đó một dòng trỏ tới SKU/product đã lưu trữ, **When** khách yêu cầu báo giá/tạo order, **Then** toàn bộ yêu cầu mua bị từ chối; không tạo order, reservation hoặc cập nhật giỏ một phần ngoài quy tắc cart hiện hành.
4. **Given** order được tạo trước khi product/SKU/category bị lưu trữ, **When** CUSTOMER/ADMIN mở chi tiết đơn, **Then** tên sản phẩm, SKU, thuộc tính, giá, số lượng và tổng dòng theo snapshot lúc đặt vẫn giữ nguyên; archive/restore không sửa order hay trạng thái giao dịch/kho.
5. **Given** khách đã nhận quote fingerprint khi toàn bộ SKU còn khả dụng, **When** ADMIN archive product hoặc SKU trước khi khách POST tạo order bằng quote cũ, **Then** order placement tính lại availability trong transaction và từ chối; quote fingerprint cũ không được dùng để đặt SKU đã bị khóa, không tạo order/reservation một phần.

---

### User Story 4 — Audit các lần lưu trữ/khôi phục (Priority: P2)

ADMIN có thể xác định người thực hiện và thời điểm của từng thao tác lưu trữ hoặc khôi phục.

**Why this priority**: Có thể kiểm tra trách nhiệm và lịch sử thay đổi khi một mặt hàng hoặc category biến mất/được đưa lại vào danh sách.

**Independent Test**: ADMIN A lưu trữ, ADMIN B khôi phục cùng record; đọc lịch sử và xác nhận cả hai sự kiện có actor/time đúng, không ghi nhầm account.

**Acceptance Scenarios**:

1. **Given** ADMIN thực hiện lưu trữ hoặc khôi phục, **When** thao tác thành công, **Then** lịch sử tương ứng ghi đúng loại thao tác, actor ADMIN và thời điểm; thao tác bị từ chối không được ghi như thành công.
2. **Given** thao tác bị STAFF/CUSTOMER gọi trực tiếp hoặc ADMIN gửi lại khi record đã ở trạng thái đích, **When** backend xử lý, **Then** quyền được kiểm tra ở backend và lịch sử không ghi nhận một chuyển trạng thái thành công giả.

---

### User Story 5 — ADMIN tạo/sửa sản phẩm với mã và slug an toàn (Priority: P1)

Khi tạo sản phẩm, backend tự cấp `productCode` dạng `SP000123`; form báo “Tự tạo khi lưu” và hiển thị mã sau khi tạo thành công. ProductCode cũ được giữ nguyên và không đổi khi sửa sản phẩm. Slug mới được gợi ý từ tên tiếng Việt và ADMIN có thể sửa trước khi lưu. Backend chuẩn hóa và cấp hậu tố khi slug trùng, kể cả với sản phẩm archived hoặc request đồng thời. Đổi tên sản phẩm cũ không tự đổi slug.

**Why this priority**: Mã sản phẩm phải ổn định và duy nhất kể cả khi nhiều ADMIN tạo đồng thời; URL sản phẩm cũ không đổi chỉ vì tên hiển thị được sửa.

**Independent Test**: Tạo đồng thời nhiều sản phẩm, tạo tên tiếng Việt có dấu và slug trùng/slug của record archived; xác nhận productCode khác nhau, slug hợp lệ/duy nhất và hậu tố ổn định. Đổi tên sản phẩm cũ rồi kiểm tra productCode/slug giữ nguyên; đổi slug tường minh rồi thử slug trùng.

**Acceptance Scenarios**:

1. **Given** ADMIN tạo sản phẩm mới, **When** lưu thành công, **Then** form trước save hiển thị “Tự tạo khi lưu”; backend cấp productCode dạng `SP` + tối thiểu sáu chữ số bằng counter nguyên tử, unique index bảo vệ; response/editor hiển thị mã cấp. SKU biến thể vẫn là định danh riêng.
2. **Given** nhiều request tạo sản phẩm chạy đồng thời, **When** cùng lúc cấp productCode hoặc cùng slug nền, **Then** mọi request hợp lệ nhận productCode duy nhất; slug được gắn hậu tố duy nhất, không làm request thua race thất bại chỉ vì trùng slug.
3. **Given** tên tiếng Việt “Tủ gỗ Đà Lạt” và slug đề xuất/trùng, **When** tạo sản phẩm, **Then** gợi ý/chuẩn hóa thành slug ASCII lowercase dạng kebab-case; slug trùng với sản phẩm thường hoặc archived được cấp hậu tố (`-2`, `-3`, ...). ADMIN sửa tay trước khi lưu thì backend vẫn chuẩn hóa và áp quy tắc duy nhất.
4. **Given** ADMIN sửa sản phẩm cũ, **When** đổi tên hoặc gửi update, **Then** productCode cũ không đổi, slug hiện có được giữ; chỉ slug được Admin đổi tường minh mới validate format/uniqueness. Backend từ chối đổi productCode.

### User Story 6 — ADMIN chọn danh mục qua cửa sổ tìm kiếm (Priority: P1)

Form tạo/sửa sản phẩm chọn danh mục bằng dialog thay cho dropdown dài. Dialog tìm trên toàn bộ danh mục đủ điều kiện, phân trang ở API, hiển thị tên và đường dẫn đầy đủ. Chỉ danh mục cấp cuối chưa archived có cha còn khả dụng được chọn. Search là draft tới nút Tìm kiếm/Enter; selection hiện tại không mất khi query/page đổi; Hủy/Escape không thay đổi lựa chọn của form.

**Why this priority**: Cây danh mục cần chọn chính xác theo đường dẫn, không phụ thuộc danh sách đã tải một phần; backend phải kiểm tra lại khi danh mục đổi trong lúc form mở.

**Independent Test**: Tạo nhiều trang danh mục lá cùng tên ở các nhánh khác nhau, tìm theo tên/đường dẫn, chọn, phân trang, hủy và thử category bị archive/không còn là leaf trước submit.

**Acceptance Scenarios**:

1. **Given** ADMIN mở form tạo/sửa, **When** chưa chọn hoặc đã chọn danh mục, **Then** trường “Danh mục” nêu path hiện tại và nút mở dialog luôn ghi “Chọn danh mục”; selection hiện tại không bị xóa khi mở.
2. **Given** dialog có nhiều trang, **When** tìm theo tên/path, **Then** chỉ bấm Tìm kiếm hoặc Enter trong ô mới áp dụng query và về trang 1; paging dùng applied query; API tìm trên toàn bộ danh mục phù hợp, mỗi dòng có tên/path/nút Chọn.
3. **Given** ADMIN chọn một danh mục rồi tìm/chuyển trang, **When** dialog còn mở, **Then** form selection cũ được giữ cho tới khi chọn danh mục khác. Chọn một kết quả cập nhật path và đóng dialog; Hủy/Escape không đổi lựa chọn trước dialog và trả focus về nút mở.
4. **Given** danh mục được chọn bị archived, parent bị archived/inactive, hoặc category vừa có child trước khi submit, **When** ADMIN lưu sản phẩm, **Then** backend từ chối mutation; product mới không được tạo, product cũ không đổi category/field, form giữ selection/draft và hướng dẫn tải lại hoặc chọn category khả dụng.

### User Story 7 — ADMIN tạo SKU với mã và bộ thuộc tính ổn định (Priority: P1)

ADMIN thêm biến thể trong dialog bằng mã SKU do backend tự cấp theo productCode và sequence của sản phẩm. SKU hiện tại được giữ cố định khi sửa thuộc tính/giá/trạng thái, archived SKU vẫn giữ chỗ. Thuộc tính có key ổn định và label tiếng Việt dễ đọc; các trường gợi ý có thể bỏ, thêm và đổi tên; một SKU mặc định không attributes được phép. Trong cùng product không thể tạo hai SKU có cùng bundle thuộc tính, kể cả bundle đã nằm ở SKU archived; nếu match archived SKU thì Admin được hướng dẫn khôi phục SKU đó.

**Why this priority**: SKU là định danh duy nhất cho giá/tồn của biến thể; sinh mã nhất quán và chặn bundle trùng để không tạo các biến thể không phân biệt được.

**Independent Test**: Tạo SKU với từng tổ hợp/tùy chọn thuộc tính, gửi request lặp và concurrent; tạo SKU mặc định; thử tên/giá trị thiếu, duplicate names, bundle trùng active/archived, sửa giá/thuộc tính và gửi đổi SKU.

**Acceptance Scenarios**:

1. **Given** ADMIN thêm SKU cho product `SP000123`, **When** tạo thành công, **Then** API tự cấp `SP000123-V001` (số thứ tự ba chữ số tối thiểu theo product), form trước lưu hiển thị “Tự tạo khi lưu”, response/list hiện mã cấp; client SKU giả bị bỏ qua. SKU cũ không đổi khi sửa thuộc tính/giá, lưu trữ hay khôi phục.
2. **Given** nhiều request tạo SKU đồng thời hoặc request gửi lặp cho cùng bộ thuộc tính, **When** backend xử lý, **Then** sequence atomic + global unique index không cấp SKU trùng; cùng product/bundle chỉ tạo tối đa một SKU, không tạo thêm SKU do retry cùng lệnh.
3. **Given** ADMIN bỏ mọi thuộc tính hoặc để trống toàn bộ dòng gợi ý, **When** lưu SKU, **Then** attributes là `{}` và chỉ cho phép một SKU mặc định/product. Thêm/bỏ một phần thuộc tính vẫn hợp lệ; mỗi dòng có cả tên và giá trị hoặc được bỏ qua nếu trống hoàn toàn.
4. **Given** ADMIN nhập tên thuộc tính lặp sau chuẩn hóa hoặc dòng chỉ có tên/giá trị, **When** lưu, **Then** request bị từ chối và không có SKU/inventory balance mới. Nhãn “Màu sắc/Chất liệu/Kích thước” dùng keys `color/material/size`; dữ liệu cũ không nhãn vẫn đọc được.
5. **Given** bộ thuộc tính trùng với SKU active hoặc archived khác trong cùng product, **When** thêm/sửa SKU, **Then** không tạo/update bundle trùng; archived match trả SKU hiện có và hướng dẫn khôi phục. Không tạo unique-index migration phá dữ liệu legacy; các record cũ được scan/so identity trong product fence.

### Edge Cases

- Product bị lưu trữ khi SKU con đang active/inactive: archive cha khóa bán tất cả SKU nhưng giữ nguyên trạng thái riêng; restore product về chưa bán, không restore SKU archive riêng.
- Một lần xác nhận category archives toàn nhánh; bất kỳ sản phẩm đang bán nào tại bất kỳ cấp nào chặn toàn bộ nhánh. Restore cha không cascade restore child.
- SKU/productCode/slug luôn được giữ chỗ kể cả khi archive; xung đột legacy lúc restore bị từ chối và lỗi phải xác định trường trùng.
- Restore child category bị chặn khi parent không tồn tại/đang archived/không thỏa cây hợp lệ; ADMIN có thể khôi phục parent trước hoặc chuyển child tới parent hợp lệ.
- Sản phẩm có nhiều SKU; chỉ một SKU bị lưu trữ thì các SKU không lưu trữ vẫn theo trạng thái riêng và khả năng bán hiện hành.
- Cart có nhiều dòng và một dòng bị lưu trữ sau khi thêm; giữ line snapshot để hiển thị/xóa nhưng không tạo đơn một phần.
- Quote fingerprint được phát hành trước archive; status phải được kiểm tra lại ở order placement, không chỉ lúc phát hành quote.
- Archive/restore cạnh tranh với cập nhật trạng thái bán, di chuyển sản phẩm khỏi category hoặc một archive/restore khác; chỉ phản hồi thành công khi trạng thái thực sự được commit.
- Lưu trữ category phải kiểm tra sản phẩm đang bán trong phạm vi được xác định; kết quả cần nêu rõ sản phẩm nào cần chuyển trước.
- Record khôi phục bị mất quyền truy cập, không còn tồn tại hoặc đã đổi trạng thái bởi thao tác khác phải báo lỗi rõ, không ghi audit thành công.
- Filter draft, đổi trang, clear, tải lại và Back/Forward không được làm áp dụng ngầm các filter chưa tìm kiếm.
- STAFF/CUSTOMER không được archive/restore bằng giao diện hoặc request trực tiếp.
- Sản phẩm/SKU/category được tham chiếu bởi order lịch sử không bị xóa cứng hoặc làm đổi snapshot order.
- ProductCode sequence khởi động cạnh tranh, trùng với productCode `SP...` cũ (kể cả archived), hết safe integer hoặc product insert lỗi; không trùng mã đã dùng, transaction/data product không commit dở và mã bị bỏ trống có thể được skip.
- Slug trùng do sản phẩm archived hoặc concurrent create; retry chỉ cấp suffix cho slug, không sửa slug/productCode của record đã tồn tại.
- Form sửa product chỉ đổi tên nhưng không gửi slug; slug cũ phải giữ. Form tạo tự gợi ý slug theo tên cho tới khi Admin sửa thủ công.
- Category picker có nhiều trang, query draft, kết quả rỗng/lỗi, lựa chọn cũ, category bị archive hoặc trở thành non-leaf trong khi form mở.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Chỉ ADMIN MUST được lưu trữ hoặc khôi phục product, SKU và category. Backend MUST từ chối các thao tác tương tự từ STAFF, CUSTOMER hoặc guest.
- **FR-002**: Lưu trữ MUST là trạng thái quản lý riêng với product `businessStatus`, SKU `isActive` và category `isActive`; MUST NOT xóa cứng record hoặc tự sửa thông tin trong order đã tạo.
- **FR-003**: Danh sách quản lý mặc định MUST ẩn record đã lưu trữ. Mỗi loại record MUST có tab/nhóm Đã lưu trữ với tìm kiếm, phân trang và thao tác khôi phục.
- **FR-004**: Bộ lọc/từ khóa MUST là draft đến khi ADMIN bấm “Tìm kiếm”; việc nhập hoặc đổi filter không được đổi tập kết quả hay tự tải kết quả theo draft. Phân trang dùng filter đã áp dụng; thao tác xóa filter phải đưa form/URL/kết quả về trạng thái không lọc theo quy tắc list hiện hành.
- **FR-005**: Product hoặc SKU đã lưu trữ MUST bị ẩn khỏi storefront tương ứng và MUST NOT được thêm mới/tăng số lượng/mua. Product URL trực tiếp và các đường đọc public MUST không làm lộ product đã lưu trữ như mặt hàng có thể mua.
- **FR-006**: Cart đã có line trỏ tới product/SKU được lưu trữ MUST thể hiện line là không khả dụng, cho phép khách nhận biết và xóa; MUST NOT tự bỏ line hoặc giảm số lượng theo các quy tắc cart hiện hành; thao tác thêm/tăng/quote/checkout MUST bị chặn.
- **FR-007**: Nếu cart có bất kỳ dòng product/SKU đã lưu trữ, yêu cầu mua toàn giỏ MUST thất bại toàn bộ, không tạo order/reservation hoặc kết quả checkout một phần. Khi tạo order, backend MUST tính lại catalog availability trong transaction; quote fingerprint đã phát hành trước archive không cấp quyền mua sau khi product/SKU bị khóa.
- **FR-008**: Lưu trữ một category MUST lưu trữ toàn bộ category chưa archived trong nhánh hiện tại (tối đa hai cấp) trong một transaction và ghi một event cho mỗi category đổi trạng thái. Trước xác nhận, ADMIN MUST xem preview các category bị ảnh hưởng. Sản phẩm đang bán (product không archived có `businessStatus=ACTIVE` và ít nhất một SKU không archived, `isActive=true`) ở bất kỳ cấp nào MUST chặn cả nhánh; response phải nêu tên/mã sản phẩm, category gán sản phẩm và đường mở danh sách sản phẩm để chuyển chúng. Không category nào/event nào được commit nếu preview hoặc revalidation thấy blocker/lỗi.
- **FR-009**: Product được khôi phục MUST trở về danh sách quản lý thường ở trạng thái chưa bán; SKU được archive riêng MUST được khôi phục riêng và trở về danh sách SKU thường ở trạng thái không hoạt động. Restore category chỉ khôi phục chính category, không cascade sang con; child archived chỉ được khôi phục nếu parent hiện hữu, không archived và thỏa quy tắc cây hiện hành, hoặc sau khi ADMIN chuyển nó sang parent hợp lệ. Restore MUST giữ nguyên visibility `isActive` của category thay vì đổi cờ; category legacy hidden không được tự public. Category lifecycle UI/API không được cung cấp thao tác Ẩn/Bật riêng.
- **FR-010**: Mỗi lần lưu trữ và khôi phục thành công MUST lưu loại thao tác, actor ADMIN và thời điểm để ADMIN tra cứu. Thao tác lỗi/bị từ chối MUST NOT được ghi như một lần chuyển trạng thái thành công.
- **FR-011**: Order tạo trước khi lưu trữ MUST tiếp tục hiển thị snapshot đã lưu tại thời điểm đặt (tên, SKU, thuộc tính, giá, số lượng và tổng dòng); archive/restore MUST NOT đổi trạng thái order, payment, reservation, kho hoặc refund.
- **FR-012**: Lưu trữ product MUST ẩn product và khóa mua mọi SKU con theo trạng thái cha mà không đổi trạng thái riêng từng SKU. Restore product MUST đưa product về chưa bán, không xóa trạng thái archive riêng của SKU con; SKU archive riêng chỉ được khôi phục bằng thao tác khôi phục SKU riêng.
- **FR-013**: Hệ thống MUST giữ tính duy nhất toàn hệ thống của productCode, product slug và SKU theo R-02, kể cả khi record đã archived. Nếu dữ liệu cũ làm identifier conflict khi restore, MUST từ chối restore, giữ record archived và báo rõ trường bị trùng.
- **FR-014**: Admin category workspace MUST chỉ cung cấp danh sách chính và tab Đã lưu trữ với search/pagination/restore. MUST NOT render hide/enable controls, hidden-status badge hoặc hidden-status filter. Existing hidden category data remains non-public during review/migration; eligible branches can be archived, while blocked branches remain hidden and report the exact product/category moves needed.
- **FR-015**: Mọi action Khôi phục product, SKU và category MUST mở dialog xác nhận nêu đúng bản ghi và trạng thái/tác động sau khôi phục. Chỉ xác nhận tường minh mới gửi request; hủy/đóng MUST giữ nguyên trạng thái archived. Dialog phải hiển thị loading/error và xử lý focus-return đúng.
- **FR-016**: Admin API tạo product MUST tự cấp `productCode` theo mã `SP` + tối thiểu sáu chữ số qua atomic counter. Unique productCode index vẫn là nguồn chặn trùng trên toàn collection; archived codes tiếp tục được dành chỗ. API MUST NOT tin productCode do client gửi. API update MUST giữ nguyên productCode; productCode cũ được bảo toàn.
- **FR-017**: Form product mới MUST gợi ý slug từ tên tiếng Việt bằng bỏ dấu, lowercase và chuẩn hóa kebab-case; gợi ý tự cập nhật theo tên chỉ tới khi ADMIN sửa slug. Backend tạo mới MUST normalize slug và chọn hậu tố duy nhất kể cả với archived record/concurrent request. Update tên MUST NOT tự đổi slug; slug đổi tường minh phải hợp lệ và unique.
- **FR-018**: Product editor MUST dùng trường “Danh mục” cùng nút mở picker dialog, không dùng danh sách select dài. Category picker API MUST search toàn bộ danh mục cấp cuối `isActive=true`, chưa archived, có parent root khả dụng; response paged gồm tên/path. Query draft chỉ áp dụng qua Search/Enter; paging dùng applied query và giữ lựa chọn hiện tại.
- **FR-019**: Backend create/update product MUST kiểm tra lại category trong transaction/write fence: danh mục còn tồn tại, leaf, không archived, có visibility khả dụng; category mới/đổi phải có parent hợp lệ. Nếu category được archive, parent mất khả dụng hoặc leaf vừa có child, MUST từ chối toàn mutation, giữ product/form state và trả lỗi chỉ dẫn.
- **FR-020**: Chọn trong dialog mới thay selection của form. Hủy/Escape giữ nguyên selection trước khi mở và trả focus về trigger; API/network error không được làm mất draft hay báo lưu thành công.
- **FR-021**: Mọi SKU mới từ Admin API MUST được backend cấp SKU theo `<productCode>-V` + sequence ba chữ số tối thiểu. Sequence increment MUST atomic theo product và global unique `Variant.sku` index vẫn là guard cuối; generation phải skip SKU đã tồn tại, kể cả archived. Client SKU trong create payload không phải nguồn cấp mã. SKU đã tạo MUST bất biến qua updates/archive/restore.
- **FR-022**: Variant attribute data MUST tách stable key khỏi display label. Standard keys `material`, `color`, `size` và các legacy documents không có `attributeLabels` MUST tiếp tục đọc/hiển thị được. ADMIN có thể chọn gợi ý Màu sắc/Chất liệu/Kích thước, thêm/bỏ trường tùy ý và lưu SKU mặc định không attributes.
- **FR-023**: Backend MUST bỏ qua row trống hoàn toàn, từ chối row chỉ có label/value và duplicate normalized attribute names trong một request. Backend MUST ngăn bundle trùng trong cùng product qua các SKU active và archived; empty bundle là default SKU và tối đa một/product. Nếu trùng archived SKU, lỗi phải nêu SKU để Admin khôi phục; không tạo SKU thay thế.
- **FR-024**: SKU sequence and attribute-bundle checks MUST execute under the product lifecycle write fence/transaction so concurrent creates/updates cannot create duplicate SKU codes or attribute bundles. A failed write MUST NOT create a Variant or InventoryBalance; counter gaps are allowed, SKU reuse is not.
- **FR-025**: Before adding any new database uniqueness constraint/migration for attribute identity, legacy attribute keys and duplicate bundles MUST be audited. Existing `material/color/size` and arbitrary legacy keys remain readable; current implementation MUST NOT rename/merge existing variants at startup.

### Truy vết yêu cầu nghiệp vụ R-xx

- **R-01 — trực tiếp**: chỉ ADMIN được quản lý catalog; STAFF/CUSTOMER bị backend từ chối.
- **R-02 — trực tiếp và mở rộng theo chỉ dẫn feature 011**: dữ liệu product/category/SKU, trạng thái bán, SKU/productCode/slug duy nhất; bản lưu trữ không được bán mới.
- **R-04 — trực tiếp**: trạng thái catalog được kiểm tra lại đối với line đã ở trong cart; line không khả dụng vẫn tuân theo các quy tắc hiển thị/xóa hiện hành.
- **R-05 — trực tiếp**: checkout phải từ chối line không còn đủ điều kiện mua, không tạo order/giữ hàng một phần.
- **Order snapshots — quyết định đã triển khai ở feature 007**: thay đổi catalog hiện tại không viết lại dữ liệu đơn cũ.

### Key Entities *(include if data involves)*

- **Product lưu trữ**: sản phẩm không còn trong danh sách quản lý mặc định hoặc storefront; record và các snapshot order tham chiếu vẫn được giữ.
- **SKU lưu trữ**: một biến thể không còn trong danh sách SKU thường/storefront và không thể được mua mới; trạng thái riêng được giữ khi product cha archive, còn archive riêng cần thao tác restore riêng.
- **Category lưu trữ**: danh mục được ẩn khỏi danh sách thường/public tree; category cha chỉ archive sau khi mọi child archived và không còn sản phẩm đang bán; restore không khôi phục child.
- **Lịch sử lưu trữ/khôi phục**: mỗi chuyển trạng thái thành công, loại thao tác, actor ADMIN và thời điểm.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% product/SKU/category đã lưu trữ vắng mặt trong danh sách thường sau khi danh sách tải mới; 100% chỉ xuất hiện trong phần Đã lưu trữ tương ứng.
- **SC-002**: 100% thao tác archive/restore trái quyền bị backend từ chối và không làm thay đổi trạng thái hoặc lịch sử.
- **SC-003**: 100% line cart có product/SKU lưu trữ không thể tạo quote/order; cart không mất line hoặc giảm quantity tự động.
- **SC-008**: 100% quote được phát trước archive không thể tạo order sau khi product/SKU liên quan bị archive; không có order/reservation dở dang.
- **SC-004**: 100% order tạo trước archive vẫn hiển thị các giá trị snapshot ban đầu và không có field catalog archive ghi đè chúng.
- **SC-005**: 100% archive/restore thành công có actor/time tra cứu được; không có thao tác thất bại nào được trình bày như thành công.
- **SC-006**: 100% bộ lọc archived không ảnh hưởng kết quả trước khi bấm Tìm kiếm; phân trang/reload/Back-Forward giữ query đã áp dụng.
- **SC-007**: Không category nào còn sản phẩm đang bán trong phạm vi được quyết định bị archive thành công; yêu cầu bị chặn đưa ra hướng dẫn chuyển sản phẩm.
- **SC-009**: Một lần xác nhận archive category ghi toàn bộ category chưa archived trong nhánh và events nguyên tử; blocker hoặc lỗi giữa chừng để lại 100% state/events như trước.
- **SC-010**: Category `isActive=false` cũ không xuất hiện trên storefront trong mọi preview/archive/restore path; restore giữ `isActive=false` và không tạo nút Ẩn/Bật.
- **SC-011**: 100% action khôi phục product/SKU/category yêu cầu xác nhận tường minh; hủy không gửi mutation và bản ghi vẫn archived.
- **SC-012**: 100% concurrent product create nhận productCode toàn cục không trùng; productCode cũ/archived không bị đổi hoặc tái sử dụng.
- **SC-013**: 100% create slug trùng (kể cả archived/concurrent) lưu được với slug unique hợp lệ; update tên đơn thuần giữ slug/productCode cũ.
- **SC-014**: Category picker phân trang/tìm kiếm trên toàn tập eligible category; draft search không gửi request/filter trước submit; no eligible parent/leaf/archive race không tạo hoặc cập nhật product một phần.
- **SC-015**: Picker cancel/Escape giữ nguyên category selection và trả keyboard focus; chọn mục lưu đúng category/path và lỗi stale selection giữ draft để sửa.
- **SC-016**: 100% concurrent/repeated SKU create requests within one product use distinct generated SKU or return duplicate-bundle guidance; no sibling/archived code is reused.
- **SC-017**: Attribute rows with partial/duplicate labels never create a SKU; completely blank rows are ignored; one empty/default bundle is allowed; archived duplicate bundle directs to restore.
- **SC-018**: Standard/legacy keys render friendly labels, and stored stable keys/labels survive variant edit plus public/admin reads without changing existing Order snapshots.

## Assumptions

- Archive là trạng thái riêng, khác với “Ngừng kinh doanh” và SKU “Không hoạt động”. Category `isActive` được giữ để tương thích và đảm bảo dữ liệu legacy hidden vẫn không public; UI/API lifecycle không còn cho toggle cờ này.
- Khôi phục category chỉ xóa archive trên đúng record và giữ nguyên `isActive`; vì vậy legacy hidden không tự public. Product/SKU giữ quy tắc khôi phục hiện tại.
- “Sản phẩm đang bán” để chặn archive nhánh category được nhận diện theo product chưa archived, `businessStatus=ACTIVE` và ít nhất một SKU chưa archived, đang active; phạm vi gồm category được chọn và mọi descendants. Backend lặp lại check sau preview, trong transaction.
- Product/SKU/category identifiers vẫn unique và được dành chỗ khi archive; các xung đột dữ liệu cũ không được tự sửa hoặc resolve bằng cách tạo định danh trùng.
- Cart line không khả dụng được giữ nguyên để khách xem và tự xóa, phù hợp với quyết định cart hiện hành; không tự xóa/rút số lượng.
- Audit thời gian dùng thời điểm server ghi nhận thao tác, không dùng thời gian do trình duyệt gửi.
- Không mở rộng feature sang xóa cứng, dọn file ảnh, sửa nội dung catalog, kho, payment hoặc thay đổi dữ liệu order lịch sử.

## Owner Decisions Applied — 2026-11-17

1. Product archive hides the product and blocks sale for every child SKU through parent state without changing each SKU's own state. Product restore returns it to not-for-sale; separately archived SKUs require their own restore.
2. Category archive previews the whole branch and, after one confirmation, atomically archives every non-archived category in that branch. A selling product at any level blocks the whole operation; response/UI identifies product name/code/category and links to the product list. Parent restore affects only the parent. A child can be restored only under a valid parent, or after moving it to a valid parent.
3. SKU/productCode/slug identifiers remain reserved under the existing uniqueness rules even while archived. A legacy conflict blocks restore and the error identifies the conflicting field.

## Owner Decisions Applied — 2026-11-17 (category lifecycle refinement)

1. Category management exposes only “Lưu trữ” and “Khôi phục”; remove separate hide/enable actions and hidden status filters/badges. The backend category edit endpoint must reject attempts to change `isActive`.
2. Existing `isActive=false` category data is legacy-hidden and remains excluded from storefront. Keep the existing visibility value through branch archive and individual restore. Admin can archive eligible hidden branches; when a selling product blocks conversion, keep the branch hidden and guide Admin to move each listed product before retrying.

## Owner Decision Applied — 2026-11-18 (restore confirmation)

Every product, SKU, and category restore begins with a confirmation dialog naming the record and explaining the resulting state. Cancel/close does not call the restore API; only the explicit confirm action commits the restore.

## Owner Decisions Applied — 2026-11-18 (product identity and category picker)

1. New productCode is server-assigned from an atomic sequence (`SP` plus at least six digits); never reuse an existing code, including archived. Existing productCode is immutable on edit. Database unique index remains the final collision guard.
2. New slug suggestion follows Vietnamese transliteration and kebab-case rules; user edits stop auto-follow. Create normalizes and suffixes duplicates atomically, including archived slugs and races. Rename keeps old slug; explicit slug changes validate uniqueness.
3. Product category selection is a paged API dialog. Candidates are non-archived final-level categories whose parent is active/available. Search is draft until Enter/Search; query and current form selection survive paging. Cancel/Escape leaves the old selection and returns focus. Create/update recheck category eligibility at commit.
4. The product form's picker trigger is always labelled “Chọn danh mục”, whether a category is selected or not; the selected full path communicates the current choice and the label does not change to “Đổi”.

## Owner Decision Applied — 2026-11-18 (SKU editor)

New SKU is assigned by the server from the immutable productCode and a per-product atomic sequence, e.g. `SP000123-V001`; legacy SKU codes stay unchanged. The server retries bounded sequence/index conflicts, keeps global SKU uniqueness, and never reuses archived SKU codes. Attribute keys are stable data identifiers while human labels are separate; standard `material/color/size` keys remain compatible. Attribute rows are optional and extensible; one empty/default SKU per product is allowed. Blank rows are ignored; half-filled rows and duplicate normalized names are rejected. Attribute bundles, including archived siblings and the empty default bundle, are checked within a product fence. If a matching archived SKU exists, guide Admin to restore it rather than create another. No attribute-bundle database unique index or destructive backfill is added until legacy duplicates are audited.

## Owner Decision Applied — 2026-11-18 (SKU editor)

SKU create is server-generated from the productCode prefix and a product-specific atomic sequence (`<productCode>-V001`); productCode/SKU old codes are immutable and never reused, including archived records. Attribute rows use stable data keys and separate display labels, with Màu sắc/Chất liệu/Kích thước suggestions and legacy `color/material/size` compatibility. Attribute rows are optional; empty rows are ignored, partial rows and normalized duplicate names are rejected; only one empty/default SKU is permitted per product. Duplicate bundles, including archived SKUs, are blocked and archived matches guide Admin to restore. Do not add a schema uniqueness index/data migration for attribute bundles before auditing legacy duplicates; transactional service-level checks include archived records.
