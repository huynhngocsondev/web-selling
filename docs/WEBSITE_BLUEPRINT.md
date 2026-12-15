# Website blueprint — cửa hàng nội thất

**Feature 019 — PDF nhúng trong ADMIN (15/12/2026, R-10/R-12; thay viewer PDF.js):** `/admin/reports/business` giữ sidebar/bộ lọc/biểu đồ và nút “Xuất báo cáo”; `/admin/orders/:id` giữ navigation/panel/role và nút “Xuất phiếu bán hàng”. Cả hai mở modal chung với `iframe` PDF và thanh native của trình duyệt (nếu hỗ trợ); header chỉ có tiêu đề/kỳ, Đóng, và Tải CSV dành riêng cho báo cáo. Không còn toolbar trang/zoom/thumbnail/fullscreen tùy chỉnh hoặc In/Tải PDF trùng. Khung ngoài rộng 60% viewport từ `lg`, mobile trừ lề; không ép zoom PDF. Không mở route/API mới, backend vẫn kiểm quyền. Fixture `TEST_ONLY` mới chỉ xác nhận iframe/blob; PDF chưa hiện trang đầy đủ trong browser tích hợp, hành trình ADMIN thật còn chờ nghiệm thu. Ba đoạn “xuất file” bên dưới mô tả phiên bản trước.

**Xuất file ADMIN — 15/12/2026 (R-10/R-12):** Giữ route/sidebar và quyền hiện hành. `/admin/reports/business` có nút tải CSV/PDF cạnh lối “Đối chiếu giá vốn tồn”; chỉ cho tải khi báo cáo đã nạp, lấy lại dữ liệu từ API theo kỳ/lọc đang áp dụng, gom hết trang bảng. `/admin/orders/:id` có hai nút tải phiếu bán hàng cạnh lối quay lại danh sách; phiếu không phải hóa đơn điện tử hoặc chứng từ thuế. Tải lỗi/đang xử lý hiển thị ngay trang; không thêm route, không đổi nghiệp vụ hay quyền backend. Browser/role journey sau thay đổi xem `STATUS.md`, không suy đây là nghiệm thu màn hình.
**Điều chỉnh mới nhất cùng ngày:** Thay các nút tải trực tiếp ở hai trang bằng một nút “Xem trước” tại chính vị trí đó. Dialog chung hiển thị PDF và chứa tải CSV, tải PDF, “Mở PDF để in” (tab mới); điều hướng/sidebar/role vẫn không đổi. Mô tả “nút tải CSV/PDF” ngay trên là lịch sử trước điều chỉnh xem trước.
**Điều chỉnh tiếp theo ảnh chủ dự án:** PDF được tải/in từ thanh công cụ trình xem PDF nhúng; footer dialog chỉ còn `Tải CSV` và `Đóng`, không lặp nút PDF/In. Mô tả footer ba lựa chọn ngay trên là lịch sử trước điều chỉnh này.


**Nhận xét local 12/12/2026:** `/products/:slug` có thể hiện nhận xét kiểu dáng nguồn riêng chỉ trên development `furniture_dev`; ảnh catalog trong nhận xét ghi “Ảnh sản phẩm”. CUSTOMER review sau mua vẫn đòi order `COMPLETED`/giao hợp lệ và nhãn “Khách hàng đã mua”; COD chưa thu/giao không mở form đánh giá. Không đưa nhận xét trình bày vào Production.

**Cấu hình giao hàng local — 12/12/2026 (R-05):** `/admin/shipping` có 34 tỉnh/thành/phí nền và 3 nhóm vận chuyển; ADMIN xem/sửa theo quyền backend hiện có. 234 SKU có nhóm để CUSTOMER sau này tạo quote trên `/checkout` khi đã đăng nhập và có địa chỉ hợp lệ; chưa tạo order hoặc đổi route/layout/navigation. Tên nhóm không mang chữ demo/minh họa; marker nguồn dữ liệu ở DB/tài liệu, phí chỉ là phân bổ local. Chưa xác nhận trực quan browser vì kiểm phiên local vẫn kẹt.

**Tồn catalog local — 12/12/2026 (R-03):** Khi phiếu tồn đầu kỳ 100 Product được ghi sổ, `/products/:slug` và `/products` hiện trạng thái `AVAILABLE` cho SKU đủ tồn theo API; nút thêm giỏ theo điều kiện hiện có, không thêm route hay nới backend gate. Nhãn lựa chọn tại local đổi thành “Phối màu” theo yêu cầu không hiển thị chữ demo/minh họa. Đây là lượng trình bày local, không phải hàng vật lý đã kiểm đếm; checkout vẫn đòi địa phương/phí và quyền hiện hành. Bằng chứng apply xem `docs/STATUS.md`; đoạn `OPENING_PENDING` ngay dưới là trạng thái trước khi ghi tồn.

**Biến thể minh họa local — 12/12/2026 (R-02):** `/products/:slug` nay có 2–3 lựa chọn `Phối màu (minh họa)`/giá cho mỗi trong 100 mẫu của `furniture_dev`; vẫn dùng bộ chọn SKU và vùng giá hiện có, không thêm route, layout hoặc CTA mua mới. Không có ảnh SKU riêng, gallery Product giữ nguyên; mọi balance `OPENING_PENDING` nên khách xem được lựa chọn nhưng không thêm giỏ. `/admin/catalog/products/:id` tiếp tục quản lý SKU qua UI/API hiện có, chỉ ADMIN được ghi. Đây là dữ liệu minh họa local, không phải trạng thái Atlas/Production.

**Ảnh mô tả sản phẩm — 11/12/2026:** `/products/:slug` giới hạn riêng ảnh xen Mô tả tối đa 320×240px, co theo chiều rộng mobile; editor ở `/admin/catalog/products/:id` và route tạo sản phẩm preview tương ứng. Không đổi gallery, ảnh card, route hay dữ liệu.

**Nút cuộn đầu trang — 11/12/2026:** Các trang trong StorefrontLayout (trang chủ, danh mục, chi tiết sản phẩm, giỏ, checkout, tài khoản/đơn hàng theo quyền hiện có) có nút mũi tên nổi góc dưới phải sau khi cuộn. Nút cuộn trong cùng trang, không đổi route; Auth/Admin/Staff Inventory không thêm nút. Trên chi tiết mobile, không che thanh mua hàng.

**Mô tả sản phẩm có ảnh — 11/12/2026 (R-02):** `/admin/catalog/products/new` và `/admin/catalog/products/:id` thay ô Mô tả chữ bằng trình soạn thảo định dạng có chèn ảnh từ tệp. `/products/:slug` hiển thị đúng thứ tự đoạn chữ, tiêu đề, danh sách và ảnh mô tả công khai; gallery SKU/sản phẩm vẫn là khu riêng. Mô tả cũ hiển thị như văn bản và được nạp vào editor khi sửa. Không đổi mục “Thông số kỹ thuật”, thuộc tính SKU, giá, tồn, navigation hoặc quyền.

**Chi tiết sản phẩm — 11/12/2026:** `/products/:slug` giữ nhóm lựa chọn phiên bản và dòng SKU/tình trạng bên dưới. Ô thuộc tính hết hàng được tô xám thay cho dòng chữ đỏ bên trong; vẫn chọn để xem thông tin, không được thêm giỏ. Không đổi route, Quick View, giá hay quyền.

**Nhóm Kho ADMIN — 11/12/2026:** Sidebar desktop và menu mobile gộp ba lối “Hàng trả”, “Hàng đang đối chiếu”, “Giá vốn” dưới “Kho”. Tên Kho vẫn dẫn `/admin/inventory`; nút kề bên mở/thu ba lối con, tự mở khi vào trực tiếp/tải lại bất kỳ route Kho nào. Route và quyền ADMIN của từng màn hình không đổi; STAFF dùng menu kho riêng.

**Kho và Giá vốn — 11/12/2026:** `/admin/inventory`, `/staff/inventory` và `/admin/inventory/costs` xếp số dư theo SKU mới tạo nhất trước, sau khi lọc và trước khi phân trang. Không thay điều kiện xuất hiện ở trang giá vốn (chỉ SKU đã ghi nhận tồn), quyền, các route chứng từ và lịch sử.

**Danh sách sản phẩm ADMIN — 11/12/2026:** `/admin/catalog/products` giữ tab Sản phẩm/Đã lưu trữ, bộ lọc và phân trang; tab Sản phẩm xếp theo thời điểm tạo mới nhất trước. Sau tạo sản phẩm, chi tiết mới có link quay về danh sách không lọc/trang đầu, giữ số dòng mỗi trang nếu có. Tab Đã lưu trữ và thứ tự catalog khách không đổi; route, role và quyền vẫn như cũ.

**Chốt 11/12/2026 (R-12):** `/admin/orders/:id` không còn panel “Giảm trừ không nhận lại hàng”; `/orders/:id` và `/admin/orders/:id` không có lối yêu cầu/duyệt “Hoàn không nhận lại hàng”. Endpoint quyết định cũ không còn nhận GET/POST. Giữ các panel Return có hàng nhận thực tế, hoàn tiền/đối soát hiện hữu và báo cáo đọc ledger lịch sử. Những đoạn rollout no-return ở dưới là lịch sử, không phải bản đồ màn hình hiện hành.

**Cây danh mục ADMIN — 11/12/2026:** `/admin/catalog/categories` giữ tab Danh sách/Đã lưu trữ, cây hai cấp và phân trang theo gốc. Danh sách đang quản lý xếp gốc và các con cùng cha theo thời điểm tạo mới nhất trước; sau khi tạo gốc, xóa bộ lọc và về trang đầu để thấy mục mới. Danh sách đã lưu trữ và cây cửa hàng giữ quy tắc riêng hiện có. Không thay route, vai trò hay quyền backend.

**Sản phẩm theo danh mục trên trang chủ — 11/12/2026:** Sau hero của `/`, một mục duy nhất giới thiệu một sản phẩm cho mỗi danh mục có sản phẩm công khai, dựa trên `categoryId` trực tiếp. Tối đa 8 thẻ mỗi lượt, dùng mũi tên trước/sau khi có hơn 8 danh mục có đại diện. “Xem tất cả sản phẩm” vẫn đến `/products`; thẻ dẫn đến chi tiết và dùng Quick View hiện có. Mục liên kết danh mục bên dưới giữ giới hạn 6 danh mục gốc. Thay mô tả “sáu sản phẩm đầu” ở các ghi chú cũ.

**Thẻ sản phẩm (10/12/2026):** mỗi sản phẩm có một thẻ trong danh sách, chỉ chọn màu tại thẻ. Màu xác định đúng một SKU active còn hàng thì thêm trực tiếp; còn nhiều SKU thì mở Xem nhanh và chọn đủ thuộc tính. `+N` mở toàn bộ màu. Modal không tạo route riêng. Ảnh, tên và liên kết chi tiết vẫn dẫn đến `/products/:slug`; quyền giỏ/yêu thích giữ nguyên.

**Song ngữ giao diện — đang triển khai 09/12/2026; điều chỉnh nút 10/12:** Nút ngôn ngữ ở Storefront, Auth, Admin và Staff Inventory chuyển Việt ↔ Anh ngay khi bấm, cờ hiển thị ngôn ngữ hiện tại thay vì mở danh sách. Cùng route, role và quyền backend; lựa chọn giữ tại trình duyệt, không thêm profile API. Các nhãn chỉ được coi là đã dịch khi màn hình đã nối namespace hai ngôn ngữ; trạng thái triển khai/kiểm tra theo `docs/STATUS.md`. Nội dung sản phẩm/danh mục từ database giữ nguyên.

**Điều chỉnh trang chủ theo chỉ dẫn mới nhất 07/12/2026:** `/` chỉ hiện tối đa 6 danh mục gốc từ API, không hiện con. “Xem toàn bộ danh mục” tới `/products`, nơi cây danh mục mở/thu gọn và filter theo `categoryId`; tất cả nhóm còn truy cập được. Phần mô tả “mục lục đầy đủ” ở mốc làm mới UI ngay dưới là lịch sử trước điều chỉnh này. Hero, sản phẩm, route/role/layout không đổi.

**Trang chủ CUSTOMER/guest 07/12/2026:** route `/` vẫn trong `StorefrontLayout`, ADMIN vẫn được chuyển về `/admin`. Hero ba ảnh/điều khiển đã chốt giữ nguyên hành vi, nhưng ảnh phủ toàn khung; tiếp theo là sáu sản phẩm đầu từ catalog API và mục lục đầy đủ danh mục cha/con. CTA và card dẫn sang `/products` hoặc `/products/:slug`; link danh mục gửi `categoryId`. Không có tính năng hay nguồn dữ liệu mới. Mô tả thứ tự cũ “hero → danh mục → sản phẩm” ở §3.1 là lịch sử trước lần chỉnh trình bày này.

**Làm rõ ADMIN payment 07/12/2026:** `/admin/orders/:id` giữ hai tóm tắt “Đã thu” và “Hoàn tiền” riêng, link sang `/admin/payments/:paymentId` để tra giao dịch; đơn hủy từng thu không tự nhận badge “Cần đối soát”. `/admin/payments/:paymentId` chỉ hiện panel đối soát khi có nghiệp vụ ghép khoản nhận (chuyển khoản) hoặc ngoại lệ/lịch sử cần đọc; khoản VNPAY đã gắn và không có hồ sơ đối soát không hiển thị panel trống. `/admin/refunds` vẫn là lối theo dõi khoản đã/còn hoàn. Không đổi URL, navigation role hoặc quyền backend.
**Làm rõ CUSTOMER:** `/orders/:id` giữ receipt/thanh toán và “Tóm tắt hoàn tiền” thành hai mục; lời nhắc đơn hủy không tự khẳng định tiền còn phải đối soát/hoàn khi dữ liệu đã ghi nhận hoàn đủ.

**Quyết định mới 07/12/2026 — thay các đoạn scope bên dưới:** `/admin/orders/:id` không còn panel “Nguồn số liệu báo cáo”; `/admin/reports/business` giữ kỳ/biểu đồ/nhóm và bộ lọc danh mục/sản phẩm/SKU, **không có filter nguồn REAL/UNCLASSIFIED**. Báo cáo chỉ tính sự kiện của đơn không mô phỏng; không phân loại qua trang đơn, không đụng payment/kho. Link ADMIN trong sidebar, quyền truy cập trực tiếp và luồng quay lại trang trước giữ nguyên. Các mô tả scope cũ phía dưới là lịch sử.

**Đơn VNPAY đã thanh toán có yêu cầu hủy:** `/orders/:id` giữ đơn trong lịch sử và hiển thị đang chờ duyệt. `/admin/orders/:id` tạm ẩn bước xử lý/giao, có lối sang `/admin/refunds` lọc theo mã đơn để ADMIN duyệt hoặc từ chối.

**Checkout hiện hành — 06/12/2026:** `/cart` → `/checkout` (CUSTOMER) → chi tiết đơn cho COD, hoặc cổng VNPAY Sandbox khi capability sẵn sàng. VNPAY đưa khách về `/payments/vnpay/return`; trang tra cứu đơn theo quyền sở hữu và dẫn tới chi tiết đơn. ADMIN tiếp tục dùng `/admin/payments` và `/admin/refunds` cho tra cứu, đối soát và hoàn thủ công. Những mô tả cũ về MoMo hoặc VNPAY chỉ dùng cho lịch sử đã bị thay thế bởi luồng này.

**Rollout COD Feature 012 — 28/11/2026 (development, `localhost:5173`/`furniture_dev`):** chủ dự án cho phép bật dev gate `FEATURE_012_COST_STOCK_DEV=YES`. `/admin` có link thật “Giá vốn” → `/admin/inventory/costs` và “Báo cáo kinh doanh” → `/admin/reports/business`; các route chạy trực tiếp/tải lại (không chỉ `_test`). Panel “Hoàn không nhận lại hàng” hiển thị trên đơn `COMPLETED` (`OD-MWW9QI8E-D071759594`, GET requests 200, chỉ đọc); đơn `CONFIRMED` không hiện panel và probe đối soát trả `409 ORDER_STATE_CHANGED` (fail-closed đúng thiết kế). STAFF/CUSTOMER bị chặn route/API, guest redirect login. **Đã chạy** browser desktop + Lighthouse accessibility/best practices 1.0 (SEO 0.8 do robots.txt dev), console cost/report sạch; **đã chạy bổ sung trên code cuối** device emulation `360px` thật, keyboard/focus/focus return, reduced-motion, hiển thị 422 `REPORT_SOURCE_TOO_LARGE` trên trang, phân trang và E2E no-return/return→refund `TEST_ONLY`→readback; **chưa chạy** screen reader, migration 65 SKU, production gate. **MoMo per-line/found-goods vẫn DEFERRED**, panel/CTA ẩn, không endpoint/UI/runtime/provider. Sau yêu cầu 29/11, route `/admin/reports/business` giữ nguyên trong AdminLayout/sidebar ADMIN và có thêm biểu đồ cột doanh thu/lãi chọn theo ngày/tháng/năm, không đổi điều hướng hay quyền. Cùng ngày, theo chỉ dẫn trực tiếp, bỏ ba link chéo (“Phiếu mua có giá”, “Báo cáo kinh doanh”, “Hàng đã xuất đang đối chiếu”) khỏi đầu trang `/admin/inventory/costs`; sidebar, route và chức năng không đổi. Xem `docs/STATUS.md` mục đầu, `docs/UI_GUIDELINES.md`.

**Cập nhật 29/11:** theo owner decision mới, filter scope báo cáo chỉ còn `REAL` và `UNCLASSIFIED`; mọi đoạn bên dưới nhắc ba scope/`DEMO` là bản ghi trước quyết định, không phải UI hiện hành.

**Feature 012 — quyết định nghiệp vụ đã chốt 2026-11-26 (mô tả lát trước rollout):** sáu nhóm REVIEW §9 được duyệt, bổ sung hàng đang giao/chờ nhận, lost có căn cứ và báo cáo all/known/missing tách nhãn. Đã có API và route `/admin/reports/business` (bộ lọc scope REAL/DEMO/UNCLASSIFIED, kỳ giờ Việt Nam, product/category snapshot/SKU), `/admin/inventory/costs` từ Kho, `/admin/inventory/in-transit` từ order/kho; ADMIN giá trên receipt, STAFF nháp không giá. Tại thời điểm đó dashboard `/admin` cố ý không đưa link chung vì gate dev/production chưa bật; các route trên chỉ dùng được khi gate `_test` mở. Sau rollout 28/11 dev gate mở và link có trong `/admin` (xem mục đầu), còn production vẫn đóng. Nhóm lãi đủ cost không giả làm lãi toàn bộ; tồn là snapshot hiện tại. Xem `specs/012-cost-profit-reporting/REVIEW.md`, `contracts/ui.md`.

**Lát cắt staging mới:** editor tại `/admin/inventory/receipts/:receiptId` đã nối duyệt giá dòng PURCHASE (chỉ khi API `_test` trả costOrigin); `/staff/inventory/receipts/:receiptId` gửi lineId và hiển thị nhãn chờ duyệt, không xem giá. `/admin/inventory/costs` liên kết `/admin/inventory/in-transit` và `/admin/reports/business`; chi tiết đơn có panel projection/loss, phân loại nguồn, panel đối soát COD và panel hoàn không nhận hàng. Tại thời điểm đó các route/panel này **chỉ hoạt động trên guarded `_test`**, chưa vào menu chung; browser 360px thật/keyboard/screen reader và E2E liền mạch chưa chạy. Sau rollout 28/11 panel no-return COD và link ADMIN chạy trên dev `furniture_dev`; trên code cuối đã có 360px thật/keyboard và E2E `TEST_ONLY`, screen reader vẫn chưa.

**VNPAY tìm lại — DEFERRED:** sau chuyển sang VNPAY (06/12/2026) và bỏ hẳn MoMo, quy trình “tìm lại” (biên bản từng dòng, partial/all-failed, hoàn phí giao) được tổng quát hóa cho VNPAY trong code/test staging `_test` theo đúng mẫu owner decision 28/11; CTA “Nhận hàng tìm lại” và panel biên bản VNPAY — chưa nối endpoint/UI/runtime; không dùng kết quả staging làm bằng chứng nghiệm thu.

**Quyết định giảm trừ staging:** cùng chi tiết đơn `COMPLETED`, panel ADMIN cho SALE ledger theo dòng phân loại giảm trừ **không nhận hàng**, sửa/thu hồi có version/evidence và event bù. Đây không phải nút chuyển khoản hoặc thay thế `/admin/refunds`. Nghĩa vụ/chuyển tiền no-return nằm ở panel riêng `NoReturnRefundPanel.tsx` trên chi tiết CUSTOMER/ADMIN; tại thời điểm ghi chú này chỉ dưới gate `_test`, từ rollout 28/11 chạy thêm trên dev gate COD `furniture_dev`. Không nới quyền STAFF/CUSTOMER và không hiển thị khi API ngoài gate.

**Quyết định owner 2026-11-28 — trạng thái nối source:** CUSTOMER từ `/orders/:id` đã có lối gửi yêu cầu **hoàn không nhận lại hàng** riêng, hạn 168 giờ inclusive; ADMIN từ `/admin/orders/:id` review trước khi có nghĩa vụ/chứng từ chuyển tiền. Panel dùng chung `NoReturnRefundPanel.tsx` chạy dưới gate `_test` và (từ rollout 28/11) dev gate COD, không hiển thị như Return đã nhận hàng. CUSTOMER chỉ thấy chứng từ gắn với đơn mình; khi decision thay đổi sau hoàn một phần, ADMIN thấy khoản vượt để đối soát, không ghi đã thu hồi. E2E browser request→duyệt→chuyển tiền `TEST_ONLY`→readback đã chạy trên code cuối (fixture `_test`, không tiền thật). Với VNPAY PAID/SHIPPING tìm lại hàng, phần biên bản từng dòng, partial `COMPLETED`/all-failed `CANCELLED`, hoàn phí giao và panel ADMIN/CUSTOMER VNPAY đều **DEFERRED**; action giả không được render và Order hiện tại không đổi theo giả định. **Sau chuyển sang VNPAY (06/12/2026):** quy trình này áp cho VNPAY; MoMo bị loại khỏi luồng mới.

**Cập nhật 2026-11-13:** checkout mới COD + MoMo Sandbox `captureWallet`; VNPAY không còn checkout mới nhưng history/admin lookup/manual refund cần thiết được giữ. CUSTOMER order detail và ADMIN refund workspace tiếp tục hỗ trợ cancellation/return/line quantity. Xem `specs/008-payment-integration/plan.md` và `docs/STATUS.md` để phân biệt implementation với provider gates.

**Cập nhật dữ liệu local 2026-11-24:** sau khi dựng database mới, `/admin/shipping` có 34 tỉnh/thành Quyết định 19 và 34 phí nền 10k/20k/30k VND `demoOnly`; checkout quote dùng các mức này cùng phụ phí nhóm SKU, không phải phí production hay bằng chứng provider đã bật. Màn hình/route/quyền không thay đổi; các đoạn lịch sử bên dưới nói “chưa có rate” phản ánh thời điểm trước lần nhập mới. Xem `docs/STATUS.md`.

**Trạng thái implementation:** `/checkout` chọn COD/VNPAY theo capability; `/orders/:id` hỗ trợ hủy và yêu cầu trả; `/admin/orders/:id` giao/thu. Theo chỉ dẫn mới nhất 2026-11-19, `/admin/refunds` đang được hợp nhất thành một danh sách phân trang và chi tiết hồ sơ liên tục cho yêu cầu trả, CASE và nghĩa vụ lịch sử thiếu liên kết; workflow ghi hiện có được giữ. CASE vẫn độc lập; RETURN chỉ ghép nghĩa vụ theo `requestId` khớp. Xem `docs/STATUS.md` để biết phần đã triển khai và kiểm chứng. Sau chuyển sang VNPAY (06/12/2026), VNPAY provider contract/sandbox capability là nguồn hiện hành cho checkout mới; MoMo bị loại khỏi checkout mới. **Cập nhật 2026-12/06:** checkout mới chỉ còn COD/VNPAY; MoMo không còn tồn tại ở mọi tầng.

**Cập nhật:** 2026-10-28
**Mục đích:** Bản đồ mục tiêu cho cấu trúc màn hình, layout, điều hướng và các hành trình xuyên suốt. Đây là tài liệu định hướng tổng thể; không tự biến đề xuất hoặc dữ liệu còn thiếu thành yêu cầu nghiệp vụ.

## 1. Cách đọc và nguồn quyết định

Nhãn trạng thái:

- **ĐÃ CHỐT**: có trong `docs/PROJECT.md`, `docs/REQUIREMENTS.md` hoặc chỉ dẫn trực tiếp của chủ dự án, gồm D-01–D-06.
- **ĐỀ XUẤT**: cấu trúc màn hình, URL hoặc trình bày được đề xuất để tổ chức website; chưa phải nghiệp vụ mới được duyệt.
- **CHƯA ĐỦ**: cần dữ liệu hoặc quyết định trước khi màn hình có thể xử lý luồng thật.
- **ĐÃ CÓ / CẦN CHỈNH / CHƯA TRIỂN KHAI**: trạng thái code quan sát được tại ngày cập nhật, không suy ra từ checklist hoặc spec.

Nguồn nghiệp vụ chính là `docs/REQUIREMENTS.md`; `docs/WORKFLOWS.md` và các lựa chọn kỹ thuật trong `docs/DATABASE.md` vẫn là đề xuất nếu chưa được xác nhận. Các spec hiện có:

| Spec | Phạm vi | Trạng thái code |
|---|---|---|
| `specs/001-bootstrap-platform/spec.md` | Nền tảng, khởi chạy, API/database readiness | Đã triển khai. |
| `specs/002-auth-access/spec.md` | CUSTOMER đăng ký/đăng nhập, ADMIN tạo STAFF và quản lý active status CUSTOMER/STAFF | Đã triển khai. Giữ session tuyệt đối 8 giờ, không email/reset-password; giữ D-01–D-04. |
| `specs/003-catalog-product-variants/spec.md` | Catalog, danh mục, sản phẩm, biến thể và SKU | Đã triển khai. Chỉ ADMIN ghi catalog; không có kho/giỏ/checkout/payment. |
| `specs/004-role-based-layouts/spec.md` | Storefront/Auth/Admin layouts, role destinations, điều hướng và protected routes | Đã triển khai (T001–T033). STAFF landing `/account`, safe internal return, `/admin/accounts` và dashboard không có metric trong feature 004 là các quyết định đã chốt. |
| `specs/005-inventory-management/spec.md` | Tồn theo SKU, phiếu nhập/xuất, điều chỉnh và lịch sử | Đã triển khai: Admin/Staff inventory routes, vouchers, adjustments/reversals và movement history; checkout/order holds vẫn ngoài phạm vi. |
| `specs/006-shopping-cart/spec.md` | Guest/CUSTOMER cart, CUSTOMER persistence, one-time merge, giá/trạng thái hiện hành, stock gate khi add/increase, drawer và trang cart | Cart API/lifecycle/merge, stock gate, drawer và cart summary đã triển khai/kiểm chứng. Owner chấp nhận ngoại lệ bằng chứng lịch sử T044/T049 ngày 2026-10-27; giới hạn vẫn được công khai, không tuyên bố full test-first. Checkout yêu cầu CUSTOMER đăng nhập và đặt toàn bộ cart theo owner decision 2026-10-27. |
| `specs/007-checkout-orders/spec.md` | Checkout quote/review, internal order/reservation, CUSTOMER order reads/cancel/expiry, Admin order fulfillment/shipping config | **Implemented within feature 007 scope (59/59 tasks checked)**. Decision 19 parser/importer is tested; the 34-locality official catalogue was imported into dev `furniture_dev` on 2026-11-02. No shipping rates/service states were added, and production remains without locality/rate data. T048/T049 baseline limitations and owner exception are documented in STATUS; no test-first history is claimed for them. No public order-create/PAID endpoint; payment handoff is deferred. |
| `specs/008-payment-integration/spec.md` | CUSTOMER public order placement with MoMo sandbox/bank-feed handoff, trusted verification, reconciliation/refunds and payment/order status UI; owner-approved local simulator remains a separate demo path | **Partially implemented.** Guarded backend intent/handoff/recovery/settlement/reconciliation/refund services and ADMIN APIs/workspaces exist. Local simulator has default-off local-database guards, persistent provider identity, a CUSTOMER-owned CSRF-protected action route, event dedup/settlement through shared service paths, a responsive simulator page and demo fee markers. Separate Admin-display fixtures in `furniture_dev` use `ADMIN_DEMO_FIXTURE`/`demoOnly`, are excluded from checkout/provider capability and are read-only; their own guarded dry-run/apply seed does not invoke LOCAL_SIMULATOR or touch stock/shipping configuration. Official MoMo docs were inaccessible (403), bank feed is unselected, sandbox evidence is absent. Neither fixture data nor local demo closes provider gates. |
| `specs/009-wishlist-recently-viewed/spec.md` | CUSTOMER Wishlist and guest/account Recently Viewed with 20-entry/30-day retention and account-bound login merge | **Implemented and verified.** CUSTOMER opens both lists from `/account` sidebar and summary previews; guest keeps a Recently Viewed entry. Product-card favorite is a heart overlay. Browser/API and guarded integration evidence is in `docs/STATUS.md`. |

Feature 004 triển khai ba layout và tổ chức URL cửa hàng/auth/Admin; blueprint này mô tả bản đồ tổng thể, còn phạm vi và bằng chứng chi tiết nằm trong spec/plan/tasks, `docs/STATUS.md` và `specs/004-role-based-layouts/quickstart.md`.

## 2. Kiến trúc trải nghiệm và layout dùng chung

Ba layout phải có ranh giới rõ ràng; nội dung quản trị không đặt trong shell minh họa đăng nhập.

**Overlay thông báo dùng chung (29–30/11, spec mới 30/11):** `ToastProvider` nằm ngoài ba layout; `ToastViewport` render qua portal ra `document.body` để phản hồi sau thao tác hiển thị ở góc phải trên trên cả Storefront/Auth/Admin/Staff. Toast mới ở trên, tối đa 5 có hàng đợi, tự đóng theo trạng thái (3/4/5/6 giây), tạm dừng khi tương tác, animation vào 300ms/ra 400ms và hỗ trợ reduced-motion. Toast không thay thế `FormMessage`/Alert nội tuyến cho lỗi field, lỗi tải, dữ liệu cần duy trì hoặc thông tin cần hành động tại chỗ. Không thêm provider, dependency hay alert nổi riêng theo từng trang.

### StorefrontLayout — cửa hàng và tài khoản

- **Giao diện Sáng/Tối:** mặc định sáng; một nút đổi qua lại trực tiếp trên Storefront, Auth, Admin và Staff Inventory. Nút ở header Storefront (menu thu gọn dưới `lg`), thanh trên cùng Admin/Staff và cạnh dấu hiệu cửa hàng trong Auth. Giữ nguyên route và kiểm tra quyền; lựa chọn giữ trên trình duyệt.

- Dùng cho `/`, `/products`, `/products/:slug`, `/account` và các trang CUSTOMER sau này.
- Header của `StorefrontLayout` cuộn cùng trang trên desktop và mobile. Auth, ADMIN và STAFF Inventory dùng layout riêng.
- Header: tên cửa hàng, điều hướng danh mục, tìm kiếm và tài khoản dành cho guest/CUSTOMER/STAFF; ADMIN đã xác thực không render Storefront. Guest thấy cặp nút cạnh nhau ở góc phải: “Đăng nhập” (brand outline) → `/login?returnTo=...` và “Đăng ký” (primary) → `/register?returnTo=...`, cùng chiều cao; dưới `sm` là icon 44×44px, menu mobile giữ cả hai nhãn với `returnTo` an toàn theo trang hiện tại. CUSTOMER/STAFF thay bằng “Tài khoản” → `/account`; không hiện cả cặp nút guest. Đây là action xác thực nên đi thẳng route tương ứng, không dùng `LoginRequiredDialog` dành cho action bị chặn. Theo yêu cầu 30/11, guest không còn link “Sản phẩm vừa xem” ở header/menu; route `/recently-viewed` vẫn dùng được qua URL trực tiếp. Không đổi form/auth page hay backend trong bản thiết kế header này.
- Main content dùng danh mục và dữ liệu sản phẩm từ API; ảnh catalog demo được phục vụ từ storage cục bộ qua API theo xác nhận của chủ dự án. Không mặc định ảnh tham khảo là đúng mẫu sản phẩm hoặc nguồn ảnh production.
- Footer dùng chung ở các route của Storefront, gồm nhận diện cửa hàng, tối đa bốn danh mục gốc có nhánh con từ API và các nhóm Khám phá/Tài khoản. Trang chủ/Tất cả sản phẩm dành cho khách vào cửa hàng; Giỏ hàng cho guest/CUSTOMER; Đăng nhập/Đăng ký cho guest; Tài khoản cho CUSTOMER/STAFF. CUSTOMER có thêm Đơn hàng, Sản phẩm yêu thích và Sản phẩm vừa xem. Hàng thông tin giải thích giá/tình trạng theo biến thể và phí giao hàng ở checkout. Link guest giữ URL quay lại hợp lệ; Auth/Admin/Staff Inventory giữ layout riêng.
- Catalog Nhà Xinh local theo owner request 2026-11-19 dùng URL ảnh nguồn HTTPS trực tiếp đã ghi trong manifest, không tải qua cơ chế né bảo vệ. Zero/unconfirmed stock không ẩn sản phẩm; trạng thái hiện theo biến thể và cart/checkout vẫn bị backend chặn nếu tồn chưa xác nhận hoặc không đủ.
- Hero trang chủ dùng ba ảnh nội thất chủ dự án cung cấp, tự chuyển 5 giây/lần; chỉ có một dấu chọn cho mỗi ảnh, không có mũi tên hay nền capsule. Dấu ảnh đang chọn dài ra trên nền trong suốt, thanh sáng chạy hết trước khi chuyển. Reduced motion tắt tự chạy và animation tiến trình; nội dung, CTA và hành trình catalog không đổi.
- Mobile: điều hướng thu gọn thành menu có nhãn và dùng được bằng bàn phím; nội dung không tràn ngang ở 360 px.
- Guest/CUSTOMER cart entry đã hoạt động theo feature 006. Chỉ hiển thị checkout entry sau khi feature order/checkout triển khai đầy đủ khả năng đặt hàng và payment handoff đã chốt; không trình bày thao tác không hoạt động.

### AuthLayout — đăng nhập và đăng ký

- Chỉ dùng tại `/login` và `/register`; form xác thực, liên kết chuyển qua lại và thông báo trạng thái.
- Duy trì hướng thiết kế auth hiện có trong `docs/UI_GUIDELINES.md`, gồm Be Vietnam Pro, tokens, field labels, focus, validation và reduced motion.
- Cả hai route dùng ảnh nội thất `client/public/auth-interior.png` qua `AuthLayout`; ảnh là trang trí, không ảnh hưởng luồng xác thực. Caption trong ảnh hiển thị trên desktop; mobile dùng caption HTML để giữ nội dung khi ảnh được crop.
- Account information, Admin menu, STAFF form và account-management list không nằm trong layout này.

### AdminLayout — khu quản trị

- Dùng cho `/admin` và toàn bộ `/admin/...`.
- Desktop: sidebar điều hướng, topbar có identity ADMIN, “Đăng xuất”, breadcrumb và vùng bảng/form rộng; logo luôn về `/admin`.
- Mobile: sidebar thu gọn thành menu/drawer có thể đóng bằng bàn phím; danh sách Admin giữ bảng với cuộn ngang trong khung, không tràn toàn trang.
- Chỉ chứa link tới chức năng đã triển khai. Mục tiêu trong blueprint chưa phải lời mời hiển thị nút giả.
- Mọi route và API được bảo vệ riêng ở backend; ẩn menu hoặc chặn route frontend không thay thế authorize backend.
- AdminLayout không có navigation link tới Storefront, `/account`, `/login` hay `/register`. Logout gọi auth API thật; chỉ sau khi session bị hủy mới clear client auth state và replace sang `/login`; lỗi giữ phiên và cho retry.

## 3. Bản đồ màn hình mục tiêu

`Data/API` ghi rõ nguồn hiện có và phần cần xây dựng. URL dưới đây là mục tiêu giao diện; mục `ĐỀ XUẤT` chưa được xem là quyết định backend/API.

### Khu cửa hàng

#### 3.1 Trang chủ cửa hàng — `/`

- **Mục đích / vai trò:** điểm vào cho guest, CUSTOMER và STAFF; catalog được đọc công khai theo R-02. ADMIN đã xác thực được chuyển về `/admin` trước khi Storefront render.
- **Layout:** StorefrontLayout.
- **Nội dung / hành động:** hero dùng slideshow ba ảnh nội thất `client/public/home-dining-room.webp`, `home-living-room.webp` và `home-bedroom.webp`, tự chuyển mỗi 5 giây, cùng CTA “Khám phá sản phẩm”; bên dưới là sáu card sản phẩm đầu trang API và tối đa sáu danh mục gốc, link tới `/products` để xem cây cha/con đầy đủ; account action ở header. Ảnh catalog local là ảnh tham khảo Nhà Xinh được phục vụ qua API, có thể không khớp chính xác mẫu hàng và không phải nguồn ảnh production. Không tạo banner khuyến mãi hoặc số liệu giả.
- **Đi vào / đi tiếp:** logo hoặc URL `/`; guest/CUSTOMER/STAFF sang `/products`, `/products/:slug`, `/login` hoặc `/account`. ADMIN không được vào Storefront.
- **Data/API:** tái sử dụng `GET /api/catalog/categories` và `GET /api/catalog/products`; `/api/demo` không phải nguồn sản phẩm.
- **Loading / empty / error / quyền:** skeleton/loading, empty state nếu chưa có sản phẩm/danh mục, lỗi tải có retry; guest không cần đăng nhập.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** — storefront dùng danh mục/sản phẩm thật; trạng thái hiện hành ở `specs/004-role-based-layouts/quickstart.md`.

#### 3.2 Danh sách, tìm kiếm và lọc sản phẩm — `/products`

- **Mục đích / vai trò:** guest/CUSTOMER/STAFF duyệt catalog, tìm theo tên/mã/SKU, chọn danh mục cha–con và sắp xếp; ADMIN chuyển về `/admin`.
- **Layout:** StorefrontLayout, nội dung image-led theo UI guidelines.
- **Nội dung / hành động:** cây/selector danh mục, form tìm kiếm ở header có nút “Tìm kiếm”, sắp xếp theo giá tăng/giảm chỉ áp dụng khi bấm “Áp dụng”, trang 12 sản phẩm; link từng sản phẩm. Search text là draft tới submit; gửi tìm kiếm trống đưa danh sách về mặc định, còn sắp xếp/page dùng applied query và không submit text draft. Category navigation là link điều hướng riêng. Không có số tồn hay status filter khách; cart entry dùng lối vào chung ở header theo feature 006, checkout chưa có.
- **Đi vào / đi tiếp:** trang chủ, điều hướng danh mục, link trở lại từ chi tiết; mở `/products/:slug`.
- **Data/API:** `GET /api/catalog/categories`, `GET /api/catalog/products` với query đã có.
- **Loading / empty / error / quyền:** loading/empty/network error; discontinued không xuất hiện; catalog public.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** trong StorefrontLayout; feature 003 catalog behavior được giữ nguyên.

#### 3.3 Chi tiết sản phẩm — `/products/:slug`

- **Mục đích / vai trò:** guest/CUSTOMER/STAFF xem mô tả, ảnh, chọn biến thể hoạt động và giá chính xác; ADMIN chuyển về `/admin`.
- **Layout:** StorefrontLayout; gallery sản phẩm bên cạnh thông tin/biến thể trên desktop, xếp dọc trên mobile.
- **Nội dung / hành động:** ảnh/alt/fallback, mô tả, SKU/thuộc tính, giá; mọi option thật luôn hiển thị theo thứ tự catalog, click lại để bỏ từng nhóm, không nút reset. Gallery mặc định và card/list dùng ảnh product; khi SKU được chọn có ảnh riêng thì gallery ưu tiên ảnh SKU, còn SKU không có ảnh dùng lại gallery product. Ảnh catalog Nhà Xinh local giữ nguồn theo manifest; không khẳng định lựa chọn màu local là dữ liệu nguồn. Guest/CUSTOMER chọn số lượng bằng shared QuantityStepper và Add to cart chỉ cho catalog active; backend kiểm tra tồn trước add, lỗi nêu số liệu khả dụng hiện thời; success mở shared drawer. STAFF không thấy cart action; Admin về `/admin`.
- **Feature 014 (quyết định 30/11):** sau thông tin mua là chi tiết/thông số/chính sách hiển thị, đánh giá đã duyệt, liên quan, bán chạy, bộ sưu tập, đã xem gần đây và tiện ích mua. Chỉ hiện nội dung có nguồn; không tạo review/rating/sold count/policy giả. Lightbox gallery, thanh mua mobile, “Mua ngay” CUSTOMER-only sau `addItem` thành công và SEO head dùng DTO thật.
- **Carousel 01/12:** “Sản phẩm bán chạy” trên trang chi tiết dùng `ProductCarousel`: mỗi trang là một hàng 4 card trên desktop (3 tablet, 2/1 mobile), điều hướng trái/phải đè lên vùng carousel chính giữa chiều dọc sát mép trái/phải và vuốt ngang trên mobile. Không đổi route, nguồn dữ liệu, card, link hay bộ chọn biến thể; best sellers vẫn chỉ từ API thật và bị giới hạn 12 item cho payload. Trang chi tiết không còn dãy “Sản phẩm vừa xem”; `/recently-viewed` vẫn là trang riêng.
- **Đi vào / đi tiếp:** từ trang chủ, tìm kiếm hoặc danh mục; quay về danh sách/danh mục. Link card gợi ý dẫn tới `/products/:slug` tương ứng; guest action CUSTOMER-only mở `LoginRequiredDialog`.
- **Data/API:** `GET /api/catalog/products/:slug`, `GET /api/catalog/products/:slug/reviews`, `GET /api/customer/reviews/eligibility`, `GET /api/cart`, `PUT /api/cart/items/:variantId`; cart API là nguồn của số lượng, tồn/tổng/giá hiện hành. Review/best sellers/related chỉ đọc từ API; CUSTOMER review write có CSRF. Backend tự sinh related/best sellers, không có bundle.
- **Loading / empty / error / quyền:** loading, không tìm thấy hoặc category path bị tắt trả trạng thái không hiển thị, lỗi ảnh dùng fallback; không cần login để duyệt. Add errors không mở drawer và không báo success; tồn không được giữ nên checkout tương lai kiểm tra lại. Review PENDING không public; guest/STAFF không thấy form đánh giá.
- **Trạng thái:** phần gallery/biến thể/cart/recently-viewed/wishlist **ĐÃ TRIỂN KHAI**; phần mở rộng Feature 014 ghi theo tiến độ thực tế tại `docs/STATUS.md`, không tự coi bản thiết kế là hoàn tất.

#### 3.4 Đăng nhập — `/login`

- **Mục đích / vai trò:** guest chưa đăng nhập xác thực; CUSTOMER/STAFF đã đăng nhập về landing/safe return của role, ADMIN luôn về `/admin` và không thấy form.
- **Layout:** AuthLayout.
- **Nội dung / hành động:** email, mật khẩu, đăng nhập và link `/register`; link quay lại cửa hàng.
- **Đi vào / đi tiếp:** link tài khoản từ storefront hoặc guard của route được bảo vệ; sau login theo role/return target đã cho phép.
- **Data/API:** dùng auth flow hiện tại: CSRF, `POST /api/auth/login`, `GET /api/auth/me`.
- **Loading / empty / error / quyền:** giữ generic invalid-credentials, rate-limit, network và session errors theo spec 002; public login; không lộ email tồn tại.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** tại route `/login` dùng AuthLayout và role-aware login return.

#### 3.5 Đăng ký — `/register`

- **Mục đích / vai trò:** khách tạo CUSTOMER; đăng ký không tạo STAFF/ADMIN và theo quyết định 002 không tự đăng nhập sau khi thành công.
- **Layout:** AuthLayout.
- **Nội dung / hành động:** tên hiển thị, email, mật khẩu, xác nhận; link `/login` và quay lại cửa hàng.
- **Đi vào / đi tiếp:** link đăng ký từ `/login`; sau đăng ký thành công chuyển sang đăng nhập.
- **Data/API:** `POST /api/auth/register` hiện có, luôn tạo CUSTOMER.
- **Loading / empty / error / quyền:** validate field, email trùng, rate limit, network; public access.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** tại route `/register` dùng AuthLayout; đăng ký không tự đăng nhập.

#### 3.6 Tài khoản cá nhân — `/account`

- **Mục đích / vai trò:** CUSTOMER/STAFF xem account của chính họ và đăng xuất; ADMIN được chuyển về `/admin`, nơi identity và logout được đặt trong AdminLayout.
- **Layout:** StorefrontLayout cho CUSTOMER/STAFF; ADMIN không render route này.
- **Nội dung / hành động:** CUSTOMER dùng sidebar cá nhân để tới hồ sơ, đơn hàng, sản phẩm vừa xem và Wishlist. Dashboard tách hồ sơ/địa chỉ khỏi vùng tóm tắt có số lượng và ảnh xem trước Wishlist/Recently Viewed; bên dưới có ba đơn hàng gần nhất. Heart trên product card là icon-only ở góc ảnh. STAFF xem thông tin cá nhân, đổi mật khẩu trong dialog, đăng xuất và link kho; không thấy form địa chỉ hoặc nội dung catalog-admin.
- **Đi vào / đi tiếp:** header tài khoản; guest sang `/login?returnTo=/account`; ADMIN direct/reload về `/admin`; sidebar CUSTOMER mở `/orders`, `/recently-viewed`, `/wishlist` và các trang con có link trở lại `/account`; CUSTOMER/STAFF logout giữ luồng hiện có. Các URL tiếp tục hoạt động trực tiếp và khi tải lại.
- **Data/API:** `GET /api/auth/me`, `POST /api/auth/logout`, `POST /api/auth/change-password`; CUSTOMER dùng `GET/PUT /api/auth/customer/default-shipping-address`, `GET /api/checkout/localities`, `GET /api/checkout/wards?provinceCode=...`, `GET /api/orders?page=1&limit=3`, `GET /api/customer/wishlist?page=1&limit=3` và `GET /api/customer/recently-viewed`. Backend kiểm tra CUSTOMER ownership, ward thuộc province đã chọn và xác minh mật khẩu hiện tại. Ward list ghim community MIT `vietnamese-provinces-database` v5.2.0; province names/IDs/rates vẫn từ catalogue hiện hành.
- **Loading / empty / error / quyền:** chờ session, hết phiên yêu cầu login lại; chỉ tài khoản của chính người dùng.
- **Trạng thái:** `/account` CUSTOMER có sidebar, hồ sơ/địa chỉ, ba đơn gần nhất và preview ảnh/số lượng cho Wishlist/Recently Viewed; STAFF không có form địa chỉ hoặc quyền xem order/saved products. Order giữ địa chỉ và ward snapshot lúc tạo.

#### 3.7 Giỏ hàng — `/cart`

- **Mục đích / vai trò:** guest và CUSTOMER xem lựa chọn biến thể/số lượng trước checkout; CUSTOMER cart lưu theo tài khoản. STAFF/ADMIN không sử dụng cart; ADMIN theo layout policy hiện tại không vào Storefront.
- **Layout:** StorefrontLayout.
- **Nội dung / hành động:** trang `/cart` có danh sách bên trái, tóm tắt backend bên phải desktop và xếp danh sách trước tóm tắt trên mobile; item warnings trải toàn hàng. Số lượng +/-/nhập chỉ tạo draft; một nút “Cập nhật giỏ hàng” gửi atomic batch, không gọi API khi Enter/blur. Khi draft tồn tại, cảnh báo unsaved và summary vẫn là lượng server đã lưu; shared navigation guard bảo vệ link/Back/Forward. Xóa dòng riêng không bỏ draft dòng khác. Header mở drawer không đổi URL; chỉ “Xem giỏ hàng” điều hướng `/cart`. Add/increase vượt `onHand-reserved` bị từ chối; giảm/xóa overstock được, merge tiếp tục giữ nguyên dòng/lượng. Giỏ không rỗng có CTA “Tiến hành đặt hàng” mở bước quote/review, không tự tạo order hoặc giữ hàng.
- **Đi vào / đi tiếp:** header cart button mở drawer từ Storefront; product detail add mở drawer chỉ sau API thành công; “Xem giỏ hàng” tới `/cart`, direct/reload hoạt động; CTA mở `/checkout`, guest safe-return qua login rồi trở lại checkout; tiếp tục mua sắm về `/products`.
- **Data/API:** R-04 xác nhận dòng giỏ gắn variant/SKU; server guest token và durable CUSTOMER cart, role/owner guards, current cart DTO, giá/trạng thái đọc từ server data, transactional guest→CUSTOMER merge và idempotency/race handling đã được triển khai. Owner decisions 2026-10-23 add/increase stock gate và 2026-10-23 manual atomic batch update đều chỉ đọc inventory; batch thay đổi nhiều dòng trong một cart compare-and-set/version increment.
- **Loading / empty / error / quyền:** guest/CUSTOMER được dùng cart; STAFF/ADMIN bị chặn UI và backend. Guest inactivity default 30 ngày đã được owner chốt; GET với token cũ sau expiry reset sang cart rỗng/token mới, stale mutation bị từ chối. Owner decision 2026-10-27: checkout 007 yêu cầu CUSTOMER đăng nhập và đặt toàn bộ cart. Cart state không lưu vào Web Storage.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** cho API/lifecycle/merge/current price, stock gate add/increase, shared drawer, QuantityStepper và two-column cart summary; guarded API/browser flows và screenshots được ghi trong quickstart. T044 missing baseline và T049 partial baseline là các giới hạn bằng chứng lịch sử đã được owner chấp nhận ngoại lệ ngày 2026-10-27; không tuyên bố full test-first và không miễn trừ functional/current-test requirements.

#### 3.8 Checkout và xác nhận thông tin — `/checkout`

- **Mục đích / vai trò:** CUSTOMER xem người nhận, địa chỉ, tỉnh/thành từ locality catalogue, phí và tổng backend trước khi xác nhận.
- **Layout:** StorefrontLayout, form theo từng phần và tóm tắt đơn.
- **Nội dung / hành động:** thông tin nhận hàng/địa chỉ gồm tỉnh/thành và phường/xã phụ thuộc tỉnh đã chọn; backend quote gồm tiền hàng, phí nền locality, phụ phí nhóm theo SKU/quantity và tổng; yêu cầu xác nhận lại nếu giá, bất kỳ thành phần fee, group assignment hoặc trạng thái phục vụ đổi. Dòng SKU thiếu group/inactive hoặc locality unavailable chặn toàn cart. Theo quyết định chủ dự án 2026-11-06, CUSTOMER có thể nạp địa chỉ mặc định đã lưu, sửa địa chỉ đơn hiện tại và chọn không bắt buộc lưu địa chỉ mới làm mặc định; việc lưu chỉ diễn ra sau khi tạo đơn thành công, không thay snapshot của order. Backend kiểm ward thuộc tỉnh/thành; ward code/name được snapshot trên order. Nếu locality đã lưu không còn được phục vụ, yêu cầu chọn locality hiện có. Khi quote fingerprint đổi, hiển thị breakdown mới và yêu cầu xác nhận riêng trước placement; chỉ capability backend báo sẵn sàng mới được hiện phương thức và thao tác đặt đơn. Khi capability local simulator được bật hợp lệ, dùng nhãn “Thanh toán mô phỏng — không dùng tiền thật”; rate/group mang marker `demoOnly` trong dữ liệu nhưng báo giá không dựng banner “Phí mẫu dùng cho demo” và không hiển thị chữ “demo” ở giao diện theo chỉ dẫn 29/11/2026. `HANDOFF_CREATED` không được trình bày là PAID; attempt PENDING hiện rõ.
- **Đi vào / đi tiếp:** CUSTOMER có thể mở `/checkout` trực tiếp hoặc qua CTA từ `/cart`; guest được login safe return. Quote chưa tạo đơn nếu capability chưa sẵn sàng.
- **Data/API:** checkout dùng `/api/checkout/localities`, `/api/checkout/wards`, `/api/checkout/payment-capabilities`, `POST /api/checkout/quote` và `POST /api/orders` theo quyền CUSTOMER. Backend tính giá, phí và kiểm tồn. VNPAY dùng `GET /api/payments/vnpay/ipn` cho xác minh và `GET /api/payments/vnpay/return-status` cho Return chỉ đọc. Simulator phục vụ các đơn mô phỏng riêng theo guard.
- **Loading / empty / error / quyền:** cart rỗng, biến thể inactive, thiếu hàng, thiếu/unserved base rate hoặc thiếu/inactive SKU group phải báo rõ và không tạo kết quả một phần. D-04 chốt phí theo tỉnh/thành; D-05 chốt phí nền một lần cộng phụ phí nhóm theo từng unit/dòng, dùng chung giữa locality. Catalogue Decision 19 đã import vào `furniture_dev`, nhưng chưa có serving rate/active shipping group được cấu hình; public quote/order vì vậy không thể hoàn tất ở dev. Owner chốt CUSTOMER login, full cart.
- **Trạng thái:** có fixture cho quote/review, COD và VNPAY; đã kiểm thử giao dịch và hủy trên VNPAY Sandbox với DB `_test`. Khi chưa có cấu hình merchant hợp lệ, checkout chỉ có COD. Dữ liệu VNPAY đã lưu tiếp tục hiện trong khu thanh toán/hoàn tiền theo quyền.

#### 3.9 Chi tiết đơn và trạng thái thanh toán — `/orders/:orderId`

- **Ảnh dòng hàng (06/12/2026):** CUSTOMER xem thumbnail 64px cạnh mỗi dòng ở `/orders/:orderId`, ưu tiên ảnh SKU hiện có rồi ảnh đầu của sản phẩm hiện có; thiếu ảnh hoặc tải lỗi hiện biểu tượng dự phòng. Ảnh chỉ để nhận diện, đọc từ catalog khi mở chi tiết, không phải snapshot ảnh lúc đặt; tên/SKU/giá/phí/địa chỉ đã lưu trong đơn không đổi. Danh sách `/orders` vẫn giữ payload gọn; ADMIN detail giữ ảnh hiện có.
- **Mục đích / vai trò:** CUSTOMER xem đơn của chính họ; ADMIN quản lý order theo 007; STAFF không có order access trong 007.
- **Layout:** StorefrontLayout; heading/status hierarchy và vùng nội dung chính + tóm tắt theo Admin detail, nhưng chỉ với dữ liệu/action CUSTOMER của chính đơn.
- **Nội dung / hành động:** tiến trình đơn năm bước chỉ đọc dùng chung với Admin, snapshot sản phẩm/giá/phí (gồm dòng voucher giảm giá khi có), hai mốc `paymentDueAt`/`verificationEndsAt`, cùng payment/attempt/receipt/reconciliation/refund được trình bày riêng. Đơn hủy giữ trạng thái hủy và chỉ nêu bước cuối thực sự ghi nhận trước khi hủy. Detail hiển thị UNKNOWN/PENDING, receipt timestamps và tiến độ hoàn; khi hủy trước PAID, cảnh báo tiền có thể đến sau đó và cần ADMIN đối soát/hoàn. D-01–D-03 giữ nguyên.
- **Đi vào / đi tiếp:** từ checkout, lịch sử đơn hoặc thông báo thanh toán; tiếp tục thanh toán trong hạn hoặc quay về lịch sử/cửa hàng.
- **Data/API:** `GET /api/orders/:orderId`; snapshot order đọc riêng khỏi payment/refund. Order simulator sẽ giữ provider marker; order detail hiện gắn nhãn khoản thanh toán/phí demo dựa trên marker.
- **Loading / empty / error / quyền:** CUSTOMER chỉ xem đơn mình; ADMIN có order access trong 007; STAFF không có order access. Expired/cancelled không hiện như có thể khôi phục; không gộp đã nhận tiền với đã hoàn.
- **Trạng thái:** **ĐÃ TRIỂN KHAI MỘT PHẦN** tại `/orders` và `/orders/:orderId`; owner-scoped APIs trả payment/attempt/receipt/refund và CUSTOMER UI trình bày trạng thái riêng. Không có provider handoff thật; production order list vẫn không có đơn 008.

#### 3.10 Lịch sử đơn hàng — `/orders`

- **Mục đích / vai trò:** CUSTOMER xem các đơn thuộc tài khoản.
- **Layout:** StorefrontLayout; cột desktop/status badges theo pattern Admin, trên mobile thành card có nhãn người dùng.
- **Nội dung / hành động:** giữ các trường CUSTOMER ban đầu: mã, ngày, trạng thái đơn (kèm payment/refund status phụ), tổng snapshot và mở chi tiết. CUSTOMER filters vẫn giữ nguyên; không thêm cột recipient riêng hoặc Admin actions vào danh sách.
- **Đi vào / đi tiếp:** link “Tất cả đơn hàng” trong `/account`; từ dòng đơn sang `/orders/:orderId`, có link quay lại tài khoản. URL danh sách/chi tiết vẫn hỗ trợ direct/reload.
- **Data/API:** `GET /api/orders` với owner scoping và pagination.
- **Loading / empty / error / quyền:** yêu cầu login; empty state; khách không xem đơn người khác.
- **Trạng thái:** **ĐÃ TRIỂN KHAI MỘT PHẦN** tại `/orders`; list/empty/error/retry và owner authorization có API. Không có public order-create.

### Feature 009 — Wishlist and Recently Viewed routes

- **Wishlist target:** `/wishlist` under StorefrontLayout, CUSTOMER-only; favorite actions on shared product cards and product detail; guest action guides login and returns safely to the originating context. CUSTOMER enters through the `/account` sidebar/preview; shared cards use a heart-only image overlay. List has product-card and empty states.
- **Recently Viewed target:** `/recently-viewed` under StorefrontLayout for guests and CUSTOMER; CUSTOMER enters through the `/account` sidebar/preview, guests through Storefront navigation. Guest browser list and account-owned customer list are distinct. Open detail records/moves product to newest; clear-history action and empty state. Account-only history is removed from client memory on logout and never copied into guest storage.
- **Owner behavior:** 20 distinct products, 30 days from each latest view, exact 30-day boundary retained; merge guest history after login, keep newer timestamp for duplicates, apply cap/window and clear only the confirmed sync snapshot. Each attempt is bound to the initiating account; pending A data is hidden from B, retries for A survive reload/account switch, server-commit/lost-response replay is idempotent, and new views during a merge stay outside that snapshot.
- **Catalog/availability:** use current public catalog visibility. Hidden product details are not exposed; a public discontinued/unavailable card may show unavailable state but no purchase action. No price/stock/order snapshot is stored in these lists.
- **Status:** Wishlist and Recently Viewed routes, models, APIs and local/account merge behavior are implemented. CUSTOMER opens the collections from the personal-account sidebar and summary panels; guests retain the local Recently Viewed entry. Product-card favorite uses a heart overlay, not a text action row. Browser and guarded API evidence is recorded in `docs/STATUS.md`.

### Khu quản trị

#### 3.11 Dashboard — `/admin`

- **Mục đích / vai trò:** ADMIN bắt đầu công việc quản trị.
- **Layout:** AdminLayout với sidebar, topbar, breadcrumb và content rộng.
- **Nội dung / hành động:** dashboard có hai link Feature 012 đã rollout trên dev 28/11 — “Giá vốn” → `/admin/inventory/costs` và “Báo cáo kinh doanh” → `/admin/reports/business` — cạnh các lối tắt Danh mục, Sản phẩm, Kho, Vận chuyển, Đơn hàng, Thanh toán, Hoàn tiền, Tài khoản theo thứ tự/sidebar và nội dung hướng dẫn. Link chỉ dẫn tới route thật, **không** chèn metric tổng hợp chưa tính; feature 004 vẫn không hiển thị metric giả. R-12 yêu cầu thống kê cơ bản nhưng chỉ số/cách tính Q-08 chỉ xem xét ở feature thống kê sau; không đặt doanh thu, đơn hàng hay tồn giả.
- **Đi vào / đi tiếp:** ADMIN login thành công mặc định vào `/admin`; logo tiếp tục về `/admin`; logout hủy session và replace sang `/login`.
- **Data/API:** không có API tổng hợp hiện tại; khi định nghĩa thống kê, phải tính từ dữ liệu thật theo Q-08. Lối tắt hiện hữu không cần số liệu.
- **Loading / empty / error / quyền:** chỉ ADMIN; role khác nhận forbidden và đường quay lại phù hợp.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** cho lối tắt/hướng dẫn không có metric và (từ 28/11) hai link Giá vốn/Báo cáo 012 trên dev; thống kê tổng hợp tương lai chưa triển khai, production gate vẫn đóng.

#### 3.12 Quản lý danh mục — `/admin/catalog/categories`

- **Mục đích / vai trò:** ADMIN tạo/sửa/reparent cây hai cấp và quản lý vòng đời bằng Lưu trữ/Khôi phục.
- **Layout:** AdminLayout; danh sách cây căn cột trên desktop, có indentation cho danh mục con và chuyển thành block có nhãn trên mobile.
- **Nội dung / hành động:** danh sách chính và tab Đã lưu trữ với tìm kiếm/phân trang. Không có thao tác Ẩn/Bật, badge “Đang ẩn” hoặc filter trạng thái ẩn. Alert hướng dẫn chuyển category legacy hidden vào archive. Lưu trữ danh mục cha preview toàn nhánh; một xác nhận lưu trữ tất cả node đủ điều kiện. Sản phẩm đang bán ở bất kỳ cấp nào chặn cả nhánh và có link mở danh sách sản phẩm theo category để chuyển. Restore từng node, không cascade.
- Taxonomy local theo owner image 2026-11-19: 11 root categories và 56 leaf categories, đúng danh sách trong `docs/catalog-refresh-2026-11/category-taxonomy.json`; các heading đậm trong ảnh là các root ngang hàng.
- **Đi vào / đi tiếp:** dashboard sidebar hoặc link quản lý; từ blocker mở `/admin/catalog/products` theo category đã chọn; từ cây qua sản phẩm hoặc dashboard.
- **Data/API:** Admin categories tree/list, archived paged list, branch archive preview, atomic branch archive and individual restore dưới `/api/admin/catalog`; public categories API loại category archived hoặc `isActive=false`.
- **Loading / empty / error / quyền:** chỉ ADMIN, CSRF cho write; preview là thông tin, backend recheck khi xác nhận; blocker/transaction error không đổi trạng thái nhánh; category legacy hidden giữ `isActive=false` qua archive/restore và không tự public.
- **Trạng thái:** **ĐÃ TRIỂN KHAI TRÊN LOCAL BRANCH** theo refinement Spec 011 ngày 2026-11-17; tests/evidence trong `specs/011-catalog-archive-restore/` và `docs/STATUS.md`. Chưa nghiệm thu/commit/merge.

#### 3.13 Danh sách sản phẩm — `/admin/catalog/products`

- **Mục đích / vai trò:** ADMIN tìm/lọc sản phẩm và mở editor.
- **Layout:** AdminLayout; cùng một bảng ở desktop/mobile, cuộn ngang trong khung trên mobile.
- **Nội dung / hành động:** một form gồm name/productCode/SKU, category, business status và variant status; “Tìm kiếm”/“Xóa bộ lọc” ở cuối form. Chỉ submit mới áp dụng đồng thời toàn bộ draft; phân trang dùng applied state; link tạo/sửa.
- **Đi vào / đi tiếp:** dashboard, danh mục hoặc sản phẩm; sang editor.
- **Data/API:** `GET /api/admin/catalog/products` hiện có.
- **Loading / empty / error / quyền:** chỉ ADMIN; backend 401/403 vẫn authoritative; empty/filter error rõ. Draft không cập nhật URL/list/request; submit áp dụng cả text/category/status trong một request; clear reset toàn form.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** trong AdminLayout; list/filter/query API hiện có được giữ nguyên.

#### 3.14 Tạo/sửa sản phẩm, biến thể và ảnh — `/admin/catalog/products/new`, `/admin/catalog/products/:id`

- **Mục đích / vai trò:** ADMIN quản lý mẫu sản phẩm, ảnh tham chiếu và biến thể/SKU.
- **Layout:** AdminLayout với nội dung rộng, section rõ theo sản phẩm/ảnh/biến thể.
- **Nội dung / hành động:** tên; productCode read-only, backend tự cấp khi tạo và giữ nguyên khi sửa; slug được gợi ý từ tên nhưng ADMIN có thể sửa; picker danh mục leaf dùng API search/paging và hiển thị full path; mô tả/status/ảnh; SKU/thuộc tính/giá/status riêng trong bảng biến thể. Feature 014 bổ sung mô tả ngắn, điểm nổi bật (mỗi dòng một ý) và thông số `Tên: Giá trị`. Không còn ô nhập ID sản phẩm liên quan/bundle; backend tự sinh gợi ý. Không tạo SKU/giá/tồn/combo mới. File ảnh được kiểm tra và tải lên khi lưu sản phẩm; không hiển thị kho.
- **Đi vào / đi tiếp:** danh sách sản phẩm; lưu quay về editor hoặc list; card sản phẩm liên quan trên storefront dẫn tới `/products/:slug` tương ứng.
- **Data/API:** admin product create allocates productCode atomically, updates preserve code, create slug deduplication and paged `/api/admin/catalog/categories/selectable`; product/variant endpoints và ADMIN product-image upload; public catalog image serving; `shortDescription/highlights/specifications` đi cùng payload create/update và được public detail đọc lại. Related suggestions are generated automatically by backend; bundle suggestions are removed.
- **Loading / empty / error / quyền:** field errors and identifier conflicts; slug create suffix resolves duplicate, slug edit validates uniqueness; category picker search-submit/pagination/stale-category errors hold draft. Transaction conflict hiển thị retry; ẩn các thao tác với role khác.
- **Trạng thái:** phần tên/slug/danh mục/mô tả/status/ảnh/biến thể **ĐÃ TRIỂN KHAI** trong AdminLayout; upload ảnh sản phẩm file local ngoài Git theo quyết định chủ dự án 2026-11-06. Trường bổ sung Feature 014 ghi theo tiến độ thực tế tại `docs/STATUS.md`, không tự coi bản thiết kế là hoàn tất. Chưa xác minh production.

#### 3.15 Quản lý tài khoản CUSTOMER/STAFF — `/admin/accounts`

- **Mục đích / vai trò:** ADMIN cấp STAFF và bật/tắt CUSTOMER/STAFF theo feature 002.
- **Layout:** AdminLayout; tạo STAFF và danh sách có filter ở cùng vùng nội dung hoặc tabs.
- **Nội dung / hành động:** form cấp STAFF với mật khẩu ban đầu được chuyển ngoài ứng dụng; danh sách không gồm ADMIN; một form tìm kiếm gồm tên/email, role và active status áp dụng toàn bộ khi submit; đổi active có xác nhận.
- **Đi vào / đi tiếp:** dashboard sidebar; xong quay về dashboard hoặc list.
- **Data/API:** `POST /api/auth/admin/staff`, `GET /api/auth/admin/accounts`, `PATCH /api/auth/admin/accounts/:userId/status` hiện có.
- **Loading / empty / error / quyền:** ADMIN only ở backend; email trùng, network, 403 và status conflicts báo rõ; không tiết lộ mật khẩu. Role/status/text là một applied query duy nhất; chỉnh draft không gửi request và pagination không áp dụng draft.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** tại `/admin/accounts`; STAFF create, CUSTOMER/STAFF list/filter/status dùng auth API hiện có.

#### 3.15a Duyệt đánh giá sản phẩm — `/admin/reviews`

- **Mục đích / vai trò:** ADMIN xem đánh giá từ đơn đã giao, duyệt hoặc từ chối trước khi nội dung hiển thị công khai; STAFF/guest/CUSTOMER không vào workspace này.
- **Layout:** AdminLayout; sidebar có mục “Đánh giá” cạnh Danh mục/Sản phẩm. Desktop dùng bảng có header rõ, mobile dùng card có nhãn từng trường và action group riêng.
- **Nội dung / hành động:** tab trạng thái, tìm kiếm, phân trang, dialog xem và quyết định; từ chối bắt buộc có lý do và CAS theo version. Không gọi provider/refund hay sửa đơn/kho từ trang này.
- **Đi vào / đi tiếp:** sidebar Admin hoặc link từ chi tiết sản phẩm/workspace catalog; sau duyệt quay lại đúng bộ lọc/trang.
- **Data/API:** `GET /api/admin/reviews`, `PATCH /api/admin/reviews/:id/review`; backend kiểm ADMIN và CSRF cho mọi write.
- **Loading / empty / error / quyền:** loading/empty/error/retry riêng; replay idempotency không tạo quyết định trùng, conflict báo rõ; public chỉ đọc bản đã duyệt.
- **Trạng thái:** lối vào/route/navigation được bổ sung theo Feature 014; trạng thái kiểm chứng thực tế tại `docs/STATUS.md`.

#### 3.16 Tổng quan kho — `/admin/inventory`, `/staff/inventory`

- **Mục đích / vai trò — ĐÃ CHỐT trong feature 005:** ADMIN có toàn quyền kho tại `/admin/inventory`; STAFF role-level xem và thao tác phiếu thường tại khu vực STAFF riêng `/staff/inventory`, tuyệt đối không được cấp `/admin`. Phân công ai làm ca/tác vụ kho diễn ra ngoài ứng dụng; không thêm grant quyền theo từng tài khoản trong feature. STAFF chỉ hủy nháp do mình tạo; ADMIN hủy mọi nháp.
- **Layout:** ADMIN dùng AdminLayout. STAFF dùng StaffInventoryLayout riêng cho `/staff/inventory/**`, không dùng AdminLayout; STAFF-only link từ `/account`, link quay lại account.
- **Nội dung / hành động:** form tìm SKU và lọc tồn đầu kỳ/biến thể; mọi điều kiện chỉ áp dụng khi submit toàn form. Sau đó xem tồn thực tế/lượng giữ/lượng có thể bán và lịch sử; `OPENING_PENDING` được ghi rõ chưa kiểm kê thay vì trình bày tồn 0 như hàng thật.
- **Đi vào / đi tiếp:** Admin sidebar/dashboard tới `/admin/inventory`; STAFF dùng link từ account hoặc URL `/staff/inventory`; từ tổng quan sang tồn đầu kỳ/điều chỉnh (ADMIN), phiếu nhập/xuất và lịch sử theo quyền.
- **Data/API:** inventory balances, movements và role-protected APIs đã triển khai; public catalog không trả tồn.
- **Loading / empty / error / quyền:** backend authorize role và mọi mutation; loading/empty/error/retry/conflict có trạng thái riêng, không giả tồn.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** cho tra cứu số dư, tồn đầu kỳ, điều chỉnh/đảo, phiếu thường và lịch sử; không có checkout/order holds.

#### 3.17 Phiếu nhập — khu vực kho ADMIN/STAFF

- **Mục đích / vai trò — ĐÃ CHỐT trong feature 005:** ADMIN và STAFF có thể lập/ghi sổ phiếu nhập thường theo quyền role-level đã chốt; ADMIN là người duy nhất xác nhận tồn đầu kỳ và điều chỉnh sau ghi sổ.
- **Layout:** bảng phiếu và form nhiều dòng trong `/admin/inventory/receipts` cho ADMIN; `/staff/inventory/receipts` nằm trong StaffInventoryLayout theo plan. Filter list dùng một form chung với nút submit/clear sau các field.
- **Nội dung / hành động:** mã/ngày/người tạo/SKU/số lượng/ghi chú; hiển thị kết quả từng dòng. Từ 29/11, nút “Chọn SKU” mở dialog chọn SKU có thanh tìm theo tên/mã, danh sách phân trang (10/20/50) và nút “Chọn” từng dòng; chỉ liệt kê SKU đã ghi tồn đầu kỳ. Không còn dropdown chỉ lấy 12 SKU đầu.
- **Đi vào / đi tiếp:** dashboard kho; sau ghi nhận xem phiếu/lịch sử.
- **Data/API:** R-03; API và phiếu nhập đã triển khai dưới `/api/admin/inventory/**` và `/api/staff/inventory/**`.
- **Loading / empty / error / quyền:** không nhận số lượng <=0 hoặc báo success giả; phiếu nháp có thể hủy theo quyền (STAFF chỉ nháp mình tạo, ADMIN mọi nháp), phiếu đã ghi sổ bất biến.
- **Trạng thái:** **ĐÃ TRIỂN KHAI**; draft/post/cancel, ownership STAFF, idempotency, history and responsive Admin/Staff forms are implemented.

#### 3.18 Phiếu xuất — khu vực kho ADMIN/STAFF

- **Mục đích / vai trò — ĐÃ CHỐT trong feature 005:** ADMIN và STAFF có thể lập/ghi sổ phiếu xuất thường theo quyền role-level; phiếu độc lập chỉ dùng lượng có thể xuất, không lấy hàng giữ.
- **Layout:** bảng phiếu và form trong `/admin/inventory/issues` cho ADMIN; `/staff/inventory/issues` nằm trong StaffInventoryLayout theo plan. Filter list dùng một form chung với nút submit/clear sau các field.
- **Nội dung / hành động:** mã/ngày/SKU/số lượng/ghi chú; liên kết đơn chỉ khi feature đơn hàng cung cấp dữ liệu và quyền tương ứng.
- **Đi vào / đi tiếp:** khu vực kho; xem lịch sử theo SKU sau ghi sổ.
- **Data/API:** R-03; issue API, voucher, balances and movement history đã triển khai. Feature 005 không tạo checkout holds, order picker hay xử lý hết hạn; order-linked issue thuộc feature đơn hàng.
- **Loading / empty / error / quyền:** backend chặn tồn âm/vượt lượng có thể xuất và chống ghi trùng; STAFF không được vào `/admin`.
- **Trạng thái:** **ĐÃ TRIỂN KHAI** cho phiếu xuất độc lập có guard lượng có thể bán; order linkage và full/partial order issue thuộc feature đơn hàng.

#### 3.19 Tồn đầu kỳ, điều chỉnh và lịch sử kho — `/admin/inventory/opening`, `/admin/inventory/adjustments`, `/admin/inventory/movements`, `/staff/inventory/movements`

- **Mục đích / vai trò:** ADMIN ghi tồn đầu kỳ một lần cho mỗi SKU, xử lý sai lệch bằng correction/reversal có lý do; ADMIN/STAFF tra cứu movement theo quyền kho.
- **Layout:** AdminLayout cho opening/adjustments/admin movements; StaffInventoryLayout cho Staff movement history.
- **Nội dung / hành động:** tồn đầu kỳ lấy từ số đếm thực tế, kể cả 0; adjustment yêu cầu lý do; reversal liên kết phiếu/dòng nguồn, kiểm tra số dư hiện tại và yêu cầu xác nhận hàng vật lý khi đảo issue. Posted history không bị sửa/xóa.
- **Data/API:** guarded opening/adjustment routes và immutable inventory movements; quantities được backend tính và serialize bằng số nguyên dạng chuỗi.
- **Loading / empty / error / quyền:** chỉ ADMIN tạo/post tồn đầu kỳ và điều chỉnh/đảo; STAFF chỉ đọc movement. Search, status/type và date trong từng list là draft; submit toàn form mới lọc. Conflict không được trình bày thành success.
- **Trạng thái:** **ĐÃ TRIỂN KHAI**; browser/API checks gồm opening-once, issue/receipt reversals, held-stock conflict và physical confirmation.

#### Kho xử lý hàng trả — `/admin/inventory/returns`, `/staff/inventory/returns`

- **Mục đích / vai trò:** ADMIN/STAFF xử lý hàng trả trong workspace Kho riêng; STAFF không nhận quyền xem hoặc thao tác hồ sơ tài chính.
- **Layout:** AdminLayout hoặc StaffInventoryLayout theo vai trò; mục “Hàng trả” nối từ điều hướng Kho tương ứng.
- **Nội dung / hành động:** hàng đợi chỉ có mã đơn, SKU và lượng được duyệt/còn có thể xử lý; người kho nhập thực nhận, bán lại được, không bán lại được và ghi chú. Chỉ lượng bán được tạo receipt/movement; kết quả toàn bộ không bán lại vẫn được lưu mà không lập receipt rỗng. Hồ sơ/phiếu cũ được hiển thị và trừ khỏi hạn mức; không ghi movement lặp.
- **Đi vào / đi tiếp:** từ điều hướng Kho, hoặc liên kết từ hồ sơ tài chính ADMIN; kết quả tài chính tiếp tục độc lập với việc hàng bán lại được.
- **Data/API:** `/api/admin/inventory/return-handling` và `/api/staff/inventory/return-handling`, kiểm tra role tại backend; API không trả payment/refund/customer evidence.
- **Loading / empty / error / quyền:** CUSTOMER bị từ chối; ADMIN và STAFF có thể đọc/ghi kho theo role. Ghi nhận là một lần mỗi request; transaction bao gồm kết quả kho, receipt nếu có, balance, movement và fence.
- **Trạng thái:** đã triển khai cùng return eligibility backend và summary tài chính CUSTOMER; kiểm tra cụ thể được ghi trong `docs/STATUS.md`.

#### 3.20 Đơn hàng quản trị — `/admin/orders`, `/admin/orders/:orderId`

- **Mục đích / vai trò:** ADMIN quản lý order theo quyết định feature 007; STAFF không có order access trong feature này; CUSTOMER chỉ xem đơn của mình.
- **Layout:** AdminLayout; filter/list và detail timeline. Search code, status, date là một form draft; action buttons nằm sau tất cả field.
- **Nội dung / hành động:** đơn, snapshot giá/địa chỉ, trạng thái; ADMIN xác nhận SHIPPING tạo/ghi sổ phiếu xuất liên kết toàn đơn và tiêu thụ reservation nguyên tử theo D-06. Chi tiết đặt mã đơn, trạng thái đơn/payment riêng và hành động tiếp theo ở đầu; nhóm sản phẩm, giao hàng, payment/refund summary và timeline tách rõ. Có link tới payment/reconciliation và từng refund case hiện có.
- **Đi vào / đi tiếp:** dashboard hoặc inventory/payment; chuyển state theo workflow được chốt.
- **Data/API:** `GET /api/admin/orders`, `GET /api/admin/orders/:orderId`, `PATCH /api/admin/orders/:orderId/status`; `PROCESSING→SHIPPING` gọi transaction D-06.
- **Loading / empty / error / quyền:** CUSTOMER chỉ xem đơn mình; ADMIN xử lý order; STAFF bị từ chối trong feature 007. ADMIN xác nhận SHIPPING/COMPLETED; lỗi phiếu xuất làm nguyên tử transition rollback; delivery failure sau SHIPPING giữ order ở SHIPPING, không tự đảo tồn.
- **Trạng thái:** **ĐÃ TRIỂN KHAI MỘT PHẦN** tại `/admin/orders` và `/admin/orders/:orderId`; bảng hiển thị order/payment status riêng và detail nối tới payment/refund workspace. Status/fulfillment controls chỉ ADMIN; D-06 giữ nguyên. Provider handoff thật vẫn gated.
- Các record có `demoOnly=true` được ghi nhãn “Dữ liệu mẫu — mô phỏng”, chỉ đọc; không cho cancel, expiry, thay đổi trạng thái hoặc fulfillment. Các mẫu trong `furniture_dev` không tạo reservation/phiếu xuất/movement và không thay đổi tồn.

#### 3.21 Xác minh và đối soát thanh toán — `/admin/payments`

- **Mục đích / vai trò:** người được phân quyền xác minh chuyển khoản; MoMo chỉ được đánh dấu khi kết quả được backend xác minh.
- **Layout:** AdminLayout; hàng đợi và payment/order detail với các trạng thái riêng.
- **Nội dung / hành động:** queue ưu tiên mã đơn, method, amount due, receipt amount, state và lý do xử lý. Detail tách attempts khỏi receipts, hiển thị thời điểm nhận/thông báo/xác minh, reconciliation total, allocated amount và surplus khi DTO có; không biến screenshot hoặc lời khách thành PAID.
- **Đi vào / đi tiếp:** order detail hoặc payment queue; link mở order detail và refund cases theo record IDs; với tiền muộn sang `/admin/refunds` và order vẫn CANCELLED. `LOCAL_SIMULATOR` có nhãn demo/no-real-money riêng.
- **Data/API:** R-06 chốt MoMo + bank transfer. Hiện có ADMIN-only `GET /api/admin/payments`, `GET /api/admin/payments/:paymentId` và `POST /api/admin/payments/:paymentId/reconciliations`; reconciliation route chỉ nhận manual bank-transfer receipts đủ điều kiện. MoMo sandbox/bank-feed provider gates vẫn mở.
- **Loading / empty / error / quyền — owner decisions feature 008:** chỉ ADMIN có thao tác payment thủ công; MoMo dùng sandbox; một bank-feed transaction chính xác theo order memo và amount mới auto-confirm. ADMIN có thể đối soát/gộp receipt đã xác minh để xác nhận đúng amount due trong hạn; tiền thừa được ghi là khoản cần hoàn một phần thủ công. Thiếu provider/feed config phải báo unavailable rõ.
- **Trạng thái:** **ADMIN API/WORKSPACE ĐÃ CÓ MỘT PHẦN**: `/admin/payments`, detail, filter/page, reconciliation endpoint và capability gate; `/admin/refunds` list/detail và ghi nhận chuyển hoàn thực tế. Không có bank feed provider/configuration và không nạp receipt thật; reconciliation chỉ xử lý các receipt đã lưu/được xác minh. Provider/sandbox acceptance vẫn bị gate.
- `ADMIN_DEMO_FIXTURE` là namespace lưu trữ riêng cho sample records ở Admin workspaces; không được trả về checkout capability, không phải LOCAL_SIMULATOR, và không được đối soát/settle như tiền thật. `demoOnly` dùng để khóa mutation và hiển thị marker trên order/payment/refund/receipt/transfer.

#### 3.22 Trả hàng và hoàn tiền — `/admin/refunds`

- **Chỉ dẫn chủ dự án mới nhất — 2026-11-19:** thay thiết kế hai tab bằng một danh sách ADMIN phân trang server-side, mặc định tất cả/mới nhất trước; filter là draft tới khi bấm Tìm kiếm và applied query nằm trong URL. RETURN request và nghĩa vụ chỉ là cùng một hồ sơ khi `requestId` khớp đúng record; CASE vẫn là hồ sơ riêng kể cả cùng order. Nghĩa vụ không tìm được request khớp hiện thành record lịch sử thiếu liên kết; không đoán theo order/amount.
- **Bổ sung 2026-11-13:** `/admin/refunds/:id` và `/admin/refunds/returns/:id` giữ panel chỉ đọc lịch sử attempt VNPAY/amount đang giữ; không có provider-send mới. Attempt VNPAY `SUBMITTING`/`PENDING`/`UNKNOWN` tiếp tục giữ capacity. Manual COD/MoMo refunds yêu cầu transaction reference + evidence sau chuyển tiền ngoài ứng dụng; không có MoMo refund API. VNPAY history/manual lookup giữ nguyên.

- **Mục đích / vai trò:** người được phân công đối soát tiền nhận sau khi order hết hạn và theo dõi hoàn tiền thủ công (R-08/D-02).
- **Layout:** AdminLayout; danh sách hồ sơ và detail audit trail.
- **Nội dung / hành động:** danh sách thống nhất có tìm kiếm, trạng thái/ngày/loại, phân trang và URL applied-state. Chi tiết dùng bốn bước theo trạng thái backend: xét duyệt; nhận/kiểm tra; xác nhận nghĩa vụ; ghi nhận hoàn tiền. Hủy trước giao đánh dấu nhận/kiểm tra không áp dụng; CASE không tạo return request giả; hồ sơ lịch sử thiếu liên kết chỉ đọc. Bảng lượng tách yêu cầu/duyệt/thực nhận/chấp nhận/nhập kho bán được/lượng phân bổ hoàn tiền. Dữ liệu thiếu hiện “Chưa có dữ liệu”. COD/MoMo refund chuyển ngoài hệ thống rồi ADMIN ghi nhận; VNPAY history/manual lookup giữ nguyên; không gọi provider refund API. Demo marker giữ nguyên; không ghi nhận tiền mô phỏng như khoản chuyển thật, không mở lại đơn/giữ hàng.
- **Đi vào / đi tiếp:** payment queue hoặc order; kết thúc khi người có quyền xác nhận hoàn thật.
- **Data/API:** ADMIN-only `GET /api/admin/refunds/workspace` thống nhất phân trang request/CASE/orphan obligation; `GET /api/admin/return-requests/:id`, `/api/admin/refunds/:refundCaseId`, và các mutation hiện có giữ workflow. Manual transfer chỉ ghi nhận sau khi chuyển thực tế.
- **Loading / empty / error / quyền — owner decision feature 008:** chỉ ADMIN tạo/xử lý hồ sơ đối soát-hoàn và xác nhận refund đã thực sự chuyển. Có thể theo dõi hoàn thủ công phần dư sau overpayment; partial/pending không phải REFUNDED cho tới khi ADMIN xác nhận toàn bộ khoản mục tiêu đã thực sự chuyển. Order CANCELLED không tự mở lại hoặc giữ hàng.
- **Trạng thái:** **ADMIN REFUND API/WORKSPACE ĐÃ CÓ MỘT PHẦN**: case target, tiến độ partial/full và transfer history được lưu riêng; chỉ ADMIN có mutation, `REFUNDED` yêu cầu đủ tiền thực tế. Không có tự động chuyển tiền hoặc provider payout integration.

#### 3.23 Cấu hình phí giao hàng — `/admin/shipping`

- **Mục đích / vai trò — owner decision 2026-10-27:** ADMIN quản lý locality base fee/service status và transport groups trong database; STAFF/CUSTOMER không sửa cấu hình.
- **Layout:** AdminLayout; hai list/panel độc lập. Locality list căn thẳng hàng tỉnh/thành, base fee VND, trạng thái và thao tác; group list hiển thị code/tên, phụ phí mỗi đơn vị, trạng thái và thao tác. Add/edit dùng shared dialog; SKU group assignment nằm trong dialog biến thể/catalog.
- **Nội dung / hành động:** locality lấy từ official versioned catalogue riêng; mỗi locality tối đa một base-fee configuration và có thể bật/tắt, không xóa cứng. Group code duy nhất; surcharge số nguyên VND không âm; group đang được tham chiếu không xóa cứng, có thể deactivate. SKU cũ không tự gán nhóm. Thiếu base rate/unserved locality hoặc SKU group thiếu/inactive chặn toàn bộ checkout; zero chỉ miễn phí khi được cấu hình rõ.
- **Đi vào / đi tiếp:** Admin navigation tới `/admin/shipping`; rate hiện hành được checkout tra bằng stable locality ID, group/surcharge tra theo assignment SKU.
- **Data/API:** ADMIN routes `/api/admin/shipping/groups`, `/localities`, `/rates`; locality/catalog version tách khỏi rate/group. Group CRUD, base-rate service khi có locality, fence/audit và SKU assignment đã có; localities trả unavailable khi catalogue vắng. Formula `baseFee(locality) + Σ(quantity × per-unit group surcharge)` có API/integration coverage trên `_test`.
- **Loading / empty / error / quyền:** locality và group mỗi bên có form/filter state độc lập; mọi draft chỉ áp dụng khi submit form tương ứng, còn phân trang dùng applied. List, dialog, validation, dirty-close, loading/error/empty và responsive keyboard flow; chỉ ADMIN sửa ở backend. Missing/unserved/inactive config không trở thành 0. Actual rates/groups có thể cấu hình sau, không chặn hoàn tất spec.
- **Trạng thái:** **ĐÃ TRIỂN KHAI MỘT PHẦN**: `/admin/shipping`, group/rate API, group CRUD, SKU assignment và locality UI đã có. Decision 19 catalogue 34 dòng đã được nạp vào dev `furniture_dev`; rate/service state chưa cấu hình nên chưa locality nào orderable ở dev. Production chưa có catalogue/rate data.

#### 3.24 Quản lý voucher — `/admin/vouchers`

- **Mục đích / vai trò:** ADMIN tạo, sửa, kích hoạt/vô hiệu hóa voucher; STAFF/CUSTOMER không có route hay API. Mã voucher là business identity có lịch sử, còn `_id` mới là identity ổn định; đổi mã không làm mất lịch sử mã cũ.
- **Layout:** AdminLayout; filter/panel và danh sách riêng. Desktop dùng table căn theo header Mã/Tên/Loại/Giá trị/Phạm vi/Trạng thái/Đã dùng/Thao tác; mobile dùng card có nhãn trường và nhóm thao tác riêng. Tạo và sửa dùng chung dialog, có loading/empty/error, phân trang và focus/aria theo shared component.
- **Nội dung / hành động:** form gửi mã (trim/uppercase), tên, loại/giá trị, giảm tối đa, đơn tối thiểu, phạm vi, điều kiện khách, giới hạn lượt dùng/mỗi khách, thời gian và trạng thái. Sửa chỉ áp dụng cho lần sử dụng trong tương lai; order snapshot, usedCount và usage history không đổi. Checkout gửi `voucherCode`, backend định giá lại và consume usage trong transaction tạo order; frontend không tự tính lại số tiền.
- **Đi vào / đi tiếp:** Admin navigation tới `/admin/vouchers`; từ checkout CUSTOMER chỉ nhập mã, không đi vào workspace ADMIN. Order detail hiển thị snapshot voucher nếu có; không quay lại trang quản trị để sửa lịch sử đơn.
- **Data/API:** `GET/POST /api/admin/vouchers`, `PATCH /api/admin/vouchers/:id`, `PATCH /api/admin/vouchers/:id/status` (ADMIN + CSRF cho mutation). DTO trả `previousCodes`, `version` và audit actor/time; lịch sử mã nằm ở `VoucherCodeRegistry`, NEW_CUSTOMER serialize bằng benefit unique theo customer trong transaction. Quote và đặt hàng có chung giới hạn 30 lần thử mã/15 phút/CUSTOMER, vượt limit trả `429 VOUCHER_RATE_LIMITED`.
- **Trạng thái:** **ĐÃ TRIỂN KHAI**: list/create/edit/status, navigation, validation backend, checkout/order integration và test trên database `_test` được guard. Không migration dữ liệu `furniture_dev`, không gán voucher mẫu và không gọi provider/thanh toán thật.

## 4. Ma trận quyền xuyên màn hình

| Vai trò | Cửa hàng | Tài khoản | Admin routes | Ghi catalog | Ghi kho/đơn/payment |
|---|---|---|---|---|---|
| Guest | Đọc danh mục/sản phẩm theo chính sách catalog | `/login`/`/register` | Không | Không | Không |
| CUSTOMER | Đọc cửa hàng; quote/review đã có nhưng chưa thể đặt hàng | Chỉ tài khoản/cart của mình; order API owner-only, dữ liệu production chờ payment handoff | Không | Không | Quote/review và order reads/cancel theo feature 007 |
| STAFF | Đọc cửa hàng | Chỉ tài khoản mình, có link kho | Không có quyền `/admin`; kho qua `/staff/inventory` riêng | Không có quyền catalog theo feature 003 | Xem/lập/ghi sổ phiếu kho thường; chỉ hủy nháp mình tạo; không có quyền tồn đầu kỳ/điều chỉnh sau ghi sổ |
| ADMIN | Không; mọi Storefront route chuyển về `/admin` | Identity/logout trong AdminLayout; `/account` chuyển `/admin` | Admin routes hiện có, gồm `/admin/inventory/**`, `/admin/shipping`, `/admin/orders/**`, `/admin/vouchers` | Catalog hiện chỉ ADMIN | Kho toàn quyền; shipping groups/SKU config, voucher và order fulfillment đã có một phần; payment chưa triển khai |

Ẩn menu là điều hướng/UX; backend vẫn xác thực role, active state, quyền và quyền sở hữu dữ liệu. `/account` không phải trang quản trị.

## 5. Luồng người dùng xuyên suốt

### Khách duyệt hàng

`/` → danh mục/tìm kiếm → `/products/:slug` → chọn biến thể/xem giá. Không bắt đăng nhập để đọc catalog và không đưa vào giỏ/checkout giả. Product discontinued bị loại khỏi list; direct detail chỉ hiện unavailable nếu category path còn active; inactive variant disabled.

### CUSTOMER đăng nhập và mua hàng trong tương lai

1. Guest duyệt `/` hoặc `/products`; vào `/login` khi chủ động chọn tài khoản/feature bảo vệ.
2. Login CUSTOMER thành công mặc định về `/`; đăng ký thành công đưa đến `/login` theo feature 002, không tự cấp thêm role.
3. `/account` chứa thông tin của chính mình và logout; cart guest/CUSTOMER đã triển khai trong feature 006; checkout mới COD/MoMo đang được tích hợp trong feature 008. VNPAY không còn lựa chọn mới, nhưng payment/event history và ADMIN manual lookup/refund giữ nguyên. Sandbox config chưa được cung cấp; `_test` fixtures chỉ kiểm tra luồng ứng dụng.
4. **Cart theo feature 006, đã triển khai:** guest/CUSTOMER add/edit/remove, persistence, one-time merge, current prices, check current availability on add/increase, shared drawer, `/cart` summary. STAFF/ADMIN không dùng; merge giữ nguyên over-stock lines; cart mutation không giữ/trừ tồn hoặc chốt giá. **Đã chốt cho 007:** checkout yêu cầu CUSTOMER đăng nhập và gửi toàn bộ cart; guest có thể dùng cart trước đó nhưng phải đăng nhập trước checkout. Backend quote lấy locality base fee một lần cộng từng SKU line quantity × surcharge nhóm đã gán; mọi giá/phí/group/status/tồn được xác minh lại và cần xác nhận lại nếu quote breakdown đổi.
5. D-01/D-02: `paymentDueAt` = tạo order + 15 phút; `verificationEndsAt = paymentDueAt + 5 phút` chính xác. Grace luôn 5 phút và lưu cố định. Giữ hàng suốt grace; từ paymentDueAt không charge/retry/đổi phương thức. MoMo owner decision 2026-11-13: valid signed+matching IPN server ingress time phải strict trước paymentDueAt và verified trước verificationEndsAt; `responseTime` audit-only. VNPAY history dùng D-02 server IPN receive rule riêng. Return/query không settlement. Tại/sau verificationEndsAt, order chưa xác nhận hủy/release một lần; callback muộn/hủy vào reconciliation, không reopen/re-reserve. D-03 clarification: CUSTOMER được hủy khi chưa PAID commit dù attempt PENDING/UNKNOWN, cancel/settlement CAS xác định bên thắng.
6. Order, payment và refund progress trình bày riêng; không gộp CANCELLED thành “chưa nhận tiền” hoặc “đã hoàn”. Checkout mới COD/MoMo `captureWallet`; MoMo Return chỉ status-only. VNPAY không checkout mới nhưng history lookup/manual refund giữ nguyên. Official MoMo docs/config/IPN Sandbox gate và evidence thật nằm trong `docs/STATUS.md`/T030.

### ADMIN quản trị

`/login` → ADMIN mặc định `/admin` → dashboard có lối tắt đến catalog/account/kho → `/admin/catalog/categories`, `/admin/catalog/products`, `/admin/reviews`, `/admin/accounts`, `/admin/inventory`, `/admin/shipping`, `/admin/vouchers`, `/admin/orders` → catalog, duyệt đánh giá, kho, nhóm/SKU shipping, voucher, order fulfillment và payment/refund workspaces đã triển khai một phần; locality list fail-closed, live VNPAY checkout chưa sẵn sàng vì config/HTTPS IPN merchant thiếu. Logo luôn ở `/admin`; logout về `/login`. Không có route, menu hoặc action trong AdminLayout dẫn tới Storefront.

### STAFF và truy cập sai quyền

**ĐÃ CHỐT và triển khai cho feature 004:** STAFF login mặc định về `/account` (thông tin tài khoản), không có quyền Admin/catalog. **ĐÃ CHỐT và triển khai cho feature 005:** STAFF có route kho riêng `/staff/inventory` và không được vào `/admin`; link từ account đến workspace kho và link quay lại đã được nối. STAFF có thể xem/lập/ghi sổ phiếu thường và hủy nháp của mình; ADMIN xác nhận tồn đầu kỳ, hủy mọi nháp và ghi sổ điều chỉnh/đảo. Nhân viên đăng nhập vẫn không đổi landing mặc định. Backend authorize mọi route/API.

### URL trực tiếp, reload, hết phiên và quay lại

- URL public có thể mở/reload trực tiếp; router/server fallback phải phục vụ SPA.
- **ĐÃ CHỐT:** nếu guest mở URL được bảo vệ thì login thành công trở lại đường dẫn nội bộ an toàn khi role có quyền; không nhận URL bên ngoài hoặc route trái quyền.
- Login thông thường: ADMIN `/admin`, CUSTOMER `/`, STAFF `/account`.
- Reload route được bảo vệ phải khôi phục trạng thái qua session hiện tại, không phụ thuộc state chỉ nằm trong React memory.
- Session hết hạn hoặc account disabled: xóa auth state; public pages vẫn duyệt được, protected routes yêu cầu đăng nhập lại; không lặp redirect.
- CUSTOMER/STAFF logout giữ hành vi hiện có. ADMIN logout gọi API thật; thành công clear auth memory và replace tới `/login`, thất bại hiển thị retry. Back tới trang protected sau logout phải kiểm tra quyền lại, không để lộ dữ liệu cũ.
- Role không đủ quyền: forbidden rõ ràng và link tới landing được phép; không đá qua lại giữa route theo vòng lặp.
- Nếu user đã đăng nhập mở `/login` hoặc `/register`, điều hướng theo landing route của role thay vì hiển thị form xác thực lần nữa.

## 6. Quy tắc trình bày và thành phần dùng chung

- Theo `docs/UI_GUIDELINES.md` và source tokens `client/src/styles/tokens.css`: Canvas `#F3F6F3`, Surface `#FFFFFF`, Ink `#24332E`, Forest `#24594D`, Walnut `#9B633A`, Line `#D7E0DA`; Be Vietnam Pro, sentence case, contrast AA, focus ring, reduced motion.
- Dùng Tailwind utilities trỏ vào tokens, shadcn primitives trong `client/src/components/ui/`, shared forms/status components, Lucide; không sao chép một bộ CSS/controls cho mỗi trang.
- Storefront dùng tiếng khách hàng (“Sản phẩm”, “Tài khoản”, “Đơn hàng” khi có), không dùng nhãn kỹ thuật kiểu “Sản phẩm công khai”. Admin dùng thuật ngữ công việc nhưng không hiển thị internal model names.
- Không dùng số sales/order/stock, ảnh sản phẩm giả, CTA chưa hoạt động hoặc dữ liệu seed như dữ liệu cửa hàng thật.
- Empty/loading/error/forbidden/success phải phân biệt; dữ liệu tiền/tồn và quyền đều do backend.

### Hướng thiết kế được chọn và tự rà soát

**Hướng A — showroom cửa hàng + workbench quản trị (được chọn):** nội thất thật/chất liệu sản phẩm là điểm nhấn; vùng điều hướng và chữ vẫn gọn, căn trái. Auth là shell tập trung form; Admin là sidebar/topbar và vùng làm việc rộng.

```text
CỬA HÀNG                       AUTH                 QUẢN TRỊ
┌ logo · danh mục · tìm kiếm ┐ ┌ logo ┐       ┌ sidebar ┬ topbar ┐
│ danh mục │ sản phẩm thật   │ │ form │       │ chức năng│ đường  │
│          │ ảnh + giá       │ │      │       │ đã có    │ dẫn    │
└ nội dung · footer ─────────┘ └──────┘       └──────────┴────────┘
```

**Hướng B — một shell form/card cho mọi trang (loại):** sẽ tiếp tục đặt tác vụ quản trị trong khung auth, làm cửa hàng thiếu header/danh mục và dashboard trông như dữ liệu giả. Đây là vấn đề được quan sát ở hiện trạng, không phải thiết kế đã chốt.

Rà soát theo brief/UI guidelines: giữ palette Be Vietnam Pro/tokens hiện có; storefront ưu tiên danh mục và ảnh asset được duyệt; Admin ưu tiên bảng/cây/form rõ; không dùng ảnh demo, card thống kê giả, gradients hoặc cùng một layout cho ba khu vực. Ba layout và navigation được triển khai theo feature 004; giới hạn kiểm tra được ghi trong `docs/STATUS.md`.

## 7. Lộ trình triển khai đề xuất

Các bước dưới đây là **đề xuất thứ tự**, không mở rộng yêu cầu nghiệp vụ:

1. **Hoàn tất — tách trải nghiệm và định tuyến:** feature `004-role-based-layouts` đã triển khai StorefrontLayout/AuthLayout/AdminLayout, role destinations, safe internal return, direct/reload/expiry/logout/forbidden và đã cập nhật UI guidelines; không đổi auth APIs/role permissions.
2. **Hoàn tất — tổ chức catalog hiện hữu:** danh mục/sản phẩm/editor dùng AdminLayout; duyệt công khai dùng StorefrontLayout; customer→detail→Admin→store và desktop/mobile browser paths đã kiểm tra.
3. **Hoàn tất — kho theo SKU:** feature `005-inventory-management` triển khai balance, phiếu nhập/xuất, tồn đầu kỳ, điều chỉnh/đảo và movement history với quyền Admin/Staff riêng; không tạo hoặc giải phóng checkout holds.
4. **Cart R-04 — triển khai xong:** giỏ guest/CUSTOMER, merge, kiểm tra tồn chỉ khi thêm/tăng, không giữ tồn, drawer dùng chung và `/cart` responsive. STATUS công khai giới hạn T044/T049 và ngoại lệ lịch sử; full test-first không được tuyên bố. **Checkout/order 007 — hoàn tất trong phạm vi đã chốt (59/59):** quote/review, internal order/reservation, order views/cancel/expiry, Admin fulfillment, shipping group/SKU và Decision 19 importer. Catalogue 34 tỉnh/thành đã nạp vào dev; phí và trạng thái phục vụ chưa cấu hình; public order creation chờ payment handoff.
5. **Payment R-06–R-08:** feature 008 đã có spec/checklist. MoMo sandbox; bank feed exact-match một giao dịch; mismatch/multiple/short/over cases cần ADMIN đối soát; ADMIN-only payment/refund permissions; retry cùng phương thức chỉ sau thất bại đã xác minh, unknown result chặn retry. Chưa có implementation; provider feed cụ thể là plan research dependency. Không tạo production success giả.
6. **Dashboard/reporting:** chỉ thêm metric sau khi Q-08 định nghĩa; đến lúc đó dashboard là hướng dẫn/lối tắt tới màn hình có thật.

Feature 007 **đã triển khai trong phạm vi đã chốt (59/59 tasks)**: quote/review, internal order/reservation, owner-scoped order reads/cancel/expiry, Admin fulfillment/shipping group/SKU screens and Decision 19 importer/parser. Ngoài các trial `_test`, operator đã import catalogue chính thức 34 tỉnh/thành vào dev `furniture_dev` ngày 2026-11-02; chưa cấu hình phí/trạng thái phục vụ và không import production. UI quản trị locality hiện khả dụng trong dev nhưng checkout thực tế chỉ phục vụ nơi được ADMIN cấu hình. The T048/T049 exception covers only missing historical baseline timing; no test-first history is claimed. No public order-create/payment handoff; payment/refund screens/API belong to a later feature. D-01–D-06 and D-05 fee formula unchanged.
