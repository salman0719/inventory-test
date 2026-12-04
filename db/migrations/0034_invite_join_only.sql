-- 0034: joining is invite-only, and no unbound link stays claimable.
--
-- Two loose ends from 0030 and 0029, both found while auditing the invite path.
--
-- 1. A link minted before `0030_invite_email_lock.sql` names no address and is a pure
--    bearer credential: whoever opens it first, signed in, joins. The lock made new
--    links bound and the claim compares the address whenever one is stored, so those
--    older links still work for anyone. They are expired here, in one statement, and
--    the claim, the signed-in preview and the anonymous visitor now treat a link with
--    no address as expired rather than active — so a row restored from an older dump
--    is refused too, not only the rows this statement could see.
--
-- 2. An account with a `signup_requests` row still under review has asked to own a
--    business. Letting it also join a team makes a staff member whose registration
--    can never be approved (`0033` refuses that at the approval), and leaves the
--    admin to unwind it. The claim refuses the join instead, and the mint refuses to
--    produce a link for that address in the first place — the same argument as
--    decision 0021: the owner is holding the form, and a dead link still spends one of
--    the ten active slots.

-- 1. No unbound link survives. `created_at < now()` keeps the table's own
--    `expires_at > created_at` check satisfied for every row touched.
UPDATE "business_invites"
   SET "expires_at" = now()
 WHERE "email" IS NULL
   AND "expires_at" > now()
   AND "created_at" < now();--> statement-breakpoint

-- The statement above is the whole migration for existing rows; this makes a partial
-- run loud rather than leaving a claimable link behind.
DO $$
DECLARE
  v_left int;
BEGIN
  SELECT count(*)::int INTO v_left
    FROM business_invites
   WHERE email IS NULL AND expires_at > now();
  IF v_left > 0 THEN
    RAISE EXCEPTION '% invite links still have no address and have not expired.', v_left;
  END IF;
END
$$;--> statement-breakpoint

-- 2. Minting refuses an address that has a registration waiting for review. The
--    membership check from 0032 is unchanged and still runs first, so an address that
--    is already a member gets the sentence that explains its case.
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
  v_member_business uuid;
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
    RAISE EXCEPTION 'An invite must expire within 30 days.' USING ERRCODE = '22023';
  END IF;

  -- An address that already holds a membership can never claim this link, and the fix
  -- is a different address or a different person, not a retry. An owner may hold two
  -- businesses, so the member's business in this business sorts first: the common case
  -- gets its own sentence, and anyone else gets one that does not name the business
  -- they work in.
  SELECT m.business_id
    INTO v_member_business
    FROM auth.users u
    JOIN business_members m ON m.user_id = u.id
   WHERE lower(btrim(u.email)) = btrim(p_email)
   ORDER BY (m.business_id = p_business_id) DESC
   LIMIT 1;

  IF v_member_business IS NOT NULL THEN
    IF v_member_business = p_business_id THEN
      RAISE EXCEPTION 'That address is already in this business.'
        USING ERRCODE = '23505';
    END IF;
    RAISE EXCEPTION
      'That address already works in another business. One account can work in one business, so it cannot be invited here.'
      USING ERRCODE = '23505';
  END IF;

  -- A registration waiting for review is a business of the person's own, and the claim
  -- refuses to combine that with a team membership. Refused here as well, for the same
  -- reason as the membership check above: the owner is holding the form when they can
  -- still choose another person, and a link that can never be claimed spends a slot.
  IF EXISTS (
    SELECT 1
      FROM auth.users u
      JOIN signup_requests s ON s.user_id = u.id
     WHERE lower(btrim(u.email)) = btrim(p_email)
       AND s.status = 'pending'
  ) THEN
    RAISE EXCEPTION
      'That address has a business registration waiting for review, so it cannot join a team yet.'
      USING ERRCODE = '23505';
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
  IS 'Owner-only single-use invite for one email address; refuses an address that already holds a membership or has a registration under review; 30-day ceiling, 10-link cap, writes its activity event.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."create_business_invite"(uuid, text, text, text, timestamp with time zone) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."create_business_invite"(uuid, text, text, text, timestamp with time zone) TO "authenticated";--> statement-breakpoint

-- 3. A link with no address reads as expired to its holder, so the page never offers a
--    Join button the claim would refuse. 0030 made new links always carry one.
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
                WHEN v_invite.email IS NULL THEN 'expired'
                WHEN v_invite.expires_at <= now() THEN 'expired'
                WHEN lower(btrim(coalesce(v_viewer_email, ''))) <> v_invite.email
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
  IS 'Business, role, address and state for a held invite token, plus whether the caller is the address it names; an unbound link reads as expired and no token is returned.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."business_invite_preview"(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."business_invite_preview"(text) TO "authenticated";--> statement-breakpoint

-- 4. The same for a holder with no session: the registration page must not send them
--    to create an account for a link that can no longer join anyone.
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
                WHEN v_invite.email IS NULL THEN 'expired'
                WHEN v_invite.expires_at <= now() THEN 'expired'
                ELSE 'active'
              END,
    'email', v_invite.email
  );
END;
$$;--> statement-breakpoint
COMMENT ON FUNCTION "private"."business_invite_visitor"(text)
  IS 'What a signed-out holder of a link may learn: its state and the address it names, never the business, the role or the token; an unbound link reads as expired.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."business_invite_visitor"(text) FROM PUBLIC;--> statement-breakpoint

-- CI mints `app_user` after the migrations run, so the grant has to survive a role that
-- does not exist yet; `db/app-role.ts` repeats it for that order.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    GRANT EXECUTE ON FUNCTION "private"."business_invite_visitor"(text) TO app_user;
  END IF;
END
$$;--> statement-breakpoint

-- 5. The claim refuses an unbound link and an account with a registration under
--    review. Both refusals raise before `used_at` is written, so a link that is
--    retried after the person resolves the conflict still works.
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

  -- 0034 expired every link that was minted before addresses were required, and the
  -- mint has refused an unbound link since 0030; this covers a row restored from an
  -- older dump, which would otherwise be a bearer link again.
  IF v_invite.email IS NULL THEN
    RAISE EXCEPTION 'That invitation link has expired. Ask for a new one.'
      USING ERRCODE = '22023';
  END IF;

  SELECT u.email::text INTO v_email FROM auth.users u WHERE u.id = v_actor;

  IF v_email IS NULL OR lower(btrim(v_email)) <> v_invite.email THEN
    RAISE EXCEPTION 'This invitation was sent to a different email address.'
      USING ERRCODE = '28000';
  END IF;

  -- Same account lock as the approval: the membership read below must happen after
  -- any other grant for this account has finished.
  PERFORM pg_advisory_xact_lock(
    hashtext('business-membership:' || v_actor::text)
  );

  -- A registration under review is the same conflict from the other side: the account
  -- asked to own a business, and 0033 refuses that approval once it is staff here.
  -- Refusing the join keeps the queue row meaningful instead of leaving the admin to
  -- unwind it, and the person is told which of the two they have to finish.
  IF EXISTS (
    SELECT 1 FROM signup_requests s
     WHERE s.user_id = v_actor AND s.status = 'pending'
  ) THEN
    RAISE EXCEPTION
      'This account has a business registration waiting for review, so it cannot join a team. Finish that first, or join with a different account.'
      USING ERRCODE = '23505';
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
  IS 'Single-use claim for the address the link names: refuses an unbound link, an account with a registration under review, and a second employment; joins the account to the invite business.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."claim_business_invite"(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."claim_business_invite"(text) TO "authenticated";
