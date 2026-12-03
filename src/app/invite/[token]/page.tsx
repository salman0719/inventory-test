import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import {
  INVITE_ROLE_LABELS,
  inviteTokenSchema,
  invitePath,
} from "@/lib/invite-input";
import { previewInvite } from "@/lib/invites";
import { getSessionUser } from "@/lib/session";
import { AcceptInviteForm } from "./accept-form";

export const metadata: Metadata = { title: "Invitation — Stk" };

/**
 * Where an invite link lands.
 *
 * Signed out, it offers the two ways in and keeps the token in the path, so the
 * person returns to the link after confirming their address. Signed in, it shows
 * what the link is for and one button; the token stays in the path until the claim,
 * and the database re-checks it there.
 */
export default async function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const parsed = inviteTokenSchema.safeParse(token);
  const user = await getSessionUser();

  const preview =
    parsed.success && user ? await previewInvite(user.id, parsed.data) : null;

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
          <div className="flex flex-col gap-4">
            {!parsed.success || preview?.status === "invalid" ? (
              <Notice
                title="This link is not valid"
                body="It may have been mistyped, or revoked by the owner. Ask them for a new one."
              />
            ) : preview?.status === "used" ? (
              <Notice
                title="This link has been used"
                body="An invite works once. Ask the owner for a fresh link if you still need access."
              />
            ) : preview?.status === "expired" ? (
              <Notice
                title="This link has expired"
                body="Invite links last seven days. Ask the owner to make another."
              />
            ) : !user ? (
              <>
                <PageHeader
                  size="sm"
                  title="You have been invited"
                  description="This link adds one person to a business. Create an account with it, or sign in if you already have one."
                />
                <div className="flex flex-col gap-2">
                  <ButtonLink
                    href={`/register?invite=${parsed.data}`}
                    size="lg"
                    variant="primary"
                  >
                    Create an account
                  </ButtonLink>
                  <ButtonLink
                    href={`/sign-in?next=${encodeURIComponent(invitePath(parsed.data))}`}
                    size="lg"
                    variant="secondary"
                  >
                    Sign in
                  </ButtonLink>
                </div>
                <p className="text-[11px] text-ink-faint">
                  The confirmation email still has to be opened: it proves the
                  address is yours, not that the owner knows it.
                </p>
              </>
            ) : preview?.status === "active" ? (
              <>
                <PageHeader
                  size="sm"
                  title={`Join ${preview.businessName}`}
                  description={`This link adds you to ${preview.businessName} as ${
                    INVITE_ROLE_LABELS[preview.role]
                  }. It works once.`}
                />
                <AcceptInviteForm
                  token={parsed.data}
                  businessName={preview.businessName}
                  roleLabel={INVITE_ROLE_LABELS[preview.role]}
                />
                <p className="text-[11px] text-ink-faint">
                  One account can work in one business. If this account already
                  belongs to another, remove it there first.
                </p>
              </>
            ) : null}
          </div>
        </div>

        <p className="mt-3 text-[11px] text-ink-faint">
          Wrong account?{" "}
          <Link href="/sign-in" className="underline hover:text-accent">
            Sign in as someone else
          </Link>
          .
        </p>
      </div>
    </main>
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-[15px] font-semibold">{title}</h1>
      <p className="text-[12px] text-ink-muted">{body}</p>
      <Link href="/sign-in" className="text-[12px] underline hover:text-accent">
        Go to sign in
      </Link>
    </div>
  );
}
