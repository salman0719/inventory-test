-- Invite email lock, follow-up: the anonymous read needs USAGE on the schema.
--
-- 0030 grants `business_invite_visitor` to `app_user`, but a role also needs USAGE on
-- a schema before it can resolve a name inside it, and 0030 did not grant that: the
-- first database run failed with "permission denied for schema private". USAGE permits
-- name resolution only — the tables and every other function in `private` still
-- refuse this role, which the invite suite asserts.
--
-- CI mints `app_user` after the migrations, so the grant is conditional here and
-- repeated in `db/app-role.ts` for that order.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    GRANT USAGE ON SCHEMA "private" TO app_user;
    GRANT EXECUTE ON FUNCTION "private"."business_invite_visitor"(text) TO app_user;
  END IF;
END
$$;
