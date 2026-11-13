# Wishlist API Contract (planned)

All Wishlist routes require an active CUSTOMER session and CSRF on mutations. The server derives `customerId` from the session; request bodies and paths cannot select an owner.

- `GET /api/customer/wishlist?page=1&limit=20`: returns the signed-in account's paginated items and current public product presentation. Empty result is valid.
- `GET /api/customer/wishlist/status?productIds=id1,id2`: returns saved/not-saved membership for up to 50 requested product IDs, scoped to the signed-in CUSTOMER; it returns no catalog or other account data and allows visible FavoriteButtons to batch membership checks without loading every Wishlist page.
- `PUT /api/customer/wishlist/:productId`: add one currently visible product; repeat requests do not create duplicate rows.
- `DELETE /api/customer/wishlist/:productId`: remove the owner's item; removing an absent item is idempotent.
- Current catalog visibility governs product projection. Hidden catalog content is not exposed. Discontinued-but-public products are marked unavailable and have no purchase action.
- Wishlist operations do not change cart, orders, payment, reservations, stock or product status.

Response field names/envelopes will follow the existing API conventions during implementation; this contract does not define the final endpoint implementation.
