# Feature Specification: Giá vốn SKU và báo cáo kinh doanh

**Bổ sung R-12 ngày 15/12/2026 — file báo cáo:** ADMIN có thể tải CSV/PDF của kỳ và bộ lọc đã áp dụng từ `/admin/reports/business`, lấy lại dữ liệu từ API report chỉ-đọc. Gom toàn bộ nhóm bảng, không chỉ trang đang mở; giới hạn tối đa 500 nhóm và báo lỗi khi vượt giới hạn hoặc phân trang không nhất quán. Giữ `null` là thiếu dữ liệu, không giả thành 0, ghi nhãn giá vốn ước tính, tồn là snapshot hiện tại và tiền thu theo sự kiện riêng. Client tạo file, quyền ADMIN tiếp tục được kiểm tra ở API; không thay ledger/payment/stock.
**Điều chỉnh tiếp R-12 cùng ngày:** Một nút “Xem trước báo cáo” dựng PDF để xem trước; chỉ trong hộp thoại đã có PDF mới hiện lựa chọn tải CSV/PDF hoặc mở PDF ở tab mới để dùng lệnh In. Đổi kỳ/bộ lọc khi đang nạp phải vô hiệu bản cũ.
**Điều chỉnh UI mới nhất:** Thanh công cụ PDF nhúng cung cấp Tải/In, header dialog có `Tải CSV` và `Đóng`; thiết kế ba lựa chọn footer phía trên đã được thay.

**Bổ sung R-12 ngày 11/12/2026:** Danh sách giá vốn ADMIN xếp các SKU **đã ghi nhận tồn đầu kỳ** theo thời điểm tạo SKU mới nhất trước khi phân trang, sau khi lọc. Ghi nhận tồn/khai báo giá vốn sau này không đẩy SKU cũ lên đầu; không đưa SKU chưa ghi tồn vào trang giá vốn, không đổi thứ tự lịch sử khai báo/chứng từ.

**Owner decision 11/12/2026 — R-12:** Bỏ cả quyết định giảm trừ không nhận hàng và hoàn không nhận lại hàng (không UI/API tạo mới). Giữ model/index quyết định và sự kiện ledger lịch sử cho báo cáo, cap Return/review liên quan; giữ field/enum hoàn lịch sử chỉ-đọc. Không xóa dữ liệu hoặc thay tiền đã hoàn. Test hiện hành kiểm endpoint cũ bị đóng và lịch sử đọc đúng; các đoạn no-return ở dưới là lịch sử, không còn acceptance cần triển khai. Xem plan.md mục chốt 11/12.

**Owner decision 07/12/2026 — thay toàn bộ phân loại nguồn đơn ở 012:** bỏ form, endpoint và bộ lọc `REAL/UNCLASSIFIED`; báo cáo tính sự kiện đã ghi cho đơn không `demoOnly`/`LOCAL_SIMULATOR` và không tính receipt `demoOnly`. Bản ghi phân loại và nhãn scope event cũ giữ để audit, không dùng trong report hoặc cho phép phân loại mới. Không tự backfill các đơn thiếu SALE/COGS. Nhóm đủ/thiếu và nguồn giá vốn giữ nguyên. Những mục về phân loại nguồn đơn/`scope` bên dưới là **lịch sử đã bị thay thế**, không còn là acceptance hiện hành.

**Owner decisions 2026-11-28:** no-goods refund phải do CUSTOMER gửi yêu cầu riêng trong hạn 168 giờ inclusive từ deliveredAt; ADMIN duyệt mới phát sinh nghĩa vụ, actual refund/bằng chứng độc lập với SALES_DEDUCTION. Khi giảm/thu hồi sau khi đã hoàn, không sửa chứng từ chuyển tiền; chặn hoàn thêm vượt mục tiêu mới và đối soát phần đã hoàn dư. MoMo PAID/SHIPPING tìm lại hàng phải có biên bản ADMIN theo dòng delivered/failed và quyết định nghĩa vụ hoàn trước khi chốt trạng thái; giao một phần Order COMPLETED nhưng chỉ SALE/COGS lượng thực giao, Payment PAID giữ nguyên. Không giao được dòng nào thì Order CANCELLED lý do giao thất bại, nghĩa vụ hoàn đủ tiền đã thu (không giả đã hoàn); giao một phần do lỗi cửa hàng hoàn toàn bộ phí giao, trường hợp khác mặc định chỉ hoàn hàng chưa giao, phí điều chỉnh cần lý do. Không tự dùng `COMPLETED` toàn dòng như implementation hiện có cho ca này.

**DEFERRED (owner decision 2026-11-28 — thu hẹp phạm vi):** toàn bộ đoạn MoMo ở trên được hoãn, giữ nguyên để đối chiếu chứ không phải tiêu chí cần hoàn thành trong phạm vi hiện tại. Code/test staging `_test` hiện có được bảo toàn nhưng không nối endpoint/UI, không bật dev/provider và không tính vào nghiệm thu. Tiêu chí COD, no-return refund, giá vốn/báo cáo và regression settlement cũ vẫn có hiệu lực; xem `REVIEW.md` §10 mục 4.

**Feature ID:** `012-cost-profit-reporting` · **Ngày:** 2026-11-26 · **Trạng thái:** Đã chốt nghiệp vụ; ban đầu chủ dự án cho phép triển khai code/test, **chưa cho phép migration ghi dữ liệu hiện có** (sau phê duyệt riêng bảng/hash, T027 được phép apply 65 SKU `ESTIMATED`). **Rollout COD 28/11:** dev gate bật trên `localhost:5173`/`furniture_dev`, apply 15 index có backup/readback, API ADMIN + browser chỉ đọc xác nhận cost/report/no-return/permission; sau lượt rà cuối là **13/29**, sau apply bảng đã duyệt là **14/29**, sau rà chốt 29/11 là **22/29 trong COD development**. E2E no-return/actual refund `TEST_ONLY`, 360px/keyboard/422, native `beforeunload`, browser loss/found và late receipt đã chạy; screen reader do owner, production gate và MoMo DEFERRED tách riêng. Bảng 65 SKU `ESTIMATED` đã apply ở T027 (xem `docs/STATUS.md` mục đầu). Phiếu mua/valuation có API/editor staging `_test`; phần COD chạy thêm trên dev; audit writer/CLI/DTO và COD race nhiều dòng bổ sung 28/11, **vế MoMo DEFERRED** giữ nguyên. Xem `docs/STATUS.md` mục đầu.

**Nguồn đã chốt:** hai chỉ dẫn trực tiếp của chủ dự án 2026-11-26 (bao gồm phê duyệt sáu mục `REVIEW.md` §9 và các bổ sung sau đó), R-03/R-12; giữ R-01/R-05/R-08/R-10 và D-01–D-06. Mô hình/route là phương án kỹ thuật, không phải mã đã chạy.

**Owner decision 29/11 — supersede chốt 26/11:** bỏ hẳn nhãn `DEMO` khỏi nguồn số liệu báo cáo; scope chỉ còn `REAL` (có căn cứ do ADMIN xác nhận) và `UNCLASSIFIED`. Giá trị `DEMO` lịch sử hoặc lạ đọc fail-closed thành `UNCLASSIFIED`; URL `scope=DEMO` cũ được client chuẩn hoá sang `UNCLASSIFIED`, API trực tiếp với giá trị này bị từ chối. Đơn `demoOnly`/`LOCAL_SIMULATOR`/`ADMIN_DEMO_FIXTURE` cố định `UNCLASSIFIED`, backend chặn nâng `REAL`. Các đoạn bên dưới còn nhắc `REAL/DEMO/UNCLASSIFIED` là bản ghi thiết kế trước quyết định này.

## Hành trình/tiêu chí

### P1 — Phiếu nhập và tồn có giá vốn

STAFF tạo/sửa nháp số lượng theo quyền cũ; ADMIN nhập giá vốn từng dòng và chỉ ADMIN được ghi sổ phiếu nhập mua. STAFF không đọc giá; đổi quantity của dòng đã có giá cần ADMIN xác nhận lại, đổi SKU phải nhập lại giá. Giá bán frontend/catalog và checkout không đổi. ADMIN khai báo **tổng giá vốn** cho `onHand` hiện tại, gồm cả reserved, bằng chứng từ riêng, không sửa số lượng/tồn đầu kỳ hay hồi tố lãi. Giá thiếu là `INCOMPLETE`, khác 0 có chủ ý; giá 0 cần nguồn và lý do hợp lệ.

Nguồn của số `KNOWN` được lưu riêng là `costSource: GROUNDED | ESTIMATED`, độc lập với state `KNOWN/INCOMPLETE` và scope đơn hiện hành `REAL/UNCLASSIFIED` (trước 29/11 từng có thêm `DEMO`). `GROUNDED` (mặc định tương thích bản ghi cũ) bắt xác nhận đã gồm phiếu nhập có giá; `ESTIMATED` bắt xác nhận riêng, không được gắn với phiếu nhập có giá. Giá ước tính chỉ được nhập sau khi chủ dự án duyệt bảng đề xuất; báo cáo dùng dữ liệu này phải hiện nhãn ƯỚC TÍNH và không trình bày lãi gộp là lợi nhuận đã xác minh. `INCOMPLETE` không bao giờ mang `costSource=ESTIMATED`.

**Nghiệm thu:** phiếu nhập 2 dòng mà 1 dòng thiếu giá thì không ghi sổ một phần; STAFF gọi trực tiếp API ghi sổ/đọc giá bị từ chối hoặc được trả bản redacted; valuation không thay stock.

### P1 — Giá vốn khi xuất và doanh thu khi giao

Giá vốn bình quân gia quyền liên tục từng SKU, chốt vào từng dòng phiếu xuất/order lúc SHIPPING; giữ hàng không xuất kho, hủy trước xuất chỉ release. Giá trị hàng xuất đang giao/chờ nhận lại được theo dõi qua issue/order/return records hiện có và cost snapshot liên kết, không tạo shipment module khác. Chỉ khi COMPLETED hợp lệ mới ghi doanh thu hàng bán và giá vốn hàng bán theo snapshot xuất; MoMo PAID trước giao và COD UNPAID trước giao không phải doanh thu. Retry không ghi hai lần.

**Nghiệm thu:** xuất 1 order, giao thành công 1 lần, tiền thu và doanh thu tách riêng; lỗi transaction một dòng rollback tất cả stock/cost; đã hủy trước xuất không có COGS.

### P2 — Hàng trả, tổn thất, phiếu độc lập, hoàn tiền

Return và Refund độc lập. Hàng trả bán được chỉ nhập lại **lượng đã thực nhận bán được** theo giá vốn xuất ban đầu; hàng hỏng **đã thực nhận và mất toàn bộ giá trị** không tăng tồn: đảo COGS tương ứng và ghi tổn thất đúng một lần. Giao thất bại chờ ADMIN xác nhận hàng về; hàng thất lạc trong giao nhận cần ADMIN xác nhận lượng mất với căn cứ, không tự cộng tồn, không tự đổi tiền/order/hoàn. Mỗi dòng `đã nhận + đã xác nhận mất ≤ đã xuất`; xác nhận mất không thể giao thành công giả, tìm lại hàng cần chứng từ bù và nhận thực tế. Xuất không phục vụ bán hàng có chi phí/tổn thất riêng, không thành COGS đơn bán. Hoàn tiền không có hàng về không đổi tồn/cost; chỉ khoản được phân loại giảm trừ mới đổi doanh thu khi **quyết định chính thức có hiệu lực**. Nếu quyết định đổi, tạo event bù, không sửa/xóa lịch sử. Chứng từ POSTED bất biến; nếu có giao dịch phụ thuộc và chưa có cách phân bổ chênh lệch cost an toàn thì **chặn đảo/điều chỉnh giá trị**, không chỉ cảnh báo.

**Nghiệm thu:** trả 1/2, cả tốt/hỏng; hoàn tiền từng phần/lặp; hoàn khoản tiền đến sau hủy không trừ doanh thu; đảo phiếu đã có phụ thuộc bị chặn hoặc đi luồng bù trừ được duyệt.

### P3 — Báo cáo ADMIN

**Doanh thu hàng hóa toàn bộ** dù có dòng thiếu cost; cùng lúc báo **doanh thu của nhóm đủ giá vốn**, lãi/biên lãi gộp **chỉ nhóm đủ giá vốn**, nhóm thiếu và số đơn thiếu, giảm trừ, doanh thu thuần, COGS, tồn hiện tại, tổn thất. Không gọi lãi gộp một phần là lãi gộp toàn bộ: toàn bộ COGS/lãi/biên là `null/INCOMPLETE` nếu có dòng thiếu; nhãn subgroup rõ ràng. Khi COGS đến từ `costSource=ESTIMATED`, báo cáo trả `costSourceLineCounts`/`costProvenanceNote` và tách giá trị tồn `inventoryValueGroundedVnd`/`inventoryValueEstimatedVnd`; nhãn này không đổi scope `REAL/UNCLASSIFIED` của đơn. Phân tích kỳ theo `Asia/Ho_Chi_Minh`, sản phẩm/danh mục snapshot lúc bán/SKU, phân trang/lọc phía server. Theo yêu cầu trực tiếp 29/11, ADMIN còn xem **biểu đồ cột doanh thu thuần/lãi nhóm đủ vốn theo ngày/tháng/năm** (`chartGroupBy`, mặc định ngày, tách khỏi `groupBy` của bảng): cùng tập sự kiện đã lọc nhưng gom toàn kỳ, không cộng từ trang hiện tại, URL/reload giữ lựa chọn và không đổi tiền thu/hoàn/tồn. Tách tiền thu/hoàn khỏi doanh thu; không suy dữ liệu real/demo từ phí demo của 8 COD local.

**Nghiệm thu:** tổng các nhóm hợp lệ khớp ledger, không nhân đôi SKU trong sản phẩm/danh mục; report lọc URL/reload/Back/Forward ổn định; STAFF/CUSTOMER/guest không truy cập API/giá vốn.

## Bất biến/ngoài phạm vi

- VND số nguyên, số lượng int64; backend quyết định, kiểm tra overflow; không chuyển số VND sang floating-point để tính tiền.
- Không chỉnh giá bán/order snapshot, giá/phí checkout, payment settlement hoặc nghiệp vụ Return/Refund đã hoàn thành; không chỉnh chứng từ POSTED và không tự backfill giao dịch lịch sử.
- Không tính lợi nhuận ròng, VAT, chi phí nhà cung cấp, chi phí giao thực tế, nhiều kho hay kế toán thuế. Phí giao thu của khách và chi phí giao hàng chưa đủ dữ liệu để gọi là lợi nhuận ròng.
- DemoOnly/LOCAL_SIMULATOR/ADMIN_DEMO_FIXTURE và đơn local có giá vận chuyển demo không được gộp âm thầm vào báo cáo kinh doanh thật.
- Reservation HELD/ALLOCATED, checkout, COD, MoMo, order/payment lifecycle hiện có không bị thay đổi bởi việc thêm báo cáo/cost; không tạo giá vốn giả cho 65 SKU đang có tồn.

## Sáu quyết định đã được chủ dự án duyệt

1. ADMIN định giá toàn bộ `onHand` hiện tại, kể cả reserved; không thay lượng, không hồi tố lãi.
2. Giảm trừ có hiệu lực theo quyết định chính thức; sửa bằng sự kiện bù, không trùng với hoàn tiền thực tế.
3. Hàng trả hỏng đã thực nhận và mất toàn bộ giá trị: đảo COGS phần đó, ghi tổn thất cost gốc.
4. Ngày báo cáo `Asia/Ho_Chi_Minh`, danh mục snapshot lúc bán; giá trị tồn **hiện tại**, không phải tồn lịch sử.
5. ADMIN ghi sổ phiếu mua; STAFF nháp không giá, vẫn xuất/ghi nhận hàng trả theo quyền hiện có; receipt hàng trả là luồng riêng.
6. Giá vốn 0 có nguồn/lý do hợp lệ; không suy 0 từ missing. Phân biệt demo/simulator/real bằng nguồn có căn cứ, không suy từ phí demo.

## Quy tắc chuyển đổi trạng thái giá vốn

- `INCOMPLETE` với `onHand>0` + phiếu nhập **có giá**: giữ `INCOMPLETE` cho toàn SKU vì không thể bình quân cả phần chưa biết; lưu chứng từ giá mới để audit, không phân bổ chi phí “phần biết” tùy tiện cho lần xuất. Chỉ ADMIN định giá **toàn bộ stock còn lại** tại thời điểm cutover (gồm phần đã mua mới vẫn đang tồn) mới chuyển `KNOWN`, không cộng giá mua đã biết thêm lần nữa.
- Xuất khi `INCOMPLETE`: giữ hoạt động kho/đơn, snapshot giá vốn của dòng xuất là `null/INCOMPLETE` cố định; không hồi tố. Nếu stock về **0**, sau khi đối chiếu mọi stock movement trong transaction, reset cost balance thành `KNOWN`, `cost=0` cho **tồn hiện hành rỗng**; không làm cho snapshot xuất cũ thành known. Phiếu mua có giá sau đó tạo stock `KNOWN`.
- Hàng lịch sử có cost snapshot thiếu nhận về: nếu stock hiện `KNOWN` (kể cả 0) → chuyển `INCOMPLETE` vì đã trộn hàng giá không biết; nếu đang `INCOMPLETE` vẫn giữ. Chỉ lượng đã nhận bán lại được cộng stock; hỏng giữ loss amount `null` chứ không giả 0. ADMIN có thể định giá toàn bộ stock hiện tại sau đó, không chữa cost order lịch sử.
- Nếu chỉ còn 0 trong kho nhưng có hàng **đã xuất chưa nhận/chưa giao** mang snapshot cost thiếu, cost balance kho vẫn `KNOWN(0,0)`; read model riêng của hàng đang giao/chờ về phải `INCOMPLETE`. Nếu hàng đó quay lại, áp quy tắc trên. Reservation không có cost delta và không làm thay state.

Chi tiết invariant và ma trận chuyển ở [data-model.md](data-model.md); các đường ghi stock/cost cần cùng transaction. Phân loại scope báo cáo hiện hành `REAL`/`UNCLASSIFIED`: `DEMO` lịch sử và record cũ không đủ căn cứ nằm ở `UNCLASSIFIED` đến khi có quyết định có audit, fixture/simulator cố định `UNCLASSIFIED/fixed`, không suy từ rate demo hay `demoOnly=false`.

**Trạng thái:** xem [tasks.md](tasks.md) và [quickstart.md](quickstart.md) để phân biệt mã chuẩn bị với runtime đã bật; không tự chạy migration khi chưa có chấp thuận riêng.
