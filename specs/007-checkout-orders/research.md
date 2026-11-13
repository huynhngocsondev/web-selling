# Research — feature 007 checkout/orders

**Initial research date:** 2026-10-28
**Initial source research:** 2026-10-28
**Source-gate rechecks:** 2026-10-29
**Scope:** official source verification and implementation planning; no payment integration or application/database locality writes during the source-verification phase.

## 1. Locality catalogue source and import gate

**Initial finding (2026-10-28):** No official machine-readable locality catalogue with stable code fields, release metadata, and a verifiable download/API was found in the sources reviewed. Therefore this plan did not select a code list or invent a source version.

- **Verified legal baseline:** National Assembly Resolution **202/2025/QH15**, issued and effective **2025-06-12**, on provincial-level administrative-unit arrangement. Official Government legal portal: <https://vanban.chinhphu.vn/?pageid=27160&docid=213930>. The portal exposes a signed scanned PDF, not a structured catalogue.
- **Official descriptive source:** Government Portal, “Chi tiết 34 đơn vị hành chính cấp tỉnh”, published 2025-06-12: <https://baochinhphu.vn/chi-tiet-34-don-vi-hanh-chinh-cap-tinh-tu-12-6-2025-119250612141845533.htm>. It describes the adopted 34-province structure but has no verified stable-code schema or machine-readable release.
- **Commune-level reference:** Government policy portal article on the 3,321 commune-level units: <https://xaydungchinhsach.chinhphu.vn/danh-sach-3321-don-vi-hanh-chinh-cap-xa-tai-34-tinh-thanh-sau-sap-xep-sap-nhap-119250710102358656.htm>. This is an article, not a verified structured catalogue.
- **Potential geospatial portal, not yet qualified as a data source:** VNSDI map portal, <https://vnsdi.monre.gov.vn/home>. The reviewed Government article describes an online map and PDF map, but this research did not verify a downloadable locality dataset, stable code fields, or machine-readable API there.
- **Excluded:** Ministry of Home Affairs item “Đề xuất danh mục và mã số 34 đơn vị hành chính cấp tỉnh” is explicitly a proposal/draft, not an adopted code list.

### Recheck of official-source candidates — 2026-10-29

1. **Current legal baseline, but no code catalogue:** Resolution **202/2025/QH15**, National Assembly, issued/effective 2025-06-12, is listed by the official Government legal portal at <https://vanban.chinhphu.vn/?pageid=27160&docid=213930>. The attachment is a scanned signed PDF and establishes the arrangement, not a machine-readable stable-code field or old-to-new code mapping. It cannot be parsed as a trustworthy code catalogue.
2. **Existing formal code-list decision is stale for the adopted post-merger structure:** Decision **124/2004/QĐ-TTg**, Prime Minister, dated 2004-07-08, remains listed with official attachment `14486_qd124ttg.rtf` at <https://vanban.chinhphu.vn/default.aspx?docid=14081&pageid=27160>. This is an official 2004 list, but the source reviewed does not provide an adopted 2025/2026 release aligning its province identities with the 34 units created by Resolution 202/2025/QH15 or an authoritative mapping from the older codes. It therefore does not establish the current catalogue required by the address contract. No rows/codes were transcribed from it.
3. **A machine-readable file exists only as an expired draft, and is excluded:** the Government legal portal hosts the Ministry of Finance draft Decision “Bảng danh mục và mã số các đơn vị hành chính Việt Nam”, dated **2025-06-19**, at <https://vanban.chinhphu.vn/du-thao-vbqppl/du-thao-quyet-dinh-cua-thu-tuong-chinh-phu-ban-hanh-bang-danh-muc-va-ma-so-cac-don-vi-hanh-chinh-7546>. The page explicitly labels it a *draft*, says the comment period has expired, and links `3.phu-luc-danh-muc-va-ma-so-don-vi-hanh-chinh-moi-cap-tinh-cap-xa-17.6.xlsx` at <https://datafiles.chinhphu.vn/cpp/files/duthaovbpl/3.phu-luc-danh-muc-va-ma-so-don-vi-hanh-chinh-moi-cap-tinh-cap-xa-17.6.xlsx>. The URL responded with bytes beginning with the ZIP/XLSX `PK` signature in the read-only retrieval, so the attachment is presented as an OOXML workbook. Its draft status alone disqualifies it; it was not parsed for codes, used, or imported. No official adoption/effective date, approved source release, or final change mapping was found.
4. **Official explanatory material is not a coded release:** the Government policy portal’s 3,321-commune article at <https://xaydungchinhsach.chinhphu.vn/danh-sach-3321-don-vi-hanh-chinh-cap-xa-tai-34-tinh-thanh-sau-sap-xep-sap-nhap-119250710102358656.htm> describes the approved commune-level arrangement but is an article, not an identified versioned code file. Commune-level detail is also beyond the current province/city-only address field.
5. **Other official endpoints attempted but not verified:** VNSDI at <https://vnsdi.monre.gov.vn/home> and <https://vnsdi.monre.gov.vn/> returned transport errors during this recheck; `https://data.gov.vn/` and the General Statistics Office `https://www.gso.gov.vn/en/data-and-statistics/` were likewise unavailable to this retrieval. No machine-readable dataset/API, stable code field, or update/migration instructions could therefore be inspected there. Searches of the official Government legal portal for the current title surfaced the 2004 decision and the 2025 draft, not an adopted successor. This is a bounded review, not proof that no other source exists anywhere.

**Recheck result at the time:** no candidate found. This conclusion is superseded by the owner-supplied Decision 19 source, verified below.

**Checksum/integrity distinction (owner clarification 2026-10-29):** a publisher checksum/signature is not a prerequisite unless the official source publishes one or the applicable source contract requires one. If a qualifying file is imported, calculate SHA-256 over the exact downloaded bytes and persist it as a **locally computed file fingerprint** for repeatability/integrity checks; do not label that digest as publisher authentication. Verify any publisher-provided signature/checksum separately when present. ZIP/XLSX parse success and a locally computed hash do not establish that the file is authoritative or adopted.

**Owner input needed before the official source was found:** provide the competent authority’s final published, machine-readable province/city catalogue and its code field/update policy. The owner has since supplied the official Decision 19 source below.

### Owner-supplied adopted source verified — Decision 19/2025/QĐ-TTg

- **Issuer/title:** Prime Minister of Vietnam, Decision **19/2025/QĐ-TTg**, “Ban hành Bảng danh mục và mã số các đơn vị hành chính Việt Nam.” Official Government Gazette page: <https://congbao.chinhphu.vn/van-ban/quyet-dinh-so-19-2025-qd-ttg-45430/57438.htm>.
- **Dates/publication:** issued 2025-06-30; effective 2025-07-01. The linked Official Gazette issue is **919 + 920**, dated 2025-07-18. The Gazette page also lists a second publication copy (921 + 922); the 919 + 920 PDF was used.
- **Actual downloaded artifact:** the PDF URL came from the page’s `data-href` link: <https://congbaocdn.chinhphu.vn/CongBaoCP/VanBan/2025/6/45430/57438-1-2025919-92019-2025-qd-ttg.pdf>. Retrieved successfully at **2026-10-29T10:55:34.929465Z**; HTTP 200; 544,641 bytes; PDF 1.4; 95 pages. A locally computed SHA-256 is `e3f35e068dfe69b22ea0b305c2c665a23a7a32cce35f7c9b478fd838b013d1a9`. This digest is a local file fingerprint, not a publisher checksum/signature or proof of authenticity.
- **Machine extraction:** Python `pypdf` 6.19.0 extracted text from all 95 pages. Appendix I is on printed pages 5–6; its table parsed as 34 consecutive rows (STT 1–34), 34 unique codes, each exactly two decimal digits. The first code remains the string `01`. Appendix II is the separate commune-level catalogue and is excluded from the current province/city address field.

| STT | Official code string | Official Appendix I name |
|---:|:---:|---|
| 1 | `01` | Thành phố Hà Nội |
| 2 | `04` | Tỉnh Cao Bằng |
| 3 | `08` | Tỉnh Tuyên Quang |
| 4 | `11` | Tỉnh Điện Biên |
| 5 | `12` | Tỉnh Lai Châu |
| 6 | `14` | Tỉnh Sơn La |
| 7 | `15` | Tỉnh Lào Cai |
| 8 | `19` | Tỉnh Thái Nguyên |
| 9 | `20` | Tỉnh Lạng Sơn |
| 10 | `22` | Tỉnh Quảng Ninh |
| 11 | `24` | Tỉnh Bắc Ninh |
| 12 | `25` | Tỉnh Phú Thọ |
| 13 | `31` | Thành phố Hải Phòng |
| 14 | `33` | Tỉnh Hưng Yên |
| 15 | `37` | Tỉnh Ninh Bình |
| 16 | `38` | Tỉnh Thanh Hóa |
| 17 | `40` | Tỉnh Nghệ An |
| 18 | `42` | Tỉnh Hà Tĩnh |
| 19 | `44` | Tỉnh Quảng Trị |
| 20 | `46` | Thành phố Huế |
| 21 | `48` | Thành phố Đà Nẵng |
| 22 | `51` | Tỉnh Quảng Ngãi |
| 23 | `52` | Tỉnh Gia Lai |
| 24 | `56` | Tỉnh Khánh Hòa |
| 25 | `66` | Tỉnh Đắk Lắk |
| 26 | `68` | Tỉnh Lâm Đồng |
| 27 | `75` | Tỉnh Đồng Nai |
| 28 | `79` | Thành phố Hồ Chí Minh |
| 29 | `80` | Tỉnh Tây Ninh |
| 30 | `82` | Tỉnh Đồng Tháp |
| 31 | `86` | Tỉnh Vĩnh Long |
| 32 | `91` | Tỉnh An Giang |
| 33 | `92` | Thành phố Cần Thơ |
| 34 | `96` | Tỉnh Cà Mau |

- **Code/update rules:** Article 2 defines a unique code that does not change while the administrative unit exists and must not be reissued; provincial codes are two digits. Article 3 sets rules for splits, mergers and renames. Article 4 assigns nationwide code-system maintenance to the Ministry of Finance (General Statistics Office) and requires it to update/retire/assign codes and notify agencies following National Assembly or Standing Committee resolutions.
- **Currentness/supersession:** the official Gazette page’s “Lược đồ” showed zero linked amendment/correction and zero replacement/repeal/suspension instruments for Decision 19 when checked. Article 5 expressly repeals Decision 124/2004/QĐ-TTg effective 2025-07-01. This identifies Decision 19 as the latest related adopted code decision found in the Gazette graph as of the page’s 2026-10-29 update; Article 4 remains the official maintenance mechanism for later administrative resolutions.
- **Initial import vs migration:** repository search found only `TEST_ONLY` direct-seed locality records in checkout tests/helpers; there is no application importer or production locality seed. The first import is therefore an initial load, not migration of real old-code records, and no old-to-new mapping is needed for this load. Do not inspect/write `furniture_dev`. If a later catalogue update meets pre-existing live data, update logic must pause for separately reviewed change mappings/rate disposition; never infer a mapping from names or assume that retaining a code preserves geographic identity after a merger.
- **Alternate DOC:** the same Gazette page lists a DOC download. Its G7 CDN endpoint failed TLS certificate validation/transport in this environment; it was not consumed. The PDF link itself has a text-extractable table and was used as the verified artifact.

**Current decision (2026-10-29):** T002 source-evidence DoD is met by adopted Decision 19 and machine-extracted Appendix I. T048 parser/activation tests and T049 staged importer remain to be implemented and verified. A publisher checksum/signature is checked if provided/required; a locally computed SHA-256 remains a byte fingerprint only.

**Import/update approach:** fetch the complete PDF from the canonical Gazette link; validate Decision number/date/effective date, extract only Appendix I, preserve code strings, require exactly 34 unique two-digit entries and compute/store SHA-256 as a local byte fingerprint. Stage and validate before activating atomically. First import has no legacy locality/rate rows to migrate. On future source updates, pause for an explicit old-to-new change manifest and rate review; never infer from name/code retention, rewrite order snapshots or silently carry rates to changed/merged geography. Retain retired catalogue versions.

### Owner-supplied commune/ward display catalogue — separate source

- The owner supplied <https://github.com/thanglequoc/vietnamese-provinces-database> for the account and checkout phường/xã selector. The pinned release is `v5.2.0`, source commit `62b1abdfe39625289c37a58ef6678e9db3d37f84`; the source is community-maintained and is **not** an official government publication.
- The source repository declares the MIT license. Its downloaded source artifact fingerprint is SHA-256 `1c2c0a3e2e204fc39b4624cf9c5c6ae116761385bfd2a092599400e7ac4c0eaa`; this local fingerprint identifies bytes and does not establish publisher authenticity. The corresponding license notice is kept beside the reduced application data at `server/data/`.
- The checked-in reduced catalogue contains 34 province-code groups and 3,321 unique commune/ward codes. It is used only to look up wards by a province code already supplied by the application's active locality catalogue. The project keeps province/city names, locality IDs and shipping rates from its existing Decision 19-backed database; this supplemental list does not import locality rows, migrate names or rates, or change shipping availability.
- At use time the API checks the requested province/ward code, and quote/default-address writes reject a ward that does not belong to the selected province. Order snapshots retain both ward code and resolved display name. Re-review this community source before updating its pinned release.

**Unavailable/invalid source behavior:** an import failure or schema/source validation failure leaves the active catalogue unchanged and creates no partial records. If no verified release has ever been imported, locality selection is unavailable and no checkout can create an order. If an already verified release exists but its publisher is temporarily unreachable, retain that release for display/reference; do not infer a newer version. A selected locality not present in the active verified version, or lacking an explicitly served base fee, is unavailable. Never fall back to free text, an inferred code, or zero fee.

**Alternatives considered:** (1) use names as keys — rejected by FR-020 and unsafe across name changes; (2) transcribe codes from Resolution 202's scanned PDF or an explanatory article — rejected because those sources do not publish the code table; Decision 19 Appendix I is now the adopted text-extractable code source; (3) use the expired Ministry of Finance draft XLSX, MoHA proposal, or third-party list — rejected because they are not an adopted official source.

## 2. Checkout transactions, idempotency, and quote consistency

**Decision:** Use the repository's Mongoose `mongoose.connection.transaction(async session => ...)` pattern for the bounded order-creation, reservation, movement, and cart-CAS operation. All database operations in the callback receive the same session and run sequentially. The callback has no provider call, email, browser wait, or other non-transactional side effect.

- The lockfile pins Mongoose **9.11.2** and its MongoDB Node.js driver **7.7.0**; root engine requires Node **24.x**. `docs/STATUS.md` records local MongoDB Server **8.3.11** as a single-member `rs0` replica set. Existing catalog/cart/inventory code already uses transactions. These are implementation targets, not a claim about production availability.
- MongoDB transactions require a replica set or sharded cluster; standalone topology fails closed. MongoDB's current production guide documents a default transaction runtime below one minute, and the transaction must stay short. A payment deadline is a business timestamp, not a MongoDB transaction timeout.
- MongoDB's callback API retries a transaction for selected `TransientTransactionError` cases and retries commit for `UnknownTransactionCommitResult`; the callback can run again. Stable request/order identifiers are created before entering it. Duplicate-key/idempotency races are handled after abort by looking up the winning order and comparing its canonical request fingerprint.
- The transaction uses conditional balance updates, not an earlier availability read, to increment `reserved`; a lost predicate/write conflict aborts the full transaction. `OPENING_PENDING`, missing balances, invalid invariant, and overflow are unavailable/conflict states, not zero stock.
- The existing cart CAS contract uses owner/cart ID/version predicates. Checkout adds its expected full-cart version to the same transaction. If another tab's mutation wins, checkout aborts, retains that cart and returns a fresh quote/conflict. If checkout wins, stale cart writes conflict; the cart is cleared only inside the successful order transaction.

**Changed-price/configuration confirmation:** the quote response carries the full canonical breakdown and server-derived revision tuple (cart version; variant price and assignment revision per line; locality catalogue version; locality rate revision; transport-group revision per distinct group). Final confirmation re-reads all source documents and compares the complete tuple and line/address fingerprint, not merely the grand total. Any mismatch returns the latest quote and requires a new explicit confirmation; it does not create an order/hold.

Snapshot reads by themselves do not force an overlapping configuration edit to conflict. To enforce the requested concurrency rule, the design uses per-scope configuration-fence documents for the locality rate, each assigned group, and each SKU/group assignment. ADMIN configuration/assignment mutations update the relevant fence revision in the same transaction as the domain change. The order transaction conditionally writes a checkout fence against the quote's revision for every scope it read; if an ADMIN edit commits first, confirmation fails stale; if checkout obtains the fence first, the concurrent edit serializes after the order. Fence scopes are per locality/group/SKU assignment rather than one global lock. This adds write contention for simultaneous orders using the same locality/group; no performance SLA has been approved, so a bounded-contention integration test is required before accepting the design.

**Alternatives considered:** only reading rates/groups inside the checkout transaction was rejected because MongoDB snapshot reads can be stale and read-only config documents do not inherently conflict with an ADMIN write. A single global lock was rejected as unnecessary global serialization. A per-scope fence is selected for a strict reconfirmation boundary and must be tested under realistic same-locality contention.

## 3. Inventory lifecycle and exactly-once issue

**Decision from owner response 2026-10-28 (D-06):** on ADMIN confirmation of `PROCESSING → SHIPPING`, one MongoDB transaction creates/posts the single order-linked issue for the full order, consumes each reservation, decrements both `onHand` and `reserved` by the same line quantity, writes one movement per order line, and changes the order status. Any line failure rolls back all writes. Retries cannot post or consume twice. Failed delivery remains `SHIPPING`; there is no automatic issue reversal, stock restoration, or reservation recreation.

This differs intentionally from the existing independent issue path: `postIssue()` decrements `onHand` from `onHand - reserved` and leaves `reserved` unchanged. It cannot be reused for a held order line. The order-linked path validates the exact `ALLOCATED` reservation for each order line and atomically applies `deltaOnHand=-q`, `deltaReserved=-q`; stable unique operation keys and one unique issue per order prevent duplicate consumption.

Cart stock-on-add/increase remains a read-time usability check only; it does not reserve stock. Checkout revalidates current catalog, price, availability and configuration; reservation is created only with the atomic order operation. Reservation release on valid unpaid cancellation/expiry decrements only `reserved`, and a conditional order transition plus reservation state/movement keys makes it exactly once.

**Resolved delivery authority:** ADMIN-only order workspace means all order transitions/actions in 007 are ADMIN-authorized; ADMIN confirms `SHIPPING` and `COMPLETED`. `CONFIRMED → PROCESSING` is an ADMIN action in this workspace. No STAFF order endpoint or per-user order grant is added. R-10 is the state sequence; the latest owner confirmation D-06 resolves when stock is physically issued.

## 4. Payment boundary and paid-state tests

**Decision:** 007 does not integrate MoMo/bank transfer and has no endpoint/button that marks an order paid. It does not enable a customer-facing create-order action that leaves an unusable `PENDING_PAYMENT` order before a real handoff exists. Quote/review and order-view routes can be built; the order/reservation service is called only by the eventual payment-handoff orchestration when enabled. No mock result is represented as real payment.

Integration tests that need a `PAID`/`CONFIRMED` order create that state directly as an explicit isolated `_test` fixture, together with matching reservation records. The fixture is not an API and is not copied to `furniture_dev`. The later payment feature owns provider calls, bank verification, payment events, late-money reconciliation and the production transition into `CONFIRMED`; until then, UI data is fixture-only in tests and user-facing order creation remains unavailable.

## 5. UI and application integration

- Existing `client/src/App.tsx` routes `/cart` inside `StorefrontLayout` and `RequireCartAccess`; `/checkout`, `/orders`, and `/orders/:orderId` are new authenticated CUSTOMER routes. CUSTOMER sign-in from cart/checkout uses the existing safe internal return and does not allow STAFF/ADMIN into Storefront.
- Add ADMIN-only `/admin/orders`, `/admin/orders/:orderId`, and `/admin/shipping` inside `AdminLayout`; update `adminNavigation` and `routeBreadcrumbs`. Staff gets no order route or order-derived issue data.
- Reuse `VariantEditor.tsx` for explicit transport-group selection; add an explicit unassigned state and never backfill current SKUs. Reuse shared Dialog, FormField, FormMessage, Button, Alert, tokens, Tailwind utilities, and Lucide icons.
- Checkout and order detail are full pages; short shipping configuration actions use dialogs; order list/detail and shipping groups remain route/list workspaces. Dirty address/cart state uses shared unsaved-navigation protection. Every route works direct/reload/back/forward and uses loading/empty/error/conflict/permission states; checkout does not render a dead payment/submit control while handoff is absent.

## Sources consulted on 2026-10-28

- Government legal portal, Resolution 202/2025/QH15: <https://vanban.chinhphu.vn/?pageid=27160&docid=213930>.
- Government Portal, 34 provincial units summary: <https://baochinhphu.vn/chi-tiet-34-don-vi-hanh-chinh-cap-tinh-tu-12-6-2025-119250612141845533.htm>.
- MongoDB Manual, transaction callbacks/retry: <https://www.mongodb.com/docs/manual/core/transactions-in-applications/>.
- MongoDB Manual, transaction production considerations/topology/lifetime/write conflicts/stale reads: <https://www.mongodb.com/docs/manual/core/transactions-production-consideration/>.
- MongoDB Manual, atomicity and conditional updates: <https://www.mongodb.com/docs/manual/core/write-operations-atomicity/>.
- MongoDB Manual, unique indexes: <https://www.mongodb.com/docs/manual/core/index-unique/>.
- MongoDB Node.js Driver, transactions: <https://www.mongodb.com/docs/drivers/node/current/crud/transactions/>.
- Mongoose v9 transaction guide (current docs show v9.11.4; project lockfile is v9.11.2): <https://mongoosejs.com/docs/transactions.html>.
- Repo evidence: `package.json`, `package-lock.json`, `server/src/cart/cart-service.ts`, `server/src/inventory/inventory-service.ts`, `server/src/auth/authorization.ts`, `client/src/App.tsx`, `client/src/layouts/AdminLayout.tsx`, `client/src/catalog/admin/VariantEditor.tsx`, and `specs/005-inventory-management/contracts/inventory-api.md`.

## Official source recheck references — 2026-10-29

- Government Gazette, Decision 19/2025/QĐ-TTg page with official metadata, downloads and related-instrument graph: <https://congbao.chinhphu.vn/van-ban/quyet-dinh-so-19-2025-qd-ttg-45430/57438.htm>.
- Actual linked Gazette PDF used for Appendix I extraction: <https://congbaocdn.chinhphu.vn/CongBaoCP/VanBan/2025/6/45430/57438-1-2025919-92019-2025-qd-ttg.pdf>.
- Government legal portal, superseded Decision 124/2004/QĐ-TTg, dated 2004-07-08, attachment `14486_qd124ttg.rtf`: <https://vanban.chinhphu.vn/default.aspx?docid=14081&pageid=27160>.
- Government legal portal, expired Ministry of Finance draft Decision published 2025-06-19; attachments include draft DOC and draft province/commune XLSX: <https://vanban.chinhphu.vn/du-thao-vbqppl/du-thao-quyet-dinh-cua-thu-tuong-chinh-phu-ban-hanh-bang-danh-muc-va-ma-so-cac-don-vi-hanh-chinh-7546>.
- Draft workbook URL (not accepted as source): <https://datafiles.chinhphu.vn/cpp/files/duthaovbpl/3.phu-luc-danh-muc-va-ma-so-don-vi-hanh-chinh-moi-cap-tinh-cap-xa-17.6.xlsx>.
- Official Government portal, Resolution 202/2025/QH15: <https://vanban.chinhphu.vn/?pageid=27160&docid=213930>.
- Government policy portal, 3,321 commune-level-unit article: <https://xaydungchinhsach.chinhphu.vn/danh-sach-3321-don-vi-hanh-chinh-cap-xa-tai-34-tinh-thanh-sau-sap-xep-sap-nhap-119250710102358656.htm>.
- VNSDI (`https://vnsdi.monre.gov.vn/home`, `https://vnsdi.monre.gov.vn/`), data.gov.vn and GSO data-and-statistics endpoint were attempted; fetch returned transport errors, so no dataset/API claims are made about them.
