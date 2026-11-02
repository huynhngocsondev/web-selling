# Cart API Contract

**Feature**: `006-shopping-cart`\
**Status**: Cart API, stock-on-add/increase gate, and atomic manual batch-save endpoint are implemented. `CART_STOCK_LIMIT` details identify the offending variant plus the four server-derived quantities. T044/T049 historical baseline limitations remain disclosed under the owner's bounded 2026-10-27 exception; functional/current-test requirements remain in force, and full test-first compliance is not claimed.

## Common behavior

- Base prefix: `/api/cart`.
- Browser requests include credentials. Every mutation requires the existing exact-Origin and CSRF checks. Responses containing a cart use `Cache-Control: no-store`.
- Principal is resolved server-side: guest token cookie for unauthenticated requests; current `requireAuth` principal with role CUSTOMER for account cart. STAFF/ADMIN receive `403 FORBIDDEN`. An expired or invalid authenticated session gets the existing 401/session-clear behavior; it does not fall back to account data or silently authenticate as another user.
- Request payload never accepts `userId`, `role`, current price, total, inventory, catalog state, owner token or merge target. The guest token is sent only in the HttpOnly cookie. Item mutations include `expectedOwner`, `expectedCartId` and `expectedVersion` only as context/CAS preconditions; actual owner/cart is always resolved from session/cookie server-side, and any mismatch returns conflict without writing. Client `expectedCartId` MUST NOT select or authorize a cart.
- Item quantity is a positive decimal string bounded by signed BSON int64. Cart version is a non-negative safe integer. Guest inactivity is owner-confirmed at 30 days; `GUEST_CART_INACTIVITY_DAYS` default MUST remain `30`. A deployment override is not authorized by this feature and requires a new owner decision. Unknown or extra ownership/price fields are rejected or ignored consistently by runtime schema validation; no request-supplied financial value is used.
- Cart has at most 100 distinct variant lines as a technical request/document-size guard; this does not impose an inventory or sales quota.
- Current prices/totals and line state are resolved from server data. Do not write stock or reservation.
- For a new line or quantity increase, compare target line quantity to current sellable `onHand - reserved` from a recorded inventory balance. A decrease/removal of an existing over-stock/unavailable line is allowed. Merge behavior is unchanged and preserves full quantities.
- If stock is unknown or the target exceeds current availability, reject before cart write. A failure envelope MAY include server-derived `details` for the current available amount, cart quantity, requested addition and maximum addition. Never accept these values from the client.
- `image` is the first current public product image for a sellable product; return `null` and use the cart-owned display snapshot for hidden/unavailable catalog rows. The browser supplies the shared no-image/broken-image fallback.

## `GET /api/cart`

Returns either the active guest cart or the authenticated CUSTOMER's cart. If no guest cookie exists, server issues a new cryptographically random token cookie and creates/loads an empty guest cart. STAFF/ADMIN are forbidden. A missing cookie starts a new guest cart only when the request is actually unauthenticated; it never creates a guest view while a prior authenticated session is unresolved.

If a guest cookie is present but its digest maps to `MERGED`, `EXPIRED`, an `expiresAt <= now` document, or no document (including after TTL cleanup), the server MUST NOT recreate a cart using that digest. For an unauthenticated GET, replace the old cookie with a newly generated independent token, return an empty guest cart, and include `guestContext: { "state": "RESET", "reason": "PREVIOUS_CONTEXT_UNAVAILABLE" }` so the UI can explain that the previous guest cart expired or was already transferred. Do not return a merge target or CUSTOMER cart data. The proposed 24-hour tombstone is only a cleanup window, not the security boundary or an owner-approved retention policy.

**200 response**:

```json
{
  "owner": "GUEST",
  "cartId": "65b000000000000000000001",
  "guestContext": { "state": "ACTIVE", "reason": null },
  "version": 3,
  "items": [
    {
      "variantId": "64b000000000000000000001",
      "image": null,
      "sku": "SOFA-OAK-2S",
      "productName": "Sofa gỗ sồi",
      "productSlug": "sofa-go-soi",
      "variantAttributes": { "Chất liệu": "Gỗ sồi", "Kích thước": "2 chỗ" },
      "quantity": "2",
      "unitPriceVnd": "12500000",
      "lineTotalVnd": "25000000",
      "priceAtAddVnd": "12000000",
      "availability": { "state": "AVAILABLE", "availableQuantity": "5" },
      "statusMessage": null
    }
  ],
  "eligibleSubtotalVnd": "25000000",
  "excludedUnavailableCount": 0
}
```

For CUSTOMER owner, return `owner: "CUSTOMER"`; `cartId` is an opaque context/CAS precondition, not an authorization token. Never include user IDs or guest token/hash. For hidden or unavailable catalog rows, preserve snapshot fields and return the status code/message without exposing current hidden catalog values. Current `unitPriceVnd` and `lineTotalVnd` are null when the product/variant/category is no longer sellable; stock unknown/shortfall has current price but distinct availability state.

## `PUT /api/cart/items/:variantId`

Sets a line to an intended final positive quantity (desired state). Use the DELETE route below to remove a line.

**Request**:

```json
{ "expectedOwner": "GUEST", "expectedCartId": "65b000000000000000000001", "quantity": "3", "expectedVersion": 4 }
```

- Requires CSRF and role/context checks.
- For a new line, capture display snapshot and `priceAtAddVnd` from current server catalog data. Inactive variant, discontinued product or hidden category cannot be newly added; return validation/conflict error and leave cart unchanged.
- Existing line quantity remains editable even if current stock is lower; response reports shortfall. It is never silently clipped. A line whose catalog status changed may be removed; a status-preserving quantity edit does not restore sellability.
- Owner decision 2026-10-23 supersedes the prior “status-only” rule for increases: if target quantity is greater than the existing quantity, current catalog must remain sellable and inventory must be recorded; requested final quantity cannot exceed current `onHand - reserved`. Decreases to an existing over-stock/unavailable line and removal remain allowed. Merge remains quantity-preserving and is not rejected for stock shortfall.
- `409 CART_STOCK_LIMIT` returns when recorded available quantity is below the requested final line quantity. Structured error details contain `currentAvailableQuantity`, `quantityInCart`, `requestedAdditionalQuantity`, and `maximumAdditionalQuantity` as non-negative decimal strings, plus `variantId` to identify the affected line. For the single-line route it matches the path parameter; batch save uses it to associate the rejection with its row. Assertions must retain all four server-calculated quantities and the variant identifier.
- `409 CART_STOCK_UNAVAILABLE` returns for new/increased quantities when inventory is absent or `OPENING_PENDING`; current/max availability details are `null` rather than zero. Catalog unavailable/inactive is likewise rejected for an increase but still permits a decrease/removal of an existing line.
- Stock failures leave cart items/version and all inventory balance/reserved/movement documents unchanged. Inventory may change immediately after validation; the cart is not a reservation and checkout must revalidate.
- Resolve the cart from current authenticated `userId` or active guest-token digest first. Then require `expectedOwner` and `expectedCartId` to match that cart; neither request field selects or authorizes it. If either differs, return `409 CART_CONTEXT_CHANGED` before any cart write. This rejects a CUSTOMER A request handled after session replacement by CUSTOMER B even if both cart versions happen to match.
- `expectedVersion` must match and the cart must still be `ACTIVE` and unexpired. A version mismatch on an otherwise active GUEST or CUSTOMER cart returns `409 CART_CHANGED`, even if the requested target quantity happens to match current state; no write occurs. The client GETs the latest cart and may recognize that a previously attempted result is already present, but must not replay the stale mutation automatically. A guest state/token that is no longer active returns `410 GUEST_CART_CONTEXT_STALE` instead.
- A successful state-changing PUT increments version once and renews guest `expiresAt` plus cookie expiry from the same server time. A same-value no-op or retry does neither. Product detail action computes a target quantity from latest cart state/version.
- If `expectedOwner=GUEST` but the guest cookie is missing, or the token is `MERGED`, `EXPIRED`, past deadline, or unknown, return `410 GUEST_CART_CONTEXT_STALE`, expire any old cookie, and do not create a cart or apply this request to a new context. Client must GET `/api/cart`, display the reset message when the context was reset, then let the user retry against the new context.

**200 response**: updated full Cart DTO, with incremented `version`, current prices/states and server-calculated subtotal.

## `DELETE /api/cart/items/:variantId`

Removes exactly one line from the current owner cart. Requires `{expectedOwner, expectedCartId, expectedVersion}` in a JSON body and CSRF. Backend resolves actual owner/cart first; `expectedOwner`/`expectedCartId` are only context preconditions. A mismatch returns `409 CART_CONTEXT_CHANGED` without write. The expected version must match before checking whether the line is already absent; an active GUEST/CUSTOMER cart with stale version returns `409 CART_CHANGED`, while a merged/expired/unknown guest token returns `410 GUEST_CART_CONTEXT_STALE`, with no write. A same-version remove of an already-absent line is a no-op and does not increment version or renew expiry. A successful removal increments version once and renews guest expiry/cookie deadline.

## `PUT /api/cart/items` — atomic batch quantity save

Used only by the `/cart` “Cập nhật giỏ hàng” action. Product-detail Add remains the existing `PUT /api/cart/items/:variantId`; individual `DELETE` remains available for the separate Xóa action.

**Request**:

```json
{
  "expectedOwner": "GUEST",
  "expectedCartId": "65b000000000000000000001",
  "expectedVersion": 4,
  "items": [
    { "variantId": "64b000000000000000000001", "quantity": "3" },
    { "variantId": "64b000000000000000000002", "quantity": "1" }
  ]
}
```

- Requires existing exact-Origin, CSRF, guest/CUSTOMER owner and version/context checks. The server resolves the cart from current principal/token and never trusts caller IDs for authorization.
- `items` is a non-empty array of unique variant IDs already present in the resolved cart; each quantity is a positive int64 decimal string. New-line creation is not part of this endpoint.
- Validate every row, catalog state and stock increase before the only cart write. If any row is invalid/unavailable/over-stock or the version/context is stale, reject the entire batch and write no items/version/guest expiry or inventory data. Stock failures include the offending `variantId` in `details` so UI can attach the message to the row.
- Existing add/increase stock rule applies per updated line. Decreasing an existing over-stock/unavailable row remains allowed. A batch can mix increases/decreases; one invalid increase rejects every draft update in that batch.
- Apply all accepted line targets in one compare-and-set update of the Cart document. A successful changed batch increments cart version once and, for a guest, refreshes the inactivity expiry/cookie once. All-no-op targets return the current DTO without version/expiry change. Concurrent same-version batches: one write can commit; all other writers receive `409 CART_CHANGED`, without partial updates or automatic retry.
- The response is the full server Cart DTO; client replaces saved cart/totals/header/drawer from it and then clears submitted drafts. The cart is not a reservation; stock can change after validation.

**200 response**: updated full Cart DTO, one incremented version for the complete changed batch, server prices/status/subtotal.

## Login-triggered merge

No public endpoint accepts a customer ID for merge. The existing successful `POST /api/auth/login` transition may consume the guest token cookie only after valid credentials resolve a CUSTOMER. Merge rules:

1. Read guest cart by hash of the HttpOnly token; require `state=ACTIVE` and `expiresAt > now`. Unknown/expired/merged token is never rebound to a new guest cart with the same digest.
2. Read/create the unique cart for authenticated `userId` within one MongoDB transaction, retaining the customer's current version/items.
3. Combine by `variantId`; preserve complete quantities. Duplicate variants sum with signed int64 overflow checked. Resolve current availability/catalog state and set explicit line statuses; no line is removed or reduced.
4. Update CUSTOMER cart/version exactly once and mark guest cart `MERGED` with `mergedToUserId`/`mergedAt` and tombstone expiry in the same transaction. Replayed merge for the same authenticated CUSTOMER is a no-op: no line sum, version increment or expiry extension.
5. Clear guest cookie after a committed merge/no-op. A failed login does not merge or clear it. STAFF/ADMIN login never calls merge and rotates/clears guest cart context.
6. Retry/concurrency: if the token is already merged to the current CUSTOMER, return the idempotent merge outcome and then load the account cart via authenticated `GET /api/cart`; if consumed by another target, skip merge, clear the stale guest cookie and load only the requested CUSTOMER's cart. Never reveal the previous target or its contents. A late retry after cookie clear/TTL cleanup has no valid guest token to merge.
7. Simultaneous writes use a serial commit order. If CUSTOMER `PUT`/`DELETE` commits first, merge retries/re-reads the changed CUSTOMER cart before adding guest rows. If merge commits first, a mutation using the prior CUSTOMER version returns `409 CART_CHANGED` with no write. For guest `PUT`/`DELETE`, a write before merge is included; a write after merge is `410 GUEST_CART_CONTEXT_STALE` and cannot resurrect the source cart. If CUSTOMER deletes a variant before merge but the guest cart still has it, the guest row is added; if guest deletes first, that guest line is excluded unless independently present in CUSTOMER cart. If merge commits first, either old-version/token DELETE conflicts/stales and requires reload plus explicit retry in the current owner context.

If a login request began with an existing authenticated session (direct account switch), it is not an unauthenticated guest transition: do not merge any guest token/cart into the new identity. After successful session replacement, client clears previous in-memory cart state and loads only the newly authenticated customer's cart.

After successful customer login, client loads `GET /api/cart` as the CUSTOMER owner; login response must not embed an unchecked cart or let the client merge data.

## Error envelope

Use the existing `{ "error": { "code", "message", "details?" } }` envelope. Only stock-gate failures expose the minimal structured numeric details defined above; details are server-derived and contain no account/token data.

| HTTP | Code | Meaning |
|---:|---|---|
| 400 | `CART_INVALID_INPUT` | Invalid variant identifier, quantity string, version or shape. |
| 400 | `CART_ITEM_LIMIT` | Request would exceed the 100 distinct variant-line resource limit. |
| 401 | Existing auth codes | Authenticated session absent/expired; client clears account cart and resolves guest state separately. |
| 403 | `FORBIDDEN` / existing CSRF-Origin codes | Role not permitted or CSRF/origin validation failed. No cart data returned. |
| 404 | `CART_ITEM_NOT_FOUND` | Direct item action references no matching line/variant where absence is not an idempotent remove retry. |
| 409 | `CART_CHANGED` | Stale cart version with a conflicting requested state. Return safe current version only for current owner. |
| 409 | `CART_CONTEXT_CHANGED` | Request's expected owner/cart ID does not match the current server-resolved context; no cart is changed and no cart DTO is returned. Reload current context before retry. |
| 409 | `CART_MERGE_CONFLICT` | Guest token consumed/claimed by a different identity or cart ownership race cannot be safely reconciled. No foreign cart data returned. |
| 409 | `CART_QUANTITY_OVERFLOW` | Consolidated int64 quantity cannot be represented. Transaction aborts; neither cart is partially changed; tell the user to review lines. |
| 409 | `CART_ITEM_NOT_SELLABLE` | A new/increased quantity references a catalog item that is inactive, hidden, discontinued or has invalid current price; decrease/remove remains allowed for an existing row. |
| 409 | `CART_STOCK_LIMIT` | A new/increased final quantity exceeds current recorded sellable availability. Details are backend-derived and cart/version/stock are unchanged. |
| 409 | `CART_STOCK_UNAVAILABLE` | A new/increased quantity has unknown/uninitialized inventory; `availableQuantity` is null, not zero; cart/stock are unchanged. |
| 410 | `GUEST_CART_CONTEXT_STALE` | Guest token is merged, expired, past deadline, or unknown. Mutation was not applied; client must GET a fresh context before retry. |
| 503 | `CART_UNAVAILABLE` | Cart indexes/DB/transaction capability unavailable. No partial success. |

## Guest inactivity and cookie expiry

- Configuration key: `GUEST_CART_INACTIVITY_DAYS`; default `30` in `.env.example` reflects the owner-confirmed 30-day inactivity rule. Keep the value validated as a positive integer and use a controllable server clock in tests. A non-30 production override requires a new owner decision.
- `expiresAt = createdAt + configured duration` when the empty guest cart is created. Only a committed state-changing add/update/remove resets it. GET, failed validation, 401/403/409/410, same-value PUT, already-absent DELETE retry, or merge replay do not reset it.
- On state-changing guest mutation, persist the new `expiresAt` and set cookie absolute expiry/Max-Age from the exact same server timestamp. Before, exactly at, and after deadline, application logic treats `now >= expiresAt` as expired even if MongoDB TTL has not yet removed the document; atomically transition `ACTIVE→EXPIRED` at most once and increment version only for that state transition, without extending expiry or changing items.
- On expiry, GET rotates to an independent token and empty cart with reset reason; mutation returns `410 GUEST_CART_CONTEXT_STALE`, clears the stale cookie and does not silently retry against the new context.

## Cache and privacy

- `GET /api/cart`, cart mutation results and merge results send `Cache-Control: no-store`.
- Do not log opaque cookie/token, cart line personal data or full cart request bodies.
- Guests can access only the cart matching their HttpOnly token digest. CUSTOMER can access only the cart matching the server-authenticated user ID.
- Owner decision 2026-10-27: checkout requires an authenticated CUSTOMER and uses the full cart. This policy is outside these cart endpoints; cart mutations still do not create an order or reserve stock.
