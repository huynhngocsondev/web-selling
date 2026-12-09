# UI localization contract — Feature 015

1. **Language**: `vi` mặc định; chỉ `vi`/`en` được lưu. `html.lang` bằng ngôn ngữ đang hiển thị. Nút đổi ở mọi shell render nhãn/ngôn ngữ và dùng được bằng bàn phím.
2. **Key resolution**: `resources.vi[namespace]` và `resources.en[namespace]` cùng tập key; component lấy `t` trong render/hook, không giữ text cố định ở module scope. Không hiển thị `namespace:key` cho người dùng.
3. **Business data**: với `code=PAID`, label có thể đổi nhưng `code`, amount, deadline, URI và payload không đổi. Không dịch `productName`, `category.name`, `sku`, `review.title`, address hoặc free text.
4. **Errors**: client-generated validation/status có key; backend error chỉ translate theo `code` được biết rõ, còn lại hiển thị nguyên message; không dùng regex/chuỗi nội dung để đoán nghĩa.
5. **A11y**: label liên kết field/error, `aria-label`, `title`, live status và dialog focus/escape cùng ngôn ngữ; mobile 360px không tràn vì English dài hơn.
6. **Routes**: cùng URL/permission/navigation theo `client/src/App.tsx`; locale không đi trong URL hoặc API. Refresh/Back/logout không reset lựa chọn đã lưu.
