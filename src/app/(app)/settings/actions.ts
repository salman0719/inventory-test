"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { resolveAppOrigin } from "@/lib/app-origin";
import { businessNameSchema } from "@/lib/business-input";
import { getActiveBusiness, updateBusinessName } from "@/lib/businesses";
import {
  inviteCreateSchema,
  invitePath,
  inviteRefSchema,
} from "@/lib/invite-input";
import { createInvite, revokeInvite } from "@/lib/invites";
import { memberChangeSchema, memberRefSchema } from "@/lib/member-input";
import {
  changeMemberRole,
  removeMember,
  type MemberWriteResult,
} from "@/lib/members";
import { canManageTeam } from "@/lib/permissions";
import { getSessionUser } from "@/lib/session";

/**
 * Rename the active business — the only profile field that can be changed.
 *
 * The business comes from the session, never from the form, so the id cannot be
 * pointed at another tenant. The role check mirrors the `businesses_update` policy
 * (owners only) and returns a sentence rather than letting a staff member's update
 * quietly touch no rows.
 */

export type BusinessProfileState = { error?: string; ok?: boolean };

function formValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export async function saveBusinessName(
  _previous: BusinessProfileState,
  formData: FormData,
): Promise<BusinessProfileState> {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");

  const { active } = await getActiveBusiness(user.id);
  if (!active) return { error: "No business is available to update." };

  if (active.role !== "owner") {
    return { error: "Only the owner can rename the business." };
  }

  const parsed = businessNameSchema.safeParse({
    name: formValue(formData, "name"),
  });

  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Check the name and try again.",
    };
  }

  const updated = await updateBusinessName(
    user.id,
    active.id,
    parsed.data.name,
  );
  if (!updated) {
    return { error: "The name could not be saved. Reload and try again." };
  }

  // The name is printed by the shell's business switcher and by screens other than
  // this one, so the whole layout is revalidated rather than this route alone.
  revalidatePath("/", "layout");

  return { ok: true };
}

export type MemberActionState = { error?: string; ok?: boolean };

/**
 * The role change and the removal share their failures, because the database
 * functions raise the same invariant for both. The sentence names the fix rather
 * than the rule: an owner who demoted the last owner needs to make someone else
 * an owner first.
 */
function memberFailure(result: MemberWriteResult): MemberActionState {
  if (result.ok) return {};
  switch (result.reason) {
    case "last-owner":
      return {
        error:
          "A business needs at least one owner. Make someone else an owner first.",
      };
    case "forbidden":
      return { error: "Only the owner can change the team." };
    case "not-member":
      return { error: "That person is no longer in this business." };
    case "invalid":
      return { error: "Choose owner, staff or viewer." };
  }
}

/**
 * Change one existing member's role. The business and the actor come from the
 * session; only the target and the role come from the form, and both are parsed
 * before the database function sees them. The function owns the last-owner guard.
 */
export async function saveMemberRole(
  _previous: MemberActionState,
  formData: FormData,
): Promise<MemberActionState> {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");

  const { active } = await getActiveBusiness(user.id);
  if (!active) return { error: "No business is available to update." };

  if (!canManageTeam(active.role)) {
    return { error: "Only the owner can change the team." };
  }

  const parsed = memberChangeSchema.safeParse({
    userId: formValue(formData, "userId"),
    role: formValue(formData, "role"),
  });
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Choose a role and try again.",
    };
  }

  const result = await changeMemberRole(
    user.id,
    active.id,
    parsed.data.userId,
    parsed.data.role,
  );
  if (!result.ok) return memberFailure(result);

  // A role can be the caller's own; the shell and every gated screen read it.
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Remove a member. The membership row goes; their account and their ledger history
 * stay attributed to their user id. The last owner is refused by the function.
 */
export async function removeTeamMember(
  _previous: MemberActionState,
  formData: FormData,
): Promise<MemberActionState> {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");

  const { active } = await getActiveBusiness(user.id);
  if (!active) return { error: "No business is available to update." };

  if (!canManageTeam(active.role)) {
    return { error: "Only the owner can change the team." };
  }

  const parsed = memberRefSchema.safeParse({
    userId: formValue(formData, "userId"),
  });
  if (!parsed.success) return { error: "Reload the page and try again." };

  const result = await removeMember(user.id, active.id, parsed.data.userId);
  if (!result.ok) return memberFailure(result);

  revalidatePath("/", "layout");
  return { ok: true };
}

export type InviteActionState = {
  error?: string;
  ok?: boolean;
  /** The absolute link, returned once; only its hash is stored. */
  url?: string;
  expiresAt?: string;
  /** The address the link was minted for, echoed back for the card. */
  email?: string;
};

/**
 * The owner's absolute origin. The link is copied out of the page, so it has to be
 * absolute; the request's own origin is what Supabase has allowlisted.
 */
async function appOrigin(): Promise<string> {
  const store = await headers();
  return resolveAppOrigin({
    forwardedHost: store.get("x-forwarded-host"),
    host: store.get("host"),
    protocol: store.get("x-forwarded-proto"),
    configured: process.env.APP_URL,
  });
}

/**
 * Mint an invite link. The token is made and hashed on the server; the business comes
 * from the session's active business, never from the form. The raw link appears in
 * the action's result only, so it is never stored and cannot be read back later.
 */
export async function createTeamInvite(
  _previous: InviteActionState,
  formData: FormData,
): Promise<InviteActionState> {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");

  const { active } = await getActiveBusiness(user.id);
  if (!active) return { error: "No business is available to invite into." };

  if (!canManageTeam(active.role)) {
    return { error: "Only the owner can invite people." };
  }

  const parsed = inviteCreateSchema.safeParse({
    role: formValue(formData, "role"),
    email: formValue(formData, "email"),
  });
  if (!parsed.success) {
    return {
      error:
        parsed.error.issues[0]?.message ??
        "Choose staff or viewer and enter an address.",
    };
  }

  const result = await createInvite(
    user.id,
    active.id,
    parsed.data.role,
    parsed.data.email,
  );
  if (!result.ok) {
    switch (result.reason) {
      case "forbidden":
        return { error: "Only the owner can invite people." };
      case "limit":
        return {
          error:
            "This business has 10 active links. Revoke one before making another.",
        };
      case "invalid":
        return { error: "The link could not be made. Reload and try again." };
      // 0032: the address already holds a membership, so a link for it would be dead.
      // The sentence comes from the database, which knows whether it is this business
      // or another one, and does not name the other one to this owner.
      case "already-member":
        return {
          error:
            result.message ??
            "That address already belongs to a business, so it cannot be invited.",
        };
    }
  }

  revalidatePath("/settings");
  return {
    ok: true,
    url: `${await appOrigin()}${invitePath(result.token)}`,
    expiresAt: result.expiresAt.toISOString(),
    email: parsed.data.email,
  };
}

/** Revoke an unused link; a used one is membership history the function refuses. */
export async function revokeTeamInvite(
  _previous: InviteActionState,
  formData: FormData,
): Promise<InviteActionState> {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");

  const { active } = await getActiveBusiness(user.id);
  if (!active) return { error: "No business is available to update." };

  if (!canManageTeam(active.role)) {
    return { error: "Only the owner can revoke an invite link." };
  }

  const parsed = inviteRefSchema.safeParse({
    inviteId: formValue(formData, "inviteId"),
  });
  if (!parsed.success) return { error: "Reload the page and try again." };

  const result = await revokeInvite(user.id, active.id, parsed.data.inviteId);
  if (!result.ok) {
    return {
      error:
        result.reason === "gone"
          ? "That link is no longer active."
          : "Only the owner can revoke an invite link.",
    };
  }

  revalidatePath("/settings");
  return { ok: true };
}
