"use server";

import { redirect } from "next/navigation";
import { inviteTokenSchema } from "@/lib/invite-input";
import { claimInvite } from "@/lib/invites";
import { getSessionUser } from "@/lib/session";

export type AcceptInviteState = { error?: string };

/**
 * Accept the link for the signed-in account.
 *
 * The token is the only form field, parsed before it is hashed; the business and the
 * role come from the invite row, never from the browser. The database function owns
 * the single-use, expiry and one-membership rules, and the action only translates
 * its refusal into a sentence.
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

  const result = await claimInvite(user.id, parsed.data);
  if (!result.ok) {
    switch (result.reason) {
      case "already-member":
        return {
          error:
            result.message ??
            "This account already belongs to a business. One account can work in one business; remove it there first.",
        };
      case "expired":
      case "used":
        return {
          error: "That invitation link has expired or was already used.",
        };
      case "wrong-email":
        return {
          error:
            result.message ??
            "This invitation was sent to a different email address. Sign in with that address, or ask the owner for a new link.",
        };
      case "invalid":
        return { error: "That invitation link is not valid." };
      case "forbidden":
        return { error: "Sign in again and retry the link." };
    }
  }

  redirect("/");
}
