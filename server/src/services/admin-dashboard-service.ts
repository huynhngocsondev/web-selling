import { Types } from 'mongoose';
import Order from '../models/Order.js';
import User from '../models/User.js';
import { inventoryInvalid } from '../inventory/inventory-errors.js';

export interface AdminDashboardKpi {
  label: string;
  value: string;
  change: string;
  positive: boolean;
}

export interface AdminDashboardRevenuePoint {
  label: string;
  current: number;
  previous: number;
}

export interface AdminDashboardOrderStatus {
  label: string;
  value: number;
  color: string;
}

export interface AdminDashboardRecentOrder {
  id: string;
  customer: string;
  total: string;
  status: string;
  time: string;
}

export interface AdminDashboardBestSeller {
  rank: number;
  name: string;
  sold: number;
  progress: number;
}

export interface AdminDashboardData {
  kpis: AdminDashboardKpi[];
  revenue: AdminDashboardRevenuePoint[];
  orderStatus: AdminDashboardOrderStatus[];
  recentOrders: AdminDashboardRecentOrder[];
  bestSellers: AdminDashboardBestSeller[];
  totalOrders: number;
}

function dateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function parseDay(value: unknown, label: string): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw inventoryInvalid(`${label} không hợp lệ.`);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) throw inventoryInvalid(`${label} không hợp lệ.`);
  return date;
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function dayDiff(start: Date, end: Date): number {
  return Math.max(1, Math.round((end.getTime() - start.getTime()) / 86_400_000));
}

function percentChange(current: number, previous: number): { change: string; positive: boolean } {
  if (previous <= 0) return { change: current > 0 ? '+100%' : '0%', positive: current >= 0 };
  const delta = ((current - previous) / previous) * 100;
  return { change: `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%`, positive: delta >= 0 };
}

function summarizeOrders(orders: { status: string; totalVnd: bigint; items: { quantity: bigint }[] }[]) {
  const totalOrders = orders.length;
  const revenue = orders
    .filter((order) => order.status === 'COMPLETED')
    .reduce((sum, order) => sum + BigInt(order.totalVnd), 0n);
  const productsSold = orders
    .filter((order) => order.status === 'COMPLETED')
    .reduce(
      (sum, order) =>
        sum + (order.items ?? []).reduce((lineSum: bigint, item) => lineSum + BigInt(item.quantity), 0n),
      0n,
    );
  return { totalOrders, revenue, productsSold };
}

export async function readAdminDashboard(query: Record<string, unknown>): Promise<AdminDashboardData> {
  const from = parseDay(query.from ?? new Date().toISOString().slice(0, 10), 'Ngày bắt đầu');
  const to = parseDay(query.to ?? from.toISOString().slice(0, 10), 'Ngày kết thúc');
  if (to < from) throw inventoryInvalid('Khoảng ngày báo cáo không hợp lệ.');
  const end = addDays(to, 1);
  const length = dayDiff(from, end);
  const prevStart = addDays(from, -length);
  const prevEnd = from;

  const currentOrders = await Order.find({ createdAt: { $gte: from, $lt: end } })
    .lean()
    .exec();
  const previousOrders = await Order.find({ createdAt: { $gte: prevStart, $lt: prevEnd } })
    .lean()
    .exec();

  const current = summarizeOrders(currentOrders);
  const previous = summarizeOrders(previousOrders);

  const newCustomers = await User.countDocuments({
    role: 'CUSTOMER',
    createdAt: { $gte: from, $lt: end },
  }).exec();
  const previousCustomers = await User.countDocuments({
    role: 'CUSTOMER',
    createdAt: { $gte: prevStart, $lt: prevEnd },
  }).exec();

  const statusColors: Record<string, string> = {
    PENDING_PAYMENT: '#94a3b8',
    CONFIRMED: '#3b82f6',
    PROCESSING: '#8b5cf6',
    SHIPPING: '#f59e0b',
    COMPLETED: '#22c55e',
    CANCELLED: '#ef4444',
    EXPIRED: '#64748b',
  };
  const statusCounts = new Map<string, number>();
  for (const order of currentOrders)
    statusCounts.set(order.status, (statusCounts.get(order.status) ?? 0) + 1);
  const orderStatus = [...statusCounts.entries()].map(([label, value]) => ({
    label,
    value,
    color: statusColors[label] ?? '#64748b',
  }));

  const currentByDay = new Map<string, bigint>();
  const previousByDay = new Map<string, bigint>();
  for (const order of currentOrders) {
    if (order.status !== 'COMPLETED') continue;
    const key = dateOnly(order.createdAt);
    currentByDay.set(key, (currentByDay.get(key) ?? 0n) + BigInt(order.totalVnd));
  }
  for (const order of previousOrders) {
    if (order.status !== 'COMPLETED') continue;
    const key = dateOnly(order.createdAt);
    previousByDay.set(key, (previousByDay.get(key) ?? 0n) + BigInt(order.totalVnd));
  }
  const revenue: AdminDashboardRevenuePoint[] = [];
  for (let i = 0; i < length; i += 1) {
    const currentDay = addDays(from, i);
    const previousDay = addDays(prevStart, i);
    const currentKey = dateOnly(currentDay);
    const previousKey = dateOnly(previousDay);
    revenue.push({
      label: currentKey.slice(5),
      current: Number(currentByDay.get(currentKey) ?? 0n) / 1000000,
      previous: Number(previousByDay.get(previousKey) ?? 0n) / 1000000,
    });
  }

  const recentOrderDocs = await Order.find({}).sort({ createdAt: -1 }).limit(5).lean().exec();
  const customerIds = [...new Set(recentOrderDocs.map((order) => String(order.customerId)))];
  const customers = await User.find({ _id: { $in: customerIds.map((id) => new Types.ObjectId(id)) } })
    .lean()
    .exec();
  const customerMap = new Map(customers.map((user) => [String(user._id), user.displayName]));
  const recentOrders: AdminDashboardRecentOrder[] = recentOrderDocs.map((order) => ({
    id: order.orderCode,
    customer: customerMap.get(String(order.customerId)) ?? 'Khách hàng',
    total: `${BigInt(order.totalVnd).toLocaleString('vi-VN')} ₫`,
    status: order.status,
    time: new Date(order.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
  }));

  const soldByProduct = new Map<string, number>();
  for (const order of currentOrders) {
    if (order.status !== 'COMPLETED') continue;
    for (const item of order.items ?? []) {
      const key = item.productName || item.sku;
      soldByProduct.set(key, (soldByProduct.get(key) ?? 0) + Number(item.quantity));
    }
  }
  const sortedProducts = [...soldByProduct.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const maxSold = sortedProducts[0]?.[1] ?? 1;
  const bestSellers: AdminDashboardBestSeller[] = sortedProducts.map(([name, sold], index) => ({
    rank: index + 1,
    name,
    sold,
    progress: Math.round((sold / maxSold) * 100),
  }));

  const orderChange = percentChange(current.totalOrders, previous.totalOrders);
  const revenueChange = percentChange(Number(current.revenue), Number(previous.revenue));
  const customerChange = percentChange(newCustomers, previousCustomers);
  const productChange = percentChange(Number(current.productsSold), Number(previous.productsSold));

  return {
    kpis: [
      {
        label: 'Tổng đơn hàng',
        value: current.totalOrders.toLocaleString('vi-VN'),
        change: orderChange.change,
        positive: orderChange.positive,
      },
      {
        label: 'Doanh thu',
        value: `${current.revenue.toLocaleString('vi-VN')} ₫`,
        change: revenueChange.change,
        positive: revenueChange.positive,
      },
      {
        label: 'Khách hàng mới',
        value: newCustomers.toLocaleString('vi-VN'),
        change: customerChange.change,
        positive: customerChange.positive,
      },
      {
        label: 'Sản phẩm bán ra',
        value: current.productsSold.toLocaleString('vi-VN'),
        change: productChange.change,
        positive: productChange.positive,
      },
    ],
    revenue,
    orderStatus,
    recentOrders,
    bestSellers,
    totalOrders: current.totalOrders,
  };
}
