"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { resolveAppOrigin } from "@/lib/app-origin";
import {
  documentBrandingSchema,
  logoPathMatchesMime,
  logoRecordSchema,
  logoRequestSchema,
  receiptOptionsSchema,
  type LogoUploadResult,
  type LogoUploadTarget,
} from "@/lib/branding-input";
import {
  BRANDING_BUCKET,
  isLogoPath,
  logoStoragePath,
} from "@/lib/branding-limits";
import { businessNameSchema } from "@/lib/business-input";
import { getActiveBusiness, updateBusinessName } from "@/lib/businesses";
import {
  saveDocumentBranding,
  saveLogoPath,
  saveReceiptOptions,
} from "@/lib/document-settings";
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
import {
  removeUploadedPhoto,
  signPhotoPaths,
  signedUploadUrl,
  verifyUploadedPhoto,
} from "@/lib/order-photos";
import { canManageTeam } from "@/lib/permissions";
import { getSessionUser } from "@/lib/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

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

/*
 * Branding and receipt settings (S6, R6). The business is the session's active one,
 * never a form field, and every write is checked against the owner rule here as well
 * as by the table's policy: a staff member gets a sentence, not a save that quietly
 * touched no rows.
 */

export type DocumentSettingsState = {
  error?: string;
  ok?: boolean;
  /**
   * The values the database stored, returned so the form shows what the next receipt
   * will print instead of what was typed. The schema trims, lowercases and reduces
   * the ABN to digits; without this the preview kept the typed shape and the paper
   * showed the stored one.
   */
  saved?: {
    address: string | null;
    abn: string | null;
    email: string | null;
  };
  /** The stored footer and toggles, after a receipt-options save. */
  options?: {
    footer: string | null;
    showAmounts: boolean;
    showEvidence: boolean;
    showSignatures: boolean;
  };
};

type OwnerSession = { userId: string; businessId: string };

async function readOwnerSession(
  refusal: string,
): Promise<{ ok: true; session: OwnerSession } | { ok: false; error: string }> {
  const user = await getSessionUser();
  if (!user) {
    return {
      ok: false,
      error: "Sign in to change branding and receipt settings.",
    };
  }

  const { active } = await getActiveBusiness(user.id);
  if (!active) return { ok: false, error: "No business is selected." };
  if (active.role !== "owner") return { ok: false, error: refusal };

  return { ok: true, session: { userId: user.id, businessId: active.id } };
}

/** The letterhead every receipt prints: address, ABN and contact email. */
export async function saveDocumentBrandingAction(
  _previous: DocumentSettingsState,
  formData: FormData,
): Promise<DocumentSettingsState> {
  const auth = await readOwnerSession("Only the owner can change branding.");
  if (!auth.ok) return { error: auth.error };

  const parsed = documentBrandingSchema.safeParse({
    address: formValue(formData, "address"),
    abn: formValue(formData, "abn"),
    email: formValue(formData, "email"),
  });
  if (!parsed.success) {
    return {
      error:
        parsed.error.issues[0]?.message ??
        "Check the letterhead and try again.",
    };
  }

  const saved = await saveDocumentBranding(
    auth.session.userId,
    auth.session.businessId,
    parsed.data,
  );
  if (!saved) {
    return {
      error: "The letterhead could not be saved. Reload and try again.",
    };
  }

  // The letterhead and the options are printed by receipts, not only by this screen.
  revalidatePath("/", "layout");
  return { ok: true, saved: parsed.data };
}

/** The footer note and the three print options on the Receipts card. */
export async function saveReceiptOptionsAction(
  _previous: DocumentSettingsState,
  formData: FormData,
): Promise<DocumentSettingsState> {
  const auth = await readOwnerSession(
    "Only the owner can change receipt settings.",
  );
  if (!auth.ok) return { error: auth.error };

  const parsed = receiptOptionsSchema.safeParse({
    footer: formValue(formData, "footer"),
    // A checkbox is posted only while it is checked, and as "on".
    showAmounts: formValue(formData, "showAmounts") === "on",
    showEvidence: formValue(formData, "showEvidence") === "on",
    showSignatures: formValue(formData, "showSignatures") === "on",
  });
  if (!parsed.success) {
    return {
      error:
        parsed.error.issues[0]?.message ??
        "Check the receipt options and try again.",
    };
  }

  const saved = await saveReceiptOptions(
    auth.session.userId,
    auth.session.businessId,
    parsed.data,
  );
  if (!saved) {
    return {
      error: "The receipt options could not be saved. Reload and try again.",
    };
  }

  revalidatePath("/", "layout");
  return { ok: true, options: parsed.data };
}

/**
 * Asking for somewhere to put a downscaled logo.
 *
 * The path is built from the session's business rather than from the request, so a
 * caller cannot aim an upload at another tenant's branding folder.
 */
export async function requestLogoUpload(
  input: unknown,
): Promise<LogoUploadTarget> {
  const auth = await readOwnerSession("Only the owner can change the logo.");
  if (!auth.ok) return auth;

  const parsed = logoRequestSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "That logo could not be added.",
    };
  }

  const storagePath = logoStoragePath(
    auth.session.businessId,
    randomUUID(),
    parsed.data.mimeType,
  );

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.storage
      .from(BRANDING_BUCKET)
      .createSignedUploadUrl(storagePath);

    if (error || !data?.token) {
      return {
        ok: false,
        error: "The logo could not be prepared for upload. Try again.",
      };
    }

    return {
      ok: true,
      storagePath,
      uploadUrl: signedUploadUrl(storagePath, data.token),
    };
  } catch {
    return {
      ok: false,
      error: "The logo could not be prepared for upload. Try again.",
    };
  }
}

/**
 * Report the logo that was just uploaded.
 *
 * The object is read back before the row points at it, so a failed upload cannot
 * leave a business with a logo path that serves nothing. The row is written first and
 * the object it replaced is removed second, so a failed removal leaves an unreferenced
 * private object rather than a broken letterhead.
 */
export async function confirmLogoUpload(
  input: unknown,
): Promise<LogoUploadResult> {
  const auth = await readOwnerSession("Only the owner can change the logo.");
  if (!auth.ok) return auth;

  const parsed = logoRecordSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "That logo could not be saved.",
    };
  }

  const { userId, businessId } = auth.session;
  const { storagePath, mimeType, sizeBytes } = parsed.data;

  if (
    !isLogoPath(storagePath, businessId) ||
    !logoPathMatchesMime(storagePath, mimeType)
  ) {
    return { ok: false, error: "That logo does not belong to this business." };
  }

  const problem = await verifyUploadedPhoto(storagePath, sizeBytes, "logo");
  if (problem) {
    await removeUploadedPhoto(storagePath);
    return { ok: false, error: problem };
  }

  const saved = await saveLogoPath(userId, businessId, storagePath);
  if (!saved.ok) {
    await removeUploadedPhoto(storagePath);
    return { ok: false, error: saved.error };
  }

  if (saved.previous && saved.previous !== storagePath) {
    await removeUploadedPhoto(saved.previous);
  }

  revalidatePath("/", "layout");
  const signed = await signPhotoPaths([storagePath]);
  return {
    ok: true,
    logoPath: storagePath,
    url: signed.get(storagePath) ?? null,
  };
}

/** Remove the logo; the next receipt falls back to the wordmark. */
export async function removeBusinessLogo(): Promise<
  { ok: true } | { ok: false; error: string }
> {
  const auth = await readOwnerSession("Only the owner can change the logo.");
  if (!auth.ok) return auth;

  const cleared = await saveLogoPath(
    auth.session.userId,
    auth.session.businessId,
    null,
  );
  if (!cleared.ok) return cleared;

  if (cleared.previous) await removeUploadedPhoto(cleared.previous);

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
