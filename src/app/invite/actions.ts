"use server";

import { redirect } from "next/navigation";
import { inviteFailurePath, inviteTokenSchema } from "@/lib/invite-input";
import { claimFailureReason, claimInvite } from "@/lib/invites";
import { getSessionUser } from "@/lib/session";

export type AcceptInviteState = { error?: string };

/**
 * Accept the link for the signed-in account.
 *
 * The token is the only form field, parsed before it is hashed; the business and the
 * role come from the invite row, never from the browser. The database function owns
 * the single-use, expiry, one-membership and pending-registration rules.
 *
 * A refusal goes to `/invite/failed` with its reason, exactly as the confirmation
 * route and the join form do: one page explains every refusal and names the one thing
 * to fix. This action used to print the claim's own sentence under the button, and
 * that sentence told an account which owned a business to remove itself from it.
 */
export async function acceptInvite(
  _previous: AcceptInviteState,
  formData: FormData,
): Promise<AcceptInviteState> {
  const parsed = inviteTokenSchema.safeParse(formData.get("token"));
  if (!parsed.success) {
    return { error: "That invitation link is not valid." };
  }

  const user = await getSessionUser();
  if (!user) {
    redirect(`/sign-in?next=${encodeURIComponent(`/invite/${parsed.data}`)}`);
  }

  const claimed = await claimInvite(user.id, parsed.data);
  if (!claimed.ok) {
    redirect(inviteFailurePath(await claimFailureReason(user.id, claimed)));
  }

  redirect("/");
}
