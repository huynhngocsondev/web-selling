import { createApp } from './app.js';
import { config } from './config.js';
import { closeDatabaseConnection, startDatabaseConnection } from './database.js';

const app = createApp(config.clientOrigin);
let shuttingDown = false;

const server = app.listen(config.port, () => {
  console.log(`Backend API listening at http://localhost:${config.port}`);
  startDatabaseConnection();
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
    void closeDatabaseConnection().then(() => {
      if (error) {
        console.error('Backend HTTP listener did not close cleanly.');
        process.exitCode = 1;
      }
    });
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
