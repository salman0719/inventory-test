-- Photos belong to the thing they prove, not to the order.
--
-- The first version attached every photo to the purchase order and cited all of
-- them from every delivered line, so a receipt printed the same two photos once per
-- line: twice on a two-line delivery, three times on a three-line one. A photo now
-- has one scope — the order line it was taken for, or the delivery as a whole — and
-- the receipt prints it once, under that scope.
--
-- A line takes at most two photos and a delivery at most three, enforced by the
-- upload routes and again by the receiving function below. The order-wide gallery
-- is gone: its photos were order-scope rows with no line, which is exactly the
-- shape a delivery photo has, so this migration folds them into the receipts that
-- cited them and removes the per-line citations they duplicated.

-- 1. A photo's scope. Null means the delivery; a line id means that line. The
--    foreign key is composite like every other business-owned table, so a photo
--    cannot name another business's line, and a deleted draft line takes its photos
--    with it.
ALTER TABLE "purchase_order_attachments"
  ADD COLUMN "purchase_order_line_id" uuid;--> statement-breakpoint

ALTER TABLE "purchase_order_attachments"
  ADD CONSTRAINT "purchase_order_attachments_line_fk"
    FOREIGN KEY ("business_id", "purchase_order_line_id")
    REFERENCES "purchase_order_lines" ("business_id", "id") ON DELETE CASCADE;--> statement-breakpoint

CREATE INDEX "purchase_order_attachments_line_idx"
  ON "purchase_order_attachments" ("business_id", "purchase_order_line_id");--> statement-breakpoint

-- 2. Delivery photos: the photos a receipt carries as a whole, printed once after
--    the lines. Linking, not copying, like the line evidence beside it; the
--    attachment side is RESTRICT so a cited photo stays while its receipt exists.
CREATE TABLE "purchase_receipt_photos" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "business_id" uuid NOT NULL REFERENCES "businesses"("id") ON DELETE CASCADE,
  "receipt_id" uuid NOT NULL,
  "attachment_id" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "purchase_receipt_photos_receipt_fk"
    FOREIGN KEY ("business_id", "receipt_id")
    REFERENCES "purchase_receipts" ("business_id", "id") ON DELETE CASCADE,
  CONSTRAINT "purchase_receipt_photos_attachment_fk"
    FOREIGN KEY ("business_id", "attachment_id")
    REFERENCES "purchase_order_attachments" ("business_id", "id") ON DELETE RESTRICT
);--> statement-breakpoint

CREATE UNIQUE INDEX "purchase_receipt_photos_receipt_attachment_key"
  ON "purchase_receipt_photos" ("receipt_id", "attachment_id");--> statement-breakpoint
CREATE INDEX "purchase_receipt_photos_attachment_idx"
  ON "purchase_receipt_photos" ("business_id", "attachment_id");--> statement-breakpoint

ALTER TABLE "purchase_receipt_photos" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

CREATE POLICY "purchase_receipt_photos_select" ON "purchase_receipt_photos"
  FOR SELECT TO "authenticated"
  USING (private.is_member(business_id));--> statement-breakpoint

-- Written only by private.receive_purchase_order, in the same transaction as the
-- receipt, so the application role reads it and never writes it.
GRANT SELECT ON "purchase_receipt_photos" TO "authenticated";--> statement-breakpoint

-- 3. The old citations said "this photo proves every line". They become what the
--    model now means: the photo belongs to the delivery, once per receipt. The
--    per-line rows go, which is what stops a photo printing more than once.
INSERT INTO "purchase_receipt_photos" ("business_id", "receipt_id", "attachment_id")
SELECT DISTINCT e.business_id, rl.receipt_id, e.attachment_id
  FROM "purchase_receipt_line_evidence" e
  JOIN "purchase_receipt_lines" rl
    ON rl.business_id = e.business_id AND rl.id = e.receipt_line_id
  JOIN "purchase_order_attachments" a
    ON a.business_id = e.business_id AND a.id = e.attachment_id
 WHERE a.purchase_order_line_id IS NULL;--> statement-breakpoint

DELETE FROM "purchase_receipt_line_evidence" e
 USING "purchase_order_attachments" a
 WHERE a.business_id = e.business_id
   AND a.id = e.attachment_id
   AND a.purchase_order_line_id IS NULL;--> statement-breakpoint

-- 4. Receiving: the delivery photos are recorded with the receipt, and both kinds of
--    photo are checked against their scope before anything is written.
--
--    The five-argument form is dropped and re-created with a sixth defaulted
--    argument, so existing callers keep working while there is one body to keep
--    right.
DROP FUNCTION IF EXISTS "private"."receive_purchase_order"(uuid, jsonb, uuid, text, jsonb);--> statement-breakpoint

CREATE FUNCTION "private"."receive_purchase_order"(
  p_purchase_order_id uuid,
  p_lines jsonb,
  p_idempotency_key uuid,
  p_delivered_by text DEFAULT NULL,
  p_evidence jsonb DEFAULT '{}'::jsonb,
  p_delivery_photos jsonb DEFAULT '[]'::jsonb
) RETURNS TABLE (receipt_id uuid, status text, receipt_number text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_business_id uuid;
  v_order_status text;
  v_order_number text;
  v_replayed_receipt uuid;
  v_replayed_number text;
  v_line_ids uuid[] := '{}';
  v_entries jsonb[] := '{}';
  v_entry jsonb;
  v_index int;
  v_found int;
  v_line_id uuid;
  v_product_id uuid;
  v_product_name text;
  v_unit text;
  v_ordered numeric;
  v_arrived numeric;
  v_unit_cost numeric;
  v_received numeric;
  v_accepted numeric;
  v_damaged numeric;
  v_rejected numeric;
  v_reason text;
  v_outstanding_lines int;
  v_receipt_id uuid;
  v_receipt_number text;
  v_receipt_line_id uuid;
  v_delivered_by text;
  v_evidence jsonb := coalesce(p_evidence, '{}'::jsonb);
  v_evidence_entry record;
  v_photo_id_text text;
  v_delivery_photo_text text;
  v_number int;
BEGIN
  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'A receipt needs an idempotency key.' USING ERRCODE = '22023';
  END IF;

  IF p_lines IS NULL
     OR jsonb_typeof(p_lines) <> 'array'
     OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'Enter a quantity for at least one line.' USING ERRCODE = '22023';
  END IF;

  IF p_evidence IS NOT NULL AND jsonb_typeof(p_evidence) <> 'object' THEN
    RAISE EXCEPTION 'Photo evidence must be a map of order lines to photos.'
      USING ERRCODE = '22023';
  END IF;

  IF p_delivery_photos IS NOT NULL
     AND jsonb_typeof(p_delivery_photos) <> 'array' THEN
    RAISE EXCEPTION 'Delivery photos must be a list of photo ids.'
      USING ERRCODE = '22023';
  END IF;

  IF jsonb_array_length(coalesce(p_delivery_photos, '[]'::jsonb)) > 3 THEN
    RAISE EXCEPTION 'A delivery carries at most three photos.'
      USING ERRCODE = '22023';
  END IF;

  v_delivered_by := nullif(btrim(coalesce(p_delivered_by, '')), '');
  IF length(v_delivered_by) > 120 THEN
    RAISE EXCEPTION 'Keep the delivered-by name to 120 characters or fewer.'
      USING ERRCODE = '22023';
  END IF;

  -- Lock the order first. Two receivers of the same delivery queue here, and the
  -- second re-reads the status after the first commits instead of over-receiving.
  SELECT po.business_id, po.status, po.order_number
    INTO v_business_id, v_order_status, v_order_number
    FROM purchase_orders po
   WHERE po.id = p_purchase_order_id
     FOR UPDATE;

  IF v_business_id IS NULL OR NOT private.is_member(v_business_id) THEN
    RAISE EXCEPTION 'That order is not in this business.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT private.has_role(v_business_id, ARRAY['owner', 'staff']) THEN
    RAISE EXCEPTION 'You do not have permission to receive stock in this business.'
      USING ERRCODE = '42501';
  END IF;

  -- Replay before the status check: a double submission returns its first receipt
  -- and writes nothing, even when that submission completed the order. It also
  -- returns the first receipt's number and consumes no counter value (R9).
  SELECT r.id, r.receipt_number INTO v_replayed_receipt, v_replayed_number
    FROM purchase_receipts r
   WHERE r.business_id = v_business_id
     AND r.idempotency_key = p_idempotency_key;

  IF v_replayed_receipt IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM purchase_receipts r
       WHERE r.id = v_replayed_receipt
         AND r.purchase_order_id = p_purchase_order_id
    ) THEN
      RAISE EXCEPTION 'That receipt key belongs to another order.' USING ERRCODE = '22023';
    END IF;
    RETURN QUERY SELECT v_replayed_receipt, v_order_status, v_replayed_number;
    RETURN;
  END IF;

  IF v_order_status NOT IN ('ordered', 'partially_received') THEN
    RAISE EXCEPTION 'Only an ordered or partly received order can receive stock.'
      USING ERRCODE = '22023';
  END IF;

  -- Validate every line before writing anything: a bad entry must leave no receipt.
  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_line_id := (v_entry ->> 'purchase_order_line_id')::uuid;
    v_received := (v_entry ->> 'received')::numeric;
    v_accepted := coalesce((v_entry ->> 'accepted')::numeric, 0);
    v_damaged := coalesce((v_entry ->> 'damaged')::numeric, 0);
    v_rejected := coalesce((v_entry ->> 'rejected')::numeric, 0);
    v_reason := nullif(btrim(coalesce(v_entry ->> 'reason', '')), '');

    IF v_line_id IS NULL THEN
      RAISE EXCEPTION 'Each receipt line needs an order line.' USING ERRCODE = '22023';
    END IF;
    IF v_received IS NULL OR v_received <= 0 THEN
      RAISE EXCEPTION 'Enter a quantity above zero.' USING ERRCODE = '22023';
    END IF;
    IF v_accepted < 0 OR v_damaged < 0 OR v_rejected < 0 THEN
      RAISE EXCEPTION 'Accepted, damaged and rejected cannot be negative.'
        USING ERRCODE = '22023';
    END IF;
    IF v_accepted + v_damaged + v_rejected <> v_received THEN
      RAISE EXCEPTION 'Accepted, damaged and rejected must add up to what arrived.'
        USING ERRCODE = '22023';
    END IF;
    IF (v_damaged + v_rejected) > 0 AND v_reason IS NULL THEN
      RAISE EXCEPTION 'Say what was wrong with the delivery.' USING ERRCODE = '22023';
    END IF;
    IF length(v_reason) > 500 THEN
      RAISE EXCEPTION 'Keep the note to 500 characters or fewer.' USING ERRCODE = '22023';
    END IF;
    -- Without this, the same line twice could each pass the outstanding check and
    -- double-post stock.
    IF v_line_id = ANY (v_line_ids) THEN
      RAISE EXCEPTION 'Each order line can appear once in a receipt.' USING ERRCODE = '22023';
    END IF;

    v_line_ids := v_line_ids || v_line_id;
    v_entries := v_entries || v_entry;
  END LOOP;

  PERFORM 1
     FROM purchase_order_lines l
    WHERE l.business_id = v_business_id
      AND l.purchase_order_id = p_purchase_order_id
      AND l.id = ANY (v_line_ids)
    ORDER BY l.id
    FOR UPDATE;
  GET DIAGNOSTICS v_found = ROW_COUNT;

  IF v_found <> array_length(v_line_ids, 1) THEN
    RAISE EXCEPTION 'That line is not on this order.' USING ERRCODE = '22023';
  END IF;

  -- Line evidence must name a line in this receipt and a photo that was taken for
  -- that same line, at most two of them, neither already cited by a receipt.
  -- Checked before anything is written, so a stray id leaves no receipt and burns
  -- no number.
  FOR v_evidence_entry IN SELECT * FROM jsonb_each(v_evidence) LOOP
    IF v_evidence_entry.key !~
         '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR NOT ((v_evidence_entry.key)::uuid = ANY (v_line_ids)) THEN
      RAISE EXCEPTION 'Photo evidence names a line that is not on this receipt.'
        USING ERRCODE = '22023';
    END IF;

    IF jsonb_typeof(v_evidence_entry.value) <> 'array' THEN
      RAISE EXCEPTION 'Photo evidence must be a list of photos per line.'
        USING ERRCODE = '22023';
    END IF;

    IF jsonb_array_length(v_evidence_entry.value) > 2 THEN
      RAISE EXCEPTION 'A line takes at most two photos.' USING ERRCODE = '22023';
    END IF;

    FOR v_photo_id_text IN
      SELECT * FROM jsonb_array_elements_text(v_evidence_entry.value)
    LOOP
      IF v_photo_id_text !~
           '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'Photo evidence must list photo ids.' USING ERRCODE = '22023';
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM purchase_order_attachments a
         WHERE a.id = v_photo_id_text::uuid
           AND a.business_id = v_business_id
           AND a.purchase_order_id = p_purchase_order_id
           AND a.purchase_order_line_id = (v_evidence_entry.key)::uuid
      ) THEN
        RAISE EXCEPTION 'A photo can only prove the line it was taken for.'
          USING ERRCODE = '22023';
      END IF;

      IF EXISTS (
        SELECT 1 FROM purchase_receipt_line_evidence e
         WHERE e.business_id = v_business_id
           AND e.attachment_id = v_photo_id_text::uuid
        UNION ALL
        SELECT 1 FROM purchase_receipt_photos rp
         WHERE rp.business_id = v_business_id
           AND rp.attachment_id = v_photo_id_text::uuid
      ) THEN
        RAISE EXCEPTION 'A photo a receipt already cites cannot be used again.'
          USING ERRCODE = '22023';
      END IF;
    END LOOP;
  END LOOP;

  -- Delivery photos have no line and are cited once by this receipt.
  FOR v_delivery_photo_text IN
    SELECT * FROM jsonb_array_elements_text(
      coalesce(p_delivery_photos, '[]'::jsonb)
    )
  LOOP
    IF v_delivery_photo_text !~
         '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'Delivery photos must list photo ids.' USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM purchase_order_attachments a
       WHERE a.id = v_delivery_photo_text::uuid
         AND a.business_id = v_business_id
         AND a.purchase_order_id = p_purchase_order_id
         AND a.purchase_order_line_id IS NULL
    ) THEN
      RAISE EXCEPTION 'That delivery photo is not on this order.' USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
      SELECT 1 FROM purchase_receipt_line_evidence e
       WHERE e.business_id = v_business_id
         AND e.attachment_id = v_delivery_photo_text::uuid
      UNION ALL
      SELECT 1 FROM purchase_receipt_photos rp
       WHERE rp.business_id = v_business_id
         AND rp.attachment_id = v_delivery_photo_text::uuid
    ) THEN
      RAISE EXCEPTION 'A photo a receipt already cites cannot be used again.'
        USING ERRCODE = '22023';
    END IF;
  END LOOP;

  -- Refuse over-receipt before the counter moves, so the commonest refusal does not
  -- spend a number.
  FOR v_index IN 1 .. array_length(v_line_ids, 1) LOOP
    SELECT l.quantity_ordered, l.received_quantity, p.name, p.unit_of_measure
      INTO v_ordered, v_arrived, v_product_name, v_unit
      FROM purchase_order_lines l
      JOIN products p ON p.business_id = l.business_id AND p.id = l.product_id
     WHERE l.id = v_line_ids[v_index];

    v_received := (v_entries[v_index] ->> 'received')::numeric;

    IF v_received > v_ordered - v_arrived THEN
      RAISE EXCEPTION 'Only % % of % is outstanding on this order.',
        trim_scale(v_ordered - v_arrived), v_unit, v_product_name
        USING ERRCODE = '23514';
    END IF;
  END LOOP;

  -- The number: create the counter on the first receipt of a business, then lock it
  -- by updating it. Concurrent receivers queue on this row and each reads a value
  -- the other has committed, so the numbers are distinct and add up.
  INSERT INTO business_receipt_counters (business_id)
  VALUES (v_business_id)
  ON CONFLICT (business_id) DO NOTHING;

  UPDATE business_receipt_counters
     SET last_number = last_number + 1
   WHERE business_id = v_business_id
  RETURNING last_number INTO v_number;

  v_receipt_number := 'RCPT-' || lpad(v_number::text, 4, '0');

  INSERT INTO purchase_receipts
    (business_id, purchase_order_id, received_by, idempotency_key,
     receipt_number, delivered_by)
  VALUES
    (v_business_id, p_purchase_order_id, auth.uid(), p_idempotency_key,
     v_receipt_number, v_delivered_by)
  RETURNING id INTO v_receipt_id;

  -- The delivery's own photos, printed once after the lines. The validation pass
  -- proved every id names an uncited delivery photo on this order.
  INSERT INTO purchase_receipt_photos
    (business_id, receipt_id, attachment_id)
  SELECT DISTINCT v_business_id, v_receipt_id, p.photo_id::uuid
    FROM jsonb_array_elements_text(
      coalesce(p_delivery_photos, '[]'::jsonb)
    ) AS p(photo_id);

  FOR v_index IN 1 .. array_length(v_line_ids, 1) LOOP
    v_entry := v_entries[v_index];
    v_received := (v_entry ->> 'received')::numeric;
    v_accepted := coalesce((v_entry ->> 'accepted')::numeric, 0);
    v_damaged := coalesce((v_entry ->> 'damaged')::numeric, 0);
    v_rejected := coalesce((v_entry ->> 'rejected')::numeric, 0);
    v_reason := nullif(btrim(coalesce(v_entry ->> 'reason', '')), '');

    -- The order lines were locked and the over-receipt check already ran before the
    -- counter moved, so this read is for the row's own columns, not another check.
    SELECT l.product_id, l.unit_cost
      INTO v_product_id, v_unit_cost
      FROM purchase_order_lines l
     WHERE l.id = v_line_ids[v_index];

    INSERT INTO purchase_receipt_lines
      (business_id, receipt_id, purchase_order_line_id, quantity_received,
       quantity_accepted, quantity_damaged, quantity_rejected,
       discrepancy_reason, unit_cost)
    VALUES
      (v_business_id, v_receipt_id, v_line_ids[v_index], v_received,
       v_accepted, v_damaged, v_rejected, v_reason, v_unit_cost)
    RETURNING id INTO v_receipt_line_id;

    -- Linking, not copying: the photo stays one object on the order line (R10). The
    -- validation pass proved every listed id names a photo taken for this line.
    INSERT INTO purchase_receipt_line_evidence
      (business_id, receipt_line_id, attachment_id)
    SELECT DISTINCT v_business_id, v_receipt_line_id, p.photo_id::uuid
      FROM jsonb_array_elements_text(
        coalesce(v_evidence -> (v_line_ids[v_index]::text), '[]'::jsonb)
      ) AS p(photo_id);

    -- Nothing usable arrived, so there is nothing to add to the ledger:
    -- stock_movements forbids a zero delta, which is the constraint doing its job.
    IF v_accepted > 0 THEN
      INSERT INTO stock_movements
        (business_id, product_id, movement_type, quantity_delta, reason,
         reference_type, reference_id, unit_cost, created_by)
      VALUES
        (v_business_id, v_product_id, 'received', v_accepted,
         'Received on ' || v_order_number, 'purchase_receipt', v_receipt_id,
         v_unit_cost, auth.uid());
    END IF;

    UPDATE purchase_order_lines
       SET received_quantity = received_quantity + v_received, updated_at = now()
     WHERE id = v_line_ids[v_index];
  END LOOP;

  SELECT count(*)::int INTO v_outstanding_lines
    FROM purchase_order_lines l
   WHERE l.business_id = v_business_id
     AND l.purchase_order_id = p_purchase_order_id
     AND l.received_quantity < l.quantity_ordered;

  v_order_status := CASE
    WHEN v_outstanding_lines = 0 THEN 'received'
    ELSE 'partially_received'
  END;

  UPDATE purchase_orders
     SET status = v_order_status, updated_at = now()
   WHERE id = p_purchase_order_id;

  RETURN QUERY SELECT v_receipt_id, v_order_status, v_receipt_number;
END;
$$;--> statement-breakpoint
COMMENT ON FUNCTION "private"."receive_purchase_order"(uuid, jsonb, uuid, text, jsonb, jsonb)
  IS 'Receives one delivery atomically: numbers the receipt from the business counter, splits arrived stock into accepted, damaged and rejected, links line photos and delivery photos as evidence, and posts only accepted stock to the ledger.';--> statement-breakpoint

REVOKE ALL ON FUNCTION "private"."receive_purchase_order"(uuid, jsonb, uuid, text, jsonb, jsonb) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."receive_purchase_order"(uuid, jsonb, uuid, text, jsonb, jsonb) TO "authenticated";--> statement-breakpoint
