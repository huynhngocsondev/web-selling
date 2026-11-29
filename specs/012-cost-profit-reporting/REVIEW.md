# Hồ sơ tổng hợp để duyệt — Quản lý giá vốn và báo cáo kinh doanh

**Feature:** 012 · **Ngày:** 2026-11-26 · **Trạng thái:** sáu quyết định đã được chủ dự án duyệt; ban đầu đã có mã chuẩn bị/test-only, **chưa cho phép migration ghi dữ liệu hiện có** (sau có phê duyệt riêng bảng/hash cho phép apply T027). Theo dõi kết quả thật tại `docs/STATUS.md`.

**Cập nhật rollout COD 28/11:** chủ dự án cho phép dev gate trên `localhost:5173`/`furniture_dev`; đã apply 15 index COD có backup EJSON + SHA-256 + readback + manifest ngoài Git (checksum `64972547…cb502`, sau apply `missing=[]`/`conflicts=[]`/`presentCount=25`, không rollback), **không migration/gán giá 65 SKU tại mốc index**. API ADMIN chỉ đọc và browser thật xác nhận menu “Giá vốn”/“Báo cáo kinh doanh”, panel no-return trên đơn `COMPLETED` (GET requests 200, không tạo request/chuyển tiền), permission 403/401 và fail-closed 409 trên đơn `CONFIRMED`. Sau lượt rà cuối 28/11 (audit writer/CLI/seed/DTO và guard/phiên/quyền/race, COD race nhiều dòng, index readiness) tổng là **13/29**. Trên code cuối đã chạy 422/device emulation 360px/keyboard/reduced-motion và E2E no-return/return→kho→refund `TEST_ONLY`→report; native `beforeunload` riêng đã kiểm 29/11; screen reader do owner, production gate tách riêng; migration/gán giá 65 SKU đã được duyệt/apply riêng ở T027. Lượt cuối 28/11 đã chuẩn bị bảng 65 SKU (0 nguồn/65 ước tính, hash `91e0d6ac…f79fb`, dry-run `rows=65`/`staleRows=[]`); khi đó **chờ phê duyệt, chưa apply**, sau đó chủ dự án duyệt và T027 apply **65/65 dòng** có backup/dry-run/readback/idempotency (tổng sau apply là **14/29**, sau rà chốt 29/11 là **22/29 trong COD development**). Thêm `costSource`, nối guard và sửa lỗi cộng tổng dòng mua (`400 + 2×125 = 650`); chạy lại unit **232/232 + 49/49**, inventory 12/12, focused 31/31, full checkout **258 ca (255 pass/0 fail/3 skip)**, typecheck/build PASS. **MoMo per-line/found-goods vẫn DEFERRED** (§10 mục 4) — rollout COD không áp dụng cho vế đó. Chi tiết tại `docs/STATUS.md` mục đầu.

**Nguồn:** chỉ dẫn trực tiếp của chủ dự án 2026-11-26; R-03/R-12, đồng thời giữ R-01/R-05/R-08/R-10 và D-01–D-06.

> Bản đọc một mạch sau phê duyệt sáu nhóm ở mục 9 và yêu cầu bổ sung 2026-11-26. **ĐÃ CHỐT** là nghiệp vụ chủ dự án xác nhận; model/route/công thức phân bổ chi tiết là thiết kế kỹ thuật. Tại thời điểm duyệt ban đầu các route/model/màn hình nêu dưới đây **chưa tồn tại**; phần lớn đã có mã staging `_test` và (rollout 28/11) một phần COD trên dev — xem `docs/STATUS.md` và mục cập nhật ở trên. Không chạy công cụ Spec Kit hoặc sinh dữ liệu giá vốn tự động.

**Owner decision 29/11 — supersede thiết kế `REAL/DEMO/UNCLASSIFIED` chốt 26/11:** bỏ hẳn `DEMO` khỏi nguồn số liệu báo cáo. Chỉ còn `REAL`/`UNCLASSIFIED`; record `DEMO` cũ và giá trị lạ đọc fail-closed thành `UNCLASSIFIED`, URL `scope=DEMO` cũ rơi về `UNCLASSIFIED`; form/API chỉ nhận `REAL` khi nâng cấp có căn cứ, đơn mô phỏng (`demoOnly`/`LOCAL_SIMULATOR`/`ADMIN_DEMO_FIXTURE`) cố định `UNCLASSIFIED` và chặn nâng `REAL`. Các đoạn §1–§9 bên dưới còn ghi ba scope hoặc `DEMO/fixed` là bản ghi trước quyết định; mã/API/UI hiện hành theo hai scope, xem `docs/STATUS.md` mục đầu.

## 1. Kết quả mong muốn — ĐÃ CHỐT

- Tính giá vốn bằng **bình quân gia quyền liên tục theo SKU**; có đơn giá nhập trên từng dòng phiếu nhập. Chỉ ADMIN xem, nhập, điều chỉnh giá vốn và ghi sổ phiếu nhập có giá. STAFF tạo nháp/số lượng và thực hiện các nghiệp vụ kho khác trong quyền hiện có.
- ADMIN khai báo giá vốn cho tồn đầu kỳ **mà không sửa số lượng**. Dữ liệu thiếu giá vốn phải được báo thiếu, không mặc định bằng 0.
- Chốt giá vốn **lúc xuất kho**; ghi nhận doanh thu và giá vốn hàng bán **lúc giao thành công**. Tách doanh thu, tiền đã thu, tiền hoàn và giá vốn. Không đổi giá bán, tính tiền hoặc checkout.
- Hủy trước xuất giải phóng giữ hàng; giao thất bại chờ xác nhận hàng thực về, không tự cộng tồn. Return khác Refund; trả toàn bộ/một phần. Hàng trả tốt nhập lại theo giá vốn xuất gốc; hàng hỏng không tăng tồn có thể bán và ghi tổn thất. Hoàn tiền không trả hàng không đổi tồn/cost, chỉ giảm doanh thu khi được phân loại là giảm trừ. Xuất không bán hàng ghi riêng. Chứng từ đã ghi sổ không sửa trực tiếp; sửa sai cần lịch sử và kiểm soát phụ thuộc.
- Báo cáo ADMIN theo thời gian, sản phẩm, danh mục, SKU: doanh thu hàng hóa, giảm trừ, doanh thu thuần, giá vốn hàng bán, lãi gộp, biên lãi gộp, giá trị tồn, tổn thất và đơn thiếu giá vốn. Lọc, tìm kiếm, phân trang theo chuẩn hiện có.
- **Không làm** lợi nhuận ròng, kế toán chuyên sâu hoặc tự tính lại dữ liệu lịch sử; không tự thay đổi nghiệp vụ đã hoàn thành.
- Ngày báo cáo theo **Asia/Ho_Chi_Minh**; danh mục snapshot lúc bán, giá trị tồn **hiện tại** (không báo cáo tồn lịch sử). Giá vốn 0 được chấp nhận khi có nguồn/lý do hợp lệ; dữ liệu thiếu không phải 0. Ghi giảm trừ lúc quyết định chính thức có hiệu lực, sửa quyết định bằng sự kiện bù; hàng hỏng đã nhận mất toàn bộ giá trị thì đảo COGS tương ứng và ghi loss cost gốc.
- Theo dõi hàng xuất còn đang giao/chờ nhận lại từ issue/order/return hiện có; thất lạc do ADMIN xác nhận có căn cứ, không tự cộng/trừ stock hoặc đổi tiền. Báo cáo đồng thời doanh thu toàn bộ, nhóm đủ giá vốn, lãi gộp nhóm đủ giá vốn và nhóm thiếu; không trình bày lãi một phần là lãi toàn bộ. Giữ Reservation/HELD/ALLOCATED, checkout, COD/MoMo, order/payment hiện có; **không tạo giá vốn giả cho 65 SKU có tồn**.

## 2. Khảo sát source và database — ĐÃ KIỂM TRA, CHỈ ĐỌC

| Luồng | Tận dụng | Xung đột/việc phải bổ sung |
|---|---|---|
| `server/src/inventory/inventory-service.ts`, `models/InventoryReceipt.ts`, `InventoryBalance.ts`, `InventoryMovement.ts` | Nháp/ghi sổ, kiểm tra số lượng, transaction, replay, số dư thực/giữ và movement | Không có giá. STAFF hiện **có thể tự ghi sổ phiếu nhập** và xem phiếu đã ghi; phải đổi quyền backend và ẩn giá tại API STAFF, không chỉ ẩn nút. `RECEIPT` còn được dùng cho hàng trả, không đồng nghĩa mua hàng. |
| `inventory-service.ts` (issue/adjustment/reversal), `models/InventoryIssue.ts`, `InventoryAdjustment.ts` | Phiếu xuất độc lập, kiểm kê, đảo phiếu và lịch sử | Chưa phân loại xuất không bán hàng/giá trị tổn thất; tăng/giảm/đảo phiếu hiện kiểm tra số lượng nhưng chưa kiểm soát phụ thuộc giá vốn. |
| `orders/order-service.ts`, `order-reservation-release.ts`, `order-fulfillment-service.ts` | Giữ hàng không giảm tồn thực; hủy giải phóng một lần; SHIPPING tạo phiếu xuất cả đơn nguyên tử | Chưa lưu giá vốn xuất cho từng dòng. **Không** ghi giá vốn bán khi mới giữ hàng hoặc mới SHIPPING. |
| `orders/order-admin-service.ts`, `models/Order.ts`, `Payment.ts` | COMPLETED ghi `deliveredAt`; COD ghi PAID/thu tiền cùng transaction; giá bán trên order có snapshot | MoMo có thể PAID trước giao; PAID **không** tự tạo doanh thu. Ghi doanh thu và COGS một lần khi COMPLETED hợp lệ. |
| `orders/return-request-service.ts`, `payments/return-refund-service.ts`, `orders/order-financial-summary.ts` | Return theo dòng/số lượng; obligation theo hàng/phí; event hoàn thực tế và chống ghi trùng | Nghĩa vụ hoàn, hoàn tiền thực tế và hàng về xảy ra ở thời điểm khác nhau. `RefundCase` còn chứa tiền muộn hoặc khoản dư: không mặc định là giảm trừ doanh thu. |
| `inventory/return-receipt-service.ts`, `return-handling-service.ts`, `failed-delivery-return-service.ts` | Chỉ lượng bán lại được mới nhập tồn; hàng hỏng không nhập; giao thất bại nhận thực tế theo đợt | Receipt hàng trả phải lấy **giá vốn xuất gốc**, không bắt STAFF nhập giá mua. Cần chống đếm tổn thất và giá vốn hai lần. |
| `client/src/inventory/InventoryReceiptEditorPage.tsx`, `client/src/App.tsx`, `layouts/admin-navigation.ts`, `pages/AdminDashboardPage.tsx` | Form chung ADMIN/STAFF, route/guard, sidebar, search/paging | Tại thời điểm rà soát ban đầu STAFF thấy nút post và dashboard chỉ là lối tắt; sau này editor đã tách duyệt giá ADMIN, API/route báo cáo có trên `_test`; dashboard cố ý không render link 012 khi gate dev/production đóng, **đến rollout 28/11 mới thêm link “Giá vốn”/“Báo cáo kinh doanh” trên dev** (production vẫn đóng). |

Đã đối chiếu spec 005/007/008, contracts và blueprint/UI liên quan; các CLI seed, integration tests cũ, legacy refund/demo fixtures phải được cập nhật/kiểm tra khi triển khai. Đây là rà soát **các phần liên quan**, không khẳng định đã đọc từng file trong toàn repo.

**Database `furniture_dev` tại thời điểm khảo sát 26/11 (read-only, không in thông tin riêng tư):** 71 SKU/71 balance; 65 SKU có tồn > 0. Có 11 phiếu nhập/tồn đầu kỳ (6 phiếu nhập POSTED, 4 tồn đầu kỳ POSTED, 1 nháp); **không phiếu nào có đơn giá vốn**. Có 8 phiếu xuất (6 đã ghi sổ), 6 điều chỉnh (4 đã ghi sổ), 123 movement, 9 đơn (8 CONFIRMED, 1 COMPLETED), 9 payment (8 UNPAID, 1 PAID), 1 yêu cầu trả/ghi nhận hàng trả/nghĩa vụ hoàn. Đơn COMPLETED có phiếu xuất, COD PAID và Return/Refund hoàn tất **nhưng không có giá vốn gốc**, không thể tính lãi lịch sử. Dữ liệu local đã phát sinh thêm so với STATUS ngày 25/11; không suy đoán nguyên nhân.

**Rủi ro cụ thể:** không sửa phiếu POSTED cũ; có giao dịch cost phụ thuộc thì chặn đảo/điều chỉnh chưa có thuật toán an toàn; không lộ cost qua receipt/movement STAFF; không suy doanh thu từ PAID hoặc giảm trừ từ mọi refund; kiểm tra mọi đường ghi `onHand`. Tám COD local có phí demo nhưng `demoOnly=false`, nên lọc theo cờ `demoOnly` đơn thuần **không đủ**.

## 3. Đặc tả hành vi và tiêu chí hoàn thành — ĐÃ CHỐT + ĐỀ XUẤT CHI TIẾT

### P1. Tồn và phiếu nhập có giá

STAFF lập/sửa nháp số lượng và ghi chú; ADMIN bổ sung đơn giá từng dòng và ghi sổ. STAFF sửa **quantity** của dòng có giá khiến giá cần ADMIN xác nhận lại; đổi **SKU** buộc nhập giá mới. Nháp không đổi stock/cost; ghi sổ phải nguyên tử toàn phiếu. ADMIN khai báo **tổng vốn cho toàn bộ `onHand` hiện tại**, kể cả reserved và các lô mua có giá đang nằm trong kho, bằng chứng từ riêng; không nhập thêm hàng, không sửa opening voucher hoặc lịch sử. Giá chưa biết là `INCOMPLETE`; giá 0 chỉ khi có nguồn/lý do hợp lệ.

### P1. Xuất kho, giao thành công, nhận tiền

Giữ hàng không thay đổi giá trị tồn; hủy trước xuất chỉ giải phóng giữ. SHIPPING ghi giá vốn phân bổ cho từng dòng xuất, nhưng chưa tạo doanh thu/COGS bán; hàng đang giao/chờ nhận được chiếu từ **phiếu xuất + trạng thái đơn + chứng từ hàng về + loss events**, không lập module shipment mới. COMPLETED hợp lệ ghi **một lần** doanh thu hàng và giá vốn đã chốt. COD thu đủ tiền cùng bước COMPLETED như hiện tại; MoMo có thể đã PAID từ trước nhưng trước giao chưa ghi doanh thu. Retry không ghi trùng.

### P2. Ngoại lệ

Hàng trả tốt chỉ nhập lượng **thực nhận** theo giá vốn lần xuất gốc; hàng hỏng **đã nhận mất toàn bộ giá trị** không tăng tồn, đảo COGS phần hàng đó rồi ghi loss cùng cost gốc, không nhân chi phí. Giao thất bại không tự nhập/tự bán; ADMIN xác nhận hàng thất lạc có số lượng/căn cứ; `nhận về + xác nhận mất ≤ đã xuất`. Xác nhận mất không giảm stock lần hai, không tự đổi order/payment/refund; tìm lại hàng cần event bù rồi receipt thực tế. Phiếu xuất độc lập không thành COGS bán. Hoàn tiền không hàng về không đổi stock/cost; chỉ loại giảm trừ mới trừ doanh thu **khi quyết định chính thức có hiệu lực**; sửa quyết định bằng event bù. Khoản tiền muộn/dư không mặc nhiên giảm sale. Phiếu POSTED giữ nguyên; nếu đã có giao dịch cost phụ thuộc mà chưa có cách phân bổ chênh lệch an toàn thì **chặn đảo/điều chỉnh**, không post bù phỏng đoán.

### P3. Báo cáo

Hiển thị song song: **doanh thu hàng hóa toàn bộ**, giảm trừ/thuần, **doanh thu nhóm đủ giá vốn** và **lãi/biên lãi gộp CHỈ nhóm đủ giá vốn**, nhóm thiếu cost (doanh thu liên quan/số đơn), tổn thất và giá trị tồn hiện tại; tiền đã thu/đã hoàn riêng. Nếu có cost hoặc giảm trừ không phân bổ được: **lãi/biên gộp toàn bộ = chưa đủ dữ liệu**, không lấy kết quả nhóm đủ giá vốn thay tổng. Dữ liệu scope hiện hành `REAL/UNCLASSIFIED` (trước 29/11 từng có `DEMO`); không suy nguồn 8 COD theo phí demo. Report theo ngày Asia/Ho_Chi_Minh, product/category snapshot/SKU, backend lọc/count/page. Phí giao thu không trộn vào lãi gộp hàng hóa; không gọi đây là lợi nhuận ròng.

**Bất biến:** VND dùng số nguyên, backend kiểm tra số tiền/tràn số/quyền; không tin giá từ frontend để bán; không đổi checkout, settlement, refund đã hoàn thành, thời hạn thanh toán hay chứng từ POSTED. `ADMIN_DEMO_FIXTURE`, `LOCAL_SIMULATOR` và dữ liệu local có phí demo không được gộp âm thầm với số kinh doanh thật.

## 4. Kế hoạch sau khi được yêu cầu triển khai — ĐỀ XUẤT

1. Sáu quyết định mục 9 **đã duyệt**; rà lại thiết kế/tasks, baseline read-only, kiểm tra tài liệu thư viện. Trước bất kỳ DB write nào sau khi bạn **yêu cầu triển khai**: test trên `_test`, preflight, backup và dry-run; **không** tự tạo vốn cho 65 SKU.
2. Cost balance/ledger `KNOWN/INCOMPLETE`, declaration ADMIN cho **toàn bộ stock còn lại**, CAS/version/idempotency. Receipt có giá vào SKU chưa định giá vẫn INCOMPLETE; xuất hết kho về KNOWN(0,0), lô mới sau đó KNOWN; nhận lại hàng cost unknown làm kho INCOMPLETE. Issue lịch sử không hồi tố.
3. Giá mua dòng phiếu, ADMIN duyệt lại giá sau STAFF đổi quantity, nhập lại sau đổi SKU; giá 0 có nguồn/lý do. STAFF không đọc/ghi cost và không post phiếu mua; receipt hàng trả auto riêng. Cập nhật CLI/test cũ đồng bộ.
4. Mọi đường ghi `onHand` đồng commit cost event hoặc trạng thái thiếu; nhập/xuất/điều chỉnh/đảo/return/failed delivery. Không sửa Reservation HELD/ALLOCATED hay checkout. Chặn reversal/adjustment có downstream dependency nếu chưa có công thức bù an toàn; không sửa POSTED.
5. Issue SHIPPING chốt cost, read model giá trị chờ giao/chờ nhận từ issue+order+return/loss records. Xác nhận mất do ADMIN có bằng chứng, quantity cap và race guard; mất không trừ stock lần nữa/không đổi tiền. COMPLETED ghi SALE/COGS một lần theo issue, COD collection nguyên tử như cũ; MoMo PAID trước giao không tự sale.
6. Event giảm trừ tại **ngày quyết định có hiệu lực**; sửa/thu hồi bằng event bù; refund actual tách riêng. Hàng trả tốt theo cost gốc, hỏng đã thực nhận mất giá trị thì đảo COGS + ghi loss, hàng chưa về không tự xử lý. Hàng thất lạc tìm lại phải bù loss rồi nhập thực tế.
7. Report all revenue + known subgroup revenue/gross/margin + missing subgroup, all gross `null` nếu thiếu; scope hiện hành REAL/UNCLASSIFIED (trước 29/11 có thêm DEMO), ngày Asia/Ho_Chi_Minh, category snapshot. UI ADMIN, field/error/role, filter/page URL; test unit/integration/browser trên môi trường guard.

**Công thức số nguyên đề xuất:** Với SKU đã biết giá trị, trạng thái `(onHand, remainingCostVnd)`. Nhập `q` chiếc với giá `p`/chiếc: giá trị mới `remainingCost + q×p`. Xuất `x`: cost phân bổ `floor(remainingCost×x/onHand)` VND; nếu xuất hết thì lấy **toàn bộ số dư** để không mất đồng lẻ. Ghi theo thứ tự ổn định khi phiếu có nhiều dòng cùng SKU; cập nhật cost/stock trong cùng transaction và kiểm tra version. Không làm tròn giá bình quân trước khi nhân.

Phân nhóm **theo từng dòng bán** issue cost known/missing: `doanh thu toàn bộ = doanh thu nhóm đủ giá vốn + doanh thu nhóm thiếu giá vốn`; giảm trừ gắn được vào dòng tương ứng, phần không gán item tách **“Chưa phân bổ”** chứ không đẩy sang nhóm đủ. `lãi gộp nhóm đủ = doanh thu thuần nhóm đủ − COGS ròng nhóm đủ`; biên của nhóm này chỉ có khi mẫu số > 0. **Lãi gộp toàn bộ = null** nếu có cost hoặc giảm trừ thiếu gán. Tổn thất riêng, không trừ hai lần qua cả COGS/loss; refund tiền thực không phải tự động giảm trừ. Giảm trừ kỳ sau có thể làm lãi một kỳ âm; tổng từ ledger, không cộng từng trang.

**Ma trận giá vốn khi stock thiếu giá:** INCOMPLETE + nhập có giá → INCOMPLETE; xuất trong giai đoạn đó → issue cost `null` cố định; stock về **0** → KNOWN(0,0) cho **hàng trong kho**, issue ngoài kho vẫn unknown; nhập lô mới có giá → KNOWN; hàng trả cũ giá gốc thiếu và sellable → INCOMPLETE dù trước KNOWN; ADMIN định giá toàn bộ onHand (gồm reserved và lô mua mới còn trong kho) → KNOWN, không tính hai lần hoặc hồi tố issue cũ. Hàng hỏng lịch sử unknown ghi loss amount `null`, không là 0. Xem bảng đầy đủ ở `data-model.md`.

Không rollback triển khai bằng cách xóa/reset các ledger, order hay stock đã commit; nếu không an toàn, tạm dừng báo cáo mới và xử lý bằng chứng từ bù theo phương án đã duyệt.

## 5. Mô hình dữ liệu — ĐỀ XUẤT, CHƯA CÓ SCHEMA

| Bản ghi | Dữ liệu/quan hệ chính | Quy tắc |
|---|---|---|
| `InventoryReceipt.lines` mở rộng | `unitCostVnd?`, `costOrigin=PURCHASE`, căn cứ giá 0, `priceApproval` gắn quantity/SKU/version | ADMIN duyệt giá gắn quantity mới sau STAFF sửa; đổi SKU buộc nhập lại; legacy POSTED giữ nguyên. Receipt hàng trả không giả PURCHASE. |
| `InventoryCostBalance` | SKU, `costState`, `onHandCostVnd:null|string` (lưu int64), onHand snapshot, version | Một bản ghi/SKU. KNOWN phải khớp stock onHand; INCOMPLETE giá trị tổng `null` kể cả có lô mới giá đã biết, không public/STAFF. |
| `CostValuationDeclaration` | SKU, `onHand/reserved` snapshot, **tổng vốn toàn bộ** onHand, actor/source/reason/time/key | ADMIN định giá tồn hiện hành dưới CAS, không đổi lượng hay cộng lại phiếu mua đã biết. Một lần mỗi giai đoạn thiếu; nếu có downstream cost chưa phân bổ được thì chặn sửa. |
| `InventoryCostEvent` | `sourceType/id/lineId`, SKU, delta lượng/giá trị, trạng thái đủ/thiếu, ngày hiệu lực, cost sau | Append-only; unique theo nguồn + loại event + dòng. Cùng transaction với movement tương ứng. `null` không được tính như 0. |
| `IssuedLineCostSnapshot` | issue line/order item, số lượng, cost gốc hoặc `null`, status | Unique dòng xuất; giá trị đang giao/chờ nhận **chiếu từ issue + order + receipt + loss**; không tạo `InTransitStock` mới. |
| `BusinessEvent` | SALE, SALES_DEDUCTION, DEDUCTION_COMPENSATION, COGS, COGS_REVERSAL, DAMAGE_LOSS, DELIVERY_LOSS, LOSS_COMPENSATION, NON_SALE_ISSUE; source/line/actor/effectiveAt/costState | Unique source+kind+line, event bù tham chiếu event gốc; loss trước giao không đổi stock lần hai, cap lượng theo issue; snapshot category lúc bán. |
| `ReportScopeClassification` | order/source, `REAL`/`UNCLASSIFIED` (26/11 từng có `DEMO`), bằng chứng, actor/reason/time/supersedes | Từ 29/11 simulator/fixture cố định `UNCLASSIFIED/fixed` và chặn nâng `REAL`; lịch sử COD mơ hồ/`DEMO` cũ `UNCLASSIFIED` đến khi ADMIN ghi phân loại có audit, không đổi payment/order. |

Giữ nguyên `Variant.priceVnd` là **giá bán**, `Order.items.unitPriceVnd/lineTotalVnd` và phí là snapshot bán. Payment/PaymentEvent chỉ phản ánh tiền; ReturnRefundObligation phản ánh nghĩa vụ; không thay bằng cost entity.

**Lịch sử và hàng trả nhiều đợt:** Issue trước cutover thiếu cost vẫn thiếu sau khi định giá stock còn lại. Phần cost hàng trả/mất tính **chênh lệch phân bổ lũy kế** theo order item (số nguyên); tổng phân bổ không vượt issue cost, đợt cuối lấy phần dư. Hàng tốt nhập theo cost gốc; hỏng đã nhận đảo COGS + loss, hàng mất trước giao chuyển giá trị đang giao sang loss, **không** trừ kho lần hai. Cost gốc unknown → loss `null`; category history không snapshot → “chưa xác định”.

## 6. API contract — ĐỀ XUẤT, CHƯA CÓ ENDPOINT

Tất cả API mới dùng auth session, CSRF cho ghi, lỗi `{error:{code,message}}`, tiền/số lượng JSON dạng string thập phân, backend kiểm quyền. Không thêm cost vào `/api/catalog/**`, checkout hoặc Customer order DTO.

### Phiếu nhập hiện có

- STAFF `POST/PATCH /api/staff/inventory/receipts`: tạo/sửa draft SKU/số lượng/note, **từ chối `unitCostVnd`**; đọc phiếu đã post dưới dạng **không có cost**, kể cả nested fields. `POST /api/staff/inventory/receipts/:id/post` đối với phiếu mua sau cutover trả **403**. STAFF vẫn dùng các thao tác kho khác đã được cấp.
- ADMIN `POST/PATCH /api/admin/inventory/receipts`: sửa draft, điền đơn giá từng dòng, lấy version; `GET` list/detail trả `unitCostVnd: string|null` (`null` chưa có giá, số 0 chỉ khi đã khai báo hợp lệ). `POST /api/admin/inventory/receipts/:id/post`: thiếu giá/số sai/overflow bị từ chối, ghi stock + cost + movement + voucher **một transaction**. Post lặp trả cùng kết quả.
- Draft STAFF được ADMIN định giá: sửa note không hủy giá; sửa **quantity** đặt `priceApproval=STALE`, ADMIN phải duyệt lại trước post; đổi **SKU** xóa giá/approval của dòng đó, ADMIN nhập lại. STAFF không nhìn thấy giá nhưng API giữ audit; stale version 409.
- Phiếu nhập hàng trả/giao thất bại tự động qua service riêng, không dùng API mua hàng và không yêu cầu STAFF tự nhập giá xuất gốc.

### ADMIN định giá tồn

- `GET /api/admin/inventory/cost-balances?q=&state=&page=&limit=`: danh sách theo SKU, `onHand`, `reserved`, trạng thái, `onHandCostVnd:null|string`, version.
- `POST /api/admin/inventory/cost-valuations`: `{variantId,expectedOnHand,expectedReserved,expectedVersion,totalCostVnd,reason,sourceNote,idempotencyKey,confirmIncludesPricedReceipts:true}`; tổng gồm toàn stock hiện tại, stale/nguồn trùng → 409; replay cùng payload → cùng kết quả, khác → 409. **Không sửa `onHand/reserved`**, không tự sinh phiếu cho 65 SKU.
- `GET /api/admin/inventory/cost-valuations?variantId=&page=&limit=`: audit chứng từ; không PATCH/DELETE chứng từ đã ghi.

### ADMIN báo cáo

- `GET /api/admin/reports/business?from=YYYY-MM-DD&to=...&groupBy=day|product|category|sku&q=&categoryId=&productId=&scope=REAL|UNCLASSIFIED&page=1&limit=10|20|50`: ngày inclusive Asia/Ho_Chi_Minh, scope REAL mặc định và công bố số đơn UNCLASSIFIED bị bỏ ra; filter trước group/count/page, sorting ổn định. `scope=DEMO` bị từ chối `400 INVENTORY_INPUT_INVALID`; URL browser cũ được client đọc thành `UNCLASSIFIED`. Tổng không lấy từ một trang.
- Response `summary` + `items`: **allGoodsRevenueVnd/allDeductionsVnd/allNetRevenueVnd**; **knownCostGoodsRevenueVnd/knownCostNetRevenueVnd/knownCostCogsVnd/knownCostGrossProfitVnd/knownCostGrossMarginPercent**; **missingCostGoodsRevenueVnd/missingCostOrderCount/unattributedDeductionVnd**; `allCogsVnd/allGrossProfitVnd/allGrossMarginPercent` **null/INCOMPLETE khi thiếu**, `lossVnd`, `timezone`, `scope`, `unclassifiedOrderCount`, `page/pageSize/totalItems/totalPages`. `inventoryValueNowVnd/inventoryValueAsOf/inventoryMissingCostSkuCount` chỉ trong **summary**, không lặp trên từng nhóm doanh thu theo kỳ. Không trình bày lãi nhóm known dưới tên lãi toàn bộ.
- `GET /api/admin/reports/business/missing-cost?...`: danh sách đơn/dòng còn thiếu cost, nguyên nhân và đường dẫn đối chiếu, phân trang. `inventoryValueVnd` ở report này là **giá trị tồn tại lúc truy vấn**, không phải giá trị tồn quá khứ theo khoảng ngày; muốn historical stock value cần nguồn/snapshot và contract khác.
- `GET /api/admin/inventory/in-transit?...`: đọc projection qty/cost còn đang giao/chờ nhận từ issue/order/receipt/loss, không phải shipment mới; STAFF không đọc giá trị.
- `POST /api/admin/orders/:orderId/delivery-losses`: ADMIN + CSRF + issue POSTED + order/qty fence, căn cứ và idempotency key; loss chỉ cho lượng chưa giao/chưa nhận, không đổi stock/payment/status, không cho COMPLETED nếu còn loss. Hàng tìm lại cần event bù loss và xác nhận nhận thực tế trước khi nhập. Với MoMo không tự hủy/hoàn.
- `POST /api/admin/reports/scope-classifications`: ADMIN + bằng chứng/actor/idempotency để phân loại record mơ hồ, không nâng simulator/fixture thành REAL; giữ order/payment nguyên. Giảm trừ lưu decision/version/effectiveAt; nếu quyết định đổi, `DEDUCTION_COMPENSATION` linked event gốc, không xóa/sửa.
- Mã lỗi: 401 chưa đăng nhập; 403 sai vai trò/CSRF; 400 filter/amount/evidence sai; 404 không tồn tại; 409 chứng từ/stock/version/phụ thuộc/replay/loss-vs-return conflict; 503 DB/index không sẵn sàng. Không sửa catalog/checkout/payment DTO, amount due, reservation hay provider.

## 7. UI flow — ĐỀ XUẤT, CHƯA CÓ MÀN HÌNH

| Vai trò / điểm vào | Đi tiếp và hành động |
|---|---|
| ADMIN: `/admin` | Khi chức năng thực sự có, sidebar/dashboard dẫn `/admin/reports/business`; lọc kỳ/group/scope, xem **doanh thu toàn bộ** cạnh **lãi chỉ nhóm đủ giá vốn** và nhóm thiếu; không đặt metric giả lên dashboard hiện tại. |
| ADMIN: `/admin/inventory` | Mở `/admin/inventory/costs` → SKU → khai báo giá vốn cho `onHand` hiện tại, ghi nguồn/lý do, xác nhận; lỗi tồn/version đổi thì tải lại, không mất draft. Không thay đổi lượng ở form này. |
| ADMIN: `/admin/inventory/receipts/:id` | Nhận nháp STAFF/ADMIN; nhập đơn giá/căn cứ giá 0, duyệt lại khi STAFF đổi quantity, nhập lại khi đổi SKU; xem thành tiền tham khảo rồi post; phiếu đã ghi chỉ đọc. |
| ADMIN: `/admin/inventory/in-transit` + `/admin/orders/:id` | Xem hàng đã xuất còn chờ giao/chờ về và cost snapshot; nếu có căn cứ, xác nhận thất lạc với quantity/reason/reference và xem loss/compensation; không tạo workspace shipment độc lập. |
| STAFF: `/staff/inventory/receipts/new` hoặc `:id` | Nhập SKU/số lượng/note, lưu nháp và thấy “Chờ quản trị viên bổ sung/xác nhận giá vốn và ghi sổ”; không có giá/thành tiền/giá trị tồn trong UI hoặc API, kể cả history. Issue và return handling còn theo quyền hiện có. |
| CUSTOMER/guest | Không có route hoặc dữ liệu cost; storefront/checkout/order hiện hành không đổi. |

Trang báo cáo dùng AdminLayout, token/shadcn/Tailwind 4/Lucide/shared components; tách “Doanh thu toàn bộ”, “Nhóm đủ giá vốn: doanh thu/lãi gộp/biên” và “Nhóm thiếu giá vốn: doanh thu/số đơn”. Khi thiếu, **“Lãi gộp toàn bộ: Chưa đủ dữ liệu”**, không đặt lãi known ở vị trí tổng. Tách “Đã thu”, “Đã hoàn”, **“Toàn kho hiện tại, không lọc theo kỳ/nguồn order”** kèm thời điểm và số SKU thiếu, “Hàng đã xuất chờ nhận”, “Tổn thất”; bucket “Chưa phân bổ” cho giảm trừ thiếu line. Scope hiện hành `REAL`/`UNCLASSIFIED` chỉ lọc order/event có căn cứ, không suy theo phí demo hoặc giả phân loại tồn hiện tại; không còn option `DEMO`, URL cũ rơi về `UNCLASSIFIED`. Form lọc chỉ apply khi bấm Tìm kiếm/Enter ô tìm; URL giữ applied state, paging/Back/Forward/reload ổn định; riêng select “Biểu đồ theo” Ngày/Tháng/Năm (`chartGroupBy`, mặc định ngày) nằm cạnh “Bảng nhóm theo”, cho cột đôi doanh thu/lãi nhóm đủ cost trên toàn kỳ đã lọc, có legend chữ/đường gốc 0/bảng sr-only. Desktop cột thẳng, mobile block có nhãn; loading/empty/error/retry, focus/keyboard/aria-live/reduced-motion/360px; logout/Back không lộ cost. Export CSV/PDF, so sánh kỳ và tồn lịch sử vẫn chưa nằm trong phạm vi.

## 8. Danh sách test case để duyệt — CHƯA CHẠY

| Mã | Tình huống và kết quả cần đạt |
|---|---|
| TC-01 | ADMIN định giá SKU cũ 10 chiếc (`reserved=2`), retry/stale: giá trị áp toàn bộ 10, không đổi stock/movement, không nhân chứng từ. |
| TC-02 | SKU/đơn/phiếu cũ không có giá: không backfill, margin `INCOMPLETE` chứ không 0. |
| TC-03 | STAFF tạo/sửa/hủy nháp, giả field giá, gọi post và đọc ADMIN endpoint: vẫn làm nháp quantity; backend cấm cost/post phiếu mua, không lộ cost qua nested/error/posted receipt. Guest/CUSTOMER không đọc. |
| TC-03b | ADMIN điền giá vào nháp STAFF, STAFF sửa note/quantity/SKU: payload không có giá không được xóa giá; thay SKU/quantity phải duyệt giá lại. |
| TC-04 | ADMIN post receipt nhiều dòng với giá khác nhau, thử thiếu giá/overflow/lặp: đủ cả phiếu/stock/cost/movement hoặc rollback toàn bộ. |
| TC-05 | Giá trị vốn lẻ 1.000.003 VND trên 10 chiếc, xuất 3 rồi 7, xuất đồng thời: phân bổ số nguyên, xuất hết dùng đúng toàn bộ giá trị, không bán/xuất trùng. |
| TC-06 | Giữ/hủy trước xuất; MoMo PAID trước giao; COD SHIPPING chưa thu; COD COMPLETED: chỉ giao thành công ghi doanh thu+COGS, COD PAID cùng transaction. |
| TC-07 | Xuất đơn nhiều SKU lỗi dòng cuối, retry/đồng thời xác nhận giao: không tồn/cost/sale một phần hoặc nhân đôi; checkout/deadline cũ không đổi. |
| TC-08 | Trả 3 chiếc theo đợt: 1 tốt, 1 hỏng, 1 chưa về; kiểm tra cost hoàn theo snapshot, nhập tốt/loss hỏng một lần, chưa về không nhập/lỗ. |
| TC-09 | COD giao thất bại rồi nhận tốt/hỏng nhiều đợt: không sale/COGS; chỉ hàng thực về mới đổi stock/cost/loss, không vượt lượng xuất. |
| TC-10 | Return accepted, obligation pending, hoàn một phần/đủ; hoàn không trả hàng, RefundCase muộn/dư: Return, giảm trừ, cash refund, stock/cost tách và không đếm đôi. |
| TC-11 | Xuất độc lập/kiểm kê/đảo phiếu có giao dịch phụ thuộc; cost 0 có khai báo so với missing: phân loại đúng, không sửa POSTED, lỗi rollback. |
| TC-12 | Bán tháng trước/giảm trừ tháng sau, lọc ngày/product/category/SKU, category đổi/archive, cost thiếu: kỳ và snapshot đúng; doanh thu known nhưng cost/margin null khi thiếu. |
| TC-13 | Filter draft, submit/clear/paging, direct URL/reload/Back/Forward, ngày/limit sai: server sort/count/page ổn định, không gửi request khi chưa submit draft. |
| TC-14 | Simulator/fixture và COD local dùng phí demo, payment ledger thiếu: không trình bày demo là kinh doanh thật, không suy tiền đã thu từ field không đủ chứng cứ. |
| TC-15 | 360/1280px, keyboard/focus/dialog, loading/error/disabled, hết phiên, CSRF: không tràn ngang/lộ cost; role/backend guard đúng. |
| TC-16–TC-20 | Ma trận INCOMPLETE + nhập có giá, xuất một phần/hết, lô mới, hàng lịch sử unknown quay lại, declaration toàn onHand/CAS và giá 0 có nguồn: giá không được tự nhận biết một phần, issue cũ không hồi tố. |
| TC-21–TC-23 | Giá trị issue đang giao/chờ về, COD giao thất bại, lost/return race, MoMo không tự đổi payment, tìm lại hàng phải bù loss + nhận thực tế, không giảm kho lần hai. |
| TC-24–TC-26 | Decision giảm trừ đổi bằng event bù; known/missing/unattributed group và all gross null khi thiếu, category snapshot, timezone VN/ngày biên và margin mẫu số ≤0. |
| TC-27–TC-29 | Phiếu POSTED có downstream dependency thì 409, không post bù sai; scope `REAL`/`UNCLASSIFIED` có căn cứ (trước 29/11 từng có `DEMO`), nguồn COD mơ hồ không đoán; regression stock/Reservation/HELD/ALLOCATED/checkout/COD/MoMo/Return không thay. |
| TC-30 | Giá trị tồn trong summary là **toàn kho tại lúc xem**, không lọc theo kỳ/scope order hoặc lặp vào từng group; SKU chưa định giá làm total thiếu dữ liệu. |

Khi triển khai mới chạy unit test số học, guarded `_test` integration transaction/quyền/Return/Refund, client DTO/navigation tests, typecheck/build và browser accessibility nếu có điều kiện. Không chạy test ghi vào `furniture_dev` và không dùng MoMo/tiền thật làm test tự động.

## 9. Sáu nhóm quyết định — ĐÃ ĐƯỢC CHỦ DỰ ÁN DUYỆT

1. **Tồn cũ:** ADMIN khai **tổng giá vốn của toàn bộ `onHand` hiện hành** gồm reserved, không sửa số lượng, không hồi tố order/phiếu/lợi nhuận cũ; không tạo giá giả cho 65 SKU.
2. **Giảm trừ:** ghi khi quyết định chính thức có hiệu lực; nếu đổi thì event bù liên kết, không sửa/xóa event gốc; tiền hoàn thực tế ở luồng riêng.
3. **Hỏng:** hàng trả hỏng **đã thực nhận** và mất toàn bộ giá trị: đảo COGS tương ứng, ghi một tổn thất theo giá xuất gốc, không đếm chi phí hai lần.
4. **Kỳ/danh mục:** Asia/Ho_Chi_Minh, category snapshot lúc bán, giá trị tồn **hiện tại** chứ không lịch sử. Doanh thu/COGS theo deliveredAt, deduction theo effectiveAt, loss theo xác nhận vật lý, refund theo ngày thực chuyển.
5. **Quyền:** chỉ ADMIN ghi sổ phiếu mua; STAFF vẫn tạo/sửa nháp, đọc chứng từ không giá, xuất và xử lý hàng trả theo quyền đã có; receipt tự động hàng trả lấy cost gốc.
6. **Giá 0/demo:** giá 0 được nhập khi có nguồn/lý do hợp lệ; missing khác 0; demo, simulator và real phải phân biệt có căn cứ. **Không** gán nguồn của 8 COD local bằng phí demo.

**Sau duyệt bổ sung:** ma trận KNOWN/INCOMPLETE, giá trị issue chờ giao/chờ về, loss có chứng cứ, report all/known/missing song song, price approval STAFF, guard dependent reversal và TC-16–30 đã được thêm vào hồ sơ. [tasks.md](tasks.md) là danh sách **chưa làm** để rà trước khi triển khai. Không sửa code/DB cho đến khi bạn yêu cầu; source/docs chi tiết cùng thư mục là phiên bản theo dõi kỹ thuật.

## 10. Owner decisions bổ sung 2026-11-28 — staging `_test` và thu hẹp phạm vi

1. CUSTOMER yêu cầu hoàn **không nhận lại hàng** bằng workflow riêng trong hạn 168 giờ từ deliveredAt, gồm mốc 168 giờ. ADMIN review rồi mới tạo nghĩa vụ; decision SALES_DEDUCTION, nghĩa vụ và transfer thực tế là ba bản ghi khác nhau. CUSTOMER chỉ xem chứng từ hoàn gắn với đơn mình.
2. Decision giảm/thu hồi sau khi hoàn một phần không đảo/làm mất PaymentEvent đã xác nhận; phần hoàn vượt mục tiêu mới vào ADMIN đối soát, khóa hoàn tiếp vượt cap. Không giả khoản dư đã được thu hồi.
3. MoMo PAID/SHIPPING có hàng tìm lại: ADMIN xác nhận giao/giao thất bại từng dòng theo biên bản và xác định nghĩa vụ hoàn trước trạng thái cuối. Giao **một phần** được `COMPLETED` kèm lượng từng dòng, SALE/COGS chỉ lượng thực giao, Payment vẫn PAID và refund độc lập. Không giao dòng nào: `CANCELLED` do giao thất bại, nghĩa vụ hoàn đủ tiền đã thu, Payment vẫn PAID; không giả đã hoàn. Partial do lỗi cửa hàng có biên bản hoàn toàn bộ phí giao; nếu không mặc định chỉ hoàn hàng chưa giao, điều chỉnh phí cần lý do. Không ghi toàn bộ SALE khi một phần về kho.
4. **Owner decision 2026-11-28 — thu hẹp phạm vi Feature 012 (DEFERRED):** dừng mở rộng nhánh MoMo. Mọi tiêu chí, endpoint, UI, dev runtime và provider liên quan đến MoMo per-line delivery resolution, found-goods terminal state (`partial COMPLETED` / `all-failed CANCELLED`), hoàn phí giao và panel ADMIN/CUSTOMER MoMo đều **DEFERRED**. Giữ nguyên code/test staging `_test` hiện có nhưng không tick task/TC, không bật endpoint/UI/dev, không gọi provider và không dùng kết quả `4/4` làm bằng chứng nghiệm thu. Các tiêu chí COD lost/found, COD COMPLETED SALE/COGS, no-return refund, cost/report và regression settlement cũ vẫn có hiệu lực. Quyết định này là thay đổi phạm vi nghiệm thu được ghi rõ, **không** phải đánh giá task là hoàn thành.
5. **Owner clarification 2026-11-28 — ngưỡng báo cáo:** chưa có ngưỡng hiệu năng được chốt cho báo cáo. Giữ ngân sách an toàn `50.001` event nguồn và `422 REPORT_SOURCE_TOO_LARGE` như contract hiện hành; **không tự đổi sang aggregation/seek paging DB** chỉ để tối ưu. Việc chuyển kiến trúc truy vấn cần quyết định thiết kế riêng khi có ngưỡng/thời hạn cụ thể. Đây không phải lý do bỏ kiểm chứng 422 hay đo thực tế trên dữ liệu có quy mô được ghi rõ.
