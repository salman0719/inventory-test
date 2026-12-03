-- 0033: approval respects the one-employment rule, and membership grants are
-- serialised per account.
--
-- 0011 approves a registration with no target by creating a business and an owner
-- membership without looking at what the account already holds. An invited staff
-- member who also filed a registration was therefore approved as the owner of a
-- second business — staff in one place and owner of another — which decision 0019
-- forbids: a staff or viewer membership may not coexist with any other membership,
-- while several owned businesses stay allowed. Reproduced by the local probe
-- `local/staff-roles/probe-approval-bypass.ts` before this migration.
--
-- Two changes, both inside functions that already own membership writes:
--
-- 1. `approve_signup_request` checks the account's memberships. Attaching as staff or
--    viewer is refused when the account belongs to a different business (`23505`),
--    and creating a business is refused when the account is staff or viewer anywhere.
--    An owner may still be approved as the owner of another business, and a member
--    already attached to the target keeps their role through `on conflict`.
--
-- 2. Both functions take a transaction-scoped advisory lock on the account they are
--    about to give a membership to. Without it, two concurrent grants for one account
--    can both read "no membership" and both insert: the table's unique index is
--    `(business_id, user_id)`, which permits two businesses, and a unique index on
--    `user_id` would forbid the several-owned-businesses case it must allow. The lock
--    is keyed on the account, not the business, so it serialises exactly the grants
--    that must be serialised and nothing else. A hash collision only makes two
--    unrelated grants wait.

CREATE OR REPLACE FUNCTION "private"."approve_signup_request"(
  p_request_id uuid,
  p_business_id uuid DEFAULT NULL,
  p_role text DEFAULT 'owner'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_request signup_requests%ROWTYPE;
  v_target uuid := p_business_id;
  v_business_id uuid;
  v_business_name text;
  v_role text := lower(btrim(coalesce(p_role, 'owner')));
  v_member_role text;
BEGIN
  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'A registration id is required.' USING ERRCODE = '22023';
  END IF;

  -- The owner role is the manual path from the SQL editor; any application role
  -- must be on the admin list. Same guard as 0008.
  IF coalesce(current_setting('role', true), 'none') = 'authenticated'
     AND NOT private.is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform admin can approve a registration.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_request
    FROM signup_requests s
   WHERE s.id = p_request_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'That registration does not exist.' USING ERRCODE = 'P0002';
  END IF;

  IF v_request.status = 'rejected' THEN
    RAISE EXCEPTION 'That registration was rejected.' USING ERRCODE = '22023';
  END IF;

  IF v_request.status = 'approved' AND v_request.business_id IS NOT NULL THEN
    SELECT b.name INTO v_business_name
      FROM businesses b
     WHERE b.id = v_request.business_id;
    SELECT m.role INTO v_member_role
      FROM business_members m
     WHERE m.business_id = v_request.business_id AND m.user_id = v_request.user_id;
    RETURN jsonb_build_object(
      'businessId', v_request.business_id,
      'businessName', coalesce(v_business_name, v_request.business_name),
      'alreadyApproved', true,
      'role', coalesce(v_member_role, 'owner')
    );
  END IF;

  -- One membership grant per account at a time; the membership reads below happen
  -- after the wait, so the second of two concurrent grants sees the first.
  PERFORM pg_advisory_xact_lock(
    hashtext('business-membership:' || v_request.user_id::text)
  );

  IF v_target IS NULL THEN
    -- Unchanged behaviour: one new business, the applicant is its owner.
    IF v_role <> 'owner' THEN
      RAISE EXCEPTION 'A role only applies when attaching to an existing business.'
        USING ERRCODE = '22023';
    END IF;

    -- Several owned businesses are allowed (the switcher exists for that); an
    -- employment elsewhere is not. This is the hole 0011 left: the applicant joins a
    -- team through an invite and is then approved as the owner of a second business.
    IF EXISTS (
      SELECT 1 FROM business_members m
       WHERE m.user_id = v_request.user_id
         AND m.role IN ('staff', 'viewer')
    ) THEN
      RAISE EXCEPTION
        'That account already works in another business, so it cannot be approved as the owner of one.'
        USING ERRCODE = '23505';
    END IF;

    INSERT INTO businesses (name, business_type)
    VALUES (v_request.business_name, v_request.business_type)
    RETURNING id, name INTO v_business_id, v_business_name;

    INSERT INTO business_members (business_id, user_id, role)
    VALUES (v_business_id, v_request.user_id, 'owner');
    v_member_role := 'owner';
  ELSE
    IF v_role NOT IN ('staff', 'viewer') THEN
      RAISE EXCEPTION 'Ownership is not transferred from the registration queue; attach as staff or viewer.'
        USING ERRCODE = '22023';
    END IF;

    SELECT b.id, b.name INTO v_business_id, v_business_name
      FROM businesses b
     WHERE b.id = v_target;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'That business does not exist.' USING ERRCODE = 'P0002';
    END IF;

    -- The same rule the invite claim enforces, with the same sentence: an account
    -- works in one business. Attaching to the business it already belongs to is not
    -- a second membership, so that case falls through to `on conflict` below.
    IF EXISTS (
      SELECT 1 FROM business_members m
       WHERE m.user_id = v_request.user_id
         AND m.business_id <> v_business_id
    ) THEN
      RAISE EXCEPTION
        'That account already belongs to a business. One account can work in one business; remove it there first.'
        USING ERRCODE = '23505';
    END IF;

    -- Someone already attached keeps the role they have: an existing owner is not
    -- demoted to staff by a second approval, and `on conflict do nothing` makes a
    -- repeated click harmless. The role actually held is returned, not the one asked
    -- for.
    INSERT INTO business_members (business_id, user_id, role)
    VALUES (v_business_id, v_request.user_id, v_role)
    ON CONFLICT (business_id, user_id) DO NOTHING;

    SELECT m.role INTO v_member_role
      FROM business_members m
     WHERE m.business_id = v_business_id AND m.user_id = v_request.user_id;
  END IF;

  UPDATE signup_requests
     SET status = 'approved',
         business_id = v_business_id,
         decided_at = now(),
         decided_by = auth.uid(),
         admin_note = NULL
   WHERE id = p_request_id;

  RETURN jsonb_build_object(
    'businessId', v_business_id,
    'businessName', v_business_name,
    'alreadyApproved', false,
    'role', v_member_role
  );
END;
$$;
--> statement-breakpoint

COMMENT ON FUNCTION "private"."approve_signup_request"(uuid, uuid, text)
  IS 'Approves a registration: a new business with the applicant as owner, or a staff/viewer membership on an existing one, refusing a grant that would give one account a second employment.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."approve_signup_request"(uuid, uuid, text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."approve_signup_request"(uuid, uuid, text) TO "authenticated";--> statement-breakpoint

-- The claim takes the same account lock. Two invite links claimed at once by one
-- account used to lock only their own invite rows, so both could read "no
-- membership" and both insert; the link's own address check does not help when both
-- links name the same address.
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

  -- Same account lock as the approval: the membership read below must happen after
  -- any other grant for this account has finished.
  PERFORM pg_advisory_xact_lock(
    hashtext('business-membership:' || v_actor::text)
  );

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
$$;
--> statement-breakpoint

COMMENT ON FUNCTION "private"."claim_business_invite"(text)
  IS 'Single-use claim for the address the link names: joins the signed-in account to the invite business, enforcing one employment relation per account.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."claim_business_invite"(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."claim_business_invite"(text) TO "authenticated";
