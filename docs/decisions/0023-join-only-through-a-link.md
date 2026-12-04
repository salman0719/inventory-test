# 0023 — Joining happens only through a link, never through business registration

- **Date:** 2026-12-04
- **Status:** Accepted (amended 2026-12-04: the refusal page carries the claim's reason)
- **Context:** 0019–0021 gave an owner an invite link bound to one address, but the
  joiner's form was still a mode of `/register`, the page that files a business
  registration. Three ways back onto that page were left open:
  1. `/register?invite=…` was the link's own “Create an account” target, so a joiner
     was one page away from the owner's form.
  2. An invalid or revoked link rendered “Create an account without an invitation”,
     which is exactly the business registration a joiner has no use for.
  3. The wait screen's “no registration” state — where a signed-in account with no
     membership lands — offered **Sign out and register**, the owner's form.
     A joiner who took any of them filed a `signup_requests` row for a business nobody
     asked for, and then either joined the team anyway (staff in one place, a pending
     owner registration in another) or was refused at approval by `0033`, leaving the
     admin to unwind it. Separately, links minted before `0030_invite_email_lock.sql`
     name no address and are still pure bearer links: whoever opens one, signed in,
     joins, whatever address they hold.
- **Decision:**
  1. `0034_invite_join_only.sql` expires every link that still has no stored address,
     and the claim, the signed-in preview and the anonymous visitor report such a link
     as expired rather than active. The mint has required an address since `0030`, so
     no new unbound link can exist, and a row restored from an older dump is refused
     by the function even if the statement could not see it.
  2. Creating an account to join is its own route, `/join/<token>`. It asks for name,
     email and password and nothing else, files no registration, and has no way into
     `/register`. The signed-out link page points there, and `/register?invite=…` is
     redirected there so a link already handed out cannot land on the owner's form.
  3. `/register` is the owner's registration alone: one shape, no invite parameter,
     and no “Create an account without an invitation” path out of a refused link.
  4. The wait screen's “no registration” state explains that staff join through the
     owner's link. The **Sign out and register** button and its action are removed;
     plain sign-out stays, because an owner can still register after leaving.
  5. An account with a `signup_requests` row under review cannot claim an invite
     (`23505`), and an owner cannot mint a link for an address in that state. The
     claim's refusal is the same conflict `0033` refuses at approval — one account
     cannot own a new business and be staff in another — caught where the person can
     still choose, and it raises before `used_at`, so the link survives the decision.
  6. A claim refused after confirmation carries its reason into `/invite/failed`, which
     is now a route of its own. It had been resolving to the invalid-token state of
     `/invite/<token>` — the literal `failed` parsed as a token — so every refusal read
     “This link is not valid”, including the two the person could actually do
     something about. The reason is all that is known at that point: the raw token is
     gone once the confirmation link is opened and only its hash was kept. `?reason=`
     names one of five cases and is parsed against a closed set, never printed: the
     address (`28000`); a second employment and a registration under review (both
     `23505`, told apart by the caller's own `signup_requests` row, which the claim
     checks before memberships); an expired or already-used link (`22023`, one page
     because neither has a fix on the link); and the generic invalid link.
- **Why not just let the approval refuse it:** by then the person believes they have
  joined, the owner believes the seat is filled, and the queue holds a request that
  can only be rejected. The refusal costs one sentence at the join and leaves the
  queue honest. The mint-side refusal follows decision 0021: the owner is holding the
  form and can still choose another person, so no dead link is created.
- **Consequences:**
  - One address, one purpose: an account either registers a business or joins one,
    and the route decides which. The two forms no longer share code, so a change to
    one cannot quietly change the other.
  - A person who already filed a registration must finish or have it withdrawn before
    a link will join them. The refusal says so; nothing is written and the link is not
    burned.
  - A refusal now names the one thing to fix. Someone stopped by their own account —
    a second employment, or a registration still under review — is no longer sent
    after a new link, which the claim would refuse the same way; both pages say the
    link is still unused, because the refusal raises before `used_at`.
  - The address refusal is the one case whose fix is a different account, so its
    notice signs out before showing the sign-in form: a signed-in browser is
    redirected away from `/sign-in`, so a link alone would have bounced back to the
    app. Masking the invited address happens on the server — a client component's
    props are serialised into the response — because the token can be forwarded.
  - A link made before the address lock keeps its business and role in the list but is
    expired everywhere; the owner mints a new one.
  - The wait screen no longer offers a one-click way to register a business from a
    signed-in account. Signing out first is the remaining path, which the copy states.
