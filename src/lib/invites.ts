import { withTenant } from "./db";
import {
  INVITE_MAX_ACTIVE,
  hashInviteToken,
  inviteExpiry,
  type InviteRole,
  newInviteToken,
} from "./invite-input";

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
    }
  | { status: "used" | "expired" | "invalid" };

type InviteRow = {
  id: string;
  role: string;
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
      `select id, role, created_at, expires_at, used_at, is_active
         from private.business_invites_list($1)`,
      [businessId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      role: row.role as InviteRole,
      createdAt: row.created_at.toISOString(),
      expiresAt: row.expires_at.toISOString(),
      usedAt: row.used_at ? row.used_at.toISOString() : null,
      isActive: row.is_active,
    }));
  });
}

export type InviteCreateResult =
  | { ok: true; token: string; id: string; expiresAt: Date }
  | { ok: false; reason: "forbidden" | "invalid" | "limit" };

type InvitePreviewRow = {
  status: string;
  businessId?: string;
  businessName?: string;
  role?: string;
  expiresAt?: string;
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

  if (row?.status === "active" && row.businessId && row.businessName) {
    return {
      status: "active",
      businessId: row.businessId,
      businessName: row.businessName,
      role: (row.role ?? "staff") as InviteRole,
      expiresAt: row.expiresAt ?? "",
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

export async function createInvite(
  userId: string,
  businessId: string,
  role: InviteRole,
): Promise<InviteCreateResult> {
  const token = newInviteToken();
  const expiresAt = inviteExpiry();

  try {
    const id = await withTenant(userId, async (client) => {
      const result = await client.query<{ id: string }>(
        `select private.create_business_invite($1, $2, $3, $4) as id`,
        [businessId, role, hashInviteToken(token), expiresAt],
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
      reason: "expired" | "used" | "invalid" | "already-member" | "forbidden";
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
      case "23505":
        return {
          ok: false,
          reason: "already-member",
          message:
            "This account already belongs to a business. One account can work in one business; remove it there first.",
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

export { INVITE_MAX_ACTIVE };
