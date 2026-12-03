# 0021 — Refuse an invite for an address that already holds a membership

- **Date:** 2026-12-03
- **Status:** Accepted
- **Context:** 0019 and 0020 mint a link for one address and let the claim enforce the
  one-employment rule. Nothing checked that rule at the mint, so an owner could make a
  link for someone who was already in the business, or already worked somewhere else.
  That link was real: it counted against the ten active links, the signed-in page
  offered “Join”, and the claim then refused it with `23505` — before writing
  `used_at`, so it survived as an active link nobody could ever claim. The claim's
  refusal was also flattened into one generic sentence on the way out, so the
  same-business case was told to remove an account from the business it already
  belonged to.
- **Decision:**
  1. `private.create_business_invite` looks the address up in `auth.users` joined to
     `business_members` and raises `23505` before inserting anything. In this business
     it says `That address is already in this business.`; in another it says that the
     address already works in another business, and names none: the owner holding the
     form is not entitled to know another employer. The claim's message does name the
     business, because there the reader is the member.
  2. A refusal writes no invite row, logs no `invite.created` event and spends no
     active slot.
  3. `claimInviteByHash` passes the function's own `message` through instead of
     substituting a fixed sentence; the generic line is only a fallback.
- **Why at the mint rather than only at the claim:** the owner is the one who can act
  on it — a different address, a removal first, or no invite at all — and they are
  already looking at the form. The person who opened the link can only report it back.
- **Consequences:** The refusal arrives while the owner is typing the address they
  want, and no dead link exists afterwards. The check is a point-in-time read: if the
  address becomes a member after the link is minted, the claim still refuses it with
  `23505` before `used_at`, and the link sits unclaimed until it is revoked or expires.
  Links minted before `0032` keep that behaviour too.
