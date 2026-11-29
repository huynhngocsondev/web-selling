# Feature 013 – Voucher Management: Data Model

## 1. Voucher

Fields:
- `_id`: stable internal identity.
- `code`: current normalized uppercase code.
- `previousCodes`: optional audit list of prior codes; not the uniqueness authority.
- `name`
- `discountType`: PERCENTAGE | FIXED_AMOUNT
- `discountValue`: integer VND or percentage integer
- `maxDiscountVnd`: optional cap for percentage
- `applicability`: ALL | CATEGORY | PRODUCT | MIXED
- `categoryIds`: selected category IDs
- `productIds`: selected product IDs
- `customerEligibility`: ALL | NEW_CUSTOMER | SPECIFIC_CUSTOMERS
- `customerIds`: selected customer IDs
- `minOrderVnd`: optional minimum eligible subtotal
- `usageLimit`: optional total usage limit
- `perCustomerLimit`: optional per-customer usage limit, null means unlimited
- `usedCount`
- `status`: ACTIVE | INACTIVE | EXPIRED
- `startsAt`, `endsAt`
- `version`
- `createdBy`, `createdAt`, `updatedAt`

Indexes:
- unique `code`
- unique multikey `previousCodes`
- status + startsAt + endsAt

## 1.1 VoucherCodeRegistry

Fields:
- `_id`
- `code`: globally unique normalized code
- `voucherId`
- `status`: CURRENT | HISTORICAL
- `createdAt`

Indexes:
- unique `code`

Purpose:
- Database-level prevention of code reuse, including historical codes.

## 2. VoucherUsage

One document per successful order voucher use.

Fields:
- `_id`
- `voucherId`
- `orderId` unique
- `customerId`
- `discountVnd`
- `appliedLines`: array of applied order line references
- `createdAt`

Purpose:
- audit and reporting
- prevent duplicate usage per order

## 3. VoucherCustomerUsage

Fields:
- `_id`: `${voucherId}:${customerId}`
- `voucherId`
- `customerId`
- `count`
- `version`

Purpose:
- atomic per-customer usage limit enforcement

## 4. CustomerFirstOrderVoucherBenefit

Fields:
- `_id`: customerId
- `customerId`
- `voucherId`
- `orderId`
- `createdAt`

Purpose:
- ensures one NEW_CUSTOMER benefit per customer

## 5. Order voucher snapshot

Order must store:
- `voucherId`
- `voucherCode` (code at time of order)
- `discountVnd`
- `voucherType`
- `voucherValue`
- `voucherApplicability`
- `voucherAppliedLines`: array of:
  - `orderItemId` (Order item `_id`)
  - `productId`
  - `quantity`
  - `eligibleSubtotalVnd`
  - `discountAllocationVnd`

The snapshot is immutable after order creation.

## 6. Order item identity

Existing `Order.items` already have `_id`. Applied line references should use these IDs.

## 7. Concurrency and integrity constraints

- `VoucherUsage.orderId` unique.
- `VoucherCustomerUsage._id` unique.
- `CustomerFirstOrderVoucherBenefit._id` unique.
- Conditional updates for usage limits.
- All consumption inside order creation transaction.

## 8. Migration considerations

- Voucher feature is new; no migration of existing data required.
- Indexes must be created before production use.
- No changes to existing order records are required.