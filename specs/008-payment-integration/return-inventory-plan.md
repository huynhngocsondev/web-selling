# Technical plan: CUSTOMER return eligibility and independent warehouse handling

**Date:** 2026-11-19
**Scope:** return quantities/customer financial summary and warehouse processing of returned goods. This plan does not change the approved refund calculation, 168-hour inclusive submission window, payment/refund authorization, or existing posted inventory history.

## Decisions and compatibility

- Calculate per-order-line remaining return quantity from immutable order quantity minus accepted quantities on completed return requests and requested quantities on active requests. Count each request once; rejected requests do not consume eligibility. The existing order-version write fence and active-request unique index remain the submission concurrency controls.
- Return eligibility is read from the backend. The CUSTOMER form only offers lines with positive remaining quantity and caps the requested amount to that value. Keep the 168-hour inclusive boundary, ownership, evidence, idempotency, and order/payment checks unchanged.
- Keep financial `receivedQty`/`acceptedQty` and the four-step return/refund workflow unchanged. Warehouse intake is a separate inventory record and does not gate refund creation or transfer.
- Add one immutable warehouse-handling result per delivered return request. It records actual quantity received, sellable quantity, unsellable quantity, and an optional note per order line. Per line, sellable + unsellable must equal actual received; actual received cannot exceed the approved return quantity remaining after legacy posted return receipts.
- Post positive sellable quantities into inventory balances and movements in the same transaction as the handling record. An all-unsellable result records the handling without creating a zero-line receipt or movement. A zero-total handling operation is invalid.
- Introduce a distinct `InventoryReceipt.returnHandlingId` link; preserve legacy `returnRequestId` receipts as immutable history. Read both forms in the warehouse view, never create a second movement for a legacy receipt, and subtract legacy posted quantities from the new handling capacity.
- ADMIN and STAFF can access the inventory-only queue/action through their respective inventory route namespaces. Existing Admin-only financial review, inspection and refund APIs remain Admin-only; STAFF is not granted order/customer financial access.

## Transaction and replay boundary

1. Require inventory transaction readiness and an active actor with the role supplied by the route.
2. In one MongoDB transaction, load the delivered return request/order, reject demo/invalid states, check no handling record exists, validate every submitted line against approved quantity remaining after posted legacy receipts, and ensure all request lines are represented exactly once.
3. Create immutable handling record and, only when at least one sellable quantity is positive, a posted inventory receipt linked by `returnHandlingId`.
4. Update each corresponding inventory balance and create exactly one movement per positive sellable line. Fence the order version and commit all writes atomically.
5. On exact replay, return the prior handling record; a different payload conflicts. Unique indexes plus transaction/write conflicts protect concurrent actors.

## Read model and UI

- Extend the CUSTOMER return-read response with a reasoned eligibility summary per order line. Missing delivery time, ineligible order/payment, expired window, active request, and exhausted quantity remain distinguishable. Read failures remain errors rather than empty eligibility.
- Show CUSTOMER financial summary from the existing canonical return-obligation/refund-event linkage. Keep amounts nullable when source data is incomplete; separate collected amount from refunded amount and never infer zero on load/query failure.
- Keep the four-step Admin financial workflow and its requested/approved/received/accepted quantities. Remove stock input/action from that page.
- Add an inventory workspace route under `/admin/inventory/returns` and `/staff/inventory/returns`, with a compact queue and processing form for received/sellable/unsellable quantities and notes. Link the request and any posted receipt; no financial data or controls are returned by the inventory API.

## Verification

- Unit tests: quantity aggregation/exhaustion and invariants for handling quantities.
- Guarded MongoDB `_test` integration: role isolation, all-unsellable result, sellable receipt/movement, exact replay, changed replay, over-cap rejection, concurrent duplicate, legacy-receipt compatibility, rollback, and unchanged refund obligation/transfer behavior.
- Run focused customer return, inventory/return integration tests, root typecheck, client tests, build, and `git diff --check`. Browser smoke is attempted only if the configured browser/CDP runner is available; absence is recorded, not treated as a pass.
