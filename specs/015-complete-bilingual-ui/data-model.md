# Data model — Feature 015

Không thêm/sửa collection MongoDB, API DTO hoặc enum nghiệp vụ.

| Khái niệm ở client | Dạng | Nguồn | Bất biến |
|---|---|---|---|
| `AppLanguage` | `vi | en` | lựa chọn trình duyệt | mặc định `vi`, storage lỗi vẫn render được |
| `Namespace/TranslationKey` | JSON theo chức năng; cùng tập key hai phía | `client/src/locales` | mỗi key UI do client tạo có bản hai ngôn ngữ |
| `BusinessCode` | code/enum từ API | server | không dịch/ghi lại code trong request/DB |
| `DisplayLabel` | kết quả tra key từ code whitelist | UI | có thể thay khi đổi ngôn ngữ mà không đổi `BusinessCode` |
| `UserContent` | tên/địa chỉ/review/ghi chú/snapshot | API hoặc form người dùng | giữ nguyên, kể cả có dấu tiếng Việt |
| `Money/DateDisplay` | chuỗi locale theo VND/timezone đã có | formatter | chỉ thay cách trình bày, không thay giá trị |

`localStorage['webselling.language']` không phải session/authorization data; mọi role và settlement vẫn do backend kiểm soát.
