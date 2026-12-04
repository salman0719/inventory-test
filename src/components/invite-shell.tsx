import type { ReactNode } from "react";

/**
 * The centred card every state of an invite link shares.
 *
 * The link page and the join page are separate routes now, and both have to look like
 * the same handover: one card, the same wordmark, the same single way out of a refusal.
 */
export function InviteShell({ children }: { children: ReactNode }) {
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

/**
 * A link that cannot be used, with the one action that helps.
 *
 * Sign-in is the right way out for a signed-out holder; a person who is already
 * signed in — the claim runs after confirmation, while a session exists — is offered
 * their account instead, through `action`.
 */
export function InviteNotice({
  title,
  body,
  action = { href: "/sign-in", label: "Go to sign in" },
}: {
  title: string;
  body: string;
  action?: { href: string; label: string };
}) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-[15px] font-semibold">{title}</h1>
      <p className="text-[12px] text-ink-muted">{body}</p>
      <a href={action.href} className="text-[12px] underline hover:text-accent">
        {action.label}
      </a>
    </div>
  );
}
