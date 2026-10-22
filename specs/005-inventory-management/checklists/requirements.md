# Specification Quality Checklist: Quản lý kho theo SKU

**Purpose**: Kiểm tra tính đầy đủ và chất lượng của đặc tả trước khi lập kế hoạch
**Created**: 2026-10-19
**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] Không biến tên framework/API/collection thành yêu cầu nghiệp vụ.
- [x] Tập trung vào giá trị người dùng và độ chính xác của kho.
- [x] Viết bằng ngôn ngữ người làm nghiệp vụ có thể kiểm tra.
- [x] Các mục bắt buộc của spec đã được điền.

## Requirement Completeness

- [x] Không còn `[NEEDS CLARIFICATION]`.
- [x] Quyền STAFF hủy phiếu nháp được chốt (Q1a).
- [x] Cách ghi nhận tồn đầu kỳ được chốt.
- [x] Vòng đời nháp/ghi sổ/hủy/sửa sai của phiếu được chốt.
- [x] Yêu cầu nhập, xuất, tồn theo SKU và lịch sử có thể kiểm tra.
- [x] Success criteria đo được và không phụ thuộc cách cài đặt.
- [x] Phạm vi một kho, chưa có checkout hold và không mở rộng sang nghiệp vụ khác đã nêu rõ.
- [x] Giả định và ranh giới với feature đơn hàng được ghi riêng với yêu cầu đã chốt.

## Feature Readiness

- [x] Ma trận quyền đã rõ, bao gồm quyền STAFF hủy nháp theo chủ phiếu hay mọi nháp (Q1a).
- [x] User scenarios bao gồm tra cứu, nhập, xuất và kiểm tra lịch sử.
- [x] Chống tồn âm, hàng giữ, retry và cạnh tranh được bao phủ trong acceptance/edge cases.
- [x] Không tự bật luồng checkout/đơn hàng chưa triển khai.

## Notes

- Checklist có 16/16 tiêu chí chất lượng yêu cầu đạt; điều này không có nghĩa implementation đã hoàn tất.
- Các đề xuất `onHand`/`reserved`, transaction/index và xuất toàn đơn trong `DATABASE.md`/`WORKFLOWS.md` vẫn là lựa chọn kỹ thuật/nghiệp vụ tương lai chưa được duyệt chỉ vì xuất hiện trong tài liệu.
- Tại thời điểm hoàn tất checklist, chủ dự án đã trả lời Q1–Q3 và Q1a; spec khi đó sẵn sàng cho `/speckit.plan`. Plan và tasks được tạo sau checklist; implementation chưa bắt đầu.
