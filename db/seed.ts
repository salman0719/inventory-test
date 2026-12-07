import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { z } from "zod";
import { databasePoolConfig } from "./env";
import * as schema from "./schema";
import { CATALOGUES, DEMO_BUSINESSES, DEMO_USERS } from "./seed-demo";
import {
  countSeedRows,
  seedDemoCatalogue,
  seedDemoPurchaseOrders,
} from "./seed-shared";

/**
 * The one demo seed: the same Demo Cafe / Demo Retail baseline locally and on
 * hosted Supabase, because Supabase Auth owns identity in both.
 *
 * Usage:
 *   tsx db/seed.ts [<cafeOwnerUuid> [<retailOwnerUuid> [<cafeStaffUuid> [<cafeViewerUuid>]]]]
 *
 * With no arguments it seeds the local fixture accounts (the `aaaaaaaa-…`
 * ids); `db:seed:auth` ensures those GoTrue accounts first. Against a hosted
 * project, pass the real Supabase Auth UUIDs instead — one owner for both
 * businesses is the normal demo setup, so the retail id defaults to the cafe
 * id, and the staff and viewer memberships are only written when their ids are
 * passed (or by default, with no arguments at all).
 *
 * Never writes `auth.users`: every id is verified read-only before anything
 * is written, and opening movements are recorded as the linked owner, because
 * fixture ids do not exist in hosted `auth.users`.
 */

// `z.uuid()` enforces the variant bits, which the long-standing fixture ids
// (`aaaaaaaa-…`) predate. They are internal defaults, so shape is enough here.
const UUID_SHAPE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const uuidShape = z
  .string()
  .regex(UUID_SHAPE, "Must be a UUID-shaped owner id.");

const input = z.object({
  cafeOwnerId: uuidShape,
  retailOwnerId: uuidShape,
  cafeStaffId: uuidShape.optional(),
  cafeViewerId: uuidShape.optional(),
});

const zeroArgs = process.argv[2] === undefined;

const args = input.safeParse({
  cafeOwnerId: process.argv[2] ?? DEMO_USERS[0].id,
  retailOwnerId: process.argv[3] ?? process.argv[2] ?? DEMO_USERS[1].id,
  cafeStaffId: process.argv[4] ?? (zeroArgs ? DEMO_USERS[2].id : undefined),
  cafeViewerId: process.argv[5] ?? (zeroArgs ? DEMO_USERS[3].id : undefined),
});

if (!args.success) {
  throw new Error(
    args.error.issues.map((issue) => issue.message).join(" ") +
      " Usage: tsx db/seed.ts [<cafeOwnerUuid> [<retailOwnerUuid> [<cafeStaffUuid> [<cafeViewerUuid>]]]]",
  );
}

const { cafeOwnerId, retailOwnerId, cafeStaffId, cafeViewerId } = args.data;

function ownerFor(businessId: string): string {
  return businessId === DEMO_BUSINESSES[0].id ? cafeOwnerId : retailOwnerId;
}

async function main(): Promise<void> {
  const { connectionString, ssl } = databasePoolConfig();
  const pool = new Pool({ connectionString, max: 1, ssl });
  const db = drizzle(pool, { schema });

  const memberships: {
    businessId: string;
    userId: string;
    role: "owner" | "staff" | "viewer";
  }[] = [
    {
      businessId: DEMO_BUSINESSES[0].id,
      userId: cafeOwnerId,
      role: "owner",
    },
    {
      businessId: DEMO_BUSINESSES[1].id,
      userId: retailOwnerId,
      role: "owner",
    },
  ];
  if (cafeStaffId) {
    memberships.push({
      businessId: DEMO_BUSINESSES[0].id,
      userId: cafeStaffId,
      role: "staff",
    });
  }
  if (cafeViewerId) {
    memberships.push({
      businessId: DEMO_BUSINESSES[0].id,
      userId: cafeViewerId,
      role: "viewer",
    });
  }

  try {
    for (const userId of [
      cafeOwnerId,
      retailOwnerId,
      cafeStaffId,
      cafeViewerId,
    ]) {
      if (!userId) continue;
      const found = await pool.query(
        "select id, email from auth.users where id = $1",
        [userId],
      );
      if (!found.rows[0]) {
        throw new Error(
          `seed: no Supabase Auth user ${userId}. ` +
            "Against hosted, pass the UUIDs of accounts that already exist; " +
            "locally, run `npm run db:seed:auth` first. This script never creates auth users.",
        );
      }
      console.log(
        `seed: auth user ${found.rows[0].email} (${userId}) confirmed.`,
      );
    }

    for (const business of DEMO_BUSINESSES) {
      await db
        .insert(schema.businesses)
        .values(business)
        .onConflictDoUpdate({
          target: schema.businesses.id,
          set: { name: business.name, businessType: business.businessType },
        });
    }

    for (const membership of memberships) {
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
      await seedDemoCatalogue(pool, catalogue, ownerFor(catalogue.businessId));
    }

    await seedDemoPurchaseOrders(pool);

    const counts = await countSeedRows(db);

    console.log(
      `seed: ok — ${counts.businesses} businesses, ${memberships.length} demo memberships, ${counts.products} products, ${counts.movements} opening movements, ${counts.orders} purchase orders (idempotent)`,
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
