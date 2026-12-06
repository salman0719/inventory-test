"use client";

import { useActionState, useState } from "react";
import {
  createTeamInvite,
  revokeTeamInvite,
  type InviteActionState,
} from "@/app/(app)/settings/actions";
import { Button } from "@/components/ui/button";
import { Input, Select, labelClass } from "@/components/ui/field";
import {
  INVITE_ROLES,
  INVITE_ROLE_LABELS,
  INVITE_TTL_DAYS,
  type InviteRole,
} from "@/lib/invite-input";
import type { Invite } from "@/lib/invites";

/**
 * Invite by link, for the owner.
 *
 * The owner is the courier: the project's built-in mailer cannot reach an address
 * outside the organisation, so the link is shown once, to be copied and sent by hand.
 * It is a credential for one address — the owner types it, only that account can use
 * the link, it works once, lasts seven days and is revocable here — which is why the
 * list never shows the link again.
 */
export function InvitePanel({ invites }: { invites: Invite[] }) {
  const [state, action, pending] = useActionState<InviteActionState, FormData>(
    createTeamInvite,
    {},
  );
  const [role, setRole] = useState<InviteRole>("staff");
  // Held in state because React resets an uncontrolled form after every action: a
  // refused invite — an address that already belongs to a business — would otherwise
  // lose the address. The draft records which result it was typed under, so the field
  // reads empty again as soon as a link is made, with no setState in an effect.
  const [draft, setDraft] = useState<{ text: string; result: unknown }>({
    text: "",
    result: null,
  });
  const email = state.ok && draft.result !== state ? "" : draft.text;
  const active = invites.filter((invite) => invite.isActive);

  return (
    <div className="flex flex-col gap-3 border-t border-line px-3 py-3">
      <div>
        <h3 className="text-[12px] font-semibold">Invite by link</h3>
        <p className="mt-0.5 text-[11px] text-ink-muted">
          Make a link for one email address, then send it to that person
          yourself. Only an account signed in as that address can use it. One
          use, {INVITE_TTL_DAYS} days, revocable.
        </p>
      </div>

      <form action={action} className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-[220px] flex-1 flex-col gap-1">
          <span className={labelClass}>Their email</span>
          <Input
            type="email"
            name="email"
            size="sm"
            required
            autoComplete="off"
            value={email}
            onChange={(event) =>
              setDraft({ text: event.target.value, result: state })
            }
            placeholder="name@example.com"
            aria-label="The email address the invite link is for"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Role</span>
          <Select
            name="role"
            size="sm"
            value={role}
            onChange={(event) => setRole(event.target.value as InviteRole)}
            aria-label="Role for the invite link"
          >
            {INVITE_ROLES.map((value) => (
              <option key={value} value={value}>
                {INVITE_ROLE_LABELS[value]}
              </option>
            ))}
          </Select>
        </label>
        <Button
          type="submit"
          size="sm"
          pending={pending}
          pendingLabel="Making the link…"
        >
          Make a link
        </Button>
      </form>

      {state.error ? (
        <p role="alert" className="text-[11.5px] text-danger">
          {state.error}
        </p>
      ) : null}

      {state.url ? (
        <div className="flex flex-col gap-1.5 rounded border border-line bg-surface px-2.5 py-2">
          <p className="text-[11px] text-ink-muted">
            Copy this now — it is shown once. If it is lost, revoke it and make
            another.
          </p>
          <code className="break-all font-mono text-[11px]">{state.url}</code>
          <p className="text-[11px] text-ink-faint">
            For {state.email ?? "one address"}. Expires{" "}
            {state.expiresAt ? formatDate(state.expiresAt) : "in a week"}.
          </p>
          <CopyButton value={state.url} />
        </div>
      ) : null}

      {active.length > 0 ? (
        <ul className="flex flex-col divide-y divide-line rounded border border-line">
          {active.map((invite) => (
            <InviteRow key={invite.id} invite={invite} />
          ))}
        </ul>
      ) : (
        <p className="text-[11px] text-ink-faint">No active links.</p>
      )}
    </div>
  );
}

function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <Button type="button" size="sm" variant="secondary" onClick={copy}>
        Copy link
      </Button>
      {copied ? (
        <span role="status" className="text-[11px] text-success">
          Copied
        </span>
      ) : null}
    </div>
  );
}

function InviteRow({ invite }: { invite: Invite }) {
  const [state, action, pending] = useActionState<InviteActionState, FormData>(
    revokeTeamInvite,
    {},
  );

  return (
    <li className="flex flex-wrap items-center gap-2 px-2.5 py-2">
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-medium">
          {INVITE_ROLE_LABELS[invite.role]} link
        </p>
        <p className="truncate text-[11px] text-ink-muted">
          {invite.email ??
            "No address — a link from before addresses were required"}
        </p>
        <p className="text-[11px] text-ink-faint">
          Expires {formatDate(invite.expiresAt)}
        </p>
      </div>
      <form action={action}>
        <input type="hidden" name="inviteId" value={invite.id} />
        <Button
          type="submit"
          size="sm"
          variant="danger"
          pending={pending}
          pendingLabel="Revoking…"
        >
          Revoke
        </Button>
      </form>
      {state.error ? (
        <p role="alert" className="w-full text-[11.5px] text-danger">
          {state.error}
        </p>
      ) : null}
    </li>
  );
}

/** Fixed to UTC so the server and the browser render the same string. */
function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
