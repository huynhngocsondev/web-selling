# Chạy công cụ 017

Từ `server/`, qua `node --import tsx src/cli/migrate-catalog-color-samples.ts`:

| Lệnh | Ý nghĩa |
|---|---|
| `dry-run furniture_dev <report.json> [proposals.json]` | Chỉ đọc; dùng đường dẫn mới. In số lượng và SHA-256; JSON chứa Product/SKU và trước/sau. |
| `apply furniture_dev <report.json> <sha256>` | Chỉ chạy sau duyệt đúng file/đích; ghi backup `<report.json>.backup` trước transaction. |
| `rollback furniture_dev <report.json.backup> <sha256>` | Chỉ khôi phục các trường thay đổi trong đúng đợt nếu chưa có chỉnh sửa cạnh tranh. |

Đề xuất là mảng JSON các đối tượng `{ "productId": "...", "value": "...", "hex": "#RRGGBB", "evidence": "Căn cứ mẫu vật/ảnh SKU đã xác minh" }`. Dùng file ngoài Git; không tạo giá trị theo đầu vào minh họa. Công cụ từ chối mọi đích khác ngoài loopback `rs0` với `furniture_dev` hoặc `webselling_color_migration_*_test`.

Diễn tập từ `server/`: `node --import tsx --test test/integration/catalog-color-migration.test.ts`. Test dựng và dọn database thử nghiệm riêng.
