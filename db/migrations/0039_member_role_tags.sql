-- 0039: a role change names the person; the two roles are shown as tags.
--
-- "Changed owner from owner to viewer" read as nonsense because the same words are
-- both a handle and a role, and even with a name the sentence carried "from owner to
-- staff" in running text where the feed can show the pair as tags. The stored sentence
-- now says only who changed, and the pair stays in `detail` (`from`, `to`), which the
-- feed renders as two role tags with the arrow between them.
--
-- Nothing else about the event changes: the action, the member id and the roles in
-- `detail` are what a reader or a future screen needs.

-- 1. Existing rows: the member is `entity_id`, so the name still resolves unless the
--    account is gone, in which case the sentence is left as it is.
UPDATE "activity_log" a
   SET "summary" = format(
         'Changed %s''s role',
         coalesce(
           nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ''),
           split_part(coalesce(u.email::text, 'A teammate'), '@', 1)
         )
       )
  FROM "auth"."users" u
 WHERE u.id = a.entity_id
   AND a.action = 'member.role_changed';--> statement-breakpoint

-- 2. The write. The decision — owner-only, the business lock, the last-owner guard, the
--    no-op when the role is unchanged — is 0027's and is unchanged; only the sentence
--    and its name source (0037) differ.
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
