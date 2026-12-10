# Báo cáo duyệt màu 017 — `furniture_dev` local — 10/12/2026

**Lịch sử trước quyết định cuối:** không dùng báo cáo này hoặc bản HTML làm đầu vào ghi. Chủ dự án chỉ duyệt đồng bộ HEX đang hiển thị, giữ tên/ảnh/SKU. Kết quả apply ở `docs/STATUS.md`.

**Dry-run:** 33 Product, 73 SKU, 0 SKU mồ côi; 30 SKU không có thuộc tính màu. Có 43 nhóm *Product × tên màu* trên 32 sản phẩm. Một Product có mẫu `#C7C7C7`, 32 Product không có mẫu (gồm một sản phẩm không có màu). Không có ảnh riêng SKU; 30 Product có ảnh chung. Trong 42 nhóm còn thiếu mẫu, **41 đang dùng palette**, một nhóm `đỏ3` vốn chưa xác định. Không có thuộc tính HEX trực tiếp trong dữ liệu này.

| Tên | Tổng nhóm | Đã có mẫu | Màu dự phòng hiện tại | Đề xuất ghi |
|---|---:|---:|---|---|
| Xám nhạt | 20 | 1 | `#D3D3D3` trên 19 nhóm | Giữ `#C7C7C7` của Flow Green; 19 nhóm cần xác minh |
| Nâu tự nhiên | 10 | 0 | `#DEB887` | Cần xác minh |
| Kem | 10 | 0 | `#FFFFF0` | Cần xác minh |
| xanh lá | 1 | 0 | `#008000` | Cần xác minh |
| đỏ | 1 | 0 | `#FF0000` | Cần xác minh |
| đỏ3 | 1 | 0 | Không có | Cần xác minh |

Không đề xuất mã mới: `seed-local-variant-inventory-display.ts` luân phiên ba tên minh họa độc lập với ảnh; thông tin nguồn trong `docs/catalog-refresh-2026-11/products.json` mô tả ảnh của sản phẩm gốc, không xác nhận màu từng SKU. Ví dụ ảnh chung Armchair Dream là Velvet Red, SKU lại ghi Nâu tự nhiên/Xám nhạt/xanh lá; Sofa Coastal ghi Powder Blue ở tên sản phẩm, SKU ghi Kem; Bolero nhiều màu nhưng SKU ghi Xám nhạt. Hai đèn có màu chữ không có ảnh để duyệt. Không suy màu từ nền, gỗ/chân ghế/vật thể khác, hoặc lấy màu chung cho mọi sản phẩm.

## Danh sách trước → dự kiến sau

Mọi tên và SKU giữ nguyên. Trừ dòng Flow Green, cột màu bên dưới là các nhóm **chưa có HEX → cần chủ dự án xác minh**. Dry-run hiện làm thay đổi **0** Product. `SP000003` Đèn để bàn góc tư không có thuộc tính màu, không cần điền.

| Mã | Sản phẩm | Nhóm màu |
|---|---|---|
| NX-3119984 | Sofa Penny 3 Chỗ | Xám nhạt |
| NX-3119982 | Sofa Cabo 3 Chỗ | Nâu tự nhiên, Xám nhạt |
| NX-3120099 | Sofa 3 Chỗ Flow Beige | Kem |
| NX-3114624 | Sofa Coastal Góc Phải 2M9 | Kem |
| NX-3119980 | Sofa Combo 3 Chỗ | Kem |
| NX-3120275 | Sofa Loveseats Vintage Mansion | Kem |
| NX-3113198 | Sofa Penny 3 Chỗ 2M4 | Nâu tự nhiên, Xám nhạt |
| NX-3102657 | Sofa Elegance 3 Chỗ 2M2 | Nâu tự nhiên, Xám nhạt |
| NX-373906 | Sofa Bridge 3 Chỗ 2M1 | Xám nhạt |
| NX-3120104 | Armchair Flow Green | Xám nhạt: `#C7C7C7` → giữ nguyên |
| NX-3119640 | Armchair Xoay Bolero Vải Nhiều Màu | Xám nhạt |
| NX-386824 | Armchair Maxine | Xám nhạt |
| NX-3113321 | Armchair Oriental | Xám nhạt |
| NX-3117793 | Armchair Dream | Nâu tự nhiên, Xám nhạt, xanh lá |
| NX-3120300 | Bàn Ăn Victoria II 1M8 | Xám nhạt |
| NX-3113661 | Bàn Ăn Orientale Walnut 8 Chỗ | Nâu tự nhiên, Xám nhạt |
| NX-3114446 | Bàn Ăn Napoli 8 Chỗ | Xám nhạt |
| NX-3113341 | Bàn Ăn Mây Mới 8 Chỗ | Kem |
| NX-3120102 | Ghế Ăn Flow 1 | Nâu tự nhiên, Xám nhạt |
| NX-3115492 | Ghế Ăn Arco Chân Gỗ | Nâu tự nhiên, Xám nhạt |
| NX-3104687 | Ghế Ăn Urban Desire | Xám nhạt |
| NX-3111430 | Giường Leman 1M8 | Kem |
| NX-3117654 | Giường Pop 1M8 | Kem |
| NX-3116800 | Giường Maxine 1M8 | Xám nhạt |
| NX-3120286 | Tủ Tivi Victoria II | Nâu tự nhiên, Xám nhạt |
| NX-382953 | Tủ Tivi Brem | Kem |
| NX-386677 | Tủ Tv Bridge Gỗ Sồi 1M8 | Nâu tự nhiên, Xám nhạt |
| NX-394330 | Bàn Nước Thin | Kem |
| NX-363459 | Bàn Nước Iron | Kem |
| NX-373373 | Bàn Nước Tròn Opal Mặt Đá Tròn Ø900 | Nâu tự nhiên, Xám nhạt |
| SP000001 | đèn bàn học | đỏ |
| SP000002 | đèn bàn học 21A | đỏ3 |

Báo cáo JSON chi tiết ngoài Git: `%LOCALAPPDATA%\Temp\opencode\catalog-color-017-dry-run-20261210.json` (SHA-256 `b812df0a7123d5b42777c1aab8975e729450ffd6ffb145324539714f003d32f0`).

## Bước cần duyệt

Xác nhận cung cấp ảnh/mẫu gắn đúng SKU để lập đề xuất HEX, hoặc cho phép để các dòng chưa có căn cứ hiển thị **chưa xác định màu** hoặc dùng ảnh riêng đã xác minh khi bỏ palette. Không suy định từ quyền chạy dry-run rằng được phép ghi hoặc bỏ fallback. Kết quả này chỉ áp dụng `furniture_dev` local.
