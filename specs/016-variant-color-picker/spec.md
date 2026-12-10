# 016 — Bộ chọn màu trong form biến thể SKU

Nguồn: yêu cầu chủ dự án 10/12/2026, R-02. ADMIN lưu sản phẩm trước, rồi thêm/sửa từng SKU như hiện tại.

## Clarifications
- Chỉ dẫn cuối ưu tiên: một picker cạnh một giá trị màu của biến thể đang sửa, không trình tạo tổ hợp, không ba dòng mẫu hay trang mới. Tên màu là giá trị thuộc tính hiện hành; cùng sản phẩm và đúng tên dùng chung HEX, hai tên trùng HEX không gộp.
- Tùy chọn: để trống vẫn lưu; không có màu mặc định ngầm. Hỗ trợ nhập/chọn #RRGGBB, xóa hoặc hủy. Không dùng HEX trong định danh SKU.

## User stories và nghiệm thu
1. P1 ADMIN nhập tên và HEX mới, lưu, tải lại và sửa được; nhập sai hoặc thiếu tên thì không ghi. Ngoài nhóm màu không hiện picker.
2. P1 SKU thứ hai cùng màu và khác size nhận lại HEX. Sửa/xóa mẫu trong một lần lưu cập nhật hiển thị cho cả nhóm; hủy không ghi. Product/SKU ID, tồn, giá không đổi vì HEX.
3. P1 Khách xem cùng một mẫu trên Card/Quick View/Detail; khi thiếu metadata vẫn áp dụng fallback cũ, tooltip tên, 4+N, geometry và hành trình mua không đổi.

`resolveSwatch` dùng mã `colorHex` hợp lệ từ `Product.colorSamples` trước. Khi thiếu hoặc sai mã, giữ luồng cũ: HEX/CSS ghi trực tiếp hoặc tra tên trong `color-palette.json`, rồi ảnh SKU, mẫu ghép hoặc vòng rỗng. JSON là bảng tra tên duy nhất, chỉ phục vụ hiển thị; không dùng làm nguồn biến thể hoặc điền mặc định cho form ADMIN.

## Quyết định nghiệm thu — 10/12/2026

Chủ dự án xác nhận nghiệm thu cả ba user story trong phạm vi Color Picker. Giữ `Product.colorSamples`: mỗi tên màu trong một sản phẩm dùng chung một mẫu. Khi hai ADMIN sửa cùng tên màu, transaction commit sau cùng quyết định HEX (**last-write-wins**); hai lần ghi khác tên không ghi đè mẫu của nhau.

T1–T3 và phần kiểm chứng picker đã hoàn thành. T4 toàn site vẫn mở. Ba smoke E2E đã lỗi trên cả baseline `ea66303` và working tree được theo dõi riêng, không đổi tiêu chí pass: xem [tasks](tasks.md) và [nhật ký đối chứng](../../docs/STATUS.md).
