-- 0037: the member events name the person, like the join does.
--
-- 0027 wrote `member.role_changed` and `member.removed` from the part of the address
-- before `@`, so the feed read "Changed owner from owner to viewer" — the handle of an
-- account, and for `owner@cafe.test` a word that reads like the role it was changed
-- from. 0036 gave the roster and the join event the account's own name; these two
-- events are the same read, so they take the same field, and the rows already written
-- are rebuilt from the member id they carry (`entity_id`) and the roles in `detail`.

-- 1. Existing rows, rebuilt from what the row already says: the member is `entity_id`,
--    and the roles are in `detail`. A row whose member account is gone keeps its
--    sentence, because there is no name left to put in it.
UPDATE "activity_log" a
   SET "summary" = format(
         'Changed %s from %s to %s',
         coalesce(
           nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ''),
           split_part(coalesce(u.email::text, 'A teammate'), '@', 1)
         ),
         a.detail ->> 'from',
         a.detail ->> 'to'
       )
  FROM "auth"."users" u
 WHERE u.id = a.entity_id
   AND a.action = 'member.role_changed'
   AND a.detail ? 'from'
   AND a.detail ? 'to';--> statement-breakpoint

UPDATE "activity_log" a
   SET "summary" = format(
         'Removed %s from the team',
         coalesce(
           nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ''),
           split_part(coalesce(u.email::text, 'A teammate'), '@', 1)
         )
       )
  FROM "auth"."users" u
 WHERE u.id = a.entity_id
   AND a.action = 'member.removed';--> statement-breakpoint

-- 2. Role change. Everything the function decides — the owner-only check, the
--    business lock, the last-owner guard, the idempotent no-op — is unchanged from
--    0027; only the name in the event comes from a different column.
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

  SELECT m.role,
         coalesce(
           nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ''),
           split_part(coalesce(u.email::text, 'A teammate'), '@', 1)
         )
    INTO v_current, v_name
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
  IS 'Owner-only role change with the last-owner guard and its activity event, recorded under the member''s name; the supported write path.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."change_member_role"(uuid, uuid, text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."change_member_role"(uuid, uuid, text) TO "authenticated";--> statement-breakpoint

-- 3. Removal. The row is written before the membership is deleted, so the name still
--    comes from the account rather than from the roster it is about to leave.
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

  SELECT m.role,
         coalesce(
           nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ''),
           split_part(coalesce(u.email::text, 'A teammate'), '@', 1)
         )
    INTO v_current, v_name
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
