# 0020 Invite by link, locked to one address

- **Date:** 2026-12-03
- **Status:** Accepted
- **Context:** 0019 shipped the link as a bearer credential — whoever opened it
  first, signed in, joined — and recorded the typed-address alternative as
  considered and left out, with the note that an optional lock could arrive later
  as a nullable column checked in the claim. With the flow in use, the owner asked
  for the restriction itself: a link that any address can claim does not express
  who it was for, and forwarding it hands over a staff seat.
- **Decision:** Every invite link names exactly one email address, required when the
  link is minted and stored lowercased. `private.claim_business_invite` refuses any
  other account, before it writes `used_at`, so a forwarded link does not burn. The
  address is shown to whoever holds the link in masked form only, because the token
  travels and should not publish a full address.
- **Approved by:** Project owner, 2026-12-03.
- **Amends:** 0019, whose "why a bearer link" section called the typed address a
  mistake the owner can make without adding a control the database can enforce. This
  decision took the other side of that trade knowingly.

## What the claim enforces

`business_invites.email` is set for every link minted now; it is nullable so the
links minted before this decision keep working until they expire. The claim:

1. refuses a used or expired link (`22023`);
2. reads the caller's `auth.users.email` and refuses the link when the normalised
   account address is not the stored one (`28000`), **before** any write;
3. applies the one-employment rule unchanged (`23505`).

The order is deliberate: the address identifies the link's holder, so it is answered
before the membership rule, and the refusal is raised before `used_at` so the person
the link names can still use it after someone else has opened it.

## Where the holder sees the address

- **Signed in:** `private.business_invite_preview` returns the address and a
  `wrong-email` status, so the page says which address the link is for instead of
  offering a Join button that would fail.
- **Signed out:** `private.business_invite_visitor` is the only database read
  available without a session. It runs as `app_user` with no `set role`, which is
  `noinherit` and cannot bypass RLS, so that session holds none of `authenticated`'s
  grants and `auth.uid()` is null; the function is granted to the role directly and
  returns only the link's state and address — never the business, the role or the
  token.
- **At registration:** the action compares the typed address with the link's before
  calling Supabase, so a mistyped address does not spend a confirmation email and
  leave an account nobody can join with. The error names the masked address.
- **After confirmation:** a claim refusal caused by the address lands on
  `/invite/failed?reason=email`, which says the address was the problem rather than
  the link.

## How much of the address is shown

The mask keeps the first and last characters of the local part and the whole domain:
`codemen.salman+staff2@gmail.com` reads `cod•••ff2@gmail.com`. A single leading
character (`c•••@gmail.com`) is too coarse to be useful — the part that distinguishes
a person's own accounts sits at the end of the local part, and `gmail.com` identifies
nobody — so the person it names could not tell the link was theirs, nor could a
wrong-account holder tell it was not. The middle is dropped because the token
travels. The owner sees the full address on their own card, which is the address
they typed.

## Consequences

- A typo by the owner produces a link nobody can claim, found only when the person
  says it does not work. Revoke and mint again; the card supports both.
- The address is not written to the activity log. The feed is readable by staff, and
  the person a pending link names is not a member yet; the owner's list shows it.
- The owner's list now returns the address, so an active link reads "for
  `dana@example.com`" rather than "Staff link".
- Links minted before 0030 have no address and keep the 0019 behaviour until they
  expire or are revoked; nothing was backfilled, because the addresses were never
  known.
- The mailer limit is unchanged and still decides whether an outside address can
  prove itself (D2). The lock decides which account may join, not whether the
  confirmation arrives.

## Verification

- Unit tests cover the address schema's trim and lowercasing, the comparison and the
  masked form.
- Database tests cover: a mint without an address or with a malformed one is refused;
  the list returns the address; the claim refuses the wrong address with `28000` and
  leaves `used_at` null; the right address is accepted whatever case the account
  stored; and a visitor with no identity reads the state and address through
  `app_user` while every other function stays closed to it.
- The screens are exercised in a browser only when `docs/implementation-status.md`
  says so; nothing else is claimed.
