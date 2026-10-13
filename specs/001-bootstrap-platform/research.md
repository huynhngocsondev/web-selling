# Research: Nền tảng website bán nội thất

Ngày kiểm tra tài liệu: **2026-10-13**. Đây là các quyết định triển khai đề xuất cho feature 001; không thay đổi yêu cầu nghiệp vụ và D-01 đến D-04.

## Quyết định và kết quả kiểm chứng

### Node.js và npm

- **Đã đo trên môi trường hiện tại:** `node --version` → `v24.14.1`; `npm --version` → `11.11.0`.
- **Đã xác minh:** Node.js v24.14.1 là bản LTS, có installer Windows x64/ARM64 và release ghi nhận nâng cấp npm lên 11.11.0. Node releases tại ngày kiểm tra cho biết v24.21.0 là LTS mới nhất.
- **Đề xuất:** dùng Node.js 24 LTS, ưu tiên patch mới nhất (`24.21.0` tại ngày kiểm tra); dùng npm đi kèm Node. Không nâng npm riêng khi không có nhu cầu.
- **Lý do:** giữ trên nhánh LTS và tránh cố định dự án vào patch 24.14.1 cũ hơn, trong khi vẫn xác nhận phiên bản đang cài vượt ngưỡng thư viện đã chọn.
- **Thay thế đã cân nhắc:** giữ Node 24.14.1 (đáp ứng ngưỡng nhưng không phải patch mới nhất); Node 26 Current (không chọn làm runtime nền vì bản LTS 24 đã đáp ứng).
- Nguồn: [Node releases](https://nodejs.org/en/about/previous-releases), [Node 24.14.1 release](https://nodejs.org/en/blog/release/v24.14.1), [Node 24.21.0 release](https://nodejs.org/en/blog/release/v24.21.0), [npm workspaces](https://docs.npmjs.com/cli/v11/using-npm/workspaces).

### Frontend: React, Vite, TypeScript

- **Đã xác minh:** Vite 8.3.4 yêu cầu Node.js `20.19+` hoặc `22.12+`. Vite React + TypeScript starter chính thức khai báo React/React DOM `^19.3.0`, Vite `^8.3.4`, `@vitejs/plugin-react` `^6.1.2`, TypeScript `~6.0.2`.
- **Đề xuất:** dùng các range này trong `client/package.json`; npm lockfile giữ exact patch được cài.
- **Lý do:** Node 24 thỏa minimum; starter chính thức xác nhận bộ dependency này được lắp cùng nhau.
- **Thay thế đã cân nhắc:** Vite 7/React cũ hơn không cần thiết cho nền tảng mới; Vite 8 đã là tài liệu hiện hành tại ngày kiểm tra.
- Nguồn: [Vite Getting Started](https://vite.dev/guide/), [Vite React TS starter package](https://raw.githubusercontent.com/vitejs/vite/main/packages/create-vite/template-react-ts/package.json), [Vite 8 announcement](https://vite.dev/blog/announcing-vite8).

### Backend: Express, TypeScript, TSX

- **Đã xác minh:** Express 5.x là dòng được tài liệu hỗ trợ và yêu cầu Node >=18; bản registry hiện hành tại ngày kiểm tra là Express 5.3.0 (`engines.node >=18`). Express không đóng gói TypeScript types, tài liệu hướng dẫn dùng `typescript`, `@types/express`, `@types/node`.
- **Đề xuất:** `express ^5.3.0`; dùng cùng TypeScript `~6.0.2` như client, các `@types/*` dev dependencies và `tsx ^4.23.15` để chạy watch mode. Bắt buộc chạy `tsc` để kiểm tra kiểu; TS runner tự nó không thay typecheck.
- `tsx 4.23.15` registry metadata khai báo Node >=18.
- **Lý do:** Express 5 là major được tài liệu hiện hành hỗ trợ; Node 24 thỏa các minimum. Hai workspace dùng một major TypeScript giúp đơn giản hóa cách học và giải thích.
- **Thay thế đã cân nhắc:** Express 4 vẫn có dòng support nhưng là major cũ; dùng v5 cho code mới. Native Node TypeScript runner không typecheck nên không dùng làm công cụ dev/typecheck duy nhất.
- Nguồn: [Express support](https://expressjs.com/en/support.html), [Express installation and TypeScript](https://expressjs.com/en/starter/installing.html), [Express 5.3.0 registry metadata](https://registry.npmjs.org/express/latest), [tsx 4.23.15 registry metadata](https://registry.npmjs.org/tsx/latest), [Node native TypeScript](https://nodejs.org/en/learn/typescript/run-natively).

### MongoDB và Mongoose

- **Đã xác minh:** MongoDB công nghệ đã được dự án chọn. Mongoose 9 yêu cầu Node.js >=20.19; npm registry hiện cho biết Mongoose 9.11.2, Node engine `>=20.19.0`, dependency MongoDB Node driver `~7.7`. Vì vậy Node 24 đáp ứng engine requirement.
- **Đề xuất:** `mongoose ^9.11.2`; cho ứng dụng nền tảng kết nối MongoDB 8.x theo Mongoose compatibility table và khóa exact versions trong package lock. Phiên bản server/topology triển khai thực tế phải xác nhận khi thiết lập database.
- Mongoose kết nối ban đầu trả Promise reject khi lỗi; tài liệu nói không tự retry sau lỗi kết nối ban đầu. Sau khi đã kết nối, Mongoose có hành vi reconnect và phát các connection events. Health response phải dựa trên trạng thái thật và ping, không dựa trên việc URI có giá trị.
- MongoDB standalone không hỗ trợ multi-document transaction. Dùng transaction cần replica set (FCV >=4.0) hoặc sharded cluster (FCV >=4.2); ứng dụng sharded phải truy cập qua `mongos`. Mongoose khuyến nghị session cho từng operation và không chạy `Promise.all()` trong cùng transaction.
- MongoDB `ping` là no-op command để xác nhận server phản hồi command; health API đề xuất ping thật sau khi connection sẵn sàng thay vì coi URI hợp lệ là bằng chứng đã kết nối.
- **Đề xuất cho module tương lai:** dùng replica set cho dev/CI integration tests của checkout/kho. Nền tảng này chỉ kiểm chứng kết nối, không thực thi transaction.
- **Thay thế đã cân nhắc:** Mongoose 8 là prior release; chọn v9 current vì Node 24 tương thích. Sharding không được chọn do không có nhu cầu nhiều kho/scale trong phạm vi xác nhận.
- Nguồn: [Mongoose version support](https://mongoosejs.com/docs/version-support.html), [Mongoose migration to 9 / Node support](https://mongoosejs.com/docs/migrating_to_9.html), [Mongoose compatibility](https://mongoosejs.com/docs/compatibility.html), [Mongoose connections](https://mongoosejs.com/docs/connections.html), [Mongoose transactions](https://mongoosejs.com/docs/transactions.html), [Mongoose 9.11.2 registry metadata](https://registry.npmjs.org/mongoose/latest), [MongoDB ping command](https://www.mongodb.com/docs/manual/reference/command/ping/), [MongoDB transaction production considerations](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/).

### Cấu hình môi trường

- **Đề xuất:** dùng `dotenv ^18.0.7` ở server vì cấu hình `.env` cho tiến trình backend tường minh; frontend dùng cơ chế env tích hợp Vite và chỉ có `VITE_API_BASE_URL` công khai.
- **Lý do:** hai ứng dụng có cấu hình riêng, và không có lý do để đưa URI/secret lên client.
- **Thay thế đã cân nhắc:** Node hỗ trợ `--env-file`; vẫn giữ dotenv ở server để npm dev/build entrypoints đọc cùng cấu hình mà không phụ thuộc cách gọi node flags.
- Nguồn: [dotenv 18.0.7 registry metadata](https://registry.npmjs.org/dotenv/latest), [Vite env and modes](https://vite.dev/guide/env-and-mode).

## Các quyết định chưa thuộc phạm vi

- Topology MongoDB chính thức và cách cấp database credentials.
- Production hosting, CI/CD và deployment.
- Các chính sách auth, catalog, đơn hàng, thanh toán và kho; tiếp tục tham chiếu yêu cầu/spec nghiệp vụ riêng và `docs/DATABASE.md`.
- Không có NEEDS CLARIFICATION còn chặn kế hoạch nền tảng; các mục trên được giữ ngoài phạm vi hoặc là lựa chọn triển khai của feature sau.
