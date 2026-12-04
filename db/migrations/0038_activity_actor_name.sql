-- 0038: the feed's byline is the actor's name, not their address.
--
-- Every row renders as "<what happened> · <actor>", and that actor was the part of the
-- address before `@`. Hiding a join's summary from non-owners (0035) left the byline
-- naming the newcomer, so the read still told the team which handle had been invited;
-- giving the summary the joiner's name (0036) did not change the byline either. The
-- byline is the same read, so it takes the same field: the account's name, and its
-- local part only when the account never gave one. The address stops leaving the
-- database through this function.
--
-- The returned column is renamed, so the function is dropped and re-created, and its
-- grants — including the one `app_user` needs in CI, where the role is minted after
-- the migrations run — are restored after it.

DROP FUNCTION IF EXISTS "private"."activity_feed"(uuid, text, timestamptz, uuid, int);--> statement-breakpoint

CREATE FUNCTION "private"."activity_feed"(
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
         coalesce(
           nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ''),
           split_part(coalesce(u.email::text, 'A teammate'), '@', 1)
         ) AS actor_name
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
  IS 'Members read their business''s activity with the actor''s name; invite mint and revoke rows are owner-only, and a claim reads as the joiner''s name for everyone.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."activity_feed"(uuid, text, timestamptz, uuid, int) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."activity_feed"(uuid, text, timestamptz, uuid, int) TO "authenticated";--> statement-breakpoint

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    GRANT EXECUTE ON FUNCTION "private"."activity_feed"(uuid, text, timestamptz, uuid, int) TO app_user;
  END IF;
END
$$;
