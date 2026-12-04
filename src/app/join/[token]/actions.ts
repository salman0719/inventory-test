"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { resolveAppOrigin } from "@/lib/app-origin";
import {
  hashInviteToken,
  inviteFailurePath,
  inviteRegisterSchema,
  maskInviteEmail,
  sameInviteEmail,
} from "@/lib/invite-input";
import {
  claimFailureReason,
  claimInviteByHash,
  previewInviteForVisitor,
} from "@/lib/invites";
import { registerErrorMessage } from "@/lib/signup";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type JoinState = {
  error?: string;
  /** Set when the account was created and the confirmation email was sent. */
  sentTo?: string;
};

/**
 * Where the confirmation link may return to. Same rule as the owner registration: the
 * request's own origin is what the visitor is on and what Supabase has allowlisted;
 * `APP_URL` is only the fallback for a caller with no request headers.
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
 * Create an account for an invite link: name, email and password only.
 *
 * There is no business name here and none is stored, because the business is the one
 * the link belongs to — this is the only way a person joins a team, and it never files
 * a business registration. The link's hash travels in the sign-up metadata so the
 * confirmation step claims it after the address is proved; the claim re-checks the
 * address, expiry, use and the one-employment rule, so nothing here is trusted.
 */
export async function joinWithInvite(
  _previous: JoinState,
  formData: FormData,
): Promise<JoinState> {
  const parsed = inviteRegisterSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    password: formData.get("password"),
    inviteToken: formData.get("inviteToken"),
  });

  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Check the form and try again.",
    };
  }

  const email = parsed.data.email.trim().toLowerCase();

  // The link names one address (0020). Refusing here rather than after confirmation
  // keeps a mistyped address from spending a confirmation email and creating an
  // account nobody can then join with: the claim would refuse it afterwards.
  const invite = await previewInviteForVisitor(parsed.data.inviteToken);
  if (invite.status !== "active") {
    // Spent and expired share the failure page's one case; a token that no longer
    // exists is the generic invalid link.
    redirect(
      inviteFailurePath(invite.status === "invalid" ? "invalid" : "expired"),
    );
  }
  if (invite.email && !sameInviteEmail(invite.email, email)) {
    return {
      error: `This invitation is for ${maskInviteEmail(invite.email)}. Use that address, or ask the owner for a new link.`,
    };
  }

  const tokenHash = hashInviteToken(parsed.data.inviteToken);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password: parsed.data.password,
    options: {
      emailRedirectTo: `${await appOrigin()}/auth/confirm`,
      data: {
        full_name: parsed.data.fullName,
        invite_token_hash: tokenHash,
      },
    },
  });

  if (error) {
    return { error: registerErrorMessage(error.code, error.message) };
  }

  // Supabase answers an existing address with a user that has no identities and sends
  // nothing, so that the form cannot be used to discover who has an account. The
  // screen says so and offers sign-in, because no confirmation email is coming.
  if (data.user && data.user.identities?.length === 0) {
    return { sentTo: email };
  }

  // With confirmation off there is a session now, so the claim happens here rather
  // than in the email link.
  if (data.session && data.user) {
    const claimed = await claimInviteByHash(data.user.id, tokenHash);
    redirect(
      claimed.ok
        ? "/"
        : inviteFailurePath(await claimFailureReason(data.user.id, claimed)),
    );
  }

  return { sentTo: email };
}
