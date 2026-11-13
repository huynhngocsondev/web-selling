<!--
Sync Impact Report
- Version change: 1.4.1 → 1.4.2 (PATCH: MoMo Sandbox settlement cutoff uses server ingress time of valid IPN; query/Return are status-only)
- Modified principles:
  - PRINCIPLE_1_NAME → I. Nguồn yêu cầu và minh bạch quyết định
  - PRINCIPLE_2_NAME → II. Backend là nguồn thẩm quyền
  - III. Nhất quán kho và thanh toán → fixed payment/verification deadlines, late-payment reconciliation, and cancellation/verification race rules
  - PRINCIPLE_4_NAME → IV. Triển khai theo tính năng có truy vết
  - PRINCIPLE_5_NAME → V. Kiểm chứng và báo cáo trung thực
- Added sections: None
- Removed sections: None
- Clarified D-02 VNPAY history server-receivedAt policy and added MoMo-specific owner rule: valid IPN server ingress `receivedAt < paymentDueAt`, `verifiedAt < verificationEndsAt`, provider `responseTime` audit-only.
- Follow-up TODO: Original ratification date remains unknown; preserve TODO(RATIFICATION_DATE).
-->

# Hiến chương dự án website bán nội thất

## Core Principles

### I. Nguồn yêu cầu và minh bạch quyết định

Yêu cầu trực tiếp mới nhất của chủ dự án, `docs/PROJECT.md` và `docs/REQUIREMENTS.md` là căn cứ xác định nghiệp vụ đã chốt. `docs/WORKFLOWS.md`, `docs/DATABASE.md` và mọi phương án do đội phát triển đề xuất phải được ghi nhãn là đề xuất cho đến khi chủ dự án xác nhận; không được biến một lựa chọn kỹ thuật thành yêu cầu nghiệp vụ bằng cách diễn đạt hoặc triển khai. Giữ nguyên D-01 đến D-04 trừ khi chủ dự án thay đổi rõ ràng. Lý do: bảo toàn ý định nghiệp vụ và giúp người làm đồ án phân biệt quyết định với thiết kế.

### II. Backend là nguồn thẩm quyền

Backend MUST xác thực quyền cho từng thao tác và tài nguyên; vai trò là CUSTOMER, STAFF hoặc ADMIN, và khách hàng chỉ truy cập dữ liệu của chính mình. Backend MUST lấy giá chính thức theo biến thể, tra phí giao hàng theo tỉnh/thành đã cấu hình và tự tính tổng tiền; dữ liệu tiền do frontend gửi không phải căn cứ thu tiền. Callback hoặc chuyển hướng phía trình duyệt không tự xác nhận đã thanh toán. Lý do: giao diện không phải ranh giới bảo mật hay nguồn dữ liệu tài chính đáng tin cậy.

### III. Nhất quán kho và thanh toán

 Mọi thay đổi đơn, payment, reservation, tồn kho và lịch sử liên quan MUST có điều kiện trạng thái rõ ràng, chống áp dụng lặp và nhất quán khi có thao tác đồng thời. Phân biệt hàng thực tế với lượng đang giữ; giữ hàng không được trừ tồn thực tế lần nữa khi lập phiếu xuất. Tách trạng thái đơn, payment attempts/receipts, yêu cầu hủy/trả và tiến độ hoàn tiền. Đơn online mới dùng `paymentDueAt = createdAt + 15 phút`, `verificationEndsAt = paymentDueAt + 5 phút` chính xác; lưu cố định, giữ hàng trong grace, không charge/retry/đổi phương thức từ paymentDueAt và hủy/release một lần tại/sau verificationEndsAt nếu chưa xác nhận. Settlement online yêu cầu `receivedAt < paymentDueAt`, `verifiedAt < verificationEndsAt`, matching và order/reservation hợp lệ. Riêng VNPAY sandbox, `receivedAt` là thời điểm server nhận IPN đã xác thực; không dùng `vnp_PayDate`/Return URL. IPN tại/sau paymentDueAt hoặc verifiedAt tại/sau verificationEndsAt không PAID. Provider/method legacy tiếp tục dùng nguồn thời gian thực nhận đáng tin theo contract cũ. Receipt muộn/sau hủy phải lưu đối soát, không reopen/re-reserve. Attempt PENDING/UNKNOWN không chặn CUSTOMER hủy trước PAID commit; cancellation/verification cạnh tranh có điều kiện. Theo quyết định mới, CUSTOMER được yêu cầu hủy và hoàn toàn bộ đơn VNPAY đã thanh toán trước bàn giao; yêu cầu chờ chặn giao, ADMIN duyệt mới hủy/release và lập nghĩa vụ hoàn. COD xác nhận/giữ hàng khi đặt, không có deadline online; ADMIN xác nhận giao thành công và thu đủ trong một transaction, idempotent. Đơn đã giao/PAID được yêu cầu trả từng dòng/số lượng trong 168 giờ bao gồm đúng mốc; một request hoạt động mỗi đơn, ADMIN duyệt/nhận/kiểm tra trước hoàn và chỉ nhập tồn bán được qua nghiệp vụ kho. Hoàn không trùng/vượt số đã thu hay lượng đủ điều kiện, dùng snapshot và quy tắc phí giao đã duyệt; chỉ đánh dấu hoàn khi có bằng chứng/kết quả hợp lệ. Dữ liệu/method cũ vẫn được xem và xử lý cần thiết. Lý do: tránh sai lệch deadline, tồn kho, thu tiền, lịch sử và nghĩa vụ hoàn khi callback/request bị gửi lặp, đến trễ hoặc tranh chấp.

### IV. Triển khai theo tính năng có truy vết

Phát triển từng tính năng với phạm vi, tiêu chí hoàn thành và liên kết tới mã yêu cầu R-xx. Dùng Spec Kit làm quy trình chính nếu công cụ đã có trong repo; nếu chưa có, tiếp tục dựa trên tài liệu dự án và không tuyên bố đã chạy Spec Kit. Trước thay đổi lớn về kho hoặc thanh toán, ghi kế hoạch kỹ thuật, nêu các quyết định còn mở và không tự mở rộng phạm vi. Lý do: tính năng nhỏ, có căn cứ và có thể giải thích giúp giảm rủi ro nghiệp vụ.

### V. Kiểm chứng và báo cáo trung thực

Mỗi tính năng MUST chạy các kiểm tra phù hợp với thay đổi và các luồng nghiệp vụ quan trọng, đặc biệt là phân quyền, giá/phí, cạnh tranh tồn kho, hạn thanh toán, callback lặp, giải phóng giữ hàng và tiền về muộn. Báo cáo chính xác kiểm tra nào đã chạy, kết quả, giới hạn chưa hỗ trợ và phần còn dở; không tuyên bố đã kiểm thử, kết nối nhà cung cấp hoặc triển khai nếu chưa thực hiện. Sau mỗi tính năng, cập nhật `docs/STATUS.md` với công việc thực tế, quyết định mới, kiểm tra, phần chưa xong và bước tiếp theo; giải thích bằng tiếng Việt để chủ dự án có thể tự kiểm tra và trình bày.

## Ràng buộc bổ sung

- Stack đã xác nhận: ReactJS, NodeJS và MongoDB. Lựa chọn framework, ngôn ngữ và phiên bản thư viện còn mở phải được ghi rõ trước khi áp dụng.
- Các bất biến nghiệp vụ đã chốt:
  - D-01: Thanh toán online mới giữ `paymentDueAt = createdAt + 15 phút` và `verificationEndsAt = paymentDueAt + 5 phút` chính xác; grace cố định, không charge/retry từ paymentDueAt, hết verification window hủy/release một lần. COD không áp dụng deadline online; các order cũ giữ deadline đã lưu.
  - D-02: Chỉ xác nhận Order nếu đang đủ điều kiện, receipt/matching hợp lệ, `receivedAt < paymentDueAt`, `verifiedAt < verificationEndsAt` và reservation hợp lệ, trong cập nhật nguyên tử. VNPAY history dùng server IPN receive time theo owner decision 2026-11-12; không dùng `vnp_PayDate`/Return URL. Owner decision MoMo 2026-11-13: valid signed+matching IPN dùng server ingress `receivedAt`, strict trước paymentDueAt; `verifiedAt` strict trước verificationEndsAt; provider `responseTime` audit-only; Return/query không settlement. Exact/late cutoff không PAID và vào đối soát/expiry. Receipt sau hủy/hết window giữ CANCELLED, không reopen/re-reserve.
  - D-03: CUSTOMER có thể hủy trực tiếp trước PAID commit kể cả attempt PENDING/UNKNOWN; nếu PAID thắng, hủy trực tiếp bị từ chối. Với đơn MoMo PAID mới (và VNPAY PAID history còn đủ record) chưa bàn giao, CUSTOMER gửi yêu cầu hủy/hoàn toàn bộ để ADMIN duyệt; chờ duyệt chặn bàn giao và không đồng nghĩa đã hoàn. Cancel/settlement/handoff tranh chấp bằng điều kiện trạng thái; receipt sau hủy vào đối soát, không reopen/re-reserve.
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

**Version**: 1.4.2 | **Ratified**: TODO(RATIFICATION_DATE): ngày phê chuẩn ban đầu chưa được cung cấp | **Last Amended**: 2026-11-13
