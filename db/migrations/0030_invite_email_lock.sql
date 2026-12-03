-- Invite email lock (decision 0020, amending 0019).
--
-- 0019 left the link a pure bearer credential: whoever opened it first, signed in,
-- joined. It recorded the typed-address alternative as a later option that needed
-- nothing more than a nullable column and a check in the claim. This migration takes
-- that option, now that the owner asked for it: a link names one address, and the
-- claim refuses every other account.
--
-- The column is nullable because links minted before this point are still live and
-- have no address; `create_business_invite` below requires one, so no new unbound
-- link can exist. A stored address is lowercased and trimmed, and the comparison in
-- the claim lowercases the account's address too, because `auth.users.email` is
-- whatever the provider wrote.

ALTER TABLE "business_invites" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "business_invites"
  ADD CONSTRAINT "business_invites_email_check" CHECK (
    "email" IS NULL OR (
      "email" = lower(btrim("email"))
      AND "email" ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    )
  );--> statement-breakpoint

-- 1. Minting now carries the address. The old four-argument function is dropped rather
--    than shadowed: `create or replace` cannot change a signature, so adding a
--    parameter would leave an overload that a four-argument call still resolves to,
--    silently minting unbound links.
DROP FUNCTION IF EXISTS "private"."create_business_invite"(uuid, text, text, timestamp with time zone);--> statement-breakpoint

CREATE OR REPLACE FUNCTION "private"."create_business_invite"(
  p_business_id uuid,
  p_role text,
  p_token_hash text,
  p_email text,
  p_expires_at timestamp with time zone
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_active int;
  v_id uuid;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sign in to create an invite link.' USING ERRCODE = '42501';
  END IF;

  IF p_business_id IS NULL
     OR NOT private.has_role(p_business_id, ARRAY['owner']) THEN
    RAISE EXCEPTION 'Only an owner can invite people.' USING ERRCODE = '42501';
  END IF;

  IF p_role IS NULL OR p_role NOT IN ('staff', 'viewer') THEN
    RAISE EXCEPTION 'An invite can only offer staff or viewer.'
      USING ERRCODE = '22023';
  END IF;

  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'That invitation link is not valid.' USING ERRCODE = '22023';
  END IF;

  -- The address is part of the invite, not a hint: a null or misshapen one would make
  -- a link nobody can claim, so it is refused here rather than at the first attempt.
  IF p_email IS NULL
     OR btrim(p_email) = ''
     OR btrim(p_email) <> lower(btrim(p_email))
     OR btrim(p_email) !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN
    RAISE EXCEPTION 'An invite needs the email address it is for.'
      USING ERRCODE = '22023';
  END IF;

  IF p_expires_at IS NULL
     OR p_expires_at <= now()
     OR p_expires_at > now() + interval '30 days' THEN
    RAISE EXCEPTION 'An invite must expire within 30 days.'
      USING ERRCODE = '22023';
  END IF;

  -- The business row is the lock, as in the member functions: two owners minting at
  -- once cannot both pass the cap.
  PERFORM 1 FROM businesses WHERE id = p_business_id FOR UPDATE;

  SELECT count(*)::int INTO v_active
    FROM business_invites
   WHERE business_id = p_business_id
     AND used_at IS NULL
     AND expires_at > now();

  IF v_active >= 10 THEN
    RAISE EXCEPTION
      'A business can have 10 active invite links. Revoke one before making another.'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO business_invites
    (business_id, role, token_hash, email, created_by, expires_at)
  VALUES
    (p_business_id, p_role, p_token_hash, btrim(p_email), v_actor, p_expires_at)
  RETURNING id INTO v_id;

  -- The address is deliberately not in the event: the activity feed is readable by
  -- staff, and the person it names is not a member yet. The owner sees it in the list.
  INSERT INTO activity_log
    (business_id, actor_user_id, action, entity_type, entity_id, summary, detail)
  VALUES (
    p_business_id,
    v_actor,
    'invite.created',
    'invite',
    v_id,
    format('Created an invite link for %s', p_role),
    jsonb_build_object('role', p_role, 'expires_at', p_expires_at)
  );

  RETURN v_id;
END;
$$;--> statement-breakpoint
COMMENT ON FUNCTION "private"."create_business_invite"(uuid, text, text, text, timestamp with time zone)
  IS 'Owner-only single-use invite for one email address, with a 30-day ceiling and a 10-link cap; writes its activity event.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."create_business_invite"(uuid, text, text, text, timestamp with time zone) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."create_business_invite"(uuid, text, text, text, timestamp with time zone) TO "authenticated";--> statement-breakpoint

-- 2. The signed-in preview learns the address and reports a mismatch, so the page can
--    say "this link is for someone else" before the button is pressed. It is not a
--    leak to the wrong account: the holder already has the token, and the page shows
--    the address masked.
CREATE OR REPLACE FUNCTION "private"."business_invite_preview"(p_token_hash text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_invite record;
  v_viewer_email text;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT i.id, i.role, i.expires_at, i.used_at, i.email, b.id AS business_id, b.name
    INTO v_invite
    FROM business_invites i
    JOIN businesses b ON b.id = i.business_id
   WHERE i.token_hash = p_token_hash;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT u.email::text INTO v_viewer_email FROM auth.users u WHERE u.id = auth.uid();

  RETURN jsonb_build_object(
    'status', CASE
                WHEN v_invite.used_at IS NOT NULL THEN 'used'
                WHEN v_invite.expires_at <= now() THEN 'expired'
                WHEN v_invite.email IS NOT NULL
                     AND lower(btrim(coalesce(v_viewer_email, ''))) <> v_invite.email
                  THEN 'wrong-email'
                ELSE 'active'
              END,
    'businessId', v_invite.business_id,
    'businessName', v_invite.name,
    'role', v_invite.role,
    'expiresAt', v_invite.expires_at,
    'email', v_invite.email
  );
END;
$$;--> statement-breakpoint
COMMENT ON FUNCTION "private"."business_invite_preview"(text)
  IS 'Business, role, address and state for a held invite token, plus whether the caller is the address it names; no token is returned.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."business_invite_preview"(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."business_invite_preview"(text) TO "authenticated";--> statement-breakpoint

-- 3. The owner's list carries the address, so a card can say who a link is for. Only
--    the owner reaches this, and no token is returned. The return type changes, so the
--    function is dropped and recreated rather than replaced.
DROP FUNCTION IF EXISTS "private"."business_invites_list"(uuid);--> statement-breakpoint

CREATE OR REPLACE FUNCTION "private"."business_invites_list"(p_business_id uuid)
RETURNS TABLE (
  id uuid,
  role text,
  email text,
  created_at timestamp with time zone,
  expires_at timestamp with time zone,
  used_at timestamp with time zone,
  is_active boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_business_id IS NULL
     OR NOT private.has_role(p_business_id, ARRAY['owner']) THEN
    RAISE EXCEPTION 'Only an owner can see the invite links.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
    SELECT i.id, i.role, i.email, i.created_at, i.expires_at, i.used_at,
           (i.used_at IS NULL AND i.expires_at > now()) AS is_active
      FROM business_invites i
     WHERE i.business_id = p_business_id
     ORDER BY i.created_at DESC
     LIMIT 20;
END;
$$;--> statement-breakpoint
COMMENT ON FUNCTION "private"."business_invites_list"(uuid)
  IS 'Owner-only list of invite links with their address but never their token; newest first.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."business_invites_list"(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."business_invites_list"(uuid) TO "authenticated";--> statement-breakpoint

-- 4. The claim enforces the address. It runs after the link's own state and before the
--    membership rule, and it raises before `used_at` is written: opening a forwarded
--    link must not burn it for the person it names. `28000` is the signal the actions
--    translate, kept distinct from `22023` (used or expired) and `23505` (already a
--    member) because the fix is a different account, not a retry.
CREATE OR REPLACE FUNCTION "private"."claim_business_invite"(p_token_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_invite record;
  v_existing_business uuid;
  v_existing_name text;
  v_email text;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sign in to accept an invitation.' USING ERRCODE = '42501';
  END IF;

  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'That invitation link is not valid.' USING ERRCODE = 'P0002';
  END IF;

  SELECT i.id, i.business_id, i.role, i.expires_at, i.used_at, i.email, b.name
    INTO v_invite
    FROM business_invites i
    JOIN businesses b ON b.id = i.business_id
   WHERE i.token_hash = p_token_hash
   FOR UPDATE OF i;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'That invitation link is not valid.' USING ERRCODE = 'P0002';
  END IF;

  IF v_invite.used_at IS NOT NULL THEN
    RAISE EXCEPTION 'That invitation link has already been used.'
      USING ERRCODE = '22023';
  END IF;

  IF v_invite.expires_at <= now() THEN
    RAISE EXCEPTION 'That invitation link has expired. Ask for a new one.'
      USING ERRCODE = '22023';
  END IF;

  SELECT u.email::text INTO v_email FROM auth.users u WHERE u.id = v_actor;

  IF v_invite.email IS NOT NULL
     AND (v_email IS NULL OR lower(btrim(v_email)) <> v_invite.email) THEN
    RAISE EXCEPTION 'This invitation was sent to a different email address.'
      USING ERRCODE = '28000';
  END IF;

  SELECT m.business_id, b.name
    INTO v_existing_business, v_existing_name
    FROM business_members m
    JOIN businesses b ON b.id = m.business_id
   WHERE m.user_id = v_actor
   LIMIT 1;

  IF v_existing_business IS NOT NULL THEN
    IF v_existing_business = v_invite.business_id THEN
      RAISE EXCEPTION 'You are already in this business.'
        USING ERRCODE = '23505';
    END IF;
    RAISE EXCEPTION
      'This account already belongs to %. One account can work in one business; remove it there first.',
      v_existing_name
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO business_members (business_id, user_id, role)
  VALUES (v_invite.business_id, v_actor, v_invite.role);

  UPDATE business_invites
     SET used_at = now(), used_by = v_actor
   WHERE id = v_invite.id;

  INSERT INTO activity_log
    (business_id, actor_user_id, action, entity_type, entity_id, summary, detail)
  VALUES (
    v_invite.business_id,
    v_actor,
    'invite.claimed',
    'invite',
    v_invite.id,
    format('%s joined through an invite link',
           split_part(coalesce(v_email, 'A teammate'), '@', 1)),
    jsonb_build_object('role', v_invite.role)
  );

  RETURN jsonb_build_object(
    'businessId', v_invite.business_id,
    'businessName', v_invite.name,
    'role', v_invite.role
  );
END;
$$;--> statement-breakpoint
COMMENT ON FUNCTION "private"."claim_business_invite"(text)
  IS 'Single-use claim for the address the link names: joins the signed-in account to the invite business, enforcing one employment relation.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."claim_business_invite"(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."claim_business_invite"(text) TO "authenticated";--> statement-breakpoint

-- 5. A visitor with no session still has to know which address the link is for, or they
--    create an account at the wrong one and the claim refuses it after the email is
--    spent. `app_user` is `noinherit` and cannot bypass RLS, so a connection as that
--    role with no `set role` holds none of `authenticated`'s grants and no
--    `auth.uid()`: this function, granted to the role directly, is all it can reach.
--    It returns the address but not the business name or role, because 0019 keeps
--    those hidden until sign-in; the caller masks the address before rendering.
CREATE OR REPLACE FUNCTION "private"."business_invite_visitor"(p_token_hash text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_invite record;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT i.expires_at, i.used_at, i.email
    INTO v_invite
    FROM business_invites i
   WHERE i.token_hash = p_token_hash;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  RETURN jsonb_build_object(
    'status', CASE
                WHEN v_invite.used_at IS NOT NULL THEN 'used'
                WHEN v_invite.expires_at <= now() THEN 'expired'
                ELSE 'active'
              END,
    'email', v_invite.email
  );
END;
$$;--> statement-breakpoint
COMMENT ON FUNCTION "private"."business_invite_visitor"(text)
  IS 'What a signed-out holder of a link may learn: its state and the address it names, never the business, the role or the token.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."business_invite_visitor"(text) FROM PUBLIC;--> statement-breakpoint

-- CI mints `app_user` after the migrations run, so the grant has to survive a role that
-- does not exist yet; `db/app-role.ts` repeats it for that order.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    GRANT EXECUTE ON FUNCTION "private"."business_invite_visitor"(text) TO app_user;
  END IF;
END
$$;
