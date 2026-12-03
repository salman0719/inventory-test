"use client";

import { useActionState, useState, type FormEvent } from "react";
import {
  removeTeamMember,
  saveMemberRole,
  type MemberActionState,
} from "@/app/(app)/settings/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, labelClass } from "@/components/ui/field";
import {
  MEMBER_ROLES,
  MEMBER_ROLE_LABELS,
  type MemberRole,
} from "@/lib/member-input";
import type { Invite } from "@/lib/invites";
import type { Member } from "@/lib/members";
import { InvitePanel } from "./invite-panel";

/**
 * The roster.
 *
 * Every member reads it. Only an owner gets the controls, because only an owner
 * passes `businesses_update` / the membership functions. The last owner's controls
 * are disabled here and refused by the database: a disabled select is the
 * explanation, while the function is the guard that also covers a crafted post.
 */
export function TeamCard({
  members,
  canManage,
  invites,
}: {
  members: Member[];
  canManage: boolean;
  invites: Invite[];
}) {
  const ownerCount = members.filter((member) => member.role === "owner").length;

  return (
    <section
      aria-labelledby="team-heading"
      className="overflow-clip rounded border border-line bg-panel"
    >
      <header className="border-b border-line px-3 py-2">
        <h2 id="team-heading" className="text-[13px] font-semibold">
          Team
        </h2>
        <p className="text-[11px] text-ink-muted">
          Who can open this business, and what each person may do. An owner adds
          someone with a link; the platform admin panel still handles registered
          owners.
        </p>
      </header>

      <ul className="divide-y divide-line">
        {members.map((member) => (
          <MemberRow
            key={member.userId}
            member={member}
            canManage={canManage}
            lastOwner={member.role === "owner" && ownerCount === 1}
          />
        ))}
      </ul>

      {canManage ? <InvitePanel invites={invites} /> : null}

      <p className="border-t border-line bg-panel px-3 py-2 text-[11px] text-ink-muted">
        {canManage
          ? "A business needs at least one owner: the last owner cannot be demoted or removed. Removing someone ends their access but keeps the stock history they recorded."
          : "Only the owner can change roles or remove people."}
      </p>
    </section>
  );
}

function MemberRow({
  member,
  canManage,
  lastOwner,
}: {
  member: Member;
  canManage: boolean;
  lastOwner: boolean;
}) {
  const [roleState, roleAction, rolePending] = useActionState<
    MemberActionState,
    FormData
  >(saveMemberRole, {});
  const [removeState, removeAction, removePending] = useActionState<
    MemberActionState,
    FormData
  >(removeTeamMember, {});
  const [role, setRole] = useState<MemberRole>(member.role);

  function confirmRemove(event: FormEvent<HTMLFormElement>) {
    const sentence = member.isSelf
      ? "Remove yourself from this business? You will lose access."
      : `Remove ${member.name} from this business?`;
    if (!window.confirm(sentence)) event.preventDefault();
  }

  return (
    <li className="flex flex-col gap-2 px-3 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium">
            {member.name}
            {member.isSelf ? (
              <span className="ml-1.5 text-[11px] font-normal text-ink-faint">
                (you)
              </span>
            ) : null}
          </p>
          <p className="truncate text-[11px] text-ink-faint">
            {member.email || "No email on the account"}
          </p>
        </div>

        {canManage ? (
          <div className="flex items-end gap-2">
            <form action={roleAction} className="flex items-end gap-2">
              <input type="hidden" name="userId" value={member.userId} />
              <label className="flex flex-col gap-1">
                <span className={labelClass}>Role</span>
                <Select
                  name="role"
                  size="sm"
                  value={role}
                  onChange={(event) =>
                    setRole(event.target.value as MemberRole)
                  }
                  disabled={lastOwner}
                  aria-label={`Role for ${member.name}`}
                >
                  {MEMBER_ROLES.map((value) => (
                    <option key={value} value={value}>
                      {MEMBER_ROLE_LABELS[value]}
                    </option>
                  ))}
                </Select>
              </label>
              <Button
                type="submit"
                size="sm"
                variant="secondary"
                pending={rolePending}
                pendingLabel="Saving…"
                disabled={lastOwner || role === member.role}
              >
                Save
              </Button>
            </form>

            <form action={removeAction} onSubmit={confirmRemove}>
              <input type="hidden" name="userId" value={member.userId} />
              <Button
                type="submit"
                size="sm"
                variant="danger"
                pending={removePending}
                pendingLabel="Removing…"
                disabled={lastOwner}
                title={
                  lastOwner ? "A business needs at least one owner." : undefined
                }
              >
                Remove
              </Button>
            </form>
          </div>
        ) : (
          <Badge tone={member.role === "owner" ? "accent" : "neutral"}>
            {MEMBER_ROLE_LABELS[member.role]}
          </Badge>
        )}
      </div>

      {lastOwner ? (
        <p className="text-[11px] text-warning">
          {member.isSelf ? "You are" : `${member.name} is`} the only owner. Make
          someone else an owner before changing this role or removing them.
        </p>
      ) : null}

      {roleState.error ? (
        <p role="alert" className="text-[11.5px] text-danger">
          {roleState.error}
        </p>
      ) : null}
      {roleState.ok ? (
        <p role="status" className="text-[11.5px] text-success">
          Role saved.
        </p>
      ) : null}
      {removeState.error ? (
        <p role="alert" className="text-[11.5px] text-danger">
          {removeState.error}
        </p>
      ) : null}
      {removeState.ok ? (
        <p role="status" className="text-[11.5px] text-success">
          Member removed.
        </p>
      ) : null}
    </li>
  );
}
