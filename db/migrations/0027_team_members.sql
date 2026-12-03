-- Staff and roles S2: owners manage the people already in the business.
--
-- Adding a person still happens only in the platform-admin panel (decision 0013).
-- This migration adds the other half: an owner may change an existing member's role
-- or remove them, and the roster is readable by every member.
--
-- Both writes are SECURITY DEFINER functions, not table updates. The function can
-- lock the business row, count the owners and write the activity event in the same
-- transaction, so two owners demoting each other at once cannot leave the business
-- with nobody in charge. Direct INSERT/UPDATE/DELETE on business_members is revoked
-- from `authenticated` below; the definer functions and the admin approval function
-- remain the supported paths.

-- 1. The two member events join the append-only log. The constraints are dropped and
--    recreated because PostgreSQL has no "add a value to a check" form.
ALTER TABLE "activity_log"
  DROP CONSTRAINT "activity_log_action_check";--> statement-breakpoint
ALTER TABLE "activity_log"
  ADD CONSTRAINT "activity_log_action_check" CHECK ("action" in (
    'product.created','product.updated','product.archived','product.restored',
    'supplier.created','supplier.updated','supplier.archived','supplier.restored',
    'purchase_order.created','purchase_order.ordered','purchase_order.cancelled',
    'purchase_order.closed_short','receipt.recorded','stocktake.completed',
    'import.completed','member.role_changed','member.removed'
  ));--> statement-breakpoint
ALTER TABLE "activity_log"
  DROP CONSTRAINT "activity_log_entity_type_check";--> statement-breakpoint
ALTER TABLE "activity_log"
  ADD CONSTRAINT "activity_log_entity_type_check" CHECK ("entity_type" in (
    'product','supplier','purchase_order','receipt','stocktake','import','member'
  ));--> statement-breakpoint

-- 2. The roster. Email lives in auth.users, which the application role cannot read,
--    so a definer function is the read path; membership is checked here and the
--    function exposes nothing about a business the caller does not belong to.
CREATE OR REPLACE FUNCTION "private"."business_members_list"(p_business_id uuid)
RETURNS TABLE (
  user_id uuid,
  email text,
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
    SELECT m.user_id, u.email::text, m.role, m.created_at,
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
  IS 'The roster with emails for any member of the business; the only read path into auth.users for the team card.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."business_members_list"(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."business_members_list"(uuid) TO "authenticated";--> statement-breakpoint

-- 3. Role change. The business row is the lock: every owner change for one business
--    takes it, so the owner count cannot change between the check and the update.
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
  v_email text;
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

  SELECT m.role, u.email
    INTO v_current, v_email
    FROM business_members m
    JOIN auth.users u ON u.id = m.user_id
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

  v_name := split_part(coalesce(v_email, 'A teammate'), '@', 1);

  INSERT INTO activity_log
    (business_id, actor_user_id, action, entity_type, entity_id, summary, detail)
  VALUES (
    p_business_id,
    v_actor,
    'member.role_changed',
    'member',
    p_user_id,
    format('Changed %s from %s to %s', v_name, v_current, p_role),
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
  IS 'Owner-only role change with the last-owner guard and its activity event; the supported write path.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."change_member_role"(uuid, uuid, text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."change_member_role"(uuid, uuid, text) TO "authenticated";--> statement-breakpoint

-- 4. Removal. Deleting the membership ends access immediately because every policy
--    asks the membership table. The person's account and their ledger history stay.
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
  v_email text;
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

  SELECT m.role, u.email
    INTO v_current, v_email
    FROM business_members m
    JOIN auth.users u ON u.id = m.user_id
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

  v_name := split_part(coalesce(v_email, 'A teammate'), '@', 1);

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
  IS 'Owner-only membership removal with the last-owner guard and its activity event; the supported write path.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."remove_member"(uuid, uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."remove_member"(uuid, uuid) TO "authenticated";--> statement-breakpoint

-- 5. The functions are now the only membership write path. The admin approval
--    function is DEFINER-owned, so it keeps working; a direct table update from a
--    request would bypass the last-owner guard, so the grant goes.
REVOKE INSERT, UPDATE, DELETE ON "business_members" FROM "authenticated";
