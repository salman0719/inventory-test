import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import {
  INVITE_ROLE_LABELS,
  invitePath,
  inviteTokenSchema,
  maskInviteEmail,
} from "@/lib/invite-input";
import { previewInvite, previewInviteForVisitor } from "@/lib/invites";
import { getSessionUser } from "@/lib/session";
import { AcceptInviteForm } from "./accept-form";

export const metadata: Metadata = { title: "Invitation — Stk" };

/**
 * Where an invite link lands.
 *
 * The link names one address (decision 0020), so the page says which address it is
 * for before any account is created — masked, because the token can be forwarded and
 * it should not publish who was invited. Signed out, a visitor with no session is what
 * the `business_invite_visitor` function exists for: it is the only database read
 * available without sign-in, and it returns the address but not the business or the
 * role, which stay hidden until sign-in as decision 0019 chose.
 *
 * Signed in, the page shows what the link is for and one button, or says plainly that
 * this account is not the one it names. The token stays in the path until the claim,
 * and the database re-checks it there.
 */
export default async function InvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ reason?: string }>;
}) {
  const { token } = await params;
  const { reason } = await searchParams;
  const parsed = inviteTokenSchema.safeParse(token);
  const user = await getSessionUser();

  if (!parsed.success) {
    return (
      <Shell>
        {reason === "email" ? (
          <Notice
            title="That was a different address"
            body="The invitation is for another email address. Sign in with that one, or ask the owner for a link to this address."
          />
        ) : (
          <Notice
            title="This link is not valid"
            body="It may have been mistyped, or revoked by the owner. Ask them for a new one."
          />
        )}
      </Shell>
    );
  }

  const inviteToken = parsed.data;
  const signedIn = user ? await previewInvite(user.id, inviteToken) : null;
  const visitor = user ? null : await previewInviteForVisitor(inviteToken);
  const status = signedIn?.status ?? visitor?.status ?? "invalid";

  const masked =
    signedIn?.status === "wrong-email"
      ? maskInviteEmail(signedIn.email)
      : signedIn?.status === "active" && signedIn.email
        ? maskInviteEmail(signedIn.email)
        : visitor?.status === "active" && visitor.email
          ? maskInviteEmail(visitor.email)
          : null;

  return (
    <Shell>
      {status === "invalid" ? (
        <Notice
          title="This link is not valid"
          body="It may have been mistyped, or revoked by the owner. Ask them for a new one."
        />
      ) : status === "used" ? (
        <Notice
          title="This link has been used"
          body="An invite works once. Ask the owner for a fresh link if you still need access."
        />
      ) : status === "expired" ? (
        <Notice
          title="This link has expired"
          body="Invite links last seven days. Ask the owner to make another."
        />
      ) : !user && visitor?.status === "active" ? (
        <>
          <PageHeader
            size="sm"
            title="You have been invited"
            description="This link adds one person to a business. Create an account with it, or sign in if you already have one."
          />
          {masked ? (
            <p className="text-[12px] text-ink-muted">
              It is for <span className="font-medium text-ink">{masked}</span>.
              Create the account with that address: any other one is refused.
            </p>
          ) : null}
          <div className="flex flex-col gap-2">
            <ButtonLink
              href={`/register?invite=${inviteToken}`}
              size="lg"
              variant="primary"
            >
              Create an account
            </ButtonLink>
            <ButtonLink
              href={`/sign-in?next=${encodeURIComponent(invitePath(inviteToken))}`}
              size="lg"
              variant="secondary"
            >
              Sign in
            </ButtonLink>
          </div>
          <p className="text-[11px] text-ink-faint">
            The confirmation email still has to be opened: it proves the address
            is yours, not that the owner knows it.
          </p>
        </>
      ) : signedIn?.status === "wrong-email" ? (
        <>
          <PageHeader
            size="sm"
            title={`Join ${signedIn.businessName}`}
            description={`This link is for ${maskInviteEmail(
              signedIn.email,
            )}. You are signed in to a different account, so it cannot be used from here.`}
          />
          <p className="text-[12px] text-ink-muted">
            Sign out, then sign in with that address — or ask the owner for a
            link to this account instead.
          </p>
        </>
      ) : signedIn?.status === "active" ? (
        <>
          <PageHeader
            size="sm"
            title={`Join ${signedIn.businessName}`}
            description={`This link adds you to ${signedIn.businessName} as ${
              INVITE_ROLE_LABELS[signedIn.role]
            }. It works once.`}
          />
          <AcceptInviteForm
            token={inviteToken}
            businessName={signedIn.businessName}
            roleLabel={INVITE_ROLE_LABELS[signedIn.role]}
          />
          {masked ? (
            <p className="text-[11px] text-ink-faint">
              It is for {masked}, the address on this account.
            </p>
          ) : null}
          <p className="text-[11px] text-ink-faint">
            One account can work in one business. If this account already
            belongs to another, remove it there first.
          </p>
        </>
      ) : null}
    </Shell>
  );
}

/** The centred card every state of the link shares. */
function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-panel px-4 py-10">
      <div className="w-full max-w-[420px]">
        <div className="mb-3 flex items-baseline gap-2">
          <span className="text-[17px] font-bold tracking-tight">Stk</span>
          <span className="text-[11px] uppercase tracking-[0.07em] text-ink-muted">
            Inventory
          </span>
        </div>

        <div className="rounded border border-line bg-surface p-5">
          <div className="flex flex-col gap-4">{children}</div>
        </div>
      </div>
    </main>
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-[15px] font-semibold">{title}</h1>
      <p className="text-[12px] text-ink-muted">{body}</p>
      <a href="/sign-in" className="text-[12px] underline hover:text-accent">
        Go to sign in
      </a>
    </div>
  );
}
