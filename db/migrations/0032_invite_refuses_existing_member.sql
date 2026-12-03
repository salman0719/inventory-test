-- 0032: an invite for an address that already holds a membership is refused at mint.
--
-- The claim enforces one employment relation (`23505`), so a link minted for an address
-- that already has one is dead on arrival: nobody can claim it, it still counts against
-- the ten active links, and the person opening it is promised a join that then fails.
-- The owner is the one who can act on it, and they are holding the form, so the refusal
-- moves to the mint.
--
-- The address is matched case-insensitively against `auth.users.email`, the way the
-- claim matches it, and before any row is written: no invite, no event and no slot is
-- spent. Another business is deliberately not named — the owner asking is not entitled
-- to know whose other employer the address works for. The claim's own refusal does name
-- it, because there the reader is the member.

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
  IS 'Owner-only single-use invite for one email address, refused when that address already holds a membership; 30-day ceiling, 10-link cap, writes its activity event.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."create_business_invite"(uuid, text, text, text, timestamp with time zone) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."create_business_invite"(uuid, text, text, text, timestamp with time zone) TO "authenticated";
