# Feature 013 – Voucher Management: Quickstart

## Purpose

This document describes how to test Feature 013 after implementation is complete. No implementation steps are performed here.

## Environment

- Node.js >=24 <25
- MongoDB replica set `rs0`
- Backend and frontend running locally
- ADMIN account available

## Test scenarios

1. Admin creates a percentage voucher.
2. Admin creates a fixed amount voucher.
3. Admin creates ALL, CATEGORY, PRODUCT, and MIXED applicability vouchers.
4. Customer applies valid voucher at checkout.
5. Quote shows discount and discounted total.
6. Order creation consumes usage exactly once.
7. Retry order creation does not consume usage twice.
8. Cancelled order does not refund usage.
9. Expired order does not refund usage.
10. Failed payment does not refund usage.
11. Two customers race for last usage.
12. Two concurrent first-order requests for same customer with NEW_CUSTOMER voucher.
13. Admin edits voucher after usage; old orders remain unchanged.
14. Admin deactivates voucher after quote; order creation fails.

## Verification

- Run server typecheck.
- Run client typecheck and build.
- Run targeted integration tests for voucher quote, order creation, concurrency, and idempotency.