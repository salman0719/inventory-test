import type { BusinessRole } from "./active-business";
import { withTenant } from "./db";
import type { MemberRole } from "./member-input";

/**
 * Membership reads and writes.
 *
 * Adding a person is not here: that stays in the platform-admin panel (decision
 * 0013). This module is the roster every member may read and the two owner-only
 * writes, both of which run inside database functions so the last-owner guard, the
 * lock and the activity event are one transaction.
 */

export type Member = {
  userId: string;
  email: string;
  /** The name the person gave when they signed up, or the address as a last resort. */
  name: string;
  role: BusinessRole;
  isSelf: boolean;
  addedAt: string;
};

type MemberRow = {
  user_id: string;
  email: string | null;
  display_name: string | null;
  role: string;
  created_at: Date;
  is_self: boolean;
};

/**
 * A person, not an account. The name is what the registration and the join form store
 * in the account's metadata; an account that never gave one is shown by the part of
 * the address before `@`, as the roster used to show everyone.
 */
export function memberDisplayName(
  fullName: string | null,
  email: string | null,
): string {
  const named = fullName?.trim();
  if (named) return named;
  const local = email?.split("@")[0]?.trim();
  return local === undefined || local === "" ? "A teammate" : local;
}

export async function listMembers(
  userId: string,
  businessId: string,
): Promise<Member[]> {
  return withTenant(userId, async (client) => {
    const result = await client.query<MemberRow>(
      `select user_id, email, display_name, role, created_at, is_self
         from private.business_members_list($1)`,
      [businessId],
    );
    return result.rows.map((row) => ({
      userId: row.user_id,
      email: row.email ?? "",
      name: memberDisplayName(row.display_name, row.email),
      role: row.role as BusinessRole,
      isSelf: row.is_self,
      addedAt: row.created_at.toISOString(),
    }));
  });
}

export type MemberWriteResult =
  | { ok: true }
  | {
      ok: false;
      reason: "last-owner" | "not-member" | "forbidden" | "invalid";
    };

type PgError = { code?: string };

function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null
    ? (error as PgError).code
    : undefined;
}

/**
 * The functions raise by SQLSTATE: 23514 is the last-owner invariant, 42501 a
 * missing owner role, P0002 a member that is not in this business and 22023 a role
 * the form should have rejected. Anything else is a real failure and is rethrown.
 */
function mapWriteError(error: unknown): MemberWriteResult {
  switch (errorCode(error)) {
    case "23514":
      return { ok: false, reason: "last-owner" };
    case "42501":
      return { ok: false, reason: "forbidden" };
    case "P0002":
      return { ok: false, reason: "not-member" };
    case "22023":
      return { ok: false, reason: "invalid" };
    default:
      throw error;
  }
}

export async function changeMemberRole(
  userId: string,
  businessId: string,
  memberUserId: string,
  role: MemberRole,
): Promise<MemberWriteResult> {
  try {
    await withTenant(userId, (client) =>
      client.query(`select private.change_member_role($1, $2, $3)`, [
        businessId,
        memberUserId,
        role,
      ]),
    );
    return { ok: true };
  } catch (error) {
    return mapWriteError(error);
  }
}

export async function removeMember(
  userId: string,
  businessId: string,
  memberUserId: string,
): Promise<MemberWriteResult> {
  try {
    await withTenant(userId, (client) =>
      client.query(`select private.remove_member($1, $2)`, [
        businessId,
        memberUserId,
      ]),
    );
    return { ok: true };
  } catch (error) {
    return mapWriteError(error);
  }
}
