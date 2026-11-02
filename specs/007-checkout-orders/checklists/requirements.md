# Specification Quality Checklist: Checkout và đơn hàng

**Purpose**: Rà chất lượng đặc tả trước khi lập plan
**Created**: 2026-10-27
**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] Spec tập trung vào hành trình checkout/order và user outcomes; không quy định framework/schema/API.
- [x] Các yêu cầu đã chốt được tách khỏi đề xuất và open decisions.
- [x] Actor CUSTOMER/STAFF/ADMIN, backend authorization và một kho được nêu.
- [x] D-01–D-06 được giữ nguyên; điểm start 5 phút đối chiếu được với R-07; D-06 chốt issue/consume reservation khi ADMIN xác nhận SHIPPING.

## Requirement Completeness

- [x] Truy vết R-01 đến R-11 có liên quan và phân biệt đề xuất trong WORKFLOWS/DATABASE với yêu cầu.
- [x] Luồng quote/confirm, snapshot, reservation atomicity, retry/concurrency, cancellation, expiry, order views và cart race được bao phủ.
- [x] Success criteria có cách kiểm tra số lượng, tổng tiền, holds, idempotency, expiry và quyền.
- [x] Không đưa COD, discount, tax mới, nhiều kho hoặc logistics integration vào yêu cầu.
- [x] Owner decided checkout requires signed-in CUSTOMER and submits the entire cart; no guest/partial-cart policy is inferred (FR-001).
- [x] Shipping formula rõ và kiểm thử được: locality base fee đúng một lần/order + tổng (quantity mỗi SKU line × per-unit surcharge của transport group); group surcharge dùng chung giữa locality (FR-025).
- [x] Base fee/rate và transport group là cấu hình DB độc lập do ADMIN quản lý; missing/unserved locality hoặc SKU thiếu/inactive group chặn toàn cart, không mặc định 0 hoặc bỏ dòng; actual amounts/groups là operational data, không chặn spec completion (FR-005, FR-021–FR-024).
- [x] Locality master data tách khỏi rates; dùng stable official ID, không hardcode/free-text/đoán mã; nguồn/version code catalog và import strategy được ghi thành plan research (FR-020/FR-024).
- [x] Admin quản lý locality base fees và transport groups qua `/admin/shipping`, explicit zero, unique current rate/group code, service/activity toggle/no hard delete, audit actor/time; SKU assignment được quản lý ở SKU dialog, không auto-backfill; STAFF/CUSTOMER không sửa (FR-021–FR-024).
- [x] Quote confirm, concurrency, order line snapshots và overflow/invalid fee calculations cover mọi thành phần của base + per-unit-group formula (FR-006–FR-007, FR-025–FR-026; AC-55–AC-58).
- [x] D-06 xác định một transaction duy nhất cho SHIPPING status, full-order issue, reservation consumption, onHand/reserved deltas và movements; test cả ineligible states, rollback mọi dòng, status rollback và idempotent retry (FR-029, SC-013, AC-60).
- [x] Owner decided real payment integration is a separate feature; ADMIN-only order workspace in 007, STAFF has no order access; ADMIN confirms SHIPPING/COMPLETED (FR-016–FR-017).
- [x] On failed delivery, order stays SHIPPING for ADMIN follow-up; no automatic cancel, stock adjustment or refund is introduced (FR-018/Q-07).

## Feature Readiness

- [x] Existing auth, catalog, inventory and cart flows are reviewed; no duplicate feature spec exists.
- [x] Order creation/hold, onHand invariant, no partial commit, exactly-once release, restart/multi-worker expiry and D-06 exactly-once full-order issue/consumption are specified as testable outcomes.
- [x] Existing storefront/Admin/Staff layouts and “no inactive controls” constraint are referenced.
- [x] Spec can proceed to plan without rate/group rows; affected carts remain unavailable until configuration is valid and plan must verify the official code source/version before implementation. No guessed administrative IDs or fake locality catalogue are supplied.

## Notes

- Feature `007-checkout-orders` has completed `/speckit.plan` Phase 0/1 and is ready for `/speckit.tasks`. No actual base-fee/group table or locality code list is embedded; locality import/live checkout remains gated on official source/version verification and controlled update strategy. The confirmed formula is one locality base fee plus all line quantities multiplied by their assigned group's per-unit surcharge; no implementation is claimed by this checklist.
- Source research did not verify a machine-readable official locality-code catalogue as of 2026-10-28. The plan records the adopted legal baseline and keeps locality import/checkout fail-closed until an authoritative dataset/version is verified or supplied. D-06 was subsequently decided on 2026-10-28 and is covered by FR-029/SC-013/AC-60.
- Direct-seeded `TEST_ONLY` locality release validates locality-list/rate/quote/snapshot downstream flow only. Parser/activation fixtures test format behavior only; neither closes T002 or replaces official source evidence.
- Payment provider documentation, test topology, transaction design and test breakdown belong in the later plan after scope/payment decisions are settled.
