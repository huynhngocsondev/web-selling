# Feature 014 – Product Detail Commerce Experience

## 1. Overview

Feature 014 mở rộng `/products/:slug` thành trang chi tiết đầy đủ cho website nội thất: thông tin mua hàng, gallery, thông số doanh nghiệp tự khai báo, đánh giá từ đơn đã giao, sản phẩm liên quan và bán chạy theo dữ liệu thật. Feature xây dựng trên public catalog API, bộ chọn biến thể đã chốt ở Feature 003 và các luồng giỏ/checkout/đơn hiện có. Theo chỉ dẫn 01/12/2026, trang chi tiết không còn dãy “Sản phẩm vừa xem” và không còn gợi ý mua kèm/bundle.

Tài liệu này ghi các quyết định nghiệp vụ mới của chủ dự án ngày 30/11/2026. Nó **supersede** phần `docs/REQUIREMENTS.md` cũ ghi “đánh giá sản phẩm … chưa nằm trong phạm vi đã xác nhận” cho phạm vi riêng của Feature 014. Không thay đổi D-01–D-06, chính sách thanh toán/hoàn tiền, phân quyền ba vai trò hay backend authority về giá và tồn.

## 2. Business objectives

- Giữ thói quen mua sắm rõ ràng trên desktop/tablet/mobile mà không làm mất thiết kế tối giản của cửa hàng.
- Chỉ hiển thị số liệu và nội dung có nguồn từ catalog, đơn hàng hoặc ADMIN đã xác nhận.
- Cho phép CUSTOMER đánh giá đúng dòng hàng đã nhận, đã giao và chưa được hoàn/trả.
- Cho ADMIN kiểm duyệt đánh giá trước khi công khai.
- Giữ nguyên bộ chọn biến thể độc lập đã duyệt: mọi lựa chọn thật đều hiển thị, click lại để bỏ, nhóm không bị reset hay cắt tổ hợp.

## 3. Actors

- Guest: xem catalog công khai, gallery, đánh giá đã duyệt, sản phẩm gợi ý; thêm giỏ cho phép của Feature 006; mở dialog đăng nhập cho hành động CUSTOMER-only.
- CUSTOMER: mọi quyền guest, gửi/sửa đánh giá của chính mình khi đủ điều kiện, mở “Mua ngay” sau khi thêm giỏ thành công.
- STAFF: xem storefront như guest, không thấy form đánh giá hay action CUSTOMER-only; tiếp tục làm nghiệp vụ kho riêng.
- ADMIN: khai báo nội dung bổ sung; duyệt/từ chối đánh giá; không render storefront. Sản phẩm liên quan và bán chạy do backend tự sinh, ADMIN không chọn ID thủ công.

## 4. Requirement mapping

| Mã | Yêu cầu |
|---|---|
| R-14-01 | Trang chi tiết gồm, theo thứ tự: thông tin mua, chi tiết/thông số/chính sách hiển thị, đánh giá, sản phẩm liên quan, bán chạy, tiện ích mua mở rộng. Có thể ẩn section không có dữ liệu thật; không chèn nội dung giả để đầy trang. Không còn section bộ sưu tập, gợi ý mua kèm hoặc dãy sản phẩm vừa xem trên trang chi tiết. |
| R-14-02 | ADMIN có thể khai báo `shortDescription`, `highlights`, `specifications`; các bản ghi cũ thiếu field vẫn đọc an toàn là rỗng. Không migration, không tự sinh mô tả, không đổi giá/SKU/tồn. |
| R-14-03 | CUSTOMER chỉ đánh giá được dòng của chính đơn `COMPLETED`, có `deliveredAt`, chưa bị return/refund/sales deduction. Một dòng đơn được gửi tối đa số đánh giá bằng số lượng đã mua (`quantity`), mỗi lượt vẫn gắn `orderItemId` + `customerId`; đã đủ số lượt thì từ chối. `demoOnly` và `LOCAL_SIMULATOR` không đủ điều kiện. Không suy từ payment `PAID`. |
| R-14-04 | Đánh giá mới ở trạng thái `PENDING`. Chỉ ADMIN duyệt/từ chối; CUSTOMER sửa được đánh giá `PENDING` của mình; CAS theo version; replay idempotency trả kết quả cũ, payload khác gây conflict. Tên hiển thị lấy từ `displayName` của CUSTOMER do backend trả (`reviewerName`), kèm nhãn xác thực `reviewerLabel` “Khách hàng đã mua”; không lộ customerId/orderId/email. Tài khoản không còn tồn tại hiển thị “Khách hàng”. |

**Ngoại lệ trình bày local 12/12/2026 (lịch sử, không sửa R-14-03/04):** Từng thiết kế nguồn `LOCAL_PRESENTATION` cho nhận xét kiểu dáng AI tự viết, tách khỏi đánh giá sau mua; ảnh catalog ghi “Ảnh sản phẩm”, không phải ảnh khách chụp. **Chủ dự án đã hủy kế hoạch apply/moderate tự động 600 nhận xét và tự thao tác đơn trong ADMIN**; chưa có nhận xét nào được ghi. Giữ dấu nguồn trong code hiện có, không biến nhận xét tự tạo thành “Khách hàng đã mua”. Xem `docs/STATUS.md` để biết trạng thái mới nhất.
| R-14-05 | Public chỉ liệt kê đánh giá `APPROVED`, kèm summary.count/average/distribution lấy từ tập đã duyệt. Không có đánh giá thì không hiện điểm sao trung bình. Lọc rating và phân trang 5/10/20. |
| R-14-06 | Sản phẩm liên quan tự động theo dữ liệu bán hàng: ưu tiên các sản phẩm thường được mua cùng sản phẩm hiện tại trong đơn `COMPLETED`; nếu chưa có dữ liệu thì fallback cùng category của sản phẩm hiện tại. Luôn loại sản phẩm hiện tại, sản phẩm ngừng/archive và bản trùng. Không còn ID do ADMIN chọn; không có combo giá/tồn mới. |
| R-14-07 | Best sellers lấy từ dòng đơn `COMPLETED` có giao hàng trong 30 ngày gần đây, trừ lượng đã return/refund/deduction, loại `demoOnly`/`LOCAL_SIMULATOR`, gom theo `variantId` ánh xạ về sản phẩm đang active. Không có dữ liệu thì trả mảng rỗng. |
| R-14-08 | Gallery có thumbnail/lightbox, điều hướng ArrowLeft/ArrowRight/Escape, focus trở lại trigger, alt thật và lazy loading. Ảnh SKU được ưu tiên khi có; nếu không có thì dùng ảnh product. |
| R-14-09 | Mobile có thanh mua cố định dùng chung state với nút desktop: giá/sku/tình trạng chính xác theo biến thể. “Mua ngay” chỉ dành CUSTOMER và chỉ điều hướng checkout sau `addItem` thành công; guest dùng `LoginRequiredDialog`. |
| R-14-10 | SEO dùng DTO thật: title, meta description, canonical, Open Graph, breadcrumb JSON-LD và Product JSON-LD. Chỉ đưa `aggregateRating` khi có ít nhất một đánh giá đã duyệt. |
| R-14-11 | ADMIN có trang `/admin/reviews` với lọc trạng thái/tìm kiếm/phân trang và dialog duyệt/từ chối; chỉ ADMIN qua backend + CSRF cho write. |
| R-14-12 | Section loading/empty/error/retry, broken image, reduced-motion, focus-visible, nhãn field/live status và responsive 1280/768/360 được giữ cho mọi section mới. |
| R-14-13 | “Sản phẩm bán chạy” trên trang chi tiết dùng carousel theo trang: desktop 4 card/hàng, tablet 2–3, mobile 1–2; Previous/Next chuyển từng nhóm, ẩn ở hai đầu, không slide trống và không lặp cuối; mobile vuốt ngang được. Giữ nguyên card/Link/Yêu thích/giá thật và không đổi nguồn dữ liệu đã chốt. Không còn dãy “Sản phẩm vừa xem” trên trang chi tiết; trang `/recently-viewed` và lịch sử đã xem vẫn hoạt động độc lập. |

## 5. Business rules

- BR-14-01: Không tạo rating, sold count, xếp hạng, review, promotion hay policy bằng dữ liệu giả.
- BR-14-02: Giá hiển thị vẫn lấy từ `priceVnd`/`startingPriceVnd` của DTO; frontend không tự tính, không hardcode, không dùng giá từ giỏ làm căn cứ thu tiền.
- BR-14-03: Public catalog không lộ số tồn cụ thể, giá vốn, `shippingGroupId`, audit/archive fields hay thông tin người mua.
- BR-14-04: Đánh giá đi kèm dòng đơn (`orderItemId`), không phải chỉ theo productId; identity và điểm đánh giá không đổi khi sửa nội dung.
- BR-14-05: Trường hợp dòng đã có return request chưa `REJECTED`, sales deduction hoặc đã dùng hết số lượt đánh giá theo số lượng mua thì từ chối gửi đánh giá mới.
- BR-14-06: Chính sách hiển thị trên detail chỉ là nhận xét trung tính về luồng hệ thống hiện có: giá/tình trạng theo biến thể và backend kiểm lại tồn khi thêm giỏ/đặt hàng. Không bịa bảo hành, đổi trả, vận chuyển hay cam kết ngoài tài liệu đã duyệt.
- BR-14-07: Feature 014 không còn section “Gợi ý mua kèm”/bundle. Trang chi tiết chỉ hiển thị sản phẩm liên quan và bán chạy; không định nghĩa SKU/giá/tồn/combo mới và không tự thêm nhiều sản phẩm vào giỏ.
- BR-14-08: `Mua ngay` là shortcut sau khi thêm giỏ; không tạo order ở client, không bỏ qua quota/checkout validation.

## 6. Owner decisions 30/11/2026

- PD-14-01: Chấp thuận đưa đánh giá vào phạm vi chi tiết sản phẩm với điều kiện “đã mua/đã giao”, ADMIN duyệt trước khi hiển thị và tên người dùng ẩn danh an toàn. **Cập nhật bởi chỉ dẫn trực tiếp 02/12/2026:** số đánh giá tối đa của một dòng bằng số lượng đã mua (mua 2 sản phẩm được 2 lượt), thay cho giới hạn một dòng một đánh giá; đồng thời hiển thị tên khách hàng (`displayName`) thay cho nhãn ẩn danh cố định, vẫn không lộ email/order/customerId.
- PD-14-02: Best seller công khai được phép trên detail, nhưng phải suy từ đơn hoàn tất thật, loại dòng đã hoàn/trả và chỉ trong 30 ngày gần đây.
- PD-14-03: Thông số kỹ thuật là các cặp label/value do ADMIN nhập. Sản phẩm liên quan tự động từ sản phẩm thường mua cùng trong đơn `COMPLETED`, fallback cùng category khi chưa có dữ liệu; không chọn ID thủ công. Theo chỉ dẫn trực tiếp 01/12/2026, bỏ hẳn bundle/gợi ý mua kèm và dãy sản phẩm vừa xem trên trang chi tiết.
- PD-14-04: Thứ tự section như R-14-01; ưu tiên giao diện gọn, không card trùng thông tin, không reset bộ chọn và không làm thay đổi hành vi biến thể đã chốt.

## 6a. Yêu cầu carousel 01/12/2026 (chỉ dẫn trực tiếp, không phải PD mới)

Chủ dự án yêu cầu chuyển “Sản phẩm bán chạy” từ lưới tĩnh sang carousel. Mỗi lần nhấn Next/Previous đi đúng một nhóm sản phẩm; desktop hiển thị 4 card trên một hàng và không xuống hàng thứ hai. Nút điều hướng chỉ hiện khi có nhiều hơn một trang, biến mất tại đầu/cuối, không tạo trang trống và không lặp vô hạn. Mobile vuốt ngang trong vùng carousel, không làm trang chính tràn ngang. Dữ liệu bán chạy vẫn lấy từ đơn `COMPLETED` thật theo R-14-07, chỉ tăng giới hạn trả về để có nhiều hơn một trang. **Chỉ dẫn tiếp 01/12/2026:** bỏ dãy “Sản phẩm vừa xem” khỏi trang chi tiết; giữ trang `/recently-viewed` riêng. Không đổi card, bộ chọn biến thể, API mới, seed hay dữ liệu giả.

## 6b. Cập nhật đánh giá theo số lượng — 02/12/2026

Chủ dự án chỉ ra rằng mua một sản phẩm hai lần nhưng chỉ đánh giá được một lần là sai; đánh giá phải dựa theo đơn/dòng đơn chứ không giới hạn theo tài khoản. Thiết kế chốt: mỗi dòng đơn `COMPLETED` cho CUSTOMER gửi tối đa `quantity` đánh giá, mỗi lượt độc lập với `idempotencyKey` riêng và cùng `orderItemId`/`customerId`; sửa nội dung vẫn chỉ áp dụng cho bản `PENDING` và không làm tăng lượt. Eligibility trả `orderedQuantity`, `reviewedQuantity`, `remainingReviews`; UI chỉ hiện nút “Viết đánh giá” khi còn lượt và liệt kê review của chính khách trên sản phẩm. Bỏ unique index theo `orderItemId` (thay bằng unique slot trong transaction), giữ unique `customerId + idempotencyKey`. Không thay đổi điều kiện đã mua/đã giao, chặn return/refund/sales deduction, duyệt ADMIN hay nhãn “Đã mua hàng”.

## 6c. Hiển thị tên khách hàng — 02/12/2026

Chủ dự án yêu cầu thay nhãn cố định “Khách hàng đã mua” bằng tên khách hàng thật. API review trả thêm `reviewerName` lấy từ `displayName` của CUSTOMER tại thời điểm đọc; `reviewerLabel` vẫn giữ giá trị “Khách hàng đã mua” làm nhãn xác thực đã mua. Không trả email, số điện thoại, customerId, orderId hay địa chỉ; tài khoản bị xóa/không tìm thấy hiển thị “Khách hàng”. Áp dụng cho public review, review của chính khách và danh sách ADMIN duyệt.

## 6d. Tiêu đề chọn từ danh sách — 02/12/2026

Chủ dự án yêu cầu phần tiêu đề của form đánh giá dùng lựa chọn thay vì để khách tự viết. Form hiển thị `Select` với các tiêu đề gợi ý cố định (Rất hài lòng, Hài lòng, Chất lượng tốt, Đúng như mô tả, Giao hàng nhanh, Đóng gói cẩn thận, Đáng tiền, Tạm ổn, Cần cải thiện, Không như mong đợi, Không hài lòng) và lựa chọn “Không có tiêu đề”. Khi sửa bản `PENDING` cũ có tiêu đề tự do, tiêu đề hiện tại được thêm vào danh sách để không mất dữ liệu. Backend vẫn nhận `title` dạng chuỗi và kiểm độ dài như trước; danh sách gợi ý là ràng buộc UI, không đổi schema hay dữ liệu review đã lưu.

## 7. Out of scope

- Video sản phẩm, share count, so sánh sản phẩm dạng bảng, cấu hình bảo hành/đổi trả/vận chuyển mới.
- Migration/gán giá/seed dữ liệu mẫu/review giả/sales giả; ghi vào `furniture_dev` trong tác vụ này.
- Production, provider/payment call, refund thật, thay đổi Reservation/HELD/ALLOCATED, checkout/order/payment/refund/account flows hiện có.
- Commit, push, merge, deploy.

## 8. Acceptance scenarios

- AC-14-01: Mở `/products/:slug` khi catalog có dữ liệu thật, các section xuất hiện đúng thứ tự; section không có dữ liệu được ẩn hoặc hiện empty trung thực.
- AC-14-02: Chọn/bỏ từng nhóm thuộc tính nhiều lần: thứ tự option không đổi, group khác không bị dọn, giá/SKU/tình trạng khớp đúng tổ hợp, tổ hợp không hợp lệ bị chặn thêm giỏ.
- AC-14-03: CUSTOMER có dòng đã giao hợp lệ gửi review; replay cùng `idempotencyKey` không tạo bản thứ hai; review PENDING không xuất hiện public; ADMIN duyệt thì xuất hiện kèm summary.
- AC-14-04: Review của dòng đã trả/hoàn, của người khác, của guest/STAFF hoặc của đơn chưa giao bị từ chối ở backend.
- AC-14-05: ADMIN từ chối review có lý do; replay cùng key giữ nguyên quyết định; CUSTOMER chỉ sửa được review PENDING của chính mình với expectedVersion đúng.
- AC-14-06: Best seller chỉ gồm sản phẩm có dòng COMPLETED trong 30 ngày, đã trừ return/deduction; không có dữ liệu thì section rỗng, không có số “đã bán” giả.
- AC-14-07: Lightbox gallery dùng keyboard/Escape/focus return; alt và lazy loading hiện đúng. Mobile sticky bar dùng cùng giá/trạng thái với desktop.
- AC-14-08: Guest bấm “Mua ngay” mở LoginRequiredDialog; CUSTOMER chỉ tới checkout sau khi `addItem` thành công.
- AC-14-09: SEO head có canonical/OG/Product JSON-LD; không có `aggregateRating` khi chưa có review approved.
- AC-14-10: Direct URL, reload, và related links giữ routeStorefront/role behavior; ADMIN vẫn bị chuyển `/admin`; write endpoint từ chối guest/STAFF hoặc thiếu CSRF.
- AC-14-11: Với hơn 4 sản phẩm bán chạy, bấm Next/Previous và vuốt ở 1280/768/360px. Mỗi trang có đúng số card theo breakpoint, không trùng/lặp, không slide trống; nút ẩn tại đầu/cuối; link sản phẩm và yêu thích vẫn hoạt động. Trang chi tiết không còn dãy “Sản phẩm vừa xem”.
