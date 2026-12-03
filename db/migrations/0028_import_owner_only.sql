-- Staff and roles S3: the import functions were written when staff could import.
--
-- Decision 0018 makes an import owner-only because the file carries prices, and the
-- Settings/import actions already refuse a staff session. This adds the database
-- half at the one choke point both import functions share: the history row that
-- starts every batch. The functions keep their own membership and row checks; this
-- trigger makes a staff call fail even if a future action forgets its predicate.
--
-- A trigger rather than two function bodies: `import_products` was already replaced
-- once (0023), and copying both long functions again would make the next change read
-- three bodies to find the rule.

CREATE OR REPLACE FUNCTION "private"."require_import_owner"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL
     OR NOT private.has_role(NEW.business_id, ARRAY['owner']) THEN
    RAISE EXCEPTION 'Imports are limited to the owner: the file carries prices.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
COMMENT ON FUNCTION "private"."require_import_owner"()
  IS 'Owner-only guard on every CSV import batch, for both products and suppliers.';--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."require_import_owner"() FROM PUBLIC;--> statement-breakpoint

DROP TRIGGER IF EXISTS "csv_imports_owner_only" ON "csv_imports";--> statement-breakpoint
CREATE TRIGGER "csv_imports_owner_only"
  BEFORE INSERT ON "csv_imports"
  FOR EACH ROW EXECUTE FUNCTION "private"."require_import_owner"();
