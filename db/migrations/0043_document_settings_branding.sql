-- Slice S6: the receipt options and the branding object the settings screen writes.
--
-- The appendix toggle was deliberately left out of 0041 because nothing printed an
-- appendix yet; S4/S5 built one, so the setting can now promise a document the sheet
-- can actually produce. It defaults to true, so a business that has been printing
-- the appendix since S5 keeps it without touching settings.
--
-- The logo is the business mark (R6, D8): PNG or WebP, private, under the
-- `{business_id}/branding/` prefix the table's check already pins to the tenant. The
-- file name carries a uuid so a replacement is a new object rather than a cached one
-- at the same path. Only an owner writes it; every member reads it, because the mark
-- appears on every receipt they can open.

ALTER TABLE "business_document_settings"
  ADD COLUMN "receipt_include_evidence" boolean NOT NULL DEFAULT true;--> statement-breakpoint

DROP POLICY IF EXISTS "business_branding_read" ON "storage"."objects";--> statement-breakpoint
DROP POLICY IF EXISTS "business_branding_write" ON "storage"."objects";--> statement-breakpoint
DROP POLICY IF EXISTS "business_branding_delete" ON "storage"."objects";--> statement-breakpoint

CREATE POLICY "business_branding_read" ON "storage"."objects"
  FOR SELECT TO "authenticated"
  USING (
    "bucket_id" = 'attachments'
    AND "name" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/branding/logo-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|webp)$'
    AND "private"."is_member"(split_part("name", '/', 1)::uuid)
  );--> statement-breakpoint

CREATE POLICY "business_branding_write" ON "storage"."objects"
  FOR INSERT TO "authenticated"
  WITH CHECK (
    "bucket_id" = 'attachments'
    AND "name" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/branding/logo-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|webp)$'
    AND "private"."has_role"(split_part("name", '/', 1)::uuid, ARRAY['owner'])
  );--> statement-breakpoint

-- A replaced logo's object is removed by the application after the row points at the
-- new one; the policy keeps that delete to an owner as well.
CREATE POLICY "business_branding_delete" ON "storage"."objects"
  FOR DELETE TO "authenticated"
  USING (
    "bucket_id" = 'attachments'
    AND "name" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/branding/logo-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|webp)$'
    AND "private"."has_role"(split_part("name", '/', 1)::uuid, ARRAY['owner'])
  );
