# Quy ước viết mã Webselling

Áp dụng cho mã mới và phần được sửa. Các vi phạm ghi nhận ngày 16/12/2026 là việc cần rà soát, không phải ngoại lệ mặc định.

## Quy tắc kiểm tra tự động

- Theo `.prettierrc.json`, dùng 2 khoảng trắng, LF, dấu nháy đơn khi phù hợp, dấu chấm phẩy và dấu phẩy cuối theo Prettier. 110 ký tự là độ rộng mục tiêu khi xuống dòng.
- ESLint áp dụng bộ khuyến nghị JavaScript và TypeScript. Dùng kiểu cụ thể thay cho `any`. Khi chưa biết cấu trúc dữ liệu, dùng `unknown` và kiểm tra kiểu trước khi đọc. Bỏ biến thừa, ưu tiên `const` khi không gán lại.
- Trong client/src, gọi Hook ở cấp cao nhất của component hoặc custom Hook. Đối chiếu danh sách phụ thuộc với dữ liệu Hook sử dụng. Kiểm tra số lần chạy effect và trường hợp hủy yêu cầu trước khi thay đổi.
- Không chuyển luồng bằng return hoặc throw trong finally nếu việc đó che mất lỗi ban đầu. Khi bọc lỗi, giữ nguyên nguyên nhân và chỉ hiển thị thông báo phù hợp cho người dùng.
- Không đưa thông tin xác thực vào Git hoặc nhật ký. Gitleaks chỉ phát hiện mẫu nghi vấn. Đối chiếu mục đích của từng giá trị trước khi phân loại, không bỏ qua cả thư mục test.

## Quy ước khi duyệt mã

- Dùng PascalCase cho component và kiểu, camelCase cho hàm và biến, tiền tố use cho custom Hook. Đặt tên theo nghiệp vụ, ví dụ `paymentDueAt`. Giữ cách đặt tên tệp của module hiện có.
- Kiểm tra quyền và dữ liệu đầu vào tại server. Giữ tiền theo số nguyên VND. Không dùng tổng tiền do trình duyệt gửi để quyết định số tiền thanh toán.
- Đặt ca kiểm thử cạnh nhóm test hiện có, mô tả điều kiện và kết quả mong đợi. Dùng dữ liệu giả. Chỉ thêm tên biến cùng giá trị mẫu an toàn vào .env.example.
- Tách thay đổi định dạng khỏi thay đổi hành vi. Với ngoại lệ lint, giới hạn đúng dòng và nêu lý do. Người duyệt đối chiếu các quy ước này bằng tay.

## Chạy lại từ thư mục gốc

Dùng Node.js 24, Git và Gitleaks 8.30.1 từ bản phát hành chính thức. Sau khi khôi phục phụ thuộc bằng npm ci, chạy từng lệnh độc lập.

| Lệnh | Phạm vi và cách đọc |
| --- | --- |
| npm run lint | client, server, docker, scripts và eslint.config.js. Lỗi làm lệnh thất bại. Cảnh báo vẫn cần xem xét. |
| npm run format:check | Đối chiếu các đường dẫn trong package.json theo .prettierignore, không ghi lại tệp. |
| npm run typecheck | Chạy cấu hình TypeScript của hai workspace. |
| npm run scan:secrets | Đọc bản vá Git trên mọi ref cục bộ và bản sao tệp thường do git ls-files liệt kê, gồm tệp mới chưa bị bỏ qua. Không quét .env bị Git bỏ qua hoặc giải nén tệp. |

Đặt Gitleaks trong PATH hoặc trỏ GITLEAKS_BIN tới tệp thực thi. Khi lưu JSON, đặt tệp đầu ra ngoài repo. Không đưa dữ liệu khớp vào báo cáo.

### Phân loại kết quả quét

- `.github/gitleaks-ci.toml` kế thừa bộ quy tắc mặc định. Ngoại lệ cho `generic-api-key` yêu cầu đồng thời đúng tệp kiểm thử và đúng giá trị khóa chống xử lý lặp. Các mã đã ngừng dùng chỉ áp dụng ở hai commit tương ứng.
- `npm run scan:secrets` trả mã 1 nếu có phát hiện trong bản hiện tại (`current`) hoặc ngoài danh sách lịch sử đã ghi nhận (`history`). Mã 0 vẫn có thể kèm `historicalProfile`. Cần xem trường này trước khi công bố kho mã.
- `npm run scan:secrets -- --strict` trả mã 1 cả khi chỉ còn dữ liệu hồ sơ trình duyệt cũ. Dùng chế độ này khi rà soát toàn lịch sử. Danh sách riêng chỉ khớp đúng mã quy tắc, commit, đường dẫn, dòng và cột. Tệp hiện tại hoặc commit mới không được hưởng ngoại lệ này.
- Hồ sơ trình duyệt cũ từng chứa dữ liệu mã hóa cục bộ, thông tin tiện ích và bộ nhớ đệm. Việc phân loại không xóa dữ liệu hay xác nhận các giá trị đã hết hiệu lực. Trước khi chia sẻ lịch sử, chủ dự án cần đánh giá phạm vi truy cập, thu hồi thông tin xác thực còn hiệu lực nếu có và quyết định cách xử lý lịch sử cùng những người dùng chung repo.
- Nếu không có JSON hợp lệ, kiểm tra tình trạng công cụ trước khi kết luận. Không bỏ qua toàn bộ thư mục kiểm thử hay hồ sơ trình duyệt trong các lần quét mới.
