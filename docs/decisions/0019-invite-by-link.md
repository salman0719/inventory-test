# 0019 Invite by link

- **Date:** 2026-12-03
- **Status:** Accepted, amended by 0020, 0021 and 0023
- **Context:** Decision 0018 deliberately had no invitation flow: people were
  attached only in the platform-admin panel, because the project holds no mail
  provider and the built-in Supabase mailer refuses addresses outside the
  organisation (D2). That left no way for an owner to add a real staff member
  themselves. The registration form also asks for a business name, so a joiner had
  to invent one, which is how “Walkthrough Staff Cafe” reached an approved queue row
  with no business behind it.
- **Decision:** An owner mints a single-use invite link in Settings → Team, copies
  it and hands it over. The link is shown once, carries the business and a role of
  staff or viewer, expires after seven days, can be revoked, and only its SHA-256 is
  stored. Opening it signed out offers registration (no business fields) or sign-in;
  the claim happens after the address is confirmed. One account holds one employment
  relation: a staff or viewer membership may not coexist with any other membership,
  while several owned businesses stay allowed.
- **Approved by:** Project owner, 2026-12-03.

## Why a bearer link

The owner is the courier because the system cannot be. A link that travels through
chat or paper is a capability: whoever opens it first, signed in, joins. That is
accepted, and bounded: one use, seven days, ten active links per business, revocable
in the same card, and every mint, revoke and claim writes an activity event with
`entity_type = 'invite'`. The page also says plainly that the link works once.

The alternative — the system emails the invitee — needs custom SMTP, which is D2 and
not built. Binding the link to a typed email was considered and left out: it adds a
mistake the owner can make without adding a control the database can enforce. An
optional “lock to this address” can be added later without changing the table's
shape (a nullable `email` column checked in the claim).

**Amended 2026-12-03 by 0020:** the lock was added, and made required rather than
optional — every link names one address, stored in that nullable column, and the
claim refuses any other account. The rest of this decision still stands.

## Membership rule

`private.claim_business_invite` refuses when the account already has **any**
membership. Two owners of two businesses remain possible, because the switcher
exists for that; a person who owns one business cannot be staff in another, and a
staff member cannot join a second business. The refusal names the business they
belong to, because the fix is a removal, not a retry.

## Flow

| Step          | Signed out                                                                                                                | Signed in                                                              |
| ------------- | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Open the link | Business name is not shown; the page offers **Create an account** (`/join/<token>`) and **Sign in** (`next=/invite/…`)    | `/invite/<token>` shows the business and role, and one **Join** button |
| Join          | Registration asks for name, email, password only; the invite hash travels in the sign-up metadata                         | The button claims the link and lands on the dashboard                  |
| Confirm       | `/auth/confirm` claims the link after the address is proved; a refusal lands on `/invite/failed`, never a silent redirect | —                                                                      |

## Consequences

- The token is the credential, not the address: the owner must send it privately and
  revoke it if it goes astray. The UI says so.
- The invitee still needs their own confirmation email. Custom SMTP (D2) remains the
  blocker for a real outside address, and locally the confirmation writes the local
  auth shim, not hosted GoTrue.
- Staff no longer need a business name, so the phantom-registration path stops being used. Decision 0023 finished the removal once this path was proven: `/join/<token>` is the only registration a joiner sees, and `/register` files a business registration alone.
- `business_invites` has RLS enabled with no policies and no grants; the four
  `private.business_invite_*` functions are the only reads and writes.
- The invite list never shows a token again: losing the link means revoking it and
  minting another.

## Slices

| Slice | What ships                                                                                                                                      |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| S4    | `0029_business_invites.sql`: the table, create/list/revoke/preview/claim, the three invite events, the 10-link cap and the one-membership rule. |
| S5    | Settings → Team: the owner's invite card (role, mint, copy once, revoke, active list).                                                          |
| S6    | `/invite/<token>` landing, the invite mode of registration (no business fields), the claim on confirmation and the headed failure page.         |

## Verification

- Unit tests cover the token shape, hashing, expiry, the path and the schemas.
- Database tests cover: owner mints and logs; staff refused; ownership refused;
  the cap; a claim adds exactly one membership, marks the link used and logs it;
  second use, expiry, an existing member and an owner of another business are all
  refused; revoke removes an unused link only; the list is owner-only and carries no
  token; preview reports active and invalid.
- The screen is exercised in a browser only when `docs/implementation-status.md`
  says so; nothing else is claimed.
