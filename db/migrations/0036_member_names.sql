-- 0036: people are shown by name, and a join is announced by name.
--
-- The roster and the claim event both described a person by the part of their
-- address before `@`: `private.business_members_list` returned only the email and the
-- team card printed `codemen.salman+staff2`, which is an account, not a colleague.
-- The name is already there — `raw_user_meta_data ->> 'full_name'` is what the
-- registration and the join form store (`src/app/(join)/[token]/actions.ts` writes
-- it at sign-up) — so the roster reads it, and falls back to the local part only for
-- an account that never gave one.
--
-- 0035 hid `invite.claimed` from non-owners behind a neutral sentence because the
-- stored one named the joiner's address. The claim now writes the joiner's name
-- instead, which is what the team should see, so the feed stops rewriting the row and
-- the owner filter on mint and revoke stays. Rows written before this keep their
-- local-part sentence unless they are rewritten, and the backfill below does that
-- where the actor is still known.

-- 1. Existing claim rows say the joiner's name. The actor's name comes from the same
--    metadata the roster is about to read; an account without one keeps its local
--    part, which is exactly what it already had.
UPDATE "activity_log" a
   SET "summary" = format(
         '%s joined through an invite link',
         coalesce(
           nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ''),
           split_part(coalesce(u.email::text, 'A teammate'), '@', 1)
         )
       )
  FROM "auth"."users" u
 WHERE u.id = a.actor_user_id
   AND a.action = 'invite.claimed';--> statement-breakpoint

-- 2. The roster carries the name. The return type changes, so the function is
--    dropped rather than replaced, and its grants are restored below.
DROP FUNCTION IF EXISTS "private"."business_members_list"(uuid);--> statement-breakpoint

CREATE FUNCTION "private"."business_members_list"(p_business_id uuid)
RETURNS TABLE (
  user_id uuid,
  email text,
  full_name text,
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
           nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ''),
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
  IS 'The roster with each member''s name and email for any member of the business; the only read path into auth.users for the team card.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."business_members_list"(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."business_members_list"(uuid) TO "authenticated";--> statement-breakpoint

-- CI mints `app_user` after the migrations run, so the grant has to survive a role
-- that does not exist yet; `db/app-role.ts` repeats it for that order.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    GRANT EXECUTE ON FUNCTION "private"."business_members_list"(uuid) TO app_user;
  END IF;
END
$$;--> statement-breakpoint

-- 3. A claim announces the person, not their address. Everything else about the claim
--    — the single use, the address lock, the registration and second-employment
--    refusals — is unchanged from 0034.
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

  SELECT u.email::text,
         nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), '')
    INTO v_email, v_name
    FROM auth.users u
   WHERE u.id = v_actor;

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
           coalesce(v_name, split_part(coalesce(v_email, 'A teammate'), '@', 1))),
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

-- 4. The feed hands the stored sentence to every member again: it names a person now,
--    not an address, so the neutral rewrite 0035 applied has nothing left to hide.
--    Mint and revoke stay owner-only.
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
  actor_email text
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
         a.detail, a.created_at, u.email::text AS actor_email
    FROM activity_log a
    LEFT JOIN auth.users u ON u.id = a.actor_user_id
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
  IS 'Members read their business''s activity with the actor''s email; invite mint and revoke rows are owner-only, and a claim reads as the joiner''s name for everyone.';--> statement-breakpoint
