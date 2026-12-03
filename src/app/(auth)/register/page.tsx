import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { inviteTokenSchema } from "@/lib/invite-input";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Create an account — Stk" };

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ invite?: string }>;
}) {
  const { invite } = await searchParams;
  const parsed =
    invite === undefined ? null : inviteTokenSchema.safeParse(invite);
  const inviteToken = parsed?.success ? parsed.data : undefined;
  const invalidInvite = invite !== undefined && inviteToken === undefined;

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
            {invalidInvite ? (
              <div className="flex flex-col gap-2">
                <PageHeader
                  size="sm"
                  title="This invitation link is not valid"
                  description="It may have been mistyped or revoked. Ask the owner for a new link."
                />
                <Link
                  href="/register"
                  className="text-[12px] underline hover:text-accent"
                >
                  Create an account without an invitation
                </Link>
              </div>
            ) : inviteToken ? (
              <>
                <PageHeader
                  size="sm"
                  title="Join your team"
                  description="This account joins the business that invited you. No business name is needed: the link decides which business, and the owner can see who joins."
                />
                <RegisterForm inviteToken={inviteToken} />
              </>
            ) : (
              <>
                <PageHeader
                  size="sm"
                  title="Create an account"
                  description="One account per business owner. We review every registration before the business opens."
                />
                <RegisterForm />
              </>
            )}
          </div>
        </div>
        {invalidInvite ? null : (
          <p className="mt-3 text-[11px] text-ink-faint">
            Already have an account?{" "}
            <Link href="/sign-in" className="underline hover:text-accent">
              Sign in
            </Link>
            .
          </p>
        )}
      </div>
    </main>
  );
}
