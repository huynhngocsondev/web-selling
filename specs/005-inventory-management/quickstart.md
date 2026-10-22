# Quickstart validation — feature 005 inventory by SKU

This is the post-implementation validation guide for the inventory feature. The implementation and the latest observed checks are recorded in `docs/STATUS.md`; commands below are for repeatable checks on isolated test data.

## Prerequisites

- Node 24, npm workspaces, PowerShell, the existing app environment, Chrome with DevTools Protocol (CDP), and the local MongoDB replica set `rs0`.
- The inventory test API must connect to a dedicated database matching `webselling_auth_inventory_*_test`. Do not use `furniture_dev` for fixtures, smoke writes or cleanup.
- Test ADMIN/STAFF accounts and catalog variants are generated only in that test database. Do not print or commit passwords, session secrets or MongoDB URIs.
- The test must verify `hello.setName=rs0` (and writable primary) before running transaction cases; `/api/health/database` alone does not prove transaction topology.

## Automated checks

From repository root:

```powershell
npm test
npm run typecheck
npm run build
node --check server/test/browser/inventory-smoke.mjs
```

Run `npm audit` with the final checks even though this feature adds no dependencies.

### Fail-closed test guard (controlled mocks; no MongoDB writes)

`server/test/unit/inventory-mongo-guard.test.ts` verifies rejection before any data operation for these invalid configurations:

| Simulated input | Expected guard result |
|---|---|
| Resolved database differs from the expected `AUTH_TEST_DATABASE` | Reject before connecting or operating on a database. |
| Connected server is standalone (`hello.setName` absent) | Reject. |
| Connected server reports a replica-set name other than `rs0` | Reject. |
| Connected server is not writable primary (`isWritablePrimary !== true`) | Reject. |

These cases use controlled connection/`hello` stubs and spies on seed, write, `dropDatabase` and cleanup operations; assert every spy remains uncalled after rejection. They are simulated guard evidence only: do not point these tests at `furniture_dev`, connect to an invalid live target, or attempt destructive work to prove refusal.

### Real replica-set integration evidence

The readiness/backfill integration case in `server/test/integration/inventory-readiness.test.ts` uses the non-mocked helper against a real writable `rs0` and the exact dedicated `AUTH_TEST_DATABASE` ending in `_test`. It verifies the live connected database/topology before seeding, checks pending-balance initialization and idempotency, then cleans only that validated test database. Report mocked fail-closed tests separately from this real MongoDB integration result; mocks do not prove replica-set connectivity or transactions.

## Isolated transaction test setup

Use `server/test/helpers/inventory-mongo.ts` for all inventory integration and browser fixture database operations. It requires explicit `MONGODB_TEST_URI` and `AUTH_TEST_DATABASE`, parses and compares the resolved database target, connects, then verifies the live connection database name plus `hello.setName=rs0` and `hello.isWritablePrimary=true` before allowing any seed/write/drop. It refuses invalid names, URI/database mismatch, standalone/wrong replica set or non-primary before destructive work. `server/test/browser/inventory-fixtures.mjs` reuses this helper; do not duplicate a URI-string-only guard.

```powershell
$suffix = [guid]::NewGuid().ToString('N').Substring(0, 8)
$env:AUTH_TEST_DATABASE = "webselling_auth_inventory_$($suffix)_test"
$env:MONGODB_TEST_URI = "mongodb://127.0.0.1:27017/$($env:AUTH_TEST_DATABASE)?replicaSet=rs0"
$env:MONGODB_URI = $env:MONGODB_TEST_URI
$env:AUTH_SMOKE_ADMIN_EMAIL = "admin-inventory-$suffix@example.test"
$env:AUTH_SMOKE_ADMIN_PASSWORD = "TestOnly-$([guid]::NewGuid().ToString('N'))!"
$env:SESSION_SECRET = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
$env:SESSION_STORE_ENCRYPTION_KEY = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
$env:PORT = '3001'
$env:CLIENT_ORIGIN = 'http://localhost:5174'
$env:VITE_API_BASE_URL = 'http://localhost:3001'
$env:AUTH_APP_URL = 'http://localhost:5174'
$env:AUTH_API_URL = 'http://localhost:3001'
$env:CHROME_DEVTOOLS_URL = 'http://localhost:9222'
```

After the helper validates the connected `_test` database and live `rs0` writable primary, seed only the ADMIN and catalog variant fixtures needed for tests. The full role flow creates a STAFF account through the existing Admin account endpoint; do not insert fixture users into `furniture_dev`.

From the same PowerShell session where the isolated environment variables were set, verify ports `3001`, `5174` and `9222` are free, seed fixtures with the future guarded inventory fixture helper, then start processes so each inherits the test-only environment:

```powershell
node --import tsx --import ./server/test/helpers/setup-env.ts ./server/test/browser/inventory-fixtures.mjs seed
$api = Start-Process -FilePath 'node.exe' -ArgumentList @('--import','tsx','src/index.ts') -WorkingDirectory "$PWD/server" -PassThru
$vite = Start-Process -FilePath 'node.exe' -ArgumentList @('..\node_modules\vite\bin\vite.js','--host','localhost','--strictPort','--port','5174') -WorkingDirectory "$PWD/client" -PassThru
```

Open an isolated Chrome profile at `http://localhost:5174/` with CDP on port 9222 (example for standard Chrome install):

```powershell
$profile = Join-Path $env:TEMP "inventory-chrome-$suffix"
$chrome = Start-Process -FilePath "$env:ProgramFiles\Google\Chrome\Application\chrome.exe" -ArgumentList @('--headless=new','--disable-gpu','--no-sandbox','--no-proxy-server','--remote-allow-origins=*','--remote-debugging-port=9222',"--user-data-dir=$profile",'--no-first-run','--no-default-browser-check','http://localhost:5174/') -PassThru
```

`inventory-fixtures.mjs` and `inventory-smoke.mjs` are implemented artifacts. Keep the commands in the same PowerShell session, or explicitly set the same test-only environment in each child process.

## Inventory validation scenarios

Run the future browser smoke against the real Express API and the isolated MongoDB test database; do not intercept inventory/auth API responses.

```powershell
node ./server/test/browser/inventory-smoke.mjs --scenario=full
```

The test suite should cover:

1. **Opening count:** initialize a SKU (including count zero), confirm actor/source/time/movement; sequential duplicate opening, two distinct opening vouchers racing on one SKU, or opening after any posted movement cannot overwrite the balance or create more than one opening movement.
2. **Receipts/idempotency:** test sequential retry of one POST, two concurrent POST requests for the same voucher, and two distinct vouchers posted concurrently as separate cases. Same-voucher requests return the same stored result and produce one stock effect/movement per line; distinct valid vouchers each produce their own movement/effect.
3. **Opening versus receipt race:** start an opening post and an ordinary receipt post against the same pending SKU. The opening establishes the baseline; a receipt that validates while pending remains DRAFT/conflicts, while one validated after opening commits may post as a later movement. In either serial outcome there is no overwrite, duplicate movement or partial voucher/balance update.
4. **Issues and reserved invariant:** exactly available quantity posts; one above available fails; held quantity cannot be issued independently; every ordinary issue leaves `reserved` unchanged and records `deltaReserved=0`.
5. **Concurrent writes:** two distinct issues compete for the final available unit; at most one posts and the balance never goes negative. Any concurrent post/rollback leaves each voucher, balance and movement set atomic.
6. **Atomic rollback:** a multi-line voucher with a later invalid/insufficient line leaves every balance, reserved quantity, voucher status and movement unchanged.
7. **Adjustment/reversal:** Admin-only permission and reason/source audit; reversal is denied when current `onHand - reserved` cannot support its inverse, and reversing an issue is denied without explicit physical-goods confirmation. Ordinary adjustment/reversal preserves `reserved` and writes `deltaReserved=0`; a rejected reversal changes neither the source voucher nor balance/movement.
8. **Roles/navigation:** ADMIN uses `/admin/inventory`; STAFF login still lands `/account` and can follow the Staff inventory link or direct route; STAFF cannot open `/admin` or Admin APIs; CUSTOMER/guest cannot use inventory endpoints; STAFF cannot mutate another Staff user's draft.
9. **UI states:** SKU search, relevant filters, opening-pending, loading/empty/error/retry/conflict, desktop/mobile rows, keyboard-only draft/post/cancel, labels/live status/focus at 1280×800 and 360×800.

## Cleanup

After the browser run, stop only the isolated API, Vite and Chrome processes started for the test, then drop only the exact `_test` database with the guarded helper:

```powershell
Stop-Process -Id $chrome.Id -Force
Stop-Process -Id $vite.Id -Force
Stop-Process -Id $api.Id -Force
node --import tsx --import ./server/test/helpers/setup-env.ts ./server/test/browser/inventory-fixtures.mjs cleanup
```

The helper must refuse any database other than `$env:AUTH_TEST_DATABASE` in the `webselling_auth_inventory_*_test` pattern. Never run cleanup against `furniture_dev`; never drop the shared `rs0` replica set or its data directory.

## Current status and limits

- Implemented surfaces: Admin `/admin/inventory/**`; Staff `/staff/inventory/**`; role-protected balance, opening, receipt, issue, movement and Admin adjustment/reversal APIs. Staff login still lands on `/account` and links separately into the Staff inventory workspace.
- Opening-pending variants do not claim a real zero stock count. Only an Admin physical opening count initializes `onHand`; receipt/issue/adjustment/reversal posting is transactional and does not create checkout holds.
- Current feature includes one warehouse, manual physical opening counts and independent receipt/issue vouchers. It does not include order-linked issues, checkout reservation creation/release, orders, payments/refunds, multiple warehouses, supplier purchasing or cost accounting.
- Check results and outstanding verification are recorded in `docs/STATUS.md`; never infer that MongoDB transaction behavior passed from a typecheck or guard-mock test. Real transaction checks require a writable `rs0` primary and the exact generated `_test` database.

## Observed verification — 2026-10-20

- Test commands used the isolated temporary MongoDB 8.3.11 `rs0` primary at `127.0.0.1:27018`; `MONGODB_TEST_URI` pointed to a placeholder `_test` database and the helpers selected exact per-process test databases. The service/database on port 27017 and `furniture_dev` were not accessed.
- `npm test` passed: client **21/21**, server unit **22/22**, server auth integration **6/6**, catalog integration **4/4**, inventory integration **6/6**.
- `npm run typecheck`, `npm run build`, `npm audit`, `node --check server/test/browser/inventory-smoke.mjs` and `git diff --check` passed. `npm audit` reported **0 vulnerabilities**. The production build emitted a Vite advisory for the **620.15 kB** main JavaScript chunk (>500 kB); build completed successfully.
- `node server/test/browser/inventory-smoke.mjs --scenario=adjustments` passed using the real API and isolated `_test` fixture. This scenario includes the overview/opening, receipt, issue and adjustment/reversal journeys, including Staff/Admin boundaries, source linkage, receipt reversal conflict, physical-goods confirmation for issue reversal, history, keyboard interaction and 1280×800/360×800 layouts.
- The browser/API processes were stopped and the exact named `_test` database was removed through the guard after the run. The temporary `rs0` instance used for verification was stopped and its isolated data directory removed after final checks; it never used development data.
