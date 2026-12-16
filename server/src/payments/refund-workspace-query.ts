import { Types } from 'mongoose';
import CustomerReturnRequest from '../models/CustomerReturnRequest.js';
import RefundCase from '../models/RefundCase.js';
import ReturnRefundObligation from '../models/ReturnRefundObligation.js';
import Order from '../models/Order.js';
import User from '../models/User.js';
import { orderInvalid } from '../orders/order-errors.js';
import { orderNotFound } from '../orders/order-errors.js';
import { clampAdminPaymentPage } from './payment-search.js';
import { diacriticInsensitiveRegex, parseDateRange } from '../search-query.js';

const REQUEST_STATUSES = [
  'SUBMITTED',
  'REVIEWING',
  'WAITING_RETURN',
  'INSPECTING',
  'REFUND_PENDING',
  'COMPLETED',
  'REJECTED',
];
const CASE_STATUSES = ['PENDING_REVIEW', 'PARTIALLY_REFUNDED', 'REFUNDED'];
const OBLIGATION_STATUSES = ['PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED'];
const STATUSES = [...REQUEST_STATUSES, ...CASE_STATUSES, ...OBLIGATION_STATUSES];

export async function listAdminRefundWorkspace(query: Record<string, unknown> = {}) {
  const pageRaw = query.page ?? '1';
  const limitRaw = query.limit ?? '10';
  const q = query.q ?? '';
  const status = query.status ?? '';
  const kind = query.kind ?? '';
  if (
    typeof pageRaw !== 'string' ||
    !/^[1-9]\d{0,5}$/.test(pageRaw) ||
    typeof limitRaw !== 'string' ||
    !['10', '20', '50'].includes(limitRaw) ||
    typeof q !== 'string' ||
    q.trim().length > 80 ||
    typeof status !== 'string' ||
    (status && !STATUSES.includes(status)) ||
    typeof kind !== 'string' ||
    (kind && !['RETURN', 'CASE'].includes(kind))
  ) {
    throw orderInvalid('Bộ lọc hồ sơ không hợp lệ.');
  }
  const createdAt = parseDateRange(query.from, query.to, orderInvalid);
  const pageSize = Number(limitRaw);
  const orderIds = new Set<string>();
  const customerIds = new Set<string>();
  if (q.trim()) {
    const regex = diacriticInsensitiveRegex(q.trim());
    const [orders, customers] = await Promise.all([
      Order.find({ orderCode: regex }).select('_id').lean().exec(),
      User.find({ role: 'CUSTOMER', displayName: regex }).select('_id').lean().exec(),
    ]);
    orders.forEach((order) => orderIds.add(String(order._id)));
    customers.forEach((customer) => customerIds.add(String(customer._id)));
    if (customerIds.size) {
      const customerOrders = await Order.find({ customerId: { $in: [...customerIds] } })
        .select('_id')
        .lean()
        .exec();
      customerOrders.forEach((order) => orderIds.add(String(order._id)));
    }
  }
  const common: Record<string, unknown> = {};
  if (createdAt) common.createdAt = createdAt;
  const requestFilter: Record<string, unknown> = { ...common };
  const caseFilter: Record<string, unknown> = { ...common };
  const obligationFilter: Record<string, unknown> = { ...common };
  if (status) {
    requestFilter.status = REQUEST_STATUSES.includes(status) ? status : { $in: [] };
    caseFilter.status = CASE_STATUSES.includes(status) ? status : { $in: [] };
    obligationFilter.status = OBLIGATION_STATUSES.includes(status) ? status : { $in: [] };
  }
  if (q.trim()) {
    const requestIds = Types.ObjectId.isValid(q.trim()) ? [new Types.ObjectId(q.trim())] : [];
    const orderObjectIds = [...orderIds].map((id) => new Types.ObjectId(id));
    const identityOrOrder = [
      { orderId: { $in: orderObjectIds } },
      ...(requestIds.length ? [{ _id: { $in: requestIds } }] : []),
    ];
    requestFilter.$or = identityOrOrder;
    caseFilter.$or = identityOrOrder;
    obligationFilter.$or = identityOrOrder;
  }
  if (kind === 'CASE') {
    requestFilter._id = { $in: [] };
    obligationFilter._id = { $in: [] };
  } else if (kind === 'RETURN') {
    caseFilter._id = { $in: [] };
  }

  const orphanPipeline = [
    { $match: obligationFilter },
    {
      $lookup: {
        from: CustomerReturnRequest.collection.name,
        localField: 'requestId',
        foreignField: '_id',
        as: 'matchedRequest',
      },
    },
    { $match: { matchedRequest: { $eq: [] } } },
  ];
  const [requestCount, caseCount, orphanCountRows] = await Promise.all([
    CustomerReturnRequest.countDocuments(requestFilter).exec(),
    RefundCase.countDocuments(caseFilter).exec(),
    ReturnRefundObligation.aggregate([...orphanPipeline, { $count: 'count' }]).exec(),
  ]);
  const totalItems = requestCount + caseCount + Number(orphanCountRows[0]?.count ?? 0);
  const page = clampAdminPaymentPage(Number(pageRaw), totalItems, pageSize);
  const candidateLimit = pageSize * page;
  const [requests, cases, unlinkedObligations] = await Promise.all([
    CustomerReturnRequest.find(requestFilter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(candidateLimit)
      .lean()
      .exec(),
    RefundCase.find(caseFilter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(candidateLimit)
      .setOptions({ useBigInt64: true })
      .lean()
      .exec(),
    ReturnRefundObligation.aggregate([
      ...orphanPipeline,
      { $sort: { createdAt: -1, _id: -1 } },
      { $limit: candidateLimit },
    ])
      .option({ useBigInt64: true })
      .exec(),
  ]);
  const linkedObligations = await ReturnRefundObligation.find({
    requestId: { $in: requests.map((request) => request._id) },
  })
    .setOptions({ useBigInt64: true })
    .lean()
    .exec();
  const obligationByRequest = new Map(
    linkedObligations.map((obligation) => [String(obligation.requestId), obligation]),
  );
  const [requestOrders, caseOrders, orphanOrders] = await Promise.all([
    Order.find({ _id: { $in: requests.map((request) => request.orderId) } })
      .select('_id orderCode status customerId demoOnly')
      .lean()
      .exec(),
    Order.find({ _id: { $in: cases.map((item) => item.orderId) } })
      .select('_id orderCode status customerId demoOnly')
      .lean()
      .exec(),
    Order.find({ _id: { $in: unlinkedObligations.map((item) => item.orderId) } })
      .select('_id orderCode status customerId demoOnly')
      .lean()
      .exec(),
  ]);
  const allOrders = [...requestOrders, ...caseOrders, ...orphanOrders];
  const customerUsers = await User.find({
    _id: { $in: allOrders.map((order) => order.customerId) },
    role: 'CUSTOMER',
  })
    .select('_id displayName')
    .lean()
    .exec();
  const orderById = new Map(allOrders.map((order) => [String(order._id), order]));
  const customerById = new Map(customerUsers.map((user) => [String(user._id), user.displayName]));
  const rows = [
    ...requests.map((request) => {
      const order = orderById.get(String(request.orderId));
      const obligation = obligationByRequest.get(String(request._id));
      return {
        kind: 'RETURN',
        id: String(request._id),
        requestId: String(request._id),
        obligationId: obligation ? String(obligation._id) : null,
        status: request.status,
        reason: request.reason ?? request.type,
        createdAt: request.createdAt?.toISOString?.() ?? null,
        customerName: customerById.get(String(request.customerId)) ?? null,
        order: order ? { id: String(order._id), orderCode: order.orderCode, status: order.status } : null,
        demoOnly: order?.demoOnly === true,
        targetAmountVnd:
          obligation && typeof obligation.targetAmountVnd === 'bigint'
            ? String(obligation.targetAmountVnd)
            : null,
        amountRefundedVnd:
          obligation && typeof obligation.amountRefundedVnd === 'bigint'
            ? String(obligation.amountRefundedVnd)
            : null,
        remainingAmountVnd:
          obligation &&
          typeof obligation.targetAmountVnd === 'bigint' &&
          typeof obligation.amountRefundedVnd === 'bigint' &&
          obligation.amountRefundedVnd <= obligation.targetAmountVnd
            ? String(obligation.targetAmountVnd - obligation.amountRefundedVnd)
            : null,
      };
    }),
    ...cases.map((item) => {
      const order = orderById.get(String(item.orderId));
      return {
        kind: 'CASE',
        id: String(item._id),
        requestId: null,
        obligationId: null,
        status: item.status,
        reason: item.reason,
        createdAt: item.createdAt?.toISOString?.() ?? null,
        customerName: order ? (customerById.get(String(order.customerId)) ?? null) : null,
        order: order ? { id: String(order._id), orderCode: order.orderCode, status: order.status } : null,
        demoOnly: item.demoOnly === true || order?.demoOnly === true,
        targetAmountVnd: typeof item.targetAmountVnd === 'bigint' ? String(item.targetAmountVnd) : null,
        amountRefundedVnd: typeof item.amountRefundedVnd === 'bigint' ? String(item.amountRefundedVnd) : null,
        remainingAmountVnd:
          typeof item.targetAmountVnd === 'bigint' &&
          typeof item.amountRefundedVnd === 'bigint' &&
          item.amountRefundedVnd <= item.targetAmountVnd
            ? String(item.targetAmountVnd - item.amountRefundedVnd)
            : null,
      };
    }),
    ...unlinkedObligations.map((item) => {
      const order = orderById.get(String(item.orderId));
      return {
        kind: 'UNLINKED_RETURN_OBLIGATION',
        id: String(item._id),
        requestId: null,
        obligationId: String(item._id),
        status: item.status,
        reason: 'Không tìm thấy yêu cầu trả hàng được liên kết',
        createdAt: item.createdAt?.toISOString?.() ?? null,
        customerName: order ? (customerById.get(String(order.customerId)) ?? null) : null,
        order: order ? { id: String(order._id), orderCode: order.orderCode, status: order.status } : null,
        demoOnly: order?.demoOnly === true,
        targetAmountVnd: typeof item.targetAmountVnd === 'bigint' ? String(item.targetAmountVnd) : null,
        amountRefundedVnd: typeof item.amountRefundedVnd === 'bigint' ? String(item.amountRefundedVnd) : null,
        remainingAmountVnd:
          typeof item.targetAmountVnd === 'bigint' &&
          typeof item.amountRefundedVnd === 'bigint' &&
          item.amountRefundedVnd <= item.targetAmountVnd
            ? String(item.targetAmountVnd - item.amountRefundedVnd)
            : null,
      };
    }),
  ].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '') || b.id.localeCompare(a.id));

  return {
    records: rows.slice((page - 1) * pageSize, page * pageSize),
    page,
    limit: pageSize,
    totalItems,
    totalPages: Math.ceil(totalItems / pageSize),
  };
}

export async function getAdminUnlinkedRefundObligation(id: string) {
  if (!Types.ObjectId.isValid(id)) throw orderNotFound();
  const obligation = await ReturnRefundObligation.findById(id)
    .setOptions({ useBigInt64: true })
    .lean()
    .exec();
  if (!obligation || (await CustomerReturnRequest.exists({ _id: obligation.requestId })))
    throw orderNotFound();
  const order = await Order.findById(obligation.orderId)
    .select('_id orderCode status customerId demoOnly')
    .lean()
    .exec();
  const customer = order ? await User.findById(order.customerId).select('displayName').lean().exec() : null;
  return {
    id: String(obligation._id),
    requestId: String(obligation.requestId),
    status: obligation.status,
    targetAmountVnd:
      typeof obligation.targetAmountVnd === 'bigint' ? String(obligation.targetAmountVnd) : null,
    amountRefundedVnd:
      typeof obligation.amountRefundedVnd === 'bigint' ? String(obligation.amountRefundedVnd) : null,
    createdAt: obligation.createdAt?.toISOString?.() ?? null,
    workflowStages: [
      { state: 'missing' },
      { state: 'missing' },
      { state: 'missing' },
      { state: obligation.status === 'REFUNDED' ? 'complete' : 'pending' },
    ],
    demoOnly: order?.demoOnly === true,
    order: order ? { id: String(order._id), orderCode: order.orderCode, status: order.status } : null,
    customerName: customer?.displayName ?? null,
  };
}
