# 0024 — Invitation activity is the owner's, not the team's

- **Date:** 2026-12-04
- **Status:** Accepted (amended 2026-12-04: the join names the person, so it is shown to everyone)
- **Context:** The activity feed reads through `private.activity_feed`, which returned
  every `activity_log` row the caller's role could see in the business. The invite
  slice writes three rows there: `invite.created` ("Created an invite link for
  <address>"), `invite.revoked` ("Revoked the invite link for <address>") and
  `invite.claimed` ("<address> joined through an invite link"). Staff and viewers
  therefore read which addresses an owner had invited, when each link was minted and
  when it was pulled — hiring information about people who are not on the team yet,
  which the roster itself never shows them. Filtering in the feed component was
  rejected: the rows would still leave the database and reappear in any other reader
  of the function.
- **Decision:**
  1. `0035_activity_invites_owner_only.sql` recomputes the caller's owner status
     inside the function (`private.has_role(p_business_id, ARRAY['owner'])`) and
     drops `invite.created` and `invite.revoked` rows for anyone who is not an owner.
  2. `invite.claimed` stays visible to every member, because a teammate joining is
     something the team should see, but its stored sentence names the address that
     accepted. For non-owners the function replaces the summary with
     "A teammate joined through an invite link."; owners keep the stored sentence.
     (Superseded on 2026-12-04 by the amendment below: the sentence names the person
     and every member reads it.)
  3. The three invite actions are added to `ACTIVITY_ACTIONS` and the entity type is
     `invite`, so the feed has a label for them rather than rendering a raw action
     key. `invite.claimed`'s label is "Invite link accepted".
  4. The rule lives in the read, so a later writer of an invite row cannot widen it,
     and the existing owners-only role checks on the invite actions themselves are
     unchanged.
- **Consequences:** A non-owner's feed is shorter by two kinds of row and still shows
  joins, with no address. `tests/db/activity-log.test.ts` writes the three events as
  the owner and asserts, for the owner, a staff member and a viewer, which rows each
  may read — the owner sees all three, and staff and viewers see the claim alone,
  with no mint or revoke row. Adding a fourth invite action means adding it to the
  filter or deciding it is public.
- **Amendment, 2026-12-04:** The neutral sentence hid the newcomer from the team,
  which is not what "someone joined" should mean. `0036_member_names.sql` makes the
  claim record the joiner's name (`raw_user_meta_data ->> 'full_name'`, the same
  field the join form fills) instead of the local part of their address, rewrites the
  rows written before it, and drops the rewrite from the read: the stored sentence
  names a person now, not an address, so every member may read it. Mint and revoke
  stay owner-only. The same migration gives the roster a `full_name` and the team
  card shows it, falling back to the local part for an account that never gave one.
  The byline the feed renders beside every summary was still the actor's address local
  part, so a join read "… · codemen.salman+staff2" however the summary was worded;
  `0038_activity_actor_name.sql` returns the actor's name there too, and no address
  leaves the database through the feed.
  Amending 0024's own rewrite was the smaller change than adding a second,
  name-shaped sentence only non-owners would see: two readers of one row, agreeing on
  what it says, is one rule to keep.
