# Đề xuất giá vốn tồn cũ — furniture_dev (đã duyệt và apply 28/11/2026)

Ngày lập: 2026-11-28. Đọc từ `furniture_dev` qua loopback `rs0`, **không ghi dữ liệu**.

## Tóm tắt

- SKU cần giá: 65 (đúng bằng preflight; không giả định số cũ).
- Có nguồn giá nhập có căn cứ trong DB/manifest: 0.
- Ước tính 70% giá bán hiện tại: 65.
- Giá bán thiếu/0/không hợp lệ, không đề xuất: 0.
- Tổng tồn hiện tại: 512 đơn vị; tổng giá trị đề xuất: 10.407.266.533 VND.
- `inventorycostbalances`/`costvaluationdeclarations`/`inventorycostevents` đều rỗng; không có dòng phiếu nhập nào có `unitCostVnd`. Do đó **không có SKU REAL** trong bảng này.

70% là giả định phục vụ đồ án, **không phải giá mua đã xác minh**. Bản ghi này là trạng thái trước khi duyệt: khi đó không ghi DB, không đổi `onHand`/`reserved`, không tạo phiếu mua.

## Hồ sơ duyệt và apply (cập nhật 28/11/2026)

- Chủ dự án phê duyệt bảng và hash `91e0d6acc1e648b29ed3c8cbf56b807008c5a18503710ec3810e0d9cae7f79fb`; snapshot ngoài Git tại `C:\Users\huynh\AppData\Local\Webselling\Feature012\Proposal-2026-11-28\feature012-cost-proposal.json`, kèm `approval-manifest.json` (`approvedAtUtc=2026-11-28T15:42:46.9791890Z`, target `furniture_dev` development, `credentialsStored=false`).
- Backup full DB trước apply tại `C:\Users\huynh\AppData\Local\Webselling\Backups\furniture_dev-before-cost-estimated-apply-2026-11-28T15-43-00Z`: 93 file + manifest SHA-256, recompute **93/93 khớp**; BSON readback 46 collection khớp số document live.
- Dry-run: `rows=65`, `staleRows=[]`, `applied=[]`, hash khớp. Apply: **65/65 dòng, 0 skip/lỗi**, ghi dưới dạng `costSource=ESTIMATED`, `sourceNote=ESTIMATED_70_PERCENT_OF_CURRENT_PRICE`, `includesPricedReceipts=false`, actor ADMIN active; tổng 512 đơn vị/10.407.266.533 VND. Readback và replay (không ghi trùng), UI “Ước tính”, và thao tác xuất đơn concurrent sau apply được ghi chi tiết tại `docs/STATUS.md` mục đầu.
- Bảng dưới đây là **snapshot đề xuất tại thời điểm lập**, không tự cập nhật theo tồn hiện tại sau khi có nghiệp vụ giao hàng; không coi 65 SKU là `GROUNDED`.

## Bảng đề xuất

| SKU | Sản phẩm | Tồn hiện tại | Giá bán (VND) | Đơn giá vốn đề xuất (VND) | Tổng giá trị tồn đề xuất (VND) | Nguồn | Trạng thái |
|---|---|---:|---:|---:|---:|---|---|
| NX-3102657-01 | Sofa Elegance 3 Chỗ 2M2 (Vải Xanh A3+So) | 12 | 63.854.000 | 44.697.800 | 536.373.600 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3102657-03 | Sofa Elegance 3 Chỗ 2M2 (Vải Xanh A3+So) | 7 | 63.854.000 | 44.697.800 | 312.884.600 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3104687-01 | Ghế Ăn Urban Desire | 9 | 12.264.000 | 8.584.800 | 77.263.200 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3104687-02 | Ghế Ăn Urban Desire | 7 | 12.264.000 | 8.584.800 | 60.093.600 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3111430-01 | Giường Leman 1M8 Vải Vact7464 | 8 | 23.555.000 | 16.488.500 | 131.908.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3111430-02 | Giường Leman 1M8 Vải Vact7464 | 10 | 23.555.000 | 16.488.500 | 164.885.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3113198-01 | Sofa Penny 3 Chỗ 2M4 (Vải Light Grey Mb2032-21) | 11 | 22.865.000 | 16.005.500 | 176.060.500 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3113198-02 | Sofa Penny 3 Chỗ 2M4 (Vải Light Grey Mb2032-21) | 10 | 22.865.000 | 16.005.500 | 160.055.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3113198-03 | Sofa Penny 3 Chỗ 2M4 (Vải Light Grey Mb2032-21) | 11 | 22.865.000 | 16.005.500 | 176.060.500 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3113321-01 | Armchair Oriental (Màu Cream Vact 10389) | 12 | 13.515.000 | 9.460.500 | 113.526.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3113321-02 | Armchair Oriental (Màu Cream Vact 10389) | 5 | 13.515.000 | 9.460.500 | 47.302.500 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3113341-01 | Bàn Ăn Mây Mới 8 Chỗ 2,2M | 11 | 16.915.000 | 11.840.500 | 130.245.500 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3113341-02 | Bàn Ăn Mây Mới 8 Chỗ 2,2M | 2 | 16.915.000 | 11.840.500 | 23.681.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3113661-01 | Bàn Ăn Orientale Walnut 8 Chỗ 2,3M | 13 | 67.150.000 | 47.005.000 | 611.065.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3113661-02 | Bàn Ăn Orientale Walnut 8 Chỗ 2,3M | 8 | 67.150.000 | 47.005.000 | 376.040.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3113661-03 | Bàn Ăn Orientale Walnut 8 Chỗ 2,3M | 8 | 67.150.000 | 47.005.000 | 376.040.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3114446-01 | Bàn Ăn Napoli 8 Chỗ 2,3M | 2 | 45.900.000 | 32.130.000 | 64.260.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3114446-02 | Bàn Ăn Napoli 8 Chỗ 2,3M | 11 | 45.900.000 | 32.130.000 | 353.430.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3114624-01 | Sofa Coastal Góc Phải 2M9 (Màu Powder Blue Vact7502) | 7 | 35.920.000 | 25.144.000 | 176.008.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3115492-01 | Ghế Ăn Arco Chân Gỗ | 11 | 3.960.000 | 2.772.000 | 30.492.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3115492-02 | Ghế Ăn Arco Chân Gỗ | 7 | 3.960.000 | 2.772.000 | 19.404.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3115492-03 | Ghế Ăn Arco Chân Gỗ | 9 | 3.960.000 | 2.772.000 | 24.948.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3116800-01 | Giường Maxine 1M8 | 9 | 33.270.000 | 23.289.000 | 209.601.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3116800-02 | Giường Maxine 1M8 | 2 | 33.270.000 | 23.289.000 | 46.578.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3117654-01 | Giường Pop 1M8 Vải Madeira Cement | 10 | 22.040.501 | 15.428.351 | 154.283.510 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3117654-02 | Giường Pop 1M8 Vải Madeira Cement | 9 | 22.040.501 | 15.428.351 | 138.855.159 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3117793-01 | Armchair Dream (Màu Velvet Red) | 11 | 19.530.000 | 13.671.000 | 150.381.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3117793-02 | Armchair Dream (Màu Velvet Red) | 11 | 19.530.000 | 13.671.000 | 150.381.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3117793-03 | Armchair Dream (Màu Velvet Red) | 10 | 19.530.000 | 13.671.000 | 136.710.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3119640-02 | Armchair Xoay Bolero Vải Nhiều Màu | 5 | 18.000.000 | 12.600.000 | 63.000.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3119980-01 | Sofa Combo 3 Chỗ | 2 | 21.165.000 | 14.815.500 | 29.631.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3119980-02 | Sofa Combo 3 Chỗ | 6 | 21.165.000 | 14.815.500 | 88.893.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3119982-01 | Sofa Cabo 3 Chỗ | 7 | 35.200.000 | 24.640.000 | 172.480.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3119982-02 | Sofa Cabo 3 Chỗ | 7 | 35.200.000 | 24.640.000 | 172.480.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3119982-03 | Sofa Cabo 3 Chỗ | 2 | 35.200.000 | 24.640.000 | 49.280.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3119984-01 | Sofa Penny 3 Chỗ | 9 | 23.715.001 | 16.600.501 | 149.404.509 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3120099-01 | Sofa 3 Chỗ Flow Beige | 8 | 22.015.001 | 15.410.501 | 123.284.008 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3120099-02 | Sofa 3 Chỗ Flow Beige | 10 | 22.015.001 | 15.410.501 | 154.105.010 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3120102-01 | Ghế Ăn Flow 1 | 10 | 5.015.000 | 3.510.500 | 35.105.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3120102-02 | Ghế Ăn Flow 1 | 5 | 5.015.000 | 3.510.500 | 17.552.500 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3120102-03 | Ghế Ăn Flow 1 | 6 | 5.015.000 | 3.510.500 | 21.063.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3120104-01 | Armchair Flow Green | 11 | 11.815.001 | 8.270.501 | 90.975.511 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3120104-02 | Armchair Flow Green | 7 | 11.815.001 | 8.270.501 | 57.893.507 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3120275-01 | Sofa Loveseats Vintage Mansion | 12 | 41.650.000 | 29.155.000 | 349.860.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3120275-02 | Sofa Loveseats Vintage Mansion | 8 | 41.650.000 | 29.155.000 | 233.240.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3120286-01 | Tủ Tivi Victoria II | 2 | 31.025.000 | 21.717.500 | 43.435.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3120286-02 | Tủ Tivi Victoria II | 2 | 31.025.000 | 21.717.500 | 43.435.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3120286-03 | Tủ Tivi Victoria II | 10 | 31.025.000 | 21.717.500 | 217.175.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3120300-01 | Bàn Ăn Victoria II 1M8 | 7 | 29.325.000 | 20.527.500 | 143.692.500 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-3120300-02 | Bàn Ăn Victoria II 1M8 | 5 | 29.325.000 | 20.527.500 | 102.637.500 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-363459-01 | Bàn Nước Iron | 8 | 4.224.000 | 2.956.800 | 23.654.400 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-363459-02 | Bàn Nước Iron | 6 | 4.224.000 | 2.956.800 | 17.740.800 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-373373-01 | Bàn Nước Tròn Opal Mặt Đá Tròn Ø900 | 9 | 7.185.000 | 5.029.500 | 45.265.500 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-373373-02 | Bàn Nước Tròn Opal Mặt Đá Tròn Ø900 | 7 | 7.185.000 | 5.029.500 | 35.206.500 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-373906-01 | Sofa Bridge 3 Chỗ 2M1 (Da Black S2+Na) | 10 | 119.900.001 | 83.930.001 | 839.300.010 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-373906-02 | Sofa Bridge 3 Chỗ 2M1 (Da Black S2+Na) | 9 | 119.900.001 | 83.930.001 | 755.370.009 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-382953-02 | Tủ Tivi Brem | 2 | 7.929.000 | 5.550.300 | 11.100.600 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-386677-01 | Tủ Tv Bridge Gỗ Sồi 1M8 Màu Tự Nhiên | 12 | 50.320.000 | 35.224.000 | 422.688.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-386677-02 | Tủ Tv Bridge Gỗ Sồi 1M8 Màu Tự Nhiên | 5 | 50.320.000 | 35.224.000 | 176.120.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-386677-03 | Tủ Tv Bridge Gỗ Sồi 1M8 Màu Tự Nhiên | 6 | 50.320.000 | 35.224.000 | 211.344.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-386824-01 | Armchair Maxine (Màu Light Beige) | 2 | 15.330.000 | 10.731.000 | 21.462.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-386824-02 | Armchair Maxine (Màu Light Beige) | 7 | 15.330.000 | 10.731.000 | 75.117.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-394330-01 | Bàn Nước Thin | 7 | 26.920.000 | 18.844.000 | 131.908.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| NX-394330-02 | Bàn Nước Thin | 8 | 26.920.000 | 18.844.000 | 150.752.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |
| SP000001-V001 | đèn bàn học | 20 | 200.000 | 140.000 | 2.800.000 | ESTIMATED_70_PERCENT_OF_CURRENT_PRICE | ESTIMATED |

## Điều kiện áp dụng sau khi duyệt

- Snapshot JSON ngoài Git: `%LOCALAPPDATA%\Temp\opencode\feature012-cost-proposal.json`, SHA-256 `91e0d6acc1e648b29ed3c8cbf56b807008c5a18503710ec3810e0d9cae7f79fb`. Dry-run đã chạy: `rows=65`, `staleRows=[]`.
- Kiểm tra lại tồn, `reserved`, `openingStatus`, giá bán và trạng thái `INCOMPLETE` của từng SKU tại thời điểm apply; nếu khác snapshot này thì lập bảng mới. CLI dừng nếu có bất kỳ dòng stale.
- Chỉ apply sau khi chủ dự án phê duyệt **hash bảng này**, đặt `COST_PROPOSAL_APPROVED_SHA256` và `COST_PROPOSAL_ADMIN_ID` (ADMIN active). Lệnh: `npm run cost:proposal:apply -- <proposal.json>` với `NODE_ENV=development`, `FEATURE_012_COST_STOCK_DEV=YES`, `COST_APPLY_MONGODB_URI` loopback `rs0/furniture_dev`. Không dùng `_test` để giả development.
- Apply qua `declareCurrentCost(..., costSource:'ESTIMATED')`: transaction, CAS version, idempotency key `legacy-estimate:<hash>:<SKU>:<onHand>:<unitCost>`, audit `sourceNote=ESTIMATED_70_PERCENT_OF_CURRENT_PRICE` trên declaration/event, xác nhận riêng `confirmEstimatedCost`, **không** gắn `includesPricedReceipts`. Replay cùng hash/key trả kết quả cũ; payload khác bị từ chối.
- Không cộng thêm tồn, không tạo phiếu mua, không tính lại lợi nhuận lịch sử, không đổi scope đơn/giao dịch (từ 29/11 chỉ `REAL`/`UNCLASSIFIED`). Mọi dòng vẫn mang nhãn `ESTIMATED` trong cost balance/event/snapshot/BusinessEvent; báo cáo tách `costSourceLineCounts`, `costProvenanceNote` và `inventoryValueEstimatedVnd`.
- Chưa apply. Nếu apply xong mới phát hiện sai, không reset DB; dùng chứng từ bù có phê duyệt riêng. Không migration các dữ liệu cũ khác.
