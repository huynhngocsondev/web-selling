# Quickstart — feature 007 verification guide

This guide records validation commands and current evidence for feature 007 within its defined scope. Tests use separate guarded `_test` databases and never target `furniture_dev`. Payment-provider integration is deferred; `PAID` order state is created only by isolated test fixtures, never an application endpoint/mock.

## Prerequisites

- Node.js 24.x and npm from the existing project setup.
- MongoDB replica set usable for transactions. Current project-local STATUS records `rs0`; test cleanup must still use a separate test database.
- A unique test name for each test process. `AUTH_TEST_DATABASE` must match `webselling_auth_checkout_<unique-suffix>_test`; `MONGODB_TEST_URI` must name exactly the same database. The checkout helper must also confirm connected DB name, `hello.setName === 'rs0'`, and `isWritablePrimary === true` before seed, write, or cleanup.
- Decision 19/2025/QĐ-TTg is verified as the adopted source; parser/import tests and the operator import are complete under the recorded T048/T049 exception. After the 2026-11-24 local database rebuild, dev `furniture_dev` has a fresh active 34-row catalogue and 34 `demoOnly` served base rates (10k/20k/30k VND), **not** approved commercial fees; production has no catalogue/rates. The 2025 draft XLSX is excluded; the old Decision 124 catalogue is repealed. Codes are two-character strings. See `research.md` and `docs/STATUS.md` for provenance and environment-specific state.
- An isolated `_test` fixture may directly seed a clearly test-only catalogue version/locality, then exercise locality listing, ADMIN base-fee configuration, quote calculation and the order snapshot/revision. This validates the downstream data flow only; it does not invoke the importer or prove T002/source authority.
- Parser/activation fixtures validate parser and atomic-switch behavior; T002 source evidence is recorded separately. The official-source integration trial is explicitly opt-in and uses only a guarded checkout `_test` database.
- The test fixture may directly create a paid `Order`/payment fixture for shipping/cancel guards. Those fixtures are not real provider payments or production data.

## Environment and setup (after implementation)

From repository root, install from the existing lockfile and run current baseline checks:

```powershell
npm ci
npm run typecheck
npm run build
```

Provide `MONGODB_TEST_URI` and `AUTH_TEST_DATABASE` only in the test process environment. Never print the URI. The test URI path and `AUTH_TEST_DATABASE` must match exactly; use a disposable per-run database ending in `_test`. Do not copy `.env`/production credentials into test files. Checkout test setup must fail before seed/write/drop if URI, DB suffix/name, replica-set name or writable-primary check fails.

Feature-specific validation commands already available in `server/package.json`:

```powershell
npm run test:unit:checkout --workspace=server
npm run test:integration:checkout --workspace=server
npm run test:browser:checkout --workspace=server
npm run test:browser:checkout:api --workspace=server
```

The checkout integration runner starts a child process and uses a separate guarded `webselling_auth_checkout_*_test` database per integration file. It cleans only that database through the guard. `test:browser:checkout` runs UI-state smokes against HTTP API stubs. `test:browser:checkout:api` starts the real Express test API, Vite and isolated Chrome using a guarded `_test` database and TEST_ONLY fixtures; it never uses `furniture_dev`. If the fail-closed preflight rejects the target, do not bypass the guard; repair only the isolated test configuration.

## End-to-end validation scenarios

| Scenario | Procedure | Expected result |
|---|---|---|
| Checkout quote, not order | CUSTOMER with full cart and test-configured locality/group requests quote. Inspect DB before/after. | Backend prices/stock/D-05 are authoritative; response shows complete breakdown. No order, reservation, balance, movement or cart write occurs. |
| No active locality release | Start without an imported current catalogue; try direct checkout quote/locality route. | Clear unavailable state; no invented locality record/code and no order/hold. Admin list explains catalogue is unavailable. |
| Base/group formula | Fixtures cover one SKU, repeated quantity, multiple lines in one group, multiple groups, configured zero and missing/inactive config. | `baseFee once + Σ(quantity × per-unit group surcharge)` exact in integer VND. Missing/unserved locality or one ineligible SKU blocks whole cart. |
| Test-only downstream catalogue flow | Directly seed a `TEST_ONLY` version/locality in the guarded `_test` DB; load the locality list; configure a base fee; request quote; invoke the internal order service with a matching handoff fixture and read its snapshot/revisions. | Locality→rate→quote→snapshot preserves the exact test version and revision chain. It does not exercise the official importer; separate Decision 19 source evidence and import test are recorded below. |
| Official Decision 19 import | Set `RUN_OFFICIAL_LOCALITY_IMPORT_TEST=1` and run the checkout integration suite with explicit `MONGODB_TEST_URI` and matching `AUTH_TEST_DATABASE` ending `_test`. | Fixed Gazette PDF downloads, parses, stages and activates only inside a per-file guarded rs0 `_test` database; test validates 34 exact code strings, rollback, retry and migration review. It never imports into `furniture_dev`. |
| Importer fixture vs source proof | Use synthetic records only for parser/activation failure-path fixtures; use the fixed official PDF integration test for source provenance and initial import. | Synthetic fixtures test code behavior only. A local SHA-256 fingerprints exact bytes and does not authenticate the publisher. Failed import leaves the active version unchanged. |
| Quote revision | Preview quote, then mutate cart version, price, locality/rate, group surcharge/activity or SKU assignment before confirmation. Include same-grand-total/different-breakdown case. | Latest full quote returned; explicit new review required; no order/partial hold/cart cleanup. |
| Cart vs checkout | Race a cart batch edit/delete against internal order-create service using the quote's expected version. | One CAS serialization wins. A stale checkout creates no order/hold; a stale cart mutation cannot erase/restore lines; UI retains draft for review. |
| Atomic multi-line stock hold | In isolated service integration fixture with payment handoff capability test seam, create a valid multi-SKU pending order; then force a later line to fail. | Success creates order/snapshots/reservations/movements, increments only `reserved`, and clears whole cart atomically. Failure leaves all documents and cart unchanged. |
| Double-click/retry | Concurrent identical customer/key/fingerprint; same key with changed request; timeout-after-commit retry; two different keys compete for last unit. | Same request returns one logical result; changed payload conflicts; retry does not double-write; last-unit race yields at most one order and never oversells. |
| Cancellation/expiry | Exercise server times just before, at and after deadline; CUSTOMER cancellation competes with expiry worker. | `now >= paymentExpiresAt` expires; only unpaid pending orders cancel; one release movement per line; reserved decreases once, onHand unchanged; PAID fixture blocks customer cancel. |
| Multiple expiry workers/restart | Start two expiry runners on the same due order; stop/restart runner with overdue orders present. | Each worker can discover order, but one conditional transaction releases holds/cancels; restart catches due records; no TTL deletion or duplicate release. |
| Paid-state workflow fixture | Create a valid PAID/CONFIRMED order and ALLOCATED reservations directly in `_test`, then call authorized Admin workflow. | Test setup is fixture-only; no `/paid` endpoint/button exists. CUSTOMER/STAFF cannot mark or transition payment state. |
| D-06 eligibility and SHIPPING issue | Use PAID/CONFIRMED fixture with order status PROCESSING and all reservations ALLOCATED; also try PENDING_PAYMENT, CANCELLED, expired-unpaid, invalid status, missing/mismatched/not-ALLOCATED reservation. Retry a successful SHIPPING transition and race two Admin requests. | Only eligible order can ship. Success commits status, one issue, movements and equal `onHand`/`reserved` decrements together. Invalid case has no writes; a later-line conflict leaves order PROCESSING; successful retry returns existing issue with no second stock effect. A paid order is not re-expired at its old deadline. |
| Failed delivery | Admin records delivery failure using supported order status/action. | Order stays SHIPPING; no automatic issue reversal, restock, reservation recreation, cancellation or refund. |
| Snapshot/history | After a fixture order exists, change current catalog/address/rate/group/catalog version. Read CUSTOMER and Admin detail. | Order line, address, locality and D-05 snapshots stay unchanged; payment/refund information remains separate; records are not TTL-deleted. |
| Authorization | Request quote, customer list/detail/cancel and Admin routes as guest, CUSTOMER A/B, STAFF and ADMIN. | Backend enforces role/ownership; no foreign DTO leakage; STAFF has no order access; shipping mutation ADMIN-only. |
| Browser flow | Exercise login safe return, checkout quote, cart conflict, order empty/detail fixture, Admin order/shipping/SKU-group flows, direct/reload/history and logout/expiry. | Navigation remains within correct layout; no dead payment/order action, no false success, no lost draft, no horizontal overflow at 1280/768/360; keyboard/focus/reduced-motion checks pass. |

## Commands and expected final checks

The feature-specific scripts are installed. For a complete verification run, use:

```powershell
npm run test:unit:checkout --workspace=server
npm run test:integration:checkout --workspace=server
npm run test:browser:checkout --workspace=server
npm run test:browser:checkout:api --workspace=server
npm test
npm run typecheck
npm run build
git diff --check
```

The official-source import integration test is opt-in; set `RUN_OFFICIAL_LOCALITY_IMPORT_TEST=1` for the guarded test run. The runner requires an explicit `MONGODB_TEST_URI`, generates a separate exact `webselling_auth_checkout_*_test` database per file, and validates the connected rs0 writable primary before any write or cleanup. The test invokes the CLI with the test DB URI and a disposable ADMIN fixture; do not substitute `.env`/`MONGODB_URI` or run it against `furniture_dev`.

## Previous implementation evidence before Decision 19 importer — 2026-10-29

- Final root `npm test` on 2026-10-29 passed after the added Admin version/payment-separation checks: client **27/27**; server unit **67/67**; checkout unit **22/22**; integration auth/catalog/inventory/cart/checkout **6/4/7/22/57** (**96 integration tests total**). Checkout runner printed one guarded database target per integration file; the final run used names beginning `webselling_auth_checkout_20960_` and ending `_test`, including `...5f1aa3e6f9_test`, `...b5cd154481_test`, `...a824c91475_test`, `...1734c44ffc_test`, `...bc1f5cf0e6_test`, `...2db65278c8_test`, `...1d20d74ac0_test`, `...0d2a235b7a_test`, `...0546db1010_test`, `...2ace64eb8a_test`, `...e6dd5fac92_test`, `...60afc487c2_test`, `...9ba02cb046_test`, `...298585c9c3_test`, and `...279d140499_test`. The explicit root test URI used the disposable path `webselling_auth_root_20261029_final2_test`; no URI was committed to docs and no test targeted `furniture_dev`.
- Final root `npm run typecheck`, `npm run build`, and `git diff --check` passed after the code/test changes. The Vite build retains the client chunk-size advisory at **740.85 kB** (>500 kB); build succeeds.
- The four UI stubs were rerun and exited successfully with isolated headless Chrome CDP/Vite: checkout quote/unavailable/dirty guard; order-history empty/error/populated/direct/reload/back/forward/cancel; Admin shipping unavailable-locality/dirty-close/save; Admin orders loading/empty/error/retry/detail/D-06 conflict and completion. All assert 1280×800/768×900/360×800. A transient initial-navigation `document.body` null in the shipping smoke was handled with a guarded readiness predicate; the final rerun passed. Stubs test client UI/navigation and do not write application DB state.
- Final `npm run test:browser:checkout:api --workspace=server` passed using isolated Express/Vite/Chrome processes and guarded database `webselling_auth_checkout_live_20261029_final_test`. The smoke verified CUSTOMER quote/order/cancel, owner/role/invalid-session routes, loading/503/retry, TEST_ONLY locality→rate→quote/order snapshot, Admin rate edit and SKU group assignment UI through the real API, D-06 conflict rollback/retry/completion, reduced motion, keyboard/focus return and responsive widths. Vite/Chrome ports are selected dynamically to avoid colliding with existing listeners. API fixtures were cleaned through the guard. This is not payment-provider integration or official locality-source evidence; a real screen reader was not run.
- Decision 19 source was verified at this checkpoint, before parser/import implementation; the latest status follows below.

## Decision 19 importer verification — 2026-10-29

- The importer fetches only the fixed Official Gazette PDF URL, extracts Appendix I with PDF.js `pdfjs-dist` 6.4.299, validates Decision number/date/effective date, 34 sequential rows and unique two-digit string codes, and computes a local SHA-256 fingerprint. `01` remains a string. Appendix II commune records are excluded.
- `npm run test:unit:checkout --workspace=server` passes **26/26**. It covers exact Appendix I parsing/leading zeros, missing/duplicate/malformed rows, local file fingerprint and unavailable/invalid-source responses.
- Official import trials passed with `RUN_OFFICIAL_LOCALITY_IMPORT_TEST=1` on guarded rs0 databases `webselling_auth_checkout_decision19_trial_20261029_test` and `webselling_auth_checkout_30808_ea8c7bb311_test`; the test invoked the fixed-source CLI. It verifies persisted download time/local checksum, atomic rollback, exact 34-row activation, retry idempotency, corrupt-PDF no-change and an explicit TEST_ONLY migration manifest with no rate transfer. Both database targets were cleaned by the guard; no `furniture_dev` target/write.
- Final root `npm test` with the official-source import test enabled passed: client **27/27**, server unit **71/71**, checkout unit **26/26**, integration auth/catalog/inventory/cart/checkout **6/4/7/22/59** (**98 integration tests total**). The root used disposable `_test` base `webselling_auth_root_20261029_v2_test`; each checkout integration file had its own guarded `_test` target. An earlier attempt used an overlong root base whose derived name exceeded MongoDB's 63-byte limit and did not complete; it is not counted as a pass.
- Final root typecheck/build, `git diff --check` and `npm audit` passed; audit reports **0 vulnerabilities**. Client bundle advisory remains 740.85 kB. This increment is backend/source documentation only, so browser tests were not rerun.
- **Task disposition:** T002 and T048/T049 are checked; the owner separately approved the narrow T048/T049 baseline exception after being told their pre-implementation runs stopped at `ERR_MODULE_NOT_FOUND`. Current parser/import/CLI DoD passes; the exception does not claim historical behavioral red results. Tasks total 59/59. The official-source integration trial was cleaned from `_test`; separately, the operator loaded 34 official localities into dev `furniture_dev` on 2026-11-02. Dev has no rates/service states, and production has no catalogue/rates. Public order-create/payment handoff remains intentionally absent; no end-to-end purchase/payment is claimed.
