---
description: "Tự hoàn tất feature Spec Kit; dùng --status để chỉ xem tiến độ"
agent: build
subtask: false
---

# Điều phối một feature Spec Kit đã có đặc tả

Đầu vào của người dùng: $ARGUMENTS

Người dùng giao thực hiện trọn quy trình cho feature được xác định dưới đây. Ở chế độ RUN, được cập nhật tài liệu kỹ thuật, viết code và sửa lỗi trong phạm vi yêu cầu đã chốt. Tự chuyển bước khi đủ điều kiện; không yêu cầu người dùng gửi từng lệnh hoặc xác nhận tiếp tục thông thường.

Đây là chỉ dẫn cho agent, không phải một bộ chạy workflow độc lập. Tên /speckit.* chỉ quy trình phải thực hiện; không phải lệnh shell. Việc viết tên lệnh trong câu trả lời không được tính là đã thực hiện.

## 0. Đọc đối số và chọn chế độ

- Cú pháp: /feature-auto [feature] hoặc /feature-auto --status [feature].
- Feature có thể là tên thư mục, ví dụ 003-catalog-product-variants, hoặc đường dẫn tương ứng trong specs/. Xác minh đường dẫn nằm trong repo và trỏ đến đúng một feature đã tồn tại.
- Có --status: chế độ STATUS chỉ đọc. Không có --status: chế độ RUN thực hiện phần còn thiếu.
- --status và đối số feature thuộc bộ điều phối này. Không chuyển nguyên chúng sang script hoặc đầu vào của speckit.* như thể đó là các cờ được Spec Kit hỗ trợ; mỗi bước chỉ nhận ngữ cảnh và đối số đúng định nghĩa đã cài.
- Nếu không truyền feature, dùng cơ chế nhận diện của bản Spec Kit đang cài. Không tự chọn thư mục có số lớn nhất, ngày sửa mới nhất hoặc đoán theo STATUS.md.
- Nếu đầu vào không rõ, có đối số/cờ chưa hỗ trợ hoặc nhiều feature phù hợp, báo các ứng viên và hỏi một câu ngắn trước khi ghi file.

## 1. Xác nhận feature và trạng thái thực tế

- Đọc AGENTS.md áp dụng, constitution và hướng dẫn dự án. Đọc các phần liên quan của docs/REQUIREMENTS.md, docs/DATABASE.md, docs/UI_GUIDELINES.md, docs/STATUS.md cùng tài liệu trong thư mục feature.
- Kiểm tra repo root, nhánh và working tree bằng thao tác chỉ đọc. Đọc cơ chế chọn feature của bản Spec Kit đã cài; nếu cần helper nhận diện thì kiểm tra helper trước để bảo đảm thao tác chỉ đọc.
- Đọc các nguồn chọn feature mà resolver cục bộ thực sự dùng, có thể gồm nhánh Git, SPECIFY_FEATURE, SPECIFY_FEATURE_DIRECTORY hoặc .specify/feature.json. Không áp thứ tự ưu tiên của phiên bản khác. Lấy nhánh Git thực tế riêng; trường BRANCH/CURRENT_BRANCH từ helper có thể chỉ là định danh feature.
- Đối chiếu feature được yêu cầu, feature mà Spec Kit thực sự nhận diện, nhánh Git hiện tại và thư mục spec. Nhánh làm việc không bắt buộc trùng tên thư mục feature chỉ vì tên khác nhau: ví dụ feat/product vẫn có thể dùng cho một feature catalog được resolver chọn đúng. Chỉ coi việc khác tên là blocker khi có quy tắc bắt buộc thực sự trong hướng dẫn dự án, quyết định đã chốt, command/script đang cài, hoặc bằng chứng nhánh hiện tại thuộc công việc khác gây xung đột.
- Phân biệt trường Branch ở phần đầu spec/plan với quy định bắt buộc đặt tên nhánh. Một trường thông tin đơn lẻ không tự tạo gate. Khi báo bị chặn vì tên nhánh, phải dẫn file và đoạn quy định hoặc điều kiện kiểm tra cụ thể; không chỉ nói "plan yêu cầu" mà thiếu bằng chứng. Nếu quy tắc bắt buộc tồn tại, giữ nguyên và báo cách đáp ứng; không sửa quy tắc, script hoặc giả giá trị nhánh để vượt gate.
- Chế độ RUN yêu cầu một nhánh làm việc hợp lệ theo các kiểm tra trên. Nếu ở main/master, nhánh bị dự án cấm triển khai trực tiếp, detached HEAD hoặc có xung đột feature chưa giải quyết, chỉ báo trạng thái và cách xử lý; không tự đổi nhánh hay ghi file. Khi chỉ khác tên hiển thị và mọi điều kiện khác đã đạt, tiếp tục trên nhánh hiện tại; không bắt tạo nhánh mới, đổi tên nhánh, commit hay stash chỉ vì khác tên.
- Sau khi RUN vượt qua kiểm tra đầu vào, ghi rõ ánh xạ feature và nhánh thực tế vào mục tương ứng trong docs/STATUS.md. Chỉ đồng bộ trường nhánh ở spec/plan nếu đó là thông tin hiện hành cần sửa; giữ các ghi nhận lịch sử và yêu cầu bắt buộc. STATUS chỉ báo chênh lệch, không sửa tài liệu.
- Giữ nguyên thay đổi chưa commit và công việc không liên quan. Working tree có thay đổi không tự nó là blocker: tiếp tục trên thay đổi thuộc feature nếu hiểu rõ; hỏi khi có chồng lấn không xác định được ý định.
- spec.md phải tồn tại và cung cấp yêu cầu đủ để thực hiện. Nếu thiếu đặc tả hoặc còn câu hỏi nghiệp vụ chặn triển khai, báo đúng phần cần bổ sung; không tự tạo feature mới hoặc suy đoán yêu cầu.
- Giữ các quyết định đã chốt, bao gồm D-01 đến D-04 nếu có. Đọc nội dung thực tế, không suy đoán từ mã.
- Xác định tiến độ từ spec, plan, tasks, code và bằng chứng kiểm tra; STATUS.md chỉ là bản ghi hỗ trợ. Task đã tick không tự chứng minh code hiện tại vẫn đạt.
- Trước khi làm, báo ngắn: feature, đường dẫn, nhánh, chế độ, giai đoạn sẽ tiếp tục và lý do.
- Ở STATUS: thực hiện phần kiểm tra tương thích chỉ đọc ở mục 2, báo tình trạng spec/plan/tasks, số task xong/còn lại, blocker và lệnh tiếp tục phù hợp rồi kết thúc; không chạy các mục 3–8. Không sửa code, tài liệu, checkpoint, Git, chạy test, hooks hoặc script thiết lập. Nếu chưa nhận diện được feature, vẫn báo phần cấu hình kiểm tra được và phần chưa xác minh; không đoán feature.

## 2. Thực hiện đúng định nghĩa Spec Kit đã cài

- Tìm định nghĩa thực tế của plan, tasks, analyze, implement và converge qua cấu hình có hiệu lực: command Markdown trong .opencode/commands/ hoặc .opencode/command/; mục command/commands trong opencode.json hoặc opencode.jsonc tùy bản cài; hoặc skill đã đăng ký, chẳng hạn .opencode/skills/speckit-plan/SKILL.md. Kiểm tra cấu hình global/custom hoặc đường dẫn skill khác khi có bằng chứng chúng tham gia cấu hình hiện tại. Nếu nhiều bản cùng tên, xác định bản thực sự có hiệu lực; không chọn file đầu tiên hay trộn template từ các bản khác nhau.
- Với skill, nạp đúng tên đăng ký qua công cụ skill khi được cung cấp; không giả định mọi skill đều có slash command. Chỉ đọc trực tiếp file khi cơ chế đó được phép; không dùng đường đọc file để lách quyền skill bị từ chối.
- Ghi nhận phiên bản OpenCode nếu đọc được bằng cơ chế chỉ đọc, và phiên bản/metadata Spec Kit nếu dự án có. Phiên bản CLI không tự chứng minh các template đã được cập nhật; ưu tiên nội dung đang cài. Thiếu số phiên bản không tự là blocker nếu định nghĩa và khả năng cần thiết đã rõ. Không cài/nâng cấp công cụ chỉ để lấy số phiên bản, không in secret trong cấu hình.
- Kiểm tra và báo nguồn của từng bước, script tương ứng, shell/runtime sẵn có và khả năng truy cập công cụ cần thiết. Ở STATUS, dùng bảng ĐẠT / KHÔNG ĐẠT / CHƯA XÁC MINH với bằng chứng đường dẫn hoặc thông báo cụ thể. Đây là kiểm tra cấu hình, chưa phải bằng chứng đã chạy workflow thành công; thiếu converge là tùy chọn theo mục 7.
- Trước mỗi bước, đọc đầy đủ định nghĩa của bước đó. Dùng scripts, điều kiện đầu vào, đầu ra và hooks của đúng phiên bản đang cài. Không tự nâng cấp, chạy lại init hay thay định nghĩa để vượt qua lỗi.
- Nếu môi trường cung cấp cách gọi command trực tiếp, dùng cách đó. Nếu không, đọc template rồi thực hiện quy trình bằng công cụ hiện có. Báo đúng cách thực thi; không tuyên bố đã gọi slash command nếu chỉ làm theo template. Không mở phiên opencode run lồng nhau chỉ để mô phỏng gọi command; tên /speckit.* trong văn bản không tự kích hoạt bước khác.
- Nếu template chung còn placeholder, chỉ giải quyết chúng bằng mapping/scripts có bằng chứng trong dự án. Không chạy nguyên placeholder hoặc tự bịa API gọi command.
- Chọn script và cách quoting phù hợp shell/runtime thực tế và biến thể đã cài: Bash, PowerShell hoặc Python nếu có. Không đổi đuôi file hay đoán tên/cờ tương đương giữa các biến thể. Chạy tại repo root theo yêu cầu của script.
- Ở RUN, sau khi xác minh feature và nhánh hợp lệ theo mục 1, truyền ngữ cảnh feature qua cơ chế mà script cục bộ hỗ trợ khi cần. Chỉ đặt biến môi trường trong phạm vi lệnh/tiến trình cần dùng và giữ nguyên cấu hình ngoài phạm vi đó. Không giả định việc ghi tên feature trong prompt đã chọn feature cho script. Đối chiếu FEATURE_DIR thực tế sau mỗi bước với đích đã chốt trước khi ghi artifact.
- Với STATUS và analyze, kiểm tra cả tác dụng phụ của helper và hook; tên check-prerequisites hay cờ paths-only không tự bảo đảm chỉ đọc ở mọi phiên bản. Chỉ dùng chế độ không lưu trạng thái khi bản cài thực sự hỗ trợ. Không tự thêm cờ không có, sửa feature.json hoặc đổi nhánh để làm kiểm tra vượt qua; nếu không xác minh an toàn, đọc nguồn/trạng thái trực tiếp ở STATUS hoặc báo blocker ở bước bắt buộc.
- Chỉ chạy prerequisite check phù hợp giai đoạn: check yêu cầu tasks phải diễn ra sau khi có tasks; thiếu artifact mà giai đoạn trước được phép tạo thì tự hoàn thành giai đoạn đó.
- Chờ công cụ, tiến trình và hooks bắt buộc hoàn tất; kiểm tra kết quả, exit code nếu có và artifact đầu ra trước khi chuyển bước. Tiến trình còn chạy không được coi là thành công.
- Nếu thiếu định nghĩa của bước cần chạy, script/hook bắt buộc không thực thi được hoặc không xác định được cấu hình cần thiết để thực hiện bước đó, báo blocker cụ thể. Khi template quy định báo lỗi cấu hình rồi tiếp tục, làm đúng quy định đó; không tự nâng cảnh báo thành gate bắt buộc. Không giả lập kết quả hoặc tự gọi lại feature-auto từ bên trong chính nó.
- Tuân thủ gates và quyền hiện có. Duyệt đã có và còn hiệu lực không cần xin lại; việc cho phép chạy chuỗi không tự thay thế một bước duyệt nội dung còn thiếu.

## 3. Lập hoặc cập nhật plan khi cần

- Nếu thiếu plan.md hoặc thiết kế không còn khớp spec, thực hiện quy trình speckit.plan. Nếu plan và tài liệu phụ thuộc đã phù hợp, bỏ qua việc tạo lại và chuyển bước.
- Đọc code, cấu hình và scripts để kế thừa stack, kiến trúc và dependency. Tự quyết định chi tiết kỹ thuật thông thường; ghi lý do khi cần dependency mới.
- Trước khi chạy script khởi tạo/ghi template, kiểm tra tác động ghi đè. Với tài liệu đã có, cập nhật phần cần thiết và giữ quyết định, nội dung hợp lệ; không khởi tạo lại làm mất chúng. Nếu chỉ cập nhật từng phần theo template, mô tả đúng cách đã làm.
- Đồng bộ research, data-model, contracts, quickstart và các tài liệu mà quy trình yêu cầu. Chỉ đổi docs/DATABASE.md khi thiết kế dữ liệu thay đổi.

## 4. Tạo hoặc bổ sung tasks có điều kiện

- Nếu chưa có tasks.md, thực hiện quy trình speckit.tasks.
- Nếu tasks.md đã tồn tại, đối chiếu với spec và plan trước. Khi đã đầy đủ, sử dụng tiếp; không chạy lại bộ sinh tasks chỉ vì người dùng gọi lại feature-auto.
- Nếu thiếu hoặc lỗi thời, cập nhật có mục tiêu theo định nghĩa tasks đã đọc. Giữ ID, tiến độ và bằng chứng còn hợp lệ; không tái sử dụng ID cũ cho công việc khác hoặc đặt lại toàn bộ checkbox.
- Bao gồm các nhiệm vụ frontend/backend/tích hợp/kiểm chứng đúng phạm vi. Nhiệm vụ UI phải chỉ ra component, layout và tokens có thể dùng lại.

## 5. Analyze rồi xử lý thiếu sót

- Thực hiện speckit.analyze như bước chỉ đọc, gồm báo cáo vấn đề và coverage theo template. Không sửa file hoặc ghi checkpoint trong bước analyze.
- Sau khi analyze kết thúc, thực hiện bước khắc phục riêng đã được người dùng giao qua lệnh này: tự sửa lỗi tham chiếu, mapping, thiếu task hoặc thiết kế kỹ thuật không nhất quán khi cách sửa xác định được từ yêu cầu đã chốt.
- Ghi rõ thay đổi và phân tích lại phần bị ảnh hưởng; dùng lại báo cáo chỉ khi các đầu vào còn phù hợp.
- Không thay đổi nghiệp vụ, constitution, tiêu chí nghiệm thu hoặc hạ điều kiện kiểm chứng để làm mất finding. Quyết định phạm vi/nghiệp vụ chưa được chốt phải hỏi người dùng.
- Xử lý blocker theo quy tắc dự án và template. Warning không phải điều kiện chặn thì ghi nhận và tiếp tục, không tự đặt thêm một vòng xin duyệt.
- Phân biệt checklist chất lượng yêu cầu với tasks triển khai. Checklist do người duyệt sở hữu không được tự tick. Với checklist được phép cập nhật bởi một quy trình khác, dùng đúng quy trình đó và bằng chứng thực tế; không sửa checkbox từ implement để lách gate.

## 6. Implement phần còn thiếu

- Thực hiện speckit.implement theo thứ tự phụ thuộc. Giữ phần đã hoàn thành hợp lệ, tập trung task chưa xong hoặc bị ảnh hưởng bởi thay đổi mới.
- Có thể làm tiếp phần độc lập khi một task bị chặn, nếu template/gates cho phép; không bỏ qua blocker ảnh hưởng toàn feature.
- Với UI, nạp frontend-design qua công cụ skill hoặc .opencode/skills/frontend-design/SKILL.md. Nếu không nạp được, báo nguyên nhân và không tuyên bố đã dùng; chỉ dừng vì thiếu skill nếu quy tắc dự án yêu cầu nó như điều kiện bắt buộc.
- Bám UI_GUIDELINES.md, tái sử dụng tokens/component/layout hiện có, giữ stack và phong cách đã chốt. Chỉ tạo abstraction cho nhu cầu thực tế; dependency mới phải có lý do trong plan.
- Giữ kiểm tra quyền ở backend và các trạng thái gửi/thành công/lỗi/disabled/focus/responsive theo spec. Không thêm tính năng ngoài phạm vi.
- Đánh dấu task hoàn thành khi công việc và điều kiện kiểm chứng tương ứng thực sự đạt; phân biệt đã viết code, đã kiểm tra tự động và đã kiểm chứng thao tác thật.

## 7. Kiểm chứng và hội tụ

- Đọc package/workspace scripts và yêu cầu kiểm chứng để chọn lệnh build/typecheck/lint/test thực tế. Không bịa tên script; lệnh không tồn tại không phải là một lần kiểm tra thành công.
- Kiểm tra UI desktop/mobile, API, phân quyền và luồng tích hợp theo acceptance criteria; kiểm tra hồi quy phần dùng chung bị ảnh hưởng. Dùng môi trường/dữ liệu kiểm thử phù hợp, giữ dữ liệu hiện có.
- Nếu thiếu công cụ browser, dịch vụ hoặc cấu hình, ghi rõ kiểm tra nào chưa chạy. Phân biệt giới hạn kiểm chứng đã được chấp nhận với điều kiện hoàn thành bắt buộc chưa đạt; không dùng mock để tuyên bố đã kiểm thử hệ thống thật.
- Tự sửa lỗi trong phạm vi và kiểm tra lại phần liên quan. Không bỏ test, tắt kiểm tra hoặc thay kết quả mong đợi chỉ để đạt PASS.
- Tái sử dụng bằng chứng còn phù hợp với code hiện tại. Khi code, cấu hình hoặc dữ liệu liên quan thay đổi, chạy lại kiểm tra cần thiết thay vì dùng kết quả cũ.
- Nếu có speckit.converge, thực hiện sau implement và giữ đúng quyền ghi/đọc theo định nghĩa. Khi bổ sung task còn thiếu trong phạm vi, quay lại implement rồi kiểm chứng; nếu task đổi thiết kế, đồng bộ plan/tasks và analyze trước.
- Nếu phiên bản không có converge, ghi rõ và đối chiếu trực tiếp implementation với acceptance criteria. Không giả báo đã gọi converge.
- Khi mọi task đã xong từ trước, tập trung xác minh trạng thái/bằng chứng và hội tụ; không tạo lại plan/tasks hoặc triển khai lại các phần đã đạt.

## 8. Checkpoint, điểm dừng và bàn giao

- Ở RUN, sau mỗi giai đoạn báo tiến độ ngắn và tiếp tục. Đề nghị gọi lệnh kế tiếp trong template là chỉ dẫn bước kế tiếp cho bộ điều phối, không phải lý do kết thúc khi đã được giao chạy xuyên suốt.
- Chỉ ghi checkpoint khi chế độ RUN đã vượt qua kiểm tra đầu vào cho phép ghi. Với STATUS hoặc RUN bị chặn ở phần nhận diện feature/nhánh, chỉ báo trong hội thoại.
- Ghi checkpoint sau bước chỉ đọc, ở bước điều phối riêng, vào mục feature tương ứng trong docs/STATUS.md. Giữ nguyên lịch sử và trạng thái các feature khác.
- Checkpoint gồm feature/nhánh, giai đoạn, task xong/còn lại, thay đổi liên quan, lệnh kiểm tra và kết quả, blocker cùng bước tiếp theo. Không ghi secret. Khi chạy lại, kiểm tra tính còn đúng của checkpoint trước khi tiếp tục.
- Dừng khi thiếu đặc tả/định nghĩa bắt buộc, ngữ cảnh feature mâu thuẫn, cần quyết định nghiệp vụ/phạm vi mới, gate duyệt chưa đáp ứng hoặc công cụ/dịch vụ cần thiết không truy cập được. Báo cụ thể nguyên nhân và việc cần từ người dùng.
- Với lỗi có thể tự khắc phục, thử tối đa 3 hướng sửa có cơ sở cho cùng nguyên nhân mà không có tiến triển. Không lặp lại nguyên xi thao tác thất bại đã rõ nguyên nhân; khi hết khả năng xử lý, ghi checkpoint và báo blocker.
- Tôn trọng quyền và điều kiện phê duyệt của công cụ; không sửa cấu hình để né chúng.
- Nếu sắp chạm giới hạn phiên, ghi checkpoint khi còn có thể. Khi bị ngắt đột ngột, lần chạy lại phải đối chiếu code/tasks vì checkpoint có thể chưa kịp ghi. Lệnh không bảo đảm tiếp tục chạy nền sau khi phiên kết thúc.
- Bàn giao trên nhánh feature hiện tại. Không tự commit, push, merge hoặc deploy nếu chưa có yêu cầu tương ứng của người dùng.
- Báo cuối bằng tiếng Việt: HOÀN TẤT hoặc CHƯA HOÀN TẤT, feature/nhánh, bước đã chạy/bỏ qua kèm lý do, cách thực thi command, thay đổi chính, kiểm tra thật đã chạy, giới hạn/blocker và lệnh tiếp tục nếu cần.
- Chỉ báo HOÀN TẤT khi các điều kiện bắt buộc đã đạt, tài liệu phù hợp code và không còn task/blocker bắt buộc. Giới hạn đã được chấp nhận vẫn phải nêu rõ.

