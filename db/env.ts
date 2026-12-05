import { existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * tsx scripts do not get Next.js env loading, so read `.env.local` then `.env`.
 * Values already present in the environment win: CI sets DATABASE_URL directly.
 */
export function loadEnv(): void {
  for (const file of [".env.local", ".env"]) {
    const path = resolve(process.cwd(), file);
    if (!existsSync(path)) continue;
    try {
      process.loadEnvFile(path);
    } catch {
      // A malformed or unreadable file is not fatal: an explicit env var may
      // already be set, and databaseUrl() reports a missing URL clearly.
    }
  }
}

export function databaseUrl(): string {
  loadEnv();
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. Run `npm run new:ports` or add it to .env.local.",
    );
  }
  return url;
}

/**
 * The connection string for `app_user`, the role the application connects as.
 *
 * Written by `npm run db:app-role -- --local` (local Supabase) or the hosted
 * `db:app-role` (Supabase session pooler). Unlike the owner URL, this role has
 * no `bypassrls` and inherits nothing, so tests that use it exercise the exact
 * grants the request path has.
 */
export function appDatabaseUrl(): string {
  loadEnv();
  const url = process.env.DATABASE_URL_APP;
  if (!url) {
    throw new Error(
      "DATABASE_URL_APP is not set. Run `npm run db:app-role:local` for the local database.",
    );
  }
  return url;
}

/**
 * The hosted owner connection, used by hosted migrations and hosted app-role provisioning.
 *
 * Supavisor exposes the same host on 5432 (session mode) and 6543 (transaction
 * mode). Migrations run on session mode: the whole run uses one pooled client
 * and one transaction per batch, and session mode keeps that client on a single
 * backend, so session-level state (SET, temporary objects, or an advisory lock a
 * future migration might take) behaves predictably. The dashboard's default
 * connection string is the transaction pooler, so a 6543 URL is switched to
 * 5432 here and the switch is logged.
 */
export function hostedOwnerUrl(): string {
  loadEnv();
  const raw = process.env.SUPABASE_DB_URL;
  if (!raw) {
    throw new Error(
      "SUPABASE_DB_URL is not set. Add the Supabase session pooler owner URL to .env.local.",
    );
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("SUPABASE_DB_URL is not a valid URL.");
  }

  if (url.port === "6543") {
    url.port = "5432";
    console.log(
      "hosted: URL uses the transaction pooler (6543); switching to session mode (5432) for migrations",
    );
  }

  return url.toString();
}

/**
 * One connection contract for the seed CLIs (`db:seed`, `db:seed:account`):
 * `DATABASE_URL` in both environments, different values per environment.
 * Local Supabase is loopback with no TLS; a non-loopback host is a hosted
 * pooler and gets the same trust level as Supabase's own connection strings
 * (encryption without CA verification). A 6543 transaction-pooler URL is
 * switched to session mode (5432), mirroring `hostedOwnerUrl`, and the switch
 * is logged.
 */
export function databasePoolConfig(): {
  connectionString: string;
  ssl?: { rejectUnauthorized: boolean };
} {
  const raw = databaseUrl();

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("DATABASE_URL is not a valid URL.");
  }

  if (url.port === "6543") {
    url.port = "5432";
    console.log(
      "seed: URL uses the transaction pooler (6543); switching to session mode (5432)",
    );
  }

  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  return loopback
    ? { connectionString: url.toString() }
    : { connectionString: url.toString(), ssl: hostedSsl() };
}

/**
 * Hosted Supabase requires TLS; compose and the CI service do not offer it.
 *
 * The Supavisor pooler presents a self-signed chain, so verification fails even
 * though the connection is encrypted. This matches `sslmode=require` in
 * Supabase's own connection strings: encryption without CA verification. It is
 * the same trust level the dashboard string would give, not a weaker one.
 */
export function hostedSsl(): { rejectUnauthorized: boolean } {
  return { rejectUnauthorized: false };
}
