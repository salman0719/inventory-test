import { z } from "zod";
import { loadEnv } from "./env";
import { DEMO_USERS } from "./seed-demo";

/**
 * Ensure demo accounts exist in the local Supabase Auth (GoTrue), by UUID.
 *
 * The development auth shim is gone: `auth.users` belongs to GoTrue, so the seed
 * cannot insert rows directly and must not try. Creating through the admin API
 * keeps the fixture ids stable, which is what the memberships and the ledger's
 * `created_by` columns reference.
 *
 * Loopback-only: the API URL must be local (`127.0.0.1` / `localhost`). The admin
 * key comes from `SUPABASE_SECRET_KEY`, which lives in `.env.local` and is never
 * committed. Idempotent: an existing account is updated (password, confirmation,
 * name) rather than created again.
 */

// `z.uuid()` enforces the variant bits, which the long-standing fixture ids
// (`aaaaaaaa-…`) predate. They are internal constants, so shape is enough here;
// user-supplied ids elsewhere keep the strict check.
const UUID_SHAPE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const seedUser = z.object({
  id: z.string().regex(UUID_SHAPE, "Must be a UUID-shaped fixture id."),
  email: z.email(),
  fullName: z.string().trim().min(1).max(80),
});

export type SeedAuthUser = z.infer<typeof seedUser>;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function loopbackApiUrl(apiUrl: string): string {
  let host: string;
  try {
    host = new URL(apiUrl).hostname;
  } catch {
    throw new Error("seed-auth: NEXT_PUBLIC_SUPABASE_URL is not a valid URL.");
  }
  if (!LOOPBACK_HOSTS.has(host)) {
    throw new Error(
      `seed-auth: refusing a non-loopback Auth URL (${host}). ` +
        "Demo accounts are local-only; create hosted accounts in the dashboard.",
    );
  }
  return apiUrl.replace(/\/$/, "");
}

export async function ensureLocalAuthUsers(input: {
  apiUrl: string;
  secretKey: string;
  password: string;
  users: SeedAuthUser[];
}): Promise<{ created: number; updated: number }> {
  const users = z.array(seedUser).parse(input.users);
  if (!input.secretKey) {
    throw new Error(
      "seed-auth: SUPABASE_SECRET_KEY is not set. " +
        "Copy it from `npx supabase status` into .env.local (local only, never commit).",
    );
  }
  if (!input.password) {
    throw new Error(
      "seed-auth: LOCAL_DEV_AUTH_PASSWORD is not set. " +
        "Any local-only password works; it is documented in local/supabase-migration/credentials.md.",
    );
  }

  const base = loopbackApiUrl(input.apiUrl);
  const headers = {
    apikey: input.secretKey,
    Authorization: `Bearer ${input.secretKey}`,
    "Content-Type": "application/json",
  };

  let created = 0;
  let updated = 0;

  for (const user of users) {
    const body = JSON.stringify({
      password: input.password,
      email_confirm: true,
      user_metadata: { full_name: user.fullName },
    });

    const revised = await fetch(`${base}/auth/v1/admin/users/${user.id}`, {
      method: "PUT",
      headers,
      body,
    });
    if (revised.ok) {
      updated += 1;
      continue;
    }
    if (revised.status !== 404) {
      throw new Error(
        `seed-auth: updating ${user.email} failed: HTTP ${revised.status} ${await revised.text()}`,
      );
    }

    const made = await fetch(`${base}/auth/v1/admin/users`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        id: user.id,
        email: user.email,
        password: input.password,
        email_confirm: true,
        user_metadata: { full_name: user.fullName },
      }),
    });
    if (!made.ok) {
      throw new Error(
        `seed-auth: creating ${user.email} failed: HTTP ${made.status} ${await made.text()}`,
      );
    }
    created += 1;
  }

  return { created, updated };
}

/**
 * Local GoTrue bootstrap: `npm run db:seed:auth` ensures the three fixture
 * accounts before `db:seed` verifies them. Split out of the seed so the seed
 * itself never touches identity — it takes owner ids and only reads
 * `auth.users`. Loopback-only, same as the module above.
 */
async function main(): Promise<void> {
  loadEnv();
  const apiUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!apiUrl) {
    throw new Error(
      "seed-auth: NEXT_PUBLIC_SUPABASE_URL is not set. It must be the local Supabase API (http://127.0.0.1:54321).",
    );
  }

  const identities = await ensureLocalAuthUsers({
    apiUrl,
    secretKey: process.env.SUPABASE_SECRET_KEY ?? "",
    password: process.env.LOCAL_DEV_AUTH_PASSWORD ?? "LocalDevPass123!",
    users: [...DEMO_USERS],
  });
  console.log(
    `seed-auth: ok — ${identities.created} created, ${identities.updated} updated in GoTrue`,
  );
}

if (process.argv[1]?.endsWith("seed-auth.ts")) {
  main().catch((error: unknown) => {
    console.error(
      "seed-auth: failed —",
      error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
  });
}
