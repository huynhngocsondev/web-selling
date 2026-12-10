import mongoose from 'mongoose';
import { initializeOrderReadiness, assertOrderTransactionReady } from '../orders/readiness.js';
import {
  downloadDecision19ProvinceCataloguePdf,
  importDecision19ProvinceCataloguePdf,
  type LocalityMigrationReview,
} from '../shipping/locality-import.js';

async function main(): Promise<void> {
  const uri = process.env.LOCALITY_IMPORT_MONGODB_URI?.trim();
  const adminId = process.env.LOCALITY_IMPORT_ADMIN_ID?.trim();
  if (!uri || !adminId) {
    throw new Error(
      'Set LOCALITY_IMPORT_MONGODB_URI and LOCALITY_IMPORT_ADMIN_ID explicitly; the importer never falls back to MONGODB_URI.',
    );
  }

  let databaseName: string;
  try {
    const parsed = new URL(uri);
    if ((parsed.protocol !== 'mongodb:' && parsed.protocol !== 'mongodb+srv:') || !parsed.hostname)
      throw new Error();
    databaseName = decodeURIComponent(parsed.pathname.replace(/^\//u, ''));
  } catch {
    throw new Error('LOCALITY_IMPORT_MONGODB_URI is invalid.');
  }
  if (!databaseName) throw new Error('LOCALITY_IMPORT_MONGODB_URI must name an explicit database.');
  if (databaseName.endsWith('_test')) {
    const guardedTarget = process.env.AUTH_TEST_DATABASE?.trim();
    if (
      !/^webselling_auth_checkout_[a-z0-9_-]+_test$/u.test(databaseName) ||
      guardedTarget !== databaseName
    ) {
      throw new Error('A checkout _test import requires an exact matching AUTH_TEST_DATABASE guard.');
    }
  }

  let migrationReview: LocalityMigrationReview | undefined;
  const migrationReviewJson = process.env.LOCALITY_IMPORT_MIGRATION_REVIEW_JSON?.trim();
  if (migrationReviewJson) {
    try {
      migrationReview = JSON.parse(migrationReviewJson) as LocalityMigrationReview;
    } catch {
      throw new Error('LOCALITY_IMPORT_MIGRATION_REVIEW_JSON is invalid JSON.');
    }
  }

  try {
    await mongoose.connect(uri);
    const readiness = await initializeOrderReadiness();
    assertOrderTransactionReady(readiness);
    const source = await downloadDecision19ProvinceCataloguePdf();
    const result = await importDecision19ProvinceCataloguePdf(source.bytes, adminId, {
      migrationReview,
      downloadedAt: source.downloadedAt,
    });
    console.log(
      JSON.stringify({
        outcome: result.idempotent ? 'already-current' : 'activated',
        database: databaseName,
        sourceDocumentId: result.sourceDocumentId,
        sourceVersion: result.sourceVersion,
        localBytesSha256: result.checksumSha256,
        localityCount: result.localityCount,
        downloadedAt: source.downloadedAt.toISOString(),
      }),
    );
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Locality catalogue import failed.');
  process.exitCode = 1;
});
