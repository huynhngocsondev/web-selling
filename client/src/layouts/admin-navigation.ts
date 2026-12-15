import {
  Boxes,
  ChartNoAxesColumn,
  CircleDollarSign,
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  MessageSquare,
  PackageCheck,
  PackageMinus,
  PackageSearch,
  RefreshCw,
  Tags,
  Truck,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';

export interface AdminNavItem {
  to: string;
  labelKey: string;
  icon: LucideIcon;
  descriptionKey: string;
  end?: boolean;
}

export const adminOverview: AdminNavItem = {
  to: '/admin',
  labelKey: 'overview',
  icon: LayoutDashboard,
  end: true,
  descriptionKey: 'overviewDesc',
};

export const adminCategories: AdminNavItem = {
  to: '/admin/catalog/categories',
  labelKey: 'categories',
  icon: Tags,
  descriptionKey: 'categoriesDesc',
};

export const adminProducts: AdminNavItem = {
  to: '/admin/catalog/products',
  labelKey: 'products',
  icon: PackageSearch,
  descriptionKey: 'productsDesc',
};

export const adminReviews: AdminNavItem = {
  to: '/admin/reviews',
  labelKey: 'reviews',
  icon: MessageSquare,
  descriptionKey: 'reviewsDesc',
};

export const adminInventory: AdminNavItem = {
  to: '/admin/inventory',
  labelKey: 'inventory',
  icon: Boxes,
  descriptionKey: 'inventoryDesc',
};

export function isInventoryNavActive(pathname: string): boolean {
  return pathname === adminInventory.to || pathname.startsWith(`${adminInventory.to}/`);
}

export const adminInventoryChildren: AdminNavItem[] = [
  { to: '/admin/inventory/returns', labelKey: 'returns', icon: PackageCheck, descriptionKey: 'returnsDesc' },
  {
    to: '/admin/inventory/in-transit',
    labelKey: 'inTransit',
    icon: PackageMinus,
    descriptionKey: 'inTransitDesc',
  },
  { to: '/admin/inventory/costs', labelKey: 'costs', icon: CircleDollarSign, descriptionKey: 'costsDesc' },
];

export const adminSections: AdminNavItem[] = [
  adminCategories,
  adminProducts,
  adminReviews,
  adminInventory,
  ...adminInventoryChildren,
  {
    to: '/admin/reports/business',
    labelKey: 'report',
    icon: ChartNoAxesColumn,
    descriptionKey: 'reportDesc',
  },
  { to: '/admin/shipping', labelKey: 'shipping', icon: Truck, descriptionKey: 'shippingDesc' },
  { to: '/admin/vouchers', labelKey: 'vouchers', icon: Tags, descriptionKey: 'vouchersDesc' },
  { to: '/admin/orders', labelKey: 'orders', icon: ClipboardList, descriptionKey: 'ordersDesc' },
  { to: '/admin/payments', labelKey: 'payments', icon: CreditCard, descriptionKey: 'paymentsDesc' },
  { to: '/admin/refunds', labelKey: 'refunds', icon: RefreshCw, descriptionKey: 'refundsDesc' },
  { to: '/admin/accounts', labelKey: 'accounts', icon: UsersRound, descriptionKey: 'accountsDesc' },
];

export const adminNavigation: AdminNavItem[] = [adminOverview, ...adminSections];
