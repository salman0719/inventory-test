-- 0040: one name lookup, called by the roster, the claim, the member events and the feed.
--
-- The same four lines — `full_name` from the account's metadata, else the part of the
-- address before `@`, else `A teammate` — had been copied into five places (0036, 0037,
-- 0038, 0039), so the fallback rule could drift between a roster and the event that
-- describes the same person. They now call `private.member_display_name`.
--
-- It is SECURITY DEFINER because `auth.users` is not readable by the application role,
-- and it is granted to nobody: only the definer-owned functions below reach it, so a
-- request cannot use it to look up an account in another business.

CREATE FUNCTION "private"."member_display_name"(p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(
           nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ''),
           split_part(coalesce(u.email::text, 'A teammate'), '@', 1)
         )
    FROM auth.users u
   WHERE u.id = p_user_id;
$$;--> statement-breakpoint

COMMENT ON FUNCTION "private"."member_display_name"(uuid)
  IS 'What to call an account: its full name, else the part of its address before @, else "A teammate"; null when the account does not exist.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."member_display_name"(uuid) FROM PUBLIC;--> statement-breakpoint

-- 1. The roster. The name is the shared lookup's answer now, so the column is called
--    what it is: a display name, not the metadata field. The return type changes, so the
--    function is dropped and re-created, with its grants restored.
DROP FUNCTION IF EXISTS "private"."business_members_list"(uuid);--> statement-breakpoint

CREATE FUNCTION "private"."business_members_list"(p_business_id uuid)
RETURNS TABLE (
  user_id uuid,
  email text,
  display_name text,
  role text,
  created_at timestamp with time zone,
  is_self boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_business_id IS NULL OR NOT private.is_member(p_business_id) THEN
    RAISE EXCEPTION 'That business is not yours.' USING ERRCODE = 'P0002';
  END IF;

  RETURN QUERY
    SELECT m.user_id,
           u.email::text,
           private.member_display_name(m.user_id),
           m.role,
           m.created_at,
           m.user_id = auth.uid() AS is_self
      FROM business_members m
      JOIN auth.users u ON u.id = m.user_id
     WHERE m.business_id = p_business_id
     ORDER BY CASE m.role
                WHEN 'owner' THEN 0
                WHEN 'staff' THEN 1
                ELSE 2
              END,
              u.email,
              m.user_id;
END;
$$;--> statement-breakpoint

COMMENT ON FUNCTION "private"."business_members_list"(uuid)
  IS 'The roster with each member''s display name and email for any member of the business; the only read path into auth.users for the team card.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."business_members_list"(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."business_members_list"(uuid) TO "authenticated";--> statement-breakpoint

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    GRANT EXECUTE ON FUNCTION "private"."business_members_list"(uuid) TO app_user;
  END IF;
END
$$;--> statement-breakpoint

-- 2. The claim. It still reads the address itself, because the lock compares it; the
--    name comes from the shared lookup.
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
  v_name text;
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

  v_name := coalesce(private.member_display_name(v_actor), 'A teammate');

  INSERT INTO activity_log
    (business_id, actor_user_id, action, entity_type, entity_id, summary, detail)
  VALUES (
    v_invite.business_id,
    v_actor,
    'invite.claimed',
    'invite',
    v_invite.id,
    format('%s joined through an invite link', v_name),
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
  IS 'Single-use claim for the address the link names: refuses an unbound link, an account with a registration under review, and a second employment; joins the account to the invite business and records the join under the person''s name.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."claim_business_invite"(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."claim_business_invite"(text) TO "authenticated";--> statement-breakpoint

-- 3. A role change.
CREATE OR REPLACE FUNCTION "private"."change_member_role"(
  p_business_id uuid,
  p_user_id uuid,
  p_role text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_current text;
  v_owners int;
  v_name text;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sign in to change a role.' USING ERRCODE = '42501';
  END IF;

  IF p_business_id IS NULL
     OR NOT private.has_role(p_business_id, ARRAY['owner']) THEN
    RAISE EXCEPTION 'Only an owner can change roles.' USING ERRCODE = '42501';
  END IF;

  IF p_role IS NULL OR p_role NOT IN ('owner', 'staff', 'viewer') THEN
    RAISE EXCEPTION 'Choose owner, staff or viewer.' USING ERRCODE = '22023';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Choose a member.' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM businesses WHERE id = p_business_id FOR UPDATE;

  SELECT m.role
    INTO v_current
    FROM business_members m
   WHERE m.business_id = p_business_id AND m.user_id = p_user_id;

  IF v_current IS NULL THEN
    RAISE EXCEPTION 'That person is not a member of this business.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_current = p_role THEN
    RETURN jsonb_build_object('changed', false, 'role', p_role);
  END IF;

  IF v_current = 'owner' AND p_role <> 'owner' THEN
    SELECT count(*)::int INTO v_owners
      FROM business_members
     WHERE business_id = p_business_id AND role = 'owner';
    IF v_owners <= 1 THEN
      RAISE EXCEPTION
        'A business needs at least one owner. Make someone else an owner first.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  UPDATE business_members
     SET role = p_role
   WHERE business_id = p_business_id AND user_id = p_user_id;

  v_name := coalesce(private.member_display_name(p_user_id), 'A teammate');

  INSERT INTO activity_log
    (business_id, actor_user_id, action, entity_type, entity_id, summary, detail)
  VALUES (
    p_business_id,
    v_actor,
    'member.role_changed',
    'member',
    p_user_id,
    format('Changed %s''s role', v_name),
    jsonb_build_object(
      'member_user_id', p_user_id,
      'from', v_current,
      'to', p_role
    )
  );

  RETURN jsonb_build_object('changed', true, 'role', p_role);
END;
$$;--> statement-breakpoint

COMMENT ON FUNCTION "private"."change_member_role"(uuid, uuid, text)
  IS 'Owner-only role change with the last-owner guard and its activity event, recorded under the member''s name with the roles in the detail; the supported write path.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."change_member_role"(uuid, uuid, text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."change_member_role"(uuid, uuid, text) TO "authenticated";--> statement-breakpoint

-- 4. Removal.
CREATE OR REPLACE FUNCTION "private"."remove_member"(
  p_business_id uuid,
  p_user_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_current text;
  v_owners int;
  v_name text;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sign in to remove a member.' USING ERRCODE = '42501';
  END IF;

  IF p_business_id IS NULL
     OR NOT private.has_role(p_business_id, ARRAY['owner']) THEN
    RAISE EXCEPTION 'Only an owner can remove a member.' USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Choose a member.' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM businesses WHERE id = p_business_id FOR UPDATE;

  SELECT m.role
    INTO v_current
    FROM business_members m
   WHERE m.business_id = p_business_id AND m.user_id = p_user_id;

  IF v_current IS NULL THEN
    RAISE EXCEPTION 'That person is not a member of this business.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_current = 'owner' THEN
    SELECT count(*)::int INTO v_owners
      FROM business_members
     WHERE business_id = p_business_id AND role = 'owner';
    IF v_owners <= 1 THEN
      RAISE EXCEPTION
        'A business needs at least one owner. Make someone else an owner first.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  DELETE FROM business_members
   WHERE business_id = p_business_id AND user_id = p_user_id;

  v_name := coalesce(private.member_display_name(p_user_id), 'A teammate');

  INSERT INTO activity_log
    (business_id, actor_user_id, action, entity_type, entity_id, summary, detail)
  VALUES (
    p_business_id,
    v_actor,
    'member.removed',
    'member',
    p_user_id,
    format('Removed %s from the team', v_name),
    jsonb_build_object('member_user_id', p_user_id, 'role', v_current)
  );

  RETURN jsonb_build_object('removed', true);
END;
$$;--> statement-breakpoint

COMMENT ON FUNCTION "private"."remove_member"(uuid, uuid)
  IS 'Owner-only membership removal with the last-owner guard and its activity event, recorded under the member''s name; the supported write path.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."remove_member"(uuid, uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."remove_member"(uuid, uuid) TO "authenticated";--> statement-breakpoint

-- 5. The feed. The actor's name comes from the same lookup, so the join to auth.users
--    that existed only for that column goes with it.
CREATE OR REPLACE FUNCTION "private"."activity_feed"(
  p_business_id uuid,
  p_filter text DEFAULT 'all',
  p_before timestamptz DEFAULT NULL,
  p_before_id uuid DEFAULT NULL,
  p_limit int DEFAULT 50
) RETURNS TABLE (
  id uuid,
  action text,
  entity_type text,
  entity_id uuid,
  summary text,
  detail jsonb,
  created_at timestamptz,
  actor_name text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_is_owner boolean;
BEGIN
  IF p_business_id IS NULL OR NOT private.is_member(p_business_id) THEN
    RAISE EXCEPTION 'That business is not yours.' USING ERRCODE = 'P0002';
  END IF;

  v_is_owner := private.has_role(p_business_id, ARRAY['owner']);

  RETURN QUERY
  SELECT a.id, a.action, a.entity_type, a.entity_id, a.summary,
         a.detail, a.created_at,
         coalesce(private.member_display_name(a.actor_user_id), 'A teammate')
           AS actor_name
    FROM activity_log a
   WHERE a.business_id = p_business_id
     AND (v_is_owner OR a.action NOT IN ('invite.created', 'invite.revoked'))
     AND (
       p_filter IS NULL OR p_filter = 'all'
       OR (p_filter = 'products' AND a.action LIKE 'product.%')
       OR (p_filter = 'suppliers' AND a.action LIKE 'supplier.%')
       OR (p_filter = 'orders' AND a.action LIKE 'purchase_order.%')
       OR (p_filter = 'stock' AND a.action IN (
            'receipt.recorded', 'stocktake.completed', 'import.completed'
          ))
     )
     AND (
       p_before IS NULL OR p_before_id IS NULL
       OR (a.created_at, a.id) < (p_before, p_before_id)
     )
   ORDER BY a.created_at DESC, a.id DESC
   LIMIT v_limit;
END;
$$;--> statement-breakpoint

COMMENT ON FUNCTION "private"."activity_feed"(uuid, text, timestamptz, uuid, int)
  IS 'Members read their business''s activity with the actor''s name from private.member_display_name; invite mint and revoke rows are owner-only.';--> statement-breakpoint
