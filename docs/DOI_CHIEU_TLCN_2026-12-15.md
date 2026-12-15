# Đối chiếu hồ sơ tiểu luận với Webselling ngày 15/12/2026

Đã đọc nội dung và bảng của 8 tệp Word. Phạm vi nghiệp vụ nhìn chung khớp. Cần sửa phần công cụ, môi trường và cách trình bày bằng chứng trước khi nộp. Mốc mã ban đầu là `481dc15`. Các kết quả sau cập nhật tệp test được ghi riêng bên dưới. Đây là rà soát nội dung, chưa kiểm tra bố cục in.

## 08 — Phân tích tĩnh, quét secret và quy ước

- **Mục 2.1, bảng 8.1–8.3.** Thay “Dự án viết bằng JavaScript” bằng “Giao diện dùng React và TypeScript, máy chủ dùng Node.js, Express và TypeScript. Nhóm dùng TypeScript để kiểm tra kiểu và Prettier để kiểm tra định dạng mã.” Lệnh tại thư mục gốc là `npm run typecheck` và `npm run format:check`. Xem [package.json](../package.json), [client](../client/package.json), [server](../server/package.json).
- **Mục 3, bảng 8.5, phần kết và phụ lục.** Chưa thấy cấu hình hoặc script trực tiếp cho ESLint, Gitleaks và báo cáo quét trong nguồn đã kiểm tra. Công cụ có thể được chạy bên ngoài repo. Chỉ ghi đã chạy khi có log, phiên bản, phạm vi, ngày và kết quả. Bỏ tuyên bố ESLint đang bắt camelcase, no-console và no-unused-vars nếu thiếu cấu hình chứng minh. Không điền 0 vào ô chưa đo. Bỏ câu dùng mật khẩu đơn giản vì nhật ký chuyển dữ liệu Atlas ghi đã đổi mật khẩu mạnh cho bản sao demo.
- **Bảng 8.5–8.6.** Giờ Việt Nam nên ghi là quy ước cần kiểm tra lại theo A-13. Có thể dẫn [điều hướng ADMIN](../client/src/layouts/AdminLayout.tsx), [kiểm tra mã khách khi báo giá](../server/src/checkout/quote-service.ts) và [điều kiện trả hàng](../server/src/orders/return-eligibility.ts) làm ví dụ cụ thể. Kiểm tra mã khách hợp lệ và kiểm tra quyền là hai bước riêng.

## 09 — Kiểm thử

Đếm lại trực tiếp các bảng 9.3–9.6 cho kết quả sau.

| Nhóm | Tổng | Đạt | Lỗi | Xem lại |
|---|---:|---:|---:|---:|
| Khách chưa đăng nhập | 22 | 16 | 4 | 2 |
| CUSTOMER | 20 | 13 | 6 | 1 |
| STAFF | 15 | 10 | 5 | 0 |
| ADMIN | 30 | 20 | 8 | 2 |
| Tổng | 87 | 59 | 23 | 5 |

Tỉ lệ đạt 67,8% và 28 mục cần xử lý khớp. Bảng 9.7 cộng đúng 24 ca. Đây là số liệu trong Word ngày 12/12, chưa xác nhận lại bằng Excel gốc hay thao tác trên web.

**Bảng 9.8.** [Nhật ký ngày 06/12](STATUS.md) có ghi server 300 và client 117, cộng thành 417 lượt đạt. Checkout integration ghi 262 đạt, 0 lỗi, 3 bỏ qua. Một ca liên quan quyền tạo symlink trên Windows, hai ca liên quan nhập PDF Quyết định 19. Xem [ca symlink](../server/test/integration/return-evidence.test.ts) và [hai ca PDF](../server/test/integration/shipping-locality-import.test.ts) cần bật `RUN_OFFICIAL_LOCALITY_IMPORT_TEST=1`. Không cộng ba ca vào số đạt.

**Kết quả tự chạy ngày 15/12.** Dùng Node.js 24.24.0 và tsx. Client ban đầu 146/147, lỗi ở ca giữ lượt xem mới sau đồng bộ trong [recent-history-sync.test.ts](../client/test/recent-history-sync.test.ts). Trong lúc rà soát, tệp được cập nhật dùng đồng hồ giả lập. Chạy lại đạt 147/147. Server chạy một lượt toàn bộ `test/unit/*.test.ts` đạt 271/271. Tổng hai lượt cuối là **418/418**. Script server hiện chạy lại một phần tệp qua `test:unit:checkout`, nên tránh cộng kết quả lần thứ hai. Chưa xác định số ca duy nhất của bản ngày 06/12.

**Bảng 9.9 có thể điền như sau** (lệnh chạy từ thư mục gốc).

| Phạm vi | Thư mục | Lệnh tái hiện |
|---|---|---|
| Client | client/test | `npm test --workspace=client` |
| Server unit một lượt | server/test/unit | Trong thư mục server chạy `node --import tsx --import ./test/helpers/setup-env.ts --test "test/unit/*.test.ts"` |
| Checkout integration | server/test/integration | `npm run test:integration:checkout --workspace=server` |

Dùng trình kiểm thử tích hợp của Node.js (node:test), node:assert và tsx. Client được chạy trực tiếp theo danh sách tệp trong script. Checkout yêu cầu MONGODB_TEST_URI riêng theo [trình chạy](../server/test/helpers/run-checkout-tests.ts) và [điều kiện cô lập DB](../server/test/helpers/checkout-mongo.ts). Nếu tự đặt AUTH_TEST_DATABASE, dùng tên riêng dạng webselling_auth_checkout_*_test. Chưa chạy lại checkout integration hoặc đo coverage trong đợt này.

**Bảng 9.11 cần phân biệt quan sát với nguyên nhân.** Giữ nguyên kết quả ngày 12/12 và thêm cột kiểm tra lại theo ngày, môi trường và phiên bản.

- A-02 có [mục /admin/accounts](../client/src/layouts/admin-navigation.ts) được [layout duyệt để hiện menu](../client/src/layouts/AdminLayout.tsx). Kiểm tra bản triển khai và kích thước màn hình trước khi kết luận thiếu chức năng.
- A-27 chuyển ADMIN về khu quản trị phù hợp với [quy tắc phân quyền](../client/test/navigation-policy.test.ts). Tách góp ý thiếu thông báo khỏi kiểm tra quyền.
- C-04 cần thử riêng lịch sử khách trước đăng nhập và lịch sử riêng của tài khoản khác. [Cơ chế đồng bộ](../client/src/recently-viewed/guest-history.ts) có thể chuyển lịch sử khách sang tài khoản. Chưa có bằng chứng rò dữ liệu giữa hai tài khoản.
- C-11 có thể xảy ra khi [chỉ mục đặt hàng chưa sẵn sàng](../server/src/checkout/quote-service.ts). C-12 khóa nút khi thiếu báo giá theo [CheckoutPage](../client/src/checkout/CheckoutPage.tsx). Chạy lại với báo giá hợp lệ và COD khả dụng trước khi tính đây là lỗi độc lập.
- A-24, S-03 đến S-07 và A-25 cần kiểm tra [điều kiện kho](../server/src/inventory/inventory-service.ts) và [điều kiện mở báo cáo](../server/src/reports/business-report-service.ts). Chưa đủ dữ liệu để kết luận đúng bốn nguyên nhân cho chín ca nghiêm trọng.
- Bổ sung bảng truy vết R-01–R-14 và 8 kịch bản nghiệm thu với kết quả, bằng chứng và ca bị chặn. 87 ca chưa chứng minh trọn luồng đặt, giao, thanh toán IPN, trả hàng, hoàn tiền và đối soát. 80% dòng, 70% nhánh là chỉ tiêu chờ đo.

## 10 — Pipeline và môi trường

**Đoạn thay thế cho 2.1 và 3.1**

> Dự án cấu hình hai dịch vụ trên Vercel. Giao diện dùng Vite, API dùng Express với điểm vào server/api/index.mts. Các yêu cầu /api/* được chuyển tới dịch vụ máy chủ trên cùng tên miền. Nhật ký triển khai ghi nhận MongoDB Atlas. VNPAY Sandbox chỉ được bật trong môi trường development hoặc test khi đủ cấu hình. Bản Production không hỗ trợ bật Sandbox.

Căn cứ gồm [vercel.json](../vercel.json), [cấu hình VNPAY](../server/src/payments/providers/vnpay-configuration.ts) và [nhật ký triển khai](STATUS.md). Có thể ghi địa chỉ cơ sở API theo cấu hình là `https://web-selling.vercel.app/api`. Chưa xác nhận khả năng truy cập hiện tại hoặc ba tài khoản ở bảng 10.5.

Bảng 10.2 đang mô tả quy trình đề xuất. Chưa thấy workflow chứng minh lint, quét secret và test tự động chặn deploy. Mục 08 cũng ghi công cụ chạy tay. Tách lịch sử deploy Vercel khỏi lịch sử CI, chỉ ghi lần thành công khi có log. Bảng 10.6 cần nhật ký 7 ngày. Mục 5 cần ghi rõ quay lại phiên bản ứng dụng không tự khôi phục dữ liệu đã thay đổi. Không dùng kết quả local của 100 đơn COD để kết luận Production đã hết lỗi.

## 11 — Thực nghiệm người dùng

Ghi là kế hoạch khi chưa có phiếu thật. Bảng 11.4 thiếu cột T8 so với 11.2, 11.5 và 11.8. T5 chỉ chấm phần giảm giá khi có voucher hợp lệ. Với T8, cho người dùng hủy đơn COD vừa tạo khi còn đủ điều kiện. Nếu muốn thử trả hàng, chuẩn bị riêng đơn COMPLETED thuộc tài khoản thử, trong 168 giờ từ lúc giao và thỏa [các điều kiện còn lại](../server/src/orders/return-eligibility.ts). Tách nhiệm vụ bị chặn bởi môi trường khỏi thất bại thao tác của người dùng.

## 12 — Trùng lặp và tài liệu tham khảo

Chưa có cơ sở xác nhận tỉ lệ, ngưỡng của Khoa hoặc PDF đính kèm. Chuyển câu “được nộp kèm” sang dự kiến nếu chưa có báo cáo. Điền nguồn VNPAY và ngày thực sự truy cập. Kiểm tra lại [6] với Excel gốc. Bảng 12.3 gắn LCP với mục 09 nhưng mục này chưa có phép đo LCP. Chỉ giữ liên kết đó khi có nội dung tương ứng. Bổ sung tài liệu TypeScript, Express, Vite, Prettier nếu thực sự sử dụng để viết báo cáo.

## 13 — Kết quả nổi bật

Mô tả sản phẩm học tập phù hợp. Nên ghi “Nhóm đã thử nghiệm thanh toán trực tuyến bằng VNPAY Sandbox trong môi trường thử nghiệm riêng.” Nhóm tự xác nhận bốn dòng về bài báo, giải thưởng, xác nhận sử dụng và sở hữu trí tuệ. Mã nguồn không xác minh được các thông tin này.

## Đề cương và phiếu nhận xét

- **Đề cương.** Tên đề tài, ba vai trò, COD, VNPAY Sandbox và 14 nhóm yêu cầu phù hợp [phạm vi hiện hành](REQUIREMENTS.md). Đổi “400unit” thành “ít nhất 400 ca kiểm thử đơn vị”, “260 checkout integration” thành “ít nhất 260 ca kiểm thử tích hợp đặt hàng”. Giữ 14/14 và 8/8 ở mục tiêu dự kiến. Bổ sung thời gian cho 9 công việc, tên website đã tham khảo, tài liệu tham khảo và số chương Kiểm thử. Sửa “thành toán”, “Quy tác”, “sủa lỗi” thành “thanh toán”, “Quy tắc”, “sửa lỗi”. Nếu dùng báo cáo local, nêu rõ giá vốn của 600 dòng thuộc 100 đơn COD được ước tính bằng 70% giá bán theo [hồ sơ dự án](PROJECT.md).
- **Phiếu nhận xét.** Tên sinh viên, MSSV, tên đề tài và giảng viên hướng dẫn khớp. Cả hai phiếu còn “năm 201” và lặp “Độc” trong phần văn bản. Đối chiếu mẫu chính thức trước khi chỉnh. Để giảng viên ghi đánh giá, điểm và ký.
- **Toàn bộ hồ sơ.** Tên trường trên bìa 08–13 khác đề cương và phiếu. Kiểm tra mẫu của Khoa cho từng loại giấy tờ. Các tệp 08–13 có hai khối bìa giống nhau, cần xem quy định bìa chính và bìa phụ trước khi bỏ. Xóa các ô hướng dẫn điền và câu nhắc nội bộ sau khi có dữ liệu.
