# Hướng dẫn AI làm việc với dự án

Dự án website bán nội thất dùng ReactJS, NodeJS và MongoDB, phục vụ đồ án và portfolio. Đọc docs/PROJECT.md để nắm phạm vi và những quyết định chủ dự án đã chốt.

## Nguồn yêu cầu và cách xử lý mâu thuẫn

1. Chỉ dẫn trực tiếp mới nhất của chủ dự án có ưu tiên.
2. Đối với phạm vi hiện tại, đọc docs/PROJECT.md và docs/REQUIREMENTS.md.
3. docs/WORKFLOWS.md mô tả đề xuất thiết kế để đáp ứng nghiệp vụ. Không gọi các đề xuất này là yêu cầu đã được chủ dự án duyệt.
4. docs/ACCEPTANCE.md giúp kiểm tra hành vi. Tình huống dựa trên đề xuất phải được cập nhật khi thiết kế thay đổi.
5. Nếu yêu cầu thay đổi, cập nhật các tài liệu liên quan trong cùng tác vụ.

Không dùng một cuộc trò chuyện cũ hoặc một bản thiết kế do AI tự sinh để phủ định quyết định đã chốt.

## Bắt đầu mỗi tác vụ

- Đọc docs/STATUS.md và phần tài liệu liên quan đến tính năng đang làm.
- Mở và đọc file tham chiếu thực sự; việc thấy tên file không có nghĩa đã đọc nội dung.
- Đọc code hiện có trước khi sửa. Xác định file, mô hình dữ liệu và luồng bị ảnh hưởng.
- Phân biệt điều đã được xác nhận, điều suy ra từ code và điều đang đề xuất.
- Không hỏi lại D-01 đến D-04. Chỉ hỏi khi có thiếu sót làm thay đổi nghiệp vụ, dữ liệu hoặc phạm vi.
- Không coi toàn bộ dự án là bị chặn chỉ vì còn một quyết định của tính năng chưa đến lượt làm.

## Ràng buộc nghiệp vụ cần giữ

- Ba vai trò CUSTOMER, STAFF, ADMIN; kiểm tra quyền tại backend.
- SKU duy nhất; giá và tồn theo biến thể; giá không âm.
- Giá chính thức, phí giao hàng và tổng tiền do backend xác định.
- Cả MoMo và chuyển khoản đều có hạn 5 phút từ lúc tạo đơn.
- Khách chỉ được yêu cầu hủy khi chưa thanh toán.
- Xác minh nhận tiền sau khi đơn hết hạn: giữ đơn hủy, đối soát, hoàn tiền thủ công.
- Không nhầm đơn hủy với chưa từng nhận tiền hoặc đã hoàn tiền.
- Phí giao hàng theo tỉnh/thành; chưa có mức phí thực tế được cung cấp.
- Không trừ kho hai lần khi giữ hàng rồi lập phiếu xuất.
- Không xử lý một kết quả thanh toán, giải phóng giữ hàng hoặc phiếu xuất nhiều lần.
- Không thêm chức năng ngoài phạm vi được xác nhận như một yêu cầu mặc định.

## Cách triển khai

- Làm từng tính năng có phạm vi rõ và tiêu chí hoàn thành.
- Ghi kế hoạch kỹ thuật trước khi thực hiện thay đổi lớn liên quan đến thanh toán hoặc kho.
- Dùng Spec Kit làm bộ quy trình chính nếu đã cài trong repo. Giữ liên kết giữa spec của tính năng và mã yêu cầu R-xx.
- Khi chưa có Spec Kit, vẫn dùng tài liệu này để xác định việc cần làm; không tuyên bố đã cài hoặc đã chạy công cụ.
- Xác minh phiên bản và tài liệu chính thức của thư viện, MongoDB và nhà cung cấp thanh toán tại thời điểm triển khai.
- Giữ tiền ở dạng số nguyên VND trong đề xuất thiết kế; không dùng giá trị từ frontend làm căn cứ thu tiền.
- Kiểm tra số lượng ở backend và bảo đảm checkout không tạo kết quả một phần.
- Cấu hình bí mật qua biến môi trường; cung cấp tên biến trong .env.example khi có ứng dụng.
- Không ghi khóa thật, thông tin tài khoản thật hoặc bằng chứng chuyển tiền cá nhân vào repo.

## Kiểm tra và giải thích

- Chạy những kiểm tra liên quan trực tiếp đến thay đổi và các tình huống nghiệp vụ có rủi ro.
- Ưu tiên kiểm tra quyền, số tiền, cạnh tranh tồn kho, hạn thanh toán, xử lý trùng và khoản tiền về muộn.
- Phân biệt dữ liệu giả, mock thanh toán, môi trường thử nghiệm và tích hợp thực tế.
- Không báo đã chạy test, đã kết nối MoMo hoặc đã triển khai khi chưa làm.
- Sau mỗi tính năng, giải thích bằng tiếng Việt: luồng xử lý, file chính, lý do thiết kế và cách tự kiểm tra.
- Tóm tắt các tình huống lỗi còn chưa hỗ trợ để người làm đồ án hiểu giới hạn.

## Kết thúc tác vụ

Cập nhật docs/STATUS.md: việc thực sự đã xong, quyết định mới, kiểm tra đã chạy, phần còn dở và bước kế tiếp. Nếu chưa chạy kiểm tra, ghi rõ chưa chạy.

## Quy tắc frontend đã xác nhận

- Với giao diện, đọc `.opencode/skills/frontend-design/SKILL.md` và `docs/UI_GUIDELINES.md` trước khi sửa; giữ bố cục, màu sắc, typography và accessibility theo các nguồn đó.
- Dùng Tailwind CSS 4 cho utility layout; dùng shadcn primitives hiện có tại `client/src/components/ui/`, shared auth components tại `client/src/components/`, và Lucide React cho icon. Sửa component dùng chung ở nguồn gốc thay vì tạo bản sao theo trang.
- `client/src/styles/tokens.css` là nguồn chuẩn cho semantic palette, font, radius và shadow. Utility mới phải trỏ về token; không nhân đôi hardcoded design values trong component/CSS.
- Kiểm tra nơi sử dụng trước khi xóa CSS hoặc tạo abstraction. Ưu tiên utility Tailwind tại JSX; chỉ giữ CSS scoped cho quy tắc đặc thù cần pseudo-element, autofill, art hoặc breakpoint phức tạp. Xóa class/import không dùng cùng lần migration.
- Giữ label, liên kết error với field, live status, keyboard/focus, responsive behavior và reduced-motion khi thay lớp trình bày; không đổi auth/API/business behavior nếu task chỉ yêu cầu UI.
- Khi thay đổi hệ thống UI, cập nhật `docs/UI_GUIDELINES.md`, task/spec liên quan và `docs/STATUS.md` trong cùng tác vụ; phân biệt check trước/sau thay đổi và chỉ ghi browser accessibility check nếu thực sự đã chạy.
