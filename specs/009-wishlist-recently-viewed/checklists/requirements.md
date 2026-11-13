# Specification Quality Checklist: Wishlist và Sản phẩm đã xem

**Purpose**: Validate completeness and clarity of the feature specification before planning
**Created**: 2026-11-13
**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] No implementation details such as languages, frameworks, databases, or endpoints are prescribed.
- [x] Requirements focus on CUSTOMER/guest outcomes and privacy boundaries.
- [x] Wording is understandable to non-technical stakeholders.
- [x] Mandatory specification sections are complete.

## Requirement Completeness

- [x] No `[NEEDS CLARIFICATION]` markers remain; owner has set the 20-product/30-day retention and login merge policy.
- [x] Requirements are individually testable, including duplicate suppression and account isolation.
- [x] Success criteria are measurable and technology-agnostic.
- [x] Scenarios cover wishlist add/remove/persistence, recent view ordering/revisit, expiration, deletion, empty state and product availability.
- [x] Edge cases include revisiting, exact/expired 30-day boundaries, cap eviction, duplicate merge, durable account-bound sync attempts, failed merge/retry after account switch, wrong-account reuse rejection, lost response after server commit, new views during sync, logout/account switch, repeated operations and stale catalog states.
- [x] Scope is bounded to Wishlist and Recently Viewed; checkout/payment/order/stock workflows are unchanged.
- [x] Dependencies trace to R-01 roles and R-02 public product/catalog status.

## Feature Readiness

- [x] Functional requirements trace to acceptance scenarios and success criteria.
- [x] Guest and authenticated CUSTOMER journeys are independently testable.
- [x] Backend ownership and non-purchase side-effect boundaries are explicit.
- [x] History capacity and guest-history-on-login policy are owner-decided and acceptance-tested in the spec.

## Notes

- This draft and its plan/tasks were prepared for owner review. No implementation has been started.
- **Owner decisions applied 2026-11-13**: maximum 20 distinct recently viewed products, retained through the exact 30-day boundary from each product's latest view; merge guest browser history into account history, dedupe by product keeping newer timestamp, reapply limit/window, and clear only the acknowledged snapshot bound to a stable syncAttemptId and target account. Server owner binding is durable before merge; pending data cannot be displayed/merged to another account after failure. New views remain outside the in-flight snapshot; same-attempt replay after lost response is idempotent. Wishlist remains account-persisted without that expiry/limit. Logout must not expose account history as guest history.
- Product visibility follows the existing public catalog policy. A discontinued/unavailable item may remain as an unavailable card if it is still public, but never has a purchase action; hidden products are never exposed as purchasable.
