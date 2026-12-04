import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool, type PoolClient } from "pg";
import { appDatabaseUrl, databaseUrl, loadEnv } from "../../db/env";

/**
 * Decisions 0019 and 0020 against real Postgres: an owner mints a link for one
 * address, anyone else cannot; the claim adds the membership once, refuses a second
 * use, an expiry, the wrong address and any account that already belongs somewhere;
 * revoking removes an unused link and leaves a used one alone; the roster list never
 * returns a token; and a visitor with no session can read a link's state and address
 * and nothing else.
 */
loadEnv();
const pool = new Pool({ connectionString: databaseUrl(), max: 4 });
const appPool = new Pool({ connectionString: appDatabaseUrl(), max: 2 });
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
  pendingApplicant: randomUUID(),
};

/** The addresses the fixture accounts carry; the claim compares against these. */
const emails = {
  owner: `invite-owner-${suffix}@test.invalid`,
  staff: `invite-staff-${suffix}@test.invalid`,
  invitee: `invite-new-${suffix}@test.invalid`,
  // Deliberately upper case: auth.users.email is whatever the provider wrote, so the
  // claim has to lower-case it before comparing.
  secondInvitee: `INVITE-SECOND-${suffix}@TEST.INVALID`,
  otherMember: `invite-other-member-${suffix}@test.invalid`,
  otherOwner: `invite-other-owner-${suffix}@test.invalid`,
  pendingApplicant: `invite-pending-${suffix}@test.invalid`,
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

/**
 * Run `fn` as `app_user` with no identity, the way a signed-out visitor's read runs.
 *
 * This connects as the role itself, exactly like the application's visitor path
 * (`withVisitor`): the local owner is not a superuser, so it cannot `SET ROLE`
 * to `app_user`, and `noinherit` keeps `authenticated`'s grants away here.
 */
async function asVisitor<T>(
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await appPool.connect();
  try {
    await client.query("begin");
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
  email?: string | null;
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
       (business_id, role, token_hash, email, created_by, created_at, expires_at, used_at)
     values ($1, $2, $3, $4, $5, ${created}, ${expires}, $6)
     returning id`,
    [
      options.businessId ?? ids.business,
      options.role ?? "staff",
      options.tokenHash,
      options.email ?? null,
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
         ($1, $2), ($3, $4), ($5, $6), ($7, $8), ($9, $10), ($11, $12), ($13, $14)`,
      [
        ids.owner,
        emails.owner,
        ids.staff,
        emails.staff,
        ids.invitee,
        emails.invitee,
        ids.secondInvitee,
        emails.secondInvitee,
        ids.otherMember,
        emails.otherMember,
        ids.otherOwner,
        emails.otherOwner,
        ids.pendingApplicant,
        emails.pendingApplicant,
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
    // An account that asked to open its own business and is still waiting. It is not a
    // member of anything, so only the pending-registration rule stops it joining.
    await client.query(
      `insert into signup_requests
         (user_id, email, full_name, business_name, business_type, status)
       values ($1, $2, 'Pending Applicant', 'Pending Cafe', 'cafe', 'pending')`,
      [ids.pendingApplicant, emails.pendingApplicant],
    );
    // The joiner gave a name at sign-up; the claim has to record that, not the
    // address whose local part used to stand in for it.
    await client.query(
      `update auth.users set raw_user_meta_data = '{"full_name":"Sam Rivers"}'::jsonb
        where id = $1`,
      [ids.invitee],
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
  await pool.query("delete from signup_requests where user_id = $1", [
    ids.pendingApplicant,
  ]);
  await pool.query("delete from auth.users where id = any($1::uuid[])", [
    [
      ids.owner,
      ids.staff,
      ids.invitee,
      ids.secondInvitee,
      ids.otherMember,
      ids.otherOwner,
      ids.pendingApplicant,
    ],
  ]);
  await pool.end();
  await appPool.end();
});

describe("minting a link", () => {
  it("lets an owner mint staff, and logs it", async () => {
    const tokenHash = hash("mint-ok");
    await asUser(ids.owner, async (client) => {
      const result = await client.query<{ create_business_invite: string }>(
        "select private.create_business_invite($1, $2, $3, $4, now() + interval '7 days')",
        [ids.business, "staff", tokenHash, "new-staff@test.invalid"],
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

  it("refuses an address that is already in this business, and writes nothing", async () => {
    const tokenHash = hash("mint-same-member");

    await asUser(ids.owner, async (client) => {
      // A savepoint, so the abort the refusal causes can be rolled back and the table
      // read in the same transaction: an invite row here would be a slot spent on a
      // link nobody could claim.
      await client.query("savepoint mint");
      await expect(
        client.query(
          "select private.create_business_invite($1, 'staff', $2, $3, now() + interval '7 days')",
          [ids.business, tokenHash, emails.staff],
        ),
      ).rejects.toMatchObject({
        code: "23505",
        message: "That address is already in this business.",
      });
      await client.query("rollback to savepoint mint");

      // Read through the owner's own function: `authenticated` holds no grant on the
      // table itself (RLS, no policies), so the list is how an owner sees its state.
      const listed = await client.query<{ email: string }>(
        "select email from private.business_invites_list($1)",
        [ids.business],
      );
      expect(listed.rows.map((row) => row.email)).not.toContain(emails.staff);
    });
  });

  it("refuses an address that works in another business, without naming it", async () => {
    const error: unknown = await asUser(ids.owner, (client) =>
      client.query(
        "select private.create_business_invite($1, 'staff', $2, $3, now() + interval '7 days')",
        [ids.business, hash("mint-other-member"), emails.otherMember],
      ),
    ).catch((caught: unknown) => caught);

    expect(error).toMatchObject({
      code: "23505",
      message:
        "That address already works in another business. One account can work in one business, so it cannot be invited here.",
    });
    // The owner asking is not told which other business employs the address.
    expect((error as { message: string }).message).not.toContain(
      "Elsewhere Cafe",
    );
  });

  it("refuses staff and refuses ownership", async () => {
    await expect(
      asUser(ids.staff, (client) =>
        client.query(
          "select private.create_business_invite($1, 'viewer', $2, $3, now() + interval '1 day')",
          [ids.business, hash("staff-mint"), "viewer@test.invalid"],
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });

    await expect(
      asUser(ids.owner, (client) =>
        client.query(
          "select private.create_business_invite($1, 'owner', $2, $3, now() + interval '1 day')",
          [ids.business, hash("owner-mint"), "owner@test.invalid"],
        ),
      ),
    ).rejects.toMatchObject({ code: "22023" });
  });

  it("refuses a link with no address, or one the table would not store", async () => {
    for (const value of [
      null,
      "",
      "dana",
      "Dana@Example.com",
      "dana@example",
    ]) {
      await expect(
        asUser(ids.owner, (client) =>
          client.query(
            "select private.create_business_invite($1, 'staff', $2, $3, now() + interval '1 day')",
            [ids.business, hash(`bad-email-${String(value)}`), value],
          ),
        ),
      ).rejects.toMatchObject({ code: "22023" });
    }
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
          "select private.create_business_invite($1, 'staff', $2, $3, now() + interval '1 day')",
          [ids.business, hash("cap-over"), "cap@test.invalid"],
        ),
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await pool.query(
      "delete from business_invites where id = any($1::uuid[])",
      [seeded],
    );
  });

  it("refuses an address with a registration waiting for review", async () => {
    // The claim refuses the pair as well, but the owner is the one holding the form
    // and can still choose another person, so no dead link is minted at all.
    await expect(
      asUser(ids.owner, (client) =>
        client.query(
          "select private.create_business_invite($1, 'staff', $2, $3, now() + interval '1 day')",
          [ids.business, hash("mint-pending"), emails.pendingApplicant],
        ),
      ),
    ).rejects.toMatchObject({
      code: "23505",
      message:
        "That address has a business registration waiting for review, so it cannot join a team yet.",
    });
  });
});

describe("claiming a link", () => {
  it("adds the membership once and marks the link used", async () => {
    const tokenHash = hash("claim-ok");
    await seedInvite({ tokenHash, email: emails.invitee });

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
      expect(event.rows[0]?.summary).toBe(
        "Sam Rivers joined through an invite link",
      );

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
    await seedInvite({ tokenHash, email: emails.otherMember });

    await expect(
      asUser(ids.otherMember, (client) =>
        client.query("select private.claim_business_invite($1)", [tokenHash]),
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("refuses an account the link was not sent to, and does not burn the link", async () => {
    const tokenHash = hash("claim-wrong-email");
    await seedInvite({ tokenHash, email: emails.invitee });

    await expect(
      asUser(ids.secondInvitee, (client) =>
        client.query("select private.claim_business_invite($1)", [tokenHash]),
      ),
    ).rejects.toMatchObject({ code: "28000" });

    // The refusal raises before `used_at` is written, so a forwarded link still works
    // for the person it names.
    const row = await pool.query<{ used_at: Date | null }>(
      "select used_at from business_invites where token_hash = $1",
      [tokenHash],
    );
    expect(row.rows[0]?.used_at).toBeNull();
  });

  it("accepts the address whatever case the account stored it in", async () => {
    const tokenHash = hash("claim-email-case");
    // The fixture account's address is upper case; the invite's is lower case.
    await seedInvite({
      tokenHash,
      email: `invite-second-${suffix}@test.invalid`,
    });

    const claimed = await asUser(ids.secondInvitee, async (client) => {
      const result = await client.query<{ claim: { businessName: string } }>(
        "select private.claim_business_invite($1) as claim",
        [tokenHash],
      );
      return result.rows[0]?.claim;
    });

    expect(claimed).toMatchObject({ businessName: "Invite Cafe" });
  });

  it("refuses the owner of another business, so one account is never staff too", async () => {
    const tokenHash = hash("claim-other-owner");
    await seedInvite({ tokenHash, email: emails.otherOwner });

    await expect(
      asUser(ids.otherOwner, (client) =>
        client.query("select private.claim_business_invite($1)", [tokenHash]),
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("refuses a link with no address, so no unbound bearer link can be claimed", async () => {
    // The shape 0030 left behind: live, unused and naming nobody.
    const tokenHash = hash("claim-unbound");
    await seedInvite({ tokenHash, email: null });

    await expect(
      asUser(ids.secondInvitee, (client) =>
        client.query("select private.claim_business_invite($1)", [tokenHash]),
      ),
    ).rejects.toMatchObject({ code: "22023" });

    const row = await pool.query<{ used_at: Date | null }>(
      "select used_at from business_invites where token_hash = $1",
      [tokenHash],
    );
    expect(row.rows[0]?.used_at).toBeNull();
  });

  it("reports an unbound link as expired to a visitor and to its holder", async () => {
    const tokenHash = hash("unbound-preview");
    await seedInvite({ tokenHash, email: null });

    const visitor = await asVisitor(async (client) => {
      const result = await client.query<{ preview: { status: string } }>(
        "select private.business_invite_visitor($1) as preview",
        [tokenHash],
      );
      return result.rows[0]?.preview.status;
    });
    expect(visitor).toBe("expired");

    const holder = await asUser(ids.owner, async (client) => {
      const result = await client.query<{ preview: { status: string } }>(
        "select private.business_invite_preview($1) as preview",
        [tokenHash],
      );
      return result.rows[0]?.preview.status;
    });
    expect(holder).toBe("expired");
  });

  it("refuses an account with a business registration waiting for review", async () => {
    const tokenHash = hash("claim-pending");
    await seedInvite({ tokenHash, email: emails.pendingApplicant });

    const error: unknown = await asUser(ids.pendingApplicant, (client) =>
      client.query("select private.claim_business_invite($1)", [tokenHash]),
    ).catch((caught: unknown) => caught);

    expect(error).toMatchObject({
      code: "23505",
      message:
        "This account has a business registration waiting for review, so it cannot join a team. Finish that first, or join with a different account.",
    });

    // Nothing is written: the person can be approved as an owner, or ask for the
    // registration to be withdrawn, and the link still works afterwards.
    const row = await pool.query<{ used_at: Date | null }>(
      "select used_at from business_invites where token_hash = $1",
      [tokenHash],
    );
    expect(row.rows[0]?.used_at).toBeNull();
  });
});

describe("a visitor with no account", () => {
  it("reads the link's state and address as app_user, and nothing else", async () => {
    const tokenHash = hash("visitor");
    await seedInvite({ tokenHash, email: emails.invitee });

    const preview = await asVisitor(async (client) => {
      const result = await client.query<{
        preview: { status: string; email: string };
      }>("select private.business_invite_visitor($1) as preview", [tokenHash]);
      return result.rows[0]?.preview;
    });

    expect(preview).toMatchObject({ status: "active", email: emails.invitee });

    // The signed-in preview stays closed to this path: the role holds no inherited
    // grants, so it can execute the one function it was given and no other.
    await expect(
      asVisitor((client) =>
        client.query("select private.business_invite_preview($1)", [tokenHash]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("reports a used link and an unknown token", async () => {
    const usedHash = hash("visitor-used");
    await seedInvite({
      tokenHash: usedHash,
      email: emails.invitee,
      used: true,
    });

    const status = async (tokenHash: string) =>
      asVisitor(async (client) => {
        const result = await client.query<{ preview: { status: string } }>(
          "select private.business_invite_visitor($1) as preview",
          [tokenHash],
        );
        return result.rows[0]?.preview.status;
      });

    expect(await status(usedHash)).toBe("used");
    expect(await status(hash("visitor-none"))).toBe("invalid");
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
    // The owner sees who each link is for; that is the point of storing the address.
    expect(Object.keys(rows[0] ?? {})).toContain("email");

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
    // The link names the account that holds it, so the preview reports it as active.
    await seedInvite({ tokenHash, email: emails.owner });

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
