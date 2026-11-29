# Feature 013 – Voucher Management: API Contracts

## 1. Admin voucher management

### GET /api/admin/vouchers

- Auth: ADMIN
- CSRF: not required for GET
- Query: page, limit, status, type, search
- Response: list of vouchers

### POST /api/admin/vouchers

- Auth: ADMIN
- CSRF: required
- Body:
  - code
  - name
  - discountType
  - discountValue
  - applicability
  - categoryIds
  - productIds
  - customerEligibility
  - customerIds
  - minOrderVnd
  - maxDiscountVnd
  - usageLimit
  - perCustomerLimit
  - startsAt
  - endsAt
  - status
- Response: created voucher

### PATCH /api/admin/vouchers/:id

- Auth: ADMIN
- CSRF: required
- Body: editable voucher fields (`code`, `name`, `discountType`, `discountValue`, `maxDiscountVnd`, `minOrderVnd`, `applicability`, `customerEligibility`, `usageLimit`, `perCustomerLimit`, `startsAt`, `endsAt`, `status`; optional IDs must be valid)
- Response: `{ voucher }` in the same DTO shape as GET; `previousCodes`, `version`, `createdBy`, `updatedBy`, `createdAt`, `updatedAt` are included for audit.
- Invalid enum, invalid ObjectId, empty required text, end date not after start date, percentage outside 1–100, or usage limit below already-used count are rejected. Changing `discountType` to `FIXED_AMOUNT` clears `maxDiscountVnd`. Changing `code` records the old code in `VoucherCodeRegistry` as `HISTORICAL` and appends it to `previousCodes`. Edits never change existing order snapshots or usage history.

### PATCH /api/admin/vouchers/:id/status

- Auth: ADMIN
- CSRF: required
- Body: status
- Response: updated voucher

## 2. Checkout quote

### POST /api/checkout/quote

Existing endpoint extended with optional `voucherCode`.

Request addition:
- `voucherCode`: string (optional)

Response addition:
- `discountVnd`
- `voucherCode`
- `voucherId`
- `voucherAppliedLines`
- `totalVnd` (discounted)

Errors:
- VOUCHER_NOT_FOUND
- VOUCHER_INACTIVE
- VOUCHER_EXPIRED
- VOUCHER_NOT_STARTED
- VOUCHER_CUSTOMER_NOT_ELIGIBLE
- VOUCHER_MIN_ORDER_NOT_MET
- VOUCHER_NO_ELIGIBLE_LINES
- VOUCHER_USAGE_LIMIT_REACHED
- VOUCHER_PER_CUSTOMER_LIMIT_REACHED
- VOUCHER_NEW_CUSTOMER_NOT_ELIGIBLE
- VOUCHER_RATE_LIMITED (HTTP 429; 30 attempts per CUSTOMER per 15 minutes, shared with order creation)

## 3. Order creation

Existing order creation endpoints remain. Voucher code is carried through quote request and quote fingerprint.

Order creation must:
- recompute quote;
- revalidate voucher;
- consume usage atomically;
- store voucher snapshot;
- set payment amount due to discounted total.

### Abuse protection (FR-024/NFR-010)

`POST /api/checkout/quote` and `POST /api/orders` share one per-CUSTOMER counter for requests carrying a non-empty `voucherCode`. The limit is 30 attempts per 15 minutes; the 31st request returns `429` with `error.code = VOUCHER_RATE_LIMITED`. Requests without a code and successful plain quotes are not counted. The limiter uses the in-process Express store; a distributed deployment needs a shared store before relying on it across instances.

## 4. Voucher validation contract

Validation occurs at:
1. Quote time (non-consuming).
2. Order creation time (consuming).

Order creation validation must check:
- voucher exists and active;
- date validity;
- customer eligibility;
- applicability;
- min order;
- usage limits;
- NEW_CUSTOMER atomic eligibility.

## 5. Admin UI

Admin voucher management page must support:
- list
- search/filter
- pagination
- create
- edit
- activate/deactivate

## 6. Customer UI

Checkout page must support:
- voucher code input
- quote refresh
- discount display
- total display
- error display