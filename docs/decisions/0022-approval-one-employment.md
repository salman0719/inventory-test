# 0022 Approval respects one employment per account

- **Date:** 2026-12-03
- **Status:** Accepted
- **Context:** Decision 0019 says one account holds one employment relation: a staff
  or viewer membership may not coexist with any other membership, while several owned
  businesses stay allowed. The invite claim enforces that. The approval queue did
  not: `0011_approval_attach_business.sql` creates a business and an owner membership
  when no target is given, without reading the account's existing memberships. An
  account that joined a team through an invite and had also filed a registration was
  therefore approved as the owner of a second business, and the app then had one
  account with two employers. A rolled-back probe reproduced it before this decision.
- **Decision:** `private.approve_signup_request` enforces the same rule as the claim.
  Attaching as staff or viewer is refused (`23505`) when the account belongs to a
  different business, and opening a new business is refused when the account is staff
  or viewer anywhere. An owner may be approved as the owner of another business, and a
  member already attached to the target business keeps their existing role. Both this
  function and `private.claim_business_invite` take a transaction-scoped advisory lock
  on the account before reading memberships, so two concurrent grants for one account
  cannot both read "no membership".
- **Approved by:** Project owner, 2026-12-03.
- **Related:** amends nothing; it closes a gap between 0019's rule and 0011's
  implementation.

## Why not a unique index

A unique index on `business_members(user_id)` would enforce the rule for every write
path at once, and it was the first option considered. It is wrong here: decision 0019
allows several owned businesses, and the seed account already owns two. A partial
index over `role in ('staff', 'viewer')` would catch two staff rows but not the
owner-plus-staff combination that this decision is about, and it would surface as a
raw constraint violation rather than the sentence the reviewer needs. The rule is a
property of the pair of rows, so it lives in the two functions that grant membership;
the lock is what makes the read-then-insert safe.

## Consequences

- The reviewer sees "That account already belongs to a business. One account can work
  in one business; remove it there first." — the claim's sentence — instead of a
  generic failure. A new business for an employed account reads "That account already
  works in another business, so it cannot be approved as the owner of one."
- A refusal leaves the registration `pending` and writes no business and no
  membership.
- The advisory lock is keyed on the account, not the business, so it serialises the
  grants that must be serialised. A hash collision only makes two unrelated grants
  wait.
- Removal is still the fix: the owner removes the membership in the business the
  account is in, then the registration can be approved.

## Verification

- `tests/db/approval-attach.test.ts` covers: an attach refused for an account that
  works elsewhere, with the request left pending; a new business refused for an
  employed account with the business count unchanged; and an owner still approved as
  the owner of a second business.
- `tests/unit/admin-input.test.ts` covers the `23505` mapping to the screen's own
  sentence.
