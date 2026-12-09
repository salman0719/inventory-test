/**
 * What an order photo is allowed to be (R4, R11), in one place so the browser, the
 * server action and the tests agree.
 *
 * No zod here: the receiving form imports this module into the client bundle, and
 * the schemas that validate a request belong on the server side of the boundary
 * (`./photo-input`).
 */

/** The private bucket both the migration and the routes name. */
export const ORDER_PHOTO_BUCKET = "attachments";

/**
 * Photos belong to a line or to the delivery as a whole, never to the order: a
 * photo of one line says nothing about the other two, and printing it on each of
 * them was the duplication this replaced (R4).
 */

/** At most two photos of what arrived on one line. */
export const MAX_LINE_PHOTOS = 2;

/** At most three photos of the delivery, printed once after the lines. */
export const MAX_DELIVERY_PHOTOS = 3;

/** The guard against picking the wrong file, not a quality bar (R11). */
export const PHOTO_SOURCE_MAX_BYTES = 10 * 1024 * 1024;

/** The downscaled size the table enforces as well. */
export const PHOTO_MAX_BYTES = 307_200;

/** The longest edge after downscaling. */
export const PHOTO_MAX_EDGE = 1600;

/** Validated again by the table, so these names are the whole allowed set. */
export const PHOTO_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type PhotoMimeType = (typeof PHOTO_MIME_TYPES)[number];

/** Tried in order at each scale until the file fits under `PHOTO_MAX_BYTES`. */
export const PHOTO_QUALITY_STEPS = [0.8, 0.65, 0.5, 0.4] as const;

/** A last reduction in pixels, because quality alone cannot always get to 300 KiB. */
export const PHOTO_SCALE_STEPS = [1, 0.8, 0.65] as const;

/** How long a preview URL lives. Long enough to open the panel, short enough to post. */
export const PHOTO_URL_SECONDS = 300;

/**
 * The size an image becomes inside a square of `maxEdge`, keeping its shape.
 *
 * A photo already smaller than the limit keeps its pixels rather than being
 * upscaled into a bigger file, and a hairline image never collapses to zero.
 */
export function fitWithinEdge(
  width: number,
  height: number,
  maxEdge: number = PHOTO_MAX_EDGE,
): { width: number; height: number } {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 1 ||
    height < 1
  ) {
    return { width: 1, height: 1 };
  }

  const longest = Math.max(width, height);
  if (longest <= maxEdge) {
    return { width: Math.round(width), height: Math.round(height) };
  }

  const ratio = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

/** The extension the path and the stored MIME type must agree on. */
export function photoExtension(
  mimeType: PhotoMimeType,
): "jpg" | "png" | "webp" {
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/webp") return "webp";
  return "jpg";
}

/**
 * `{business_id}/purchase-orders/{order_id}/{uuid}.{ext}` — the shape the table's
 * check and the bucket policy require, built here so a caller never types it.
 */
export function photoStoragePath(
  businessId: string,
  orderId: string,
  photoId: string,
  mimeType: PhotoMimeType,
): string {
  return `${businessId}/purchase-orders/${orderId}/${photoId}.${photoExtension(mimeType)}`;
}

/**
 * The photo id when `path` is one of this order's photos, otherwise null.
 *
 * Prefix comparison rather than a built regex, so a business id can never be read
 * as a pattern. The file name keeps the database's strict shape, which is what
 * stops `../` and a foreign extension from being accepted as an upload result.
 */
export function orderPhotoFileId(
  path: string,
  businessId: string,
  orderId: string,
): string | null {
  const prefix = `${businessId}/purchase-orders/${orderId}/`;
  if (!path.startsWith(prefix)) return null;

  const file = path.slice(prefix.length);
  const match =
    /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(jpg|png|webp)$/i.exec(
      file,
    );
  return match?.[1] ?? null;
}

export function isOrderPhotoPath(
  path: string,
  businessId: string,
  orderId: string,
): boolean {
  return orderPhotoFileId(path, businessId, orderId) !== null;
}
