import { createApp } from './app.js';
import { config } from './config.js';
import { closeDatabaseConnection, startDatabaseConnection } from './database.js';
import { initializeAuthIndexes } from './auth/readiness.js';
import { closeSessionStore, initializeSession } from './auth/session.js';
import { initializeCatalogReadiness } from './catalog/readiness.js';
import { initializeInventoryReadiness } from './inventory/readiness.js';
import { initializeCartReadiness } from './cart/readiness.js';

const app = createApp(config.clientOrigin);
let shuttingDown = false;

const server = app.listen(config.port, () => {
  console.log(`Backend API listening at http://localhost:${config.port}`);
  void startDatabaseConnection().then((connected) => {
    if (!connected) return;
    void initializeCatalogReadiness().then((catalog) => {
      if (!catalog.indexesReady) {
        console.error('Catalog unavailable: MongoDB catalog indexes could not be initialized.');
      } else if (!catalog.transactionsSupported) {
        console.warn('Catalog transaction-required writes disabled: MongoDB topology does not support transactions.');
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
    });
    void initializeAuthIndexes().then((indexesReady) => {
      if (!indexesReady) {
        console.error('Auth unavailable: MongoDB account indexes could not be initialized.');
        return;
      }
      void initializeSession().then(async (sessionReady) => {
          if (!sessionReady) {
            console.error(config.sessionConfigurationReady
              ? 'Auth unavailable: MongoDB session store could not be initialized.'
              : 'Auth unavailable: run npm run setup:auth --workspace=server to configure distinct session secrets.');
          }
        });
      });
  });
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
  console.log('Received shutdown signal; closing backend resources.');

  server.close((error) => {
    void closeSessionStore().then(() => closeDatabaseConnection()).then(() => {
      if (error) {
        console.error('Backend HTTP listener did not close cleanly.');
        process.exitCode = 1;
      }
    });
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
