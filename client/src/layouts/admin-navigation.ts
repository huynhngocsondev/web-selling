import { Boxes, ChartNoAxesColumn, CircleDollarSign, ClipboardList, CreditCard, LayoutDashboard, MessageSquare, PackageCheck, PackageMinus, PackageSearch, RefreshCw, Tags, Truck, UsersRound, type LucideIcon } from 'lucide-react';

export interface AdminNavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  description: string;
  end?: boolean;
}

export const adminOverview: AdminNavItem = {
  to: '/admin', label: 'Tổng quan', icon: LayoutDashboard, end: true,
  description: 'Chọn một khu vực để tiếp tục công việc.',
};

export const adminCategories: AdminNavItem = {
  to: '/admin/catalog/categories', label: 'Danh mục', icon: Tags,
  description: 'Sắp xếp các nhóm sản phẩm đang có trên cửa hàng.',
};

export const adminProducts: AdminNavItem = {
  to: '/admin/catalog/products', label: 'Sản phẩm', icon: PackageSearch,
  description: 'Tìm sản phẩm, chỉnh thông tin và quản lý biến thể.',
};

export const adminReviews: AdminNavItem = {
  to: '/admin/reviews', label: 'Đánh giá', icon: MessageSquare,
  description: 'Xem đánh giá từ đơn đã giao và duyệt nội dung trước khi hiển thị.',
};

export const adminSections: AdminNavItem[] = [
  adminCategories,
  adminProducts,
  adminReviews,
  { to: '/admin/inventory', label: 'Kho', icon: Boxes, description: 'Tra cứu tồn theo SKU, lập phiếu và xem lịch sử kho.' },
  { to: '/admin/inventory/returns', label: 'Hàng trả', icon: PackageCheck, description: 'Ghi nhận hàng trả thực nhận và phân loại theo khả năng bán lại.' },
  { to: '/admin/inventory/in-transit', label: 'Hàng đang đối chiếu', icon: PackageMinus, description: 'Xem hàng đã xuất đang giao hoặc chờ đối chiếu kết quả giao.' },
  { to: '/admin/inventory/costs', label: 'Giá vốn', icon: CircleDollarSign, description: 'Xem tồn thiếu giá và khai báo giá vốn có căn cứ cho ADMIN.' },
  { to: '/admin/reports/business', label: 'Báo cáo kinh doanh', icon: ChartNoAxesColumn, description: 'Doanh thu, giá vốn, lãi gộp và giá trị tồn theo kỳ.' },
  { to: '/admin/shipping', label: 'Vận chuyển', icon: Truck, description: 'Quản lý khu vực giao hàng và nhóm vận chuyển.' },
  { to: '/admin/vouchers', label: 'Voucher', icon: Tags, description: 'Tạo và quản lý mã giảm giá cho khách hàng.' },
  { to: '/admin/orders', label: 'Đơn hàng', icon: ClipboardList, description: 'Theo dõi đơn hàng và các bước xử lý.' },
  { to: '/admin/payments', label: 'Thanh toán', icon: CreditCard, description: 'Tra cứu thanh toán và các khoản cần đối soát.' },
  { to: '/admin/refunds', label: 'Hoàn tiền', icon: RefreshCw, description: 'Theo dõi hồ sơ hoàn tiền và tiến độ xử lý.' },
  { to: '/admin/accounts', label: 'Tài khoản', icon: UsersRound, description: 'Tạo nhân viên và quản lý tài khoản hiện có.' },
];

export const adminNavigation: AdminNavItem[] = [adminOverview, ...adminSections];
