# Lời nhắc bắt đầu trong OpenCode

Mở OpenCode từ gốc repo. Sao chép phần dưới đây vào chat:

---

Tôi đang xây website bán nội thất để làm đồ án và portfolio. Tôi dùng ReactJS, NodeJS và MongoDB; bạn hỗ trợ viết code nhưng cần giải thích để tôi hiểu và tự trình bày được.

Trước tiên hãy đọc:
- AGENTS.md
- docs/PROJECT.md
- docs/REQUIREMENTS.md
- docs/WORKFLOWS.md
- docs/STATUS.md

Sau đó:

1. Tóm tắt phạm vi và nhắc lại chính xác D-01 đến D-06.
2. Phân biệt yêu cầu đã chốt với thiết kế đề xuất. Không coi đề xuất trong WORKFLOWS.md là quyết định đã được tôi duyệt.
3. Giải thích ngắn luồng tạo đơn, giữ hàng, thanh toán đúng hạn, hết hạn và xử lý khoản tiền được xác minh muộn.
4. Đọc repo hiện có, xác định đã có code hoặc Spec Kit hay chưa. Không tuyên bố đã cài, đã chạy hay đã kiểm tra nếu chưa thực hiện.
5. Đề xuất cấu trúc triển khai gọn, phù hợp ReactJS + NodeJS + MongoDB và phạm vi đồ án. Nêu rõ lựa chọn công nghệ còn cần chốt.
6. Chỉ hỏi những điểm cần cho giai đoạn sắp bắt đầu. Không hỏi lại thời hạn 5 phút, cách xử lý tiền về muộn, quyền khách hủy đơn hoặc cách tính phí theo tỉnh/thành.
7. Nếu Spec Kit đã sẵn sàng, cho biết bước nào nên thực hiện đầu tiên và đề xuất phạm vi spec đầu tiên. Ở lượt này, hoàn thành phần rà soát và kế hoạch trước khi sinh mã ứng dụng.

Những quy tắc cần giữ:
- Cả MoMo và chuyển khoản có hạn 5 phút kể từ tạo đơn.
- Tiền được xác minh sau khi đơn hết hạn: đơn vẫn hủy, ghi nhận tiền thực nhận, đối soát và hoàn tiền thủ công.
- Khách chỉ được yêu cầu hủy khi chưa thanh toán.
- Phí giao hàng dựa trên tỉnh/thành; tôi chưa cung cấp các mức phí.
- Backend tính giá và phí; đơn lưu các giá trị tại lúc mua.
- Không trừ kho hai lần khi giữ hàng rồi xuất kho.
- Phải phân biệt đã tạo yêu cầu hoàn tiền với đã hoàn tiền thực sự.

Khi tôi yêu cầu triển khai từng tính năng, dùng các tình huống liên quan trong docs/ACCEPTANCE.md, báo đúng kiểm tra đã chạy và cập nhật docs/STATUS.md. Sau mỗi tính năng, giải thích luồng xử lý, các file chính, lý do thiết kế và cách tôi tự kiểm tra.

---

Không cần sao chép nội dung của toàn bộ bộ tài liệu vào chat; OpenCode có thể đọc các file trong repo. Nếu AI bỏ sót tài liệu, yêu cầu nó mở đúng file và đối chiếu yêu cầu liên quan.
