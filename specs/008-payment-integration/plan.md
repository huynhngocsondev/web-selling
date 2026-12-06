# Implementation Plan: COD, VNPAY Sandbox và yêu cầu hủy/trả/hoàn

## Kế hoạch hiện hành — 06/12/2026

1. Giữ transaction checkout tính giá, voucher, payment/attempt và giữ kho trước khi tạo URL VNPAY. Dùng tham chiếu attempt duy nhất và hai deadline của đơn; replay dùng lại attempt.
2. Nhận IPN GET, chụp thời điểm server nhận trước khi xử lý, xác minh chữ ký và dữ liệu khớp; tái dùng transaction settlement để chốt payment, order và reservation. Receipt muộn/sau hủy phục vụ ADMIN đối soát.
3. Chuyển checkout, chi tiết đơn và Return sang VNPAY; giữ tra cứu/hoàn thủ công cho dữ liệu VNPAY cũ. Return chỉ đọc theo quyền sở hữu. Gỡ provider, enum, cấu hình và test MoMo; không cần migration dữ liệu local cho việc này.
4. Kiểm chứng bằng fixture MongoDB `_test` (signed IPN, deadline, replay, race và history), typecheck và build. Nghiệm thu Sandbox qua merchant thực hiện riêng khi có cấu hình và được duyệt; production bị khóa.

Chi tiết wire và runtime: [hợp đồng VNPAY](contracts/vnpay-provider.md). Phần kế hoạch dưới đây là mốc lịch sử; các gate và hạng mục riêng cho MoMo đã bị thay thế.

**Feature**: `008-payment-integration` | **Updated**: 2026-11-13 | **Spec**: [spec.md](spec.md) | **Branch thực tế**: giữ nguyên nhánh hiện tại, không tạo 009

## Summary

Mở rộng dịch vụ order/payment/reservation hiện có để checkout mới dùng COD/MoMo Sandbox `captureWallet`, bảo toàn VNPAY history. COD hoàn thành vòng đặt–giao–thu độc lập provider. Hủy sau PAID và trả từng dòng được quản lý riêng, kiểm soát race, ảnh và giới hạn tiền; ADMIN hoàn thủ công sau khi chuyển ngoài hệ thống. MoMo phải xác thực server-to-server IPN, không tin Return URL; timeout phải khôi phục cùng attempt/idempotency, không thu trùng. VNPAY checkout mới gỡ khỏi capability nhưng payment/event/attempt lịch sử, admin lookup và manual reconciliation/refund cần thiết được giữ. Kế hoạch kỹ thuật chi tiết: [cod-vnpay-returns-plan.md](cod-vnpay-returns-plan.md); contract chuyển đổi: [cod-vnpay-returns-contract.md](cod-vnpay-returns-contract.md).

## Technical plan — owner MoMo settlement/query decision 2026-11-13

- MoMo automatic settlement eligibility uses server ingress `receivedAt` of a valid signed+matching IPN, strictly `< paymentDueAt`; capture that timestamp before session/body parsing. Capture `verifiedAt` only after signature and order/attempt/amount/transaction binding, strictly `< verificationEndsAt`. Provider `responseTime` is audit-only, never the eligibility clock. Return and query are non-settling; only a valid IPN can commit PAID. Late IPN stays in reconciliation.
- Keep D-01 values and stored deadlines unchanged: due at createdAt + 15 minutes, verification end + exactly 5 minutes; no online charge/retry from due; hold through grace; expiry at the fixed end remains once-only. This is a new MoMo-specific owner rule and does not change the existing VNPAY-history handling.
- Query request IDs must be distinct from the original create request ID; query `orderId` remains the original payment/order identity. Each status query uses a unique request ID. Query response is for recovery/display only and cannot settle. Ambiguous create (`timeout`, 422/resultCode 7000) remains UNKNOWN and cannot trigger a new attempt/create. If a documented retry of create is ever enabled, it must use the exact original request payload and requestId; preserve no-retry behavior until idempotency semantics are verified.
- Before implementation: re-fetch official create/IPN/query docs and compare canonical HMAC strings; the current Developer pages have returned 403, so record any unresolved wire-contract fields and keep provider gates closed. Implement state/timestamps and separate query identity; add tests for signature binding, server-received exact/late boundaries, verify cutoff, duplicate delivery, create timeout and 7000 recovery; run targeted MoMo unit/integration and typecheck. Do not run live provider calls; T030 remains gated by merchant Test credentials and registered HTTPS IPN.

## Technical Context

- React/TypeScript client, React Router, Tailwind 4, shared shadcn/Radix/Lucide; Node 24, Express 5.3, Mongoose 9.11, MongoDB replica-set transactions. Dùng `BigInt`/int64 và decimal JSON; không đưa giá client làm căn cứ.
- Tái sử dụng quote/config fences, cart CAS, `createInternalOrder`, order/reservation release/fulfillment, event ledger/recovery/settlement, ADMIN refunds và route guards. Không thực hiện provider I/O trong transaction; MoMo create/query/status recovery và transport timeout nằm ngoài transaction, kết quả commit qua conditional state/fence.
- Guard `_test` writable rs0 cho integration; browser dùng API thật với database `_test` riêng; không reset `furniture_dev`. VNPAY checkout/IPN adapter đã gỡ cùng dependency `vnpay`; giữ schema/DTO/payment reads/admin lookup/manual reconciliation/refund history.
- MoMo official source supplied: [captureWallet](https://developers.momo.vn/v3/vi/docs/payment/api/wallet/onetime/), [Notification/IPN](https://developers.momo.vn/v3/vi/docs/payment/api/result-handling/notification/) and transaction query. Rechecked 2026-11-13; all current Developer pages returned HTTP 403. Exact current canonical request/response/IPN/query signature fields, 204 acknowledgement and query result semantics remain unverified. Owner decision 2026-11-13 separately settles MoMo eligibility to server ingress of valid IPN (not provider responseTime); this is the active cutoff rule. Provider capability remains default-off pending wire contract and T030 requirements.
- Ảnh lưu local ngoài Git, cấu hình đường dẫn, validate MIME theo nội dung/kích thước/số lượng, quyền sở hữu/ADMIN khi đọc, tên ngẫu nhiên, cleanup thất bại; không expose static directory. Chi tiết tại [data-model.md](data-model.md) và [contracts](contracts/).

## Constitution Check

| Nguyên tắc | Đánh giá |
|---|---|
| I Nguồn và quyết định | PASS: 168h bao gồm đúng mốc, line-level, phí giao cộng dồn và COD được chủ dự án chốt; hiến chương 1.3.0 được phê duyệt cập nhật. |
| II Backend thẩm quyền | PASS theo thiết kế: ownership/role/CSRF, giá, tiền, status và evidence kiểm tra server; return URL không quyết định PAID. |
| III Nhất quán | PASS theo thiết kế: COD allocation, xuất hàng, thu tiền, return/refund và callback dùng transaction/CAS/idempotency; giữ legacy và D-01/D-02 online. |
| IV Truy vết | PASS theo thiết kế: FR-001–019 gắn R-01/R-03/R-05–R-10 và test/task tương ứng. |
| V Bằng chứng | Implementation/test fixture đã có; provider contract/Sandbox chưa nghiệm thu. Phải phân biệt fixture, `_test`, browser API thật và MoMo sandbox thật. |

## Phases và dependencies

1. **Foundation:** baseline, thiết kế policy version/null deadline, model DTO backward compatibility, indexes/readiness, protected upload và test harness. Không chạy migration tự động, không sửa lịch sử cũ.
2. **COD end-to-end:** test trước; placement atomic `CONFIRMED`/`UNPAID`/`ALLOCATED`, no expiry, shared fulfillment, atomic COD delivered/collected, idempotency/cancel/race; CUSTOMER/Admin UI và browser.
3. **Hủy/trả/hoàn end-to-end:** request model và active guard, pre-shipping paid cancellation vs SHIPPING fence, partial returns/168h inclusive, approval/receipt/inspection, protected attachments, ledger bounds và manual refund, integration/UI/role tests. Có thể test return với COD không phụ thuộc VNPAY credentials.
4. **MoMo Sandbox:** `captureWallet` create/signature, IPN signature/binding/amount/result, stable same-attempt request identity on timeout, authenticated provider status recovery when documented, Return status-only, strict deadline/late/cancel behavior. VNPAY new handoff/IPN/refund-send surface is removed; VNPAY history remains readable and manually processable.
5. **Cross-cutting:** schema/readiness/legacy, restart/recovery, stock concurrency, permission/CSRF, direct/reload/history/responsive, root typecheck/build/diff, cập nhật trạng thái. Mã test trước theo Spec Kit; không đánh dấu task chỉ vì helper hiện có.

## Concurrency / invariants

- COD placement, inventory hold, payment và cart CAS một transaction; delivery+COD collection cùng transaction và unique event. ADMIN shipping tạo một issue, consume reservation và giảm onHand/reserved một lần; COD không yêu cầu PAID trước giao.
- Mỗi order tối đa một request hoạt động; request creation và SHIPPING cùng ghi conditional Order/version/fence để không xảy ra write skew. Paid cancellation approval hủy/release/obligation atomically; sau giao order giữ COMPLETED.
- Return cumulative counters theo line/snapshot, payment và phí giao được update cùng transaction/unique idempotency; request rejected không tiêu hao lượng. `deliveredAt + 168h` bao gồm đúng mốc submit, xử lý sau hạn vẫn được.
- Receipt/provider event dedup, terminal late/cancelled không reopen/re-reserve; failed/unknown refund không được cộng vào amount refunded hoặc retry mù. Partial return không auto-restock; inventory receipt/adjustment có nguồn và idempotency riêng.

## Project Structure

`server/src/{models,orders,payments,checkout,routes,inventory}`, `client/src/{checkout,orders,payments,components}`, `server/test/{unit,integration,browser}`; feature artifacts trong `specs/008-payment-integration/`. File legacy giữ lịch sử, không làm nguồn quy tắc mới.

## Complexity Tracking / Gates

- MoMo official docs returned 403. Exact signature canonicalization, query endpoint/idempotency, IPN acknowledgment and terminal-result semantics remain unverified. Owner decision provides MoMo's server-received IPN cutoff; it is separate from VNPAY's history rule. Keep live capability gated until wire contract and T030 acceptance are complete.
- VNPAY `vnp_PayDate`/server-IPN rule applies only to existing VNPAY history. Do not delete stored data, provider IDs, events, admin lookup or manual refund handling while removing new checkout-only code/dependency.
- Local upload là dữ liệu riêng tư: đặt giới hạn kỹ thuật trong contract, không lưu path/secret trong DTO/log, test content sniff và authorization.
- Implementation có guarded COD, cancellation/return, MoMo fixture và legacy regression coverage; MoMo official contract/access, timestamp provenance và live Sandbox vẫn là gates. Không gắn nhãn fixture là MoMo Sandbox acceptance.
