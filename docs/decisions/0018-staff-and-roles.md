# 0018 Staff and roles

- **Date:** 2026-12-03
- **Status:** Accepted
- **Context:** The written scope excluded roles beyond a read-only viewer
  (`docs/product-requirements.md`, `docs/product-scope.md`,
  `docs/technical-architecture.md`) and recorded that managing members was not
  built (`docs/decisions/0013-approval-attach-or-create.md`). The product need is
  the one in `docs/personas.md`: the owner answers for the money, while a staff
  member runs the stock from a phone. A staff login must not be able to read
  prices, costs, order totals or stock value.
- **Decision:** Keep three tenant roles — `owner`, `staff`, `viewer` — and make
  money owner-only. Staff operates the stock and edits the catalogue without
  prices. Viewers stay read-only. People are attached to a business only from the
  platform-admin panel; there is no invitation flow in the tenant app. Owners may
  change an existing member's role or remove them, guarded by a last-owner rule.
- **Approved by:** Project owner, 2026-12-03 (D3 chosen as platform-admin-only
  attachment; other decisions taken as recommended in `local/staff-roles/scope.html`).

## The role matrix

| Capability                                                      | Owner      | Staff                                   | Viewer          |
| --------------------------------------------------------------- | ---------- | --------------------------------------- | --------------- |
| See any price, cost, stock value, order total or valuation      | Yes        | Never                                   | Never           |
| Export a report (CSV)                                           | Any report | Quantity-only reports, no money columns | No              |
| Stock in / out / wastage / adjustment                           | Yes        | Yes                                     | No              |
| Receive a delivery, count a stocktake                           | Yes        | Yes                                     | No              |
| Create or edit products, suppliers, categories                  | Yes        | Yes, with price fields absent           | No              |
| Import a CSV                                                    | Yes        | No — the file carries prices            | No              |
| Create, send or cancel a purchase order; create a reorder draft | Yes        | No                                      | No              |
| Rename the business, change roles, remove a member              | Yes        | No                                      | No              |
| Read the member roster                                          | Yes        | Yes (read-only)                         | Yes (read-only) |

Money means `cost_price`, `selling_price`, `unit_cost`, stock value, order value,
outstanding value and the valuation report. Quantities, reasons, dates and history
are not money and stay visible to staff.

## Enforcement

- **One place decides.** `src/lib/permissions.ts` exposes the role predicates the
  screens and actions use. A screen does not spell `role !== "viewer"` by hand for
  money.
- **The query omits the column.** A list, panel, report or dashboard read for a
  non-owner does not select the money columns, and the panel payload does not carry
  them. Hiding a value in a component after reading it is the defect recorded in
  `docs/known-limitations.md`, not the pattern.
- **The server refuses the write.** A staff product save leaves the stored prices
  untouched; an import, order write or reorder draft is refused in the action as
  well as by RLS. Receiving uses the stored order-line cost and never accepts a
  cost from the browser.
- **Membership writes go through definer functions.** `private.change_member_role`
  and `private.remove_member` check the owner role, keep at least one owner,
  write the activity event in the same transaction, and are the only supported
  path. Role and removal events use `member.role_changed` and `member.removed` with
  entity type `member`. The role change names the person and keeps the pair in
  `detail` (`from`, `to`), which the feed draws as two role tags; the roles are not
  spelled out in the sentence (0039).

## Attachment and removal

- **Adding a person stays in the platform-admin panel.** A reviewer attaches an
  approved applicant to an existing business as staff or viewer (0013). The tenant
  app has no invite form, no pending invitation, no token and no mail provider.
  This is deliberate: an invitation link would be a bearer credential for a
  business's stock data, and email delivery belongs behind Gate D.
  **Amended 2026-12-03 by decision 0019:** an owner now mints a single-use link in
  Settings and hands it over themselves. The bearer-credential risk is accepted and
  bounded there (one use, seven days, revocable, hash-only storage); email delivery
  is still out of scope, which is why the owner is the courier.
- **Owners manage the people already there.** Settings shows the roster. An owner
  may change a role between owner, staff and viewer, or remove a member.
- **A business keeps one owner.** Demoting or removing the only owner is refused
  by the database function and explained in the UI.
- **Removal deletes the membership.** Stock movements, receipts and counts stay
  attributed to the user id; the activity log records who removed them. There is
  no suspended state.

## Consequences

- This reverses the exclusions in the PRD, the one-page scope and the architecture
  file; those documents now point here.
- Existing staff logins lose costs and values they can see today. That is the point
  of the decision, and it is a behaviour change for the demo walkthrough.
- A staff product edit that omits prices must not overwrite them. The update path
  preserves the stored prices instead of writing null or zero.
- Reports still show the same rows to staff; only the money columns and the
  valuation view differ. An export follows the screen.
- A fourth role (a manager who sees prices) remains additive: `role` is text with
  a check constraint, and adding a value is a one-line migration. It is not built
  because nobody asked for it and every extra role is another rule to learn.
- Emailed invitations, expiry sweeps and a member's own account screen stay out of
  scope until after Gate D.

## Slices

| Slice | What ships                                                                                                                                   |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| S0    | This record and the documentation corrections. No code.                                                                                      |
| S1    | Owner-only prices in queries, panels, forms, exports and the valuation notice; the permission helper; staff writes preserved without prices. |
| S2    | The Settings team card, owner role changes and removal, the last-owner guard, membership activity and the definer functions.                 |
| S3    | Imports owner-only; the remaining catalogue write paths checked against the price rule.                                                      |

## Verification

- Unit tests cover the role predicates and the CSV shapes each role receives.
- Database tests cover the definer functions: staff cannot change a role or remove
  a member, the last owner cannot be demoted or removed, a removal deletes the row
  and writes the activity event, and two tenants stay isolated.
- The screens are exercised in the running app for owner, staff and viewer; the
  claims in `docs/implementation-status.md` name what was run.

## Docs this changes

- `docs/product-requirements.md`, `docs/product-scope.md`,
  `docs/technical-architecture.md`, `docs/decisions/0007-gate-c-approval.md`,
  `docs/decisions/0013-approval-attach-or-create.md`,
  `docs/known-limitations.md`, `docs/database-schema.md`,
  `docs/implementation-status.md`.
