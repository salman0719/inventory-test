import { z } from "zod";
import {
  LOGO_MAX_BYTES,
  LOGO_MAX_EDGE,
  LOGO_MIME_TYPES,
  logoExtension,
} from "./branding-limits";

/**
 * The branding routes' request contracts (R6, D8).
 *
 * The browser downscales before uploading, but nothing here trusts that: the byte
 * count, the two dimensions and the MIME type are re-checked before a URL is signed
 * and again before the logo path is written. The bucket enforces the same byte and
 * type limits on the object itself.
 *
 * The text fields keep the database's rules in one place: an ABN is eleven digits
 * (spaces are forgiving, because that is how an ABN is printed), the contact email is
 * stored lowercase and trimmed, and a blank field is null rather than an empty string
 * so "not set" has one representation.
 */

const logoMetadata = z.object({
  mimeType: z.enum(LOGO_MIME_TYPES),
  sizeBytes: z.coerce
    .number()
    .int()
    .min(1, "That logo file is empty.")
    .max(LOGO_MAX_BYTES, "That logo is larger than 300 KB."),
  width: z.coerce.number().int().min(1).max(LOGO_MAX_EDGE),
  height: z.coerce.number().int().min(1).max(LOGO_MAX_EDGE),
});

/** Asking for somewhere to put a downscaled logo. */
export const logoRequestSchema = logoMetadata;

/** Reporting the object that was just uploaded, so the row can point at it. */
export const logoRecordSchema = logoMetadata.extend({
  storagePath: z.string().trim().min(1).max(240),
});

const blankToNull = (value: string): string | null =>
  value === "" ? null : value;

const address = z
  .string()
  .trim()
  .max(500, "Keep the address to 500 characters or fewer.")
  .transform(blankToNull);

const abn = z
  .string()
  // An ABN is printed grouped ("51 824 753 556"), so spaces are removed rather than
  // refused; anything else has to be the eleven digits the column checks.
  .transform((value) => value.replace(/\s+/g, ""))
  .refine((value) => value === "" || /^[0-9]{11}$/.test(value), {
    message: "Enter the 11-digit ABN, digits only, or leave it blank.",
  })
  .transform(blankToNull);

const email = z
  .string()
  .trim()
  .max(160, "Keep the email address to 160 characters or fewer.")
  .transform((value) => value.toLowerCase())
  .refine((value) => value === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value), {
    message: "Enter an address like orders@example.com, or leave it blank.",
  })
  .transform(blankToNull);

/** The Branding card: the letterhead every document will print. */
export const documentBrandingSchema = z.object({
  address,
  abn,
  email,
});

/** The Receipts card: the footer and the three print options. */
export const receiptOptionsSchema = z.object({
  footer: z
    .string()
    .trim()
    .max(400, "Keep the footer note to 400 characters or fewer.")
    .transform(blankToNull),
  showAmounts: z.boolean(),
  showEvidence: z.boolean(),
  showSignatures: z.boolean(),
});

export type DocumentBrandingInput = z.infer<typeof documentBrandingSchema>;
export type ReceiptOptionsInput = z.infer<typeof receiptOptionsSchema>;

/** Where to PUT the bytes, or why there is nowhere. */
export type LogoUploadTarget =
  | { ok: true; uploadUrl: string; storagePath: string }
  | { ok: false; error: string };

/** The saved logo, signed so the preview can show it at once. */
export type LogoUploadResult =
  | { ok: true; logoPath: string; url: string | null }
  | { ok: false; error: string };

/** The extension the stored path and the reported MIME type must share. */
export function logoPathMatchesMime(
  storagePath: string,
  mimeType: (typeof LOGO_MIME_TYPES)[number],
): boolean {
  return storagePath.endsWith(`.${logoExtension(mimeType)}`);
}
