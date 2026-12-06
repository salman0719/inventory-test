import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool, type PoolClient } from "pg";
import { databaseUrl } from "../../db/env";
import { logoStoragePath } from "../../src/lib/branding-limits";
import {
  getDocumentSettings,
  saveDocumentBranding,
  saveLogoPath,
  saveReceiptOptions,
} from "../../src/lib/document-settings";

/**
 * Branding and receipt settings (slice S6, R6/D6) against real Postgres.
 *
 * These are the four behaviours the screen depends on: a business with no row reads
 * the defaults instead of an empty letterhead, an owner can write the letterhead and
 * the options without one save erasing the other, a staff member is refused, and a
 * logo path that names another business is refused by the table rather than stored.
 *
 * The default read runs before any row exists; the staff case commits a row, because
 * the refusal comes from the policy on a second session.
 */

const pool = new Pool({ connectionString: databaseUrl(), max: 4 });

const ids = {
  business: randomUUID(),
  otherBusiness: randomUUID(),
  owner: randomUUID(),
  staff: randomUUID(),
  otherOwner: randomUUID(),
};

const businessIds = [ids.business, ids.otherBusiness];
const userIds = [ids.owner, ids.staff, ids.otherOwner];

async function asUser<T>(
  userId: string,
  fn: (client: PoolClient) => Promise<T>,
  { commit = false } = {},
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("set local role authenticated");
    await client.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userId }),
    ]);
    const result = await fn(client);
    await client.query(commit ? "commit" : "rollback");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

beforeAll(async () => {
  await pool.query(
    `insert into businesses (id, name, business_type)
     values ($1, 'Settings Cafe', 'cafe'), ($2, 'Other Shop', 'retail')`,
    businessIds,
  );
  await pool.query(
    `insert into auth.users (id, email) values
       ($1, 'settings-owner@test.invalid'),
       ($2, 'settings-staff@test.invalid'),
       ($3, 'settings-other@test.invalid')`,
    userIds,
  );
  await pool.query(
    `insert into business_members (business_id, user_id, role) values
       ($1, $2, 'owner'), ($1, $3, 'staff'), ($4, $5, 'owner')`,
    [ids.business, ids.owner, ids.staff, ids.otherBusiness, ids.otherOwner],
  );
});

afterAll(async () => {
  await pool.query("delete from businesses where id = any($1::uuid[])", [
    businessIds,
  ]);
  await pool.query("delete from auth.users where id = any($1::uuid[])", [
    userIds,
  ]);
  await pool.end();
});

const defaults = {
  logoPath: null,
  address: null,
  abn: null,
  email: null,
  footer: null,
  showAmounts: true,
  showEvidence: true,
  showSignatures: true,
};

describe("document settings", () => {
  it("reads the defaults for a business that has never saved any", async () => {
    const settings = await asUser(ids.owner, (client) =>
      getDocumentSettings(ids.owner, ids.business, client),
    );

    expect(settings).toEqual(defaults);
  });

  it("round-trips the letterhead and the receipt options without erasing either", async () => {
    const result = await asUser(ids.owner, async (client) => {
      const branding = await saveDocumentBranding(
        ids.owner,
        ids.business,
        {
          address: "12 Test Street\nSuburb NSW 2000",
          abn: "51824753556",
          email: "hello@example.invalid",
        },
        client,
      );

      // Saved second, from the other card: it must not blank the letterhead.
      const options = await saveReceiptOptions(
        ids.owner,
        ids.business,
        {
          footer: "Thanks for your delivery.",
          showAmounts: false,
          showEvidence: false,
          showSignatures: false,
        },
        client,
      );

      return {
        branding,
        options,
        settings: await getDocumentSettings(ids.owner, ids.business, client),
      };
    });

    expect(result.branding).toBe(true);
    expect(result.options).toBe(true);
    expect(result.settings).toEqual({
      logoPath: null,
      address: "12 Test Street\nSuburb NSW 2000",
      abn: "51824753556",
      email: "hello@example.invalid",
      footer: "Thanks for your delivery.",
      showAmounts: false,
      showEvidence: false,
      showSignatures: false,
    });
  });

  it("moves the logo path and reports the object it replaced, then clears it", async () => {
    const first = logoStoragePath(ids.business, randomUUID(), "image/png");
    const second = logoStoragePath(ids.business, randomUUID(), "image/webp");

    const result = await asUser(ids.owner, async (client) => {
      const created = await saveLogoPath(
        ids.owner,
        ids.business,
        first,
        client,
      );
      const replaced = await saveLogoPath(
        ids.owner,
        ids.business,
        second,
        client,
      );
      const saved = await getDocumentSettings(ids.owner, ids.business, client);
      const cleared = await saveLogoPath(ids.owner, ids.business, null, client);
      const after = await getDocumentSettings(ids.owner, ids.business, client);
      return { created, replaced, saved, cleared, after };
    });

    expect(result.created).toEqual({ ok: true, previous: null });
    expect(result.replaced).toEqual({ ok: true, previous: first });
    expect(result.saved.logoPath).toBe(second);
    expect(result.cleared).toEqual({ ok: true, previous: second });
    expect(result.after.logoPath).toBeNull();
  });

  it("refuses a logo path that points at another business", async () => {
    const foreign = logoStoragePath(
      ids.otherBusiness,
      randomUUID(),
      "image/png",
    );

    const refused = await asUser(ids.owner, (client) =>
      saveLogoPath(ids.owner, ids.business, foreign, client),
    );

    expect(refused).toEqual({
      ok: false,
      error: "That logo does not fit the branding limits.",
    });
  });

  it("refuses staff writes and leaves the owner's settings readable", async () => {
    await asUser(
      ids.owner,
      async (client) => {
        await client.query(
          `insert into business_document_settings
             (business_id, document_address)
           values ($1, '12 Owner Street')`,
          [ids.business],
        );
      },
      { commit: true },
    );

    const staffBranding = await saveDocumentBranding(ids.staff, ids.business, {
      address: "9 Staff Street",
      abn: null,
      email: null,
    });
    const staffOptions = await saveReceiptOptions(ids.staff, ids.business, {
      footer: "Staff footer",
      showAmounts: false,
      showEvidence: false,
      showSignatures: false,
    });
    const read = await getDocumentSettings(ids.owner, ids.business);

    expect(staffBranding).toBe(false);
    expect(staffOptions).toBe(false);
    expect(read.address).toBe("12 Owner Street");
    expect(read.footer).toBeNull();
    // The appendix option's column default, on a row that never named it.
    expect(read.showEvidence).toBe(true);

    await pool.query(
      "delete from business_document_settings where business_id = $1",
      [ids.business],
    );
  });
});
