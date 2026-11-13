# Quickstart validation: Catalog, products and SKU variants

This guide covers validation and local setup for the implemented catalog feature. See `docs/STATUS.md` for checks actually run.

## Prerequisites

- Node.js 24, npm workspaces, PowerShell and the existing React/Express/Mongoose workspaces.
- MongoDB service `MongoDB` is a one-node dev replica set `rs0` at `127.0.0.1:27017`, using existing `D:\MongoDB\data` and database `furniture_dev`. Never use this dev database for test fixtures or destructive test cleanup.
- Catalog integration/concurrency tests use a separate replica-set test process and database ending `_test`; don't use a test database/process as the dev environment.
- Admin image uploads require `PRODUCT_IMAGE_UPLOAD_DIR` to point to an existing absolute directory outside the repository. Create it and configure the same directory for the API process; `.env.example` lists the variable. Tests use an isolated temporary directory.
- `mongosh` is not currently in PATH. Install MongoDB Shell from the [official guide](https://www.mongodb.com/docs/mongodb-shell/install/) before initializing a test set.
- Use an isolated MongoDB data directory and `_test` database. Never run catalog fixtures against the development database.

## Isolated local replica set for tests

Preferred setup: a single-node replica set on a separate port/data directory, preserving the existing `MongoDB` service/data at `D:\MongoDB\data`. Make a backup and confirm the process/port before starting another `mongod`.

```powershell
$catalogRsData = Join-Path $env:TEMP 'webselling-catalog-rs0'
New-Item -ItemType Directory -Force -Path $catalogRsData
& 'D:\MongoDB\bin\mongod.exe' --dbpath $catalogRsData --port 27018 --bind_ip 127.0.0.1 --replSet rs0
```

In another PowerShell window:

```powershell
mongosh 'mongodb://127.0.0.1:27018/admin'
```

```javascript
rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: '127.0.0.1:27018' }] })
rs.status()
db.adminCommand({ hello: 1 })
```

Proceed only when `rs.status()` reports PRIMARY and `hello.setName` equals `rs0`. The installed Windows service is already configured as the dev `rs0`; do not change its config or data path to create this isolated test node. This one-node replica set is not HA/production topology.

## Start isolated API and client

Set the replica-set URI to a database ending in `_test`; the existing helper restricts cleanup to `webselling_auth_*_test`. Do not print the URI if it contains credentials.

```powershell
$env:MONGODB_TEST_URI = 'mongodb://127.0.0.1:27018/webselling_auth_catalog_test?replicaSet=rs0'
$env:AUTH_TEST_DATABASE = 'webselling_auth_catalog_test'
$env:PORT = '3001'
$env:CLIENT_ORIGIN = 'http://localhost:5174'
Push-Location server
node --import tsx --import ./test/helpers/setup-env.ts src/index.ts
```

In a separate PowerShell, configure the client API base URL and start Vite on the isolated port:

```powershell
$env:VITE_API_BASE_URL = 'http://localhost:3001'
npm run dev --workspace=client -- --port 5174
```

Check ports before starting. If ports 3000/5173 are used by an existing app, leave them alone and use the isolated port pair above. Close the test API gracefully so the test-only shutdown hook drops only `AUTH_TEST_DATABASE`.

## Database and API validation scenarios

1. Create an empty root, multiple children and leaf categories. Reject a third level, self-parent, cycles, and creating a child under a category with direct products.
2. Assign/create products only at leaves. Concurrently race product assignment/move against child creation and category reparenting; assert a valid serialized result only, consistent `childCount`/`directProductCount`, and full rollback after any failed guard/write.
3. Test root-without-children as a leaf; reparent root/child/product while preserving depth, parent counters and leaf assignment. Do not test hard-delete because no hard-delete operation exists.
4. Disable a root or child with descendants. The complete storefront branch and direct product URLs become hidden while descendant/product stored statuses remain unchanged. Re-enable and verify only entries eligible under their own status appear.
5. Verify public category parent selection returns eligible descendant products; child selection is exact. Public product list excludes discontinued and rejects/no status filter; direct discontinued detail is unavailable only if its category path is active; inactive variants are returned disabled. Admin status filters never appear in public contracts.
6. Test concurrent duplicate productCode, product slug and SKU writes; unique indexes must reject all duplicates without leaving documents/counters partially updated.
7. Verify VND int64 bounds, zero price, JSON decimal strings, minimum eligible/displayed variant price, “Từ …” when prices differ, and price sort using the same minimum.
8. Verify Admin file image selection (JPEG/PNG/WebP, at most 5 MiB), alt text and ordering. The image is uploaded only when saving the product, is public only after attachment, and removing its reference does not delete the source file. Confirm invalid content is rejected and an unattached upload is cleaned after 24 hours.
9. Check all public/Admin DTOs contain no stock data; status/readiness errors do not report transaction writes as successful on standalone MongoDB.

## Browser validation after implementation

At 1280×800 and 360×800, run customer browse → parent/child category → search/filter/page → product detail → active/inactive variant selector; run Admin category tree, product/variant creation and edit, image file selection/upload, status toggles, and error/conflict flows. Verify keyboard/focus, accessible labels, live states, reduced motion, approved image alt/fallback and no horizontal overflow. Include screen-reader testing if assistive technology is available; report it as unverified if it is not run.

## Validation commands after implementation

In the PowerShell window used for tests, set the isolated test database environment before running the suite:

```powershell
$env:MONGODB_TEST_URI = 'mongodb://127.0.0.1:27018/webselling_auth_catalog_test?replicaSet=rs0'
```

Leave `AUTH_TEST_DATABASE` unset for the full test suite; the helper creates a unique `_test` database per process. Set a fixed `AUTH_TEST_DATABASE` only for one browser-fixture API process that must share its fixture database.

```powershell
npm test
npm run typecheck
npm run build
npm audit
node server/test/browser/catalog-flow-smoke.mjs
```

Report actual MongoDB topology. A standalone ping, mocked session store or API mock does not prove transaction/concurrency support.
