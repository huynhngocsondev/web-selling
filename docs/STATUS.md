# Trạng thái và việc tiếp theo

Cập nhật ngày 13 tháng 10 năm 2026.

## Trạng thái công cụ và thông tin xác nhận

- **Chủ dự án xác nhận:** đã sử dụng được OpenCode Launcher và Spec Kit.
- **Agent kiểm chứng trong repo:** `.specify/init-options.json` khai báo Spec Kit 1.1.3; script phân giải `spec-template` chạy thành công; trước khi tạo đặc tả lượt này không có spec trong `specs/`.
- **Chưa kiểm chứng độc lập:** agent không thể xác nhận trạng thái cài đặt hoặc lần sử dụng OpenCode Launcher trên máy/ngữ cảnh của chủ dự án. Thông tin đó được ghi nhận là xác nhận của chủ dự án.

## Đã hoàn thành trong bộ tài liệu

- Đọc toàn bộ TLCN_NghiepVu.docx.
- Ghi nhận ReactJS, NodeJS và MongoDB, ba vai trò và phạm vi nghiệp vụ.
- Ghi các quyết định D-01 đến D-04.
- Soạn yêu cầu, luồng đề xuất, các tình huống nghiệm thu và hướng dẫn OpenCode.
- Phân biệt quy tắc đã được chốt với thiết kế và dữ liệu còn cần lựa chọn.
- Thiết kế cơ sở dữ liệu MongoDB tại `docs/DATABASE.md`: collection, trường, quan hệ, index, validator đề xuất và ví dụ dữ liệu giả.
- Rà soát `docs/DATABASE.md` theo phản hồi: nguồn SYSTEM/USER cho hồ sơ hoàn tiền, khóa/idempotency theo giao dịch thực tế và transaction, dòng kho trùng variant, BSON Long, callback muộn trước tác vụ nền, sơ đồ/địa chỉ/ví dụ/timestamp nhất quán. Không thay đổi D-01 đến D-04.
- Tạo đặc tả nền tảng `specs/001-bootstrap-platform/spec.md` và checklist chất lượng tại `specs/001-bootstrap-platform/checklists/requirements.md`; đặc tả nêu rõ khởi động Windows, trang đầu, frontend/backend, health API/database, MongoDB, lỗi cấu hình/kết nối và hướng dẫn môi trường.
- Đồng bộ `docs/DATABASE.md`: §4 chỉ nhúng payment attempts, các sự kiện nằm trong `paymentEvents`; khóa duy nhất giao dịch thực nhận thống nhất là `(provider, providerTransactionId)`. Không thay đổi D-01 đến D-04.
- Lập kế hoạch feature `001-bootstrap-platform`: `plan.md`, `research.md`, `data-model.md`, `contracts/api-health.md`, `quickstart.md`. Chọn stack Q-02 theo chỉ dẫn của chủ dự án; ghi topology transaction tương lai là điều kiện kỹ thuật, không phải thay đổi D-01 đến D-04.
- Kiểm tra Node/npm cục bộ (`v24.14.1` / `11.11.0`) và đối chiếu ngưỡng tương thích, release/version với tài liệu chính thức Node, Vite, Express, Mongoose, MongoDB và npm registry.
- Chạy `setup-plan.ps1 -Json`: xác nhận feature directory `specs/001-bootstrap-platform`, branch định danh `001-bootstrap-platform` và plan path tương ứng. Rà template placeholders, không còn nội dung chưa điền; không có extension hook `after_plan` được đăng ký.
- Tạo `specs/001-bootstrap-platform/tasks.md` gồm 29 task theo Setup, Foundation, ba user story và Polish/verification; sau triển khai đã đánh dấu hoàn thành T001–T029. D-01 đến D-04 được giữ nguyên.
- Rà soát analyze và cập nhật G1/I1/A1/C1/C2: thêm mapping R-01/R-03/R-05/R-06 dưới dạng prerequisite only; đồng bộ Q-02; phân loại URI missing/invalid/unreachable; đưa env samples và kiểm chứng US1 không MongoDB vào Foundation; kiểm tra API liveness cùng DB readiness khi kết nối thành công.
- Rà format task: 29 dòng checkbox có ID tuần tự, file path, dependencies/điều kiện hoàn thành và FR/SC/R-xx trace; cả 29 task hoàn thành. Không có extension hook `after_tasks` được đăng ký.
- Triển khai nền tảng feature 001: npm workspaces, TypeScript/Vite client, TypeScript/Express server, config/Mongoose lifecycle, API health/demo, React start page, env samples và hướng dẫn Windows trong README. D-01 đến D-04 không thay đổi.
- Đã cài dependencies bằng `npm install` và kiểm tra clean reinstall bằng `npm ci`; audit báo 0 vulnerabilities. `npm run typecheck` và `npm run build` tại root đều thành công cho cả client và server.
- Đã kiểm chứng bằng PowerShell/curl và Chrome headless: trang Vite mở và hiển thị demo response; `/api/health` trả 200; `/api/demo` trả 200; Mongo URI rỗng trả 503 `DATABASE_NOT_CONFIGURED`; URI sai cấu trúc trả 503 `DATABASE_CONFIGURATION_INVALID`; URI hợp lệ tới port không lắng nghe trả `connecting` rồi 503 `DATABASE_UNAVAILABLE`; khi backend dừng, trang hiển thị lỗi gọi API thay vì success giả.
- Hoàn thành T021: kiểm tra `server/.env` khớp cấu hình MongoDB được yêu cầu mà không in giá trị; kiểm tra process/user/machine environment không có biến MongoDB cũ ghi đè; dừng backend/watcher thuộc `D:\webselling`, khởi chạy lại một backend trên cổng 3000; `/api/health` trả HTTP 200 `ok` và `/api/health/database` trả HTTP 200 `connected` sau ping thật. Không ghi URI, host, username hoặc mật khẩu vào status.
- Đã gọi shutdown handler qua sự kiện SIGTERM mô phỏng trên test process; HTTP listener test đóng lại. Chưa kiểm chứng bằng thao tác Ctrl+C thủ công trong cửa sổ người dùng.
- Hoàn thành T030–T031: thêm validation runtime response tại `client/src/api-response.ts` theo field, kiểu, timestamp UTC và HTTP status của contract; response HTTP 200 thiếu/sai dữ liệu không thành công. Thêm 7 test cho response demo/health/database hợp lệ và sai schema. Sắp xếp lại `specs/001-bootstrap-platform/quickstart.md` để tách hướng dẫn chạy lại khỏi kết quả thực tế; ghi nhận MongoDB local đã ping thành công và transaction nhiều document chưa kiểm chứng.
- Kiểm chứng lượt này: `npm run test --workspace=client` (7/7 pass), `npm run typecheck` và `npm run build` (đều thành công). Không chạy lại kết nối MongoDB hoặc transaction trong lượt này; kết quả ping thật được ghi nhận từ T021.
- **Converged — feature `001-bootstrap-platform`:** đã đối chiếu toàn bộ FR-001–FR-011, SC-001–SC-004, acceptance scenarios, edge cases, quyết định plan, constitution và task T001–T031 với source hiện tại. Không còn gap cần xử lý trong phạm vi đã chốt; mọi task đã hoàn thành. `tasks.md` được giữ nguyên trong lần converge này. Bằng chứng kết nối MongoDB local là kết quả T021; transaction nhiều document chưa được kiểm chứng và không thuộc tiêu chí nghiệm thu của feature nền tảng.
- Tạo đặc tả `specs/002-auth-access/spec.md` cho feature **Xác thực và phân quyền** sau khi kiểm tra chỉ có spec `001-bootstrap-platform`, đã Converged. Đặc tả truy vết R-01 trực tiếp; R-03, R-05, R-06 và R-09 chỉ là prerequisite, không tuyên bố hoàn thành nghiệp vụ.
- Chủ dự án xác nhận các quyết định cho feature 002: bootstrap ADMIN đầu tiên một lần rồi ADMIN cấp STAFF; không xác minh email hoặc quên/đặt lại mật khẩu trong feature; tài khoản vô hiệu hóa mất quyền ở request được bảo vệ kế tiếp và phiên hết hạn yêu cầu đăng nhập lại, không tự gia hạn. D-01 đến D-04 giữ nguyên.
- Tạo checklist chất lượng cho spec 002; tất cả 16 tiêu chí đạt. Đây mới là đặc tả, chưa có plan/task implementation hoặc kiểm tra code xác thực.

## Chưa thực hiện

- Chưa tạo tài khoản quản trị hoặc cấu hình thanh toán; các model/luồng nghiệp vụ bán hàng chưa triển khai.
- Đã chạy 7 regression tests riêng cho validation response của frontend; chưa có unit/integration suite bao phủ toàn ứng dụng.
- Chưa kết nối MoMo hay tài khoản ngân hàng.
- Chưa triển khai production; mới chạy nền tảng cục bộ của feature 001.

## Đề xuất ngoài phạm vi feature nền tảng

- Có thể bổ sung kiểm tra Ctrl+C thủ công trong PowerShell và unit/integration suite bao phủ rộng hơn; đây không phải điều kiện để feature 001 hội tụ.
- Kiểm thử transaction nhiều document cần topology replica set hoặc sharded cluster và thuộc feature nghiệp vụ kho/checkout tương lai; ping MongoDB thành công không chứng minh transaction hoạt động.

## Lựa chọn công nghệ đã chốt cho Q-02

| Phần | Lựa chọn |
|---|---|
| Frontend | React + Vite + TypeScript, thư mục `client/`. |
| Backend | Node.js + Express + TypeScript, thư mục `server/`. |
| Database | MongoDB qua Mongoose. |
| Quản lý package | npm workspaces. |
| Runtime đã kiểm tra | Node `v24.14.1`, npm `11.11.0`; khuyến nghị Node 24 LTS patch mới nhất (`v24.21.0` theo tài liệu ngày 2026-10-13). Chưa nâng phiên bản trên môi trường hiện tại. |
| Version library đề xuất | Ghi trong `specs/001-bootstrap-platform/research.md` và `plan.md`; exact resolved versions/lockfile sẽ được tạo khi implementation. |

## Quyết định còn mở

| Mã | Nội dung cần xác định | Khi nào cần chốt | Cách tiếp tục trước lúc chốt |
|---|---|---|---|
| Q-01 | Mức phí và khu vực được giao. | Trước checkout sử dụng dữ liệu thực. | Thiết kế bảng phí; dùng dữ liệu giả có nhãn khi test. |
| Q-03 | Môi trường MoMo thử nghiệm hay thực tế và thông tin tích hợp hợp lệ. | Trước tích hợp cổng thanh toán. | Dùng lớp thanh toán mock rõ ràng cho phát triển; không báo đã tích hợp thật. |
| Q-04 | Thông tin tài khoản ngân hàng nhận tiền và quyền xác nhận/hoàn thủ công. | Trước hoàn thiện luồng chuyển khoản. | Dùng cấu hình mẫu không chứa thông tin thật; phân biệt STAFF có và không có quyền. |
| Q-05 | Đăng nhập bắt buộc khi checkout, giỏ của khách chưa đăng nhập. | Trước xác thực và giỏ hàng. | Đề xuất bắt buộc đăng nhập để checkout, phù hợp kiểm tra quyền sở hữu; đây chưa là quyết định đã chốt. |
| Q-06 | Thiếu tiền, thừa tiền, sai nội dung; thanh toán lại sau lần thất bại. | Trước hoàn thiện thanh toán. | Không tự ghi đủ tiền; ghi nhận cần đối soát. Không tự gia hạn 5 phút. |
| Q-07 | Ai xác nhận đơn đã giao xong; xử lý giao thất bại hoặc hủy ngoại lệ. | Trước quy trình giao đơn. | Triển khai luồng thường; chưa tự thêm đổi trả hoặc hoàn tự động. |
| Q-08 | Chỉ số thống kê cụ thể. | Trước dashboard. | Đề xuất thống kê đơn và tồn; định nghĩa rõ thu tiền, tiền cần hoàn và doanh thu. |
| Q-09 | Khuyến mãi, thuế tách riêng hoặc các khoản phí ngoài phí giao hàng. | Chỉ khi chủ dự án muốn bổ sung. | Không coi là yêu cầu đã xác nhận. |

Các chi tiết trên không cần hỏi hết một lần. Chỉ làm rõ phần liên quan đến tính năng sắp triển khai; không hỏi lại các quyết định D-01 đến D-04.

## Thứ tự triển khai đề xuất

1. Tiếp tục `/speckit.plan` cho feature `002-auth-access`; các đề xuất kỹ thuật trong spec cần được xem xét ở plan trước khi triển khai.
2. Sau feature xác thực, chọn nghiệp vụ tiếp theo theo spec riêng; feature nền tảng không đồng nghĩa đã hoàn thành nghiệp vụ R-xx.
3. Trước khi kiểm thử giao dịch nhiều document cho kho/checkout, cung cấp MongoDB topology hỗ trợ transaction (replica set/sharded cluster) và chạy integration test tương ứng.

Mỗi giai đoạn nên có một spec tính năng và một nhóm tiêu chí nghiệm thu. Không yêu cầu AI sinh toàn bộ website trong một lần.

## Mẫu cập nhật sau mỗi phiên

- Mục tiêu vừa xử lý:
- File hoặc module thay đổi:
- Việc thực sự hoàn thành:
- Quyết định mới và người chốt:
- Kiểm tra đã chạy và kết quả:
- Phần chưa kiểm tra:
- Vướng mắc:
- Bước tiếp theo:

Giữ thông tin ngắn, đúng trạng thái thực tế và đủ để một phiên OpenCode mới tiếp tục công việc.
