import mongoose from 'mongoose';
import AdministrativeLocality from '../models/AdministrativeLocality.js';
import InventoryReservation from '../models/InventoryReservation.js';
import LocalityCatalogVersion from '../models/LocalityCatalogVersion.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import PaymentAttempt from '../models/PaymentAttempt.js';
import PaymentEvent from '../models/PaymentEvent.js';
import PaymentReconciliation from '../models/PaymentReconciliation.js';
import RefundCase from '../models/RefundCase.js';
import RefundAttempt from '../models/RefundAttempt.js';
import CustomerReturnRequest from '../models/CustomerReturnRequest.js';
import ReturnEvidence from '../models/ReturnEvidence.js';
import ReturnRefundObligation from '../models/ReturnRefundObligation.js';
import RefundEvidence from '../models/RefundEvidence.js';
import FailedDeliveryReturn from '../models/FailedDeliveryReturn.js';
import DeliveryLossBatch from '../models/DeliveryLossBatch.js';
import ShippingConfigFence from '../models/ShippingConfigFence.js';
import ShippingGroup from '../models/ShippingGroup.js';
import ShippingRate from '../models/ShippingRate.js';
import CustomerFirstOrderVoucherBenefit from '../models/CustomerFirstOrderVoucherBenefit.js';
import Voucher from '../models/Voucher.js';
import VoucherCodeRegistry from '../models/VoucherCodeRegistry.js';
import VoucherCustomerUsage from '../models/VoucherCustomerUsage.js';
import VoucherUsage from '../models/VoucherUsage.js';
import { orderUnavailable, transactionUnavailable } from './order-errors.js';

const requiredReplicaSetName = 'rs0';

export interface OrderReadiness {
  indexesReady: boolean;
  transactionsSupported: boolean;
  replicaSetName?: string;
  isWritablePrimary?: boolean;
}

let state: OrderReadiness = {
  indexesReady: false,
  transactionsSupported: false,
  replicaSetName: undefined,
  isWritablePrimary: false,
};
let initialization: Promise<OrderReadiness> | undefined;

async function initialize(): Promise<OrderReadiness> {
  const database = mongoose.connection.db;
  if (mongoose.connection.readyState !== 1 || !database) {
    state = {
      indexesReady: false,
      transactionsSupported: false,
      replicaSetName: undefined,
      isWritablePrimary: false,
    };
    return state;
  }

  try {
    await Promise.all([
      Order.init(),
      InventoryReservation.init(),
      Payment.init(),
      PaymentAttempt.init(),
      PaymentEvent.init(),
      PaymentReconciliation.init(),
      RefundCase.init(),
      RefundAttempt.init(),
      CustomerReturnRequest.init(),
      ReturnEvidence.init(),
      ReturnRefundObligation.init(),
      RefundEvidence.init(),
      FailedDeliveryReturn.init(),
      DeliveryLossBatch.init(),
      ShippingRate.init(),
      ShippingGroup.init(),
      LocalityCatalogVersion.init(),
      AdministrativeLocality.init(),
      ShippingConfigFence.init(),
      Voucher.init(),
      VoucherCodeRegistry.init(),
      VoucherCustomerUsage.init(),
      VoucherUsage.init(),
      CustomerFirstOrderVoucherBenefit.init(),
    ]);
    state = {
      indexesReady: true,
      transactionsSupported: false,
      replicaSetName: undefined,
      isWritablePrimary: false,
    };
  } catch {
    state = {
      indexesReady: false,
      transactionsSupported: false,
      replicaSetName: undefined,
      isWritablePrimary: false,
    };
    return state;
  }

  try {
    const hello = await database.admin().command({ hello: 1 });
    const replicaSetName = typeof hello.setName === 'string' ? hello.setName : undefined;
    const isWritablePrimary = hello.isWritablePrimary === true;
    state = {
      indexesReady: true,
      transactionsSupported: replicaSetName === requiredReplicaSetName && isWritablePrimary,
      replicaSetName,
      isWritablePrimary,
    };
  } catch {
    state = {
      indexesReady: true,
      transactionsSupported: false,
      replicaSetName: undefined,
      isWritablePrimary: false,
    };
  }
  return state;
}

export function initializeOrderReadiness(): Promise<OrderReadiness> {
  if (initialization) return initialization;
  initialization = initialize().finally(() => {
    initialization = undefined;
  });
  return initialization;
}

export function getOrderReadiness(): OrderReadiness {
  return state;
}

export function assertOrderTransactionReady(readiness: OrderReadiness = state): void {
  if (!readiness.indexesReady) {
    throw orderUnavailable('Chỉ mục đơn hàng chưa sẵn sàng.');
  }
  if (
    !readiness.transactionsSupported ||
    readiness.replicaSetName !== requiredReplicaSetName ||
    readiness.isWritablePrimary !== true
  ) {
    throw transactionUnavailable();
  }
}

export function orderWriteUnavailable(requiresTransaction = true): boolean {
  if (!state.indexesReady) return true;
  return (
    requiresTransaction &&
    (!state.transactionsSupported ||
      state.replicaSetName !== requiredReplicaSetName ||
      state.isWritablePrimary !== true)
  );
}

export function resetOrderReadinessForTests(): void {
  state = {
    indexesReady: false,
    transactionsSupported: false,
    replicaSetName: undefined,
    isWritablePrimary: false,
  };
  initialization = undefined;
}
