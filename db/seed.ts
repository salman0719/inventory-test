import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { databaseUrl, loadEnv } from "./env";
import * as schema from "./schema";
import { CATALOGUES, DEMO_BUSINESSES } from "./seed-demo";
import { ensureLocalAuthUsers } from "./seed-auth";
import {
  countSeedRows,
  seedDemoCatalogue,
  seedDemoPurchaseOrders,
} from "./seed-shared";

/**
 * Idempotent demo seed: three demo accounts, two businesses, their memberships,
 * fictional suppliers, the catalogue (60 cafe ingredients, 160 retail lines) and
 * opening stock.
 *
 * Products upsert on (business_id, sku), so re-running updates rather than
 * duplicates. Opening balances are written as `opening` stock movements, one per
 * product, guarded so a second run adds none: stock is always the ledger's sum.
 * Two cafe purchase orders demonstrate the receiving flow; the retail store stays
 * empty, which is a valid first state for a new business.
 *
 * Local Supabase only: `auth.users` belongs to GoTrue, so the accounts are
 * created through its admin API (`SUPABASE_SECRET_KEY`) and keep their fixture
 * ids, which is what the memberships and the ledger reference. A non-loopback
 * database is refused outright.
 */
/**
 * Reserved `.invalid` addresses (RFC 2606), deliberately unusable as real
 * accounts.
 */
const DEMO_USERS = [
  {
    id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    email: "owner@demo-cafe.invalid",
    fullName: "Amina Haddad",
  },
  {
    id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
    email: "owner@demo-retail.invalid",
    fullName: "Priya Nair",
  },
  {
    id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
    email: "staff@demo-cafe.invalid",
    fullName: "Tomas Ferreira",
  },
] as const;

const DEMO_MEMBERSHIPS = [
  {
    businessId: DEMO_BUSINESSES[0].id,
    userId: DEMO_USERS[0].id,
    role: "owner",
  },
  {
    businessId: DEMO_BUSINESSES[1].id,
    userId: DEMO_USERS[1].id,
    role: "owner",
  },
  {
    businessId: DEMO_BUSINESSES[0].id,
    userId: DEMO_USERS[2].id,
    role: "staff",
  },
] as const;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

async function main(): Promise<void> {
  const url = databaseUrl();
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error("seed: DATABASE_URL is not a valid URL.");
  }
  if (!LOOPBACK_HOSTS.has(host)) {
    throw new Error(
      `seed: refusing a non-loopback database (${host}). ` +
        "Demo data is local-only; use `db:seed:account` against a real business.",
    );
  }

  loadEnv();
  const apiUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!apiUrl) {
    throw new Error(
      "seed: NEXT_PUBLIC_SUPABASE_URL is not set. It must be the local Supabase API (http://127.0.0.1:54321).",
    );
  }

  const identities = await ensureLocalAuthUsers({
    apiUrl,
    secretKey: process.env.SUPABASE_SECRET_KEY ?? "",
    password: process.env.LOCAL_DEV_AUTH_PASSWORD ?? "LocalDevPass123!",
    users: [...DEMO_USERS],
  });
  console.log(
    `seed: auth — ${identities.created} created, ${identities.updated} updated in GoTrue`,
  );

  const pool = new Pool({ connectionString: url, max: 1 });
  const db = drizzle(pool, { schema });

  try {
    for (const business of DEMO_BUSINESSES) {
      await db
        .insert(schema.businesses)
        .values(business)
        .onConflictDoUpdate({
          target: schema.businesses.id,
          set: { name: business.name, businessType: business.businessType },
        });
    }

    for (const membership of DEMO_MEMBERSHIPS) {
      await db
        .insert(schema.businessMembers)
        .values(membership)
        .onConflictDoUpdate({
          target: [
            schema.businessMembers.businessId,
            schema.businessMembers.userId,
          ],
          set: { role: membership.role },
        });
    }

    for (const catalogue of CATALOGUES) {
      await seedDemoCatalogue(pool, catalogue, catalogue.ownerId);
    }

    await seedDemoPurchaseOrders(pool);

    const counts = await countSeedRows(db);

    console.log(
      `seed: ok — ${counts.businesses} businesses, ${DEMO_USERS.length} demo users, ${counts.members} memberships, ${counts.products} products, ${counts.movements} opening movements, ${counts.orders} purchase orders (idempotent)`,
    );
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(
    "seed: failed —",
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
});
