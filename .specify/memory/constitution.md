<!--
Sync Impact Report
- Version change: 1.1.0 → 1.2.0 (MINOR: confirms fixed 15+5-minute deadlines and CUSTOMER cancellation during PENDING/UNKNOWN attempts before PAID commit)
- Modified principles:
  - PRINCIPLE_1_NAME → I. Nguồn yêu cầu và minh bạch quyết định
  - PRINCIPLE_2_NAME → II. Backend là nguồn thẩm quyền
  - III. Nhất quán kho và thanh toán → fixed payment/verification deadlines, late-payment reconciliation, and cancellation/verification race rules
  - PRINCIPLE_4_NAME → IV. Triển khai theo tính năng có truy vết
  - PRINCIPLE_5_NAME → V. Kiểm chứng và báo cáo trung thực
- Added sections: None
- Removed sections: None
- Follow-up TODO: Original ratification date remains unknown; preserve TODO(RATIFICATION_DATE).
-->

# Hiến chương dự án website bán nội thất

## Core Principles

### I. Nguồn yêu cầu và minh bạch quyết định

Yêu cầu trực tiếp mới nhất của chủ dự án, `docs/PROJECT.md` và `docs/REQUIREMENTS.md` là căn cứ xác định nghiệp vụ đã chốt. `docs/WORKFLOWS.md`, `docs/DATABASE.md` và mọi phương án do đội phát triển đề xuất phải được ghi nhãn là đề xuất cho đến khi chủ dự án xác nhận; không được biến một lựa chọn kỹ thuật thành yêu cầu nghiệp vụ bằng cách diễn đạt hoặc triển khai. Giữ nguyên D-01 đến D-04 trừ khi chủ dự án thay đổi rõ ràng. Lý do: bảo toàn ý định nghiệp vụ và giúp người làm đồ án phân biệt quyết định với thiết kế.

### II. Backend là nguồn thẩm quyền

Backend MUST xác thực quyền cho từng thao tác và tài nguyên; vai trò là CUSTOMER, STAFF hoặc ADMIN, và khách hàng chỉ truy cập dữ liệu của chính mình. Backend MUST lấy giá chính thức theo biến thể, tra phí giao hàng theo tỉnh/thành đã cấu hình và tự tính tổng tiền; dữ liệu tiền do frontend gửi không phải căn cứ thu tiền. Callback hoặc chuyển hướng phía trình duyệt không tự xác nhận đã thanh toán. Lý do: giao diện không phải ranh giới bảo mật hay nguồn dữ liệu tài chính đáng tin cậy.

### III. Nhất quán kho và thanh toán

Mọi thay đổi đơn, payment, reservation, tồn kho và lịch sử liên quan MUST có điều kiện trạng thái rõ ràng, chống áp dụng lặp và nhất quán khi có thao tác đồng thời. Phân biệt hàng thực tế với lượng đang giữ; giữ hàng không được trừ tồn thực tế lần nữa khi lập phiếu xuất. Tách trạng thái đơn, payment attempts/receipts và tiến độ hoàn tiền. Theo D-01, MoMo và chuyển khoản có `paymentDueAt = createdAt + 15 phút` cùng `verificationEndsAt = paymentDueAt + 5 phút` chính xác; grace luôn 5 phút, không cấu hình theo order, và hai deadline được lưu cố định khi tạo order; trong grace vẫn giữ hàng, không khởi tạo charge/retry/đổi phương thức từ paymentDueAt, và đơn chưa được xác nhận tại `now >= verificationEndsAt` bị hủy/giải phóng giữ đúng một lần. Theo D-02, chỉ xác nhận nếu khoản tiền đáng tin cậy có paidAt/receivedAt < paymentDueAt, matching/reconciliation đúng, verifiedAt < verificationEndsAt, Order còn hợp lệ và reservation còn khớp; cập nhật nguyên tử. Tiền thực nhận từ paymentDueAt trở đi hoặc tiền được xác minh sau khi Order hủy/hết verification window MUST được ghi nhận, giữ Order CANCELLED khi đã hết hiệu lực và đưa vào đối soát/hoàn thủ công; không tự mở Order hay giữ hàng lại. Theo D-03, attempt PENDING/UNKNOWN không chặn CUSTOMER hủy trước khi có PAID commit; cancellation/verification cạnh tranh bằng điều kiện trạng thái, hủy thắng thì release một lần và receipt sau đó không reopen/re-reserve. Chỉ ADMIN ghi nhận đã hoàn sau khi tiền thực sự chuyển. Lý do: tránh sai lệch deadline, tồn kho, thu tiền, lịch sử và nghĩa vụ hoàn khi callback/request bị gửi lặp, đến trễ hoặc tranh chấp.

### IV. Triển khai theo tính năng có truy vết

Phát triển từng tính năng với phạm vi, tiêu chí hoàn thành và liên kết tới mã yêu cầu R-xx. Dùng Spec Kit làm quy trình chính nếu công cụ đã có trong repo; nếu chưa có, tiếp tục dựa trên tài liệu dự án và không tuyên bố đã chạy Spec Kit. Trước thay đổi lớn về kho hoặc thanh toán, ghi kế hoạch kỹ thuật, nêu các quyết định còn mở và không tự mở rộng phạm vi. Lý do: tính năng nhỏ, có căn cứ và có thể giải thích giúp giảm rủi ro nghiệp vụ.

### V. Kiểm chứng và báo cáo trung thực

Mỗi tính năng MUST chạy các kiểm tra phù hợp với thay đổi và các luồng nghiệp vụ quan trọng, đặc biệt là phân quyền, giá/phí, cạnh tranh tồn kho, hạn thanh toán, callback lặp, giải phóng giữ hàng và tiền về muộn. Báo cáo chính xác kiểm tra nào đã chạy, kết quả, giới hạn chưa hỗ trợ và phần còn dở; không tuyên bố đã kiểm thử, kết nối nhà cung cấp hoặc triển khai nếu chưa thực hiện. Sau mỗi tính năng, cập nhật `docs/STATUS.md` với công việc thực tế, quyết định mới, kiểm tra, phần chưa xong và bước tiếp theo; giải thích bằng tiếng Việt để chủ dự án có thể tự kiểm tra và trình bày.

## Ràng buộc bổ sung

- Stack đã xác nhận: ReactJS, NodeJS và MongoDB. Lựa chọn framework, ngôn ngữ và phiên bản thư viện còn mở phải được ghi rõ trước khi áp dụng.
- Các bất biến nghiệp vụ đã chốt:
  - D-01: Cả MoMo và chuyển khoản có `paymentDueAt = createdAt + 15 phút` và `verificationEndsAt = paymentDueAt + 5 phút` chính xác. Grace luôn 5 phút, không cấu hình theo order; lưu cố định hai deadline khi tạo order, không tính lại theo cấu hình mới. Trong grace vẫn giữ hàng; từ paymentDueAt không bắt đầu charge attempt/retry/đổi phương thức; retry/reload/restart/handoff failure không gia hạn hai mốc. Tại `now >= verificationEndsAt`, đơn chưa được xác nhận phải hủy và held stock giải phóng đúng một lần; Order đã xác nhận hợp lệ không bị expiry worker hủy.
  - D-02: Chỉ xác nhận Order nếu đang đủ điều kiện, receipt/matching hợp lệ, paidAt/receivedAt đáng tin cậy < paymentDueAt, verifiedAt < verificationEndsAt và reservation hợp lệ, trong cập nhật nguyên tử. Tiền thực nhận từ paymentDueAt trở đi không tự xác nhận và vào đối soát/hoàn thủ công. Tiền được xác minh sau khi Order hủy/hết verification window giữ Order CANCELLED, không reopen/re-reserve và được đối soát/hoàn thủ công.
  - D-03: CUSTOMER chỉ được yêu cầu hủy khi chưa có settlement PAID commit. Attempt `PENDING`/`UNKNOWN` không chặn hủy; cancellation và verification cạnh tranh có điều kiện. Nếu hủy thắng, release giữ đúng một lần, order giữ CANCELLED; receipt sau đó vào ADMIN đối soát/hoàn, không reopen/re-reserve. Nếu PAID thắng trước, từ chối hủy.
  - D-04: phí giao hàng theo tỉnh/thành; mức phí thực tế chưa được cung cấp, không mặc định bằng 0.
- Mọi tổng tiền phải do backend tính từ giá chính thức và cấu hình phí. Trong thiết kế dữ liệu, tiền VND dùng số nguyên; giá trị từ frontend không thay thế nguồn chính thức.
- Kiểm tra số lượng ở backend và bảo đảm checkout không để lại đơn/giữ hàng một phần khi một dòng không hợp lệ hoặc thiếu tồn.
- Bí mật cấu hình qua biến môi trường; không ghi khóa thật, thông tin tài khoản thật hoặc bằng chứng chuyển khoản cá nhân vào repo.
- Không mặc định thêm nghiệp vụ ngoài phạm vi đã xác nhận. Mức phí thực tế, xử lý chuyển thiếu/thừa, quyền hoàn tiền và các lựa chọn chưa chốt khác phải được giữ ở trạng thái mở đến khi có căn cứ.

## Quy trình phát triển tính năng

1. Đọc `docs/STATUS.md` và tài liệu yêu cầu/thiết kế liên quan; kiểm tra code và dữ liệu hiện có trước khi sửa.
2. Trong spec, tách yêu cầu đã xác nhận, suy luận từ hiện trạng và phương án đề xuất; liên kết yêu cầu R-xx và tiêu chí nghiệm thu.
3. Với thay đổi có rủi ro về tiền hoặc kho, lập kế hoạch kỹ thuật trước khi triển khai; nêu rõ transaction, điều kiện cập nhật, idempotency và nhánh lỗi cần kiểm tra.
4. Chạy kiểm tra trực tiếp liên quan và các luồng biên quan trọng. Phân biệt dữ liệu giả, mock, môi trường thử nghiệm và tích hợp thực tế.
5. Cập nhật tài liệu liên quan và `docs/STATUS.md` trong cùng tính năng. Nếu chưa chạy kiểm tra, ghi rõ chưa chạy; nếu thiết kế thay đổi, cập nhật các tình huống nghiệm thu dựa trên đề xuất.

## Governance

Hiến chương này là chuẩn quản trị cho các spec và thay đổi kỹ thuật. Khi có mâu thuẫn, chỉ dẫn trực tiếp mới nhất của chủ dự án được ưu tiên; yêu cầu đã chốt trong `docs/PROJECT.md` và `docs/REQUIREMENTS.md` đứng trên đề xuất trong tài liệu quy trình/thiết kế. Mọi thay đổi hiến chương phải có yêu cầu hoặc phê chuẩn rõ ràng của chủ dự án, cập nhật ngày và phiên bản, đồng thời rà soát tài liệu bị ảnh hưởng. Việc tuân thủ được kiểm tra khi lập spec, review thay đổi và cập nhật trạng thái sau tính năng.

Phiên bản theo Semantic Versioning: MAJOR khi xóa hoặc thay đổi không tương thích một nguyên tắc; MINOR khi thêm nguyên tắc/section hoặc mở rộng đáng kể nghĩa vụ; PATCH khi chỉ làm rõ, sửa câu chữ hoặc lỗi trình bày. Ngày phê chuẩn đầu tiên được giữ TODO đến khi chủ dự án cung cấp; ngày sửa đổi luôn là ngày cập nhật thực tế.

**Version**: 1.2.0 | **Ratified**: TODO(RATIFICATION_DATE): ngày phê chuẩn ban đầu chưa được cung cấp | **Last Amended**: 2026-11-02
