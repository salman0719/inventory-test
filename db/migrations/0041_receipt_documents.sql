-- Slice S1 of the PO receipts scope: a delivery becomes a document.
--
-- A receipt now carries a number a supplier can quote. It comes from a per-business
-- counter row that the receiving transaction locks by updating it, never from
-- max(receipt_number) + 1, so two receivers cannot draw the same number and no
-- number is ever reused. A failed submit may leave a gap; a duplicate may not.
--
-- Evidence links an order photo to a receipt line instead of copying the object.
-- The photo stays on the order, and a foreign key keeps it there while a receipt
-- cites it (R10), so one delivery photo serves every receipt that points at it.
--
-- Branding and receipt options move into their own row per business (D6), so the
-- logo path stops looking like an attribute of the business itself.

-- 1. Receipt number and delivered_by (D1, D9). Existing receipts are numbered in
--    the order they were received, which is the order the paper would have been
--    printed in; the counter then starts after the highest number.
ALTER TABLE "purchase_receipts"
  ADD COLUMN "receipt_number" text,
  ADD COLUMN "delivered_by" text;--> statement-breakpoint

UPDATE "purchase_receipts" AS r
   SET "receipt_number" = numbered.number
  FROM (
    SELECT id,
           'RCPT-' || lpad(
             row_number() OVER (
               PARTITION BY business_id ORDER BY received_at, created_at, id
             )::text,
             4,
             '0'
           ) AS number
      FROM "purchase_receipts"
  ) AS numbered
 WHERE r.id = numbered.id;--> statement-breakpoint

ALTER TABLE "purchase_receipts"
  ALTER COLUMN "receipt_number" SET NOT NULL;--> statement-breakpoint

ALTER TABLE "purchase_receipts"
  ADD CONSTRAINT "purchase_receipts_number_check"
    CHECK ("receipt_number" ~ '^RCPT-[0-9]{4,}$'),
  ADD CONSTRAINT "purchase_receipts_delivered_by_check"
    CHECK (
      "delivered_by" IS NULL
      OR ("delivered_by" = btrim("delivered_by")
          AND char_length("delivered_by") BETWEEN 1 AND 120)
    );--> statement-breakpoint

CREATE UNIQUE INDEX "purchase_receipts_business_number_key"
  ON "purchase_receipts" ("business_id", "receipt_number");--> statement-breakpoint

-- 2. The counter. One row per business, holding the number last handed out. The
--    receive function increments it with UPDATE … RETURNING inside its own
--    transaction, which is the lock: a second receiver waits on the row, then reads
--    the incremented value rather than the one it saw before the wait.
CREATE TABLE "business_receipt_counters" (
  "business_id" uuid PRIMARY KEY REFERENCES "businesses"("id") ON DELETE CASCADE,
  "last_number" integer NOT NULL DEFAULT 0,
  CONSTRAINT "business_receipt_counters_last_number_check"
    CHECK ("last_number" >= 0)
);--> statement-breakpoint

INSERT INTO "business_receipt_counters" ("business_id", "last_number")
SELECT business_id, max(substring(receipt_number FROM 6)::int)
  FROM "purchase_receipts"
 GROUP BY business_id;--> statement-breakpoint

-- 3. Photos on a purchase order. The path carries the tenant and the order, and the
--    table checks that it does, so a row cannot point at another business's object.
--    Dimensions and bytes are the downscaled limits from R11, enforced again here
--    because the browser is not the authority.
CREATE TABLE "purchase_order_attachments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "business_id" uuid NOT NULL REFERENCES "businesses"("id") ON DELETE CASCADE,
  "purchase_order_id" uuid NOT NULL,
  "storage_path" text NOT NULL,
  "mime_type" text NOT NULL,
  "size_bytes" integer NOT NULL,
  "width" integer NOT NULL,
  "height" integer NOT NULL,
  "caption" text,
  "created_by" uuid,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "purchase_order_attachments_mime_type_check"
    CHECK ("mime_type" IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT "purchase_order_attachments_size_check"
    CHECK ("size_bytes" BETWEEN 1 AND 307200),
  CONSTRAINT "purchase_order_attachments_dimensions_check"
    CHECK ("width" BETWEEN 1 AND 1600 AND "height" BETWEEN 1 AND 1600),
  CONSTRAINT "purchase_order_attachments_caption_check"
    CHECK (
      "caption" IS NULL
      OR ("caption" = btrim("caption") AND char_length("caption") BETWEEN 1 AND 200)
    ),
  CONSTRAINT "purchase_order_attachments_path_check"
    CHECK (
      "storage_path" ~ (
        '^' || "business_id"::text || '/purchase-orders/'
          || "purchase_order_id"::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$'
      )
    ),
  CONSTRAINT "purchase_order_attachments_order_fk"
    FOREIGN KEY ("business_id", "purchase_order_id")
    REFERENCES "purchase_orders" ("business_id", "id") ON DELETE CASCADE
);--> statement-breakpoint

ALTER TABLE "purchase_order_attachments"
  ADD CONSTRAINT "purchase_order_attachments_created_by_fk"
  FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;--> statement-breakpoint

CREATE UNIQUE INDEX "purchase_order_attachments_business_id_key"
  ON "purchase_order_attachments" ("business_id", "id");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_order_attachments_storage_path_key"
  ON "purchase_order_attachments" ("storage_path");--> statement-breakpoint

CREATE INDEX "purchase_order_attachments_order_idx"
  ON "purchase_order_attachments" ("business_id", "purchase_order_id", "created_at");--> statement-breakpoint

-- 4. Which photos prove which receipt line. The attachment side is RESTRICT: a photo
--    a receipt cites cannot be deleted out from under it (R10). The receipt side
--    cascades, because a receipt only disappears with its whole business (reset).
--    The evidence key is composite, so the line needs the parent key the other
--    business-owned tables already carry.
CREATE UNIQUE INDEX "purchase_receipt_lines_business_id_key"
  ON "purchase_receipt_lines" ("business_id", "id");--> statement-breakpoint

CREATE TABLE "purchase_receipt_line_evidence" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "business_id" uuid NOT NULL REFERENCES "businesses"("id") ON DELETE CASCADE,
  "receipt_line_id" uuid NOT NULL,
  "attachment_id" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "purchase_receipt_line_evidence_line_fk"
    FOREIGN KEY ("business_id", "receipt_line_id")
    REFERENCES "purchase_receipt_lines" ("business_id", "id") ON DELETE CASCADE,
  CONSTRAINT "purchase_receipt_line_evidence_attachment_fk"
    FOREIGN KEY ("business_id", "attachment_id")
    REFERENCES "purchase_order_attachments" ("business_id", "id") ON DELETE RESTRICT
);--> statement-breakpoint

CREATE UNIQUE INDEX "purchase_receipt_line_evidence_line_attachment_key"
  ON "purchase_receipt_line_evidence" ("receipt_line_id", "attachment_id");--> statement-breakpoint
CREATE INDEX "purchase_receipt_line_evidence_attachment_idx"
  ON "purchase_receipt_line_evidence" ("business_id", "attachment_id");--> statement-breakpoint

-- 5. Branding and receipt options (D6). One row per business, created by the
--    settings screen when it saves; a business without a row falls back to the
--    wordmark and the defaults. Amounts are only ever printed for an owner, so
--    receipt_show_amounts can hide them but can never reveal them (decision 0018).
CREATE TABLE "business_document_settings" (
  "business_id" uuid PRIMARY KEY REFERENCES "businesses"("id") ON DELETE CASCADE,
  "logo_path" text,
  "document_address" text,
  "abn" text,
  "document_email" text,
  "receipt_footer" text,
  "receipt_show_amounts" boolean NOT NULL DEFAULT true,
  "receipt_include_evidence" boolean NOT NULL DEFAULT true,
  "receipt_show_signatures" boolean NOT NULL DEFAULT true,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "business_document_settings_logo_check"
    CHECK (
      "logo_path" IS NULL
      OR (
        "logo_path" LIKE "business_id"::text || '/branding/%'
        AND "logo_path" ~ '\.(png|webp)$'
      )
    ),
  CONSTRAINT "business_document_settings_abn_check"
    CHECK ("abn" IS NULL OR "abn" ~ '^[0-9]{11}$'),
  CONSTRAINT "business_document_settings_email_check"
    CHECK (
      "document_email" IS NULL
      OR (
        "document_email" = lower(btrim("document_email"))
        AND "document_email" ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
      )
    ),
  CONSTRAINT "business_document_settings_address_check"
    CHECK ("document_address" IS NULL OR char_length("document_address") <= 500),
  CONSTRAINT "business_document_settings_footer_check"
    CHECK ("receipt_footer" IS NULL OR char_length("receipt_footer") <= 400)
);--> statement-breakpoint

-- 6. Row level security, policies and grants. Counters, attachments and evidence
--    are written only by the functions above and by the attachment routes; receipts
--    stay read-only for the application role.
ALTER TABLE "business_receipt_counters" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "purchase_order_attachments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "purchase_receipt_line_evidence" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "business_document_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

CREATE POLICY "business_receipt_counters_select" ON "business_receipt_counters"
  FOR SELECT TO "authenticated"
  USING (private.is_member(business_id));--> statement-breakpoint

CREATE POLICY "purchase_order_attachments_select" ON "purchase_order_attachments"
  FOR SELECT TO "authenticated"
  USING (private.is_member(business_id));--> statement-breakpoint
CREATE POLICY "purchase_order_attachments_insert" ON "purchase_order_attachments"
  FOR INSERT TO "authenticated"
  WITH CHECK (
    private.has_role(business_id, ARRAY['owner', 'staff'])
    AND created_by = auth.uid()
  );--> statement-breakpoint
-- Staff may remove only their own photo; the foreign key from the evidence table
-- refuses it once a receipt cites the photo, which is the R10 blocker.
CREATE POLICY "purchase_order_attachments_delete" ON "purchase_order_attachments"
  FOR DELETE TO "authenticated"
  USING (
    private.has_role(business_id, ARRAY['owner'])
    OR (
      private.has_role(business_id, ARRAY['staff'])
      AND created_by = auth.uid()
    )
  );--> statement-breakpoint

CREATE POLICY "purchase_receipt_line_evidence_select" ON "purchase_receipt_line_evidence"
  FOR SELECT TO "authenticated"
  USING (private.is_member(business_id));--> statement-breakpoint

CREATE POLICY "business_document_settings_select" ON "business_document_settings"
  FOR SELECT TO "authenticated"
  USING (private.is_member(business_id));--> statement-breakpoint
CREATE POLICY "business_document_settings_insert" ON "business_document_settings"
  FOR INSERT TO "authenticated"
  WITH CHECK (private.has_role(business_id, ARRAY['owner']));--> statement-breakpoint
CREATE POLICY "business_document_settings_update" ON "business_document_settings"
  FOR UPDATE TO "authenticated"
  USING (private.has_role(business_id, ARRAY['owner']))
  WITH CHECK (private.has_role(business_id, ARRAY['owner']));--> statement-breakpoint

GRANT SELECT ON
  "business_receipt_counters",
  "purchase_order_attachments",
  "purchase_receipt_line_evidence"
TO "authenticated";--> statement-breakpoint

-- The logo and the order-photo rows are written by the settings and attachment
-- routes, which run as the application role; evidence is only ever written by the
-- receive function, so it gets no INSERT grant.
GRANT INSERT, DELETE ON "purchase_order_attachments" TO "authenticated";--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "business_document_settings" TO "authenticated";--> statement-breakpoint

-- 7. Receiving: number, delivered_by and evidence in the same transaction.
--
--    The old three-argument form is dropped and re-created with two defaulted
--    arguments, so existing callers keep working while there is one body to keep
--    right. The return gains receipt_number for the replay case (R9).
DROP FUNCTION IF EXISTS "private"."receive_purchase_order"(uuid, jsonb, uuid);--> statement-breakpoint

CREATE FUNCTION "private"."receive_purchase_order"(
  p_purchase_order_id uuid,
  p_lines jsonb,
  p_idempotency_key uuid,
  p_delivered_by text DEFAULT NULL,
  p_evidence jsonb DEFAULT '{}'::jsonb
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

  -- Evidence must name a line in this receipt and a photo on this order. Checked
  -- before anything is written, so a stray id leaves no receipt and burns no number.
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
      ) THEN
        RAISE EXCEPTION 'attachment not on this order' USING ERRCODE = '22023';
      END IF;
    END LOOP;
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

    -- Linking, not copying: the photo stays one object on the order (R10). The
    -- validation pass proved every listed id names a photo on this order.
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
COMMENT ON FUNCTION "private"."receive_purchase_order"(uuid, jsonb, uuid, text, jsonb)
  IS 'Receives one delivery atomically: numbers the receipt from the business counter, splits arrived stock into accepted, damaged and rejected, links order photos as evidence, and posts only accepted stock to the ledger.';--> statement-breakpoint

REVOKE ALL ON FUNCTION "private"."receive_purchase_order"(uuid, jsonb, uuid, text, jsonb) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."receive_purchase_order"(uuid, jsonb, uuid, text, jsonb) TO "authenticated";--> statement-breakpoint

-- 8. The demo reset clears everything the receipts feature writes, in foreign-key
--    order, so a reset business starts again at RCPT-0001. Re-created from 0024 with
--    the evidence, attachment, counter and settings deletes added and nothing else
--    changed.
CREATE OR REPLACE FUNCTION "private"."reset_demo_business"(
  p_business_id uuid,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_categories int := 0;
  v_suppliers int := 0;
  v_products int := 0;
  v_links int := 0;
  v_movements int := 0;
  v_orders int := 0;
  v_lines int := 0;
  v_inserted int := 0;
  v_expected int := 0;
  v_order jsonb;
  v_order_id uuid;
  v_supplier uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to reset demo data.' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_member(p_business_id)
     OR NOT private.has_role(p_business_id, ARRAY['owner']) THEN
    RAISE EXCEPTION 'Only an owner can reset this business''s data.'
      USING ERRCODE = '42501';
  END IF;

  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'The reset data is missing.' USING ERRCODE = '22023';
  END IF;

  IF jsonb_array_length(coalesce(p_payload->'categories', '[]'::jsonb)) > 50
     OR jsonb_array_length(coalesce(p_payload->'suppliers', '[]'::jsonb)) > 50
     OR jsonb_array_length(coalesce(p_payload->'products', '[]'::jsonb)) > 500
     OR jsonb_array_length(coalesce(p_payload->'orders', '[]'::jsonb)) > 20 THEN
    RAISE EXCEPTION 'The demo data is larger than a demo reset should be.'
      USING ERRCODE = '22023';
  END IF;

  DELETE FROM purchase_receipt_line_evidence WHERE business_id = p_business_id;
  DELETE FROM purchase_receipt_lines WHERE business_id = p_business_id;
  DELETE FROM purchase_receipts      WHERE business_id = p_business_id;
  DELETE FROM purchase_order_attachments WHERE business_id = p_business_id;
  DELETE FROM purchase_order_lines   WHERE business_id = p_business_id;
  DELETE FROM purchase_orders        WHERE business_id = p_business_id;
  DELETE FROM stock_movements        WHERE business_id = p_business_id;
  DELETE FROM stocktake_lines        WHERE business_id = p_business_id;
  DELETE FROM stocktake_sessions     WHERE business_id = p_business_id;
  DELETE FROM product_suppliers      WHERE business_id = p_business_id;
  DELETE FROM products               WHERE business_id = p_business_id;
  DELETE FROM suppliers              WHERE business_id = p_business_id;
  DELETE FROM activity_log           WHERE business_id = p_business_id;
  DELETE FROM csv_imports            WHERE business_id = p_business_id;
  DELETE FROM categories             WHERE business_id = p_business_id;
  DELETE FROM business_receipt_counters WHERE business_id = p_business_id;
  DELETE FROM business_document_settings WHERE business_id = p_business_id;

  INSERT INTO categories (business_id, name)
  SELECT p_business_id, t.name
    FROM jsonb_array_elements_text(p_payload->'categories') AS t(name);
  GET DIAGNOSTICS v_categories = ROW_COUNT;

  INSERT INTO suppliers
    (business_id, name, contact_name, email, phone, address, notes)
  SELECT p_business_id, x.name, x.contact_name, x.email, x.phone,
         x.address, x.notes
    FROM jsonb_to_recordset(p_payload->'suppliers') AS x(
      name text, contact_name text, email text, phone text, address text,
      notes text
    );
  GET DIAGNOSTICS v_suppliers = ROW_COUNT;

  INSERT INTO products
    (business_id, category_id, name, sku, unit_of_measure,
     cost_price, selling_price, reorder_level)
  SELECT p_business_id, c.id, x.name, x.sku, x.unit,
         x.cost::numeric, x.selling::numeric, x.reorder::numeric
    FROM jsonb_to_recordset(p_payload->'products') AS x(
      name text, sku text, category text, supplier text, unit text, cost text,
      selling text, reorder text, opening text
    )
    JOIN categories c
      ON c.business_id = p_business_id AND c.name = x.category;
  GET DIAGNOSTICS v_products = ROW_COUNT;

  IF v_products <> jsonb_array_length(p_payload->'products') THEN
    RAISE EXCEPTION 'A demo product is missing its category.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO product_suppliers
    (business_id, product_id, supplier_id, is_default)
  SELECT p_business_id, p.id, s.id, true
    FROM jsonb_to_recordset(p_payload->'products') AS x(
      sku text, supplier text
    )
    JOIN products p
      ON p.business_id = p_business_id AND p.sku = x.sku
    JOIN suppliers s
      ON s.business_id = p_business_id AND s.name = x.supplier;
  GET DIAGNOSTICS v_links = ROW_COUNT;

  IF v_links <> v_products THEN
    RAISE EXCEPTION 'A demo product is missing its supplier.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO stock_movements
    (business_id, product_id, movement_type, quantity_delta, reason, created_by)
  SELECT p_business_id, p.id, 'opening', x.opening::numeric,
         'Opening balance', auth.uid()
    FROM jsonb_to_recordset(p_payload->'products') AS x(sku text, opening text)
    JOIN products p ON p.business_id = p_business_id AND p.sku = x.sku
   WHERE x.opening::numeric > 0;
  GET DIAGNOSTICS v_movements = ROW_COUNT;

  FOR v_order IN
    SELECT * FROM jsonb_array_elements(
      coalesce(p_payload->'orders', '[]'::jsonb)
    )
  LOOP
    IF v_order->>'status' NOT IN ('draft', 'ordered') THEN
      RAISE EXCEPTION 'A demo order has an unsupported status.'
        USING ERRCODE = '22023';
    END IF;

    SELECT s.id INTO v_supplier
      FROM suppliers s
     WHERE s.business_id = p_business_id
       AND s.name = v_order->>'supplier';

    IF v_supplier IS NULL THEN
      RAISE EXCEPTION 'A demo order names a supplier outside the payload.'
        USING ERRCODE = '22023';
    END IF;

    INSERT INTO purchase_orders
      (business_id, supplier_id, order_number, status, ordered_at,
       expected_delivery_at, notes)
    VALUES (
      p_business_id,
      v_supplier,
      v_order->>'orderNumber',
      v_order->>'status',
      CASE
        WHEN v_order->>'orderedDaysAgo' IS NULL THEN NULL
        ELSE now() - ((v_order->>'orderedDaysAgo')::int || ' days')::interval
      END,
      CASE
        WHEN v_order->>'expectedInDays' IS NULL THEN NULL
        ELSE current_date + (v_order->>'expectedInDays')::int
      END,
      v_order->>'notes'
    )
    RETURNING id INTO v_order_id;

    v_expected := jsonb_array_length(coalesce(v_order->'lines', '[]'::jsonb));

    INSERT INTO purchase_order_lines
      (business_id, purchase_order_id, product_id, quantity_ordered, unit_cost)
    SELECT p_business_id, v_order_id, p.id, l.quantity, p.cost_price
      FROM jsonb_to_recordset(coalesce(v_order->'lines', '[]'::jsonb)) AS l(
        sku text, quantity numeric
      )
      JOIN products p ON p.business_id = p_business_id AND p.sku = l.sku;
    GET DIAGNOSTICS v_inserted = ROW_COUNT;

    IF v_inserted <> v_expected OR v_expected = 0 THEN
      RAISE EXCEPTION 'A demo order line names a product outside the payload.'
        USING ERRCODE = '22023';
    END IF;

    v_orders := v_orders + 1;
    v_lines := v_lines + v_inserted;
  END LOOP;

  RETURN jsonb_build_object(
    'categories', v_categories,
    'suppliers', v_suppliers,
    'products', v_products,
    'movements', v_movements,
    'orders', v_orders,
    'lines', v_lines
  );
END;
$$;--> statement-breakpoint

REVOKE ALL ON FUNCTION "private"."reset_demo_business"(uuid, jsonb) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."reset_demo_business"(uuid, jsonb) TO "authenticated";
