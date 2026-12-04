# Contract – Product Detail Commerce API/UI (Feature 014)

## Public catalog detail

`GET /api/catalog/products/:slug` giữ nguyên envelope cũ `{ product, ...enrichment }` và bổ sung (không thay field cũ):

```ts
{
  product: {
    id: string;
    name: string;
    productCode: string;
    slug: string;
    categoryId: string;
    businessStatus: 'ACTIVE' | 'DISCONTINUED';
    description: string;
    images: Array<{ url: string; altText: string }>;
    startingPriceVnd: string | null;
    hasPriceRange: boolean;
    variants: CatalogVariant[];
    availability: 'AVAILABLE' | 'OUT_OF_STOCK' | 'STOCK_NOT_CONFIRMED';
    shortDescription: string;
    highlights: string[];
    specifications: Array<{ label: string; value: string }>;
  };
  reviewSummary: {
    count: number;
    average: number | null;
    distribution: Record<'1' | '2' | '3' | '4' | '5', number>;
  };
  relatedProducts: CatalogProductSummary[];
  bestSellers: Array<{
    productId: string;
    name: string;
    slug: string;
    startingPriceVnd: string | null;
    soldQuantity: string;
    imageUrl: string | null;
  }>;
}
```

Client chuẩn hoá hai dạng enrichment (nằm trong `product` hoặc nằm cạnh `product`) bằng cùng một guard chặt, rồi mới đưa vào UI. Không field nào ở trên được suy từ dữ liệu giả. `shortDescription`/`highlights`/`specifications` rỗng khi ADMIN chưa nhập; related/best sellers rỗng khi không có nguồn. `soldQuantity` là chuỗi số nguyên để tránh tràn JSON. `bestSellers` trả tối đa 12 sản phẩm, vẫn sắp theo số đã bán thật; đây chỉ là giới hạn payload cho carousel, không tạo thứ hạng giả. Bundle/gợi ý mua kèm không còn trong contract.

## Public reviews

`GET /api/catalog/products/:slug/reviews?rating=1..5&page=1&limit=5|10|20`

```ts
{
  items: Array<{
    id: string;
    rating: number;
    title: string;
    content: string;
    createdAt: string;
    reviewerLabel: 'Khách hàng đã mua';
    reviewerName: string;
    variantAttributes: Record<string, string>;
  }>;
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  summary: {
    count: number;
    average: number | null;
    distribution: Record<'1' | '2' | '3' | '4' | '5', number>;
  };
}
```

Chỉ review `APPROVED`. `reviewerName` là `displayName` của CUSTOMER do backend đọc tại thời điểm trả; `reviewerLabel` cố định “Khách hàng đã mua” cho nhãn xác thực. Không trả `customerId`, `orderId`, `orderItemId`, email hay `idempotencyKey`; tài khoản không còn tồn tại trả “Khách hàng”.

## CUSTOMER reviews

- `GET /api/customer/reviews/eligibility?productId=…` → các dòng đơn đủ điều kiện của chính CUSTOMER; mỗi item gồm `orderId`, `orderItemId`, `productId`, `productName`, `sku`, `orderedQuantity`, `reviewedQuantity`, `remainingReviews`, `variantAttributes`. Dòng đã dùng hết số lượt không còn trong danh sách.
- `GET /api/customer/reviews?productId=…` → review của chính CUSTOMER.
- `POST /api/customer/reviews` → `{ orderItemId, rating, title?, content, idempotencyKey }`. UI chọn `title` từ danh sách gợi ý cố định hoặc “Không có tiêu đề”; backend vẫn nhận chuỗi và kiểm độ dài để tương thích review cũ.
- `PATCH /api/customer/reviews/:id` → `{ expectedVersion, rating, title?, content }`.

Guest 401, STAFF 403, thiếu CSRF 403. Số review của một dòng không được vượt `quantity` đã mua; vượt hoặc dòng đã bị chặn 409; replay đúng key/payload trả bản ghi cũ.

## ADMIN moderation

- `GET /api/admin/reviews?status=&q=&page=&limit=` → `{ items, page, pageSize, totalItems, totalPages }`; item gồm `id`, `productId`, `productName`, `rating`, `title`, `content`, `status`, `reviewerLabel`, `reviewerName`, `version`, `submittedAt`, `reviewedAt?`, `rejectionReason?`, `sku?`. `q` khớp tiêu đề, nội dung, tên sản phẩm hoặc SKU.
- `PATCH /api/admin/reviews/:id/review` → `{ expectedVersion, decision: 'APPROVE'|'REJECT', reason?, idempotencyKey }`.

ADMIN-only, CSRF bắt buộc; `REJECT` cần lý do; CAS `version` và replay idempotencyKey.

## Storefront UI contract

- Thứ tự section: mua → chi tiết/specs/policy → reviews → related → best sellers → advanced purchase features. Không còn bundles hay dãy recently viewed trên trang chi tiết; `/recently-viewed` là trang riêng.
- Bộ chọn biến thể giữ nguyên: không reset, mọi option theo thứ tự catalog, toggle theo từng group, disable chỉ giá trị mà mọi variant liên quan inactive, incomplete selection chặn mua.
- Giá/SKU/tình trạng trên desktop và mobile cùng một state; `addItem(variantId, quantity, trigger)` là điểm thêm giỏ duy nhất.
- Guest action CUSTOMER-only dùng `LoginRequiredDialog`; không `window.alert`; shared `FormMessage`/Toast cho lỗi/phản hồi.
- SEO cập nhật theo sản phẩm và review summary thật; không inject `aggregateRating` khi `count === 0`.
- “Sản phẩm bán chạy” dùng `ProductCarousel`: mỗi trang là một grid full-width (`4/3/2/1` cột theo breakpoint), Next/Previous cuộn đúng một trang và ẩn ở đầu/cuối. Không render slide trống, không lặp cuối; mobile vuốt ngang trong viewport có scrollbar ẩn. Card giữ nguyên component/giá/link/yêu thích hiện có; best seller dùng `BestSellerItem` thật từ detail endpoint, không fetch/gán dữ liệu giả.
