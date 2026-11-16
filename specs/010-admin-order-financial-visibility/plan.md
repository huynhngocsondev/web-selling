# Implementation Plan: Hiển thị tài chính đơn hàng cho Admin

**Branch**: `feat/010-admin-order-financial-visibility` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/010-admin-order-financial-visibility/spec.md`

## Summary

Mở rộng dữ liệu đọc của chi tiết đơn Admin hiện có để trình bày snapshot phải thu, thực nhận/thanh toán và tổng nghĩa vụ hoàn; hỗ trợ cả legacy `RefundCase` lẫn `ReturnRefundObligation` và liên kết đến đúng workspace tra cứu. Không thêm luồng ghi. Backend tổng hợp từ order/payment/refund/event records, phát hiện dữ liệu thiếu hoặc trùng mơ hồ, và giữ authorization ADMIN-only. Client phân biệt dữ liệu rỗng đã xác nhận (`0 ₫`), lịch sử không đủ (`Chưa có dữ liệu`) và lỗi truy vấn (lỗi tải + retry).

## Technical Context

**Language/Version**: TypeScript 6.0; Node.js 24; React 19.

**Primary Dependencies**: Express 5, Mongoose 9, React Router 8, Tailwind CSS 4 và component primitives hiện có. Không dự kiến thêm dependency.

**Storage**: MongoDB hiện có; chỉ đọc `orders`, `payments`, `paymentEvents`, `refundCases`, `returnRefundObligations` và liên kết `customerReturnRequests`. Không thay schema, migration hoặc dữ liệu lịch sử.

**Testing**: Node test runner hiện có, test tích hợp backend với MongoDB loopback `rs0` trên DB `_test`, client tests, typecheck/build; browser/API smoke khi cập nhật UI nếu khả năng môi trường cho phép.

**Target Platform**: Website Admin desktop/mobile và Node API.

**Project Type**: Ứng dụng web client/server.

**Performance Goals**: Không đặt SLA mới cho một trang chi tiết đơn. Không mở rộng danh sách Admin; truy vấn thêm chỉ giới hạn vào record liên quan tới một order/payment. Giữ trạng thái loading/retry hiện có.

**Constraints**: Read-only; không thay đổi role, payment/refund/stock; tiền nguyên VND; giữ no-store và authorization hiện tại; không biến missing data thành 0. Tách lỗi tải khỏi trạng thái rỗng.

**Scale/Scope**: Một order detail Admin, một payment/order (nếu có), cùng danh sách hồ sơ hoàn và các payment events liên quan; không thay đổi Admin order list.

## Constitution Check

### Trước nghiên cứu

- **Yêu cầu có nguồn và truy vết**: PASS — spec liên kết R-01, R-05, R-06, R-08; quyết định 2026-11-15 được ghi trong Clarifications.
- **Backend là nguồn quyền/dữ liệu**: PASS — route API hiện tại yêu cầu authenticated ADMIN; client route cũng yêu cầu role ADMIN. Không dựa vào ẩn UI làm authorization.
- **Tài chính tách bạch và bất biến**: PASS — đọc Order snapshot; tách Payment receipts/allocated amount/refund status; không cập nhật order/payment/refund/inventory.
- **Tính năng tối thiểu và có acceptance**: PASS — chỉ mở rộng trang chi tiết và điều hướng tra cứu; AC-010-01–10 bao phủ chính/empty/missing/error/role.
- **Kiểm chứng minh bạch**: PASS — plan nêu suite `_test`, quyền và các giới hạn; plan không coi test là đã chạy.

### Sau thiết kế

- **ADMIN-only xuyên UI/API**: PASS — giữ `RequireRole(ADMIN)` ở client và `requireAuth` + `requireRole('ADMIN')` tại router server; không tạo endpoint tài chính công khai.
- **No write side effects**: PASS — chỉ read DTO/query và navigation; không gọi service tạo hồ sơ, confirm payment/refund hay mutate kho.
- **Không đếm trùng/không suy diễn**: PASS với nguyên tắc dedupe theo identity nguồn bên dưới; dữ liệu chồng lấn không thể chứng minh được biểu thị là không đủ dữ liệu thay vì cộng phỏng đoán.
- **Phân biệt empty/missing/error**: PASS — response read model có trạng thái rỗng/không đủ dữ liệu; lỗi truy vấn dùng error response và retry client.

## Research Decisions

Các kết quả và căn cứ code được lưu tại [research.md](research.md).

- Dùng `GET /api/admin/orders/:orderId` hiện có; tạo wrapper/projection detail riêng quanh base `adminOrderDto`, vì `adminOrderDto` hiện đang phục vụ cả list và detail. Chỉ detail truy vấn thêm ReturnRefundObligation/transfer events; giữ nguyên payload và query work của `GET /api/admin/orders`.
- Order snapshot là nguồn duy nhất cho tiền hàng/phí giao/tổng. Payment và `VERIFIED_RECEIPT` events là nguồn số tiền nhận; số receipt nhận và số `verifiedReceivedAmountVnd` đã phân bổ hiển thị tách biệt khi không bằng nhau.
- Refund summary đọc cả hai collection theo `orderId`. Empty chỉ được trả khi cả hai truy vấn hoàn tất thành công và không tìm thấy record. Thiếu dữ liệu có thể tính toán trả metric null/unknown; lỗi truy vấn làm GET thất bại, không trả summary giả.
- Đã hoàn dựa trên refund transfer events đã xác nhận, khử lặp theo ID sự kiện và stable transaction/reference identity. Không cộng `RefundAttempt` PENDING/UNKNOWN/SUBMITTING.
- Luồng hiện tại chặn ReturnRefundObligation khi cùng payment đã có RefundCase. Nếu lịch sử chứa cả hai loại mà có quan hệ nguồn chứng minh cùng một nghĩa vụ/khoản chuyển, collapse nghĩa vụ đó và count transfer event một lần. Nếu hai record chồng lấn nhưng không có liên kết đủ để kết luận chúng là cùng nghĩa vụ hay độc lập, không cộng đôi; giữ link từng record và trả các tổng bị ảnh hưởng là “Chưa có dữ liệu”. Không dedupe chỉ vì hai amount bằng nhau.
- Không thêm bảng mới hay external dependency. Admin order detail hiện có retry/error patterns và link tới `/admin/refunds/:refundCaseId` hoặc `/admin/refunds/returns/:requestId`.

## Design & Contracts

- Finance read model, source records, arithmetic, completeness states và deduplication: [data-model.md](data-model.md).
- Bổ sung cho endpoint hiện hành, lỗi, visibility states và role contract: [contracts/admin-order-financial-read.md](contracts/admin-order-financial-read.md).
- Cách kiểm tra thủ công/automation dự kiến: [quickstart.md](quickstart.md).

## Project Structure

### Documentation (this feature)

```text
specs/010-admin-order-financial-visibility/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── admin-order-financial-read.md
├── checklists/
│   └── requirements.md
└── spec.md
```

### Source Code (repository root)

```text
server/src/orders/
├── order-query-service.ts       # shared base DTO + detail-only financial projection
└── routes/orders.ts             # existing ADMIN-only GET route

client/src/
├── orders/AdminOrderDetailPage.tsx # financial summary, empty/missing/error/retry
├── api.ts                         # detail response type/validation
└── App.tsx                        # existing ADMIN-only route guard, retained

server/test/integration/           # guarded order-financial detail/API cases
client/test/                       # client read-model/presentation states, as applicable
```

**Structure Decision**: Keep the existing order-query, route, API client and Admin detail page as source-of-truth entry points. Because the existing `adminOrderDto` is shared by list and detail, add a detail-specific wrapper used only by `getAdminOrder`; do not add ReturnRefundObligation aggregation to the shared list projection. Keep list payload/query work unchanged. Do not create a second Admin finance route or write service.

## Implementation Sequence Proposal

1. Add an Admin detail-specific read wrapper in `server/src/orders/order-query-service.ts`; load both refund record types and related transfer events only for `getAdminOrder`, leaving `adminOrderDto` and `listAdminOrders` unchanged. Serialize optional legacy values explicitly.
2. Build aggregate/status calculation as a read-only, testable helper. Add valid-empty, incomplete-history, duplicate-reference and pending-attempt cases before connecting DTO.
3. Extend Admin detail DTO validation and UI to show snapshot/collection/refund metrics, record-specific links, demo markers and explicit `0 ₫` / `Chưa có dữ liệu` states.
4. Make detail reload failures clear or suppress the previous financial snapshot and provide a retry alert; error responses must never become empty/zero data.
5. Keep UI route guard and server role middleware; test direct API access by unauthorized roles.
6. Run targeted tests then root typecheck/build and `git diff --check`; update STATUS with observed results.

## Complexity Tracking

No constitution violations or new project/module boundaries are proposed.
