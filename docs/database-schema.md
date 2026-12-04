# Initial Database Schema Guidance

This is a starting point for architecture discussion, not a final schema. Confirm relationships, constraints, indexes, and RLS policies during Phase 3.

## Core entities

### businesses

- id
- name
- business_type (`cafe`, `retail`, or `other`)
- currency_code (default AUD)
- created_at
- updated_at

### business_members

- id
- business_id
- user_id
- role: `owner | staff | viewer` (decision 0018). Owner sees and changes everything;
  staff operates stock and edits the catalogue but never receives money;
  viewer is read-only and also never receives money.
- created_at

Writes go through `private.change_member_role` and `private.remove_member` (0027),
not the table: each function checks the owner role, locks the business, keeps at
least one owner and writes the member activity event. The roster reads through
`private.business_members_list`, which is also the only path to the member names and
emails in `auth.users` (the name is `raw_user_meta_data ->> 'full_name'`, 0036). Direct
`authenticated` INSERT/UPDATE/DELETE on the table is revoked;
admin approval keeps working because its function is definer-owned.

One account holds one employment relation (decision 0019): a `staff` or `viewer`
row may not coexist with any other membership, while several `owner` rows may. The
invite claim and `private.approve_signup_request` both enforce it (0033), and both
take a transaction-scoped advisory lock on the account before reading memberships, so
two concurrent grants cannot both pass. The unique index is
`(business_id, user_id)`, which permits the several-owned-businesses case on purpose.

### business_invites

- id
- business_id
- role: `staff | viewer` — an invite never carries ownership
- token_hash: SHA-256 of the link's token; the raw token is never stored
- email: the one address the link is for, lowercased and trimmed (decision 0020).
  Nullable only for links minted before `0030_invite_email_lock.sql`; minting now
  refuses a link without one, and `0034_invite_join_only.sql` expires every row that
  still had none (decision 0023)
- created_by, created_at, expires_at
- used_at, used_by (null until the link is claimed)

One row is one single-use link for one address (decisions 0019 and 0020). RLS is
enabled with **no policies** and no grants: minting, listing, revoking, previewing
and claiming all go through `private.create_business_invite`,
`business_invites_list`, `revoke_business_invite`, `business_invite_preview` and
`claim_business_invite`. The claim locks the row, refuses a used or expired link (a
link with no stored address reads as expired, so an unbound bearer link is never
claimable), refuses an account whose `auth.users.email` is not the stored address
(`28000`) — before writing `used_at`, so a forwarded link is not burned — and then
refuses an account with a `signup_requests` row still under review (`23505`: a
business registration of its own cannot be combined with a membership) and an
account that already holds any membership, the one-employment rule, before it
inserts the `business_members` row in the same transaction.

Minting refuses an address that already holds a membership (`23505`, decision 0021):
it reads `auth.users` by address and raises before the row is inserted, so no invite,
no event and no active slot is ever spent on a link the claim would refuse. The
same-business case says so; the other-business case says the address works elsewhere
without naming the business, which is not this owner's to know. It also refuses an
address with a registration still under review (`23505`, `0034`), because the claim
refuses that join for the same reason (decision 0023).

`business_invite_visitor` is the one read for a holder with no session: it is granted
to `app_user` directly, which is `noinherit` and cannot bypass RLS, so a connection
with no `set role` holds none of `authenticated`'s grants. It returns the link's
state and address, never the business, the role or the token; the application masks
the address before rendering it.

### categories

- id
- business_id
- name
- created_at

### products

- id
- business_id
- category_id
- name
- sku
- description
- unit_of_measure
- cost_price
- selling_price (nullable)
- reorder_level
- image_path (nullable)
- is_archived
- created_at
- updated_at

### suppliers

`lead_time_days` is the supplier-wide fallback; a `product_suppliers` row can
override it for one product.

- id
- business_id
- name
- contact_name
- email
- phone
- address
- notes
- lead_time_days (nullable, 0–365 calendar days)
- is_archived
- created_at
- updated_at

### product_last_price (view)

One row per business, product and supplier: the unit cost and `received_at` of the
most recent non-null receipt line, derived from `purchase_receipt_lines` joined to
its receipt and order. `security_invoker`, so it obeys the caller's RLS. The
product panel reads its last paid price from this view, so there is one definition
of the figure; price history is the same join without `DISTINCT ON`, read
newest-first with a limit. No price table exists and no backfill is needed.

### product_suppliers

Which suppliers can supply a product, and on what terms. This replaced
`products.supplier_id` and `products.supplier_sku` in migration `0019`.

- id
- business_id
- product_id
- supplier_id
- supplier_sku (nullable; the supplier's own code, unique per supplier,
  case-insensitive)
- lead_time_days (nullable, 0–365; overrides `suppliers.lead_time_days`)
- is_default
- created_at
- updated_at

Exactly one default is allowed per product, enforced by the partial unique index
`product_suppliers_one_default`. The default link is what the catalogue, inventory,
dashboard and stock report name. Every link is a supplier the product can be
ordered from, including alternates. `supplier_sku` lives here, not
on `products`, because the same product has a different code at each wholesaler.
The supplier's lead time remains the fallback when a link's value is null.

The product form requires a default supplier. A link can be removed only when it
is not the default and the product is not on an open order from that supplier.

### inventory_locations

Optional for the first prototype. Add only if the demo needs more than one stock location.

### stock_movements

- id
- business_id
- product_id
- location_id (nullable)
- movement_type (`opening`, `received`, `stock_in`, `stock_out`, `adjustment`)
- quantity_delta (signed numeric)
- reason (nullable)
- reference_type (nullable)
- reference_id (nullable)
- unit_cost (nullable)
- created_by (nullable)
- created_at

The movement ledger is the source of truth. Decide and document how opening balances and corrections are represented.

### purchase_orders

- id
- business_id
- supplier_id
- order_number
- status
- ordered_at (nullable)
- expected_delivery_at (nullable)
- notes
- created_at
- updated_at

### purchase_order_lines

- id
- business_id
- purchase_order_id
- product_id
- quantity_ordered
- unit_cost
- created_at
- updated_at

### purchase_receipts

- id
- business_id
- purchase_order_id
- received_at
- notes
- received_by (nullable)

### purchase_receipt_lines

- id
- business_id
- receipt_id
- purchase_order_line_id
- quantity_received
- unit_cost (nullable)

A receipt should generate the corresponding stock movement(s) within the same transaction.

## Integrity requirements

- Use numeric/decimal types for money, not floating-point.
- Quantities should support fractional units where relevant.
- Prevent negative ordered or received quantities.
- Prevent duplicate SKU within a business if that is the chosen business rule.
- Ensure all referenced records belong to the same business.
- Use foreign keys and appropriate delete/archive behaviour.
- Index common lookups: business_id, product_id, supplier_id, status, created_at, SKU, and foreign keys as appropriate.
- Define whether archived products can still appear in historical purchase orders and stock movements.
- Define a consistent purchase order status transition model.

## Stock calculation

Current stock should be derived from the sum of stock movement deltas for a product/location, or maintained as a cache that is transactionally updated and reconcilable.

Never let an ordinary product edit silently change stock quantity.

## Purchase receiving transaction

The receiving operation should:

1. Lock or otherwise safely coordinate the purchase order and relevant lines.
2. Validate the requested received quantities.
3. Insert a receipt and receipt lines.
4. Insert stock movements for actual received quantities.
5. Update any stock cache if one exists.
6. Recalculate line outstanding quantities and order status.
7. Commit atomically.

Test concurrent receiving and duplicate submission protection if feasible.

## Tenant isolation

Every query and mutation must be constrained by the user's business membership. Implement RLS policies and verify them with tests or controlled test accounts.
