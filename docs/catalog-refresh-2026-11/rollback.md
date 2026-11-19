# Catalog refresh rollback

## Current run

The earlier catalog-refresh attempt was `NOT_APPLIED`. A later owner-authorized development reset has a separate verified backup:

- Backup directory: `C:\Users\Acer\AppData\Local\Webselling\Backups\furniture_dev-pre-reset-20261119-1795086617230`
- Backup manifest: `...\manifest.ejson`
- Restore helper: `...\restore-backup.mjs`
- Database: `furniture_dev`, loopback `127.0.0.1:27017`, replica set `rs0`, development
- Backup contains 37 collections / 691 documents and their 133 index definitions, plus all 27 files from the three configured upload storage directories. Archive document counts/IDs and copied-file SHA-256 checksums were validated.

Backup creation was `2026-11-19T11:10:18.281Z` and reset completed on `2026-11-19T11:20:06.048Z`: 654 database documents were deleted, the single active initial ADMIN and local administrative catalogue/system sequences were kept, all index names remained, and the 27 backed-up upload files were removed only from their three configured storage roots. The storefront smoke created one empty guest cart after reset; that exact new record was then removed. Detailed per-collection counts are in the backup's `reset-result.ejson`.

Before the later catalog import, a second non-destructive snapshot was made at `C:\Users\Acer\AppData\Local\Webselling\Backups\furniture_dev-pre-catalog-import-20261119`. It contains the then-current 37 collections / 39 documents / 133 index definitions and all three configured storage trees (empty at that point). Every archive SHA-256, document count and sorted `_id` digest was revalidated before import. This snapshot is the pre-import recovery point; it is not the older pre-reset snapshot and must not be used as a reason to reset. Catalog source data and inserted-ID mapping are in `products.json` and `import-report.json`.

The helper is guarded. It refuses to run unless backend/frontend writers are stopped, the configured target is still local development `furniture_dev`/`rs0`, the backup hashes/counts validate, and the explicit `RESTORE_FURNITURE_DEV` confirmation variable is set. **Restore replaces the current database**, so use it only for a deliberate full rollback.

PowerShell restore command (run from `D:\webselling\server` after stopping the app):

```powershell
$env:RESTORE_FURNITURE_DEV = 'YES_REPLACE_LOCAL_DEVELOPMENT_DB'
node 'C:\Users\Acer\AppData\Local\Webselling\Backups\furniture_dev-pre-reset-20261119-1795086617230\restore-backup.mjs'
Remove-Item Env:RESTORE_FURNITURE_DEV
```

The helper restores the database and copies the backed-up files to the exact original directories recorded in the backup manifest. Do not restore only the database or only the files.

## Before any future catalog apply

1. Re-verify that the website frontend, backend process, and direct MongoDB connection all use the same local `development` environment and database. Never infer the target from an old manifest.
2. Stop catalog writes and create a fresh complete backup for the post-reset baseline.
3. Require documented permission for every reused image/content class. Validate the import set and image distinctness before applying.
4. Apply only the exact reviewed manifest. Record inserted IDs and a reversible change log. Do not create demo sales, inventory, or payment data.

## Recovery procedure for a future applied run

- Prefer a compensating rollback from the run change log: remove only newly inserted records that remain unreferenced, and restore exact prior field values/statuses for records the run changed. Never delete transaction-linked history or overwrite records changed after the import.
- Restore product-image files only from the matching pre-change image backup. Do not remove files that may have become referenced since the import.
- If a compensating rollback cannot preserve referential integrity, stop writes and restore the matching full database backup using a verified MongoDB restore procedure, then restore the corresponding image-storage snapshot. This replaces the database state; coordinate downtime and first preserve any post-backup legitimate writes separately.
- Verify counts and links for accounts, orders, payments, returns/refunds, evidence, inventory receipts/issues/movements/reservations, product images, and catalog before reopening traffic.
