import { createApp } from './app.js';
import { config } from './config.js';
import { closeDatabaseConnection, startDatabaseConnection } from './database.js';
import { initializeAuthIndexes } from './auth/readiness.js';
import { closeSessionStore, initializeSession } from './auth/session.js';
import { initializeCatalogReadiness } from './catalog/readiness.js';
import { initializeInventoryReadiness } from './inventory/readiness.js';
import { initializeCartReadiness } from './cart/readiness.js';
import { initializeOrderReadiness } from './orders/readiness.js';
import { initializeShippingReadiness } from './shipping/readiness.js';
import { startOrderExpiryWorker, stopOrderExpiryWorker } from './orders/order-expiry-worker.js';
import { createReceiptSettlementProcessor } from './payments/payment-event-service.js';
import { startPaymentRecoveryWorker, stopPaymentRecoveryWorker } from './payments/payment-recovery-worker.js';
import { connectWithRetry } from './database-retry.js';
import { cleanupExpiredReturnEvidence } from './orders/return-evidence-service.js';
import { cleanupExpiredRefundEvidence } from './payments/refund-evidence-service.js';
import { cleanupExpiredProductImages } from './catalog/product-image-service.js';
import { startMomoRecoveryWorker, stopMomoRecoveryWorker } from './payments/providers/momo-recovery.js';

const app = createApp(config.clientOrigin);
export default app;
let shuttingDown = false;
let evidenceCleanupTimer: NodeJS.Timeout | undefined;
let productImageCleanupTimer: NodeJS.Timeout | undefined;
const shutdownController = new AbortController();

async function initializeDatabaseBackedServices(): Promise<void> {
  if (!config.mongoUri) {
    console.error('Database unavailable: configure a valid MONGODB_URI and restart the backend.');
    return;
  }

  const connected = await connectWithRetry(startDatabaseConnection, {
    signal: shutdownController.signal,
    onRetry: (attempt, delayMs) => {
      console.warn(`MongoDB is unavailable; retry ${attempt} scheduled in ${Math.ceil(delayMs / 1_000)}s.`);
    },
  });
  if (!connected || shuttingDown) return;

  void initializeCatalogReadiness().then((catalog) => {
    if (!catalog.indexesReady) {
      console.error('Catalog unavailable: MongoDB catalog indexes could not be initialized.');
    } else if (!catalog.transactionsSupported) {
      console.warn('Catalog transaction-required writes disabled: MongoDB topology does not support transactions.');
    }
    if (catalog.indexesReady && process.env.PRODUCT_IMAGE_UPLOAD_DIR?.trim()) {
      const cleanup = () => { void cleanupExpiredProductImages().catch(() => console.warn('Product image cleanup unavailable.')); };
      cleanup();
      productImageCleanupTimer = setInterval(cleanup, 6 * 60 * 60 * 1000);
      productImageCleanupTimer.unref();
    }
    void initializeInventoryReadiness().then((inventory) => {
      if (!inventory.indexesReady) {
        console.error('Inventory unavailable: MongoDB inventory indexes or balances could not be initialized.');
      } else if (!inventory.transactionsSupported) {
        console.warn('Inventory writes disabled: MongoDB topology does not support transactions.');
      } else {
        console.log('Inventory readiness ready; transaction-required writes enabled.');
      }
    });
    void initializeCartReadiness().then((cart) => {
      if (!cart.indexesReady) {
        console.error('Cart unavailable: MongoDB cart indexes could not be initialized.');
      } else if (!cart.transactionsSupported) {
        console.warn('Cart merge disabled: MongoDB topology does not support transactions.');
      } else {
        console.log('Cart readiness ready; transactional merge enabled.');
      }
    });
    void initializeOrderReadiness().then((order) => {
      if (!order.indexesReady) {
        console.error('Order services unavailable: MongoDB order indexes could not be initialized.');
      } else if (!order.transactionsSupported) {
        console.warn('Order writes disabled: MongoDB must be a writable rs0 primary.');
      } else {
        console.log('Order readiness ready; transaction-required writes enabled.');
        if (!shuttingDown) {
          if (process.env.RETURN_UPLOAD_DIR?.trim() || process.env.REFUND_EVIDENCE_UPLOAD_DIR?.trim()) {
            const cleanup = () => {
              if (process.env.RETURN_UPLOAD_DIR?.trim()) void cleanupExpiredReturnEvidence().catch(() => console.warn('Return evidence cleanup unavailable.'));
              if (process.env.REFUND_EVIDENCE_UPLOAD_DIR?.trim()) void cleanupExpiredRefundEvidence().catch(() => console.warn('Refund evidence cleanup unavailable.'));
            };
            cleanup(); evidenceCleanupTimer = setInterval(cleanup, 6 * 60 * 60 * 1000); evidenceCleanupTimer.unref();
          }
          startOrderExpiryWorker();
          startMomoRecoveryWorker();
          startPaymentRecoveryWorker({
            processor: createReceiptSettlementProcessor({ configuredAccountScope: null }),
          });
        }
      }
    });
    void initializeShippingReadiness().then((shipping) => {
      if (!shipping.indexesReady) {
        console.error('Shipping configuration unavailable: MongoDB indexes could not be initialized.');
      } else if (!shipping.localityCatalogAvailable) {
        console.warn('Shipping locality selection unavailable: no verified current catalogue is installed.');
      }
    });
  });

  void initializeAuthIndexes().then((indexesReady) => {
    if (!indexesReady) {
      console.error('Auth unavailable: MongoDB account indexes could not be initialized.');
      return;
    }
    void initializeSession().then((sessionReady) => {
      if (!sessionReady) {
        console.error(config.sessionConfigurationReady
          ? 'Auth unavailable: MongoDB session store could not be initialized.'
          : 'Auth unavailable: run npm run setup:auth --workspace=server to configure distinct session secrets.');
      }
    });
  });
}

if (process.env.VERCEL) {
  // Vercel serverless: export app for the runtime and initialize DB/services on cold start.
  void initializeDatabaseBackedServices();
} else {
  const server = app.listen(config.port, () => {
    console.log(`Backend API listening at http://localhost:${config.port}`);
    void initializeDatabaseBackedServices();
  });

  server.on('error', (error: NodeJS.ErrnoException) => {
    console.error(`Backend HTTP listener failed (${error.code ?? 'UNKNOWN'}).`);
    process.exitCode = 1;
  });

  function shutdown(): void {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;
    shutdownController.abort();
    stopOrderExpiryWorker();
    if (evidenceCleanupTimer) clearInterval(evidenceCleanupTimer);
    if (productImageCleanupTimer) clearInterval(productImageCleanupTimer);
    console.log('Received shutdown signal; closing backend resources.');

    void Promise.all([stopPaymentRecoveryWorker(), stopMomoRecoveryWorker()]).then(() => {
      server.close((error) => {
        void closeSessionStore().then(() => closeDatabaseConnection()).then(() => {
          if (error) {
            console.error('Backend HTTP listener did not close cleanly.');
            process.exitCode = 1;
          }
        });
      });
    });
  }

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
