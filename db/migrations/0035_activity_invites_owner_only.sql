-- 0035: invitation activity belongs to the owner.
--
-- The feed is readable by every member, which is right for stock, orders and products
-- — the work everyone shares. Minting and revoking an invite link is the owner's
-- alone: `create_business_invite` and `revoke_business_invite` both require the owner
-- role, and the event they write carried the role and the expiry of a credential that
-- nobody else in the business could have made. A staff row reading "Created an invite
-- link for staff" learns who is being hired before the name is on the roster, and the
-- event's `detail` exposes the link's role and expiry.
--
-- So a non-owner no longer sees either event. The claim stays visible, because a join
-- is something the team has to see, but its summary is replaced with a neutral one:
-- the stored sentence names the newcomer's address, and the roster, not the feed, is
-- where a member is introduced.
--
-- Nothing is deleted: the owner still reads the whole history, and the rows stay as
-- they were for the audit trail.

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
  SELECT a.id, a.action, a.entity_type, a.entity_id,
         CASE
           WHEN v_is_owner THEN a.summary
           WHEN a.action = 'invite.claimed'
             THEN 'A teammate joined through an invite link.'
           ELSE a.summary
         END,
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
  IS 'Members read their business''s activity with the actor''s email; invite mint and revoke rows are owner-only and a claim reads as a neutral join for everyone else.';--> statement-breakpoint
