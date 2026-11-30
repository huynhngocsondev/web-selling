# Website bán nội thất — mã nguồn và tài liệu dự án
Bộ tài liệu này cung cấp nghiệp vụ và hướng dẫn làm việc cho OpenCode dùng mô hình GPT. Mục tiêu là xây website từng tính năng, có căn cứ kiểm tra và có lời giải thích để người làm đồ án hiểu mã nguồn.

Đã chốt các quyết định thanh toán: khách có 15 phút từ lúc tạo đơn để khoản tiền được nhận; hệ thống có đúng 5 phút tiếp theo để xác minh khoản đã trả đúng hạn, trong thời gian này vẫn giữ hàng nhưng không thu thêm/đổi phương thức. `verificationEndsAt = paymentDueAt + 5 phút` được lưu cố định lúc tạo order, không cấu hình theo order hoặc tính lại từ cấu hình mới. Đơn chưa xác nhận tại `verificationEndsAt` bị hủy và release giữ một lần. Tiền nhận từ paymentDueAt trở đi không tự xác nhận; order đã hết thời gian xác minh vẫn hủy và tiền đi đối soát/hoàn thủ công. CUSTOMER có thể hủy khi chưa có PAID commit, kể cả attempt PENDING/UNKNOWN; nếu hủy thắng, receipt đến sau không mở lại order/giữ hàng. Phí giao hàng theo tỉnh/thành.

Nền tảng và features `002-auth-access` đến `007-checkout-orders` đã triển khai xác thực/phân quyền, catalog, layout, kho, giỏ hàng, checkout quote/order/reservation và fulfillment trong phạm vi đã chốt. Feature `008-payment-integration` có payment/reconciliation/refund services và local payment simulator riêng, mặc định tắt; theo PD-08, chỉ bật tường minh trên `furniture_dev` hoặc `furniture_payment_demo` local trong development, hoặc guarded `_test`. Simulator không gọi MoMo/bank, không chuyển tiền thật và không phải provider evidence. MoMo sandbox, bank feed/Test Mode và production vẫn bị gate. Catalogue Decision 19 34 tỉnh/thành và phí Cần Thơ có marker demo có trên `furniture_dev`; production chưa có catalogue/rate data. Xem `docs/STATUS.md` cùng `specs/008-payment-integration/tasks.md` để biết evidence/giới hạn.

Quyết định D-01–D-06 và 008-PD-01–PD-08 được ghi trong `docs/PROJECT.md`; auth không thay đổi chính sách thanh toán, kho hoặc phí giao hàng.

Client UI dùng Tailwind CSS, controls sinh từ shadcn/ui, Lucide React và stack font hệ thống dùng chung theo Admin. Design tokens và responsive/accessibility constraints nằm trong `docs/UI_GUIDELINES.md`.

## Các tệp

| Tệp | Dùng để làm gì |
|---|---|
| AGENTS.md | Quy tắc làm việc của AI trong repo. |
| opencode.json | Nạp phần bối cảnh ngắn vào OpenCode. |
| docs/PROJECT.md | Phạm vi, nguồn và các quyết định đã chốt. |
| docs/REQUIREMENTS.md | Yêu cầu nghiệp vụ có mã R-01 đến R-12. |
| docs/WORKFLOWS.md | Luồng, ngoại lệ và thiết kế đề xuất. |
| docs/ACCEPTANCE.md | Tình huống nghiệm thu nghiệp vụ và simulator. |
| docs/STATUS.md | Tiến độ thực tế và các quyết định còn mở. |
| docs/START_PROMPT.md | Nội dung gửi cho OpenCode để bắt đầu. |
| docs/UI_GUIDELINES.md | Hướng dẫn giao diện tiếng Việt, responsive và accessibility. |
| specs/002-auth-access/quickstart.md | Cấu hình và kiểm chứng luồng xác thực. |

## Cách bắt đầu với dự án mới

Cần có OpenCode đã cấu hình mô hình đang dùng. Để cài Spec Kit theo hướng dẫn hiện tại, cần Python 3.11+ và uv.

Chạy trong terminal tại thư mục cha nơi muốn đặt dự án:

~~~bash
uv tool install specify-cli
specify init noi-that-portfolio --integration opencode
cd noi-that-portfolio
~~~

Nếu trình khởi tạo hỏi loại script, chọn loại phù hợp terminal: PowerShell trên Windows hoặc shell trong Bash/WSL.

Sau khi khởi tạo, chép nội dung bên trong thư mục noi_that_ai_context của gói này vào gốc noi-that-portfolio. Nếu đã có AGENTS.md hoặc opencode.json, hợp nhất phần hướng dẫn và trường instructions, giữ lại các cấu hình đang dùng. Không thay provider, model hoặc cấu hình kết nối của bạn.

Mở OpenCode từ gốc dự án:

~~~bash
opencode
~~~

Đọc docs/START_PROMPT.md và gửi phần lời nhắc cho OpenCode. Ở lượt đầu, yêu cầu AI kiểm tra hiểu biết và đề xuất kế hoạch. Đặc biệt kiểm tra AI nhắc đúng các quyết định D-01 đến D-06 và các quyết định riêng 008-PD-01–PD-07 khi làm payment.

## Dùng khi đã có repo

Đặt bộ tài liệu vào repo hiện có sau khi kiểm tra trùng tên. Đọc và hợp nhất nội dung liên quan, không ghi đè hướng dẫn do dự án đã dùng. Nếu repo đã có Spec Kit, dùng quy trình hiện tại; không khởi tạo thêm một bộ quy trình khác.

Gói này chỉ đặt instructions trỏ đến docs/PROJECT.md trong opencode.json. OpenCode đọc AGENTS.md ở gốc theo cơ chế rules; các tài liệu dài được AI mở theo tác vụ. Giữ bối cảnh nạp mặc định ngắn để tránh lặp toàn bộ nghiệp vụ trong mọi yêu cầu.

## Trình tự dùng Spec Kit

Các thao tác dưới đây nhập trong chat OpenCode, không chạy như lệnh terminal. Chọn lệnh hiện trong danh sách của bản tích hợp đã cài.

| Bước | Lệnh trong tài liệu Spec Kit | Mục đích |
|---|---|---|
| Nguyên tắc dự án | /speckit.constitution | Đặt nguyên tắc chất lượng và cách làm việc theo tài liệu. |
| Đặc tả tính năng | /speckit.specify | Mô tả hành vi cần xây, liên kết mã R-xx. |
| Làm rõ | /speckit.clarify | Giải quyết điểm còn thiếu của chính tính năng đó. |
| Kế hoạch | /speckit.plan | Chốt thiết kế kỹ thuật. |
| Công việc | /speckit.tasks | Chia việc đủ nhỏ để kiểm tra. |
| Triển khai | /speckit.implement | Viết code theo công việc. |
| Đối chiếu | /speckit.converge | So sánh kết quả với đặc tả và xử lý phần thiếu. |

Tạo nguyên tắc một lần cho dự án. Những bước tiếp theo lặp theo từng tính năng. Dùng docs/STATUS.md để tiếp tục giữa các phiên.

Ví dụ tính năng đầu tiên có thể là sản phẩm và biến thể với SKU duy nhất, sau khi nền tảng và phân quyền đã sẵn sàng. Thanh toán và kho cần được triển khai theo những tình huống biên đã mô tả, không chỉ theo luồng thành công.

## Những gì chủ dự án còn cần cung cấp

- Bảng phí kinh doanh theo tỉnh/thành; phí hiện có trong `furniture_payment_demo` chỉ là dữ liệu mẫu và không thay thế mức phí kinh doanh đã duyệt.
- Một số lựa chọn kỹ thuật cụ thể trước khi khởi tạo ứng dụng.
- Thông tin môi trường thanh toán và cấu hình thực tế khi đến bước tích hợp.

Chi tiết ở docs/STATUS.md. Các mức phí chưa biết được để là chưa cấu hình, không ngầm coi là miễn phí. Dữ liệu giả chỉ dùng cho demo/test và phải có nhãn rõ.

## Nguồn tham khảo công cụ

Đối chiếu tài liệu chính thức ngày 12 tháng 10 năm 2026:

- [GitHub Spec Kit](https://github.com/github/spec-kit)
- [Cài đặt Spec Kit](https://github.com/github/spec-kit/blob/main/docs/installation.md)
- [Các tích hợp và OpenCode](https://github.com/github/spec-kit/blob/main/docs/reference/integrations.md)
- [Rules và AGENTS.md của OpenCode](https://opencode.ai/docs/rules/)
- [Lệnh tùy chỉnh của OpenCode](https://opencode.ai/docs/commands/)
- [Cài uv](https://docs.astral.sh/uv/getting-started/installation/)

Nguồn nghiệp vụ là TLCN_NghiepVu.docx và các quyết định trong PROJECT.md. Bộ tài liệu không chỉnh sửa bản Word gốc.

## Nền tảng cục bộ trên Windows

Cần Node.js 24 LTS và npm. Từ PowerShell tại thư mục repo:

Ma trận kiểm chứng chi tiết cho các trạng thái API/MongoDB nằm trong [quickstart của feature nền tảng](specs/001-bootstrap-platform/quickstart.md).

~~~powershell
node --version
npm --version
npm install
Copy-Item client/.env.example client/.env
Copy-Item server/.env.example server/.env
~~~

Trong `client/.env`, giữ `VITE_API_BASE_URL=http://localhost:3000`. Trong `server/.env`, đặt `CLIENT_ORIGIN=http://localhost:5173` và `MONGODB_URI` tới MongoDB local. `CLIENT_ORIGIN` có thể liệt kê nhiều origin cách nhau bằng dấu phẩy (ví dụ alias production và preview); khi chạy trên Vercel, các URL deployment do Vercel cung cấp (`VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL`) được tự thêm vào danh sách cho phép. Origin lạ vẫn bị từ chối và `http://` chỉ dùng cho localhost. Chạy `npm run setup:auth --workspace=server` để sinh hai session secret độc lập (`SESSION_SECRET` và `SESSION_STORE_ENCRYPTION_KEY`) và lưu trực tiếp vào `server/.env` mà không in giá trị; tệp `.env` không được commit. Khi hai session secret thiếu hoặc trùng, auth routes trả `503 AUTH_CONFIGURATION_REQUIRED` cùng hướng dẫn cấu hình; trạng thái MongoDB vẫn được báo riêng.

Mở hai cửa sổ PowerShell tại repo:

~~~powershell
# Backend
npm run dev:server
~~~

~~~powershell
# Frontend
npm run dev:client
~~~

Mở trang tại <http://localhost:5173>. Trang gọi backend và hiển thị phản hồi từ `/api/demo`, trạng thái API và trạng thái MongoDB riêng. Khi `MONGODB_URI` rỗng, API liveness và demo vẫn có thể hoạt động; database readiness phải báo `not_configured`, không báo connected.

### Kiểm tra độc lập

~~~powershell
Invoke-RestMethod http://localhost:3000/api/health
Invoke-RestMethod http://localhost:3000/api/demo
Invoke-RestMethod http://localhost:3000/api/health/database
~~~

`/api/health` kiểm tra API và không phụ thuộc database. `/api/health/database` chỉ báo `connected` sau khi kết nối và ping MongoDB thật; lỗi database trả HTTP 503 cùng trạng thái tương ứng. Auth routes chỉ sẵn sàng sau khi MongoDB, indexes và session store khởi tạo thành công.

### Kiểm tra xác thực

Test server unit/integration và client, typecheck, build:

~~~powershell
npm test
npm run typecheck
npm run build
npm audit
~~~

Integration tests dùng MongoDB local thật trong database có tên kết thúc `_test`; helper tạo database riêng cho từng process và cleanup helper từ chối xóa database khác. Có thể chỉ định `MONGODB_TEST_URI` có database `_test`; không trỏ URI test vào database phát triển hoặc production.

Bootstrap ADMIN đầu tiên chạy trong terminal tương tác (TTY), nhập email/tên rồi nhập mật khẩu ẩn:

~~~powershell
npm run bootstrap:admin --workspace=server
~~~

Chỉ chạy một lần: unique partial index bảo vệ bootstrap đồng thời; chạy lại không đổi account hoặc mật khẩu. ADMIN tạo STAFF trên giao diện; mật khẩu khởi tạo phải được chuyển cho nhân viên qua kênh riêng ngoài ứng dụng. Không có email invite, đổi mật khẩu hoặc reset password.

Với walkthrough trình duyệt, khởi chạy Chrome với remote debugging (`--remote-debugging-port=9222`) rồi chạy `node server/test/browser/auth-flow-smoke.mjs`. Bài kiểm tra ADMIN dùng fixture test-only `server/test/browser/seed-admin-fixture.mjs` và `server/test/browser/admin-access-smoke.mjs`; đặt `AUTH_TEST_DATABASE` theo mẫu `webselling_auth_*_test`, nhập fixture credentials qua biến môi trường trong PowerShell và không dùng credential thật. Chi tiết các bước nằm trong [auth quickstart](specs/002-auth-access/quickstart.md).

Khi kiểm thử catalog, dùng [catalog quickstart](specs/003-catalog-product-variants/quickstart.md) với database `_test` riêng. MongoDB service dev bên dưới dùng replica set `rs0`; không dùng `_test` database/process làm môi trường dev.

### MongoDB replica set cho môi trường dev (Windows)

Feature catalog cần transaction cho thay đổi liên quan category/product. MongoDB service `MongoDB` dùng `D:\MongoDB\bin\mongod.cfg`, data path `D:\MongoDB\data`, loopback `127.0.0.1:27017`, start type Automatic, replica set `rs0`. `hello.setName=rs0` và PRIMARY đã được xác minh. Replica set một node chỉ dành cho dev, không có tính sẵn sàng cao. Thao tác dựa theo MongoDB Manual: [convert standalone to replica set](https://www.mongodb.com/docs/manual/tutorial/convert-standalone-to-replica-set/), [fsync backup lock](https://www.mongodb.com/docs/manual/reference/command/fsync/) và [replica set URI option](https://www.mongodb.com/docs/manual/reference/connection-string-options/#mongodb-urioption-urioption.replicaSet).

Đã tạo bản sao lưu nhất quán trước khi đổi cấu hình tại:

`C:\Users\Acer\AppData\Local\WebsellingBackups\MongoDB\before-replset-20261019-121957`

Thư mục gồm data files/journal, `mongod.cfg`, `server.env` và manifest. `server.env` chứa secrets; giữ quyền truy cập thư mục backup hạn chế. Không phục hồi backup vào data path khi mongod đang chạy.

**Runbook cấu hình lần đầu/khôi phục cấu hình** — đã áp dụng trên máy này. Chỉ chạy lại khi đang khôi phục cấu hình, trong PowerShell **Run as Administrator**. Cấu hình chỉ cần thêm `replication.replSetName`; không đổi `dbPath`, port, `bindIp` hoặc security settings:

```powershell
$cfg = 'D:\MongoDB\bin\mongod.cfg'
$backup = 'C:\Users\Acer\AppData\Local\WebsellingBackups\MongoDB\before-replset-20261019-121957'
foreach ($file in @('mongod.cfg', 'server.env', 'backup-manifest.json', 'data\WiredTiger.wt')) {
  if (-not (Test-Path -LiteralPath (Join-Path $backup $file))) { throw "Backup verification failed: $file" }
}
$content = [System.IO.File]::ReadAllText($cfg)
if ($content -notmatch '(?m)^\s+replSetName\s*:\s*rs0\s*$') {
  if ($content -match '(?m)^\s*replication\s*:') { throw 'An existing replication block needs manual review; no change made.' }
  $content = $content.TrimEnd() + "`r`n`r`nreplication:`r`n  replSetName: rs0`r`n"
  [System.IO.File]::WriteAllText($cfg, $content, [System.Text.UTF8Encoding]::new($false))
}
if ([System.IO.File]::ReadAllText($cfg) -notmatch '(?m)^\s+replSetName\s*:\s*rs0\s*$') { throw 'Replica set setting was not written; service was not restarted.' }
Write-Output 'Verified replication.replSetName=rs0 in mongod.cfg.'
Restart-Service -Name MongoDB
Get-Service -Name MongoDB
```

Initiate replica set **chỉ một lần** sau khi bật cấu hình. Máy này đã khởi tạo `rs0`; nếu `hello.setName` đã là `rs0`, không chạy lại `replSetInitiate`. Khi cần thực hiện lần đầu, từ repo root Node/Mongoose có thể issue admin command mà không cần cài `mongosh`:

```powershell
node --input-type=module -e "import mongoose from 'mongoose'; const c=await mongoose.createConnection('mongodb://127.0.0.1:27017/admin?directConnection=true',{serverSelectionTimeoutMS:10000}).asPromise(); try { const h=await c.db.admin().command({hello:1}); if (!h.setName) { await c.db.admin().command({replSetInitiate:{_id:'rs0',members:[{_id:0,host:'127.0.0.1:27017'}]}}); console.log('Replica set initiated.'); } else if (h.setName!=='rs0') { throw Error('Unexpected replica set name.'); } } finally { await c.close(); }"
```

Verify PRIMARY before updating the backend URI:

```powershell
node --input-type=module -e "import mongoose from 'mongoose'; const c=await mongoose.createConnection('mongodb://127.0.0.1:27017/admin?replicaSet=rs0',{serverSelectionTimeoutMS:15000}).asPromise(); try { const h=await c.db.admin().command({hello:1}); if (h.setName!=='rs0'||!h.isWritablePrimary) throw Error('MongoDB is not PRIMARY.'); console.log('MongoDB replica set rs0 PRIMARY verified.'); } finally { await c.close(); }"
```

`server/.env` hiện đã có `replicaSet=rs0` trên URI của database `furniture_dev`; secrets không thay đổi. Khi phục hồi cấu hình trên máy này, sau khi xác nhận PRIMARY, thêm option đó vào URI hiện có mà không đổi database/credentials. Lệnh chỉ cập nhật dòng đó và không in URI:

```powershell
node --input-type=module -e "import fs from 'node:fs'; import dotenv from 'dotenv'; const path='server/.env'; const text=fs.readFileSync(path,'utf8'); const env=dotenv.parse(text); if(!env.MONGODB_URI) throw Error('MONGODB_URI is missing.'); const uri=new URL(env.MONGODB_URI); if(uri.hostname!=='127.0.0.1'||uri.port!=='27017'||decodeURIComponent(uri.pathname.slice(1))!=='furniture_dev') throw Error('Unexpected MongoDB endpoint/database; review manually.'); uri.searchParams.set('replicaSet','rs0'); const lines=text.split(/\r?\n/); const i=lines.findIndex(line=>line.trimStart().startsWith('MONGODB_URI=')); if(i<0) throw Error('MONGODB_URI line not found.'); lines[i]='MONGODB_URI='+uri.toString(); fs.writeFileSync(path,lines.join(text.includes('\r\n')?'\r\n':'\n'),'utf8'); console.log('MONGODB_URI updated; value redacted.');"
```

**Sau reboot:** service start type is Automatic. Check `Get-Service MongoDB`, run the PRIMARY verification above, then start backend and frontend in separate PowerShell windows:

```powershell
# Backend
npm run dev:server
```

```powershell
# Frontend
npm run dev:client
```

Check `Invoke-RestMethod http://localhost:3000/api/health/database` returns `connected`, then open <http://localhost:5173/products>. If MongoDB is stopped, use elevated PowerShell `Start-Service -Name MongoDB`; do not use the isolated `_test` database or test mongod as the dev service.

The backend now retries an initial MongoDB connection failure automatically: it retries after 1, 2, 4, 8 seconds and continues with a maximum 30-second interval until MongoDB is reachable. Once connected, it initializes database indexes and session storage; auth routes become available after that initialization. Keep the backend window open while it retries. Check these endpoints after MongoDB starts:

```powershell
Get-Service -Name MongoDB
Invoke-RestMethod http://localhost:3000/api/health/database
$csrfCheck = Invoke-WebRequest http://localhost:3000/api/auth/csrf -UseBasicParsing
"Auth CSRF HTTP $($csrfCheck.StatusCode)"
```

The database endpoint should report `connected`; the CSRF endpoint should return HTTP 200. If the backend is running older code and remains unavailable after MongoDB is confirmed running, restart the backend in its PowerShell window with `Ctrl+C`, then run `npm run dev:server` again. Do not start a second backend while port 3000 is already occupied.

Các tình huống không có database:

1. **Chưa cấu hình**: để `MONGODB_URI=` trống trong `server/.env`, restart backend; readiness trả `not_configured` / `DATABASE_NOT_CONFIGURED`.
2. **URI sai cấu trúc**: đặt `MONGODB_URI=not-a-mongodb-uri`, restart backend; readiness trả `configuration_invalid` / `DATABASE_CONFIGURATION_INVALID`, không echo URI.
3. **MongoDB không truy cập được lúc backend khởi động**: readiness báo `connecting`, sau lần thử thất bại trả `unavailable` / `DATABASE_UNAVAILABLE`; backend tiếp tục thử lại theo khoảng chờ tăng dần và tự khởi tạo dịch vụ khi MongoDB trở lại.
4. **Backend không chạy**: frontend vẫn mở nhưng báo không gọi được API, không hiển thị success giả.

Kiểm tra TypeScript và build:

~~~powershell
npm run typecheck
npm run build
~~~

Đây là hướng dẫn chạy nền tảng; không hàm ý tích hợp MoMo hoặc workflow đơn hàng/checkout/kho đã được triển khai. Catalog đã có transaction trong code và cần replica set dev ở mục trên; workflow kho/checkout tương lai cũng cần topology hỗ trợ transaction. D-01 đến D-04 không thay đổi.

## Dữ liệu demo nội thất trên máy phát triển

Chỉ dùng khi `server/.env` đã trỏ tới đúng MongoDB local `furniture_dev` trên `rs0 PRIMARY`. Script từ chối database/topology khác và chỉ thêm những record thuộc bundle demo; không reset/drop dữ liệu hiện hữu.

Chạy dry-run trước:

~~~powershell
npm run demo:seed --workspace=server -- --dry-run
~~~

Sau khi xem đúng database, số liệu và dự kiến thêm, chạy seed:

~~~powershell
npm run demo:seed --workspace=server -- --apply
~~~

`--apply` tạo và xác minh snapshot backup nhất quán riêng cho `furniture_dev` bằng MongoDB transaction `readConcern=snapshot` trước mutation, sau đó dùng business services cho user/catalog/inventory/cart. Chạy lại dùng manifest để resume/no-op, không ghi sổ hoặc cộng tồn lần nữa; record demo đã sửa tay được bỏ qua và báo lại. `furniture_dev` không bị reset/drop, và lệnh không tự chạy khi app khởi động.

Thông tin đăng nhập demo nằm trong file local bị Git ignore: `server/.demo-seed/credentials.local.json`. Mật khẩu không được in ra terminal hoặc lưu trong repo. Hai CUSTOMER và một STAFF demo được tạo inactive; ADMIN hiện hữu không bị đọc mật khẩu hoặc sửa. Guest cart không được seed giả, orders/payments/refunds không được tạo. Bộ demo có minh họa SVG nội thất tự tạo tại `client/public/demo-furniture/` (đây là minh họa demo, không phải ảnh chụp sản phẩm thật); UI vẫn dùng fallback nếu asset không tải. URL hiện trỏ tới Vite local `http://localhost:5173`, cần thay bằng host asset phù hợp trước khi triển khai nơi khác.
