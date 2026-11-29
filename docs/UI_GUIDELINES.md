# Hướng dẫn giao diện — cửa hàng nội thất

## Feature 012 — chuẩn trình bày đã được chủ dự án chốt, UI staging một phần

**Trạng thái cuối 29/11:** COD development đạt **22/29** task; các mục bên dưới có đoạn mang tính lịch sử (staging/`_test`), đọc cùng mục “Chốt rà soát COD development” trong `docs/STATUS.md`. **Quyết định mới 29/11:** bỏ hẳn nhãn `DEMO` khỏi nguồn số liệu báo cáo; scope chỉ còn `REAL`/`UNCLASSIFIED`. Mọi đoạn bên dưới nhắc filter `DEMO`, scope `DEMO/fixed` hay report `DEMO` là bản ghi trước quyết định, không phải UI hiện hành. Kết quả screen reader do owner điền; production gate và vế MoMo DEFERRED tách riêng, không chặn COD.

- **Cửa sổ chọn SKU trong form phiếu nhập (29/11, thay ô tìm inline):** nút “Chọn SKU” (`<button>` có `aria-haspopup="dialog"` và nhãn đầy đủ SKU đang chọn) mở `InventorySkuPickerDialog`. Trong dialog có `ListSearchForm` “Tìm theo mã SKU hoặc tên sản phẩm” dùng `q` có sẵn của API tồn kho, bảng desktop căn theo header + thẻ mobile có nhãn trường, nút “Chọn” riêng, phân trang 10/20/50, loading/empty/error có “Thử lại”, `aria-live` cho số SKU, focus quay lại nút mở khi đóng. Chỉ liệt kê SKU `OPENING_RECORDED`; SKU chưa ghi tồn đầu kỳ vẫn phải ghi tồn trước. Chọn SKU đóng dialog, dòng phiếu lấy `skuSnapshot`/`productName` từ kết quả chọn nên hiển thị đúng dù SKU nằm ngoài trang đầu. Không đổi quyền/API/business; browser ADMIN thật tìm theo tên lẫn mã (`đèn bàn` → 2 SKU, `SP000002` → 1 SKU), console sạch, iframe 360px dialog `scrollWidth=360` không tràn, bảng ẩn/10 thẻ mobile hiện; client typecheck/test 67/67/build PASS. Chưa kiểm screen reader thật cho riêng dialog này. Xem `docs/STATUS.md` mục đầu.

- **Bỏ link chéo trên trang Giá vốn (29/11, chỉnh sửa UI theo yêu cầu trực tiếp):** `InventoryCostPage` không còn ba link “Phiếu mua có giá”, “Báo cáo kinh doanh”, “Hàng đã xuất đang đối chiếu” ở `<header>`; trang chỉ giữ tiêu đề/mô tả và form/khai báo như cũ. Đây **không** phải bỏ route: sidebar ADMIN vẫn có “Kho → Hàng đang đối chiếu”, “Giá vốn”, “Báo cáo kinh doanh”, và “Phiếu nhập” vẫn ở trang Kho. Không đổi token, control, role, API hay business behaviour; desktop browser console sạch, iframe 360px `scrollWidth=345`/`innerWidth=360` không tràn ngang, client typecheck/test 67/67/build PASS. Không tự nhận đã chạy screen reader cho riêng lượt này. Xem `docs/STATUS.md` mục đầu.

- **Rollout COD 28/11 trên development (`localhost:5173`/`furniture_dev`):** `/admin` giờ có link “Giá vốn” → `/admin/inventory/costs` và “Báo cáo kinh doanh” → `/admin/reports/business`; các route này chạy trực tiếp/tải lại dưới dev gate `FEATURE_012_COST_STOCK_DEV=YES` (không phải chỉ `_test`). Cost page hiện “Chưa đủ dữ liệu giá vốn”, nút “Khai báo giá vốn” chỉ ADMIN; report page hiện “Doanh thu hàng hóa toàn bộ”, “Nhóm đủ giá vốn”, “Nhóm thiếu dữ liệu”, “Tiền đã thu và đã hoàn”, “Toàn kho hiện tại…”. Panel “Hoàn không nhận lại hàng” hiển thị trên đơn `COMPLETED` (`OD-MWW9QI8E-D071759594`) và GET requests 200 (chỉ đọc, không tạo request/chuyển tiền); trên đơn `CONFIRMED` panel ẩn, 2 probe đối soát trả `409 ORDER_STATE_CHANGED` fail-closed đúng thiết kế. STAFF/CUSTOMER bị chặn route/API, guest redirect login. **Đã chạy** browser thật desktop + Lighthouse accessibility/best practices 1.0 (SEO 0.8 do robots.txt dev), console cost/report sạch. **Đã chạy bổ sung trên code cuối (fixture `_test`, browser `5174`/API `3101`)**: device emulation `360px` thật (`innerWidth=360`, `scrollWidth=360`), keyboard/focus/focus return, reduced-motion, Back/Forward, logout/BACK, STAFF direct/API forbidden, report 422 “Kỳ báo cáo quá lớn” và phân trang 3 trang, E2E no-return request→duyệt→ghi nhận chuyển tiền `TEST_ONLY`→readback; `CONSOLE_ERRORS []`. **Chưa chạy**: screen reader (phiên tự động không có NVDA/JAWS/Narrator/VoiceOver/Orca đang chạy; `Narrator.exe` có sẵn nhưng không điều khiển/đọc được qua công cụ browser); thay thế bằng CDP `Accessibility.getFullAXTree` trên cost/report/chi tiết đơn: control có tên, không có control vô danh ngoài live `status` rỗng có chủ đích — **không** tuyên bố đã kiểm screen reader. Tiêu chí thủ công đã tách tại [manual-screen-reader-checklist.md](../specs/012-cost-profit-reporting/manual-screen-reader-checklist.md); chưa có kết quả owner điền. Giữ token `tokens.css`, Tailwind 4/shadcn/Lucide/shared components; MoMo panel/CTA vẫn ẩn, DEFERRED. Xem `docs/STATUS.md` mục đầu.
- **Unsaved guard Feature 012 — đã nối code 28/11 và đã kiểm browser native riêng lượt cuối:** shared `useUnsavedNavigationGuard`/`UnsavedNavigationDialog` hiện có đúng một instance trên `InventoryCostPage`, `AdminOrderDetailPage` và `OrderDetailPage`; panel con `NoReturnRefundPanel`, `CodDeliveryReconciliationPanel`, `FailedDeliveryReturnPanel`, `OrderDeductionDecisionPanel`, `ReturnRequestsPanel` báo dirty qua `onDirtyChange(key, dirty)` và cleanup `false`. `AdminOrderDetailPage` gộp cả dialog giao thất bại có lý do. Mỗi route chỉ một dialog, focus return dùng ref heading/detail có sẵn; guard vẫn loại trừ logout/expiry/role redirect như shared hook. **Đã chạy** client `typecheck` và `npm test` (64/64) sau đổi; **đã chạy** browser native `beforeunload` riêng cho form giá vốn trên fixture `_test` (xem `docs/STATUS.md` mục “Kiểm chứng COD bổ sung theo từng assertion”), kèm Back/Forward toàn journey báo cáo khôi phục query đã clamp; chưa kiểm screen reader. Guard chặn điều hướng route/link/popstate/reload, không chặn đóng form nội bộ bằng nút “Đóng”. `ReturnRequestsPanel` (gồm yêu cầu hủy đã thanh toán) sau đó đã nhận `onDirtyChange`/dirty key `return-request` và reset sau submit thành công. T011 đã có evidence native `beforeunload` riêng; T021 có vế COD đạt qua browser chuyên sâu panel đối soát lost/found, không tick vì vế MoMo DEFERRED. Không đổi auth/API/business behaviour. Chi tiết tại `docs/STATUS.md` mục “Kiểm chứng cuối sau sửa nguồn giá/guard”.
- **Thông báo thành công COD reconciliation sau reload (29/11):** `CodDeliveryReconciliationPanel.tsx` không giữ `notice` cục bộ nữa; panel gọi `onNotice`, `AdminOrderDetailPage` render qua shared `FormMessage` với nền/viền/icon, `role=status`/`aria-live=polite`, reset khi đổi đơn. reload() của trang đặt `setOrder(null)` làm panel unmount nên alert cục bộ cũ bị mất; alert cấp trang vẫn đọc được sau reload. Browser `feature012-cod-reconciliation-browser.ts` chạy lại `ok:true`: loss/found qua UI thật, replay/idempotent, stale 409, role 403, console sạch; không đổi auth/API/business behavior.
- Cập nhật staging (có mốc trước rollout): editor phiếu nhập hiện có hiển thị ô giá/nguồn giá 0 và nút duyệt theo dòng chỉ cho ADMIN nếu API trả dòng PURCHASE; STAFF chỉ thấy nhãn chờ duyệt lại, gửi `lineId` để giữ duyệt khi sửa note. Trang định giá `/admin/inventory/costs` chỉ hoạt động với API `_test`, có loading/empty/error/thử lại và xác nhận gồm phiếu nhập đã có giá; tại thời điểm đó chỉ link từ phiếu PURCHASE, chưa quảng bá trên dev đang đóng gate. Báo cáo `/admin/reports/business` đã có trên `_test`; ngoài `_test` backend chưa bật giá vốn. Browser accessibility trên code cuối chưa chạy. (Sau đó rollout COD 28/11 mở dev gate và đưa link vào `/admin` như mục đầu.)
- Cập nhật staging 2026-11-27: thêm `/admin/inventory/in-transit`, panel giá trị/loss trên chi tiết đơn và `/admin/reports/business`, form phân loại nguồn trên chi tiết đơn. Tại thời điểm đó các link chỉ từ trang giá vốn đã mở trên `_test`, chưa đưa menu chung khi gate dev đóng. Báo cáo tách ba vùng doanh thu toàn bộ/nhóm đủ giá/thiếu, giá trị tồn hiện tại nằm riêng. UI mới đã build nhưng **chưa** được kiểm browser desktop/360px/a11y trên code này; không suy kết quả Lighthouse cũ áp dụng cho trang mới.
- Browser desktop trên checkout `_test` đã đối chiếu route phiếu mua/giá vốn → đơn COD → trả hàng/nhận kho → report (trước đổi gọi là `DEMO`, nay đọc là `UNCLASSIFIED`) và in-transit RESOLVED; direct STAFF URL report và API bị từ chối. Chưa kiểm 360px/a11y tại mốc đó, chưa thử ghi chứng từ hoàn test-only hoặc end-to-end Back/Forward. Không coi giao diện hoàn tất.
- Panel hàng đang giao ở chi tiết ADMIN giữ readback COD/lost; **CTA “Nhận hàng tìm lại” và panel biên bản MoMo đã ẩn khỏi `OrderInTransitPanel.tsx`** theo owner decision 2026-11-28. Code/service MoMo chỉ còn staging `_test`, không nối endpoint/UI, không bật dev/provider; không trình bày như workflow MoMo hoàn chỉnh.
- Chi tiết ADMIN `/admin/orders/:id` đã giao có panel “Giảm trừ không nhận lại hàng” chỉ trên `_test` khi SALE ledger có sẵn: từng dòng, giảm trừ khác, quyết định hiện tại; form yêu cầu số tiền trong cap, lý do và biên bản, cho thu hồi bằng event bù. Copy nói rõ **không** chuyển tiền, nhận hàng hay đổi cost. Backend chặn RefundCase muộn/dư. Panel riêng `NoReturnRefundPanel.tsx` đã nối create/list/review/transfer trên chi tiết CUSTOMER/ADMIN; rollout COD 28/11 panel hiển thị/GET requests 200 trên `furniture_dev` dưới dev gate (mục đầu). Trên code cuối đã chạy browser 360px thật/keyboard và E2E liền mạch request→duyệt→transfer `TEST_ONLY`→readback trên fixture `_test` (xem mục đầu và `docs/STATUS.md`); không trình bày như đã chuyển tiền thật.
- Browser `_test` sau lát cắt báo cáo: trang `/admin/reports/business` desktop đọc dữ liệu API thật, khung trang **iframe CSS 360px** không tràn ngang (`innerWidth=360`, `scrollWidth=345`), Lighthouse accessibility 1.0/best practices 1.0 trên tab desktop (SEO 0.8 vì robots.txt dev). Back từ cost về report và logout→Back bị redirect login; STAFF direct report và API 403. Iframe không phải device emulation; chưa kiểm panel MoMo/decision, browser 360px toàn hành trình hay screen reader.
- Browser `_test` tiếp 28/11: panel decision trên chi tiết đơn COD đã giao hiển thị/ghi 1.000.000 VND rồi thu hồi thành 0 qua UI và API thật, report đọc lại giảm trừ thuần 0; success feedback giữ được sau reload cha. Cùng tab tạo iframe CSS `360px`, panel/CTA hiển thị và `scrollWidth=345`; Lighthouse trang chi tiết desktop accessibility/best practices 1.0, SEO 0.8 (robots dev). ADMIN logout/Back về login, STAFF direct detail bị từ chối và GET decision API 403. Đây **không** là test device emulation/touch, keyboard/screen reader hoặc actual refund; browser tool click phía dưới viewport lỗi định vị nên đã xác minh DOM rồi gọi `.click()` trong trang thật, form nhập/select bằng browser tool.
- Panel “Hoàn không nhận lại hàng” (`NoReturnRefundPanel.tsx`) 28/11 dùng chung cho chi tiết đơn CUSTOMER/ADMIN, chỉ render khi đơn `COMPLETED` không demo và có ngày giao; CUSTOMER chọn dòng/ghi lý do trong hạn 168 giờ, ADMIN duyệt/từ chối rồi ghi nhận tiền đã chuyển với 1–5 ảnh chứng từ (picker dùng lại `AdminRefundEvidencePicker`). Dùng Surface/border, `FormMessage` có `role=alert`/`status`, `LoadingStatus` sr-only, checkbox/select/input có label, nút `min-h-11`, danh sách chuyển tiền tách tiền đã thu khỏi mục tiêu/đã hoàn và link chứng từ chỉ cho owner/ADMIN. Readback chỉ gửi ID chứng từ, không gửi giá vốn. Panel chạy dưới gate `_test` và (từ rollout 28/11) dev gate COD; **đã kiểm hiển thị/đọc desktop trên `furniture_dev`, 360px thật/keyboard và E2E liền mạch trên fixture `_test`; screen reader vẫn chưa chạy**, không trình bày như đã chuyển tiền thật. HTTP 50.001 event đã trả 422 `REPORT_SOURCE_TOO_LARGE`; client có nhánh riêng trong `BusinessReportPage.tsx` (`sourceTooLarge`) và đã kiểm hiển thị “Kỳ báo cáo quá lớn” trên browser code cuối.

- Báo cáo ADMIN cần **doanh thu hàng hóa toàn bộ**, **doanh thu/lãi gộp/biên chỉ nhóm đủ giá vốn**, **doanh thu/số đơn nhóm thiếu giá vốn** tách khu và nhãn, lãi toàn bộ thiếu dữ liệu hiện “Chưa đủ dữ liệu” thay vì hiển thị lãi nhóm đủ như tổng. Tiền thu/hoàn, tổn thất, giá trị tồn **hiện tại** và hàng xuất chờ giao/chờ nhận không nhập nhằng với doanh thu; ngày báo cáo Asia/Ho_Chi_Minh, category snapshot.
- STAFF chỉ thấy SKU/số lượng/chứng từ không có giá vốn. Sửa quantity trên dòng ADMIN đã định giá cần nhãn “Chờ xác nhận lại giá”; đổi SKU cần ADMIN nhập giá mới; không lộ giá trong DOM/API/error. Giá 0 ở ADMIN cần nguồn/lý do; khai báo vốn toàn `onHand` nhắc gồm reserved và các lần nhập có giá còn lại, **không** làm thay đổi lượng. Lost có căn cứ là action ADMIN trên issue/order, không giả là đã giao hay đã hoàn.
- Lọc báo cáo giữ draft/applied URL/paging hiện có; scope chỉ còn `REAL` (đã có căn cứ) và `UNCLASSIFIED` (chưa phân loại), 8 COD local không bị tự suy là thật chỉ vì phí. URL `scope=DEMO` cũ/client lạ được đọc thành `UNCLASSIFIED`, không tạo lựa chọn thứ ba; API trực tiếp `scope=DEMO` bị từ chối `400 INVENTORY_INPUT_INVALID`. Trang `_test` nay có filter ngày/scope/category/product/SKU/q, gửi `categoryId/productId/skuId`, đọc `appliedFilters`, clamp `page`/`missingPage` về URL và có thông báo riêng cho 422 `REPORT_SOURCE_TOO_LARGE`; tiền thu/hoàn là số liệu **theo kỳ/scope**, không gán cho category/SKU. Đây là code từng guarded `_test`; rollout COD 28/11 đã bật dev gate và chạy browser desktop/Lighthouse accessibility 1.0 (mục đầu); trên code cuối đã kiểm 360px thật/keyboard, 422 và phân trang 3 trang trên browser. Sau đổi 29/11 đã kiểm browser `localhost:5173`: hai option scope, legacy URL chuẩn hoá, API `scope=UNCLASSIFIED` 200/console sạch; panel chi tiết đơn chỉ có nút “Xác nhận giao dịch thật”, không select nhãn. Khi URL không có `from`/`to`, kỳ mặc định là đầu tháng hiện tại đến hôm nay (giờ VN); khi không có `scope` chọn `REAL` theo contract, còn `scope=DEMO`/giá trị lạ vẫn đọc `UNCLASSIFIED`. Mở `/admin/reports/business?page=1&missingPage=1` hoặc reload URL đó phải hiện số liệu của tháng hiện tại, không hiện trang trống. Các mặc định này không tự xác nhận giao dịch thật hay ghi DB. Theo yêu cầu trực tiếp 29/11, báo cáo có thêm select **“Biểu đồ theo”** với Ngày/Tháng/Năm (`chartGroupBy`, mặc định ngày), tách khỏi “Bảng nhóm theo”; biểu đồ cột đôi doanh thu thuần/lãi nhóm đủ vốn dùng toàn kỳ đã lọc, không bị giới hạn bởi trang bảng, có legend chữ/đường gốc 0/bảng sr-only và URL/reload giữ lựa chọn. Giá trị lạ được chuẩn hoá về ngày; không đổi tiền thu/hoàn, tồn hay phân loại đơn. Xem `specs/012-cost-profit-reporting/contracts/ui.md`.
- Nguồn giá `GROUNDED/ESTIMATED` là nhãn provenance của số `KNOWN`, **không** đổi scope đơn `REAL/UNCLASSIFIED`. Trang giá vốn luôn gửi `costSource:'GROUNDED'` kèm xác nhận đã gồm phiếu nhập có giá, hiển thị “Có căn cứ”/`Ước tính` trên dòng đã biết và nhắc giá ước tính chỉ ghi qua bảng đề xuất được phê duyệt. Báo cáo hiển thị `costProvenanceNote`, số dòng theo nguồn và tách giá trị tồn grounded/estimated; thiếu giá vẫn `INCOMPLETE`/`null`, không hiện 0. Dữ liệu cũ thiếu field được đọc là `GROUNDED`. Browser `furniture_dev` đã đọc nhãn “Nguồn giá: Ước tính” trên cost page và “có căn cứ 0 ₫/ước tính 10.393.595.533 ₫” trên báo cáo; client typecheck/test/build cũng PASS.

## Catalog và tồn theo biến thể — owner request 2026-11-19

- Sản phẩm công khai không bị ẩn chỉ vì hết hàng hoặc chưa ghi nhận tồn. Card/detail hiển thị trạng thái khả dụng được API tính; không hiển thị số lượng tồn. `OUT_OF_STOCK` ghi “Hết hàng”; tồn chưa được xác nhận ghi “Chưa ghi nhận tồn kho” và không hiện thao tác mua.
- Ở trang chi tiết, trạng thái/khả năng mua theo biến thể đang chọn. Chỉ biến thể có trạng thái `AVAILABLE` mới được hiện thao tác thêm giỏ; backend cart/checkout vẫn là chốt kiểm tra tồn, không tin trạng thái frontend.
- Catalog Nhà Xinh local dùng URL ảnh nguồn trực tiếp; ghi nguồn “Nhà Xinh” ở alt text và URL manifest. Không nhân bản ảnh hay dùng ảnh sản phẩm khác để lấp thiếu ảnh.
- Ảnh sản phẩm là ảnh mặc định dùng cho card/list và gallery trang chi tiết. Ảnh SKU là tùy chọn; chỉ dùng khi đúng ngoại hình của biến thể. Khi chọn SKU có ảnh riêng, ưu tiên ảnh SKU; SKU không có ảnh riêng dùng gallery sản phẩm. Không tạo bản sao cho khác biệt chỉ về kích thước.

**Phạm vi checkout/hoàn tiền cập nhật 2026-11-13:** checkout mới COD + MoMo Sandbox `captureWallet`; VNPAY checkout không còn mới, nhưng history/admin lookup/manual refunds cần thiết được giữ. Xem `specs/008-payment-integration/plan.md` và `docs/STATUS.md`; mô tả cũ bên dưới chỉ là historical khi mâu thuẫn.

**Phạm vi**: design system và ba shell đã triển khai, các màn hình hiện có của 007, và phần checkout/payment/refund UI của feature 008. Local simulator và Admin financial sample fixtures là hai namespace demo riêng. Checkout mới COD/MoMo Sandbox; capability do backend quyết định, UI không thay quyền nghiệp vụ. MoMo sandbox evidence còn gated.

## Hợp đồng trình bày thanh toán feature `008` (triển khai một phần)

- RefundAttemptPanel dùng chung tại chi tiết case legacy và yêu cầu trả: Surface/Line tokens, mã lần hoàn wrap, trạng thái có chữ và số tiền đang giữ riêng với đã hoàn. Attempt lịch sử UNKNOWN/PENDING khóa manual refund cùng payment; panel chỉ đọc lịch sử/hold, không gửi refund hoặc query provider. Form manual COD/MoMo yêu cầu mã giao dịch và evidence sau khi ADMIN chuyển bên ngoài; VNPAY history giữ manual workflow. Đồng bộ phạm vi 2026-11-13; responsive/browser check cho MoMo UI chưa chạy.
- Trên form CUSTOMER trả hàng, ghi rõ mô tả vấn đề là bắt buộc; khi chưa tải ảnh thì giải thích là bắt buộc, còn lỗi được đánh dấu nhìn thấy trong ảnh cần ảnh đã tải thành công. Validation ở client không thay validation backend; khi lỗi giữ nguyên draft. Gửi yêu cầu chỉ tạo hồ sơ chờ ADMIN xem xét, không tự hoàn tiền.
- Sau COD giao thất bại, ADMIN ghi từng đợt hàng đã thực sự về: lượng nhận, lượng bán được, ghi chú hàng không bán được; dialog nhắc xác nhận thực tế và liên kết phiếu nhập nếu có. Browser isolated `_test` kiểm tra đủ trạng thái và axe-core ở desktop/mobile; chưa screen reader thủ công.
- Sau các thay đổi replay/phí giao/giao thất bại, Chrome tại `localhost:5174` với API thật/Mongo `_test` chạy axe-core 4.14.0 các tag WCAG 2 A/AA và 2.1 A/AA trên form trả CUSTOMER, review ADMIN và dialog giao thất bại: không có violation tự động. Kiểm tra thêm Tab/focus-visible, Escape/trả focus và `prefers-reduced-motion`; không thay thế kiểm tra screen reader thủ công.
- Khi MoMo backend sandbox được cấu hình và bật, checkout/order detail có handoff captureWallet trước paymentDueAt; MoMo Return page chỉ hiển thị trạng thái từ API, không suy ra PAID. Fixture không phải MoMo sandbox evidence. VNPAY return/checkout link mới bị gỡ; record cũ vẫn được Admin tra cứu.
- Order MoMo PAID chưa bàn giao có lối gửi yêu cầu hủy/hoàn với lý do; VNPAY legacy PAID vẫn giữ workflow tương thích. ADMIN xem loại yêu cầu trong khu Hoàn tiền, duyệt/từ chối có lý do; khi chờ xử lý, Admin order nêu rõ yêu cầu đang chặn bàn giao.
- Chi tiết ADMIN COD SHIPPING có action ghi nhận giao thất bại, dialog yêu cầu lý do và nêu rõ chưa tự nhập kho; lịch sử CUSTOMER/ADMIN biểu đạt giao không thành công. Browser API thật isolated `_test` kiểm tra hành trình; chưa kiểm tra screen reader.
- ADMIN có thể nhập phí giao hỗ trợ thêm và lý do khi kiểm tra hàng trả; sau lưu hiển thị số phí, lý do, người và thời điểm. Browser isolated `_test` kiểm tra hành trình COD có điều chỉnh; chưa kiểm tra screen reader.
- CUSTOMER có form trả theo dòng tại chi tiết đơn và lịch sử riêng; yêu cầu ảnh khi đánh dấu lỗi nhìn thấy, nếu không có ảnh phải giải thích. Theo chỉ dẫn chủ dự án 2026-11-19, ADMIN `/admin/refunds` là một danh sách server-side và một chi tiết xuyên suốt, không dùng hai tab. Mặc định xem tất cả, mới nhất trước; draft filter chỉ áp dụng khi bấm Tìm kiếm, URL giữ truy vấn đã áp dụng qua direct/reload/Back/Forward. Ghép `CustomerReturnRequest` với `ReturnRefundObligation` chỉ khi `requestId` trỏ đúng request; CASE luôn độc lập; obligation thiếu request được giữ thành hồ sơ lịch sử riêng, không suy đoán theo order/amount. Chi tiết có bốn bước tài chính lấy trạng thái từ backend: xét duyệt, nhận/kiểm tra, xác nhận nghĩa vụ, ghi nhận hoàn; hủy trước giao không áp dụng nhận/kiểm tra; CASE không tạo return request giả. Bảng giữ số lượng yêu cầu/duyệt/đã nhận/chấp nhận và lượng tính hoàn tiền; không nhập kho tại khu tài chính. Form ghi hoàn bắt buộc chọn **Chuyển khoản** hoặc **Tiền mặt** (không chọn sẵn); chuyển khoản mới hiện mã giao dịch ngân hàng, tiền mặt báo mã phiếu do server tạo. Hai cách đều yêu cầu ảnh chứng từ riêng tư (1–5 JPEG/PNG/WebP, tối đa 5 MB/ảnh), xem trước/gỡ, ghi chú tùy chọn và xác nhận “Tôi xác nhận đã thực tế hoàn tiền cho khách.” Copy phải nói rõ thao tác chỉ lưu khoản đã hoàn ngoài ứng dụng, không tự chuyển tiền. Lịch sử Admin/CUSTOMER chủ đơn hiển thị phương thức/mã phù hợp và link chứng từ đã gắn. Không gọi API refund MoMo/VNPAY. Giữ riêng loading/empty/error và retry; STAFF/CUSTOMER không có quyền tài chính.
- Xử lý hàng trả sau bước kiểm tra thuộc workspace Kho riêng `/admin/inventory/returns` và `/staff/inventory/returns`. Kho ghi số thực nhận, số bán lại được, số không bán lại được và ghi chú; tổng hai kết quả phải khớp thực nhận. Chỉ lượng bán lại được tạo phiếu nhập/movement; toàn bộ không bán lại vẫn lưu kết quả kho nhưng không tạo phiếu nhập rỗng. Backend chỉ trả cho kho dữ liệu đơn/SKU/số lượng cần xử lý; STAFF không nhận trạng thái, khoản tiền hoặc chứng từ tài chính. CUSTOMER eligibility lấy từ API, hiển thị lượng còn theo từng SKU; không cho chọn dòng đã hết lượng và nêu riêng request hoạt động, hết hạn, hết lượng, thiếu thời điểm giao. Order summary trình bày tiền đã thu tách khỏi cần hoàn/đã hoàn/còn phải hoàn; ledger incomplete hiển thị thiếu dữ liệu, không thay bằng 0.
- Theo yêu cầu giao diện 2026-11-19, tiến độ tài chính và đơn hàng dùng chung `StepProgressTimeline`: chia cột/thanh nối đồng nhất; bước chưa hoàn tất hiện số thứ tự, bước hoàn tất hiện dấu tích xanh như timeline đơn hàng, bước hiện tại được nhấn mạnh. Mobile chuyển thành đường dọc. Giữ tiêu đề và nhãn trạng thái ngắn; không thêm đoạn mô tả giải thích dưới từng bước để tránh lặp nội dung. Màu sắc không là dấu hiệu duy nhất.
- Thumbnail chứng từ trong form Admin giữ kích thước cố định 96×96 px (xấp xỉ chiều cao hai ô nhập); không kéo ảnh theo bề ngang form. Tên file đặt dưới thumbnail và nút gỡ icon-only phủ góc trên bên phải bên trong ảnh, target tối thiểu 44×44 px, nền trong suốt để không che ảnh; giữ `aria-label`, `title` và focus-visible.
- Checkout mới chọn COD hoặc MoMo Sandbox (hiện có thể unavailable theo backend capability); COD ghi rõ thanh toán khi nhận hàng, sau đặt dẫn tới chi tiết đơn. CUSTOMER có thể hủy COD chưa thu trước bàn giao. ADMIN xác nhận giao và đã thu đủ bằng một nút/dialog riêng; trạng thái đơn và tiền hiển thị riêng. Browser test guarded `_test` tại 1280/768/360; MoMo browser live còn gate.
- Khi feature 008 có UI, trình bày riêng hai mốc từ D-01: `paymentDueAt` (15 phút từ tạo order; từ đây không còn charge/retry/đổi phương thức) và `verificationEndsAt = paymentDueAt + 5 phút` chính xác. Grace luôn 5 phút, được lưu cố định lúc tạo order; vẫn giữ hàng để xác minh khoản nhận đúng hạn.
- Countdown chỉ mang tính thông tin; backend quyết định điều kiện. Qua `paymentDueAt`, chuyển sang trạng thái “Đang xác minh”, không tiếp tục hiển thị CTA thu tiền mới. Kết quả chưa rõ không được trình bày như thất bại hoặc thành công.
- CUSTOMER vẫn có thể yêu cầu hủy khi attempt `PENDING`/`UNKNOWN` nếu chưa có PAID commit. Nếu hủy thành công, trạng thái order là “Đã hủy”; receipt được xác minh sau đó phải được thể hiện riêng là cần đối soát/hoàn, không phải payment success hoặc order đã khôi phục.
- Trong Admin, receipt phải cho thấy `paidAt/receivedAt`, thời điểm notification đến và `verifiedAt` riêng nếu có; không gộp thành một timestamp. Trạng thái order, tiền thực nhận/đối soát và tiến độ hoàn tiền luôn là các thông tin riêng.
- Đơn đã hủy nhưng có receipt được xác minh cần hiển thị rõ “Đã hủy — cần đối soát/hoàn tiền” thay vì “Chưa thanh toán” hoặc “Đã hoàn”. Không cung cấp control mở lại đơn/giữ hàng.
- `/checkout` hiện đọc capability do backend cung cấp. Khi không có phương thức sẵn sàng, hiện unavailable rõ ràng, không render lựa chọn/thao tác thanh toán và không tạo đơn. Quote vẫn chỉ là bước rà soát.
- `/orders` và `/orders/:orderId` trình bày riêng trạng thái đơn, payment/attempt, receipt times, reconciliation và refund. Timestamps `receivedAt`, `notificationReceivedAt`, `verifiedAt` không được gộp; đơn CANCELLED có receipt cần đối soát không hiển thị như chưa nhận tiền hoặc đã hoàn.
- Chi tiết đơn CUSTOMER và ADMIN dùng chung tiến trình năm bước chỉ đọc; số/tích và thời điểm theo order/statusHistory, không suy diễn thanh toán hoặc hoàn tiền. Đơn hủy hiển thị riêng và chỉ nêu bước cuối có trong lịch sử trước khi hủy.
- Ô “Tóm tắt đơn” trên `/orders/:orderId` hiển thị dòng voucher khi order snapshot có `voucherCode` và `discountVnd > 0`: nhãn kèm mã, giá trị âm cùng đơn vị tiền. Không tự tính lại giảm giá từ giỏ/quotes; tổng vẫn lấy snapshot `totalVnd` do backend trả.
- `/admin/vouchers` là workspace ADMIN-only: danh sách có filter draft/submit riêng, phân trang, desktop table căn cột và mobile card có nhãn trường. Nút “Sửa” mở cùng dialog với “Tạo voucher”, dữ liệu lấy từ DTO hiện có; không tự suy lại giảm giá hay đụng snapshot đơn cũ. Dialog có `FormField`/label, thông báo lỗi `FormMessage`, busy state, chặn đóng khi đang lưu và nhãn “Thay đổi chỉ áp dụng cho đơn đặt sau này”. Mã voucher ở checkout và admin cùng chuẩn hóa Trim/uppercase. Trạng thái và usage là dữ liệu backend trả, không tự tính trên client. Nếu thử mã quá nhiều lần, backend trả `429 VOUCHER_RATE_LIMITED`; checkout hiển thị thông báo đó như lỗi báo giá, không tự bật/tắt ô nhập hay giả báo đã áp dụng.
- `/admin/payments` và `/admin/refunds` là các list/detail route ADMIN-only đã nối API; filter là draft đến khi submit, và refund partial/pending không được trình bày là hoàn đủ.
- Trong Admin, `/admin/orders` có hai cột/nhãn riêng cho trạng thái đơn và thanh toán. Chi tiết đơn đặt mã đơn, trạng thái riêng và hành động hợp lệ ở đầu trang; sau đó tách sản phẩm, giao hàng, tóm tắt thanh toán, hoàn tiền và timeline. Dùng actor ID/time khi DTO có; không tự dựng tên người dùng từ ID.
- Danh sách đơn hiện có người nhận trong order DTO, chưa có tên/email tài khoản khách hàng riêng; dùng nhãn “Người nhận” thay vì gán nhầm người nhận thành chủ tài khoản.
- Payment queue ưu tiên mã đơn, phương thức, phải thu, khoản nhận được ghi nhận, trạng thái và lý do xử lý. Payment detail đặt “Xem đơn hàng” ở đầu trang và tách lần thử khỏi receipts. Summary đối soát phân biệt tiền nhận, số phân bổ, phần dư và nghĩa vụ còn lại theo đúng DTO; nhãn xử lý dùng ngôn ngữ dễ hiểu nhưng không đổi trạng thái nghiệp vụ.
- Dùng shared `client/src/components/AdminFinancialMetrics.tsx` để nhóm 3–4 tổng số tiền quan trọng trên payment/refund detail. Panel theo Surface/Line tokens, giá trị dùng tabular numerals; số dư cần xử lý được nêu bằng label và helper cụ thể thay vì màu sắc đơn thuần.
- Riêng `/admin/orders/:orderId`, ba nhóm Phải thu/Đã thu/Hoàn tiền trình bày tiền theo hàng nhãn–giá trị, không bọc từng tổng thành metric card. Giữ ký hiệu VND cùng số tiền trên một dòng ở mobile; tổng đơn và số còn phải hoàn là các giá trị cần nhấn mạnh.
- Refund list/detail đặt ba khoản **Cần hoàn**, **Đã hoàn**, **Còn lại** thành các trường riêng; hiển thị lý do, order, nguồn receipt và lịch sử từng lần chuyển với thời điểm/tham chiếu/actor nếu có. Nút “Ghi nhận lần hoàn” luôn kèm preview số tiền và số còn lại sau khi nhập; chỉ ADMIN có thể xác nhận chuyển thực tế. Dữ liệu nguồn không có thì nêu rõ, không thay bằng giá trị giả.
- Điều hướng theo mã đơn dùng các ID hiện có: order → payment/refund; payment/refund → order; payment ↔ refund. Khi đi từ detail tới list, URL giữ truy vấn phù hợp của đúng loại danh sách, không mang status filter của loại tài nguyên khác sang.
- Mọi Admin view/list/detail có `providerId` hoặc method `LOCAL_SIMULATOR` giữ nhãn “Thanh toán mô phỏng — không dùng tiền thật”. Fixture tài chính quản trị dùng identity riêng `ADMIN_DEMO_FIXTURE`, marker `demoOnly` và nhãn “Dữ liệu mẫu — mô phỏng”; đây không phải LOCAL_SIMULATOR, receipt thật hoặc khoản hoàn thật. Không trình bày khoản mô phỏng là đã nhận/đã hoàn tiền thật; không bật thao tác đối soát, xử lý đơn, hủy đơn hoặc ghi nhận chuyển hoàn thực tế cho hồ sơ mẫu.
- Shared `FormMessage` có variant thông tin trung tính cho trạng thái “đã tạo/bàn giao nhưng đang chờ xác minh”; không dùng màu success để ngụ ý khoản tiền đã được xác nhận. Error dùng `alert`/assertive live status; info/success dùng `status`/polite live status.
- MoMo adapter work is in progress and provider gates remain open until official contract/config/IPN evidence; fixture TEST_ONLY không phải giao dịch Sandbox hay bằng chứng thanh toán. Browser Return luôn status-only.
- Local simulator là đường mô phỏng riêng, chỉ xuất hiện khi capability server đã bật hợp lệ và luôn mang nhãn “Thanh toán mô phỏng — không dùng tiền thật” tại checkout, trang simulator và order detail. Hành động scenario chỉ mô phỏng event; không dùng return URL để thay đổi trạng thái. Theo chỉ dẫn 29/11/2026, **không hiển thị chữ “demo” trong văn bản giao diện**: bảng “Phí mẫu dùng cho demo” đã bỏ khỏi `CheckoutQuoteSummary`; các thông báo trên chi tiết đơn, refund, returns và trang simulator đã bỏ cụm từ “demo” nhưng vẫn giữ nhãn an toàn “không dùng tiền thật” và các badge “mô phỏng/dữ liệu mẫu”. Marker `demoOnly` trong DTO/code vẫn là identity kỹ thuật, không phải nhãn hiển thị mới. Danh sách cấu hình `/admin/shipping` không tự thêm nhãn mẫu; chỉ hiển thị tên/mô tả đã lưu và số tiền từ dữ liệu.
- `ADMIN_DEMO_FIXTURE` chỉ dành cho records seed để hiển thị ba Admin workspace; không có capability checkout, provider, simulator action hoặc settlement. Order/payment/refund/receipt/ledger DTO phải giữ marker `demoOnly`; mọi action thay đổi trạng thái/kho/đối soát/hoàn bị ẩn ở UI và backend từ chối.
- `/payments/simulator/:orderId` thuộc CUSTOMER sở hữu đơn `LOCAL_SIMULATOR`; direct URL/reload không bỏ qua quyền, và Back/Forward/session expiry giữ nguyên order state từ API. Trang dùng FormMessage/info cho kết quả demo, tiếng Việt cho trạng thái, và scenario buttons có nhãn rõ/keyboard focus; không render simulator action cho MoMo/bank hoặc order không có marker tương ứng.
- Giữ shared Button/Alert, field semantics, live status, keyboard/focus, responsive và reduced-motion rules bên dưới.

## Hướng nghệ thuật

Gợi không khí showroom nội thất hiện đại ban ngày: nền thoáng như tường vôi sáng, màu xanh rừng đậm làm điểm điều hướng, một lượng nhỏ màu walnut làm dấu vật liệu. Ảnh nội thất thật là điểm nhấn duy nhất; form và bảng quản lý gọn, đọc nhanh, không biến mọi nhóm thành card giống nhau.

**Cập nhật theo chỉ dẫn trực tiếp của chủ dự án — 2026-11-11:** ảnh đăng nhập/đăng ký tại `client/public/auth-interior.png` thay illustration cũ trong `AuthLayout`. Đây là ảnh trang trí dùng chung cho `/login` và `/register`; không thay đổi nội dung hay hành vi xác thực. Chú thích đã nằm trong ảnh được giữ trên desktop; ở mobile ảnh bị crop nên dùng caption HTML hiện có.

**Storefront feature `004`**: catalog demo dev dùng ảnh tham khảo từ Nhà Xinh đã lưu cục bộ và phục vụ qua API; ảnh có thể không đúng mẫu hàng trong dữ liệu. Đây là ngoại lệ dữ liệu demo, không phải nguồn ảnh production đã chốt; không khẳng định quyền sử dụng đã được thẩm định độc lập. Ảnh sản phẩm dùng alt text nêu nguồn/ảnh tham khảo và có fallback khi thiếu hoặc hỏng.

**Cập nhật hero trang chủ — 2026-11-12:** ảnh phòng ăn (`home-dining-room.webp`) và góc làm việc/nghỉ cạnh cửa sổ (`home-living-room.webp`) được thay bằng ảnh mới do chủ dự án cung cấp; ảnh phòng ngủ giữ nguyên. Ba ảnh tại `client/public/home-dining-room.webp`, `home-living-room.webp` và `home-bedroom.webp` tự chuyển mỗi 5 giây. Cụm điều khiển chỉ có một nút cho mỗi ảnh, không có mũi tên hay nền capsule; các dấu chấm nằm trực tiếp trên ảnh. Dấu của ảnh hiện tại dài ra với nền trong suốt, thanh sáng chạy đầy trong 5 giây rồi slideshow chuyển tiếp. `prefers-reduced-motion: reduce` tắt tự chạy và chuyển động thanh, còn chọn ảnh thủ công vẫn hoạt động.

**Cập nhật điều khiển slideshow — 2026-11-12:** theo yêu cầu của chủ dự án, các nút chấm không hiện tooltip chữ khi rê chuột; vẫn giữ `aria-label` để tên nút được đọc bằng công nghệ hỗ trợ.

## Bảng màu

| Token | Hex | Vai trò |
|---|---|---|
| `Canvas / Sương sớm` | `#F3F6F3` | Nền trang sáng, hơi xanh xám; không dùng làm chữ. |
| `Surface / Sứ` | `#FFFFFF` | Form, menu, bảng và vùng nội dung. |
| `Ink / Gỗ cháy` | `#24332E` | Heading/body text chính. |
| `Forest / Rêu sâu` | `#24594D` | Primary button, link, selected state; chữ trắng. |
| `Walnut / Óc chó` | `#9B633A` | Accent nhỏ, icon/chi tiết vật liệu; không dùng chữ nhỏ trên nền sáng nếu chưa đo contrast. |
| `Line / Đá vôi` | `#D7E0DA` | Viền input/divider nhẹ. |

Màu trạng thái: error `#B42318`, success `#176B4D`, secondary text `#586760`. Text thường phải đạt WCAG AA 4.5:1; chữ lớn tối thiểu 3:1. Không dùng màu làm dấu hiệu duy nhất cho lỗi/trạng thái. Focus ring dùng `#24594D`, rộng 3px với offset 2px.

## Typography tiếng Việt

- Theo quyết định mới của chủ dự án, toàn site dùng stack đã có tại Admin: `system-ui, Avenir, Helvetica, Arial, sans-serif`; hệ điều hành chọn font thực tế. Không thay bằng font khác cho Storefront/Auth.
- Type scale theo Admin: body/bảng/control 14px, line-height 1.5; heading trang 24px/32px, 700; heading khu vực 20px/28px, 700; chú thích/badge 12px/16px; nút và header bảng 500. Dialog title 18px/24px, 600; input/textarea 16px trên mobile và 14px từ 768px.
- Dùng sentence case; không dùng nhãn ALL CAPS, font mono làm trang trí hoặc tô một từ trong heading để tạo điểm nhấn giả.

### Typography dùng chung — chuẩn Admin

- Các token typography nằm trong `client/src/styles/tokens.css`; quy tắc chung ở `client/src/styles/typography.css` được nạp từ entrypoint cho mọi shell, bao gồm dialog/select Radix render qua portal.
- Input, textarea, select và button kế thừa font; placeholder kế thừa font của field. Icon Lucide vẫn dùng SVG, không dùng icon font.
- Ô bảng có thể xuống dòng mã/tên/tiền dài, không thay đổi ý nghĩa dữ liệu; ký tự tiếng Việt phải được font hệ thống hiển thị đầy đủ. Các kiểm tra browser với phiên ADMIN và nội dung thực phải được ghi riêng với probe typography tổng hợp.

## Spacing, layout và hình ảnh

- Base spacing 4px: `4, 8, 12, 16, 24, 32, 48, 64px`. Form fields cách nhau 20–24px; nhóm liên quan 12–16px; section cách 32–48px.
- Trang auth desktop (>768px): shell max-width khoảng 1240px, ảnh showroom/nội thất khoảng 52%, form khoảng 48%. Ảnh crop cover, ánh sáng tự nhiên và vật liệu gỗ/linen; form rộng 380–440px, căn trái và giữa theo chiều dọc.
- Không phủ chữ cần đọc lên ảnh và không dùng ảnh làm điều kiện để hoàn thành luồng.
- Tránh gradient trang trí, bộ card lặp lại, eyebrow ALL CAPS và shadow xám mặc định. Dùng surface/divider để phân tầng khi thực sự cần.
- Ảnh phải là asset được phép sử dụng; alt rỗng nếu trang trí, mô tả tiếng Việt ngắn nếu ảnh truyền thông tin.

### Wireframe auth

Ảnh dùng chung cho `/login` và `/register` là `client/public/auth-interior.png`; desktop crop ảnh cover và không lặp caption đã có trong ảnh. Mobile ưu tiên form, dùng crop trang trí ngắn và caption HTML để giữ dòng thông điệp dễ thấy.

```text
Desktop (>768px)
┌──────────────────────────────────────────────────────────────┐
│  52% ảnh nội thất sáng          │  48% form, max 440px       │
│  gỗ/texture làm điểm nhấn        │  tên cửa hàng              │
│                                  │  heading + mô tả ngắn       │
│                                  │  email / mật khẩu           │
│                                  │  primary action             │
│                                  │  link đăng nhập/đăng ký     │
└──────────────────────────────────────────────────────────────┘

Mobile (<=768px)
┌──────────────────────┐
│ ảnh crop ngắn/ẩn     │
│ heading              │
│ email                │
│ mật khẩu             │
│ primary action       │
│ link auth còn lại    │
└──────────────────────┘
```

Mobile ưu tiên form; ảnh có thể ẩn hoặc thành crop trang trí phía trên, không đặt form bên cạnh ảnh. Hỗ trợ viewport từ 360px, padding ngang 16–20px và không tràn ngang.

## Components và tương tác

### Triển khai trong repo

- Nguồn palette, semantic shadcn aliases, font, radius và shadow là `client/src/styles/tokens.css`. Utility Tailwind tùy biến phải ánh xạ tới các biến ở đây; không khai báo lại cùng một giá trị màu/font/radius ở component.
- `client/src/styles.css` nhập token và giữ các quy tắc layout thực sự dùng chung của auth shell. Ưu tiên utility Tailwind tại JSX cho spacing/layout của section và các component riêng lẻ.
- Dùng `client/src/components/ui/` cho primitive shadcn (Button, Input, Select, Alert, Label); điều chỉnh primitive dùng chung tại đó, không sao chép markup/biến thể vào từng form.
- Dùng `FormField`/`FormMessage`/`LoadingStatus` cho field, phản hồi lỗi/thành công và trạng thái chờ; `SectionHeading` cho heading có icon; `AuthLayout` cho shell xác thực. Dùng `PasswordInput` cho mật khẩu để giữ accessible show/hide.
- Nút hiện/ẩn của `PasswordInput` nằm chìm trong cùng ô mật khẩu: chỉ icon, không viền hoặc nền nút riêng ở trạng thái thường/hover/pressed; phần chữ nhập chừa chỗ cho target 44×44px. Căn giữa bằng vị trí `inset-y` và margin tự động, không dùng translate dọc bị kiểu nhấn của Button ghi đè; icon không dịch chuyển lúc nhấn. Giữ `aria-label`, `title`, `aria-pressed`, focus ring và trạng thái disabled khi ô nhập bị khóa; áp dụng từ component dùng chung cho login/register/đổi mật khẩu/tạo STAFF.
- Danh sách Admin dùng `ListPagination` và tùy chọn 10/20/50 dòng, mặc định 10; lọc và trang giữ trên URL, đổi số dòng đưa danh sách tương ứng về trang đầu. Không thêm đường kẻ ngang trang trí dưới header trang danh mục, sản phẩm, tài khoản và kho.
- Riêng `/products`, card sản phẩm có nền Surface, viền Line, radius token, ảnh 4:3 và hover/focus rõ; không gạch chân tên/mã/giá hoặc liên kết trong cây danh mục. Nhóm cha dùng button mũi tên riêng để thu gọn, không kích hoạt lọc; nhóm chứa lựa chọn trong URL tự mở khi điều hướng. Trên mobile có control thu gọn toàn cây.
- Nút yêu thích dùng chung trên product card là trái tim icon-only phủ ở góc trên bên phải vùng ảnh; không thêm hàng chữ “Yêu thích” bên dưới card. Trong Recently Viewed, nút X bỏ mục lịch sử ở góc trên trái, cùng hàng đối diện với trái tim. Hai control dùng shared Button với Surface/Line tokens, target tối thiểu 44×44px, `aria-label`, `title`, focus-visible và pressed/loading/error rõ; lỗi được công bố và không giả báo thành công. Guest điều hướng yêu thích bằng Link đăng nhập; STAFF/ADMIN không thấy chức năng CUSTOMER.
- Dùng Lucide React cho icon; icon trang trí phải `aria-hidden`, còn control có tên truy cập được.
- Dùng `client/src/components/ui/dialog.tsx` cho modal; giữ heading/description có nhãn, focus trap và focus-return từ Radix. Dialog có nội dung dài phải giới hạn chiều cao và cuộn trong hộp thoại; overlay dùng nền token `Ink`, có thể bật `backdrop-blur-sm` theo ngữ cảnh mà không thêm animation nền/trang trí.
- Trước khi thêm component hoặc CSS, tìm kiếm cách dùng hiện có và mở file thực tế. Tạo abstraction chỉ khi có cách dùng lặp lại hoặc primitive dùng chung rõ ràng.
- CSS module/page stylesheet chỉ thêm khi có quy tắc khó diễn đạt gọn bằng Tailwind (ví dụ art/background, breakpoint/layout đặc thù hoặc autofill). Scope selector vào component/page, tái sử dụng token CSS và xóa stylesheet/import cùng lúc khi migration xong.
- Không giữ CSS class không còn được dùng, không đặt style giao diện chung tại một component cụ thể, và không dùng giá trị màu/font/radius tùy tiện trong JSX/CSS khi đã có token tương ứng.

Ví dụ: form dùng `<FormField>` + shadcn `<Input>`; lỗi dùng `<FormMessage>`; section ADMIN dùng `<SectionHeading>` và Tailwind `border-t border-border pt-...`; sửa appearance của mọi nút tại `components/ui/button.tsx`.

## Ba shell ứng dụng — feature `004-role-based-layouts`

Các shell là route layouts thực tế, dùng `<Outlet>` và route tree trong `client/src/App.tsx`:

| Layout | Routes hiện dùng | Quy ước |
|---|---|---|
| `StorefrontLayout` (`client/src/layouts/StorefrontLayout.tsx`) | `/`, `/products`, `/products/:slug`, `/account`, `/wishlist`, `/recently-viewed`, `/checkout`, `/orders`, `/orders/:orderId`, `/payments/simulator/:orderId` | Guest/CUSTOMER/STAFF trên storefront; `/account` CUSTOMER có sidebar/profile/địa chỉ và preview đơn gần đây/Wishlist/Recently Viewed, STAFF có hồ sơ và link kho. Wishlist/account history yêu cầu CUSTOMER; guest `/recently-viewed` dùng local history. ADMIN được chuyển về `/admin` trước khi shell render, kể cả khi mở URL trực tiếp. |
| `AuthLayout` (`client/src/components/AuthLayout.tsx`) | `/login`, `/register` | Chỉ guest thấy form; CUSTOMER/STAFF đã đăng nhập về landing/safe return, ADMIN về `/admin` trước khi AuthLayout/form render. Đăng ký vẫn không tự đăng nhập. |
| `AdminLayout` (`client/src/layouts/AdminLayout.tsx`) | `/admin`, `/admin/accounts`, `/admin/catalog/**`, `/admin/inventory/**`, `/admin/shipping`, `/admin/orders`, `/admin/orders/:orderId` | Workspace ADMIN-only; sidebar chỉ Admin routes; logo về `/admin`; topbar chứa identity và logout thật, không có link Storefront/Auth hoặc `/account`. Decision 19 đã được import vào dev `furniture_dev`; production chưa được nạp catalogue. |
| `StaffInventoryLayout` (`client/src/layouts/StaffInventoryLayout.tsx`) | `/staff/inventory/**` | Workspace hẹp chỉ có tổng quan kho, phiếu nhập/xuất và lịch sử; không dùng AdminLayout. STAFF login mặc định vẫn tới `/account`; link từ account vào kho và link quay lại account. |

### Storefront shell

- Header desktop nằm trong container căn giữa của Storefront, có brand, search field giới hạn độ rộng vừa phải và account/role actions; category navigation ở hàng riêng. Không để search tự giãn chiếm hầu hết header.
- Từ desktop breakpoint, menu danh mục dùng disclosure “Danh mục” mở thành nhóm cột: category cha có link tới nhánh và các link lá thụt cấp dưới; category không có con là link trực tiếp. Ở viewport hẹp, cùng dữ liệu hiển thị trong drawer theo nhóm cha/con. Không dẹt cây thành một danh sách đồng cấp. Category filtering giữ `categoryId`/`q` trong URL và dùng API semantics hiện có.
- Trang chủ có hero slideshow từ ba ảnh chủ dự án cung cấp, tự chuyển mỗi 5 giây; chỉ có một dấu chọn cho mỗi ảnh, không có mũi tên hay nền đặc. Dấu ảnh hiện tại dài ra và thanh sáng lấp đầy trong suốt 5 giây trước khi chuyển; reduced motion tắt autoplay/tiến trình chuyển động. Heading rõ và CTA “Khám phá sản phẩm” tới `/products`; bên dưới là nhóm danh mục cha/con và product grid lấy từ API thật. Không thêm ưu đãi, review, doanh số, số liệu hay mô tả chất lượng không có nguồn.
- Home/list dùng cùng product card và nhịp typography/spacing: ảnh có tỉ lệ nhất quán, tên/mã/giá đọc theo thứ bậc; giá dùng DTO API và ghi “Từ” khi có price range. Detail giữ gallery bên cạnh thông tin/biến thể trên desktop, xếp dọc ở mobile; thumbnail, SKU, giá và variant disabled giữ nguyên behavior feature 003.
- Home/list/detail dùng loading, empty, retry/error và broken-image fallback hiện có. Product detail có Add to cart chỉ cho biến thể/catalog đang active theo feature 006, có server stock rejection sát action và mở shared drawer chỉ sau success. Không hiển thị số tồn trên public catalog và không có checkout CTA.
- Drawer dùng `Dialog` primitive chung trong `client/src/components/ui/dialog.tsx`; tại viewport hẹp, menu chứa sản phẩm, danh mục thật và link account phù hợp role. Search vẫn là field dùng chung, không nhân đôi form.

### Account và đơn hàng CUSTOMER

- `/account` là trang tổng quan responsive: CUSTOMER thấy sidebar tới hồ sơ, đơn hàng, sản phẩm vừa xem và yêu thích; dashboard chia thông tin cá nhân/địa chỉ khỏi vùng tóm tắt Wishlist/Recently Viewed có số lượng và ảnh xem trước, cùng ba đơn gần nhất. STAFF chỉ thấy hồ sơ và link kho. ADMIN không render Storefront.
- CUSTOMER `/orders` và `/orders/:orderId` dùng cùng thứ bậc heading, status badges và desktop list/detail split như workspace Admin; giữ nguyên các trường CUSTOMER hiện có. Danh sách giữ năm cột user-facing mã đơn/ngày/trạng thái/tổng/chi tiết; payment/refund vẫn nằm trong trạng thái phụ, không thêm cột Admin-only. Chi tiết giữ người nhận, địa chỉ/ward snapshot, payment/receipt/refund của chính đơn và quyền thao tác CUSTOMER. Không render Admin-only actions; danh sách có “Quay lại tài khoản”, chi tiết có “Đơn hàng của tôi”.
- `/wishlist` và `/recently-viewed` dùng SectionHeading có icon và link “Quay lại tài khoản” cho CUSTOMER; bỏ điều hướng ngang qua lại giữa hai collection. Guest Recently Viewed quay lại cửa hàng.
- CUSTOMER có thêm một panel địa chỉ giao hàng mặc định; STAFF không render panel này. Email lấy từ hồ sơ và chỉ đọc; người nhận, số điện thoại, tỉnh/thành, phường/xã và địa chỉ cụ thể dùng shared `FormField`, `Input`, `Select`, `Button` và `FormMessage`. Tỉnh/thành liệt kê toàn bộ catalogue hiện hành kể cả nơi chưa có phí; checkout vẫn chỉ cho chọn nơi đang phục vụ.
- Khi đổi tỉnh/thành, xóa ward draft ngay trước khi tải lựa chọn mới. Loading, lỗi/tải lại, lỗi lưu và thành công là các trạng thái riêng; lưu lỗi phải giữ nguyên nội dung để thử lại. Địa chỉ cũ thiếu ward yêu cầu chọn lại; không lưu địa chỉ/email vào Web Storage.
- Phần đơn hàng dùng owner-scoped `GET /api/orders`, trạng thái loading/empty/error/retry riêng, gắn nhãn dữ liệu mô phỏng theo DTO và không đưa thông tin thanh toán/hoàn tiền vào một trạng thái chung.
- “Tất cả đơn hàng” mở `/orders`; danh sách có link về `/account`. Giữ các URL `/orders` và `/orders/:orderId` để direct navigation, tải lại, lịch sử trình duyệt và authorization hiện có tiếp tục hoạt động.
- Hồ sơ và danh sách dùng Surface có border/padding; status badge chỉ hiển thị thông tin, link có dấu hiệu thường trực và action dùng button. Trên mobile, mỗi đơn xếp thành block có nhãn/chi tiết dễ đọc thay vì ép bảng hẹp.
- Nút đăng xuất đặt bên phải tiêu đề hồ sơ trên cùng một hàng khi đủ chỗ; ở màn hình hẹp được phép xuống hàng, không làm tràn ngang.
- Đổi mật khẩu được mở bằng button từ mục bảo mật tài khoản, không đặt các trường mật khẩu trực tiếp trên trang. Dùng shared `Dialog`, `PasswordInput`, `FormField`, `FormMessage` và `LoadingStatus`; dialog có mật khẩu hiện tại, mật khẩu mới và xác nhận, hỗ trợ keyboard/focus và cuộn vừa viewport mobile.

### Cart — feature `006-shopping-cart`

- `/cart` nằm trong StorefrontLayout; guest/CUSTOMER dùng cùng lối vào giỏ ở header, icon-only trên mobile có accessible name/title và số lượng chỉ là thông tin đọc.
- Desktop tách danh tính sản phẩm, số lượng, giá hiện hành và trạng thái/thao tác thành các vùng thẳng hàng có separator; mobile xếp thành block có label, ảnh/fallback, số lượng và nút xóa riêng, không ép bảng ngang.
- Ảnh dùng URL public hiện tại từ API; dòng hidden/unavailable chỉ dùng snapshot được giữ trong cart, không lộ ảnh/catalog hiện tại. Khi thiếu hoặc tải ảnh lỗi, dùng fallback `CatalogImage`/`BrokenImageFallback` đã có.
- Tạm tính nêu rõ phạm vi dòng được tính, không thêm nút checkout hoặc tuyên bố giữ tồn. Loading, lỗi, context reset và mutation success/error hiển thị thành trạng thái riêng; lỗi không biến thành thành công giả.
- Thay đổi số lượng/xóa là button; liên kết sản phẩm và tiếp tục mua sắm là link thường trực. Quantity có label/error association, live status cho mutation và controls dùng được bằng bàn phím tại 360px/desktop.
- Cart và trang chi tiết dùng chung `client/src/components/QuantityStepper.tsx` với nút giảm/tăng, input số nguyên và label bền vững. Ba phần −/số lượng/+ ghép liền nhau, cùng kích thước tối thiểu 44×44px, chỉ bo góc ngoài; chữ số căn giữa và input không dùng spinner của `type=number`. Nút giảm bị khóa ở 1; nút tăng bị khóa tại giới hạn int64. Giá trị nhiều chữ số vẫn có thể nhập/chọn, có title đầy đủ và cần được kiểm tra không bị che tại viewport dùng thật. Trang chi tiết chỉ đổi lượng muốn thêm; chưa gọi cart API cho tới nút Add.
- Trên `/cart`, +/-/nhập số chỉ đổi draft; Enter/blur không tự lưu. Phía trên list chỉ có số lượng dòng sản phẩm; khu vực dưới sản phẩm cuối cùng chứa trạng thái đang lưu/thành công/lỗi chung, “Có thay đổi chưa lưu”, giải thích tổng tiền theo lượng đã lưu và nút “Cập nhật giỏ hàng”. Nút căn trái desktop, full-width trên mobile; disabled khi clean, input sai hoặc đang gửi. Lỗi riêng vẫn nằm dưới dòng tương ứng, giữ draft và có hành động tải lại rõ ràng.
- Dùng shared `useUnsavedNavigationGuard` + `UnsavedNavigationDialog` để giữ/bỏ đúng draft khi link nội bộ hoặc Back/Forward; beforeunload cảnh báo reload/close. Xóa dòng chỉ bỏ draft của dòng đó, giữ draft các dòng còn lại.
- Trên desktop, cột định danh, số lượng, đơn giá, thành tiền và thao tác xóa giữ thẳng hàng. Cảnh báo giá/tồn/trạng thái và lỗi mutation nằm thành vùng rộng toàn hàng bên dưới, không chen vào cột dữ liệu; trên mobile các trường xếp thành block có nhãn.
- Header cart action mở mini-cart drawer dùng Radix Sheet, không đổi URL. Drawer rộng 380–440px desktop, vừa viewport mobile; overlay tối theo token Ink, header/close riêng, danh sách cuộn và footer cố định. Loading, empty, error/retry, populated là các trạng thái riêng; empty không có subtotal/View cart; lỗi tải không được trình bày thành empty. “Xem giỏ hàng” mới đóng drawer và điều hướng `/cart`.
- Drawer dùng chung CartProvider với header badge, product detail và `/cart`; mở từ header phải GET cart mới nhất, add thành công mới mở, add lỗi không mở. Remove dòng cuối chuyển ngay sang empty. Dialog modal phải khóa scroll nền, trap/restore focus, đóng bằng Escape/overlay và tắt chuyển động khi `prefers-reduced-motion`.
- `/cart` desktop đặt danh sách bên trái và “Tóm tắt giỏ hàng” bên phải; mobile xếp danh sách trước summary. Summary chỉ dùng eligible subtotal do backend trả; nếu loại dòng do giá thiếu phải nói tổng chưa đầy đủ, không coi null là 0. Với giỏ không rỗng, “Tiến hành đặt hàng” chỉ mở bước quote/review `/checkout`; guest trở lại trang này sau khi đăng nhập. Không hiện shipping/free shipping/final total khi chưa có dữ liệu.
- Khi thêm/tăng bị backend từ chối do tồn, cạnh nút “Thêm vào giỏ” nêu lượng có thể bán hiện tại, số đang có trong giỏ và lượng tối đa còn thêm; dùng đúng dữ liệu lỗi có cấu trúc từ API. Giữ nguyên giỏ và đóng drawer. Dòng bị vượt tồn từ trước có thể giảm hoặc xóa; tăng thêm bị từ chối.

### Admin workspace

- Desktop có sidebar thường trực bên trái, topbar với breadcrumb, identity ADMIN và nút “Đăng xuất”; vùng route rộng dùng cho cây danh mục, danh sách sản phẩm/SKU và account management hiện có. Logo luôn về `/admin`. Chiều rộng, gutters và breakpoint được đặt bằng Tailwind utilities trong layout/page JSX; không chép số token vào stylesheet trang.
- `/admin` dùng header `SectionHeading` như trang Kho và tám thẻ điều hướng tới Danh mục, Sản phẩm, Kho, Vận chuyển, Đơn hàng, Thanh toán, Hoàn tiền, Tài khoản theo thứ tự sidebar. Sidebar và thẻ dùng chung cấu hình route/tên/icon; các thẻ là link tới route hiện có. Không có metric, chart, count tổng hợp hoặc placeholder CTA.
- `/admin/accounts` ghép form tạo STAFF với danh sách CUSTOMER/STAFF và filter/status controls hiện có. Không đưa ADMIN thành lựa chọn đích hay quyền đổi trạng thái ADMIN.
- Sidebar route active và breadcrumb dùng state từ React Router. Không có navigation link sang Storefront/Auth/account cá nhân; ADMIN vào các route đó được chuyển về `/admin` sau khi xác minh phiên. Trang Admin không hợp lệ/không đủ quyền không làm lộ DTO; backend vẫn kiểm tra quyền cho mọi API.
- Logout gọi API hủy session server-side. Chỉ sau khi xác nhận thành công mới clear user/CSRF state và replace tới `/login`; nếu lỗi, giữ màn hình Admin, hiển thị lỗi và cho thử lại.

### Shipping configuration — feature `007-checkout-orders`

- `/admin/shipping` là màn hình ADMIN-only đã triển khai một phần. Giữ hai tập dữ liệu rõ ràng, không nhập chung một list: khu vực giao hàng (tỉnh/thành, phí nền VND, trạng thái phục vụ) và nhóm vận chuyển (code/tên, phụ phí mỗi đơn vị VND, trạng thái hoạt động). Danh mục địa phương là tham chiếu versioned độc lập. Catalogue Decision 19 gồm 34 tỉnh/thành đã được import/activate vào dev `furniture_dev`; production chưa được nạp catalogue. Phí nền và trạng thái phục vụ vẫn chưa được cấu hình, không tự thay bằng mức phí hoặc trạng thái giả.
- Mỗi tập dùng bảng có cột/nhãn dễ quét và shared add/edit dialog. Desktop và mobile đều giữ header/cột thẳng hàng, trạng thái tách khỏi action và có row separators; mobile cuộn ngang trong khung bảng. Form/list độc lập dùng Surface, border và spacing token.
- Gán transport group trong dialog SKU/variant hiện có; SKU chưa gán group phải hiển thị rõ “Chưa chọn nhóm vận chuyển”, không tự gán. Group inactive vẫn là thông tin trạng thái, không trình bày badge như control; ADMIN chỉnh bằng action có label riêng.
- Dialog giữ label/error association, zero fee giải thích là miễn phí đã cấu hình, phân biệt với dữ liệu còn thiếu; giữ draft và thông báo lỗi khi validation/API thất bại; dirty-close cần xác nhận. Icon-only action có `aria-label`, tooltip, focus-visible và target tối thiểu 44×44px.
- Checkout quote trình bày riêng tiền hàng, base fee (một lần), surcharge theo từng SKU/quantity và tổng phí/tổng thanh toán. Không gộp breakdown thành một giá khó đối chiếu; lỗi thiếu/unserved locality hoặc thiếu/inactive group nêu hành động sửa dễ hiểu. Quote/review UI đã có; không có thao tác đặt hàng hoặc thanh toán trước handoff thật.
- Checkout CUSTOMER tự điền địa chỉ mặc định đã lưu nếu locality đó còn được phục vụ; nếu không, giữ các trường địa chỉ còn lại nhưng yêu cầu chọn lại tỉnh/thành hiện hành. Checkbox lưu địa chỉ làm mặc định mặc định không chọn; chỉ lưu sau khi tạo order thành công. Nếu lưu thất bại, hiển thị lỗi/thử lại riêng, không làm sai trạng thái đơn. Không lưu địa chỉ trong Web Storage; snapshot order không đổi khi địa chỉ mặc định tài khoản được cập nhật.
- Dùng palette/type/radius/shadow từ `client/src/styles/tokens.css`, Tailwind utilities, shared shadcn primitives, shared Button/Alert/FormField và Lucide; không thêm bộ CSS/controls riêng theo trang. Kiểm tra viewport 1280px/360px, keyboard, focus, loading/disabled/error và `prefers-reduced-motion` khi triển khai.

### Inventory workspaces — feature `005-inventory-management`

- ADMIN quản lý kho trong AdminLayout: `/admin/inventory`, `/admin/inventory/opening`, `/admin/inventory/receipts`, `/admin/inventory/issues`, `/admin/inventory/movements` và `/admin/inventory/adjustments`. ADMIN có tồn đầu kỳ và điều chỉnh/đảo; posted vouchers không có thao tác sửa hoặc xóa.
- STAFF dùng riêng `/staff/inventory/**` cho số dư/lịch sử và phiếu nhập/xuất thường. STAFF không thấy route/menu Admin; chỉ có thể sửa, ghi sổ hoặc hủy phiếu nháp do chính mình tạo. Việc phân công công việc kho diễn ra ngoài ứng dụng.
- Mỗi dòng số dư tách “Tồn thực tế”, “Đang giữ” và “Có thể bán”. SKU `OPENING_PENDING` hiện nhãn chưa ghi nhận tồn đầu kỳ, không hiển thị số 0 nội bộ như tồn thực tế. Chỉ ADMIN khởi tạo tồn đầu kỳ từ số đếm kiểm kê; zero là một số đếm hợp lệ.
- Lịch sử kho của ADMIN/STAFF nhận cả biến động giữ và giải phóng giữ hàng cho đơn, kể cả tác nhân hệ thống; không coi bản ghi hợp lệ từ API là lỗi tải trang. Với hai loại này hiển thị thay đổi lượng **đang giữ** (`deltaReserved`) thay vì `+0` tồn thực tế, và nhãn nguồn gồm đơn hàng hoặc phiếu. Không suy ra tồn thực tế đã giảm khi mới giữ hàng.
- Màn hình phiếu và lịch sử dùng filter/search có label, field errors liên kết đúng input, loading/empty/error/retry/conflict/success rõ ràng. Phiếu nháp và đã ghi sổ có action khác nhau; không báo thành công khi API từ chối.
- Danh sách kho Admin nhiều trường giữ bảng và header/cột thẳng hàng, SKU/quantity/status/actions phân biệt và có row separators; mobile cuộn ngang trong khung. Workspace STAFF giữ cách trình bày riêng hiện có. Form/list độc lập dùng Surface, border và spacing token; dùng shared Button, Select, Input, FormField/FormMessage, Lucide và focus-visible.
- Tất cả mutation kho được backend authorize theo role, trạng thái phiếu và quyền sở hữu nháp; việc ẩn link ở UI không phải cơ chế phân quyền. Feature kho không tạo/giải phóng checkout holds, không có đơn hàng, payment, refund hoặc multi-warehouse.

### Responsive navigation và bàn phím

- Storefront chuyển navigation chính thành drawer trên breakpoint mobile/tablet đang dùng trong JSX; Admin đổi sidebar sang drawer đến trước desktop breakpoint. Cả hai dùng Radix Dialog modal và wrapper dùng chung, không tự viết focus trap riêng. Admin topbar giữ nút “Đăng xuất” trên mobile và không có entry Storefront.
- Trigger có accessible name và `aria-expanded`; dialog có title/description, link active có `aria-current`, item đóng drawer khi chọn. Tab focus ở trong modal; Escape/close đóng và trả focus về trigger; focus-visible phải nhìn thấy. Giữ target tối thiểu theo hướng dẫn Buttons.
- Kiểm tra layout tại 1280×800 và 360×800; ở tablet, nội dung chuyển sang drawer/full-width phù hợp từng shell. Tránh overflow ngang; tôn trọng reduced-motion và giữ thứ tự đọc/keyboard hợp lý.
- Browser Back/Forward revalidates `/api/auth/me`; khi session hết hạn hoặc account bị vô hiệu hóa, role-only navigation và protected content được xóa/ẩn trước khi xác thực lại. Lỗi kết nối auth giữ thông báo retry thay vì đoán rằng người dùng đã signed out.

### Buttons

- Primary: Forest nền đặc, chữ trắng, cao 48px, radius 8px; một primary action cho mỗi form.
- Secondary/outline: nền Surface hoặc Surface muted cùng viền rõ theo token; dùng cho hành động phụ, thêm/sửa/đóng hoặc thao tác bật/tắt có thể đảo lại.
- Destructive: nền/viền/status Error và chữ đủ tương phản; chỉ dùng cho hành động phá hủy hoặc vô hiệu hóa, có confirm state nêu rõ account/role.
- Mọi `Button` ở trạng thái bình thường phải nhìn như control có thể bấm; không dùng text màu link và hover làm affordance duy nhất. Ghost dùng có chủ đích trong vùng chrome nhưng vẫn giữ hit area/focus rõ.
- Hover/active tăng contrast và có pressed feedback, không làm layout dịch chuyển. Loading đổi nhãn/trạng thái, có thể disable để chống gửi lặp; disabled có nền/viền/chữ riêng, không chỉ giảm opacity hoặc đổi cursor.
- Target tương tác tối thiểu 44×44px; nút chính full width trên mobile.

### Links, icon actions và status badges

- Dùng `<button>`/shared `Button` cho hành động và `<Link>/<NavLink>` cho điều hướng. Link trong nội dung/list phải khác text thường ngay khi chưa hover bằng màu hoặc underline; các entry trong nav cần cấu trúc/selected state phù hợp.
- Status badge là dữ liệu chỉ đọc: dùng nền/chữ status token và nhãn đầy đủ; không thêm hover, cursor-pointer, focus hoặc style giống nút.
- Control chỉ có icon phải có `aria-label`, tooltip native `title` hoặc shared Tooltip, focus-visible và target đủ lớn. Icon trang trí đặt `aria-hidden`; ưu tiên icon+nhãn cho hành động nhạy cảm như ẩn/bật, xóa tham chiếu hoặc logout.

### Management tables and panels

- Danh sách quản trị nhiều trường dùng cột semantic rõ và thẳng hàng theo header; mặc định phân chia `Tên`, `Trạng thái`, `Thao tác` phù hợp dữ liệu. Có row separators, padding hàng đủ rộng và không ép action sát với badge/nội dung.
- Cây cha–con thể hiện bằng nested rows/list, indentation và marker/icon phân cấp; nếu một hàng được chọn để sửa, dùng selected background/border ổn định và biểu diễn trạng thái chọn accessible.
- Danh sách Admin giữ cùng một bảng ở desktop và mobile; khung bảng cuộn ngang trên mobile và không làm tràn toàn trang. Mỗi bản ghi là một hàng, hành động có cột cuối; loading/empty/error nằm trong khung bảng. Các workspace ngoài Admin giữ responsive behavior theo contract riêng.
- Panel độc lập chứa form/list dùng Surface, border và padding chung. Không bọc mọi đoạn text thành card; card dành cho nhóm nội dung hoặc hành động cần vùng làm việc riêng.
- Helper text hướng người dùng bằng hành động khả thi, ví dụ “Chuyển sản phẩm sang danh mục lá khác trước khi thêm nhánh con.” Không hiển thị chi tiết kỹ thuật như “backend kiểm tra lại khi lưu”.

### Admin row action menus — owner refinement 2026-11-18

- Mọi cột `Thao tác` trong bảng Admin dùng chung `AdminTableActions`: giữ một thao tác chính nhìn thấy trực tiếp; đưa các thao tác phụ còn hợp lệ vào nút `⋯`. Nếu dòng chỉ có một thao tác, hiển thị trực tiếp và không thêm menu; nếu không có action hợp lệ thì hiển thị `—`.
- Cột căn phải; nút chính và menu trigger cùng một hàng, không wrap, gap 6–8px. Desktop control cao 32px, chữ 13–14px, icon 16px; mobile hit area tối thiểu 40px và card giữ action group riêng.
- Dropdown dùng Radix `DropdownMenu` trong Portal, canh phải sát trigger và collision handling để tự lật khi gần mép; không đặt trong overflow container. Giữ chiều cao dòng cố định. Bàn phím dùng menu semantics, phím mũi tên, Enter/Space và Escape; Escape/focus close trả focus về trigger.
- Menu action gọi lại handler/dialog hiện có. Khi mở dialog từ menu, truyền trigger menu vào dialog để giữ focus-return; dialog lỗi/pending/confirm không đổi. Sau mutation giữ filter/query/page và chỉ clamp page khi dữ liệu không còn đủ.
- Hành động nguy hiểm nằm cuối menu, có separator và semantic error color. Chỉ render thao tác phù hợp trạng thái/role; không tạo menu thừa cho dòng một thao tác.

### Catalog tree and text tabs — owner refinement 2026-11-18

- Cây danh mục dùng ChevronRight khi nhánh đóng và ChevronDown khi mở, icon 16px cùng màu chữ. Chevron là nút nền trong suốt, không viền/bóng/khung; có label theo tên danh mục, `aria-expanded` và focus-visible. Dùng button native để hỗ trợ Enter/Space; danh mục lá giữ placeholder cùng chiều rộng chevron và indentation cấp cha–con.
- Cây tải lần đầu với tất cả nhánh cha thu gọn; ADMIN mở các nhánh cần xem. Có thể mở nhiều nhánh cùng lúc; giữ expanded IDs qua lần nạp lại dữ liệu trong cùng màn hình. Search tự mở nhánh chứa kết quả; khi xóa search, trở về trạng thái mở/thu trước search.
- Tab catalog là một hàng tab chữ 14px theo font Admin, không nền/khung từng tab; tab active đậm màu Forest và gạch chân 2px, inactive dùng Secondary Text, một đường Line mảnh kéo hết thanh tab. Giữ khoảng cách dọc quanh thanh gọn, không thêm padding/margin cao; mỗi tab vẫn giữ hit area tối thiểu 44px. Mobile cho cuộn ngang cục bộ nếu hẹp; không để overflow dọc sinh thanh cuộn dọc ở tablist.
- Dùng `role=tablist`/`role=tab`, `aria-selected`, panel liên kết, roving tabindex và ArrowLeft/ArrowRight/Home/End. Chọn tab cập nhật URL như hành vi hiện có; direct/reload/Back/Forward khôi phục đúng tab, filter và page.

### Admin category lifecycle — owner refinement 2026-11-17

- `/admin/catalog/categories` chỉ có danh sách chính và tab “Đã lưu trữ”; không có action Ẩn/Bật, badge “Đang ẩn” hoặc filter trạng thái ẩn. Category visibility cũ vẫn được backend giữ và dùng để ngăn storefront công khai dữ liệu legacy; đây không phải control quản trị ở màn hình này.
- Phân trang cây danh mục hoạt động theo số danh mục gốc, không theo tổng số dòng đang mở rộng. Mỗi trang hiển thị tối đa số root đã chọn (mặc định 10); khi root được mở, hiển thị toàn bộ child của root đó, dù tổng số dòng nhìn thấy lớn hơn page size. Summary và selector nêu rõ đang đếm danh mục gốc.
- “Lưu trữ” trên danh mục cha mở preview toàn nhánh, nêu các danh mục con bị ảnh hưởng. Sản phẩm đang bán ở bất kỳ cấp nào hiển thị tên/mã và danh mục đang chặn, kèm link có nhãn rõ để mở danh sách sản phẩm theo danh mục đó. Confirm bị khóa khi còn blocker hoặc preview chưa tải xong.
- Dùng một xác nhận để gửi archive whole branch. Backend recheck; nếu có thay đổi, hiển thị blocker mới và không giả thành công. Khi thành công, mọi danh mục chưa archived trong nhánh cùng audit được lưu nguyên tử.
- Dữ liệu category từng ẩn giữ ngoài storefront qua rà soát, archive và restore. Legacy branch bị product chặn phải nêu cách chuyển sản phẩm trước khi thử lại; không tự bật lại `isActive`.

### Admin product actions — owner refinement 2026-11-18

- Product/SKU list giữ “Sửa” hoặc “Khôi phục” làm action chính; Lịch sử, bật/tắt và Lưu trữ vào menu `⋯`. “Lưu trữ” ở cuối menu với separator và semantic error color. “Khôi phục” vẫn là action chính xác nhận, không nằm sau menu khi đó là thao tác thường dùng duy nhất.
- Bảng sản phẩm dùng `table-fixed` với tỷ lệ cột chia hết bề ngang, gồm cột Thao tác vừa đủ cho action group; không để Trạng thái hoặc Thao tác hút phần lớn khoảng trống.
- Category root menu có “Thêm danh mục con”, “Xem lịch sử” và cuối menu “Lưu trữ”; category leaf chỉ hiện thao tác được phép. Category archived hiển thị “Khôi phục” trực tiếp và “Xem lịch sử” trong menu.

### Search, filters and pagination on lists

- Dùng shared `client/src/components/ListPagination.tsx` cho summary “Hiển thị X–Y trên N kết quả” và điều hướng trang. Control có label, hỗ trợ bàn phím, trạng thái disabled rõ; nếu có page-size selector thì dùng lựa chọn được contract của danh sách cho phép.
- Mọi điều kiện tìm kiếm trong form chỉ được áp dụng khi submit toàn bộ form. Từ khóa, select, trạng thái, danh mục và ngày đều là draft; khi sửa draft không đổi URL, bảng, trang hiện tại hoặc phát request lọc/tìm kiếm.
- Bấm nút chữ “Tìm kiếm” hoặc Enter trên ô tìm kiếm áp dụng đồng thời toàn bộ draft bằng một lần cập nhật URL và một lần tải/lọc; filter mới đưa đúng danh sách về trang 1. Enter dùng để chọn giá trị ở select/date không được submit form. Nút x trong ô từ khóa chỉ xóa từ khóa draft.
- Phân trang, page size và sắp xếp chỉ dùng điều kiện applied hiện có; không kèm theo draft đang chỉnh dở. URL là nguồn applied: tải trực tiếp, reload, Back/Forward đồng bộ cả draft lẫn applied. “Xóa bộ lọc” reset toàn bộ draft/applied và trang về mặc định, trong một lần cập nhật.
- Catalog storefront chỉ cho sắp xếp theo giá tăng/giảm; đổi lựa chọn là draft và không đổi URL hoặc tải lại danh sách cho tới khi bấm nút “Áp dụng”.
- Ignore kết quả request cũ khi một query đã submit mới bắt đầu. Có trạng thái rỗng riêng; nút submit và nút xóa đặt cuối form sau toàn bộ ô nhập/bộ lọc, xếp dọc trên mobile, và nút submit phải có chữ hiển thị.
- Lưu query/page/filter trong URL khi danh sách là nơi tra cứu thường xuyên hoặc cần reload/back/share link; mỗi bảng độc lập trên cùng trang phải có query-key prefix riêng. Giữ query khi mở chi tiết rồi quay lại sau khi thao tác.
- Danh sách lớn phải tìm/lọc/count/sort/page ở server; không lọc dữ liệu của trang hiện tại như thể đó là toàn bộ danh sách. Chỉ dùng client-side search/paging khi endpoint trả đầy đủ tập dữ liệu vốn nhỏ/cố định, như catalogue 34 tỉnh/thành. Không mở rộng role chỉ để hiển thị control.
- Filter chỉ dùng trạng thái/dữ liệu đã có. Không thêm payment-status filter khi API không trả payment status; không suy diễn “đã thanh toán” từ trạng thái đơn.

### Dialogs, compact forms and confirmations

- Tạo STAFF và các tác vụ thêm/sửa ngắn dùng `Dialog` dùng chung; đặt trigger ở header hoặc action group, không chèn form giữa/bên dưới danh sách. Các trang có nhiều trường hoặc nhiều dòng dữ liệu vẫn dùng route riêng.
- Form trong dialog phải có title/description, label và error gắn đúng field, trạng thái đang lưu để chống submit lặp, giữ draft khi validation/API lỗi, và xác nhận bỏ nội dung khi người dùng đóng dialog đang có thay đổi.
- Focus trap do Radix quản lý. Khi đóng, focus trở lại trigger còn hiển thị; nếu thao tác làm trigger biến mất hoặc đổi chế độ responsive, chuyển focus tới heading/điểm thao tác thay thế đang hiển thị. Không chọn bản trigger đang bị ẩn trong desktop/mobile tree đồng thời render.
- Dialog xác nhận phải nêu tên/mã đối tượng và tác động cụ thể. Hủy phiếu nói rõ số dư có đổi không; ghi sổ nêu các SKU/số lượng và phần tồn/lượng giữ chịu ảnh hưởng; đổi trạng thái nêu tài khoản, vai trò và hệ quả đăng nhập.
- Theo owner refinement 2026-11-18, mọi action “Khôi phục” trong catalog phải mở dialog xác nhận nêu đúng product/SKU/category và trạng thái sau khôi phục. Chỉ nút xác nhận mới gửi mutation; Hủy/Escape/đóng không thay đổi dữ liệu. Giữ pending/error trong dialog và focus-return đúng trigger hoặc heading khi trigger biến mất.
- Sản phẩm và SKU được tổ chức trên trang sản phẩm riêng, phân nhóm thông tin sản phẩm, ảnh và biến thể; chỉ form thêm/sửa ảnh hoặc SKU ngắn mở dialog. Phiếu nhập/xuất nhiều dòng ở trang riêng, tách phần thông tin phiếu khỏi danh sách dòng.
- Product editor: productCode là output/read-only, không giả thành ô nhập. Tạo mới hiển thị “Tự tạo khi lưu”; productCode khác SKU và SKU tiếp tục nằm trong bảng Biến thể. Slug là trường text có thể sửa; trên product mới cập nhật gợi ý theo tên tới khi ADMIN sửa slug bằng tay, còn product cũ giữ slug khi tên thay đổi.
- Category picker trong product editor dùng Dialog và API paging; trường “Danh mục” luôn mở bằng nút “Chọn danh mục”, cả khi đã có lựa chọn; full path đã chọn hiển thị riêng và không đổi nhãn nút. Mỗi hàng có tên, đường dẫn cha/con đầy đủ và action “Chọn”. Search theo tên/path là draft tới nút Tìm kiếm/Enter; phân trang giữ applied query và không xóa selection trên form. Hủy/Escape không áp lựa chọn draft, trả focus về nút mở. Kết quả lỗi/stale được hiển thị trong form, không giả success.
- Product editor nhận file JPEG/PNG/WebP tối đa 5 MiB cho ảnh mới; preview và alt text được giữ trong draft, chỉ gửi ảnh khi lưu sản phẩm. Ảnh đã lưu được storefront tải công khai; gỡ tham chiếu không xóa file nguồn.
- Mọi dialog dùng sizing/cuộn trong `DialogContent`, responsive từ 360px và không chạy animation khi `prefers-reduced-motion: reduce`. Khi form hoặc dialog còn thay đổi chưa lưu, chặn liên kết nội bộ và Back/Forward bằng cùng `UnsavedNavigationDialog`: “Tiếp tục chỉnh sửa” giữ route, dialog và draft; “Bỏ thay đổi” thực hiện đúng đích điều hướng vừa yêu cầu. Reload/đóng tab dùng browser warning.
- Với declarative `BrowserRouter`, dùng shared history guard cho POP Back/Forward; không giả định `useBlocker` hoạt động trong declarative mode. Guard không tạo entry giả hoặc sửa stack; POP bị chặn được phục hồi ở entry hiện tại. Khi người dùng xác nhận rời, phát tiếp đúng một lần POP đã yêu cầu. Không áp guard cho điều hướng chủ động từ logout, phiên hết hạn hoặc thiếu quyền.
- Lỗi khi lưu từ dialog phải hiển thị ngay bên trong dialog, giữ nguyên bản nháp để người dùng sửa hoặc thử lại; không đặt lỗi duy nhất phía sau lớp phủ dialog.

### Inputs

- Cao 48px, font 16px, nền trắng, viền Line 1px, radius 8px, padding ngang 14px.
- Các cột form canh control theo mép trên; không để cột có helper text kéo giãn khoảng cách label/control của cột bên cạnh. Dùng `FormField` (`content-start`) làm nguồn chung cho hành vi này; select trong dialog voucher cao 48px như `Input` và helper “Giá trị giảm” được gắn với ô nhập qua `aria-describedby`.
- Label luôn hiển thị phía trên; placeholder chỉ là ví dụ, không thay label.
- Focus dùng ring rõ; invalid có viền Error và lỗi gắn với field qua accessible description; disabled/read-only có trạng thái riêng.
- Password reveal control nếu có phải keyboard-accessible và không làm lộ giá trị khi form chuyển trạng thái.

## Nội dung và trạng thái UI

- Tất cả nội dung người dùng đọc là tiếng Việt, sentence case, động từ cụ thể: “Đăng nhập”, “Tạo tài khoản”, “Tạo nhân viên”, “Vô hiệu hóa”, “Kích hoạt”, “Đăng xuất”.
- Loading: disable submit, giữ layout ổn định, thông báo “Đang đăng nhập…”/“Đang tạo tài khoản…”, ngăn gửi lặp.
- Success: phản hồi thống nhất với action; đăng ký “Tạo tài khoản thành công. Hãy đăng nhập.”; cập nhật trạng thái account thông báo đã hoàn tất.
- Field errors gắn đúng input. Email trùng nói rõ đã được đăng ký; login error không tiết lộ email có tồn tại hay không.
- Network/503: hiển thị shared alert block có nền, viền, icon và nội dung retry rõ như “Chưa kết nối được. Kiểm tra kết nối rồi thử lại.” Không hiển thị thành công giả.
- 401/session expired/account disabled: clear user/CSRF state trong memory, yêu cầu đăng nhập lại, không replay mutation.
- 403: shared alert/error block với “Bạn không có quyền thực hiện thao tác này.” Không hiển thị dữ liệu được bảo vệ.
- 429: hiển thị thời gian chờ nếu server cung cấp `Retry-After`, không lộ rate-limit key.
- Empty list: nêu rõ chưa có tài khoản phù hợp; không tạo nút không có chức năng.
- `FormMessage` success/error dùng nền, viền, icon tương ứng cùng live status; không trình bày message chỉ bằng một dòng text màu.

## ADMIN account-management view

- Heading “Tài khoản khách hàng và nhân viên”; toolbar filter role (CUSTOMER/STAFF) và trạng thái (Đang hoạt động/Đã vô hiệu hóa).
- Desktop và mobile hiển thị cùng bảng cột email, tên, vai trò, trạng thái, thao tác; mobile cuộn ngang trong khung bảng.
- Mỗi state action có confirm rõ account target. ADMIN accounts không xuất hiện trong danh sách hoặc thao tác; không có nút đổi trạng thái ADMIN.
- Khi cập nhật thành công, chỉ đổi status của dòng tương ứng. Nếu response 401/403/network lỗi, giữ trạng thái server-known và báo lỗi, không optimistic success giả.

## Accessibility và reduced motion

- Semantic forms, buttons, table/list; input có accessible label, errors liên kết với field, submit/loading dùng live region.
- Toàn bộ form, nav, filter, dialog và status actions hoạt động bằng bàn phím; focus order theo thứ tự đọc.
- Focus ring luôn nhìn thấy; icon/màu phải đi cùng text/status label.
- Tôn trọng `prefers-reduced-motion`; không auto-run animation khi tải trang. Motion chỉ phản hồi thao tác, ngắn và không cản luồng auth.
- Shared `Button` và `Input` bỏ chuyển động translate/transition màu khi `prefers-reduced-motion: reduce`; trang cart không phụ thuộc animation để biểu diễn loading, trạng thái hay kết quả thao tác. Có thể ép media feature `reduce` trên browser để xác nhận transition duration ở mức không đáng kể.
- Select popup tắt zoom/slide animation và CSS transition khi `prefers-reduced-motion: reduce`; selection bằng bàn phím và focus trở về trigger vẫn phải hoạt động.

## Không thuộc hệ thống thiết kế feature này

- Không social login, email verification, email tự động, quên hoặc khôi phục mật khẩu. Đổi mật khẩu trong dialog account là phạm vi được chủ dự án duyệt ngày 2026-11-06.
- Cart navigation và mini-cart drawer đã được triển khai theo feature 006. Chỉ thêm entry/action checkout, đơn hàng, payment hoặc refund khi feature tương ứng hoạt động thật; không dùng link kho để ngụ ý có order holds.
- Ẩn control chỉ là UX. Mọi list/status/STAFF API đều phải xác thực và authorize ở backend.
