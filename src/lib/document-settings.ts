import type { PoolClient } from "pg";
import { runInTenant } from "./db";

/**
 * Branding and receipt settings (slice S6, R6), one row per business (D6).
 *
 * A business starts without a row, so every reader falls back to the defaults below
 * instead of treating "no settings" as "no letterhead". The writes are upserts: the
 * first save creates the row, and the settings screen never has to know whether one
 * exists yet.
 *
 * Amounts can be hidden here but never revealed: `receipt_show_amounts` is applied on
 * top of the role rule (decision 0018), so turning it back on cannot show a cost to a
 * staff member. Evidence is the same shape of option for the photo appendix.
 */

export type DocumentSettings = {
  logoPath: string | null;
  address: string | null;
  abn: string | null;
  email: string | null;
  footer: string | null;
  showAmounts: boolean;
  showEvidence: boolean;
  showSignatures: boolean;
};

/** What a business without a settings row prints. */
export const DEFAULT_DOCUMENT_SETTINGS: DocumentSettings = {
  logoPath: null,
  address: null,
  abn: null,
  email: null,
  footer: null,
  showAmounts: true,
  showEvidence: true,
  showSignatures: true,
};

type SettingsRow = {
  logo_path: string | null;
  document_address: string | null;
  abn: string | null;
  document_email: string | null;
  receipt_footer: string | null;
  receipt_show_amounts: boolean;
  receipt_include_evidence: boolean;
  receipt_show_signatures: boolean;
};

function toSettings(row: SettingsRow): DocumentSettings {
  return {
    logoPath: row.logo_path,
    address: row.document_address,
    abn: row.abn,
    email: row.document_email,
    footer: row.receipt_footer,
    showAmounts: row.receipt_show_amounts,
    showEvidence: row.receipt_include_evidence,
    showSignatures: row.receipt_show_signatures,
  };
}

export async function getDocumentSettings(
  userId: string,
  businessId: string,
  client?: PoolClient,
): Promise<DocumentSettings> {
  return runInTenant(userId, client, async (client) => {
    const result = await client.query<SettingsRow>(
      `select logo_path, document_address, abn, document_email, receipt_footer,
              receipt_show_amounts, receipt_include_evidence,
              receipt_show_signatures
         from business_document_settings
        where business_id = $1`,
      [businessId],
    );
    const row = result.rows[0];
    return row ? toSettings(row) : { ...DEFAULT_DOCUMENT_SETTINGS };
  });
}

/**
 * Save the letterhead fields. Only these three columns are written, so the logo and
 * the receipt options keep whatever they had even when the two cards are saved in a
 * different order.
 *
 * A staff member's write is refused by the policy before it is seen here; the false
 * return is what the action turns into a sentence, because a silent zero-row update
 * would look like a save.
 */
export async function saveDocumentBranding(
  userId: string,
  businessId: string,
  input: { address: string | null; abn: string | null; email: string | null },
  client?: PoolClient,
): Promise<boolean> {
  try {
    return await runInTenant(userId, client, async (client) => {
      const result = await client.query(
        `insert into business_document_settings
           (business_id, document_address, abn, document_email)
         values ($1, $2, $3, $4)
         on conflict (business_id) do update
           set document_address = excluded.document_address,
               abn = excluded.abn,
               document_email = excluded.document_email,
               updated_at = now()
         returning business_id`,
        [businessId, input.address, input.abn, input.email],
      );
      return result.rowCount === 1;
    });
  } catch {
    return false;
  }
}

/** Save the footer and the three print options, leaving the letterhead alone. */
export async function saveReceiptOptions(
  userId: string,
  businessId: string,
  input: {
    footer: string | null;
    showAmounts: boolean;
    showEvidence: boolean;
    showSignatures: boolean;
  },
  client?: PoolClient,
): Promise<boolean> {
  try {
    return await runInTenant(userId, client, async (client) => {
      const result = await client.query(
        `insert into business_document_settings
           (business_id, receipt_footer, receipt_show_amounts,
            receipt_include_evidence, receipt_show_signatures)
         values ($1, $2, $3, $4, $5)
         on conflict (business_id) do update
           set receipt_footer = excluded.receipt_footer,
               receipt_show_amounts = excluded.receipt_show_amounts,
               receipt_include_evidence = excluded.receipt_include_evidence,
               receipt_show_signatures = excluded.receipt_show_signatures,
               updated_at = now()
         returning business_id`,
        [
          businessId,
          input.footer,
          input.showAmounts,
          input.showEvidence,
          input.showSignatures,
        ],
      );
      return result.rowCount === 1;
    });
  } catch {
    return false;
  }
}

/**
 * Point the row at a logo (or at none) and report the path it used before.
 *
 * The previous path is read in the same statement, from the snapshot the statement
 * started with, so two saves in a row cannot lose the object the first one left
 * behind: the caller removes exactly the object that this write replaced.
 */
export async function saveLogoPath(
  userId: string,
  businessId: string,
  logoPath: string | null,
  client?: PoolClient,
): Promise<
  { ok: true; previous: string | null } | { ok: false; error: string }
> {
  try {
    return await runInTenant(userId, client, async (client) => {
      const result = await client.query<{ previous_path: string | null }>(
        `with previous as (
           select logo_path
             from business_document_settings
            where business_id = $1
         )
         insert into business_document_settings (business_id, logo_path)
         values ($1, $2)
         on conflict (business_id) do update
           set logo_path = excluded.logo_path,
               updated_at = now()
         returning (select logo_path from previous) as previous_path`,
        [businessId, logoPath],
      );

      const row = result.rows[0];
      if (!row)
        return { ok: false as const, error: "That logo could not be saved." };
      return { ok: true as const, previous: row.previous_path };
    });
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code === "23514") {
      return {
        ok: false,
        error: "That logo does not fit the branding limits.",
      };
    }
    if (code === "42501") {
      return { ok: false, error: "Only the owner can change the logo." };
    }
    return { ok: false, error: "That logo could not be saved. Try again." };
  }
}
