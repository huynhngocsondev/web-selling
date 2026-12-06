# Quickstart — kiểm chứng COD, VNPAY Sandbox và trả hàng

## Kiểm chứng hiện hành — 06/12/2026

- Từ thư mục gốc: `npm run typecheck`, `npm run build`, `npm run test:unit --workspace=server`, `npm test --workspace=client`.
- Với MongoDB replica set local và `MONGODB_TEST_URI` trỏ tới DB `_test` theo guard, chạy `npm run test:integration:checkout --workspace=server`. `order-vnpay.test.ts` dùng thông tin merchant giả và IPN ký tại chỗ. `order-vnpay-refund.test.ts` kiểm giữ hạn mức và hoàn thủ công lịch sử. Các fixture không kết nối VNPAY.
- Mặc định checkout dùng COD. Khi test qua merchant Sandbox, cấu hình riêng phía server theo [hợp đồng PAY](contracts/vnpay-provider.md) và khai báo IPN HTTPS. Kiểm tra IPN trỏ đúng backend đang dùng DB thử nghiệm trước khi đặt đơn. Giao dịch thành công phải chuyển PAID qua IPN; hủy có xác nhận từ IPN phải giải phóng hàng; Return chỉ đọc. `docs/STATUS.md` ghi rõ các ca đã chạy qua merchant.

Các lệnh riêng cho MoMo trong phần dưới là lịch sử và không còn chạy được.

**Checkpoint 2026-11-13: 31/35 task hoàn tất.** MoMo owner decision mới dùng server ingress time của IPN hợp lệ, tách query requestId khỏi create ID và giữ payment orderId. T024/T026/T027 còn mở do current Developers pages trả HTTP 403 nên canonical/query/ack wire contract chưa được xác minh; T030 chờ merchant Test credentials, IPN HTTPS và giao dịch Sandbox thật. T034/T035 đã hoàn tất trước đó; COD/MoMo refund mới manual-only; VNPAY history/manual lookup giữ nguyên. Xem `docs/STATUS.md` và `tasks.md`.

MoMo checkout mới dùng `captureWallet`. Credentials chỉ được đọc ở backend. Return URL chỉ hiển thị order status từ API; chỉ IPN backend đã xác minh mới có thể settlement.

## Điều kiện

- Node 24, dependency theo lockfile, MongoDB local writable `rs0`. Integration dùng database `_test` được guard; không reset `furniture_dev` hay production.
- COD không phụ thuộc MoMo config. Sandbox local config dùng `MOMO_SANDBOX_ENABLED`, `MOMO_CONTRACT_VERIFIED`, `MOMO_PARTNER_CODE`, `MOMO_ACCESS_KEY`, `MOMO_SECRET_KEY`, `MOMO_RETURN_URL`, `MOMO_IPN_URL`. Cấu hình trong `server/.env` ngoài Git; không gửi credentials qua chat. `MOMO_CONTRACT_VERIFIED=true` chỉ sau khi current official docs/contract được xác minh. IPN URL phải HTTPS public và đăng ký ở cổng merchant MoMo. Hiện official docs trả HTTP 403 và chưa có Sandbox evidence.
- Refund COD/MoMo mới manual-only: ADMIN chuyển ngoài hệ thống rồi ghi transaction reference và success evidence; không gọi MoMo refund API. VNPAY history/attempts và manual refund lookup được giữ; UNKNOWN/PENDING/SUBMITTING lịch sử tiếp tục giữ capacity và không force-release.
- MoMo IPN chỉ settlement theo D-01 strict deadlines: valid signed+matching IPN server ingress `receivedAt < paymentDueAt`, verify xong `verifiedAt < verificationEndsAt`, amount/result/order/reservations hợp lệ trong transaction. Provider `responseTime` chỉ audit; Return/query không settlement. Query requestId tách khỏi create requestId và giữ nguyên payment orderId. Official wire signatures/query/ack contract vẫn chưa xác minh nên live capability fail closed.
- Ảnh test dùng JPEG/PNG/WebP TEST_ONLY; `RETURN_UPLOAD_DIR` (CUSTOMER return-request evidence) và `REFUND_EVIDENCE_UPLOAD_DIR` (ADMIN refund receipts) là hai thư mục absolute private riêng, nằm ngoài Git và cách ly dữ liệu người dùng. Không dùng chung namespace, không đưa ảnh cá nhân/bằng chứng chuyển tiền thật vào repo.

## Kiểm tra sau implementation

1. COD: cart → quote → COD → order CONFIRMED/payment UNPAID → ADMIN PROCESSING/SHIPPING → một thao tác xác nhận giao thành công/thu đủ. Kiểm tra PAID/COMPLETED, actor/time, `onHand`/reservation/issue; replay và sai trạng thái không nhân hiệu ứng. Hủy COD chưa thu không có refund.
2. MoMo fixtures (`server/test/integration/order-momo.test.ts`): captureWallet handoff, IPN signature/binding/amount/result, duplicate, server-ingress exact/late cutoffs (provider responseTime ignored), verify deadline boundary, timeout and separate-query-requestId recovery. Đây là TEST_ONLY evidence, không phải MoMo Sandbox transaction. VNPAY no-new-checkout/legacy-history fixture riêng.
3. Paid cancellation trước shipping: CUSTOMER gửi, ADMIN duyệt/từ chối, race với SHIPPING; kiểm tra release/obligation một lần, chưa coi đã hoàn.
4. Return: đơn đã giao/paid, submit trước/tại/sau mốc 168h, chọn SKU/quantity, ảnh hoặc giải thích; ADMIN duyệt một phần, nhận/kiểm tra, refund; test reject/re-submit, one active, lượng/tổng tiền/phí giao nhiều request và stock receipt hợp lệ.
5. Test ownership/STAFF, CSRF, duplicate/refund timeout/unknown, upload type/size, direct URL/reload/Back, desktop/tablet/mobile và keyboard. Browser `localhost:5173` chỉ dùng API thật với target thử được guard hoặc dữ liệu test được chủ dự án cho phép; ghi rõ mức bằng chứng.

```powershell
npm run typecheck
npm run build
git diff --check
```

## Chạy lại fixture refund UNKNOWN (PowerShell, tại thư mục `server`)

```powershell
$env:AUTH_TEST_DATABASE='webselling_auth_checkout_refundunknown_test'
$env:MONGODB_TEST_URI='mongodb://127.0.0.1:27017/webselling_auth_checkout_refundunknown_test?replicaSet=rs0'
node --import tsx --import ./test/helpers/setup-checkout-env.ts --test test/integration/order-vnpay-refund.test.ts
```

File test tự đặt cấu hình TEST_ONLY; không gọi VNPAY hoặc gửi refund. Bao gồm 6 ca: endpoint gửi mới bị chặn dù cờ env cũ bật, quyền ADMIN/CSRF, UNKNOWN lịch sử giữ hạn mức và chặn manual, signed terminal response lịch sử chỉ cộng ledger một lần, COD/VNPAY evidence bắt buộc, replay/idempotency. Toàn checkout: từ root đặt MONGODB_TEST_URI như trên rồi `npm run test:integration:checkout --workspace=server`; runner sinh database `_test` riêng từng file và cleanup.

Browser smoke fixture: `server/test/browser/momo-live-api-smoke.ts`. It starts isolated Vite/Chrome and guarded checkout `_test`, installs a TEST_ONLY provider transport override, performs checkout→fake MoMo handoff→signed fixture IPN→backend PAID, and checks MoMo Return only resolves status. No provider network or money movement; not Sandbox evidence.

ADMIN vào hồ sơ hoàn hoặc yêu cầu trả từ navigation hiện có. Panel cho biết requestId, trạng thái và hạn mức đang giữ; refresh chỉ đọc dữ liệu đã lưu, không query nhà cung cấp. Không có nút gửi refund hoặc ADMIN ép success/failure. Nếu attempt lịch sử đang UNKNOWN/PENDING, khoản đó tiếp tục giữ hạn mức; chưa có cơ chế truy vấn/provider notification để xác minh attempt mất phản hồi, nên không thể ghi thêm manual refund cho payment đó.

## MoMo fixture tests (PowerShell, thư mục `server`)

```powershell
$env:AUTH_TEST_DATABASE='webselling_auth_checkout_momo_test'
$env:MONGODB_TEST_URI='mongodb://127.0.0.1:27017/webselling_auth_checkout_momo_test?replicaSet=rs0'
node --import tsx --import ./test/helpers/setup-checkout-env.ts --test test/integration/order-momo.test.ts
```

Lệnh không gọi MoMo và không di chuyển tiền: transport/IPN signature là TEST_ONLY fixture, database bắt buộc `_test`. Fixture settlement không phải Sandbox evidence. Current MoMo docs/source-time gate remains open until verified.
