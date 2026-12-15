# Chạy bản local bằng Docker và chuyển dữ liệu sang máy mới

Phạm vi: **máy cá nhân**, không phải cấu hình Production/Internet. Compose gồm web Nginx, API Node.js và MongoDB 8.0 một thành viên `rs0`. Mongo giữ dữ liệu trong Docker volume; chỉ web mở `http://localhost:8080` trên loopback. API và Mongo không publish cổng ra máy chủ.

## Cách nhanh trên máy Windows mới

1. Cài/mở **Docker Desktop ở chế độ Linux containers**. Chép **cả thư mục dự án** (hoặc clone Git sau khi phần Docker đã được commit/push), không chỉ `Dockerfile`.
2. Chép file `furniture_dev-setup-20261215-151320.archive.gz` vào **Downloads** trên máy mới, không đặt vào Git. Đó là backup dữ liệu riêng, không nằm trong image.
3. Nhấp đúp `start-local-docker.cmd` ở gốc dự án; lần đầu script tự tạo hai secret Git-ignore, kiểm SHA-256, dựng Mongo `rs0` trên volume mới, kiểm DB trống, restore archive, kiểm số bản ghi rồi build/chạy ứng dụng. Chờ thấy **Ready: http://localhost:8080**, mở URL đó và đăng nhập lại bằng tài khoản đã có (mật khẩu không nằm trong repo).

Lần sau vẫn nhấp đúp file này: nếu Docker volume đúng với lần restore đã ghi nhận, script **bỏ qua restore** và chỉ bật lại ứng dụng. Nếu DB đã có dữ liệu nhưng không khớp dấu xác nhận của lần restore, script dừng **không ghi đè**; xem các bước thủ công bên dưới để điều tra. Nếu dùng archive khác, chạy script PowerShell với `-ArchivePath` và `-ExpectedSha256` đúng backup đã kiểm. Không tự chuyển dữ liệu khi chỉ chép file Docker; máy mới vẫn cần Docker Desktop, mã nguồn/image tương ứng và archive ngoài Git.

API chia sẻ network namespace với container Mongo để kết nối `127.0.0.1:27017` **thật**, giữ nguyên guard của giá vốn/báo cáo local và simulator (simulator vẫn tắt). Không đổi code kiểm quyền hoặc nới guard sang địa chỉ Docker bridge. Mongo không có xác thực riêng và các container cùng mạng nội bộ truy cập được: **không** mở cổng Mongo, không dùng stack này trên máy chủ công khai. VNPAY Sandbox tắt; COD và dữ liệu giao dịch lịch sử vẫn đọc theo quyền hiện có. Chỉ script khởi động một lần mới khôi phục archive đã kiểm vào DB trống; `docker compose up` thông thường không tự restore hoặc tạo tài khoản.

## Thao tác thủ công khi cần kiểm tra hoặc xử lý lỗi

### 1. Chuẩn bị trên máy mới

- Cài Docker Desktop (Linux containers) với Compose v2. Đảm bảo cổng `8080` rảnh. Nếu tải mã bằng Git, dùng đúng revision mong muốn; **archive MongoDB phải được chuyển riêng ngoài Git**, không đặt vào thư mục repo.
- Lấy file `furniture_dev-setup-20261215-151320.archive.gz` từ `%USERPROFILE%\Downloads` ở máy nguồn, chép an toàn sang máy mới, ví dụ vào Downloads. Archive này đã loại `sessions`; theo `docs/STATUS.md` SHA-256 là `47B1243E65FDD5171D181F0818C017656CE4C79A048BB689261FC4612F5E0556`. Nếu dùng backup khác, so với checksum của **chính backup đó** và xác nhận namespace trước khi restore.
- Từ PowerShell ở gốc repo, tạo **hai secret riêng** trong file Git-ignore, không in giá trị ra terminal:

```powershell
if (Test-Path server/.env.docker) { throw 'Giữ nguyên server/.env.docker hiện có; không ghi đè secret đang dùng.' }
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
function New-LocalSecret {
  $bytes = New-Object byte[] 48
  $rng.GetBytes($bytes)
  [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
}
"SESSION_SECRET=$(New-LocalSecret)`nSESSION_STORE_ENCRYPTION_KEY=$(New-LocalSecret)" |
  Set-Content -Path server/.env.docker -Encoding ascii
$rng.Dispose()
docker compose -p webselling-transfer config --quiet
```

Không chép secret local hoặc `server/.env` cũ sang Git/image. File `server/.env.docker.example` chỉ là danh sách biến; `.dockerignore` loại env, log, dump, `node_modules` khỏi build context. Nếu dùng tài khoản đã restore, cần biết mật khẩu của chúng bằng kênh ngoài repo; backup không chứa mật khẩu dạng chữ.

### 2. Khởi động Mongo và kiểm tra đích trống

```powershell
docker compose -p webselling-transfer up -d mongo mongo-init
docker compose -p webselling-transfer wait mongo-init
docker compose -p webselling-transfer logs mongo-init
docker compose -p webselling-transfer exec -T mongo mongosh --quiet --eval "db.hello().isWritablePrimary"
docker compose -p webselling-transfer exec -T mongo mongosh --quiet --eval "db.getSiblingDB('furniture_dev').getCollectionNames().length"
```

Chỉ tiếp tục nếu `mongo-init` kết thúc thành công, primary là `true` và số collection của `furniture_dev` là **0**. Nếu đã có dữ liệu, **dừng**, không chạy restore đè hoặc xóa volume; kiểm tra đúng Compose project/backup trước. Không dùng `docker compose down -v` trên volume dữ liệu cần giữ.

### 3. Khôi phục archive thủ công, chỉ vào DB trống

```powershell
$archive = "$HOME\Downloads\furniture_dev-setup-20261215-151320.archive.gz"
(Get-FileHash $archive -Algorithm SHA256).Hash
# So checksum ở bước 1 trước khi tiếp tục.
docker compose -p webselling-transfer cp "$archive" mongo:/tmp/furniture_dev.archive.gz
docker compose -p webselling-transfer exec -T mongo mongorestore --dryRun --gzip --archive=/tmp/furniture_dev.archive.gz --nsInclude="furniture_dev.*" --nsExclude="furniture_dev.sessions"
# Xem kết quả dry-run; chỉ tiếp tục nếu đúng furniture_dev, không có lỗi.
docker compose -p webselling-transfer exec -T mongo mongorestore --gzip --archive=/tmp/furniture_dev.archive.gz --nsInclude="furniture_dev.*" --nsExclude="furniture_dev.sessions"
docker compose -p webselling-transfer exec -T mongo mongosh --quiet --eval "const d=db.getSiblingDB('furniture_dev'); printjson({users:d.users.countDocuments({}),products:d.products.countDocuments({}),orders:d.orders.countDocuments({}),sessions:d.sessions.countDocuments({})})"
docker compose -p webselling-transfer exec -T mongo rm /tmp/furniture_dev.archive.gz
```

Lệnh **không** có `--drop`, không restore `sessions`, không chạm MongoDB cài trên host hay Atlas. Kiểm số lượng users/products/orders theo manifest của backup và xem ảnh catalog qua API sau khi chạy web; đừng suy từ HTTP 200 rằng mọi giao dịch/chứng từ đã khớp. Nếu restore lỗi hoặc dữ liệu đích không trống, dừng để điều tra, không chạy lại lên DB đang có dữ liệu. Archive đã mang binary ảnh nghiệp vụ trong MongoDB; các URL/file legacy ngoài Mongo (nếu có trong backup khác) không tự được chuyển.
`--dryRun` chỉ kiểm cách đọc archive và namespace, thường báo **0 document restored** vì chưa ghi; không dùng con số đó làm bằng chứng archive rỗng hoặc khôi phục thành công.

### 4. Build, chạy và tự kiểm

```powershell
docker compose -p webselling-transfer up -d --build --wait
docker compose -p webselling-transfer ps
Invoke-RestMethod http://localhost:8080/api/health/database
Invoke-WebRequest http://localhost:8080/products -UseBasicParsing
```

Health DB cần trả `connected`, trang `/products` tải được; sau đó đăng nhập lại (session cũ không được chuyển), kiểm ảnh một Product, một đơn và trang báo cáo ADMIN bằng dữ liệu restore. Không đặt thử đơn/ghi COD PAID nếu không có nghiệp vụ thực tế. Tắt bằng `docker compose -p webselling-transfer down` (**không** thêm `-v`); lần bật lại dữ liệu ở volume còn nguyên. Khi chuyển máy lần nữa, sao lưu volume bằng `mongodump` ngoài repo trước khi thay đổi dữ liệu.

## Giới hạn và kiểm chứng

- Không có TLS, xác thực Mongo riêng hoặc IPN HTTPS công khai; không dùng nguyên stack này để bán/thu tiền trên Internet. `localhost:8080` không tự mở cho máy khác. VNPAY Sandbox và simulator mặc định tắt.
- Docker image không chứa archive/secret; dữ liệu Mongo vẫn ở volume của **máy chạy Docker**. Không tự đưa local data lên Atlas/Production.
- Nếu Docker Desktop vừa khởi động lại, kiểm `docker compose ps` và health trước khi thao tác; Mongo `rs0` vẫn giữ cấu hình trong volume.
- Ngày 15/12/2026 đã đối chiếu tag chính thức [Node 24](https://hub.docker.com/_/node), [Nginx](https://hub.docker.com/_/nginx), [MongoDB](https://hub.docker.com/_/mongo), [Compose network/depends_on](https://docs.docker.com/compose/how-tos/networking/) và [MongoDB restore](https://www.mongodb.com/docs/v8.0/tutorial/backup-and-restore-tools). Kết quả build/smoke và thử launcher trên **archive giả**, phần chưa thử và cảnh báo dependency xem `docs/STATUS.md`; thử trên máy mới, chuyển và đối chiếu archive thật vẫn cần người vận hành.
