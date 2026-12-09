# Implementation Plan: Hoàn tất song ngữ giao diện Việt / Anh

**Working branch**: `main` (giữ nguyên thay đổi chưa commit) | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)
**Spec Kit feature directory**: `specs/015-complete-bilingual-ui` (`.specify/feature.json`)

## Summary

Hoàn thiện các route còn lại theo từng hành trình của [FR-015-01…08](spec.md), tái sử dụng i18next/React-i18next và namespace theo chức năng; chốt bằng kiểm tự động + browser hai locale, không sửa API/DB hoặc phép tính nghiệp vụ.

## Technical Context

- **Language/Version**: TypeScript ~6.0.2; React ^19.3.0.
- **Primary Dependencies**: i18next ^27.2.11, react-i18next ^18.0.3, React Router ^8.4.0; Tailwind CSS 4, shared shadcn primitives, Lucide; kiểm lại phiên bản/tài liệu chính thức khi thay dependency (không dự kiến thêm).
- **Storage**: `localStorage` chỉ cho lựa chọn `vi | en`; không ghi MongoDB.
- **Testing**: `client` node:test qua `tsx`, `npm run typecheck`, `npm run build`, `git diff --check`, browser desktop/360px với API fixture `_test` tách biệt hoặc dữ liệu local chỉ đọc.
- **Target**: trình duyệt desktop/mobile; route hiện có trong `client/src/App.tsx`.
- **Scope**: toàn bộ UI client-owned của guest/CUSTOMER/STAFF/ADMIN; 14 namespace đang có; 41 file `.ts(x)` chứa chữ có dấu tại thời điểm lập plan (có cả dữ liệu, comment và logic, không đồng nhất với UI còn thiếu).
- **Constraints**: không thay role checks/API/payment/stock/refund; không dịch dữ liệu API/user; tiền VND nguyên giá trị; không ghi provider/production để test; giữ shell, token, focus, live region, reduced-motion.

## Constitution Check

| Principle | Kiểm trước thiết kế | Kiểm sau thiết kế |
|---|---|---|
| I. Nguồn yêu cầu | Spec phân biệt chủ dự án, code đã có và giải pháp i18n | PASS: không coi blueprint hoặc bản dịch chưa nối là hoàn tất |
| II. Backend thẩm quyền | Chỉ UI, mã status/payload/giá/fee do server | PASS: không thêm endpoint hoặc chuyển phép tính sang client |
| III. Nhất quán kho/payment | Dịch text hiển thị; giữ nguyên deadline/trạng thái/settlement | PASS: test mã/cutoff hiển thị, không sửa mutation |
| IV. Truy vết | FR-015 ↔ R-xx, spec/plan/tasks qua script Spec Kit | PASS: từng nhóm route có task/acceptance |
| V. Kiểm chứng trung thực | Chỉ đánh dấu task sau kiểm; `STATUS.md` ghi mock và giới hạn | PASS: final gate browser + test + diff-check |

Không có vi phạm phải xin ngoại lệ. Chưa có thay đổi nghiệp vụ thanh toán/kho nên không mở thêm technical plan transaction.

## Structure

```text
specs/015-complete-bilingual-ui/
  spec.md  plan.md  research.md  data-model.md
  contracts/ui-localization.md  quickstart.md  tasks.md
client/src/i18n/{index,resources}.ts
client/src/locales/{vi,en}/{common,layout,auth,account,catalog,cart,checkout,order,payment,inventory,shipping,voucher,report,admin}.json
client/src/{catalog,catalog/admin,orders,payments,inventory,shipping,reports,components,lib}/
client/test/i18n-cart.test.ts
docs/{STATUS,UI_GUIDELINES,WEBSITE_BLUEPRINT}.md
```

**Structure decision**: không tạo một bộ component/stylesheet riêng cho mỗi ngôn ngữ; giữ các screen hiện có và shared components làm nguồn chuẩn. Tiếp nối code chưa commit, không reset/ghi đè các thay đổi khác.

## Technical Decisions

1. `useTranslation(namespace)` trong component; utility thuần dùng i18n instance ở thời điểm gọi, **không** cache label từ module scope. Tách keys theo màn hình/chức năng; key động phải whitelist theo status enum và có fallback rõ.
2. Dùng `client/src/lib/format.ts` cho số/VND/ngày; ngày báo cáo vẫn theo business timezone hiện có, không thay `paymentDueAt`, thời gian server hoặc đối tượng Date trong payload.
3. Lỗi frontend tạo được dịch ở nguồn; lỗi backend dịch theo `error.code` đã xác thực và ngữ cảnh an toàn; chưa có code thì giữ message gốc + ghi giới hạn. Không dò chuỗi tiếng Việt để sửa nghĩa payment/refund.
4. Review preset có value lịch sử tiếng Việt: giữ value/backend text; chỉ dịch **label trong bộ chọn** nếu có thể phân biệt preset rõ, không dịch review đã lưu. Product/category name và free text giữ nguyên.
5. Shell và route giữ nguyên; tránh duplicate CSS/token; nếu tiếng Anh dài gây tràn, sửa shared layout tại nguồn và test mobile/focus.
6. Test tách coverage: static key parity; các label status/validation; route matrix + browser. Regex chữ có dấu chỉ là bộ lọc ứng viên, phải phân loại data/comment/regex/SEO với text UI.

## Phases / Integration

- **0 — Research**: đọc `client/src/App.tsx`, các screen đang thiếu, `docs/STATUS.md`, source tham chiếu `C:\bee-fe\bee-fe\bee-sloop-admin\src\i18n\i18n.ts`; kết luận tại [research.md](research.md).
- **1 — Design**: [data-model.md](data-model.md), [contracts/ui-localization.md](contracts/ui-localization.md), [quickstart.md](quickstart.md). Không migration/database contract.
- **2 — Foundational audit**: test key parity cho toàn namespace, phát hiện key thô/hardcoded UI, xác định error code map và baseline route/status.
- **3 — Screen slices**: CUSTOMER order/detail/review → ADMIN payment/refund/order → STAFF/ADMIN inventory → ADMIN catalog → cross-cutting SEO/error/titles. Mỗi slice thêm vi/en keys, nối UI, test và chỉ tick sau kiểm.
- **4 — Verification**: typecheck/unit/build/diff-check; browser ở các route/role/360px với fixture, URL trực tiếp/reload/Back/logout và a11y cơ bản; rà R-xx + STATUS + task checkmarks.

## Risks / Mitigation

- API có thể không chạy local: không gọi browser error page là nghiệm thu; dùng `_test` guarded hoặc ghi rõ chưa kiểm nếu không có fixture.
- Biến thể/status chưa biết: hiển thị mã nguyên bản hoặc fallback trung tính, không đoán PAID/REFUNDED từ order CANCELLED.
- Tiếng Anh dài hơn: kiểm bảng/panel/dialog ở 360px và keyboard/focus, sửa shared source.
- Một số UI có value tiếng Việt gắn vào API (review preset/slug): tách display khỏi value và test payload không đổi.
- Vite bundle lớn từ import tất cả JSON: ghi nhận cảnh báo hiện tại; code splitting chỉ nếu thực đo và không làm hỏng chuyển locale.

## Requirement mapping

US1: FR-015-01/02/08, R-01; US2: FR-015-02…07, R-02/R-04…R-10/R-14; US3: FR-015-02…06, R-03/R-11; US4: FR-015-02…07, R-01/R-02/R-06…R-14 theo screen; US5: FR-015-01…08. Checklist tác vụ nằm ở [tasks.md](tasks.md).
