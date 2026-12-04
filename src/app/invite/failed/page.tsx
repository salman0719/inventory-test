import type { Metadata } from "next";
import { InviteNotice, InviteShell } from "@/components/invite-shell";
import {
  inviteFailureReasonSchema,
  type InviteFailureReason,
} from "@/lib/invite-input";
import { getSessionUser } from "@/lib/session";

export const metadata: Metadata = { title: "Invitation — Stk" };

/**
 * Where a claim that failed after the address was confirmed lands.
 *
 * It is its own route, not a state of `/invite/<token>`: the claim runs after the
 * confirmation link, when the raw token is gone and only its hash was kept, so there
 * is no token to render and no link state left to read. What is known is the reason
 * the database gave, and each reason has a different fix — a second employment, a
 * registration still under review, a link that is spent, or an address that was not
 * the one the link names. Telling them all "this link is not valid" sent a person
 * refused over their own account after a new link that would fail the same way.
 *
 * `?reason=` is parsed against the closed set and never printed: an absent or unknown
 * value is the generic invalid link, which is also what a refused token with no
 * explanation deserves.
 */
const FAILURES: Record<InviteFailureReason, { title: string; body: string }> = {
  // 28000: the account that confirmed is not the address the link names (0020). The
  // link is not burned by that refusal, so signing in as the right account works.
  email: {
    title: "That was a different address",
    body: "The invitation is for another email address. Sign in with that one — the link is still unused — or ask the owner for a link to this address.",
  },
  // 23505 on a second employment. Nothing needs minting: leaving the business the
  // account is in is the whole fix, and the link survives it.
  member: {
    title: "This account already works in a business",
    body: "One account can work in one business, so it cannot join a second one. If this is the business it should be in, ask its owner to remove this account in Settings → Team and open the link again: it is only used up once it is claimed.",
  },
  // 23505 on a `signup_requests` row under review, which 0033 refuses to approve
  // alongside a membership. Waiting for the decision is the fix, not a new link.
  pending: {
    title: "Your own registration comes first",
    body: "This account has a business registration waiting for review. One account can own a business or work in one, not both, so the join waits until that decision is made. The link is still unused: open it again after that, or ask for a new one if it has expired.",
  },
  // 22023 for both an expiry and a second use: neither has a fix on the link.
  expired: {
    title: "This link has expired or was already used",
    body: "An invite lasts seven days and works once. Ask the owner for a new one — nothing on this page can make the old link work again.",
  },
  invalid: {
    title: "This link is not valid",
    body: "It may have been mistyped or withdrawn by the owner. Ask them for a new one.",
  },
};

export default async function InviteFailedPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const { reason } = await searchParams;
  const parsed = inviteFailureReasonSchema.safeParse(reason);
  const failure = FAILURES[parsed.success ? parsed.data : "invalid"];

  // The refusal happens after confirmation, so most visitors here hold a session. A
  // signed-out one is there because the join form found the link spent; sign-in is
  // the right way out for them.
  const user = await getSessionUser();

  return (
    <InviteShell>
      <InviteNotice
        title={failure.title}
        body={failure.body}
        action={user ? { href: "/", label: "Go to your account" } : undefined}
      />
    </InviteShell>
  );
}
