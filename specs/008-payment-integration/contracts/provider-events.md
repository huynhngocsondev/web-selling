# VNPAY legacy event contract — history compatibility

VNPAY is retired for new checkout on 2026-11-13. The following PAY/IPN/query/refund notes are historical compatibility/research only; they do not authorize new VNPAY PAY/checkout or provider refund submission. New checkout is MoMo Sandbox `captureWallet`; see `momo-provider.md`. Preserve VNPAY history, admin lookup, reconciliation and manual refund behavior.

Tài liệu chính thức kiểm tra 2026-11-05: [PAY/IPN](https://sandbox.vnpayment.vn/apis/docs/thanh-toan-pay/pay.html), [querydr/refund](https://sandbox.vnpayment.vn/apis/docs/truy-van-hoan-tien/querydr%26refund.html). Chưa có sandbox evidence; legacy events giữ tương thích.

## PAY và IPN

- PAY 2.1.0 sandbox: URL GET với `vnp_TmnCode`, `vnp_TxnRef` unique, `vnp_Amount=VND×100`, `vnp_CreateDate`, `vnp_ExpireDate`, currency, locale, merchant return URL, IP và HMAC-SHA512 theo tài liệu. Snapshot/backend quyết định amount; không log secret.
- Handoff và URL sandbox đã nối theo cấu hình explicit, default-off; merchant/secret fixture chỉ chứng minh hợp đồng nội bộ, không chứng minh đăng ký IPN hay giao dịch VNPAY thật. `VNPAY_SERVER_IP` là IP server dùng cho querydr; callback URL phải HTTPS, không khẳng định endpoint đã public/đăng ký chỉ vì cấu hình hợp lệ.
- IPN GET server-to-server qua HTTPS: trước mọi side effect xác thực HMAC, configured merchant, attempt reference, VND/amount, transaction ID và **cả** `vnp_ResponseCode=00` và `vnp_TransactionStatus=00`. Invalid/duplicate/unknown/order mismatch trả RspCode/Message theo official contract; capture event durable trước ack thành công, dedup và recovery theo attempt/transaction identity.
- Owner decision 2026-11-12 cho VNPAY sandbox thay nguồn time: `receivedAt` là server timestamp lúc IPN được nhận; `verifiedAt` là server timestamp sau khi signature/binding/amount/status được xác minh. `vnp_PayDate` tùy chọn, audit-only; không được dùng cho cutoff hoặc PAID. Chỉ `receivedAt < paymentDueAt` và `verifiedAt < verificationEndsAt` (cả hai strict) cùng order/reservation/payment eligible mới auto-PAID.
- ReturnURL browser chỉ là status-view; không ghi PAID. Failed xác định được retry cùng method trước hạn; pending/unknown query đúng attempt, không tạo charge mới. Callback sau hủy/hết hạn hoặc tiền nhận muộn được lưu/đối soát, không reopen.

## Query/refund

- `querydr`/`refund` POST JSON endpoint sandbox theo official contract, HMAC-SHA512 chuỗi trường đúng thứ tự, stable request IDs, request outside transaction. `vnp_TransactionDate` là merchant create date GMT+7, không thay paidAt.
- Refund provider API là lịch sử/không còn dùng cho khoản hoàn mới theo owner decision 2026-11-12. Các response terminal đã nhận trước quyết định vẫn chỉ được xử lý qua verifier có signature/binding; attempt mơ hồ giữ amount hold, không retry hoặc override. Refund COD/VNPAY mới chuyển ngoài ứng dụng rồi ADMIN ghi nhận evidence.
- Sandbox test thật là gate riêng; fixture/mocked signatures không đóng gate và không gọi tiền thật.

## Kết quả đối chiếu 2026-11-12

Official querydr request dùng TxnRef/TransactionDate thanh toán gốc; chưa xác nhận cách chỉ định một refund RequestId hay phân biệt nhiều partial refunds cùng số tiền. Do đó querydr success/type 01 không phải bằng chứng hoàn. Verifier nội bộ lịch sử yêu cầu signed response/OrderInfo/amount/type/merchant/TxnRef correlation; chỉ terminal result hợp lệ được cập nhật. Chưa có query/callback adapter để khôi phục response đã mất. Sau owner decision manual-only, mọi attempt lịch sử UNKNOWN/PENDING vẫn giữ hạn mức và ADMIN không có force-release; refund mới không gửi tới provider.

## Adapter SDK `vnpay@2.5.2` — 2026-11-12

- Package `VNPay.buildPaymentUrl` nhận `vnp_Amount` bằng VND và tự nhân ×100. Adapter truyền `Number(amountVnd)` sau int64/maximum check, không encode trước; test xác nhận wire amount là đúng total ×100 và SDK verify URL đưa amount về lại VND.
- `VNPay.verifyIpnCall` kiểm tra HMAC và `isVerified`; package `isSuccess` chỉ xét `vnp_ResponseCode`, nên server tiếp tục tự yêu cầu `vnp_TransactionStatus=00`, merchant, TxnRef, exact amount, transaction ID và attempt/payment/order matching. Secret nằm trong server config; SDK logging disabled. Return URL vẫn là status-only.
- Package verification không xác minh `vnp_PayDate`, và policy sandbox không còn dùng field này. Đơn IPN đủ điều kiện được settle theo server receive/verify timestamps; legacy source policies không đổi.
- Source/docs reviewed: npm `2.5.2`, MIT, registry gitHead `2e60174af834e06a9eabfedfbf0ec7b95db82b11`; official library docs `https://vnpay.js.org/` (create-payment-url, installation, verify-ipn-call, best-practices). Runtime tested on Node 24. SDK `verifyIpnCall.isSuccess` treats response code success as success; endpoint additionally requires transaction status `00` and all project binding/amount checks.
- SDK verifier is paired with the existing constant-time local HMAC check because inspected package implementation compares digest strings directly; both must accept before event handling.

## Owner decision D-02 VNPAY sandbox — 2026-11-12

- For verified VNPAY sandbox IPN only, server captures `receivedAt` on endpoint receipt and `verifiedAt` after signature/binding verification; do not use `vnp_PayDate` or browser Return URL for deadline eligibility. `receivedAt < paymentDueAt` and `verifiedAt < verificationEndsAt` are strict. Require authenticated merchant/attempt/order, exact amount, transaction identity, both success fields, PENDING_PAYMENT order, eligible payment and matching HELD reservations. A single transaction commits Payment PAID, Order CONFIRMED, Reservation ALLOCATED, PaymentAttempt SUCCEEDED_VERIFIED and event CLAIMED.
- Exact/later paymentDueAt is reconciliation only while existing grace is active; at/after verificationEndsAt expiry/cancel/release stays one-time per D-01. Cancelled/terminal order never reopens. Query recovery cannot fabricate the IPN receive timestamp; only authenticated IPN is the settlement source under this owner decision. Legacy provider policies and refunds are unchanged.
- If a successful authenticated querydr receipt was stored before its IPN arrives, a later matching IPN may promote that exact transaction evidence and use its own server-receivedAt; event/transaction uniqueness and CAS still ensure one settlement. Querydr alone cannot PAID.

## Refund owner decision — 2026-11-12

- VNPAY Sandbox is payment-only. No new `vnp_Command=refund` is sent by application; COD/VNPAY transfers occur externally and ADMIN records success with transaction reference plus evidence. Historical `RefundAttempt` and `PaymentEvent` records remain readable. SUBMITTING/PENDING/UNKNOWN holds capacity and blocks manual duplication until the old result is verified; no force-release or status override. Refund-send flag is removed/disabled; the payment SDK checkout capability is unchanged.
