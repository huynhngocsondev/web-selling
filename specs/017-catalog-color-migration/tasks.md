# Tasks 017

- [x] T001 (FR-01) Rà Product/SKU, mẫu HEX, tài liệu nguồn, ảnh, seed và fixture. Xem [báo cáo](review.md).
- [x] T002 (FR-01/02) Làm CLI audit, dry-run, apply/backup/rollback và phát hiện thay đổi cạnh tranh.
- [x] T003 (FR-02) Kiểm CLI trên replica set `_test`; đối chiếu catalog/Cart/Order và rà picker liên quan. Đối chiếu cutover thực tế thuộc T004/T005.
- [x] T003a (FR-04) Tạo báo cáo HTML offline cho 33 sản phẩm/73 SKU; tách ảnh, demo, ADMIN và phương án họa tiết; kiểm trùng tổ hợp và liên kết giỏ/đơn chỉ đọc. Bản đề xuất cũ giữ local.
- [x] T004 (FR-02) Theo chỉ dẫn cuối, dry-run và đồng bộ 41 mẫu hiện hành trên 30 Product local sau backup và diễn tập `_test`; replay 0, readback khớp. Không dùng báo cáo đổi tên/ảnh.
- [x] T005 (FR-03) Bỏ JSON và fallback tên/CSS; fixture seed bảo toàn 40 SKU đã có. Smoke Card/Quick View/Detail và Picker đạt; 43 nhóm có kết quả giống trước/sau trên catalog local. Không rollout production.
