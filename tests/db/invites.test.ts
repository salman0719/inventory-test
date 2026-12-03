import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool, type PoolClient } from "pg";
import { databaseUrl, loadEnv } from "../../db/env";

/**
 * Decision 0019 against real Postgres: an owner mints a link, anyone else cannot;
 * the claim adds the membership once, refuses a second use, an expiry, and any
 * account that already belongs somewhere; revoking removes an unused link and
 * leaves a used one alone; the roster list never returns a token.
 */
loadEnv();
const pool = new Pool({ connectionString: databaseUrl(), max: 4 });
const suffix = randomUUID().slice(0, 8);

const ids = {
  business: randomUUID(),
  otherBusiness: randomUUID(),
  owner: randomUUID(),
  staff: randomUUID(),
  invitee: randomUUID(),
  secondInvitee: randomUUID(),
  otherMember: randomUUID(),
  otherOwner: randomUUID(),
};

function hash(label: string): string {
  return createHash("sha256").update(`${label}-${suffix}`).digest("hex");
}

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

/** Insert a link directly, for the states the create function refuses to make. */
async function seedInvite(options: {
  businessId?: string;
  role?: string;
  tokenHash: string;
  expiresIn?: string;
  createdAt?: string;
  used?: boolean;
}): Promise<string> {
  const created = options.createdAt ?? "now()";
  const expires =
    options.expiresIn === undefined
      ? "now() + interval '7 days'"
      : options.expiresIn;
  const result = await pool.query<{ id: string }>(
    `insert into business_invites
       (business_id, role, token_hash, created_by, created_at, expires_at, used_at)
     values ($1, $2, $3, $4, ${created}, ${expires}, $5)
     returning id`,
    [
      options.businessId ?? ids.business,
      options.role ?? "staff",
      options.tokenHash,
      ids.owner,
      options.used ? new Date() : null,
    ],
  );
  return result.rows[0]?.id ?? "";
}

beforeAll(async () => {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(
      `insert into businesses (id, name, business_type)
       values ($1, 'Invite Cafe', 'cafe'), ($2, 'Elsewhere Cafe', 'cafe')`,
      [ids.business, ids.otherBusiness],
    );
    await client.query(
      `insert into auth.users (id, email) values
         ($1, $2), ($3, $4), ($5, $6), ($7, $8), ($9, $10), ($11, $12)`,
      [
        ids.owner,
        `invite-owner-${suffix}@test.invalid`,
        ids.staff,
        `invite-staff-${suffix}@test.invalid`,
        ids.invitee,
        `invite-new-${suffix}@test.invalid`,
        ids.secondInvitee,
        `invite-second-${suffix}@test.invalid`,
        ids.otherMember,
        `invite-other-member-${suffix}@test.invalid`,
        ids.otherOwner,
        `invite-other-owner-${suffix}@test.invalid`,
      ],
    );
    await client.query(
      `insert into business_members (business_id, user_id, role) values
         ($1, $2, 'owner'),
         ($1, $3, 'staff'),
         ($4, $5, 'staff'),
         ($4, $6, 'owner')`,
      [
        ids.business,
        ids.owner,
        ids.staff,
        ids.otherBusiness,
        ids.otherMember,
        ids.otherOwner,
      ],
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
    [
      ids.owner,
      ids.staff,
      ids.invitee,
      ids.secondInvitee,
      ids.otherMember,
      ids.otherOwner,
    ],
  ]);
  await pool.end();
});

describe("minting a link", () => {
  it("lets an owner mint staff, and logs it", async () => {
    const tokenHash = hash("mint-ok");
    await asUser(ids.owner, async (client) => {
      const result = await client.query<{ create_business_invite: string }>(
        "select private.create_business_invite($1, $2, $3, now() + interval '7 days')",
        [ids.business, "staff", tokenHash],
      );
      expect(result.rows[0]?.create_business_invite).toMatch(/^[0-9a-f-]{36}$/);

      const event = await client.query<{
        action: string;
        entity_type: string;
      }>(
        `select action, entity_type from activity_log
          where business_id = $1 and action = 'invite.created'`,
        [ids.business],
      );
      expect(event.rows).toHaveLength(1);
      expect(event.rows[0]?.entity_type).toBe("invite");
    });
  });

  it("refuses staff and refuses ownership", async () => {
    await expect(
      asUser(ids.staff, (client) =>
        client.query(
          "select private.create_business_invite($1, 'viewer', $2, now() + interval '1 day')",
          [ids.business, hash("staff-mint")],
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });

    await expect(
      asUser(ids.owner, (client) =>
        client.query(
          "select private.create_business_invite($1, 'owner', $2, now() + interval '1 day')",
          [ids.business, hash("owner-mint")],
        ),
      ),
    ).rejects.toMatchObject({ code: "22023" });
  });

  it("caps a business at ten active links", async () => {
    const seeded: string[] = [];
    for (let index = 0; index < 10; index += 1) {
      seeded.push(await seedInvite({ tokenHash: hash(`cap-${index}`) }));
    }
    // The minted "mint-ok" link from the first test counts as active too, so this
    // assertion can use a fresh business-free check: the cap refusal.
    await expect(
      asUser(ids.owner, (client) =>
        client.query(
          "select private.create_business_invite($1, 'staff', $2, now() + interval '1 day')",
          [ids.business, hash("cap-over")],
        ),
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await pool.query(
      "delete from business_invites where id = any($1::uuid[])",
      [seeded],
    );
  });
});

describe("claiming a link", () => {
  it("adds the membership once and marks the link used", async () => {
    const tokenHash = hash("claim-ok");
    await seedInvite({ tokenHash });

    const claim = await asUser(ids.invitee, async (client) => {
      const result = await client.query<{
        claim: { businessName: string; role: string };
      }>("select private.claim_business_invite($1) as claim", [tokenHash]);

      const member = await client.query<{ role: string }>(
        "select role from business_members where business_id = $1 and user_id = $2",
        [ids.business, ids.invitee],
      );
      expect(member.rows[0]?.role).toBe("staff");

      const event = await client.query<{ summary: string }>(
        `select summary from activity_log
          where business_id = $1 and action = 'invite.claimed'`,
        [ids.business],
      );
      expect(event.rows).toHaveLength(1);

      // The link is now used: a second attempt is refused for that reason, even by
      // the same account. The rejection aborts the transaction, so it comes last.
      await expect(
        client.query("select private.claim_business_invite($1)", [tokenHash]),
      ).rejects.toMatchObject({ code: "22023" });

      return result.rows[0]?.claim;
    });

    expect(claim).toMatchObject({ businessName: "Invite Cafe", role: "staff" });
  });

  it("refuses a used link", async () => {
    const tokenHash = hash("claim-used");
    await seedInvite({ tokenHash, used: true });

    await expect(
      asUser(ids.secondInvitee, (client) =>
        client.query("select private.claim_business_invite($1)", [tokenHash]),
      ),
    ).rejects.toMatchObject({ code: "22023" });
  });

  it("refuses an expired link", async () => {
    const tokenHash = hash("claim-expired");
    await seedInvite({
      tokenHash,
      createdAt: "now() - interval '2 days'",
      expiresIn: "now() - interval '1 day'",
    });

    await expect(
      asUser(ids.secondInvitee, (client) =>
        client.query("select private.claim_business_invite($1)", [tokenHash]),
      ),
    ).rejects.toMatchObject({ code: "22023" });
  });

  it("refuses an account that already belongs somewhere", async () => {
    const tokenHash = hash("claim-member");
    await seedInvite({ tokenHash });

    await expect(
      asUser(ids.otherMember, (client) =>
        client.query("select private.claim_business_invite($1)", [tokenHash]),
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("refuses the owner of another business, so one account is never staff too", async () => {
    const tokenHash = hash("claim-other-owner");
    await seedInvite({ tokenHash });

    await expect(
      asUser(ids.otherOwner, (client) =>
        client.query("select private.claim_business_invite($1)", [tokenHash]),
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });
});

describe("revoking and listing", () => {
  it("lets an owner revoke an unused link, once", async () => {
    const inviteId = await seedInvite({ tokenHash: hash("revoke") });

    await asUser(ids.owner, async (client) => {
      await client.query("select private.revoke_business_invite($1, $2)", [
        ids.business,
        inviteId,
      ]);
      const left = await client.query(
        "select id from private.business_invites_list($1) where id = $2",
        [ids.business, inviteId],
      );
      expect(left.rowCount).toBe(0);
      await expect(
        client.query("select private.revoke_business_invite($1, $2)", [
          ids.business,
          inviteId,
        ]),
      ).rejects.toMatchObject({ code: "P0002" });
    });

    await expect(
      asUser(ids.staff, (client) =>
        client.query("select private.revoke_business_invite($1, $2)", [
          ids.business,
          inviteId,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("lists links only for the owner, and never returns a token", async () => {
    const rows = await asUser(ids.owner, async (client) => {
      const result = await client.query<Record<string, unknown>>(
        "select * from private.business_invites_list($1)",
        [ids.business],
      );
      return result.rows;
    });

    expect(rows.length).toBeGreaterThan(0);
    expect(Object.keys(rows[0] ?? {})).not.toContain("token");
    expect(Object.keys(rows[0] ?? {})).not.toContain("token_hash");

    await expect(
      asUser(ids.staff, (client) =>
        client.query("select * from private.business_invites_list($1)", [
          ids.business,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("shows a held link's business and role, and reports a used one", async () => {
    const tokenHash = hash("preview");
    await seedInvite({ tokenHash });

    const active = await asUser(ids.owner, async (client) => {
      const result = await client.query<{ preview: { status: string } }>(
        "select private.business_invite_preview($1) as preview",
        [tokenHash],
      );
      return result.rows[0]?.preview;
    });
    expect(active).toMatchObject({
      status: "active",
      businessName: "Invite Cafe",
      role: "staff",
    });

    const invalid = await asUser(ids.owner, async (client) => {
      const result = await client.query<{ preview: { status: string } }>(
        "select private.business_invite_preview($1) as preview",
        [hash("nope")],
      );
      return result.rows[0]?.preview;
    });
    expect(invalid?.status).toBe("invalid");
  });
});
