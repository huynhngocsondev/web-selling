# Feature Specification: Danh mục, sản phẩm và biến thể SKU

**Lát dữ liệu local 12/12/2026 (R-02):** Chủ dự án cho phép tự chọn 2–3 biến thể và giá minh họa cho mỗi trong 100 Product của `furniture_dev`; đây không phải nguồn giá/thuộc tính được Nhà Xinh xác nhận. Không thay contract CRUD hay quyền ADMIN, không thêm ảnh SKU sai màu, giữ balance `OPENING_PENDING`/0 nên không mở mua hàng. Plan, backup và readback ở `docs/LOCAL_VARIANTS_100_PLAN.md`/`docs/STATUS.md`; Atlas/Production không thuộc phạm vi.

**R-02 — mô tả giàu nội dung (11/12/2026):** ADMIN có thể định dạng mô tả và xen ảnh từ file đã kiểm tra; API chỉ nhận các node văn bản/tiêu đề/danh sách/ảnh catalog cho phép, giới hạn kích thước và attach ảnh trong transaction lưu product. Public render không chạy HTML từ người nhập. Mô tả cũ vẫn ở `description` dạng chữ và không bị mất; nội dung mới dùng `descriptionContent` kèm bản chữ để phục vụ tìm kiếm/SEO hiện tại. Thông số kỹ thuật giữ nguyên, không liên hệ ngầm với SKU. Tình huống: ảnh chưa attach 404, guest/STAFF không upload/lưu, nội dung lạ/XSS trả 400 không ghi DB, lưu thành công đọc lại ở trang khách, mô tả cũ không migration.

**Feature Branch**: `003-catalog-product-variants`

**Created**: 2026-10-18

**Status**: Implemented; product/SKU image selection and local storefront availability updated by owner request 2026-11-19; grouped storefront variant picker added 2026-11-30 and compact price/SKU/availability layout applied the same day (client UI only, no catalog schema/API change)

**Input**: User description: "Quản lý danh mục, sản phẩm và biến thể SKU; ADMIN quản lý dữ liệu tương ứng; khách xem danh sách/chi tiết, chọn biến thể và xem giá; làm rõ quyền STAFF, trạng thái ngừng hoạt động, tìm kiếm/lọc/phân trang và ảnh; không triển khai giỏ hàng, checkout, thanh toán, nhập/xuất hoặc giữ tồn kho; không hiển thị tồn kho giả; giữ nguyên D-01 đến D-04."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Khách duyệt danh mục và xem sản phẩm (Priority: P1)

Khách duyệt catalog sản phẩm nội thất, mở chi tiết một sản phẩm, chọn biến thể và xem đúng giá của biến thể đó. Catalog không thay thế các bước giỏ hàng hoặc mua hàng.

**Why this priority**: R-02 trực tiếp yêu cầu khách xem sản phẩm, chọn biến thể và xem thông tin giá tương ứng.

**Independent Test**: Dùng sản phẩm có các biến thể khác thuộc tính/giá và balance available, out-of-stock, hoặc chưa xác nhận; mở danh sách/chi tiết, chọn biến thể, xác nhận giá/trạng thái đúng. Không lộ số lượng; add-to-cart chỉ xuất hiện với biến thể AVAILABLE và tiếp tục qua backend stock gate.

**Acceptance Scenarios**:

1. **Given** có sản phẩm đang kinh doanh được gắn danh mục, **When** khách mở catalog, **Then** sản phẩm được liệt kê theo bộ lọc/sắp xếp đã chốt; sản phẩm discontinued không xuất hiện trong danh sách.
2. **Given** khách mở trực tiếp trang chi tiết của sản phẩm discontinued, **When** trang được hiển thị, **Then** thông tin sản phẩm có nhãn ngừng kinh doanh rõ ràng và không có thao tác mua.
3. **Given** sản phẩm có các biến thể được phép hiển thị với giá khác nhau, **When** khách xem sản phẩm trước khi chọn biến thể, **Then** giá khởi điểm là mức thấp nhất trong các biến thể được phép hiển thị và có nhãn “Từ …”; thứ tự sort theo giá dùng cùng mức này.
4. **Given** khách chọn một biến thể có giá bằng 0 hoặc lớn hơn 0, **When** biến thể được chọn, **Then** giao diện hiển thị đúng giá hiện hành của biến thể đó; giá khởi điểm của sản phẩm vẫn tuân theo AC3.
5. **Given** khách tìm kiếm/lọc catalog, **When** có hoặc không có kết quả phù hợp, **Then** tìm kiếm theo tên/mã sản phẩm/SKU, lọc category, sort theo tên/giá khởi điểm, phân trang 12 sản phẩm mỗi trang và có empty state dễ hiểu.
6. **Given** khách chọn một category cha, **When** catalog tải sản phẩm, **Then** kết quả gồm sản phẩm đủ điều kiện trong các category lá hậu duệ; chọn category con chỉ trả sản phẩm thuộc category đó.
7. **Given** sản phẩm có variant active nhưng balance bằng 0 hoặc tồn chưa được xác nhận, **When** khách mở list/detail, **Then** sản phẩm vẫn đọc được, status nói rõ hết hàng/chưa xác nhận, không có số lượng và không có CTA thêm giỏ.
8. **Given** variant có quantity khả dụng dương được Kho ghi nhận, **When** khách mở detail và thêm giỏ, **Then** CTA được phép hiển thị nhưng cart backend vẫn kiểm tra lại quantity và từ chối thao tác vượt tồn.
9. **Given** catalog dùng cây danh mục do chủ dự án cung cấp, **When** ADMIN và khách xem cây/lọc theo cha hoặc lá, **Then** các heading in đậm là 11 danh mục gốc, 56 nhãn phía dưới là danh mục con, 30 sản phẩm Nhà Xinh nằm ở đúng lá theo manifest taxonomy và danh mục chưa có hàng vẫn hiển thị.
10. **Given** trang chi tiết có gallery ảnh sản phẩm và biến thể tùy chọn có ảnh riêng, **When** khách chọn biến thể, **Then** gallery ưu tiên ảnh đúng SKU đó; khi SKU không có ảnh riêng, gallery dùng ảnh sản phẩm. Card/list luôn dùng ảnh sản phẩm.
11. **Given** sản phẩm có nhiều biến thể được mô tả bằng thuộc tính thật, **When** khách mở chi tiết, **Then** bộ chọn gom theo từng nhóm thuộc tính, mặc định chưa chọn và không hiện SKU của biến thể mặc định. Mọi lựa chọn của mọi nhóm luôn hiển thị theo thứ tự từ catalog; click lựa chọn chưa chọn thì chọn, click lại lựa chọn đang chọn thì bỏ chọn ngay chỉ trong nhóm đó, không làm đổi hoặc ẩn lựa chọn nhóm khác, không nút “Chọn lại”. Chọn đủ một tổ hợp hợp lệ mới cập nhật giá phía trên theo `priceVnd` của SKU đó và hiển thị ngay dưới bộ chọn một dòng gọn `SKU` + trạng thái (không card trùng thông tin); chỉ giá trị mà mọi biến thể mang nó đều inactive mới bị disable kèm lý do. Chưa đủ thuộc tính thì hiện hướng dẫn chọn đủ, không SKU, giá về mức “Từ …”; tổ hợp đủ nhưng không resolve thì báo không tồn tại thay vì SKU giả. Biến thể hết hàng/chưa xác nhận tồn vẫn chọn được để xem thông tin nhưng thao tác thêm giỏ bị chặn bằng thông báo dùng chung. Thao tác thêm giỏ, nếu hợp lệ, dùng đúng `variantId` đã chọn qua `cart.addItem` current; backend vẫn là nơi kiểm tra tồn.
12. **Given** một lựa chọn thuộc tính chỉ còn phiên bản hết hàng, **When** khách xem selector chi tiết, **Then** ô đó có nền/chữ xám thay vì dòng chữ đỏ “Hết hàng” bên trong; vẫn có thể chọn, nhận focus, đọc tình trạng qua tooltip/tên truy cập và dòng SKU/trạng thái sau khi chọn; thêm giỏ vẫn bị chặn. Biến thể ngừng hoạt động và tồn chưa xác nhận giữ trạng thái riêng.

---

### User Story 2 - ADMIN quản lý danh mục và sản phẩm (Priority: P1)

ADMIN quản lý cây danh mục tối đa hai cấp, sau đó tạo/cập nhật sản phẩm với tên, mã sản phẩm, slug, danh mục lá, mô tả, thông tin ảnh và trạng thái kinh doanh.

**Why this priority**: R-01 giao ADMIN quản lý sản phẩm; R-02 định nghĩa dữ liệu sản phẩm gắn với danh mục.

**Independent Test**: ADMIN tạo một danh mục và sản phẩm, sửa thông tin rồi mở catalog khách để kiểm tra dữ liệu mới. Thử dữ liệu sai và xác nhận hệ thống báo lỗi thay vì thông báo thành công giả.

**Acceptance Scenarios**:

1. **Given** ADMIN có quyền catalog, **When** ADMIN tạo danh mục gốc hoặc danh mục con hợp lệ, **Then** danh mục sẵn sàng để gắn sản phẩm theo giới hạn hai cấp.
2. **Given** có danh mục hợp lệ, **When** ADMIN tạo sản phẩm với các trường bắt buộc theo R-02, **Then** sản phẩm được lưu với danh mục đã chọn.
3. **Given** sản phẩm đã tồn tại, **When** ADMIN cập nhật mô tả, danh mục, thông tin ảnh hoặc trạng thái kinh doanh, **Then** catalog khách phản ánh dữ liệu đã lưu và trạng thái mua theo Q2.
4. **Given** ADMIN quản lý ảnh của sản phẩm, **When** ADMIN thêm, sắp xếp hoặc gỡ tham chiếu ảnh URL được duyệt kèm alt text, **Then** chi tiết khách hiển thị đúng danh sách/thứ tự ảnh; gỡ tham chiếu không xóa file nguồn.
5. **Given** một ảnh lỗi tải, **When** khách mở chi tiết sản phẩm, **Then** giao diện hiển thị ảnh dự phòng trung tính và thông tin thay thế mô tả ảnh không tải được.
6. **Given** ADMIN tạo danh mục con, **When** danh mục cha đã có sản phẩm hoặc thao tác tạo cấp thứ ba/tự làm cha/tạo vòng lặp, **Then** thao tác bị từ chối; nếu cha đang có sản phẩm ADMIN phải chuyển chúng sang danh mục lá khác trước.
7. **Given** ADMIN vô hiệu hóa danh mục cha, **When** khách mở catalog hoặc direct product URL trong nhánh đó, **Then** toàn bộ nhánh bị ẩn mà trạng thái riêng của con/sản phẩm không đổi. Khi bật lại cha, chỉ mục đủ điều kiện theo trạng thái riêng mới hiện.
8. **Given** STAFF hoặc CUSTOMER thử ghi catalog, **When** họ thao tác qua giao diện hoặc gửi request trực tiếp, **Then** backend từ chối; chỉ ADMIN có quyền ghi.
9. **Given** productCode hoặc product slug đã tồn tại, **When** ADMIN tạo sản phẩm khác với cùng giá trị, **Then** hệ thống từ chối và dữ liệu cũ không bị thay đổi.
10. **Given** ADMIN có nhiều danh mục gốc hoặc nhiều con cùng cha, **When** tạo thêm danh mục, **Then** cây quản trị xếp mục mới trước các mục cùng cấp, giữ con dưới đúng cha; sửa mục cũ không đổi vị trí theo thời điểm sửa. Tạo gốc từ trang phân trang/tìm kiếm đưa về đầu danh sách không lọc. Thứ tự storefront không thay đổi.
11. **Given** ADMIN đang xem danh sách sản phẩm phân trang hoặc có bộ lọc, **When** tạo sản phẩm mới, **Then** tab Sản phẩm sắp theo thời điểm tạo giảm dần (kể cả các trang và kết quả lọc), lưu xong quay về danh sách không lọc/trang đầu thấy sản phẩm mới. Sửa sản phẩm cũ không đẩy nó lên đầu; tab Đã lưu trữ và catalog khách giữ thứ tự cũ.

---

### User Story 3 - ADMIN quản lý biến thể và SKU (Priority: P1)

ADMIN thêm và cập nhật biến thể thuộc một sản phẩm. Mỗi biến thể có SKU, thuộc tính mô tả, giá và trạng thái hoạt động riêng. Tồn kho không thuộc feature này.

**Why this priority**: R-02 yêu cầu SKU duy nhất toàn hệ thống, giá và trạng thái theo biến thể.

**Independent Test**: Tạo hai biến thể khác thuộc tính/giá, thử gán SKU đã dùng ở một biến thể khác và xác nhận lỗi trùng. Kiểm tra trạng thái/giá từng biến thể trên chi tiết khách.

**Acceptance Scenarios**:

1. **Given** ADMIN nhập SKU chưa được sử dụng và giá không âm, **When** lưu biến thể, **Then** biến thể thuộc đúng sản phẩm với các thuộc tính, giá và trạng thái đã nhập.
2. **Given** SKU đã thuộc bất kỳ biến thể nào, **When** ADMIN tạo biến thể mới với cùng SKU, **Then** hệ thống từ chối và không tạo biến thể trùng.
3. **Given** ADMIN đặt giá bằng 0, **When** lưu biến thể, **Then** giá 0 được chấp nhận.
4. **Given** biến thể không hoạt động, **When** khách xem chi tiết sản phẩm, **Then** biến thể vẫn hiện trong bộ chọn nhưng disabled và không thể được chọn để mua.

---

### Edge Cases

- Hai thao tác đồng thời tạo cùng SKU không được tạo hai biến thể.
- SKU phải duy nhất giữa các sản phẩm, không chỉ trong cùng một sản phẩm.
- Product code và product slug đã được chốt duy nhất giữa các sản phẩm; SKU đã được chốt duy nhất giữa các biến thể.
- Giá âm bị từ chối; giá 0 hợp lệ.
- Sản phẩm không có biến thể hoặc mọi biến thể đều không hoạt động.
- Sản phẩm discontinued bị ẩn khỏi danh sách nhưng direct detail hiển thị unavailable; variant inactive hiện disabled.
- Cây category vượt hai cấp, category tự làm cha/tạo vòng lặp hoặc tạo child dưới category đang chứa sản phẩm.
- Sản phẩm được gán cho root chưa có child; khi muốn biến root đó thành parent, ADMIN phải chuyển sản phẩm sang leaf khác trước.
- Parent category bị disable khi có child/product; nhánh ẩn khỏi storefront mà status riêng của child/product không đổi. Re-enable parent không làm inactive child/product active.
- Direct product URL thuộc một nhánh có category ancestor disabled không được trả ra như dữ liệu catalog công khai.
- Category được sản phẩm tham chiếu bị ADMIN đổi tên; không có thao tác xóa cứng.
- Ảnh thiếu, hỏng hoặc không được phép sử dụng không được trình bày như ảnh sản phẩm hợp lệ; khi lỗi tải dùng fallback trung tính, không ảnh giả.
- Tìm kiếm/lọc không có kết quả, lỗi tải, hoặc chuyển tới trang không tồn tại phải có phản hồi rõ ràng.
- Giá thay đổi giữa các lần tải trang; giá phải gắn với biến thể đang chọn, không nhầm giá của biến thể khác.
- Không có dữ liệu tồn kho trong feature này; không suy diễn hoặc hiển thị số tồn hay nhãn còn hàng.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Hệ thống MUST cho ADMIN quản lý cây category tối đa hai cấp. Root có thể chứa child; cấm cấp ba, tự làm cha và vòng lặp. Product chỉ được gắn vào category leaf (child hoặc root chưa có child). Không cho thêm child vào category đang có product; ADMIN phải chuyển products sang leaf khác trước. Không hỗ trợ xóa cứng category.
- **FR-002**: Hệ thống MUST quản lý sản phẩm gồm tên, mã sản phẩm duy nhất, slug duy nhất giữa các sản phẩm, một danh mục, mô tả, danh sách tham chiếu ảnh và trạng thái kinh doanh theo R-02. Discontinued bị ẩn khỏi list; detail truy cập trực tiếp báo ngừng kinh doanh.
- **FR-003**: Hệ thống MUST quản lý biến thể thuộc sản phẩm, với SKU duy nhất toàn hệ thống, thuộc tính mô tả, giá không âm và trạng thái hoạt động riêng. Giá 0 MUST được chấp nhận.
- **FR-004**: Chỉ ADMIN MUST được tạo/cập nhật danh mục, sản phẩm và biến thể; backend MUST xác thực quyền ở mọi thao tác ghi. STAFF và CUSTOMER không có quyền ghi catalog.
- **FR-005**: Khách MUST xem danh sách/chi tiết sản phẩm, chọn biến thể và thấy đúng giá của biến thể đang chọn. Giá khởi điểm MUST là giá thấp nhất trong các biến thể được phép hiển thị; khi mức giá khác nhau, giao diện MUST ghi “Từ …”. Sort theo giá MUST dùng cùng mức giá thấp nhất này.
- **FR-006**: Variant inactive MUST NOT được chọn để mua; UI MUST hiển thị lựa chọn này disabled. Sản phẩm discontinued MUST NOT xuất hiện trong list; direct detail khi toàn bộ category path còn active được xem với nhãn ngừng kinh doanh. Nếu bất kỳ category nào trong path bị disabled, storefront và direct product URL MUST ẩn nhánh/product. Effective visibility MUST NOT ghi đè status riêng của child category hoặc product; re-enable ancestor chỉ làm hiện lại mục đủ điều kiện theo status riêng.
- **FR-007**: Customer catalog MUST search theo tên/mã sản phẩm/SKU; lọc category; sort tên/giá khởi điểm; phân trang 12 sản phẩm mỗi trang. Chọn category cha MUST gồm sản phẩm đủ điều kiện trong các category con; chọn category con MUST chỉ gồm sản phẩm thuộc nhánh đó. ADMIN list MUST hỗ trợ search theo tên/mã/SKU, lọc category/trạng thái và phân trang 12 mục. Bộ lọc trạng thái chỉ dành cho quản trị; API công khai MUST chỉ trả dữ liệu được phép hiển thị theo FR-006.
- **FR-008**: ADMIN MUST thêm ảnh sản phẩm bằng cách chọn file JPEG, PNG hoặc WebP tối đa 5 MiB, nhập alt text, sắp xếp và gỡ ảnh. Backend MUST kiểm tra nội dung ảnh, lưu binary trong MongoDB và phục vụ công khai sau khi gắn. ADMIN không thể thêm URL ngoài mới qua API catalog; tham chiếu cũ có thể giữ hoặc gỡ khi sửa. Gỡ tham chiếu MUST NOT xóa ảnh đã lưu. Customer detail MUST hiển thị alt text và ảnh dự phòng trung tính khi tải lỗi.
- **FR-009**: UI MUST có loading, empty, validation/error và lỗi kết nối bằng tiếng Việt; hoạt động với bàn phím, label/accessibility name, visible focus, liên kết lỗi, reduced-motion và responsive ở desktop/mobile.
- **FR-010**: Feature MUST NOT triển khai nghiệp vụ ghi tồn, nhập kho, xuất kho, giữ tồn hoặc reservation. Catalog chỉ đọc availability từ balance backend; UI MUST NOT hiển thị số lượng, mặc định available, hoặc nhãn còn hàng suy diễn.
- **FR-011**: UI MUST tái sử dụng hệ thống thiết kế hiện có; UI không thay backend authorization. Catalog đọc công khai; chỉ ADMIN có control ghi, còn thao tác ghi từ STAFF/CUSTOMER MUST bị backend từ chối.
- **FR-012 — owner extension 2026-11-19**: Public catalog MUST NOT ẩn sản phẩm chỉ vì tồn bằng 0 hoặc chưa được xác nhận. API MUST trả trạng thái khả dụng theo biến thể (`AVAILABLE`, `OUT_OF_STOCK`, `STOCK_NOT_CONFIRMED`) nhưng MUST NOT trả số lượng. Giá niêm yết/sort chỉ dựa trên variant active. UI MUST hiện phân biệt hết hàng với tồn chưa xác nhận; chỉ `AVAILABLE` mới cho phép thao tác thêm giỏ. Backend cart/checkout tiếp tục xác minh tồn, và feature catalog MUST NOT ghi/create inventory balance hoặc bỏ stock gate.
- **FR-013 — owner taxonomy 2026-11-19**: Category data MUST match `docs/catalog-refresh-2026-11/category-taxonomy.json`: every bold heading in the owner-provided image is a root; every regular label below it is a child. Keep the two-level limit and leaf-only product assignment. The 30 imported products MUST map to the most specific leaf supported by their source facts; categories without current products remain active and visible. Previous root records MUST be archived, not hard-deleted, after products move.
- **FR-014 — owner clarification 2026-11-19**: ADMIN active category-tree pagination MUST count root categories only. A page MUST show no more than the selected page size of roots (default 10), and MUST show all children of every expanded root on that page; expanded children do not consume root slots or increase the pagination result count. Search results matching child categories remain grouped under their root and count as one root result.
- **FR-015 — UI correction 2026-11-19**: Shared horizontal tab lists MUST retain horizontal scrolling when needed without producing a vertical scrollbar. Page-level scrolling and independent scrollable dialogs/menus/tables MUST remain unaffected.
- **FR-016 — owner clarification 2026-11-19**: ADMIN category roots MUST start collapsed when the category tree first loads. ADMIN MAY expand multiple roots; expansion state MUST be preserved across reloads of the tree in the same mounted screen. Search may temporarily auto-expand matching roots and clearing the search MUST restore the previous manual expansion state.
- **FR-017 — owner decision 2026-11-19**: Product images MUST remain the default/shared images for cards, lists and product detail. A variant MAY have an optional image reference; when the selected variant has one, detail MUST prioritize that image, otherwise use product images. ADMIN upload/attach/removal MUST use the existing validated local image asset lifecycle and authorization. Do not duplicate images for variants that differ only by size; do not attach a source image to a variant unless it is confirmed to show that exact variant.
- **FR-018 — storefront UX 2026-11-30, updated for independent toggle same day**: The public detail picker MUST derive its groups, option values and option order only from attributes returned by the catalog API; it MUST NOT invent colors, sizes, SKUs or placeholder variants. Initial state MUST be unselected and MUST NOT expose a default SKU; only a complete, resolvable selection MAY show SKU, exact price, availability and optional matching image. Clicking an unselected option MUST select it; clicking the selected option again MUST immediately clear only that group's choice. Other groups MUST keep their choices, every option MUST remain visible in its original order, and there MUST be no reset button or replacement control. There MUST be no duplicate “PHIÊN BẢN ĐÃ CHỌN” card or replacement card: the main price area MUST display the selected variant's authoritative `priceVnd` and a single non-card line below the picker MUST show SKU plus availability. Deselecting any required attribute MUST clear SKU/availability, revert to the product's starting price, disable add-to-cart and preserve product gallery state; reselecting a complete valid combination MUST resolve the exact `variantId`, price, SKU, availability and optional image. A complete but unresolvable selection MUST show an explicit message with no fabricated SKU or stale price. Only a value whose variants are all inactive MAY be disabled with a visible reason; a combination with no SKU MUST stay visible and be reported only when the customer completes it. Out-of-stock and unconfirmed-stock variants MUST stay selectable for information but MUST NOT pass the add-to-cart client guard. When a selected variant has no image, the product image list and its currently chosen index MUST be preserved. A blocked add MUST use the shared toast and inline message rather than a browser alert; a valid add MUST send the chosen `variantId` through the existing cart API. A genuinely unattributed variant is an alternative option in a neutral group, not an extra required attribute group; a partially missing attribute uses an explicit not-applicable option.

### Truy vết yêu cầu nghiệp vụ R-xx

- **R-02 — trực tiếp**: dữ liệu danh mục, sản phẩm, biến thể, SKU duy nhất, giá/trạng thái theo biến thể, sản phẩm discontinued không mua mới, variant inactive không thêm vào giỏ ở feature giỏ hàng sau.
- **R-01 — trực tiếp về vai trò**: ADMIN quản lý catalog; chủ dự án đã chốt STAFF không có quyền ghi catalog trong feature này.
- **R-03 — ngoài phạm vi**: tồn, nhập/xuất, lịch sử kho và giữ hàng không thuộc feature.
- **R-04/R-05/R-06/R-07 — ngoài phạm vi**: giỏ, checkout, tổng thanh toán, payment và hạn giữ hàng không thuộc feature. Catalog chỉ hiển thị giá cấu hình theo biến thể.

### Key Entities *(include if feature involves data)*

- **Danh mục**: cây tối đa hai cấp; sản phẩm chỉ tham chiếu danh mục lá; category có trạng thái riêng và ADMIN quản lý cây, không xóa cứng.
- **Sản phẩm**: mẫu nội thất có tên, productCode duy nhất, slug duy nhất giữa sản phẩm, danh mục, mô tả, ảnh, trạng thái kinh doanh và không hoặc nhiều biến thể; sản phẩm chưa có biến thể vẫn có thể được quản trị nhưng không có giá khởi điểm.
- **Biến thể**: lựa chọn cụ thể của sản phẩm có SKU toàn cục, thuộc tính như chất liệu/màu/kích thước, giá và trạng thái hoạt động riêng. Tồn kho được quản lý ngoài feature này.

### Decisions confirmed by owner

1. **Q1 — Quyền STAFF trên catalog**: Chỉ ADMIN được ghi danh mục, sản phẩm và biến thể; STAFF không có quyền quản lý catalog.
2. **Q2 — Hiển thị trạng thái ngừng hoạt động**: Discontinued bị ẩn khỏi danh sách nhưng direct detail vẫn xem được với trạng thái ngừng kinh doanh; variant inactive hiện disabled trong bộ chọn. Category cha disabled ẩn toàn bộ nhánh trên storefront và chặn direct product URL; các trạng thái riêng của category con/sản phẩm không bị ghi đè. Khi bật lại cha, chỉ mục đủ điều kiện theo trạng thái riêng mới hiện.
3. **Q3 — Cấu trúc, khám phá và ảnh**: Category cây tối đa hai cấp, không self-parent/vòng lặp; chỉ ADMIN quản lý cây; product chỉ gắn một category leaf; không thêm child cho category đang có product, phải chuyển product sang leaf khác trước; không xóa cứng. ProductCode và product slug duy nhất giữa sản phẩm; SKU duy nhất giữa biến thể. Search tên/mã/SKU; khách lọc category, Admin lọc category/trạng thái; sort tên/giá khởi điểm; 12 mục/trang. Ảnh có alt text/fallback trung tính; quyết định chủ dự án 2026-11-06 cho phép ADMIN chọn file ảnh, lưu local ngoài Git và phục vụ storefront công khai. Gỡ ảnh khỏi sản phẩm không xóa file.

4. **Q4 — Availability storefront (2026-11-19)**: Hết hàng hoặc tồn chưa xác nhận không ẩn sản phẩm; chỉ trả trạng thái, không trả quantity. Giỏ/checkout tiếp tục chặn theo tồn backend. Chủ dự án yêu cầu hiển thị catalog Nhà Xinh trên storefront local từ URL ảnh nguồn đã thu thập, ghi nguồn; phạm vi này không xác nhận quyền sử dụng production.
5. **Q5 — Owner taxonomy (2026-11-19)**: Dùng đúng cây 11 danh mục cha/56 danh mục con trong `docs/catalog-refresh-2026-11/category-taxonomy.json`. Các heading đậm là cha ngang hàng, không lồng GHẾ/NGOẠI THẤT/BẾP/ĐÈN/THẢM dưới heading ở phía trên cùng cột. 30 sản phẩm hiện tại được chuyển sang danh mục con phù hợp theo tên/facts đã đối chiếu; sofa Coastal có “Góc” vào Sofa góc, các sofa còn lại vào Sofa băng. Giữ nguyên sản phẩm/biến thể/giá/ảnh/tồn và order snapshots; các category gốc cũ được lưu trữ sau chuyển, không xóa cứng.

### Confirmed feature boundary

- Catalog đọc công khai vì không trả dữ liệu cá nhân; thao tác ghi yêu cầu ADMIN đã xác thực. Availability là projection đọc-only; stock writes vẫn thuộc feature Kho.
- Ảnh sản phẩm có thể là local asset hoặc URL nguồn được chủ dự án chấp thuận cho phạm vi sử dụng cụ thể. Catalog đọc availability nhưng không ghi tồn. Add-to-cart nối vào feature 006; checkout, payment, inventory writes, reservation vẫn thuộc feature tương ứng.
- Không có ảnh sản phẩm được cấp cho đặc tả này; chỉ dùng URL/asset được chủ dự án duyệt, không commit ảnh minh họa như ảnh thật.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Trong toàn bộ kịch bản tạo biến thể, số SKU trùng được chấp nhận bằng 0; giá âm bị từ chối và giá 0 được lưu/hiển thị chính xác.
- **SC-002**: 100% thao tác chọn biến thể hiển thị đúng giá của biến thể đang chọn; khi các biến thể được phép hiển thị có giá khác nhau, giá khởi điểm và sort theo giá đều dùng mức thấp nhất và UI ghi “Từ …”.
- **SC-003**: 100% thao tác catalog trái quyền bị backend từ chối theo ma trận quyền được chủ dự án xác nhận.
- **SC-004**: Các màn hình catalog/admin đạt 100% kịch bản UI đã chốt ở 1280px và 360px, không tràn ngang; empty/loading/error, label, keyboard/focus có thể kiểm tra.
- **SC-005**: Số lần feature hiển thị tồn kho giả hoặc bỏ qua stock gate bằng 0; catalog detail chỉ đưa tới cart khi server trả trạng thái `AVAILABLE`.
- **SC-006**: Mỗi ảnh được gắn có alt và nguồn; lỗi tải ảnh có fallback, gỡ tham chiếu không xóa file nguồn. Availability chỉ dựa vào dữ liệu kho backend, không tự suy diễn.
- **SC-007 — owner extension 2026-11-19**: Catalog products vẫn đọc được dù hết hàng/chưa xác nhận tồn; API không lộ quantity; unknown/out-of-stock không tạo CTA thêm giỏ; `AVAILABLE` không bỏ qua stock validation backend. Trong owner-directed local Nhà Xinh demo, ảnh tham khảo dùng HTTPS URL trực tiếp và attribution; không tuyên bố quyền production.
- **SC-008 — owner taxonomy 2026-11-19**: Active tree có đúng 11 roots và 56 children; mỗi product hiện tại được gắn một child leaf phù hợp; các category rỗng vẫn có thể duyệt; old category records được lưu trữ/audit, không hard-delete; giá, SKU, inventory và payment data không đổi.
- **SC-009 — grouped picker 2026-11-30, updated for independent toggle**: 0 SKU/default variant price shown before a complete selection and 0 occurrences of the old card text in the client browser check; 100% of tested complete combinations update the main price to the exact returned `priceVnd` and resolve the exact SKU/status; clicking a selected option clears only that group and 100% of other checked groups remain checked; option order and visibility never change across selections; complete combinations with no SKU stay visible and show the explicit unresolvable message; blocked adds produce 0 cart requests and show both shared toast and inline guidance; valid adds carry the selected `variantId`; deselecting any attribute returns to starting price with no SKU; gallery index is preserved when no SKU image exists; no horizontal overflow at 1280/768/360px.

## Assumptions

- R-02 là nguồn trực tiếp cho catalog; R-01 là nguồn cho vai trò. Các quy tắc cây category, status inheritance, slug/code/SKU uniqueness và ảnh được ghi theo xác nhận mới nhất của chủ dự án; các đề xuất DATABASE khác không tự trở thành requirement.
- Tài khoản/role lấy từ feature `002-auth-access`; không tạo luồng xác thực mới.
- Giá là giá hiện hành của biến thể. Không tính subtotal, phí giao hàng hay tổng phải trả.
- Catalog chỉ đọc trạng thái tồn do inventory backend quản lý; không đọc/ghi tồn theo cách thay thế nghiệp vụ Kho; không hiển thị số lượng. `OPENING_PENDING` hoặc thiếu balance là chưa xác nhận, không phải hàng có thể mua.
- Guest đọc catalog không cần đăng nhập; không làm giỏ/checkout và không xem dữ liệu cá nhân.
- Giữ nguyên D-01 đến D-04 và các quyết định nghiệp vụ đã chốt.
