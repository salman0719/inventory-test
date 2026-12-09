import { z } from "zod";
import {
  PHOTO_MAX_BYTES,
  PHOTO_MAX_EDGE,
  PHOTO_MIME_TYPES,
  photoExtension,
} from "./photo-limits";

/**
 * The photo routes' request contracts (R4, R11).
 *
 * The browser downscales before uploading, but nothing here trusts that: the byte
 * count, the two dimensions and the MIME type are re-checked before a URL is
 * signed and again before a row is written. The bucket enforces the same byte and
 * type limits on the object itself, so a hand-made request cannot store more than
 * the database would accept.
 */

const UUID_SHAPE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const uuid = z.string().trim().regex(UUID_SHAPE, "Unknown id.");

const photoMetadata = z.object({
  orderId: uuid,
  /**
   * The line the photo was taken for. Absent means it belongs to the delivery as a
   * whole, which is the only other scope a photo has (R4).
   */
  lineId: uuid.optional(),
  mimeType: z.enum(PHOTO_MIME_TYPES),
  sizeBytes: z.coerce
    .number()
    .int()
    .min(1, "That photo is empty.")
    .max(PHOTO_MAX_BYTES, "That photo is larger than 300 KB."),
  width: z.coerce.number().int().min(1).max(PHOTO_MAX_EDGE),
  height: z.coerce.number().int().min(1).max(PHOTO_MAX_EDGE),
});

/** Asking for somewhere to put a downscaled photo. */
export const photoUploadRequestSchema = photoMetadata;

/** Reporting the object that was just uploaded, so its row can be written. */
export const photoRecordSchema = photoMetadata.extend({
  storagePath: z.string().trim().min(1).max(240),
});

/** Removing one photo from an order. */
export const photoRemoveSchema = z.object({
  orderId: uuid,
  photoId: uuid,
});

export type PhotoUploadRequest = z.infer<typeof photoUploadRequestSchema>;
export type PhotoRecord = z.infer<typeof photoRecordSchema>;

/** Where to PUT the bytes, or why there is nowhere. */
export type PhotoUploadTarget =
  | { ok: true; uploadUrl: string; storagePath: string }
  | { ok: false; error: string };

/** The photo after a write, signed so the gallery can show it at once. */
export type PhotoActionResult =
  | { ok: true; photo?: import("./order-photos").OrderPhoto }
  | { ok: false; error: string };

/** The extension the stored path and the reported MIME type must share. */
export function photoPathMatchesMime(
  storagePath: string,
  mimeType: (typeof PHOTO_MIME_TYPES)[number],
): boolean {
  return storagePath.endsWith(`.${photoExtension(mimeType)}`);
}
