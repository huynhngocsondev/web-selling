# Yêu cầu nghiệp vụ website bán nội thất

**R-10/R-12 — xuất tài liệu ADMIN (15/12/2026, feature 019, chốt mới nhất):** Giữ `/admin/orders/:id` và `/admin/reports/business` cùng bộ lọc, API và phép tính cũ. Nút “Xuất phiếu bán hàng” mở xem trước PDF/in, không cấp hóa đơn điện tử/VAT và không có CSV ở phiếu; nút “Xuất báo cáo” chốt kỳ/bộ lọc đã áp dụng, mở PDF **nhúng bằng trình xem mặc định của trình duyệt** (thay PDF.js viewer riêng), từ đó dùng thanh native tải/in PDF; Tải CSV riêng trong header chỉ cho báo cáo. PDF dựng một lần cho iframe, CSV từ cùng dữ liệu báo cáo đã gom; bấm nút mở không tự tải/in. Khung modal desktop ~60% viewport, mobile có lề; thông báo trạng thái/lỗi, keyboard/responsive và cleanup Blob URL; quyền ADMIN tại backend. Tên PDF tải từ toolbar Blob do trình duyệt quyết định. Xem `specs/019-document-export-viewer/spec.md`; chưa nghiệm thu khi chưa kiểm trang PDF/in/tải trên Chrome/Edge và phiên ADMIN thật. Quyết định viewer PDF.js riêng trước đó chỉ còn là lịch sử.

**Quyết định mới nhất R-07/R-14 — 12/12/2026:** Chủ dự án tự thao tác đơn trong ADMIN; hủy mọi kế hoạch AI tự tạo/chuyển đơn hoặc apply/duyệt hàng loạt nhận xét local. Không sửa UI/API, không ghi thêm dữ liệu hay xóa 100 đơn COD đã có. Các mục dự kiến tự động hóa bên dưới là lịch sử, không còn là việc cần làm.

**Làm rõ dữ liệu local R-07/R-14 — 12/12/2026:** Chủ dự án muốn đơn có trạng thái đa dạng, giữ 100 COD gốc đủ 6 slot/Product nhưng **không sửa code giao diện hoặc thêm chức năng**. Không dùng trang xem trước đã đề xuất trước đó. Chỉ bổ sung/thao tác dữ liệu qua nghiệp vụ sẵn có với backup và đọc lại; COD `COMPLETED` vẫn có nghĩa đã thu và giao, không gán khi chưa diễn ra. Giữ quyền backend và D-06.

**R-02 — ảnh trong mô tả (11/12/2026):** Theo chỉ dẫn mới, thu nhỏ riêng ảnh xen trong Mô tả sản phẩm; ảnh gallery và ảnh thẻ sản phẩm giữ kích cỡ hiện hành. Ảnh vẫn co vừa màn hình nhỏ và giữ văn bản thay thế.

**R-04 — điều hướng trang dài cửa hàng (11/12/2026):** Thêm nút mũi tên cuộn lên đầu trang ở góc phải khi đã cuộn trên Storefront. Chỉ điều khiển vị trí cuộn, không đổi route, dữ liệu, phân quyền hay hành vi mua hàng.

**R-02/R-14 — ô chọn phiên bản hết hàng (11/12/2026):** Trên chi tiết sản phẩm, ô thuộc tính của phiên bản hết hàng dùng nền/chữ xám thay dòng chữ đỏ “Hết hàng” trong ô. Vẫn chọn được để xem đúng SKU/giá/tình trạng và bị chặn thêm giỏ; trạng thái phải còn đọc được qua tên truy cập/tooltip và dòng trạng thái khi đã chọn. Không làm SKU chưa xác nhận tồn thành hết hàng, không đổi trạng thái API hoặc biến thể ngừng hoạt động.

**R-03/R-12 — thứ tự danh sách Kho và Giá vốn (11/12/2026):** Danh sách số dư tồn kho của ADMIN/STAFF và danh sách giá vốn của ADMIN hiển thị SKU mới tạo trước, sắp xếp theo thời điểm tạo SKU trước khi phân trang; cập nhật tồn, giá vốn hoặc SKU cũ không đẩy bản ghi cũ lên đầu. Bộ lọc/tìm kiếm và điều kiện hiển thị giá vốn (đã ghi nhận tồn đầu kỳ) giữ nguyên. Không đổi thứ tự các danh sách chứng từ hay lịch sử kho.

**R-02 — thứ tự sản phẩm quản trị (11/12/2026):** Tab Sản phẩm ở `/admin/catalog/products` hiển thị sản phẩm mới tạo trước trên toàn bộ các trang, kể cả khi tìm/lọc; sửa sản phẩm cũ không làm mục đó nhảy lên đầu. Sau khi tạo sản phẩm, quay lại danh sách sẽ về trang đầu không lọc. Không đổi thứ tự tab Đã lưu trữ hoặc catalog khách.

**R-12 — chốt 11/12/2026:** Bỏ hai luồng **giảm trừ không nhận lại hàng** và **hoàn không nhận lại hàng**. Không tạo hoặc sửa quyết định/yêu cầu thuộc hai luồng này; không xóa dữ liệu lịch sử hoặc bỏ sự kiện đã ghi khỏi báo cáo. Return có hàng nhận thực tế, hoàn tiền ngoại lệ/đơn hủy và ghi nhận tiền đã chuyển thực tế vẫn có phạm vi riêng. Các đoạn R-12 cũ mô tả no-return ở dưới chỉ là lịch sử trước chốt này.

**R-02 — thứ tự cây danh mục quản trị (11/12/2026):** Trong danh sách danh mục đang quản lý của ADMIN, danh mục mới tạo đứng trước các danh mục cùng cấp; danh mục con vẫn ở dưới đúng danh mục cha. Sửa tên không làm một danh mục cũ nhảy lên đầu. Thứ tự danh mục ở cửa hàng không đổi theo yêu cầu này.

**R-02 — sản phẩm theo danh mục trên trang chủ (11/12/2026):** Mỗi danh mục có sản phẩm công khai đóng góp một thẻ vào cùng một khối; tối đa 8 thẻ mỗi lượt. Chỉ hiện mũi tên khi có hơn 8 danh mục có sản phẩm.

**R-02 — đồng bộ mẫu màu (017, 10/12/2026):** Theo chỉ dẫn cuối, chỉ đồng bộ màu đã hiển thị vào `Product.colorSamples` trên `furniture_dev` local; giữ nguyên tên, thuộc tính, ảnh, ID SKU và mã ADMIN. Sau đối chiếu, runtime bỏ bảng tra tên cũ; thứ tự là mẫu đã lưu, thuộc tính HEX, ảnh SKU, rồi chưa xác định. Không cập nhật production. Xem `docs/STATUS.md`.

**Làm rõ R-08/R-09 — 07/12/2026:** `CANCELLED` là trạng thái đơn, `PAID` là tiền đã thu, `REFUNDED` là khoản hoàn đã ghi nhận — không đồng nhất. ADMIN chỉ cần cảnh báo đối soát thanh toán khi receipt chưa gắn trên đơn hủy/cần đối soát hoặc hồ sơ đối soát còn mở; đơn hủy có receipt đã gắn và khoản hoàn đủ không được tự gắn “Cần đối soát” chỉ vì từng thu tiền. Hồ sơ hoàn thủ công theo dõi riêng, không tự cập nhật Payment thành chưa thu.

**Cập nhật báo cáo 07/12/2026 (thay phân loại REAL/UNCLASSIFIED):** ADMIN không phân loại “giao dịch thật” trên chi tiết đơn. Báo cáo lấy sự kiện đã ghi của đơn không mô phỏng (không `demoOnly`, không `LOCAL_SIMULATOR`), không dựa vào nhãn scope lịch sử; receipt mô phỏng bị loại. Không thêm SALE/COGS hồi tố cho đơn hoàn tất trước khi bật ledger. Giữ bản ghi phân loại cũ làm lịch sử, không xóa/migrate. Nhóm đủ/thiếu giá vốn và nguồn giá vốn GROUNDED/ESTIMATED là nghiệp vụ khác, tiếp tục tách riêng.

**Lưu ảnh trong MongoDB — 06/12/2026 (R-02 và ảnh minh chứng hủy/trả/hoàn):** Ảnh tải lên của sản phẩm, SKU, đánh giá, trả hàng và chứng từ hoàn tiền lưu dạng binary trong MongoDB. API nghiệp vụ giữ tham chiếu ảnh và phân quyền hiện có; ảnh chứng từ vẫn riêng tư. Chuyển ảnh nghiệp vụ local cũ và bộ ảnh catalog Nhà Xinh đã duyệt cho local để backup database chứa cả nội dung ảnh.

**Phạm vi hiện hành — 06/12/2026:** checkout mới dùng COD và VNPAY Sandbox PAY 2.1.0; thay thế các mô tả cũ về checkout trong tài liệu. COD xác nhận thu tiền cùng lúc giao thành công, không có hạn thanh toán online. VNPAY mới và lịch sử áp dụng D-02 theo thời điểm server nhận IPN đã ký và khớp giao dịch: `receivedAt < paymentDueAt`, `verifiedAt < verificationEndsAt`. Return chỉ đọc. Hủy/trả giữ luồng yêu cầu và phê duyệt; ADMIN thực hiện khoản hoàn bên ngoài ứng dụng rồi ghi nhận kèm chứng từ. Giữ khả năng tra cứu và đối soát VNPAY lịch sử. Xem `specs/008-payment-integration/spec.md` và `docs/STATUS.md`.

**Bổ sung R-09 — hủy trên VNPAY:** IPN VNPAY hợp lệ xác nhận khách hủy lần thanh toán hiện tại (`vnp_ResponseCode=24`, `vnp_TransactionStatus=02`) được hủy đơn chưa `PAID` và giải phóng hàng trong cùng transaction. Return chỉ đọc; nếu chưa có IPN, khách vẫn có thể hủy ở chi tiết đơn. Lỗi kỹ thuật, đóng trình duyệt và callback của lần cũ không tự hủy. Nếu thanh toán đã xác nhận trước, giữ đơn; nếu tiền đến sau khi hủy, chuyển đối soát.

**R-09 — đơn VNPAY đã thanh toán, chưa bàn giao:** CUSTOMER gửi yêu cầu hủy và hoàn tiền; đơn còn trong lịch sử và giữ trạng thái hiện tại trong lúc ADMIN xét duyệt. Yêu cầu đang chờ khóa cả bắt đầu xử lý lẫn xác nhận giao. Duyệt thì hủy đơn, giải phóng hàng và ghi nghĩa vụ hoàn; từ chối có lý do thì được tiếp tục xử lý. Khoản hoàn chỉ ghi đã hoàn sau khi thực tế thực hiện.

**Quyết định chủ dự án — 2026-11-06, địa chỉ giao hàng mặc định:** CUSTOMER được lưu địa chỉ giao hàng đã nhập tại checkout để lần sau tự điền; khách sửa địa chỉ của đơn hiện tại bình thường và chỉ ghi đè địa chỉ mặc định khi chủ động chọn lưu. Chỉ cập nhật địa chỉ sau khi tạo đơn thành công; lỗi lưu riêng không được báo nhầm là lỗi đặt đơn. Order luôn giữ snapshot địa chỉ ban đầu, không lưu dữ liệu này vào Web Storage.

**Bổ sung quyết định — 2026-11-06:** CUSTOMER được xem, thêm và sửa một địa chỉ mặc định trên `/account`. Biểu mẫu có email chỉ đọc từ hồ sơ, tên người nhận, số điện thoại, tỉnh/thành, phường/xã và địa chỉ cụ thể. Checkout quote yêu cầu mã phường/xã hợp lệ thuộc tỉnh/thành đã chọn; order snapshot giữ cả mã và tên phường/xã. Dữ liệu ward đến từ bản cộng đồng MIT `thanglequoc/vietnamese-provinces-database` release `v5.2.0` do chủ dự án cung cấp, không được mô tả là nguồn chính thức. Danh mục tỉnh/thành/phí hiện hành của dự án không bị thay thế.

**Quyết định chủ dự án — 2026-11-06, đổi mật khẩu:** CUSTOMER và STAFF được đổi mật khẩu của chính mình trong dialog tại `/account`, sau khi nhập đúng mật khẩu hiện tại và xác nhận mật khẩu mới. Backend lưu Argon2id hash, tăng `authVersion` nguyên tử để thu hồi các phiên khác, đồng thời duy trì phiên hiện tại. Không bao gồm email, quên hoặc khôi phục mật khẩu.

Tài liệu này diễn đạt lại TLCN_NghiepVu.docx và các quyết định D-01 đến D-06 trong PROJECT.md để AI có thể triển khai từng tính năng. Các yêu cầu bổ sung do chủ dự án chốt có ưu tiên hơn phần tương ứng trong tài liệu gốc.

## R-01 Người dùng và phân quyền

Nguồn: mục 1 và 7 của tài liệu gốc.

| Vai trò | Quyền nghiệp vụ | Giới hạn |
|---|---|---|
| CUSTOMER | Đăng ký, đăng nhập, xem sản phẩm, chọn biến thể, dùng giỏ hàng, đặt hàng, thanh toán, theo dõi đơn. | Chỉ thao tác trên tài khoản và đơn của chính mình. |
| STAFF | Xử lý đơn, lập phiếu nhập và xuất, kiểm tra hoặc xác nhận thanh toán theo phân công. | Không thay đổi quyền quản trị hoặc cấu hình quan trọng. |
| ADMIN | Quản lý tài khoản, sản phẩm, biến thể, kho, đơn, thanh toán và thống kê cơ bản. | Hoạt động trong phạm vi nghiệp vụ của dự án. |

Việc ẩn nút trên giao diện không thay thế kiểm tra quyền ở backend. Quyền cụ thể để lập và đánh dấu hoàn tất hồ sơ hoàn tiền cần được ghi rõ trong thiết kế; không mặc định mọi STAFF đều có quyền này.

**Owner decision — 2026-11-02, feature 008:** chỉ ADMIN được xác nhận chuyển khoản, tạo/xử lý hồ sơ đối soát-hoàn và xác nhận tiền hoàn đã thực sự chuyển. STAFF không có các quyền payment/refund này.

**Cập nhật phạm vi — 2026-11-13:** manual refund mới áp dụng COD và MoMo; sau chuyển sang VNPAY (06/12/2026) áp dụng cho COD và VNPAY. ADMIN chuyển ngoài ứng dụng, ghi nhận bằng mã giao dịch + bằng chứng sau khi chuyển thành công. Không gọi API refund VNPAY. VNPAY refund attempt/event cũ được giữ nguyên và tra cứu/đối soát/hoàn thủ công; UNKNOWN/PENDING/SUBMITTING cũ giữ hạn mức, không force-release/override.

## R-02 Sản phẩm và biến thể

**Bổ sung 12/12/2026 — biến thể minh họa local:** Chủ dự án cho phép AI tự chọn **2 hoặc 3 biến thể và giá** cho mỗi trong 100 Product hiện có của `furniture_dev`. Các thuộc tính, SKU và mức giá này chỉ là dữ liệu trình bày local, không phải thông số/phiên bản/giá được Nhà Xinh xác nhận; không tự đưa lên Atlas/Production. Giữ biến thể khác nhau và SKU duy nhất, giá nguyên VND dương. Không tạo tồn thực tế, đơn, khoản thu hoặc đánh giá; balance `OPENING_PENDING` với số 0 chỉ là trạng thái chưa xác nhận tồn. Chi tiết phương án/kiểm tra ở `docs/LOCAL_VARIANTS_100_PLAN.md` và `docs/STATUS.md`. Quyết định mới này **cho phép đặt giá minh họa**, thay giới hạn “không tự thêm giá/SKU” riêng của lượt nhập 100 Product trước đó.

**Catalog local — 12/12/2026:** Theo chỉ dẫn trực tiếp, hoàn thiện 100 Product trong `furniture_dev` với ảnh đúng mẫu và thông tin chi tiết/mô tả có ảnh xen đoạn. Chủ dự án cho phép thêm ảnh từ Nhà Xinh **chỉ trên local** ngoài 57 ảnh của lát đầu; không suy quyền đưa ảnh mới lên Atlas/Production. Thông số, vật liệu, kích thước và phụ kiện chỉ ghi khi có căn cứ theo mẫu; không chế SKU, giá, tồn hoặc giao dịch để đủ mục tiêu. Trạng thái nhập/kiểm tra xem `docs/STATUS.md`.

**Chỉ dẫn 11/12/2026 — mô tả chi tiết:** ADMIN soạn mô tả bằng trình biên tập có tiêu đề, in đậm/nghiêng, danh sách và ảnh xen giữa các đoạn. Ảnh do ADMIN tải lên qua luồng catalog MongoDB, chỉ công khai sau khi lưu gắn với sản phẩm; không nhận HTML, ảnh bên ngoài hoặc script tùy ý. Mô tả văn bản cũ vẫn đọc/sửa được, không migration dữ liệu. **Thông số kỹ thuật giữ nguyên** theo chỉ dẫn trực tiếp, không tự suy từ SKU hoặc thêm thông số giả.

**Picker màu SKU (10/12/2026):** ADMIN nhập tên và tùy chọn một mã màu ngay khi thêm/sửa từng SKU. Các SKU cùng giá trị màu trong một sản phẩm dùng chung mẫu hiển thị. Không dùng HEX làm danh tính, không thêm trang quản lý màu hoặc tạo nhiều màu trong một lượt.

Nguồn: mục 2.

- Sản phẩm mô tả một mẫu nội thất, có tên, mã sản phẩm, danh mục, mô tả, hình ảnh và trạng thái kinh doanh.
- Danh mục ví dụ: sofa, bàn, ghế, giường, tủ, kệ.
- Một sản phẩm có thể có nhiều biến thể theo chất liệu, màu sắc hoặc kích thước.
- Mỗi biến thể có SKU, giá bán, tồn kho và trạng thái hoạt động riêng.
- SKU duy nhất trên toàn hệ thống.
- Giá và tồn kho không được âm. Tài liệu cho phép giá bằng 0; không tự đổi thành quy tắc giá bắt buộc lớn hơn 0.
- Sản phẩm ngừng kinh doanh không được đặt mua mới.
- Biến thể không hoạt động không được thêm mới vào giỏ.
- Không cho đặt vượt số lượng có thể bán.

**Quyết định chủ dự án — 2026-11-06:** ADMIN thêm ảnh sản phẩm bằng cách chọn file, không nhập URL mới. Backend xác thực ảnh và phân quyền; ảnh được lưu ngoài Git, hiển thị công khai cho storefront. Ảnh URL cũ vẫn được giữ để tương thích dữ liệu hiện có.

**Dữ liệu catalog demo — 2026-11-06:** theo xác nhận của chủ dự án về quyền sử dụng, 18 sản phẩm demo hiện có trong `furniture_dev` dùng ảnh tham khảo nguồn Nhà Xinh, đã được lưu ngoài repository và phục vụ qua API cục bộ. Ứng dụng không hotlink ảnh ở runtime. Ảnh có thể không khớp chính xác với mẫu hàng theo tên; không mở rộng R-02 thành yêu cầu dùng nguồn ảnh này cho production.

**Owner decision — 2026-11-19, ảnh sản phẩm và SKU:** Ảnh sản phẩm là nguồn chính dùng chung cho card, danh sách và gallery mặc định trang chi tiết. Ảnh SKU là tùy chọn, chỉ dùng khi biến thể khác ngoại hình (ví dụ màu/chất liệu); khi có ảnh SKU được chọn thì ưu tiên ảnh đó, nếu không có thì dùng gallery sản phẩm. Không tải ảnh trùng cho biến thể chỉ khác kích thước. Với catalog Nhà Xinh local, gắn tối đa hai ảnh nguồn riêng của đúng sản phẩm; chỉ gắn ảnh SKU nếu nguồn xác nhận đúng biến thể, tuyệt đối không suy màu từ lựa chọn local hoặc tái sử dụng ảnh sản phẩm làm ảnh màu SKU.

**Owner decision — 2026-11-18, Spec 011 product editor:** khi tạo product, backend tự cấp productCode `SP` + tối thiểu sáu chữ số qua counter nguyên tử; mã cũ giữ nguyên và không đổi khi update, mã của record archived vẫn được giữ chỗ. Slug tạo mới gợi ý từ tên tiếng Việt, Admin được sửa; backend chuẩn hóa và xử lý trùng bằng hậu tố, kể cả archived/concurrent. Update tên giữ nguyên slug; chỉ đổi slug tường minh mới validate uniqueness.

Ví dụ gốc: Sofa Milano có biến thể Vải - Xám, SKU SOF-MIL-VAI-XAM, giá 8.000.000 VND và tồn 10; biến thể Da - Đen, SKU SOF-MIL-DA-DEN, giá 11.000.000 VND và tồn 5. Đây là dữ liệu minh họa, không phải danh mục bắt buộc.

## R-03 Kho

**Tồn local 12/12/2026:** Chủ dự án chọn 10–20 đơn vị **tổng cộng cho mỗi Product**, chia giữa 2–3 SKU của nó, chỉ để trình bày `furniture_dev`. Không có kiểm kê hàng vật lý; không coi số liệu này là tồn thực tế. Chủ dự án không muốn chữ “demo”/“minh họa” ở giao diện: đổi nhãn biến thể local thành “Phối màu”, nhưng tài liệu và kiểm toán vẫn nêu rõ dữ liệu do AI phân bổ. Dùng phiếu tồn đầu kỳ/ghi sổ và lịch sử kho theo luồng hiện có, giữ giá vốn UNKNOWN/INCOMPLETE khi chưa có chứng từ, không gán giá vốn từ giá bán. Không đụng Atlas/Production, không tạo order/payment/review. Xem `docs/LOCAL_STOCK_100_PLAN.md`, hiện trạng ở `docs/STATUS.md`.

Nguồn: mục 3 và 5.5.

**Bổ sung do chủ dự án chốt 2026-11-26 (nghiệp vụ chưa triển khai):** bình quân gia quyền liên tục theo SKU, đơn giá nhập theo dòng phiếu mua; chỉ ADMIN xem/nhập/điều chỉnh giá vốn và ghi sổ phiếu nhập có giá, STAFF tạo nháp số lượng và giữ quyền kho khác. ADMIN khai báo giá trị vốn của tồn hiện hành không đổi số lượng; thiếu cost không là 0. Cost chốt lúc xuất, không tính khi mới giữ hàng; hàng tốt trả về mang cost xuất gốc, hàng hỏng ghi tổn thất không tăng tồn bán, xuất không bán hàng tách riêng. Chứng từ ghi sổ bất biến, điều chỉnh có lịch sử và guard phụ thuộc. Các quyết định cutover/tổn thất đã duyệt trong spec 012; tại thời điểm chốt, mã model/service test-only không làm feature khả dụng. **Cập nhật rollout COD 28/11:** dev gate được phép trên `furniture_dev`, đã apply 15 index có backup/readback (**không migration/gán giá 65 SKU tại mốc đó**), API ADMIN chỉ đọc xác nhận 65 SKU `INCOMPLETE` và 1 dòng in-transit. Sau đó bảng 65 SKU `ESTIMATED` đã được phê duyệt và apply riêng ở T027; đây vẫn là yêu cầu nghiệp vụ, không phải nghiệm thu toàn feature (xem `docs/STATUS.md` mục đầu).

**Quyết định bổ sung đã duyệt 2026-11-26:** tổng giá vốn khai cho **toàn bộ onHand**, kể cả reserved, không backfill lãi; giá 0 cần nguồn/lý do hợp lệ. STAFF sửa quantity dòng đã định giá khiến ADMIN phải xác nhận lại, đổi SKU bắt buộc nhập lại giá. Khi SKU thiếu giá, phiếu nhập có giá không tự làm giá bình quân cả stock thành known; issue/return lịch sử unknown không tự được định giá lại. Theo dõi giá trị đã xuất/chờ giao/chờ nhận bằng chứng từ issue/order/return liên kết, không thêm module trùng. Lost trong giao nhận chỉ khi ADMIN xác nhận có căn cứ, không giảm stock lần hai hoặc tự thay thanh toán; hàng hỏng đã thực nhận mất toàn giá trị: đảo COGS phần đó và ghi loss một lần. Nếu chứng từ POSTED đã có giao dịch phụ thuộc mà chưa phân bổ chênh lệch giá an toàn, chặn đảo/điều chỉnh. Không tạo giá vốn giả cho 65 SKU có tồn, không thay Reservation/HELD/ALLOCATED hay checkout/COD/VNPAY. Chi tiết kỹ thuật và test ở spec 012.

Hệ thống quản lý kho đơn giản theo SKU, tập trung vào nhập, xuất và lịch sử.

Phiếu nhập gồm mã phiếu, ngày nhập, người tạo, SKU hoặc biến thể, số lượng và ghi chú nếu có. Phiếu nhập tăng đúng tồn kho của SKU liên quan.

Phiếu xuất gồm mã phiếu, ngày xuất, người tạo, đơn hàng liên quan nếu có, SKU hoặc biến thể và số lượng. Khi đơn đã xác nhận và chuẩn bị giao, nhân viên lập phiếu xuất. Phiếu xuất giảm đúng tồn kho của SKU liên quan.

Không cho xuất vượt tồn hiện có hoặc làm tồn âm. Mỗi lần nhập và xuất phải lưu lịch sử đủ để kiểm tra lại loại giao dịch, thời gian, số lượng và tồn sau giao dịch.

Cần quản lý lượng hàng đang được giữ bởi đơn chờ thanh toán. Số lượng có thể bán phải phản ánh phần giữ này. Cách biểu diễn dữ liệu và cách chuyển giữ hàng thành xuất kho là đề xuất kỹ thuật tại WORKFLOWS.md.

## R-04 Giỏ hàng

Nguồn: mục 4.1.

- Mỗi dòng giỏ gắn với đúng variantId hoặc SKU.
- Khách chọn biến thể và số lượng.
- Hệ thống kiểm tra biến thể hoạt động và số lượng hợp lệ khi thêm vào giỏ.
- Giỏ hiển thị giá của đúng biến thể.
- Thêm vào giỏ chưa phải bước tạo đơn hoặc giữ hàng; bước giữ hàng trong tài liệu gốc nằm ở lúc tạo đơn.
- Backend phải kiểm tra lại dữ liệu tại checkout vì trạng thái, giá hoặc số lượng có thể đã thay đổi.

Chủ dự án đã xác nhận guest được dùng giỏ; giỏ CUSTOMER được lưu theo tài khoản để dùng lại sau khi đăng nhập trên thiết bị khác; khi guest đăng nhập CUSTOMER thì gộp guest cart với cart tài khoản, dòng cùng variant cộng số lượng; STAFF/ADMIN không được dùng cart. Nếu dòng merge vượt tồn khả dụng hoặc SKU/sản phẩm/category không còn khả dụng, giữ nguyên dòng và số lượng, đánh dấu rõ tình trạng/lý do; không tự bỏ hoặc giảm số lượng. **Quyết định chủ dự án ngày 2026-10-23:** khi thêm hoặc tăng số lượng, backend từ chối nếu tổng số lượng sau thao tác vượt lượng có thể bán hiện tại; thông báo phải nêu lượng khả dụng hiện tại, lượng đã có trong giỏ và lượng có thể thêm. Khi tồn giảm làm một dòng hiện có vượt lượng khả dụng, vẫn cho giảm số lượng hoặc xóa; không tự clamp. **Quyết định giao diện ngày 2026-10-23 về `/cart`:** cộng/trừ/nhập số chỉ sửa draft trên frontend; không gọi API ở click, Enter hoặc blur. Một nút “Cập nhật giỏ hàng” gửi một batch các dòng đã đổi; backend kiểm tra toàn bộ và cập nhật nguyên tử hoặc từ chối toàn bộ. Nút bị khóa khi không có thay đổi, có draft sai hoặc đang gửi. Hiện rõ “Có thay đổi chưa lưu” và tổng tiền vẫn là số lượng đã lưu. Thành công đồng bộ cart/tổng/header/drawer từ response backend. Lỗi giữ mọi draft và gắn lỗi tại dòng; conflict không tự ghi đè. Rời trang khi còn draft phải dùng chung cơ chế unsaved-navigation. Xóa một dòng không được xóa draft của các dòng khác. Quy tắc tồn không giữ/trừ tồn và không đổi quy tắc merge giữ nguyên dòng/số lượng. Khi sửa/xóa cart cạnh tranh với merge, kết quả theo thứ tự commit: mutation trước phải được merge đọc lại; merge trước làm mutation version/token cũ bị từ chối, không ghi đè hoặc làm sống lại cart. CUSTOMER xóa variant trước merge nhưng guest cart còn variant đó thì merge có thể thêm lại; guest xóa trước merge thì guest line bị loại trừ, trừ khi nó độc lập tồn tại trong CUSTOMER cart. Request mutation mang `expectedOwner`, `expectedCartId`, `expectedVersion` làm context preconditions (không phải quyền); server resolve cart từ session/token, và request được gửi dưới một tài khoản nhưng nhận sau account switch phải bị từ chối trước khi ghi. Guest token MERGED/EXPIRED/không còn document không được tái sử dụng; GET reset sang token độc lập và cart rỗng, mutation token cũ bị từ chối. Chủ dự án đã xác nhận guest inactivity đúng 30 ngày theo định nghĩa ở R-04; cấu hình mặc định giữ 30 ngày. Guest checkout vẫn chưa được chốt và nằm ngoài quyết định này; xem STATUS.md.

**Quyết định chủ dự án bổ sung 2026-10-27 cho Q-05**: Checkout feature 007 chỉ dành cho CUSTOMER đã đăng nhập và gửi toàn bộ cart; guest checkout và chọn một phần dòng cart không thuộc phạm vi 007. Cart guest vẫn được dùng trước khi đăng nhập theo R-04.

## R-05 Checkout và giá chính thức

**Bổ sung dữ liệu local 12/12/2026:** Theo yêu cầu chủ dự án làm Khu vực giao hàng và Nhóm vận chuyển trước khi tạo đơn, đã nhập lại 34 tỉnh/thành từ Quyết định 19, cấu hình 34 phí nền và 3 nhóm/234 gán SKU trên `furniture_dev`. Mức 10k/20k/30k nền và 5k/15k/30k phụ phí là dữ liệu được phép phục vụ trình bày local, **không phải bảng phí kinh doanh được đơn vị vận chuyển xác nhận**; marker `demoOnly` nội bộ giữ provenance, tên nhóm trên giao diện không có chữ demo/minh họa theo chỉ dẫn mới. Không thay công thức phí D-05, không tạo order hoặc giả giao/thu tiền. Xem `docs/LOCAL_SHIPPING_100_PLAN.md` và `docs/STATUS.md`.

Nguồn: mục 4.2; bổ sung D-04 và D-05.

Backend kiểm tra người nhận, địa chỉ, trạng thái kinh doanh của sản phẩm, trạng thái biến thể và số lượng có thể bán. Backend lấy giá hiện tại từ MongoDB, phí nền theo tỉnh/thành và phụ phí mỗi đơn vị theo nhóm vận chuyển của từng SKU, rồi tính tổng tiền.

Frontend gửi lựa chọn như biến thể, số lượng và địa chỉ. Các giá trị đơn giá, phí giao hàng, tổng tiền do frontend gửi không phải nguồn quyết định số tiền phải trả.

Sau khi khách xác nhận, đơn lưu giá mua và phí giao hàng tại thời điểm tạo. Những lần đổi giá hoặc đổi bảng phí về sau không làm thay đổi đơn đã tạo.

Công thức đề xuất cho phạm vi hiện có:

- Tiền hàng = tổng của đơn giá biến thể nhân số lượng.
- Phí giao hàng = phí nền tỉnh/thành + tổng của (số lượng từng dòng SKU × phụ phí mỗi đơn vị của nhóm SKU).

**Dữ liệu minh họa local 2026-11-24:** theo yêu cầu chủ dự án, `furniture_dev` mới có 34 mã/tên tỉnh/thành từ Quyết định 19/2025/QĐ-TTg và 34 phí nền `demoOnly`: Hà Nội/TP.HCM 10.000, Hải Phòng/Huế/Đà Nẵng/Cần Thơ 20.000, các tỉnh còn lại 30.000 VND. Phân bổ do AI chọn cho demo, không phải bảng phí kinh doanh được duyệt; phụ phí nhóm SKU vẫn tính riêng theo số lượng. Không áp dụng mặc định cho production.
- Tổng phải trả = tiền hàng + phí giao hàng.

Tài liệu hiện tại chưa mô tả khuyến mãi hoặc thuế tách riêng. Không thêm phép giảm giá hoặc khoản thu khác như một yêu cầu đã chốt. Nếu chủ dự án bổ sung chúng, phải cập nhật công thức, cách tính backend và tiêu chí kiểm tra.

**Owner decision 2026-10-27**: Nếu giá, phí nền, phụ phí nhóm, gán nhóm SKU hoặc trạng thái phục vụ thay đổi giữa preview và xác nhận đặt, hệ thống phải hiển thị breakdown/tiền hàng/tổng mới và yêu cầu CUSTOMER xác nhận lại; không tạo order theo breakdown mới một cách âm thầm. Phí nền cộng đúng một lần/order; phụ phí nhóm nhân theo quantity từng dòng, kể cả nhiều SKU cùng group. Group surcharge dùng chung giữa locality; chỉ phí nền thay đổi theo tỉnh/thành. Không tự thêm ngưỡng miễn phí, fee cap, cân nặng/thể tích/khoảng cách, chia kiện, đa kho hoặc carrier integration.

## R-06 Thanh toán

Nguồn: mục 5.1 đến 5.4.

Checkout hiện hành có COD và VNPAY Sandbox; chuyển khoản trực tiếp chỉ còn trong phạm vi dữ liệu và nghiệp vụ lịch sử. Trạng thái thanh toán tách khỏi trạng thái đơn.

| Trạng thái nguồn | Ý nghĩa |
|---|---|
| UNPAID | Chưa thực hiện thanh toán. |
| PENDING | Chờ xác nhận kết quả. |
| PAID | Đã xác minh thanh toán thành công. |
| FAILED | Thanh toán thất bại. |
| EXPIRED | Hết thời hạn thanh toán cho phép. |
| CANCELLED | Giao dịch thanh toán bị khách hủy. |

VNPAY: backend tạo giao dịch gắn với đơn, tạo sandbox pay URL theo contract `captureWallet`, nhận kết quả từ cổng thanh toán và xác minh trước khi ghi nhận. Frontend không được tự đánh dấu PAID.

Chuyển khoản ngân hàng: hiển thị tài khoản nhận, đúng số tiền và nội dung chuyển khoản theo mã đơn. Theo nguồn nghiệp vụ gốc, nhân viên hoặc quản trị viên có thể kiểm tra/xác nhận theo quyền được cấp; quyết định feature 008 thu hẹp quyền này cho ADMIN.

**Owner decisions — 2026-11-02, feature 008:** MoMo dùng sandbox trước; production không thuộc feature 008. Chuyển khoản dùng một bank feed đáng tin cậy. Chỉ một giao dịch có memo/mã đơn khớp chính xác và số tiền đúng amount due mới được tự xác nhận; thiếu/thừa tiền, sai/thiếu nội dung hoặc nhiều khoản thu cho cùng order không tự PAID mà chuyển ADMIN đối soát. Nhà cung cấp feed cụ thể được lựa chọn/kiểm chứng trong research plan; không yêu cầu thông tin tài khoản hay secret trong chat.

**Cập nhật owner directive — 2026-11-13:** lựa chọn checkout mới là COD + MoMo Sandbox `captureWallet`; VNPAY không còn là phương thức checkout mới. MoMo create/IPN đều backend-verified; kiểm chữ ký, partnerCode, order/attempt/request binding, amount, transaction/result. Browser Return URL status-only. Timeout/restart phải cùng attempt/idempotency và không gây charge/order trùng; query có requestId riêng, orderId giữ nguyên payment/order, query chỉ phục vụ recovery/display. Owner decision cùng ngày: MoMo chỉ tự PAID nếu server nhận valid signed+matching IPN trước `paymentDueAt` và hoàn tất verification trước `verificationEndsAt`; server ingress `receivedAt` là cutoff source, provider `responseTime` chỉ audit. IPN muộn vào đối soát, Return/query không settlement. MoMo/COD refunds manual-only: ADMIN chuyển bên ngoài rồi ghi transaction reference/evidence; không gọi MoMo refund API. VNPAY lịch sử và manual lookup/reconciliation/refund giữ nguyên.

**Owner decision 2026-11-12 — VNPAY Sandbox history only:** server-stamped IPN `receivedAt`, không dùng `vnp_PayDate`/Return URL, strict cutoffs. Chỉ áp dụng các VNPAY transactions lịch sử đã khởi tạo; không mở checkout VNPAY mới và không áp ngoại lệ này cho MoMo.

Chỉ được retry cùng phương thức trên cùng order; không đổi phương thức. Chỉ cho tạo charge retry sau khi thất bại trước đó được xác minh dứt điểm. Timeout/kết quả chưa rõ tiếp tục chờ xác minh và chặn charge retry; deadline D-01 không thay đổi.

**Owner decision — 2026-11-02, 008-PD-05:** ADMIN may manually aggregate separate verified receipts only when each has trustworthy `paidAt`/`receivedAt < paymentDueAt`; the total may be confirmed before `verificationEndsAt`. At exact amount due, ADMIN may confirm PAID; above due, ADMIN may confirm the order paid and track a manual refund for the surplus. Do not count money received at/after `paymentDueAt` toward order confirmation. A short total remains unpaid until sufficient eligible receipts or expiry. This does not change PD-03 auto-match or D-01/D-02.

Kết quả chưa rõ hoặc về chậm không được tự coi là FAILED. Khi hết hạn áp dụng R-07; nếu sau đó xác minh có tiền áp dụng R-08. Điều này làm rõ cách kết hợp mục 5.4 và 5.5 của tài liệu gốc.

Theo quyết định feature 008, thiếu/thừa tiền, sai/thiếu nội dung và nhiều giao dịch cho cùng order không tự được xác nhận; các trường hợp này vào ADMIN reconciliation. Quy tắc tự động chỉ áp dụng một giao dịch đáng tin cậy có đúng memo/mã đơn và đúng chính xác amount due.

## R-07 Hạn thanh toán và giữ hàng

Nguồn: mục 5.5; quyết định D-01.

- `paymentDueAt = createdAt + 15 phút` là hạn để tiền thực nhận; áp dụng cho cả VNPAY và chuyển khoản.
- `verificationEndsAt = paymentDueAt + 5 phút` chính xác là hạn xác minh kết quả thanh toán đúng hạn. Grace luôn 5 phút, không phải cấu hình theo order; lưu deadline cố định lúc tạo order và không tính lại từ cấu hình thay đổi sau đó. Giữ hàng trong toàn bộ khoảng này.
- Từ `paymentDueAt` trở đi không bắt đầu charge attempt/retry hoặc đổi phương thức; chỉ truy vấn/nhận callback/feed và đối soát. Kết quả chưa rõ trước hạn không được coi là thất bại để retry.
- Khi tạo đơn, giữ số lượng tương ứng cho đúng SKU và đặt đơn ở PENDING_PAYMENT.
- Với VNPAY mới: chỉ valid signed+matching IPN được server nhận trước `paymentDueAt` và verified trước `verificationEndsAt` mới tự PAID; `receivedAt` là thời điểm request vào server trước parse/session, không dùng provider `responseTime`, Return URL hoặc status query làm evidence settlement. IPN tại/sau cutoff vào đối soát. Query requestId tách khỏi create requestId, orderId giữ nguyên payment/order identity; query chỉ recovery/display. Với online legacy/bank receipt giữ policy timestamp theo record. **Ngoại lệ VNPAY sandbox history theo owner decision 2026-11-12:** signed IPN server `receivedAt` strict trước paymentDueAt và verify strict trước verificationEndsAt; không dùng `vnp_PayDate`. Mọi cập nhật order/payment/reservation atomic; late/cancelled không reopen. **Sau chuyển sang VNPAY (06/12/2026):** quy tắc áp cho checkout mới là VNPAY (`receivedAt` server ingress của valid signed+matching IPN, strict trước `paymentDueAt`, verified strict trước `verificationEndsAt`); MoMo không còn là phương thức mới.
- Tại `now >= verificationEndsAt`, order chưa xác nhận chuyển CANCELLED, payment chưa thu được đủ hợp lệ chuyển trạng thái hết hạn phù hợp, và reservation được giải phóng đúng một lần.
- Đóng trình duyệt không làm thay đổi thời hạn hoặc dừng xử lý hết hạn.
- Retry, reload, restart hoặc lỗi handoff không gia hạn `paymentDueAt` hay `verificationEndsAt`.

Ví dụ gốc: còn 3 sản phẩm; A đặt 2 thì còn 1 có thể bán. Khi đơn của A hết hạn, 2 sản phẩm được giải phóng và số lượng có thể bán trở lại 3, nếu không có biến động khác.

Tại đúng `paymentDueAt`, tiền không còn đủ điều kiện xác nhận đơn. Tại đúng `verificationEndsAt`, order chưa xác nhận phải hết hiệu lực. Cơ chế chống xử lý trùng được mô tả ở WORKFLOWS.md.

## R-08 Khoản tiền xác nhận sau khi hết hạn

Nguồn: quyết định D-02.

- Nếu verification window đã kết thúc hoặc order đã bị hủy, giữ order ở CANCELLED. Với VNPAY mới, valid IPN server nhận tại/sau paymentDueAt không được xác nhận dù provider `responseTime` nói thời điểm khác; trước verificationEndsAt order tiếp tục chờ theo D-01, tới hết window chưa PAID thì expire/release một lần. Với VNPAY history áp dụng server receive time theo owner decision; không dùng `vnp_PayDate` ghi đè. **Sau chuyển sang VNPAY (06/12/2026):** quy tắc áp cho checkout mới là VNPAY; MoMo không còn là phương thức mới.
- Ghi nhận đúng thực tế đã nhận tiền và liên kết với đơn, giao dịch tương ứng.
- Tiền nhận từ `paymentDueAt` trở đi không tự xác nhận order; đưa vào đối soát và hoàn thủ công. Nếu receipt đến trong grace, order vẫn chờ tới `verificationEndsAt` trong khi giữ hàng.
- Tiền nhận trước `paymentDueAt` nhưng được xác minh tại/sau `verificationEndsAt`, hoặc sau khi order đã hủy, cũng không tự xác nhận.
- Không tự khôi phục đơn, giữ lại hàng lần nữa hoặc chuyển đơn sang giao hàng.
- Không ghi là đã hoàn tiền chỉ vì đã tạo một yêu cầu hoàn.
- Cần lưu người xử lý, số tiền, thời điểm và tham chiếu đối soát hoặc hoàn tiền.

Ví dụ: khách chuyển ở phút thứ 14 và giao dịch được xác minh ở phút thứ 18 thì có thể đủ điều kiện nếu các điều kiện D-02 khác đạt. Khách chuyển đúng phút thứ 15 hoặc muộn hơn không đủ điều kiện tự xác nhận, dù hệ thống nhận callback trong grace. Tiền được xác minh từ phút thứ 20 trở đi không khôi phục order đã hủy và được đối soát/hoàn thủ công.

Refund case và trạng thái hoàn tiền là đề xuất mô hình hóa để thể hiện quyết định này, không phải các trạng thái Payment đã có sẵn trong tài liệu gốc.

**Owner decision — 2026-11-02, feature 008:** chỉ ADMIN tạo/xử lý hồ sơ đối soát-hoàn và xác nhận tiền hoàn đã thực sự chuyển. VNPAY sandbox trước (cho dữ liệu VNPAY lịch sử); refund thủ công, không tự hoàn bởi callback/feed. Theo PD-05, hoàn một phần chỉ áp dụng để trả phần tiền thừa sau khi ADMIN đã xác nhận order được thanh toán; hồ sơ chưa hoàn đủ phần dư không được ghi là đã hoàn tất. **Sau chuyển sang VNPAY (06/12/2026):** checkout mới dùng VNPAY sandbox; MoMo bị loại khỏi phạm vi mới.

## R-09 Hủy đơn theo yêu cầu khách

Nguồn: mục 6; quyết định D-03.

Khách chỉ được yêu cầu hủy khi chưa thanh toán. Backend phải kiểm tra quyền sở hữu đơn, trạng thái đơn và kết quả thanh toán tại thời điểm xử lý.

**Owner decision — 2026-11-02, D-03 clarification:** Payment attempt `PENDING`/`UNKNOWN` chưa phải settlement PAID và không tự chặn CUSTOMER hủy. Nếu chưa có PAID commit, cancellation được phép; cancellation và verification cạnh tranh bằng trạng thái có điều kiện. Nếu hủy thắng, release giữ đúng một lần, order giữ CANCELLED; receipt được xác minh sau đó vào ADMIN đối soát/hoàn theo D-02, không reopen/re-reserve. Nếu PAID thắng trước, từ chối hủy.

Nếu yêu cầu hủy hợp lệ, đơn chuyển CANCELLED và lượng giữ được giải phóng đúng một lần. Nếu đã ghi nhận thanh toán thành công, từ chối yêu cầu hủy của khách.

Nếu yêu cầu hủy và xác nhận thanh toán đến đồng thời, phải kiểm tra lại trạng thái trước khi hoàn tất cập nhật. Nếu tiền được xác minh sau khi thao tác hủy đã hoàn tất, hệ thống không được bỏ mất khoản tiền đó.

**Owner decision — 2026-11-02, feature 008:** khoản tiền được xác minh sau khi CUSTOMER hủy phải được ghi nhận và đưa ADMIN đối soát; order giữ CANCELLED, reservation không được tạo lại, và không tự đánh dấu đã hoàn tiền. ADMIN xử lý kết quả thủ công theo bằng chứng giao dịch.

D-03 quy định quyền yêu cầu hủy của CUSTOMER. Quyền hủy ngoại lệ của ADMIN/STAFF đối với đơn đã trả tiền chưa được xác định; không suy ra quyền này từ vai trò quản trị chung.

## R-10 Trạng thái đơn

**Bổ sung 15/12/2026 — xuất phiếu bán hàng:** ADMIN có thể tải CSV/PDF từ chi tiết một đơn để lưu/in. Lấy snapshot đơn và tóm tắt tài chính từ API ADMIN tại lúc xuất; liệt kê dòng, số lượng, đơn giá, tiền hàng, phí giao, giảm giá, tổng phải thu và trạng thái thu/hoàn riêng. Đây là **phiếu bán hàng, không phải hóa đơn điện tử/VAT hoặc chứng từ thuế**. Không sửa order/payment hay ghi nghiệp vụ chỉ để tạo file.
**Bổ sung tiếp cùng ngày:** Trước khi chọn tải CSV/PDF hoặc mở để in, ADMIN xem trước bản PDF vừa dựng; ba hành động dùng cùng dữ liệu tại thời điểm xem trước. In thực hiện bằng lệnh In của trình xem PDF trong tab mới, không giả báo website đã gửi lệnh in tự động.
**Điều chỉnh giao diện mới nhất:** PDF nhúng dùng thanh công cụ trình duyệt; header chỉ có Đóng (phiếu không có CSV). Không dùng viewer PDF.js riêng hay nút PDF/In trùng; mô tả CSV của phiếu ở các dòng trước là lịch sử.

Nguồn: mục 6.

**Bổ sung hiển thị 06/12/2026:** trên chi tiết đơn của CUSTOMER, mỗi dòng sản phẩm có ảnh nhỏ lấy từ catalog hiện tại (ảnh SKU nếu có, nếu không là ảnh sản phẩm); khi không có hoặc tải lỗi thì hiển thị dự phòng. Ảnh không phải snapshot của đơn; tên, SKU, giá và phí đã chốt vẫn giữ nguyên.

| Trạng thái | Ý nghĩa |
|---|---|
| PENDING_PAYMENT | Đã tạo, đang chờ thanh toán. |
| CONFIRMED | Đã xác nhận sau khi đáp ứng điều kiện thanh toán. |
| PROCESSING | Nhân viên đang chuẩn bị hoặc xử lý. |
| SHIPPING | Đang giao. |
| COMPLETED | Đã hoàn tất. |
| CANCELLED | Đã hủy. |

Luồng thường: PENDING_PAYMENT → CONFIRMED → PROCESSING → SHIPPING → COMPLETED.

Đơn chờ có thể chuyển CANCELLED vì hết hạn hoặc vì khách hủy hợp lệ. Không chuyển trạng thái tùy ý; đặc biệt không đi thẳng từ PENDING_PAYMENT sang COMPLETED.

Cần ràng buộc xuất kho với đơn để tránh xuất trùng hoặc giao khi chưa xuất. Cách ràng buộc này là đề xuất kỹ thuật, không phải chức năng quản lý giao vận bên ngoài.

**Owner decision — 2026-10-28, D-06**: Chỉ order đủ điều kiện đang PROCESSING, đi từ payment-confirmed CONFIRMED, và có reservation ALLOCATED cho mọi dòng mới được ADMIN chuyển SHIPPING. Cùng một transaction tạo/ghi sổ phiếu xuất liên kết toàn đơn, tiêu thụ reservation, giảm `onHand` và `reserved` cùng quantity mỗi dòng, ghi movements và đổi status. Pending, cancelled, expired-unpaid, status sai hoặc reservation thiếu/sai trạng thái phải bị từ chối không ghi issue/movement hay đổi tồn. Retry của order SHIPPING đã có issue POSTED trả idempotent result; không xuất lần hai. Hai deadline D-01 chỉ áp dụng khi order còn chưa xác nhận thanh toán; không expiry/release lại sau khi đã PAID hợp lệ. STAFF không có order access trong feature 007. Nếu giao thất bại, giữ SHIPPING; không tự ghi nhận trả hàng hoặc hoàn tồn.

## R-11 Phí giao hàng

Nguồn: quyết định D-04 và D-05.

Phí dựa trên tỉnh hoặc thành phố của địa chỉ giao hàng. Các mức tiền và danh sách nơi được giao thực tế chưa được cung cấp; không cần đợi toàn bộ bảng phí để hoàn thành spec nhưng checkout chỉ đặt được nơi có rate DB được ADMIN cấu hình và đang phục vụ.

**Owner decision — 2026-10-27, D-05**: ADMIN manages two database-backed sections at `/admin/shipping`: province/city base fee + service status, and transport groups. STAFF/CUSTOMER cannot edit configuration. Each locality has at most one current base fee. Each group has a unique code, name, description, per-unit VND surcharge and active status; a referenced group cannot be hard-deleted but can be deactivated. Fees are non-negative integer VND; zero is valid only when explicitly configured. The order fee formula is `baseFee(province/city) + sum(quantity per SKU line × per-unit surcharge of the SKU's group)`: base fee once per order, group surcharge per unit, including all quantities for repeated/same-group lines. Group surcharges are shared across provinces/cities; only base fee varies by locality. Do not add subtotal-based free shipping, caps, distance/weight/volume pricing, parcel splitting, multiple warehouses or carrier integration. Configuration changes record ADMIN and time and do not alter existing orders.

Danh mục địa phương tách khỏi rates và trạng thái phục vụ. Checkout dùng mã định danh ổn định từ official versioned catalogue, không match tên tự do. Không hardcode danh sách hoặc tạo mã hành chính giả. Mỗi SKU dùng một transport group để tính phí; SKU cũ không tự gán group. SKU chưa gán group hoặc group ngừng hoạt động vẫn có thể được quản lý trong catalog nhưng không đủ điều kiện checkout; một dòng không đủ điều kiện chặn toàn bộ order.

- Phí không âm; 0 chỉ có nghĩa miễn phí khi được cấu hình rõ ràng.
- Thiếu bản ghi phí khác với phí bằng 0.
- Nếu chưa có rate hoặc địa phương bị tắt, backend chặn tạo đơn và giải thích rõ; không tự mặc định miễn phí.
- Lưu mã/tên locality, địa chỉ và mức phí đã chốt làm snapshot trong order.
- Thay bảng phí hoặc tắt phục vụ không sửa rate/address snapshot của order đã tạo.

Danh mục địa bàn dùng Quyết định 19/2025/QĐ-TTg (ban hành 30-06-2025, hiệu lực 01-07-2025), nguồn Công báo Chính phủ có phụ lục mã cấp tỉnh dạng PDF trích xuất được: https://congbao.chinhphu.vn/van-ban/quyet-dinh-so-19-2025-qd-ttg-45430/57438.htm. Appendix I có mã hai chữ số dạng chuỗi; Quyết định 19 bãi bỏ Quyết định 124/2004/QĐ-TTg và nêu quy tắc duy trì/cấp/đóng mã. T002 đã xác minh nguồn; parser/importer đã triển khai và kiểm thử, T048/T049 được đánh dấu hoàn tất theo ngoại lệ baseline hẹp được ghi ở STATUS; không tuyên bố behavioral baseline đỏ lịch sử. Locality live vẫn unavailable vì import chỉ chạy trên `_test`; không dùng XLSX dự thảo của Bộ Tài chính, tự suy mã hoặc tự migrate old codes. Publisher checksum không bắt buộc nếu không công bố/contract không yêu cầu; SHA-256 tự tính chỉ fingerprint bytes. Cập nhật catalogue phải preserve order snapshots; mapping mã cũ/rate cần rà soát tường minh.

## R-12 Thống kê và giới hạn phạm vi

**Bổ sung 15/12/2026 — xuất báo cáo:** ADMIN tải CSV/PDF của báo cáo kinh doanh theo kỳ và bộ lọc đã áp dụng. Số liệu đọc từ API báo cáo ADMIN, không dùng giá trị frontend tính lại, không chỉ xuất trang bảng hiện tại; nếu quá giới hạn xuất hoặc dữ liệu thay đổi giữa các trang, báo lỗi thay vì tạo file thiếu nhóm. Giữ nguyên tách doanh thu/tiền thu/hoàn, giá vốn ước tính/thiếu dữ liệu và tồn hiện tại; không tạo hoặc sửa sự kiện để làm đẹp số liệu.
**Bổ sung tiếp cùng ngày:** ADMIN xem trước bản báo cáo PDF đã dựng trước khi chọn tải CSV/PDF hoặc mở PDF để in; đóng xem trước không tải file hay ghi dữ liệu.
**Điều chỉnh giao diện mới nhất:** PDF nhúng dùng thanh công cụ trình duyệt; header có Tải CSV và Đóng, không lặp nút PDF/In hoặc viewer PDF.js riêng.

**Bổ sung chủ dự án 2026-11-28 (012):** CUSTOMER yêu cầu hoàn không nhận hàng bằng luồng riêng trong hạn 168 giờ từ giao thành công (gồm mốc đúng hạn); ADMIN duyệt rồi mới tạo nghĩa vụ/ghi khoản hoàn bên ngoài với chứng từ. Không đồng nhất quyết định giảm trừ SALE với tiền đã hoàn, không tạo Return/nhận kho giả. Khi quyết định bị giảm/thu hồi sau hoàn một phần, khoản đã hoàn và bằng chứng không được xóa; dừng hoàn thêm quá mục tiêu mới, khoản vượt chuyển ADMIN đối soát. Với VNPAY PAID/SHIPPING có hàng tìm lại, ADMIN chốt đã giao/giao thất bại **theo từng dòng có biên bản** trước khi xác định hoàn và kết thúc đơn. Giao một phần kết thúc Order `COMPLETED` nhưng SALE/COGS chỉ theo lượng thực giao, giữ Payment PAID; phần không giao và hoàn tiền phải nhìn thấy riêng. Không giao được dòng nào: Order `CANCELLED` vì giao thất bại, nghĩa vụ hoàn toàn bộ tiền đã thu; Payment vẫn PAID lịch sử. Giao một phần do lỗi cửa hàng: hoàn toàn bộ phí giao; không do lỗi cửa hàng: mặc định chỉ hoàn hàng chưa giao, điều chỉnh phí phải có lý do. Không tự đánh dấu đã hoàn khi chưa chuyển tiền thực. **Sau chuyển sang VNPAY (06/12/2026):** quy trình này áp cho VNPAY PAID/SHIPPING, thay thế nhánh MoMo trước đó.

**Owner decision 2026-11-28 — DEFERRED (thu hẹp phạm vi):** toàn bộ vế VNPAY PAID/SHIPPING có hàng tìm lại ở đoạn trên được hoãn khi VNPAY chưa phải phương thức online mới (trước chuyển sang VNPAY 06/12/2026); sau chuyển đổi sang VNPAY và bỏ hẳn MoMo, quy trình này được áp cho VNPAY trong phạm vi đã triển khai. Giữ code/test staging `_test` hiện có, giữ nguyên gate; không nối endpoint/UI/runtime, không gọi provider và không dùng test VNPAY làm bằng chứng nghiệm thu Feature 012. Các vế CUSTOMER no-return refund, giá vốn/báo cáo và tiêu chí COD trong R-12 vẫn có hiệu lực.


Nguồn: mục 1 và 7.

**Chỉ dẫn chủ dự án 2026-11-26 (chưa triển khai):** ADMIN xem doanh thu hàng hóa, giảm trừ, thuần, COGS, lãi/biên lãi gộp, giá trị tồn, tổn thất và số đơn thiếu dữ liệu cost; lọc theo thời gian, sản phẩm, danh mục, SKU theo quy tắc tìm/lọc/phân trang hiện có. Ghi doanh thu/COGS khi giao thành công; giảm trừ khi quyết định chính thức hiệu lực, thay đổi bằng event bù; tiền đã thu/hoàn riêng. Báo cáo **đồng thời doanh thu toàn bộ, doanh thu nhóm đủ cost, lãi/biên gộp nhóm đủ cost và nhóm thiếu**; không trình bày lãi một phần là lãi toàn bộ. Ngày báo cáo Asia/Ho_Chi_Minh, category snapshot tại bán, tồn là giá trị hiện tại, không lịch sử. Nguồn báo cáo phải có căn cứ: chốt 26/11 là `REAL/DEMO/UNCLASSIFIED`, **chủ dự án đổi 29/11 còn `REAL/UNCLASSIFIED`** (xem `PROJECT.md` mục đầu); không đoán 8 COD local từ phí demo. Hoàn tiền không hàng về không đổi cost/kho và chỉ giảm doanh thu nếu thuộc giảm trừ. Không làm lợi nhuận ròng/kế toán chuyên sâu, không tự hồi tố dữ liệu cũ. Công thức kỹ thuật ở spec 012; tại thời điểm chốt chưa phải số liệu/API đã sẵn có. **Yêu cầu bổ sung 29/11:** báo cáo có biểu đồ cột doanh thu/lãi cho phép chọn theo **ngày/tháng/năm**, dùng đúng tập sự kiện đã lọc của kỳ/scope/filter và gom toàn kỳ (không bị giới hạn bởi trang của bảng chi tiết); lựa chọn lưu trong URL, reload giữ nguyên, giá trị lạ về ngày, không đổi order/payment/kho hay tổng tiền. **Cập nhật rollout COD 28/11:** API report/cost/no-return chạy trên dev gate `furniture_dev` và đã kiểm đọc/hiển thị (menu ADMIN, panel no-return trên đơn `COMPLETED`), E2E no-return/return→refund `TEST_ONLY`, browser 422/360px/keyboard đã chạy trên code cuối nhưng **chưa** nghiệm thu luồng (screen reader, migration 65 SKU, production gate); vế MoMo của R-12 vẫn DEFERRED. Xem `docs/STATUS.md` mục đầu.

## R-13 Toast thông báo dùng chung (chỉ dẫn chủ dự án 30/11/2026)

Yêu cầu một hệ thống Toast dùng chung Admin/Storefront cho **phản hồi sau thao tác**: lưu/tạo/cập nhật/xóa/đổi trạng thái/ghi nhận kết quả và lỗi thao tác không cần ngữ cảnh. Không thay thế `FormMessage` validation, không chuyển `Alert` mang ngữ cảnh hoặc dữ liệu cần duy trì trên màn hình (mã refund case, số tiền chờ hoàn, lý do không lập phiếu nhập, trạng thái inactive/archive…). Toast cố định góc phải trên, desktop cách 24px/mobile 16px kèm vùng an toàn, rộng tối đa 380px, `z-index` cao hơn modal, không đổi layout khi cuộn và ẩn thanh cuộn khi nội dung vượt chiều cao; mới ở trên, xếp dọc, tối đa 5 và có hàng đợi. Bốn trạng thái SUCCESS/ERROR/WARNING/INFO với icon/token màu riêng, nút đóng thủ công; tự đóng lần lượt 3/4/5/6 giây, tạm dừng khi hover/focus/touch, animation vào 300ms từ bên phải (`translateX(24px)`→`0`) và ra 400ms (`translateX(16px)` + fade) trước khi xóa DOM, hỗ trợ `prefers-reduced-motion`. API TypeScript dùng chung qua `useToast()`, không cài dependency hay tạo hệ thống thông báo song song, không đổi backend/validation/phân quyền/business behavior. Chi tiết thiết kế ở `docs/UI_GUIDELINES.md`, trạng thái triển khai ở `docs/STATUS.md`.

## R-14 Trang chi tiết sản phẩm và đánh giá đã mua (chỉ dẫn chủ dự án 30/11/2026)

Chủ dự án mở rộng `/products/:slug` thành trang chi tiết đầy đủ: thông tin mua, chi tiết/thông số/chính sách hiển thị, đánh giá, liên quan, bán chạy và tiện ích mua mở rộng. Chỉ hiển thị dữ liệu có nguồn; không bịa rating, doanh số, xếp hạng, ảnh, bảo hành hay chính sách. Giữ nguyên bộ chọn biến thể đã chốt (không reset, mọi option theo thứ tự catalog, click lại để bỏ từng nhóm), giá/SKU/tồn theo biến thể, backend authority và D-01–D-06. Theo chỉ dẫn 01/12/2026, bỏ gợi ý mua kèm/bundle và dãy sản phẩm vừa xem khỏi trang chi tiết; trang `/recently-viewed` vẫn hoạt động riêng.

- **Đánh giá:** CUSTOMER chỉ đánh giá được dòng của chính đơn `COMPLETED` đã giao, chưa bị return/refund/sales deduction; một dòng được gửi tối đa số đánh giá bằng số lượng đã mua (mua 2 sản phẩm được 2 lượt, cập nhật 02/12/2026); `demoOnly`/`LOCAL_SIMULATOR` không đủ điều kiện. Đánh giá mới chờ ADMIN duyệt, CUSTOMER sửa được bản `PENDING`, CAS theo version và idempotencyKey. Public chỉ hiện bản `APPROVED` với tên hiển thị của khách (`reviewerName`) và nhãn “Khách hàng đã mua”, không lộ email/order/customerId; tài khoản không còn tồn tại hiển thị “Khách hàng”. Form đánh giá chọn tiêu đề từ danh sách gợi ý cố định hoặc “Không có tiêu đề”, không cho tự viết tiêu đề mới (02/12/2026). Thiết kế chi tiết ở `specs/014-product-detail-commerce/spec.md`.
- **Best sellers:** suy từ dòng đơn `COMPLETED` có giao trong 30 ngày, trừ lượng đã hoàn/trả/deduction, loại đơn mô phỏng; không có dữ liệu thì để trống, không tạo số giả.
- **Liên quan/thông số:** ADMIN nhập cặp label/value. Sản phẩm liên quan tự động theo sản phẩm thường mua cùng trong đơn `COMPLETED`, fallback cùng category khi chưa có dữ liệu; không còn chọn ID thủ công, không có bundle/combo giá/tồn mới.
- **Carousel (chỉ dẫn trực tiếp 01/12/2026):** “Sản phẩm bán chạy” trên trang chi tiết dùng carousel, desktop 4 card/hàng, tablet 2–3, mobile 1–2; Next/Previous đi từng nhóm, ẩn ở đầu/cuối, không slide trống hay lặp cuối, mobile vuốt ngang. Bán chạy vẫn lấy đơn `COMPLETED` thật theo R-14-07. Chỉ dẫn tiếp cùng ngày bỏ dãy “Sản phẩm vừa xem” khỏi trang chi tiết; trang `/recently-viewed` vẫn là trang riêng. Không đổi card, bộ chọn biến thể, API mới hay dữ liệu giả.
- **Phạm vi:** không video, share count, so sánh, policy mới, migration, seed, provider call, production, commit/push. Các chức năng COD, mã giảm giá, đặt nội thất theo yêu cầu, yêu cầu báo giá, nhiều kho và tích hợp đơn vị vận chuyển vẫn chỉ có phạm vi riêng đã chốt ở nơi khác.

Đoạn cũ “đánh giá sản phẩm … chưa nằm trong phạm vi đã xác nhận” chỉ còn đúng với các feature trước; trong phạm vi R-14 nó bị thay bởi chỉ dẫn trên. Trạng thái triển khai/kiểm tra thực tế ghi tại `docs/STATUS.md`; bản thiết kế không tự động là mã đã hoàn tất.
**Cập nhật 15/12/2026:** Chủ dự án cho phép hoàn tất lô 100 đơn COD trên local `furniture_dev` sau khi xác nhận đã giao và thu đủ. Quyết định ngày 12/12 bên dưới là lịch sử đối với lô này; không thay đổi nghiệp vụ ADMIN hoặc phạm vi nhận xét.

**15/12/2026 — giá vốn local:** Chủ dự án yêu cầu khai báo giá vốn thấp hơn giá bán 30% cho tồn hiện tại. Thay chỉ dẫn giữ giá vốn chưa biết của lô local này; ghi `ESTIMATED`, không diễn giải là giá mua thực tế hoặc tính lại giá vốn đơn đã xuất.

