import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import test from 'node:test';
import mongoose from 'mongoose';
import AdministrativeLocality from '../../src/models/AdministrativeLocality.js';
import LocalityCatalogVersion from '../../src/models/LocalityCatalogVersion.js';
import ShippingRate from '../../src/models/ShippingRate.js';
import {
  downloadDecision19ProvinceCataloguePdf,
  importDecision19ProvinceCataloguePdf,
} from '../../src/shipping/locality-import.js';
import { createCheckoutUser, startCheckoutApiTest, stopCheckoutApiTest } from '../helpers/checkout-api.js';
import { seedTestOnlyShippingFixture } from '../helpers/checkout-fixtures.js';

const runOfficialSourceImport = process.env.RUN_OFFICIAL_LOCALITY_IMPORT_TEST === '1';

test(
  'official Decision 19 PDF imports atomically into the guarded checkout _test database and retries idempotently',
  {
    skip: !runOfficialSourceImport,
  },
  async () => {
    const artifact = await downloadDecision19ProvinceCataloguePdf();
    await startCheckoutApiTest();
    let originalInsertMany: typeof AdministrativeLocality.insertMany | undefined;
    try {
      const admin = await createCheckoutUser('ADMIN');
      const importArtifact = (pdf = artifact.bytes) =>
        importDecision19ProvinceCataloguePdf(pdf, String(admin._id), {
          downloadedAt: artifact.downloadedAt,
        });

      // Force a write failure after the staged version is inserted, inside the importer transaction.
      originalInsertMany = AdministrativeLocality.insertMany;
      AdministrativeLocality.insertMany = (async () => {
        throw new Error('TEST_ONLY forced locality insert failure');
      }) as typeof AdministrativeLocality.insertMany;
      await assert.rejects(importArtifact(), /TEST_ONLY forced locality insert failure/);
      AdministrativeLocality.insertMany = originalInsertMany;
      originalInsertMany = undefined;
      assert.equal(
        await LocalityCatalogVersion.countDocuments(),
        0,
        'failed activation rolls back the staged release',
      );
      assert.equal(
        await AdministrativeLocality.countDocuments(),
        0,
        'failed activation writes no partial locality rows',
      );

      const mongoTestUri = process.env.MONGODB_TEST_URI;
      assert.ok(mongoTestUri, 'CLI import trial must receive the explicit guarded test URI.');
      const cli = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli/import-locality-catalogue.ts'], {
        cwd: process.cwd(),
        encoding: 'utf8',
        env: {
          ...process.env,
          LOCALITY_IMPORT_MONGODB_URI: mongoTestUri,
          LOCALITY_IMPORT_ADMIN_ID: String(admin._id),
        },
      });
      assert.equal(cli.status, 0, `Guarded catalogue CLI failed: ${cli.stderr}`);
      const cliResult = JSON.parse(cli.stdout.trim().split(/\r?\n/u).at(-1)!) as {
        outcome: string;
        database: string;
        localityCount: number;
        downloadedAt: string;
      };
      assert.equal(cliResult.outcome, 'activated');
      assert.equal(cliResult.database, process.env.AUTH_TEST_DATABASE);
      assert.equal(cliResult.localityCount, 34);
      assert.ok(Number.isFinite(new Date(cliResult.downloadedAt).getTime()));

      const imported = await importArtifact();
      assert.equal(imported.localityCount, 34);
      assert.equal(imported.sourceDocumentId, '19/2025/QĐ-TTg');
      assert.equal(imported.sourceVersion, '19/2025/QĐ-TTg@2025-07-01');
      assert.match(imported.checksumSha256, /^[a-f0-9]{64}$/);
      assert.equal(await LocalityCatalogVersion.countDocuments({ status: 'CURRENT' }), 1);
      assert.equal(
        await AdministrativeLocality.countDocuments({ catalogVersionId: imported.catalogVersionId }),
        34,
      );
      const importedVersion = await LocalityCatalogVersion.findById(imported.catalogVersionId).lean();
      assert.ok(importedVersion?.downloadedAt instanceof Date);
      assert.equal(importedVersion.downloadedAt.toISOString(), cliResult.downloadedAt);
      assert.equal(
        (
          await AdministrativeLocality.findOne({
            catalogVersionId: imported.catalogVersionId,
            sourceLocalityCode: '01',
          }).lean()
        )?.name,
        'Thành phố Hà Nội',
      );
      assert.equal(
        (
          await AdministrativeLocality.findOne({
            catalogVersionId: imported.catalogVersionId,
            sourceLocalityCode: '96',
          }).lean()
        )?.name,
        'Tỉnh Cà Mau',
      );
      assert.equal(
        await ShippingRate.countDocuments(),
        0,
        'catalogue import does not invent or migrate shipping rates',
      );

      const retry = await importArtifact();
      assert.equal(retry.catalogVersionId, imported.catalogVersionId);
      assert.equal(retry.idempotent, true);
      assert.equal(await LocalityCatalogVersion.countDocuments(), 1);
      assert.equal(await AdministrativeLocality.countDocuments(), 34);

      const beforeInvalidImport = await LocalityCatalogVersion.findOne({ status: 'CURRENT' }).lean();
      await assert.rejects(importArtifact(artifact.bytes.subarray(0, 128)));
      assert.deepEqual(
        await LocalityCatalogVersion.findOne({ status: 'CURRENT' }).lean(),
        beforeInvalidImport,
      );
      assert.equal(await AdministrativeLocality.countDocuments(), 34);
    } finally {
      if (originalInsertMany) AdministrativeLocality.insertMany = originalInsertMany;
      await stopCheckoutApiTest();
    }
  },
);

test(
  'a prior catalogue requires an explicit reviewed mapping and never carries old rates by code/name',
  {
    skip: !runOfficialSourceImport,
  },
  async () => {
    const artifact = await downloadDecision19ProvinceCataloguePdf();
    await startCheckoutApiTest();
    try {
      const admin = await createCheckoutUser('ADMIN');
      const legacy = await seedTestOnlyShippingFixture({
        actorId: String(admin._id),
        localityCode: 'TEST_ONLY-OLD',
      });
      const before = await LocalityCatalogVersion.findOne({ status: 'CURRENT' }).lean();
      assert.ok(before);
      const importArtifact = (
        migrationReview?: Parameters<typeof importDecision19ProvinceCataloguePdf>[2]['migrationReview'],
      ) =>
        importDecision19ProvinceCataloguePdf(artifact.bytes, String(admin._id), {
          downloadedAt: artifact.downloadedAt,
          ...(migrationReview ? { migrationReview } : {}),
        });

      await assert.rejects(importArtifact(), /migration review|mapping/i);
      assert.equal(
        (await LocalityCatalogVersion.findById(legacy.catalogVersionId).lean())?.status,
        'CURRENT',
      );
      assert.equal(
        await AdministrativeLocality.countDocuments({ catalogVersionId: legacy.catalogVersionId }),
        1,
      );

      const imported = await importArtifact({
        fromCatalogVersionId: legacy.catalogVersionId,
        reviewedBy: String(admin._id),
        evidenceUrl: 'https://vanban.chinhphu.vn/TEST_ONLY-migration-evidence',
        evidenceDocumentId: 'TEST_ONLY-migration-evidence',
        evidenceEffectiveDate: '2026-10-29',
        decisions: [
          {
            fromCode: 'TEST_ONLY-OLD',
            toCode: '01',
            reason: 'TEST_ONLY explicit migration decision for this isolated fixture',
            rateDisposition: 'RECONFIGURE',
          },
        ],
      });

      assert.equal(imported.localityCount, 34);
      assert.equal(
        (await LocalityCatalogVersion.findById(legacy.catalogVersionId).lean())?.status,
        'RETIRED',
      );
      assert.ok(
        await AdministrativeLocality.findOne({
          catalogVersionId: legacy.catalogVersionId,
          sourceLocalityCode: 'TEST_ONLY-OLD',
        }).lean(),
      );
      assert.equal(
        await ShippingRate.countDocuments({ localityId: legacy.localityId }),
        1,
        'historical rate remains tied to the retired locality',
      );
      assert.equal(
        await ShippingRate.countDocuments({
          localityId: {
            $in: await AdministrativeLocality.find({ catalogVersionId: imported.catalogVersionId }).distinct(
              '_id',
            ),
          },
        }),
        0,
        'new catalogue localities receive no inferred/copy-forward rates',
      );
      assert.equal(await LocalityCatalogVersion.countDocuments({ status: 'CURRENT' }), 1);
      assert.ok(mongoose.connection.readyState === 1);
    } finally {
      await stopCheckoutApiTest();
    }
  },
);
