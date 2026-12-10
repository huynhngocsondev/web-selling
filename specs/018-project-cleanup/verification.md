# 018 — Rà soát và bằng chứng kiểm chứng

## Mốc so sánh

- Kiểm kê **1.128 đường dẫn** trong Git index, gồm **666** tệp JS/TS ở client/server được quét quan hệ import và **711** tệp source/config trong phạm vi formatter sau cleanup. Baseline có đủ 18 thay đổi đã stage của 016/017. Index `30ccd02e4ff8aae712209c0aa3d113a72a28bcf3` được chụp trước khi sửa.
- Đối chiếu Constitution, yêu cầu R-02/R-06–R-10, các điểm vào Vite/Express/Vercel, import động, khai báo kiểu tự nạp, lệnh CLI, test runner, npm scripts, cấu hình và tài liệu. Dùng workflow Spec Kit 1.1.3 đã cài, với script PowerShell kiểm tra đường dẫn, tạo plan/tasks từ template và kiểm tra prerequisites.
- Analyze: FR-018-01 có pha formatter và T003; FR-018-02 có baseline/index và quyết định SAFE ở T001–T002; FR-018-03 có kiểm hai mốc tại T001/T003–T004 và bằng chứng tại T005. Quy tắc không ghi vào ứng dụng thật, không đổi quyền/hợp đồng hay spec lịch sử nhất quán qua spec/plan/tasks. Mục chưa xác minh là nghiệm thu của các smoke, không phải thiếu yêu cầu triển khai cleanup.

## Kết quả phân loại

| Nhóm | Quyết định và căn cứ |
|---|---|
| SAFE — file | Xóa **177** file trong `client/.headless-profile/` (Chrome cache, crash metadata, dữ liệu trạng thái profile). Không có tham chiếu runtime/CLI/route/build/CI hoặc URL phục vụ public; không có Chrome đang chạy bằng profile này, và smoke sử dụng profile tạm riêng. Thêm ignore đúng thư mục. Đây không phải dữ liệu MongoDB hay backup nghiệp vụ. |
| SAFE — mã | Bỏ **14** binding import, **3** biến/hằng, **7** hàm cục bộ và **2** khai báo kiểu. Mã thừa tập trung ở catalog, seed CLI, DTO tiền và reference session. Bỏ một tham số private không dùng, đánh dấu hai tham số Express không dùng và giữ chữ ký middleware. Không xóa component, module nghiệp vụ hoặc public export. |
| SAFE — CSS | Bỏ nhánh `.account-panel h1` không có consumer. Giữ `.auth-heading h1`, thứ tự stylesheet, tokens và responsive rules. Trong CSS build, bỏ thêm các utility do profile bị quét trước đây (`container`, `inline-block`, `resize`, `lowercase`, `shadow`, `blur`); đối chiếu các selector còn lại cho thấy danh sách declaration không đổi. |
| REVIEW | Giữ asset công khai `client/public/demo-furniture/` vì seed và URL lưu trong dữ liệu có thể tham chiếu; giữ CLI vận hành ít gọi, smoke cũ, và báo cáo HTML staged `specs/017-catalog-color-migration/duyet-mau-san-pham.html` thuộc lịch sử 017. Không suy unused chỉ từ việc thiếu import trực tiếp. |
| KEEP | Giữ module khai báo `client/src/i18n/i18next.d.ts`, entry points, fallback dữ liệu cũ, validator, indexes, log vận hành/audit, toàn bộ spec/rollback. Rà duplicate format VND, variant/color và validation; bỏ implement cục bộ không gọi, không hợp nhất các helper đang chạy có contract khác nhau (null, locale, dữ liệu lịch sử). Không tìm thấy debug production đủ căn cứ xóa. |
| Dependency | Không gỡ package đang được runtime, build, CLI/test hoặc typecheck dùng. Chỉ thêm Prettier **3.10.2** ở root, pin chính xác và cập nhật npm lockfile qua npm. Không nâng framework hoặc thêm lint mới. |

Lần quét tên export bổ sung kiểm **1.295** named export. Có **37** tên chỉ xuất hiện một lần trong AST đã quét, gồm wrapper API ở `client/src/api.ts`, hook readiness/fixture, document types của Mongoose và helper provider. Đây là tín hiệu REVIEW; kết quả không chứng minh không có consumer gián tiếp hoặc bên ngoài repository.

## Formatting và thống kê

- `.prettierrc.json`: hai space, dấu nháy đơn, dấu chấm phẩy, trailing commas, chiều rộng 110, LF. HTML giữ whitespace nhạy cảm; không dùng plugin sắp import. `.gitattributes` giữ LF cho source/config trên Windows. `.prettierignore` loại build, dependency, lockfile, môi trường, profile, vendor/public, catalog generated và lịch sử docs/spec.
- Đường dẫn đã xóa và đã format: [files.md](files.md). **670/711** file thay đổi format; **41/711** vốn đã đạt. Trong **710** file đã tồn tại thuộc phạm vi: **103.238** dòng tại baseline, **103.163** sau cleanup (giảm **75** dòng); sau format **164.003** dòng cho **711** file, gồm config mới. Số dòng tăng chủ yếu do ngắt dòng và JSX. Profile xóa riêng **19.107** dòng file text cùng các file nhị phân.
- So với index, diff tracked trước ghi STATUS có **808 file**, `+86.264 / −44.595`; không tính file mới chưa stage. So AST TS, dữ liệu JSON, CSS; các khác biệt JSX đã đối chiếu bằng React emit (gộp các đoạn chuỗi kề nhau), payment bằng JS emit, CSS bằng selector/declaration của cả hai bản build. Không phát hiện thay đổi hiển thị từ formatter qua những kiểm tra này.
- `git diff --check` cho 018 đạt. `git diff --cached --check` vẫn báo trailing whitespace đã có trong HTML staged 017; giữ nguyên index và không đưa lỗi cũ này vào diff cleanup.

## Lệnh kiểm lại

- Định dạng: `npm run format` và `npm run format:check` từ root. Build/kiểu: `npm run build` và `npm run typecheck`. Repo không có lệnh lint; dùng thêm `tsc --noUnusedLocals --noUnusedParameters` ở cả hai workspace.
- Unit: `npm test --workspace=client` và `npm run test:unit --workspace=server`. Integration: `npm run test:integration --workspace=server` với MongoDB loopback `rs0`, `MONGODB_TEST_URI` và `AUTH_TEST_DATABASE` trùng tên `_test` theo guard. So sánh integration dùng bản sao mã nguồn không chứa `.env` local của ứng dụng.
- ColorSamples: từ `server`, `node --import tsx --test test/integration/catalog-color-migration.test.ts` dùng fixture và database `_test` do test tự tạo. Không áp dụng migration vào dữ liệu ứng dụng.
- Chrome: dùng profile/port riêng. `test:browser:catalog-lifecycle`, `test:browser:checkout`, `test:browser:customer-products` dùng stub; `test:browser:checkout:api` dùng Express thật và TEST_ONLY. Smoke bổ sung dùng fixture `_test` trên cùng client/server để kiểm Color Picker và giao diện storefront. Không gọi VNPAY Live.

## Kiểm chứng trước/sau

| Kiểm tra | Baseline | Sau cleanup/format |
|---|---|---|
| Unit client | 140 đạt | 140 đạt |
| Unit server | 256 + 49 đạt | 256 + 49 đạt |
| Integration theo npm (`_test`) | 335 đạt / 0 lỗi / 3 skip | 335 đạt / 0 lỗi / 3 skip; chạy tiếp 20 suite checkout bằng đúng test entry/preload vì lượt tuần tự hết thời gian |
| `catalog-color-migration.test.ts` | 1 đạt | 1 đạt |
| Typecheck/build | Đạt; Vite có cảnh báo kích thước bundle | Đạt; vẫn có cảnh báo kích thước bundle |
| Compiler unused | Client sạch; server báo các mục đã rà | Client/server sạch |
| Formatter / diff-check riêng 018 | Chưa có formatter | Đạt |
| Chrome `catalog-lifecycle` (stub) | Timeout chờ menu danh mục | Tái hiện |
| Chrome `checkout-flow` (stub) | `/login` thiếu `returnTo` mong đợi tại assertion | Tái hiện |
| Chrome `wishlist-recently-viewed` (stub) | Guest safe-return/Wishlist trực tiếp đạt; timeout chờ product detail | Cùng điểm dừng |
| Chrome `checkout:api` (`_test`) | Checkout/COD, lưu địa chỉ, order history/hủy, chặn STAFF đạt; dừng ở thao tác Admin `Mở đơn` | Các bước CUSTOMER tương ứng đạt. Chạy đến nhánh Admin thì dừng sớm hơn (`Sửa phí` hoặc quay lại đăng nhập; một lần Windows giữ file profile lúc cleanup). Chưa xác nhận được toàn bộ nhánh Admin; không đổi assertion |
| Chrome `admin-order-financial` (stub) | Timeout chờ chi tiết tài chính đơn | Cùng điểm dừng |
| Chrome `feature012:guard` (`_test`) | Runner dừng do Windows khóa file profile (`EBUSY`) | Cùng lỗi môi trường; không tính là đạt |
| Chrome trang chủ + quản trị sản phẩm (`_test`) | Đạt trang chủ/header/footer ở 390px, tải lại dark/light, đăng nhập ADMIN, tạo/đổi tên rồi tải lại sản phẩm | Cùng kết quả trên Chrome và Express thật |
| Chrome Color Picker (`_test`) | 016/017 đã có bằng chứng riêng | Tạo/sửa/hủy và tải lại SKU; RGB giống nhau ở Card/Quick View/Detail; Wishlist, giỏ hàng và 1440/768/390/320 đạt |

Lượt integration tại working tree có `.env` local hết thời gian ở cart. Sau đó dùng bản sao sạch (giống baseline), core/inventory/cart/customer-products và 26/46 suite checkout chạy đạt trong lượt tuần tự; 20 suite còn lại đạt qua runner chia nhóm, giữ riêng DB từng suite. Tổng hợp không đếm trùng. Ba skip giữ nguyên ở hai mốc (hai ca cần fixture PDF và một ca return evidence).

## Nghiệm thu bổ sung — 10/12/2026

### Phạm vi formatter và số dòng

Đối chiếu hash từng file với snapshot sau cleanup, trước format; chạy `Prettier.check` và kiểm ignore/parser trên cả 711 file:

| Phân loại trong 711 file | Số file |
|---|---:|
| Đã thay đổi và đạt | 670 |
| Đã đúng định dạng từ đầu, hash giữ nguyên | 41 |
| Bị ignore | 0 |
| Không có parser hỗ trợ | 0 |
| Bị bỏ sót, chưa đạt | 0 |

Trong các đường dẫn còn tồn tại thuộc đích của script npm, ngoài 711 file trên có **27** file bị ignore (24 file dưới `client/public/`, hai `.env.example` và dữ liệu địa phương generated) và **1** file không có parser (license `.txt` trong `server/data/`). Lockfile, docs/spec, backup và artifact ngoài phạm vi không thuộc mẫu số 711.

<details>
<summary>41 đường dẫn đã đạt trước khi format</summary>

```text
.prettierrc.json
client/src/admin/voucher-form.ts
client/src/catalog/product-format.ts
client/src/checkout/voucher-code.ts
client/src/components/ToastItem.tsx
client/src/components/ToastViewport.tsx
client/src/i18n/index.ts
client/src/locales/en/admin.json
client/src/locales/en/auth.json
client/src/locales/en/cart.json
client/src/locales/en/catalog.json
client/src/locales/en/checkout.json
client/src/locales/en/common.json
client/src/locales/en/layout.json
client/src/locales/en/shipping.json
client/src/locales/vi/admin.json
client/src/locales/vi/auth.json
client/src/locales/vi/catalog.json
client/src/locales/vi/checkout.json
client/src/locales/vi/common.json
client/src/locales/vi/layout.json
client/src/locales/vi/shipping.json
client/src/main.tsx
client/src/orders/payment-method-label.ts
client/src/theme/ThemeProvider.tsx
server/api/index.mts
server/src/cli/local-display-account-plan.ts
server/src/cli/seed-local-variant-color-samples.ts
server/src/orders/order-item-image.ts
server/src/payments/manual-refund-reference.ts
server/src/reports/report-scope.ts
server/src/reviews/review-summary.ts
server/src/runtime-readiness.ts
server/test/helpers/setup-checkout-payment-env.ts
server/test/unit/cart-request-readiness.test.ts
server/test/unit/client-origins.test.ts
server/test/unit/order-item-image.test.ts
server/test/unit/report-eligible-orders.test.ts
server/test/unit/report-period-grouping.test.ts
server/test/unit/report-scope.test.ts
server/test/unit/vercel-entrypoint.test.ts
```

</details>

Giữ Prettier 3.10.2: `printWidth: 110` là độ rộng mục tiêu để ngắt dòng; `tabWidth: 2`; `semi: true`; `singleQuote: true` cho JS/TS (JSON vẫn dùng nháy kép); `trailingComma: all` ở cú pháp hỗ trợ; `endOfLine: lf`. Một lần chuẩn hóa đã tăng **60.840 dòng** từ **103.163** lên **164.003**: `.ts` +32.419, `.tsx` +16.368, `.mjs` +8.192, `.json` +3.844, CSS/HTML +17. Con số chủ yếu đến từ việc tách JSX nhiều thuộc tính, object/array và lời gọi dài trong source, fixture và test; đổi CRLF sang LF không làm tăng số dòng. Giữ cả hai lệnh `format` và `format:check` hiện có ở `package.json`; đợt nghiệm thu chỉ kiểm, không chạy `--write`.

### Đối chiếu diff và phần staged

- So AST của JavaScript phát sinh từ checkout smoke, CDP helper, trang shipping/order/Admin, auth UI, checkout client, `AdminTableActions`, API client và checkout fixtures; so dữ liệu locale và AST CSS. Không thấy thay đổi hành vi ở các điểm đã kiểm; giữ nguyên kết quả đối chiếu React emit và CSS build ở trên.
- Mở rộng đối chiếu emit/AST ra **665** file TS/TSX/MTS/MJS. **658** file tương đương ngay; **7** file server còn lại khớp sau khi áp các xóa/đổi tên SAFE đã ghi nhận vào bản baseline trong bộ nhớ. Không phát hiện khác biệt khác do formatter.
- Git index vẫn là `30ccd02e4ff8aae712209c0aa3d113a72a28bcf3`; bản diff staged nhị phân có SHA-256 `46b554a7340a2c82acfc18fed45039c8d0e6a6aeca066066ad920b2de63dc290`. Working tree tách biệt với 18 thay đổi staged từ trước.

### Chạy lại checkout smoke nguyên bản

Chạy luân phiên baseline → sau cleanup, hai lần mỗi mốc, cùng Windows, Chrome 158.0.8127.108, Node 24.22.3, MongoDB loopback `rs0`, cùng cấu hình/fixture và database `_test` riêng. Hai cây không chứa `.env` ứng dụng; source, test và asset của bản sao sau cleanup khớp byte với working tree (736 file). Mỗi lượt dùng riêng port và Chrome profile.

| Lượt | Baseline | Sau cleanup |
|---|---|---|
| 1 | Dừng ở CUSTOMER: không tìm thấy `Yêu cầu hủy đơn` | Cùng điểm dừng |
| 2 | Cùng điểm dừng như lượt 1 | Dừng trước đó ở CUSTOMER: không tìm thấy field `Tên người nhận` |

Không lượt nào đi tới Admin; không dùng kết quả này để tuyên bố Admin đạt. Smoke nguyên bản vẫn giữ nguyên assertion. Lỗi `Mở đơn` đã có bằng chứng từ source ở cả hai mốc: `AdminOrderListPage` render `adminList.details` là **Chi tiết**, trong khi smoke tìm link có nguyên văn **Mở đơn**.

Chạy thêm đối chứng Admin riêng trên hai cây, cùng Chrome/Express thật và fixture `_test` theo quy trình của smoke:

- Ở 1280/768/360 px, nút **Sửa phí** có đúng nhãn và hiện ở cả hai mốc. Cả hai mở form, lưu từ 100.000 lên 125.000 VND và đọc lại đúng giá trị; phí snapshot của đơn cũ giữ **110.000 VND**. Không tái hiện điểm dừng `Sửa phí` trong phép thử riêng; chưa có bằng chứng để quy điểm dừng cũ cho 018.
- Ở cả ba viewport và cả hai cây, nút/link của đúng đơn ghi **Chi tiết**, không có link **Mở đơn**. Đi theo URL của link thật mở đúng đơn `PROCESSING` với hành động **Xác nhận giao hàng** có sẵn. Test đối chứng chỉ thêm phép đo ở thư mục tạm, không thay script/assertion gốc.
- Kết luận: **không phát hiện regression cleanup/formatting** trong hai thao tác Admin được điều tra. Đóng nghiệm thu trong phạm vi 018; các smoke nguyên bản vẫn chưa xanh toàn hành trình, và điểm dừng CUSTOMER/đọc màn hình sớm chưa được sửa.

### Kiểm tra tự động chạy lại

- Client unit **140/140**, server unit **256 + 49**, typecheck, build và `format:check` đạt. Lượt unit server đầu trên bản sao không có `.env` bị guard từ chối vì thiếu URI; cấp URI `_test` rồi chạy lại đạt.
- Integration `_test`: `shipping-rate-admin` **2/2**, `order-shipping-issue` **3/3**, `order-cancel` **3/3**, `catalog-color-migration` **1/1**. Không chạy migration vào database ứng dụng.
