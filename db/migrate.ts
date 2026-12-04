import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { databaseUrl, hostedOwnerUrl, hostedSsl } from "./env";

/**
 * Apply committed migrations from db/migrations in order, exactly once.
 *
 * `--require-migrations` makes an empty run a failure, so CI cannot pass without
 * a migration having been applied. Local development may run this repeatedly.
 *
 * Local development runs against local Supabase, whose GoTrue owns `auth.users`,
 * so no identity shim is needed. `--hosted` applies the same migrations to the
 * hosted project using SUPABASE_DB_URL (owner role, session pooler).
 */
const REQUIRE_MIGRATIONS = process.argv.includes("--require-migrations");
const HOSTED = process.argv.includes("--hosted");

async function appliedCount(pool: Pool): Promise<number> {
  const table = await pool.query<{ exists: boolean }>(
    "select to_regclass('drizzle.__drizzle_migrations') is not null as exists",
  );
  if (!table.rows[0]?.exists) return 0;
  const count = await pool.query<{ n: number }>(
    "select count(*)::int as n from drizzle.__drizzle_migrations",
  );
  return count.rows[0]?.n ?? 0;
}

async function main(): Promise<void> {
  const url = HOSTED ? hostedOwnerUrl() : databaseUrl();
  const pool = new Pool({
    connectionString: url,
    max: 1,
    ssl: HOSTED ? hostedSsl() : undefined,
  });

  try {
    console.log(
      `migrate: ${HOSTED ? "hosted Supabase" : "local Supabase"} (auth.users owned by GoTrue)`,
    );

    const before = await appliedCount(pool);
    await migrate(drizzle(pool), { migrationsFolder: "db/migrations" });
    const after = await appliedCount(pool);
    const applied = after - before;

    console.log(
      `migrate: applied ${applied} migration(s), ${after} tracked in total`,
    );

    if (REQUIRE_MIGRATIONS && applied === 0) {
      console.error(
        "migrate: --require-migrations was set but nothing was applied. " +
          "The migrations folder is empty, or this database is already current.",
      );
      process.exitCode = 1;
    }
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  // Print the cause chain: Drizzle and pg both wrap the useful message.
  console.error("migrate: failed");
  console.error(error);
  process.exitCode = 1;
});
