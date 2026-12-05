# 0025 The demo seed is one script that takes owner ids

- **Date:** 2026-12-05
- **Status:** Accepted and implemented.
- **Relates to:** `docs/decisions/0017-demo-seeding-cli.md` (DR5 superseded),
  `db/seed.ts`, `db/seed-auth.ts`, `db/seed-account.ts`, `db/env.ts`.

## Context

Phase E left two demo seeds with the same baseline SQL but opposite identity
models: `db:seed` created the three local fixture accounts through the GoTrue
admin API and refused non-loopback databases, while `db:seed-hosted` took
owner UUIDs as arguments, verified them read-only, and refused loopback.
`db:seed:account` chose between `DATABASE_URL` and `SUPABASE_DB_URL` with an
explicit `--hosted` flag plus two refusal guards (DR5).

## Decisions

- **DR1 — One seed.** `db/seed.ts` is the only demo seed.
  `tsx db/seed.ts [<cafeOwner> [<retailOwner> [<cafeStaff>]]]` with no
  arguments seeds the local fixture ids; against a hosted project the caller
  passes real Supabase Auth UUIDs (retail defaults to the cafe owner; staff is
  only written when passed, or by default with no arguments).
- **DR2 — The seed never writes identity.** Every id is verified with a
  read-only `select` from `auth.users` before anything is written; a missing
  id fails with a pointer to `db:seed:auth` (local) or to passing real UUIDs
  (hosted). Local fixture creation lives in `db:seed-auth.ts`
  (`npm run db:seed:auth`), which keeps the loopback guard.
- **DR3 — One connection contract.** Both seed CLIs use `DATABASE_URL`
  (`db/env.ts: databasePoolConfig`): loopback connects plain, anything else
  gets pooler TLS, and a 6543 URL is switched to session mode with a log.
  The `--hosted` flag and both refusal guards are gone from `db:seed:account`;
  its dry run now prints the target database host. DR5 of 0017 is superseded.
- **DR4 — Fixture ids have one home.** `DEMO_USERS` lives in `db/seed-demo.ts`;
  `db:seed` and `db:seed:auth` import it. Shape (not strict `z.uuid`) is
  validated because the `aaaaaaaa-…` ids predate the variant bits.

## Consequences

- Local flow is `npm run db:seed:auth && npm run db:seed`; CI does the same
  with the seed twice for idempotency. Bare `npm run db:seed` keeps working.
- A hosted operator sets `DATABASE_URL` to the owner URL and passes UUIDs;
  no fixture id can slip into hosted `auth.users` because verification fails
  first.
- `db:migrate --hosted` is untouched; only the seeds converge in this phase.

## Rejected alternatives

- **Keep creating users inside the seed for loopback.** It preserves one
  command locally but keeps the identity fork the phase was meant to delete,
  and the seed would still touch identity on one path.
- **Require explicit UUIDs with no fixture defaults.** More explicit, but
  every local and CI invocation would paste three ids; the zero-arg default
  with a verification error that names the fix keeps both safe.
