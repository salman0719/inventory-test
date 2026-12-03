-- Invite by link (decision 0019).
--
-- The owner mints a link in Settings and hands it over themselves, because the
-- built-in mailer cannot reach an address outside the organisation. The link is a
-- bearer credential: whoever opens it first, signed in, joins the business with the
-- role recorded here. That is why only the SHA-256 of the token is stored, a link is
-- single use and expires, and the business is fixed when the link is minted.
--
-- The claim enforces the membership rule chosen with the decision: one account may
-- hold one employment relation. A staff or viewer membership cannot coexist with any
-- other membership; several owned businesses are still allowed, because that is what
-- the switcher exists for.
--
-- Direct table access is revoked. The four functions below are the supported paths;
-- each checks the caller itself, because the table has no policies.

-- 1. The invite row.
CREATE TABLE "business_invites" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "business_id" uuid NOT NULL,
  "role" text NOT NULL,
  "token_hash" text NOT NULL,
  "created_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "used_at" timestamp with time zone,
  "used_by" uuid,
  CONSTRAINT "business_invites_role_check" CHECK ("role" in ('staff', 'viewer')),
  CONSTRAINT "business_invites_token_hash_check" CHECK ("token_hash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "business_invites_expiry_check" CHECK ("expires_at" > "created_at")
);--> statement-breakpoint
ALTER TABLE "business_invites"
  ADD CONSTRAINT "business_invites_business_id_businesses_id_fk"
  FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id")
  ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_invites"
  ADD CONSTRAINT "business_invites_created_by_fk"
  FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id")
  ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "business_invites"
  ADD CONSTRAINT "business_invites_used_by_fk"
  FOREIGN KEY ("used_by") REFERENCES "auth"."users"("id")
  ON DELETE SET NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "business_invites_token_hash_key"
  ON "business_invites" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "business_invites_business_idx"
  ON "business_invites" USING btree ("business_id");--> statement-breakpoint

-- 2. No policies and no grants: the functions are the only way in or out.
ALTER TABLE "business_invites" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON "business_invites" FROM "authenticated";--> statement-breakpoint

-- 3. The three invite events join the append-only log.
ALTER TABLE "activity_log"
  DROP CONSTRAINT "activity_log_action_check";--> statement-breakpoint
ALTER TABLE "activity_log"
  ADD CONSTRAINT "activity_log_action_check" CHECK ("action" in (
    'product.created','product.updated','product.archived','product.restored',
    'supplier.created','supplier.updated','supplier.archived','supplier.restored',
    'purchase_order.created','purchase_order.ordered','purchase_order.cancelled',
    'purchase_order.closed_short','receipt.recorded','stocktake.completed',
    'import.completed','member.role_changed','member.removed',
    'invite.created','invite.revoked','invite.claimed'
  ));--> statement-breakpoint
ALTER TABLE "activity_log"
  DROP CONSTRAINT "activity_log_entity_type_check";--> statement-breakpoint
ALTER TABLE "activity_log"
  ADD CONSTRAINT "activity_log_entity_type_check" CHECK ("entity_type" in (
    'product','supplier','purchase_order','receipt','stocktake','import','member',
    'invite'
  ));--> statement-breakpoint

-- 4. What a link is for, for a signed-in holder. It reveals the business name and
--    role to whoever holds the token — that is the link's purpose, not a leak.
CREATE OR REPLACE FUNCTION "private"."business_invite_preview"(p_token_hash text)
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

  SELECT i.id, i.role, i.expires_at, i.used_at, b.id AS business_id, b.name
    INTO v_invite
    FROM business_invites i
    JOIN businesses b ON b.id = i.business_id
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
    'businessId', v_invite.business_id,
    'businessName', v_invite.name,
    'role', v_invite.role,
    'expiresAt', v_invite.expires_at
  );
END;
$$;--> statement-breakpoint
COMMENT ON FUNCTION "private"."business_invite_preview"(text)
  IS 'Business, role and state for a held invite token; no token is returned.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."business_invite_preview"(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."business_invite_preview"(text) TO "authenticated";--> statement-breakpoint

-- 5. The owner's list. Never returns a token: only the hash is stored, and a link
--    cannot be recovered after it leaves the page that minted it.
CREATE OR REPLACE FUNCTION "private"."business_invites_list"(p_business_id uuid)
RETURNS TABLE (
  id uuid,
  role text,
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
    SELECT i.id, i.role, i.created_at, i.expires_at, i.used_at,
           (i.used_at IS NULL AND i.expires_at > now()) AS is_active
      FROM business_invites i
     WHERE i.business_id = p_business_id
     ORDER BY i.created_at DESC
     LIMIT 20;
END;
$$;--> statement-breakpoint
COMMENT ON FUNCTION "private"."business_invites_list"(uuid)
  IS 'Owner-only list of invite links without their tokens; newest first.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."business_invites_list"(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."business_invites_list"(uuid) TO "authenticated";--> statement-breakpoint

-- 6. Minting. The owner supplies the hash, never the token, so the raw link exists
--    only in the response that shows it. The cap keeps one leaked owner session from
--    filling the table, and the expiry window is bounded here as well as in Zod.
CREATE OR REPLACE FUNCTION "private"."create_business_invite"(
  p_business_id uuid,
  p_role text,
  p_token_hash text,
  p_expires_at timestamp with time zone
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_name text;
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
    (business_id, role, token_hash, created_by, expires_at)
  VALUES
    (p_business_id, p_role, p_token_hash, v_actor, p_expires_at)
  RETURNING id INTO v_id;

  SELECT name INTO v_name FROM businesses WHERE id = p_business_id;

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
COMMENT ON FUNCTION "private"."create_business_invite"(uuid, text, text, timestamp with time zone)
  IS 'Owner-only single-use invite link with a 30-day ceiling and a 10-link cap; writes its activity event.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."create_business_invite"(uuid, text, text, timestamp with time zone) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."create_business_invite"(uuid, text, text, timestamp with time zone) TO "authenticated";--> statement-breakpoint

-- 7. Revoking deletes an unused link. A used one is the membership's history, not an
--    invite, so it is left alone.
CREATE OR REPLACE FUNCTION "private"."revoke_business_invite"(
  p_business_id uuid,
  p_invite_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_role text;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sign in to revoke an invite link.' USING ERRCODE = '42501';
  END IF;

  IF p_business_id IS NULL
     OR NOT private.has_role(p_business_id, ARRAY['owner']) THEN
    RAISE EXCEPTION 'Only an owner can revoke an invite link.'
      USING ERRCODE = '42501';
  END IF;

  IF p_invite_id IS NULL THEN
    RAISE EXCEPTION 'Choose an invite link.' USING ERRCODE = '22023';
  END IF;

  SELECT role INTO v_role
    FROM business_invites
   WHERE id = p_invite_id
     AND business_id = p_business_id
     AND used_at IS NULL
   FOR UPDATE;

  IF v_role IS NULL THEN
    RAISE EXCEPTION 'That invite link is no longer active.'
      USING ERRCODE = 'P0002';
  END IF;

  DELETE FROM business_invites
   WHERE id = p_invite_id AND business_id = p_business_id;

  INSERT INTO activity_log
    (business_id, actor_user_id, action, entity_type, entity_id, summary, detail)
  VALUES (
    p_business_id,
    v_actor,
    'invite.revoked',
    'invite',
    p_invite_id,
    format('Revoked an invite link for %s', v_role),
    jsonb_build_object('role', v_role)
  );

  RETURN jsonb_build_object('revoked', true);
END;
$$;--> statement-breakpoint
COMMENT ON FUNCTION "private"."revoke_business_invite"(uuid, uuid)
  IS 'Owner-only removal of an unused invite link, with its activity event.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."revoke_business_invite"(uuid, uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."revoke_business_invite"(uuid, uuid) TO "authenticated";--> statement-breakpoint

-- 8. Claiming. The invite row is the lock, so two sessions racing on one link cannot
--    both join. The one-employment rule is checked here rather than only in the UI.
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

  SELECT i.id, i.business_id, i.role, i.expires_at, i.used_at, b.name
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

  SELECT u.email::text INTO v_email FROM auth.users u WHERE u.id = v_actor;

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
  IS 'Single-use claim: joins the signed-in account to the invite business, enforcing one employment relation.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."claim_business_invite"(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."claim_business_invite"(text) TO "authenticated";
