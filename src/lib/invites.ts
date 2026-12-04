import { withTenant, withVisitor } from "./db";
import {
  INVITE_MAX_ACTIVE,
  hashInviteToken,
  inviteExpiry,
  inviteFailureReason,
  type InviteClaimRefusal,
  type InviteFailureReason,
  type InviteRole,
  newInviteToken,
} from "./invite-input";
import { getSignupRequest } from "./signup";

/**
 * Invite links (decision 0019): database access only.
 *
 * The token is minted here, its hash goes into `business_invites`, and the raw token
 * is returned once so the owner can copy it. Nothing in this module can read a token
 * back: the table holds hashes, and `business_invites_list` returns none.
 */

export type Invite = {
  id: string;
  role: InviteRole;
  /** The address the link is for; null only on a link minted before 0030. */
  email: string | null;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  isActive: boolean;
};

export type InvitePreview =
  | {
      status: "active";
      businessId: string;
      businessName: string;
      role: InviteRole;
      expiresAt: string;
      email: string | null;
    }
  | {
      status: "wrong-email";
      businessId: string;
      businessName: string;
      role: InviteRole;
      email: string;
    }
  | { status: "used" | "expired" | "invalid" };

type InviteRow = {
  id: string;
  role: string;
  email: string | null;
  created_at: Date;
  expires_at: Date;
  used_at: Date | null;
  is_active: boolean;
};

export async function listInvites(
  userId: string,
  businessId: string,
): Promise<Invite[]> {
  return withTenant(userId, async (client) => {
    const result = await client.query<InviteRow>(
      `select id, role, email, created_at, expires_at, used_at, is_active
         from private.business_invites_list($1)`,
      [businessId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      role: row.role as InviteRole,
      email: row.email,
      createdAt: row.created_at.toISOString(),
      expiresAt: row.expires_at.toISOString(),
      usedAt: row.used_at ? row.used_at.toISOString() : null,
      isActive: row.is_active,
    }));
  });
}

export type InviteCreateResult =
  | { ok: true; token: string; id: string; expiresAt: Date }
  | {
      ok: false;
      reason: "forbidden" | "invalid" | "limit" | "already-member";
      /** The function's own sentence; it distinguishes this business from another. */
      message?: string;
    };

type InvitePreviewRow = {
  status: string;
  businessId?: string;
  businessName?: string;
  role?: string;
  expiresAt?: string;
  email?: string | null;
};

export async function previewInvite(
  userId: string,
  token: string,
): Promise<InvitePreview> {
  const row = await withTenant(userId, async (client) => {
    const result = await client.query<{ preview: InvitePreviewRow }>(
      `select private.business_invite_preview($1) as preview`,
      [hashInviteToken(token)],
    );
    return result.rows[0]?.preview;
  });

  if (row?.status === "wrong-email" && row.businessId && row.businessName) {
    return {
      status: "wrong-email",
      businessId: row.businessId,
      businessName: row.businessName,
      role: (row.role ?? "staff") as InviteRole,
      email: row.email ?? "",
    };
  }
  if (row?.status === "active" && row.businessId && row.businessName) {
    return {
      status: "active",
      businessId: row.businessId,
      businessName: row.businessName,
      role: (row.role ?? "staff") as InviteRole,
      expiresAt: row.expiresAt ?? "",
      email: row.email ?? null,
    };
  }
  if (row?.status === "used" || row?.status === "expired") {
    return { status: row.status };
  }
  return { status: "invalid" };
}

type PgError = { code?: string };

function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null
    ? (error as PgError).code
    : undefined;
}

function errorMessage(error: unknown): string | undefined {
  const message =
    typeof error === "object" && error !== null
      ? (error as { message?: string }).message
      : undefined;
  return message ? message : undefined;
}

export async function createInvite(
  userId: string,
  businessId: string,
  role: InviteRole,
  email: string,
): Promise<InviteCreateResult> {
  const token = newInviteToken();
  const expiresAt = inviteExpiry();

  try {
    const id = await withTenant(userId, async (client) => {
      const result = await client.query<{ id: string }>(
        `select private.create_business_invite($1, $2, $3, $4, $5) as id`,
        [businessId, role, hashInviteToken(token), email, expiresAt],
      );
      return result.rows[0]?.id;
    });
    if (!id) return { ok: false, reason: "invalid" };
    return { ok: true, token, id, expiresAt };
  } catch (error) {
    switch (errorCode(error)) {
      case "42501":
        return { ok: false, reason: "forbidden" };
      case "23514":
        return { ok: false, reason: "limit" };
      case "22023":
        return { ok: false, reason: "invalid" };
      // The address already holds a membership, so the link could never be claimed.
      // 0032 refuses it here rather than minting a dead link for the claim to reject.
      case "23505":
        return {
          ok: false,
          reason: "already-member",
          message: errorMessage(error),
        };
      default:
        throw error;
    }
  }
}

export type InviteRevokeResult =
  { ok: true } | { ok: false; reason: "forbidden" | "gone" };

export async function revokeInvite(
  userId: string,
  businessId: string,
  inviteId: string,
): Promise<InviteRevokeResult> {
  try {
    await withTenant(userId, (client) =>
      client.query(`select private.revoke_business_invite($1, $2)`, [
        businessId,
        inviteId,
      ]),
    );
    return { ok: true };
  } catch (error) {
    switch (errorCode(error)) {
      case "42501":
        return { ok: false, reason: "forbidden" };
      case "P0002":
        return { ok: false, reason: "gone" };
      default:
        throw error;
    }
  }
}

export type InviteClaimResult =
  | { ok: true; businessName: string; role: InviteRole }
  | {
      ok: false;
      reason: InviteClaimRefusal;
      message?: string;
    };

/** Claims by hash, so the confirmation step can use the value stored at sign-up. */
export async function claimInviteByHash(
  userId: string,
  tokenHash: string,
): Promise<InviteClaimResult> {
  try {
    const row = await withTenant(userId, async (client) => {
      const result = await client.query<{
        claim: { businessName: string; role: string };
      }>(`select private.claim_business_invite($1) as claim`, [tokenHash]);
      return result.rows[0]?.claim;
    });
    if (!row) return { ok: false, reason: "invalid" };
    return {
      ok: true,
      businessName: row.businessName,
      role: row.role as InviteRole,
    };
  } catch (error) {
    switch (errorCode(error)) {
      case "42501":
        return { ok: false, reason: "forbidden" };
      case "P0002":
        return { ok: false, reason: "invalid" };
      // The function raises two sentences — already in this business, or already in
      // another one it names — and each carries its own fix. Substituting one generic
      // line told the first case to remove an account from the business it was in.
      case "23505":
        return {
          ok: false,
          reason: "already-member",
          message:
            errorMessage(error) ??
            "This account already belongs to a business. One account can work in one business; remove it there first.",
        };
      case "28000":
        return {
          ok: false,
          reason: "wrong-email",
          message:
            "This invitation was sent to a different email address. Sign in with that address, or ask the owner for a new link.",
        };
      case "22023":
        return {
          ok: false,
          reason: "used",
          message: "That invitation link has expired or was already used.",
        };
      default:
        throw error;
    }
  }
}

export async function claimInvite(
  userId: string,
  token: string,
): Promise<InviteClaimResult> {
  return claimInviteByHash(userId, hashInviteToken(token));
}

/**
 * A refused claim, as the failure page names it.
 *
 * The one fact the claim's SQLSTATE cannot carry is which `23505` it was, and the
 * person is told a different thing for each. The claim checks a registration under
 * review before it looks at memberships, so a pending row of the caller's own is
 * exactly what stopped it; the read failing falls back to the membership sentence
 * rather than swallowing the refusal.
 */
export async function claimFailureReason(
  userId: string,
  claim: Exclude<InviteClaimResult, { ok: true }>,
): Promise<InviteFailureReason> {
  const pending =
    claim.reason === "already-member" &&
    (await getSignupRequest(userId).catch(() => null))?.status === "pending";
  return inviteFailureReason(claim.reason, pending);
}

/**
 * What a visitor with no account may learn about a link (decision 0020): whether it is
 * still usable, and the address it names, so the account they create is the one it
 * expects. The business, the role and the token stay hidden until sign-in.
 *
 * This is the only read on the anonymous path (`withVisitor`), so it goes through a
 * function granted to `app_user` alone rather than through the table.
 */
export type InviteVisitorPreview =
  | { status: "active"; email: string | null }
  | { status: "used" | "expired" | "invalid" };

type InviteVisitorRow = { status: string; email: string | null };

export async function previewInviteForVisitor(
  token: string,
): Promise<InviteVisitorPreview> {
  const row = await withVisitor(async (client) => {
    const result = await client.query<{ preview: InviteVisitorRow }>(
      `select private.business_invite_visitor($1) as preview`,
      [hashInviteToken(token)],
    );
    return result.rows[0]?.preview;
  });

  if (row?.status === "active") {
    return { status: "active", email: row.email ?? null };
  }
  if (row?.status === "used" || row?.status === "expired") {
    return { status: row.status };
  }
  return { status: "invalid" };
}

export { INVITE_MAX_ACTIVE };
