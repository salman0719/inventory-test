-- Slice S4: the private bucket the order photos live in, and the policies that
-- keep it to the business that owns the order.
--
-- The bucket is private and its own limits match the table's: 300 KiB and JPEG,
-- PNG or WebP, so storage refuses an oversized or wrong-typed object even if the
-- browser skipped its downscale. The path shape is the table's path shape, and the
-- first segment names the business, which is what the policies check membership
-- against — the same `private.is_member` the data policies use.
--
-- Reads are member-wide; writes are owner or staff; nothing is updatable, because a
-- photo is evidence and evidence is replaced, not edited. The delete policy also
-- refuses a path that a receipt cites (R10), so evidence cannot be destroyed
-- through the storage API even if a caller skips the application route.

INSERT INTO "storage"."buckets" ("id", "name", "public", "file_size_limit", "allowed_mime_types")
VALUES (
  'attachments',
  'attachments',
  false,
  307200,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT ("id") DO NOTHING;--> statement-breakpoint

DROP POLICY IF EXISTS "purchase_order_photos_read" ON "storage"."objects";--> statement-breakpoint
DROP POLICY IF EXISTS "purchase_order_photos_write" ON "storage"."objects";--> statement-breakpoint
DROP POLICY IF EXISTS "purchase_order_photos_delete" ON "storage"."objects";--> statement-breakpoint

CREATE POLICY "purchase_order_photos_read" ON "storage"."objects"
  FOR SELECT TO "authenticated"
  USING (
    "bucket_id" = 'attachments'
    AND "name" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/purchase-orders/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
    AND "private"."is_member"(split_part("name", '/', 1)::uuid)
  );--> statement-breakpoint

CREATE POLICY "purchase_order_photos_write" ON "storage"."objects"
  FOR INSERT TO "authenticated"
  WITH CHECK (
    "bucket_id" = 'attachments'
    AND "name" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/purchase-orders/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
    AND "private"."has_role"(
      split_part("name", '/', 1)::uuid, ARRAY['owner', 'staff']
    )
  );--> statement-breakpoint

-- Staff-own is enforced by the attachment table's delete policy, which is what the
-- application deletes first. The object follows the row, so by then only the role is
-- left to check here; the citation check below is what makes R10 hold at the object
-- level as well.
CREATE POLICY "purchase_order_photos_delete" ON "storage"."objects"
  FOR DELETE TO "authenticated"
  USING (
    "bucket_id" = 'attachments'
    AND "name" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/purchase-orders/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
    AND "private"."has_role"(
      split_part("name", '/', 1)::uuid, ARRAY['owner', 'staff']
    )
    AND NOT EXISTS (
      SELECT 1
        FROM "public"."purchase_order_attachments" a
        JOIN "public"."purchase_receipt_line_evidence" e
          ON e."business_id" = a."business_id" AND e."attachment_id" = a."id"
       WHERE a."storage_path" = "name"
    )
  );
