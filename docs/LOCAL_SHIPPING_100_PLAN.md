# Khu vực giao hàng và Nhóm vận chuyển local — 12/12/2026

## Phạm vi được chủ dự án yêu cầu

Trước khi tạo đơn/đánh giá cho catalog 100 mẫu, cấu hình **Khu vực giao hàng** và **Nhóm vận chuyển** trên `furniture_dev` local. Không tạo đơn, payment, biên nhận tiền, giao hàng hoặc đánh giá trong lượt này. Dữ liệu phí phục vụ trình bày đồ án, không phải biểu phí giao hàng đã kiểm chứng của doanh nghiệp; thông tin nguồn phải được giữ trong tài liệu và marker nội bộ, không ghi tuyên bố hàng/tiền thật.

## Phương án

1. Backup toàn DB ngoài Git, SHA-256 và `mongorestore --dryRun`. Preflight loopback `rs0`/`furniture_dev`, 100 Product/234 SKU, 8 User, chưa có order/payment/review và chưa có locality/group/rate; không dùng script seed cũ dựa trên 70 SKU/6 User.
2. Import **34 tỉnh/thành** từ PDF Phụ lục I Quyết định 19/2025/QĐ-TTg qua `shipping/locality-import.ts` với checksum đã đối chiếu trong dự án; không tự chế mã/tên hoặc đồng bộ Atlas. Phường/xã dùng catalogue community hiện có tại checkout, không nhân bản vào DB.
3. Ba nhóm theo quyết định local trước đó: Hàng nhỏ gọn **5.000**, Nội thất tiêu chuẩn **15.000**, Nội thất cồng kềnh **30.000 VND/đơn vị**. 34 phí nền theo phân bổ local đã được chủ dự án chấp thuận trước đây: Hà Nội/TP.HCM **10.000**; Hải Phòng/Huế/Đà Nẵng/Cần Thơ **20.000**; 28 tỉnh còn lại **30.000 VND/đơn**. Gắn `demoOnly` **nội bộ** để lưu vết xuất xứ; không dùng chữ này trong tên/mô tả giao diện.
4. Gán nhóm cho 234 SKU theo danh mục lá; danh mục mới không có ánh xạ chắc chắn phải dừng để rà, không đoán từ tên sản phẩm. Ghi bằng mutation có transaction/fence để checkout không trộn cấu hình cũ/mới; lệnh apply cần cờ, plan SHA và backup SHA, từ chối replay mù.
5. Readback 34 locality/34 rate/3 group/234 assignment, phí quote do backend tính; role ADMIN ghi cấu hình, CUSTOMER/STAFF không ghi; 100 Product/SKU/tồn/User không đổi, 0 order/payment/review. Chạy test shipping/checkout liên quan. Browser admin nếu phiên local hoạt động.

**Lượt kế tiếp** (cần thiết kế riêng): chủ dự án muốn ít nhất sáu bình luận cho mỗi Product. Review hiện chỉ từ order `COMPLETED` đã giao, không chấp nhận `demoOnly`/`LOCAL_SIMULATOR`; COD ghi đã giao/thu sẽ phát sinh payment, xuất kho, doanh thu và cost ledger. Không tự ghi trạng thái/đánh giá đó như sự kiện thực tế chỉ để mở khóa UI; thống nhất phương án dữ liệu trình bày có provenance trước khi tạo đơn/đánh giá.

**Kết quả:** Đã nhập 34 tỉnh/thành từ PDF có SHA-256 `e3f35e068dfe69b22ea0b305c2c665a23a7a32cce35f7c9b478fd838b013d1a9`, apply 34 rate/3 nhóm/234 gán bằng transaction sau backup. SHA plan `b9fd20c9fa6da1ad694b8ec527ae417cf9844933838e474313ba2ead2487440d`; backup và readback theo `docs/STATUS.md`. Chưa tạo đơn/đánh giá hoặc thử checkout browser.
