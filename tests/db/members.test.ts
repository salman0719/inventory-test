import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool, type PoolClient } from "pg";
import { databaseUrl, loadEnv } from "../../db/env";

/**
 * Decision 0018 S2 against real Postgres: owners change roles and remove people,
 * staff and viewers read the roster but cannot write it, the last owner is refused,
 * a removal writes its event, and another tenant is refused.
 */
loadEnv();
const pool = new Pool({ connectionString: databaseUrl(), max: 4 });
const suffix = randomUUID().slice(0, 8);

const ids = {
  business: randomUUID(),
  otherBusiness: randomUUID(),
  ownerOne: randomUUID(),
  ownerTwo: randomUUID(),
  staff: randomUUID(),
  viewer: randomUUID(),
  otherOwner: randomUUID(),
};

async function asUser<T>(
  userId: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("set local role authenticated");
    await client.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userId }),
    ]);
    return await fn(client);
  } finally {
    await client.query("rollback").catch(() => undefined);
    client.release();
  }
}

type MemberListRow = {
  user_id: string;
  email: string;
  display_name: string | null;
  role: string;
  is_self: boolean;
};

beforeAll(async () => {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(
      `insert into businesses (id, name, business_type)
       values ($1, 'Roles Cafe', 'cafe'), ($2, 'Other Cafe', 'cafe')`,
      [ids.business, ids.otherBusiness],
    );
    await client.query(
      `insert into auth.users (id, email) values
         ($1, $2), ($3, $4), ($5, $6), ($7, $8), ($9, $10)`,
      [
        ids.ownerOne,
        `owner-one-${suffix}@test.invalid`,
        ids.ownerTwo,
        `owner-two-${suffix}@test.invalid`,
        ids.staff,
        `staff-${suffix}@test.invalid`,
        ids.viewer,
        `viewer-${suffix}@test.invalid`,
        ids.otherOwner,
        `other-owner-${suffix}@test.invalid`,
      ],
    );
    await client.query(
      `insert into business_members (business_id, user_id, role) values
         ($1, $2, 'owner'),
         ($1, $3, 'owner'),
         ($1, $4, 'staff'),
         ($1, $5, 'viewer'),
         ($6, $7, 'owner')`,
      [
        ids.business,
        ids.ownerOne,
        ids.ownerTwo,
        ids.staff,
        ids.viewer,
        ids.otherBusiness,
        ids.otherOwner,
      ],
    );
    // Three accounts gave a name when they signed up; the rest did not, so the roster
    // and the member events have to fall back to the address for them.
    await client.query(
      `update auth.users u
          set raw_user_meta_data = jsonb_build_object('full_name', n.name)
         from (values ($1::uuid, 'Sam Rivera'),
                      ($2::uuid, 'Ana Cruz'),
                      ($3::uuid, 'Vic Vale')) as n(id, name)
        where u.id = n.id`,
      [ids.staff, ids.ownerTwo, ids.viewer],
    );
    await client.query("commit");
  } finally {
    client.release();
  }
});

afterAll(async () => {
  await pool.query("delete from businesses where id = any($1::uuid[])", [
    [ids.business, ids.otherBusiness],
  ]);
  await pool.query("delete from auth.users where id = any($1::uuid[])", [
    [ids.ownerOne, ids.ownerTwo, ids.staff, ids.viewer, ids.otherOwner],
  ]);
  await pool.end();
});

describe("the roster", () => {
  it("shows every member to staff, owners first", async () => {
    const rows = await asUser(ids.staff, async (client) => {
      const result = await client.query<MemberListRow>(
        "select * from private.business_members_list($1)",
        [ids.business],
      );
      return result.rows;
    });

    expect(rows).toHaveLength(4);
    expect(rows.map((row) => row.role)).toEqual([
      "owner",
      "owner",
      "staff",
      "viewer",
    ]);
    const self = rows.find((row) => row.user_id === ids.staff);
    expect(self?.is_self).toBe(true);
    expect(self?.email).toBe(`staff-${suffix}@test.invalid`);
    expect(self?.display_name).toBe("Sam Rivera");
    expect(rows.find((row) => row.user_id === ids.ownerTwo)?.display_name).toBe(
      "Ana Cruz",
    );
    // This account never gave a name, so the shared lookup falls back to the part of
    // its address before @.
    expect(rows.find((row) => row.user_id === ids.ownerOne)?.display_name).toBe(
      `owner-one-${suffix}`,
    );
  });

  it("refuses another tenant's roster", async () => {
    await expect(
      asUser(ids.otherOwner, (client) =>
        client.query("select * from private.business_members_list($1)", [
          ids.business,
        ]),
      ),
    ).rejects.toMatchObject({ code: "P0002" });
  });
});

describe("role changes", () => {
  it("lets an owner demote another owner while one remains", async () => {
    await asUser(ids.ownerOne, async (client) => {
      const result = await client.query<{ change_member_role: unknown }>(
        "select private.change_member_role($1, $2, 'staff')",
        [ids.business, ids.ownerTwo],
      );
      expect(result.rows[0]?.change_member_role).toMatchObject({
        changed: true,
        role: "staff",
      });

      const member = await client.query<{ role: string }>(
        "select role from business_members where business_id = $1 and user_id = $2",
        [ids.business, ids.ownerTwo],
      );
      expect(member.rows[0]?.role).toBe("staff");

      const event = await client.query<{
        action: string;
        entity_type: string;
        entity_id: string;
        summary: string;
      }>(
        `select action, entity_type, entity_id, summary
           from activity_log
          where business_id = $1 and action = 'member.role_changed'`,
        [ids.business],
      );
      expect(event.rows).toHaveLength(1);
      expect(event.rows[0]).toMatchObject({
        action: "member.role_changed",
        entity_type: "member",
        entity_id: ids.ownerTwo,
      });
      // The roles live in `detail` and the feed draws them as tags (0039).
      expect(event.rows[0]?.summary).toBe("Changed Ana Cruz's role");
    });
  });

  it("refuses a staff role change", async () => {
    await expect(
      asUser(ids.staff, (client) =>
        client.query("select private.change_member_role($1, $2, 'viewer')", [
          ids.business,
          ids.viewer,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("refuses an owner from another business", async () => {
    await expect(
      asUser(ids.otherOwner, (client) =>
        client.query("select private.change_member_role($1, $2, 'viewer')", [
          ids.business,
          ids.staff,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("refuses a direct table update", async () => {
    // The function is the only supported path: the grant was revoked in 0027.
    await expect(
      asUser(ids.ownerOne, (client) =>
        client.query(
          "update business_members set role = 'viewer' where business_id = $1 and user_id = $2",
          [ids.business, ids.staff],
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

describe("the last owner", () => {
  it("cannot be demoted", async () => {
    await expect(
      asUser(ids.otherOwner, (client) =>
        client.query("select private.change_member_role($1, $2, 'staff')", [
          ids.otherBusiness,
          ids.otherOwner,
        ]),
      ),
    ).rejects.toMatchObject({ code: "23514" });

    const role = await pool.query<{ role: string }>(
      "select role from business_members where business_id = $1",
      [ids.otherBusiness],
    );
    expect(role.rows[0]?.role).toBe("owner");
  });

  it("cannot be removed", async () => {
    await expect(
      asUser(ids.otherOwner, (client) =>
        client.query("select private.remove_member($1, $2)", [
          ids.otherBusiness,
          ids.otherOwner,
        ]),
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

describe("removal", () => {
  it("deletes the membership and records the event", async () => {
    await asUser(ids.ownerOne, async (client) => {
      await client.query("select private.remove_member($1, $2)", [
        ids.business,
        ids.viewer,
      ]);

      const member = await client.query(
        "select 1 from business_members where business_id = $1 and user_id = $2",
        [ids.business, ids.viewer],
      );
      expect(member.rowCount).toBe(0);

      const event = await client.query<{
        action: string;
        entity_id: string;
        summary: string;
      }>(
        `select action, entity_id, summary
           from activity_log
          where business_id = $1 and action = 'member.removed'`,
        [ids.business],
      );
      expect(event.rows[0]).toMatchObject({
        action: "member.removed",
        entity_id: ids.viewer,
      });
      expect(event.rows[0]?.summary).toBe("Removed Vic Vale from the team");
    });
  });

  it("refuses a staff removal", async () => {
    await expect(
      asUser(ids.staff, (client) =>
        client.query("select private.remove_member($1, $2)", [
          ids.business,
          ids.ownerTwo,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });
});
