# Mô hình và bất biến

| Bản ghi | Thay đổi | Bất biến |
|---|---|---|
| Product | `colorSamples` tùy chọn, mảng `{value, hex}` | Một tên màu đã trim có tối đa một mẫu trên sản phẩm. Tên khác được trùng HEX. |
| Variant | Không thêm trường lưu trữ; DTO có thể có `colorHex` | `attributes.color` là tên; SKU, tổ hợp, giá, tồn, ảnh không phụ thuộc HEX. |
| Cart, Order, InventoryBalance | Không đổi | Tiếp tục liên kết Variant ID, không copy hoặc tra cứu theo màu hiển thị. |

Luồng: `draft → validate → transaction lưu SKU + mẫu → đọc DTO → buildVariantGroups → CardOptions`. Hủy draft hoặc transaction thất bại không ghi mẫu. Product chưa có mảng tương đương chưa thiết lập màu; rollback và hành vi đổi tên xem `contracts/variant-color.md`.
